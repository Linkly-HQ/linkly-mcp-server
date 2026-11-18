/**
 * Retry and back-off for calls to the Linkly API.
 *
 * Kept free of Worker globals (fetch, timers and the clock are injected) so it
 * can be unit tested with `npm test`.
 *
 * Only *transient* failures are retried:
 *  - 429 from the rate limiter. Nothing was processed, so any method is safe
 *    to retry. Quota 429s ("API limit exceeded", "link_limit_exceeded") reset
 *    with the billing period, so waiting never helps: those are not retried.
 *  - 502/503/504 on GET/HEAD only. A POST that timed out may have been applied.
 */

/** Retries after the first attempt, so a call is tried at most 4 times. */
export const MAX_RETRIES = 3;
/** Longest single wait. The Worker is inside a client's tool-call timeout. */
export const MAX_WAIT_MS = 5_000;
/** Longest total time spent waiting across all retries of one call. */
export const MAX_TOTAL_WAIT_MS = 8_000;
const BACKOFF_BASE_MS = 250;
/**
 * Wait assumed for a rate-limit 429 that says nothing about how long (an API
 * that predates Retry-After). One second is the smallest window the API uses.
 */
const ASSUMED_RATE_LIMIT_WAIT_MS = 1_000;
/** Spread of the random delay added to a server-given Retry-After. */
const RETRY_AFTER_JITTER_MS = 250;

export interface RetryDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  random: () => number;
}

export const defaultDeps: RetryDeps = {
  fetch: (url, init) => fetch(url, init),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  random: () => Math.random(),
};

export interface RetryResult {
  resp: Response;
  /** Body of the final response. */
  text: string;
  /** How many times the request was re-sent. */
  retries: number;
  /**
   * Seconds the caller should wait before trying again. Set when the final
   * response was a retryable failure we stopped retrying (budget spent, or the
   * wait was too long for a Worker).
   */
  retryAfterSeconds?: number;
}

/**
 * Per-token queue of retry slots, shared by every call in this isolate.
 *
 * When 14 calls hit a limit that lets one through per window, each of them
 * sleeping for the same Retry-After and then firing together just makes 13
 * more 429s. Instead each retry reserves the next free slot, one Retry-After
 * after the previous one, so retries go out in sequence and a call that would
 * have to wait past the budget gives up straight away with an accurate wait.
 *
 * Best effort: Workers run many isolates, so calls that land in different
 * isolates do not share it. It only ever delays a retry, never a first try.
 */
export class RetrySlots {
  private next = new Map<string, number>();

  /**
   * Find the first slot at least `waitMs` from now. It is only taken (and so
   * delays later callers) when it falls within `maxDelayMs`; otherwise the
   * caller is giving up and `delay` is how long it would have had to wait.
   */
  reserve(
    key: string,
    waitMs: number,
    now: number,
    maxDelayMs: number
  ): { delay: number; ok: boolean } {
    this.prune(now);
    const start = Math.max(now + waitMs, this.next.get(key) ?? 0);
    const delay = start - now;
    const ok = delay <= maxDelayMs;
    if (ok) this.next.set(key, start + waitMs);
    return { delay, ok };
  }

  /** Drop slots that are already in the past so the map cannot grow forever. */
  private prune(now: number) {
    for (const [key, free] of this.next) if (free <= now) this.next.delete(key);
  }
}

/** Parse a Retry-After header: delta-seconds or an HTTP date. Returns ms. */
export function parseRetryAfterHeader(
  value: string | null,
  now: number
): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.ceil(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) return Math.max(0, date - now);
  return undefined;
}

