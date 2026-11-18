// Run with `npm test`. Node strips the TypeScript types from src/retry.ts.
import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RETRIES,
  MAX_WAIT_MS,
  RetrySlots,
  fetchWithRetry,
  parseRetryAfterHeader,
  isRateLimit429,
} from "../src/retry.ts";

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

const RATE_LIMITED = { error: "Rate limit exceeded", retry_after: 1 };

/** Scripted deps: responses are consumed in order, sleeps are recorded. */
function deps(responses, { random = () => 0 } = {}) {
  const calls = [];
  const sleeps = [];
  let clock = 1_000_000;
  return {
    calls,
    sleeps,
    deps: {
      fetch: async (url, init) => {
        calls.push({ url, method: init.method });
        const next = responses.shift();
        assert.ok(next, "unexpected extra request");
        return typeof next === "function" ? next() : next;
      },
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
      random,
    },
  };
}

const run = (d, method = "GET", key = "tok", slots = new RetrySlots()) =>
  fetchWithRetry("https://x/api", { method }, key, slots, d.deps);

test("parseRetryAfterHeader: seconds, HTTP date, junk", () => {
  assert.equal(parseRetryAfterHeader("2", 0), 2000);
  assert.equal(parseRetryAfterHeader(" 1.5 ", 0), 1500);
  assert.equal(
    parseRetryAfterHeader("Thu, 01 Jan 1970 00:00:03 GMT", 1000),
    2000
  );
  assert.equal(parseRetryAfterHeader("soon", 0), undefined);
  assert.equal(parseRetryAfterHeader(null, 0), undefined);
});

test("a 200 is returned as is, with no retries", async () => {
  const d = deps([json(200, { ok: true })]);
  const r = await run(d);
  assert.equal(r.resp.status, 200);
  assert.equal(r.retries, 0);
  assert.deepEqual(d.sleeps, []);
});

test("429 then 200: waits for Retry-After, then succeeds", async () => {
  const d = deps(
    [json(429, RATE_LIMITED, { "Retry-After": "2" }), json(200, { ok: true })],
    { random: () => 0.5 }
  );
  const r = await run(d);
  assert.equal(r.resp.status, 200);
  assert.equal(r.retries, 1);
  // 2s asked for, plus up to 250ms jitter.
  assert.equal(d.sleeps.length, 1);
  assert.ok(d.sleeps[0] >= 2000 && d.sleeps[0] < 2250, `slept ${d.sleeps[0]}`);
});

test("reads retry_after from the body when there is no header", async () => {
  const d = deps([json(429, { error: "Rate limit exceeded", retry_after: 1 }), json(200, {})]);
  const r = await run(d);
  assert.equal(r.retries, 1);
  assert.ok(d.sleeps[0] >= 1000 && d.sleeps[0] < 1250);
});

test("an API that predates Retry-After is still retried, one window at a time", async () => {
  const legacy = () => json(429, { error: "Rate limit exceeded", message: "Too many requests." });
  const d = deps([legacy(), legacy(), json(200, {})]);
  const r = await run(d);
  assert.equal(r.resp.status, 200);
  assert.equal(r.retries, 2);
  // No hint, so it assumes a 1s window; each retry queues behind the last.
  assert.deepEqual(d.sleeps, [1000, 1000]);
});

test("back-off with jitter is for transient 5xx on reads", async () => {
  const d = deps([json(502, {}), json(502, {}), json(200, {})], { random: () => 0.999 });
  const r = await run(d, "GET");
  assert.equal(r.retries, 2);
  // Full jitter: below 250ms * 2^n.
  assert.ok(d.sleeps[0] < 250 && d.sleeps[1] < 500, d.sleeps.join(","));
});

test("gives up after MAX_RETRIES and reports how long to wait", async () => {
  const d = deps(
    Array.from({ length: MAX_RETRIES + 1 }, () => json(429, RATE_LIMITED, { "Retry-After": "1" }))
  );
  // Keep each retry cheap by using a fresh slot queue per call: 1s each fits.
  const r = await run(d);
  assert.equal(r.resp.status, 429);
  assert.equal(r.retries, MAX_RETRIES);
  assert.equal(r.retryAfterSeconds, 1);
  assert.equal(d.calls.length, MAX_RETRIES + 1);
});