function parseBody(text: string): Record<string, unknown> | undefined {
  try {
    const body = JSON.parse(text);
    return body && typeof body === "object" ? body : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Wait the API asked for, in ms. Prefers the header, then the `retry_after`
 * field the API puts in the body of its 429s.
 */
export function serverRetryAfterMs(
  resp: Response,
  text: string,
  now: number
): number | undefined {
  const fromHeader = parseRetryAfterHeader(resp.headers.get("Retry-After"), now);
  if (fromHeader !== undefined) return fromHeader;
  const field = parseBody(text)?.retry_after;
  return typeof field === "number" && field >= 0
    ? Math.ceil(field * 1000)
    : undefined;
}

/**
 * True for the rate limiter's 429, false for quota 429s. The limiter always
 * sends Retry-After / retry_after; the error check covers API versions from
 * before it did.
 */
export function isRateLimit429(
  resp: Response,
  text: string,
  now: number
): boolean {
  if (resp.status !== 429) return false;
  if (serverRetryAfterMs(resp, text, now) !== undefined) return true;
  const error = parseBody(text)?.error;
  return typeof error === "string" && /^rate[ _-]?limit/i.test(error);
}

function isReadMethod(method: string | undefined): boolean {
  const m = (method ?? "GET").toUpperCase();
  return m === "GET" || m === "HEAD";
}

function isRetryable(
  method: string | undefined,
  resp: Response,
  text: string,
  now: number
): boolean {
  if (resp.status === 429) return isRateLimit429(resp, text, now);
  if ([502, 503, 504].includes(resp.status)) return isReadMethod(method);
  return false;
}

/** Exponential back-off with full jitter: random in [0, min(cap, base * 2^n)]. */
export function backoffMs(retry: number, random: () => number): number {
  return Math.floor(
    random() * Math.min(MAX_WAIT_MS, BACKOFF_BASE_MS * 2 ** retry)
  );
}

/**
 * Send a request, retrying transient failures. Resolves with the last
 * response whether or not it was OK; the caller decides what a failure means.
 *
 * `key` identifies who is rate limited (the token), for slot sharing.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  key: string,
  slots: RetrySlots,
  deps: RetryDeps = defaultDeps
): Promise<RetryResult> {
  let retries = 0;
  let waited = 0;

  for (;;) {
    const resp = await deps.fetch(url, init);
    const text = await resp.text();
    const now = deps.now();

    if (!isRetryable(init.method, resp, text, now) || retries >= MAX_RETRIES) {
      return { resp, text, retries, retryAfterSeconds: giveUpSeconds(resp, text, now) };
    }

    const maxDelay = Math.min(MAX_WAIT_MS, MAX_TOTAL_WAIT_MS - waited);
    // A rate-limit 429 always goes through the slot queue, even without a
    // hint: back-off with random jitter would send every caller back at once.
    const serverMs =
      serverRetryAfterMs(resp, text, now) ??
      (resp.status === 429 ? ASSUMED_RATE_LIMIT_WAIT_MS : undefined);
    let delay: number;
    if (serverMs !== undefined) {
      // A wait the server asked for, over our limit (e.g. an hourly bucket):
      // retrying inside this request cannot succeed, so report it instead.
      if (serverMs > MAX_WAIT_MS) {
        return { resp, text, retries, retryAfterSeconds: Math.ceil(serverMs / 1000) };
      }
      const wanted = serverMs + Math.floor(deps.random() * RETRY_AFTER_JITTER_MS);
      const slot = slots.reserve(key, wanted, now, maxDelay);
      if (!slot.ok) {
        // Others are queued ahead of us for the same token: tell the caller
        // when its turn would have been rather than waiting past the budget.
        return {
          resp,
          text,
          retries,
          retryAfterSeconds: Math.max(1, Math.ceil(slot.delay / 1000)),
        };
      }
      delay = slot.delay;
    } else {
      delay = backoffMs(retries, deps.random);
      if (delay > maxDelay) return { resp, text, retries };
    }

    waited += delay;
    retries += 1;
    await deps.sleep(delay);
  }
}

/** Wait to advertise when the final response was a rate-limit 429. */
function giveUpSeconds(
  resp: Response,
  text: string,
  now: number
): number | undefined {
  if (!isRateLimit429(resp, text, now)) return undefined;
  const ms = serverRetryAfterMs(resp, text, now);
  return ms === undefined ? 1 : Math.max(1, Math.ceil(ms / 1000));
}