test("quota 429s are never retried and get no retryAfterSeconds", async () => {
  for (const body of [
    { error: "API limit exceeded", message: "reset next billing period" },
    { code: "link_limit_exceeded", constraints: "Upgrade" },
  ]) {
    const d = deps([json(429, body)]);
    const r = await run(d, "POST");
    assert.equal(r.resp.status, 429);
    assert.equal(r.retries, 0);
    assert.equal(r.retryAfterSeconds, undefined);
    assert.equal(d.calls.length, 1);
  }
});

test("a wait longer than a Worker can spare is reported, not slept", async () => {
  const d = deps([json(429, { error: "Rate limit exceeded", retry_after: 3600 }, { "Retry-After": "3600" })]);
  const r = await run(d);
  assert.equal(r.retries, 0);
  assert.equal(r.retryAfterSeconds, 3600);
  assert.deepEqual(d.sleeps, []);
  assert.ok(3600_000 > MAX_WAIT_MS);
});

test("429 is retried for POST too: the limiter rejects before processing", async () => {
  const d = deps([json(429, RATE_LIMITED, { "Retry-After": "1" }), json(200, { id: 1 })]);
  const r = await run(d, "POST");
  assert.equal(r.resp.status, 200);
  assert.equal(r.retries, 1);
});

test("503 is retried for GET but never for POST", async () => {
  const get = deps([json(503, {}), json(200, {})]);
  assert.equal((await run(get, "GET")).retries, 1);

  const post = deps([json(503, {})]);
  const r = await run(post, "POST");
  assert.equal(r.resp.status, 503);
  assert.equal(r.retries, 0);
  assert.equal(post.calls.length, 1);
});

test("other errors (400, 404, 500) are returned immediately", async () => {
  for (const status of [400, 401, 404, 500]) {
    const d = deps([json(status, { error: "nope" })]);
    const r = await run(d);
    assert.equal(r.resp.status, status);
    assert.equal(r.retries, 0);
  }
});

test("isRateLimit429 tells the limiter from quota errors", () => {
  assert.ok(isRateLimit429(json(429, {}, { "Retry-After": "1" }), "{}", 0));
  assert.ok(isRateLimit429(json(429, {}), JSON.stringify({ error: "Rate limit exceeded" }), 0));
  assert.ok(isRateLimit429(json(429, {}), JSON.stringify({ error: "rate_limited" }), 0));
  assert.ok(!isRateLimit429(json(429, {}), JSON.stringify({ error: "API limit exceeded" }), 0));
  assert.ok(!isRateLimit429(json(500, {}), "{}", 0));
});

test("RetrySlots: concurrent retries for one token are queued in sequence", () => {
  const slots = new RetrySlots();
  const delays = Array.from({ length: 4 }, () => slots.reserve("tok", 1000, 0, 5000).delay);
  assert.deepEqual(delays, [1000, 2000, 3000, 4000]);
});

test("RetrySlots: a slot past the budget is refused and not taken", () => {
  const slots = new RetrySlots();
  for (let i = 0; i < 5; i++) slots.reserve("tok", 1000, 0, 5000); // 1s..5s taken
  const refused = slots.reserve("tok", 1000, 0, 5000);
  assert.equal(refused.ok, false);
  assert.equal(refused.delay, 6000);
  // The refusal did not push the queue back for anyone else.
  assert.equal(slots.reserve("tok", 1000, 0, 7000).delay, 6000);
});

test("RetrySlots: tokens do not share a queue, and the past is forgotten", () => {
  const slots = new RetrySlots();
  slots.reserve("a", 1000, 0, 5000);
  assert.equal(slots.reserve("b", 1000, 0, 5000).delay, 1000);
  // 10s later "a" has nothing queued.
  assert.equal(slots.reserve("a", 1000, 10_000, 5000).delay, 1000);
});
