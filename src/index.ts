import { fetchWithRetry, RetrySlots } from "./retry";

type Tool = (typeof TOOLS_BASE)[number];

type ToolInputMap = {
  [T in Tool as T["name"]]: T["inputSchema"]["properties"];
};
type ToolCall = {
  [K in keyof ToolInputMap]: {
    name: K;
    args: ToolInputMap[K];
  };
}[keyof ToolInputMap];

interface OAuthState {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  scopes?: string[];
}

const LINK_OUTPUT = {
  type: "object",
  additionalProperties: true,
  description: "A Linkly link (mirrors the OpenAPI Link schema)",
  properties: {
    id: { type: ["integer", "null"], description: "Link ID" },
    url: { type: ["string", "null"], format: "uri", description: "Destination URL" },
    full_url: { type: ["string", "null"], format: "uri", description: "Full short-link URL" },
    domain: { type: ["string", "null"] },
    slug: { type: ["string", "null"] },
    name: { type: ["string", "null"] },
    note: { type: ["string", "null"] },
    folder: {
      type: ["string", "null"],
      description: "Name of the folder the link is filed in; null when it is not in one",
    },
    metadata: {
      type: ["object", "null"],
      additionalProperties: true,
      description: "Your own key-value data attached to the link (string keys and values)",
    },
    workspace_id: { type: ["integer", "null"] },
    created_by_user_id: { type: ["integer", "null"] },
    enabled: { type: ["boolean", "null"] },
    deleted: { type: ["boolean", "null"] },
    cloaking: { type: ["boolean", "null"] },
    forward_params: { type: ["boolean", "null"] },
    hide_referrer: { type: ["boolean", "null"] },
    block_bots: { type: ["boolean", "null"] },
    public_analytics: { type: ["boolean", "null"] },
    head_tags: { type: ["string", "null"] },
    body_tags: { type: ["string", "null"] },
    linkify_words: { type: ["string", "null"] },
    replacements: { type: ["string", "null"] },
    rules: {
      type: ["array", "null"],
      items: {
        type: "object",
        additionalProperties: true,
        properties: {
          what: { type: "string" },
          url: { type: "string" },
          rule_url: { type: "string" },
          matches: { type: "string" },
          percentage: { type: "string" },
        },
      },
    },
    utm_source: { type: ["string", "null"] },
    utm_medium: { type: ["string", "null"] },
    utm_campaign: { type: ["string", "null"] },
    utm_term: { type: ["string", "null"] },
    utm_content: { type: ["string", "null"] },
    og_title: { type: ["string", "null"] },
    og_description: { type: ["string", "null"] },
    og_image: { type: ["string", "null"] },
    fb_pixel_id: { type: ["string", "null"] },
    tiktok_pixel_id: { type: ["string", "null"] },
    linkedin_partner_id: { type: ["string", "null"] },
    twitter_pixel_id: { type: ["string", "null"] },
    pinterest_tag_id: { type: ["string", "null"] },
    microsoft_uet_tag_id: { type: ["string", "null"] },
    snapchat_pixel_id: { type: ["string", "null"] },
    reddit_pixel_id: { type: ["string", "null"] },
    gtm_id: { type: ["string", "null"] },
    ga4_tag_id: { type: ["string", "null"] },
    expiry_datetime: { type: ["string", "null"] },
    expiry_destination: { type: ["string", "null"], format: "uri" },
    expiry_clicks: { type: ["integer", "null"] },
    skip_social_crawler_tracking: { type: ["boolean", "null"] },
    password: { type: ["string", "null"] },
    qr_styles: { type: ["object", "null"], additionalProperties: true },
    webhooks: { type: ["array", "null"], items: { type: "string" } },
    notify_user_ids: { type: ["array", "null"], items: { type: "integer" } },
    notify_slack: { type: ["boolean", "null"] },
  },
};

const DOMAIN_OUTPUT = {
  type: "object",
  additionalProperties: true,
  description: "A custom domain (mirrors the OpenAPI Domain schema)",
  properties: {
    name: { type: ["string", "null"] },
    workspace_id: { type: ["integer", "null"] },
  },
};

const WORKSPACE_OUTPUT = {
  type: "object",
  additionalProperties: true,
  properties: {
    id: { type: "integer", description: "Workspace ID" },
    name: { type: "string", description: "Workspace name" },
  },
};

const LINKS_OUTPUT = { type: "object", additionalProperties: true, properties: { results: { type: "array", items: LINK_OUTPUT } } };
const DOMAINS_OUTPUT = { type: "object", additionalProperties: true, properties: { results: { type: "array", items: DOMAIN_OUTPUT } } };
const WORKSPACES_OUTPUT = { type: "object", additionalProperties: true, properties: { results: { type: "array", items: WORKSPACE_OUTPUT } } };
const WEBHOOKS_OUTPUT = { type: "object", additionalProperties: true, properties: { results: { type: "array", items: { type: "string", format: "uri" } } } };
const CLICKS_OUTPUT = { type: "object", additionalProperties: true, description: "Time-series click data", properties: { results: { type: "array" } } };
const OBJECT_OUTPUT = { type: "object", additionalProperties: true };

function toolResult(id: any, result: any) {
  const structuredContent =
    result && typeof result === "object" && !Array.isArray(result)
      ? result
      : { results: result };
  return new Response(
    JSON.stringify(
      jsonRpcResponse(id, {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent,
        isError: false,
      })
    ),
    { headers: { "Content-Type": "application/json" } }
  );
}

const RULES_INPUT = {
  type: "array",
  description:
    "Redirect rules for the link: country (geo) redirects, device redirects, or a rotator. On update this REPLACES the link's whole rule list, so to change or remove one rule, read the link first (get_link), then send every rule you want to keep. Send an empty array [] to remove all rules. Omit to leave the existing rules unchanged. Rule types: {\"what\":\"country\",\"matches\":\"US\",\"url\":\"https://...\"} sends visitors from that country (ISO 3166 alpha-2 code) to url; {\"what\":\"platform\",\"matches\":\"ios\",\"url\":\"https://...\"} by device (ios, android, windows, mac, ...); {\"what\":\"rotator\",\"percentage\":50,\"url\":\"https://...\"} splits traffic by percentage (rotator percentages should total 100).",
  items: {
    type: "object",
    properties: {
      what: {
        type: "string",
        enum: ["country", "platform", "rotator"],
        description: "What the rule tests: country, platform (device) or rotator",
      },
      url: { type: "string", description: "Where matching visitors are sent" },
      matches: {
        type: "string",
        description:
          "Country code (e.g. US) or platform (e.g. ios, android). Not used by rotator rules",
      },
      percentage: {
        type: "integer",
        description: "Rotator rules only: share of traffic (0-100)",
      },
    },
    required: ["what", "url"],
  },
} as const;

const TOOLS_BASE = [
  {
    name: "test_authentication",
    description: "Test API Authentication",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
    annotations: {
      title: "Test authentication",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "list_workspaces",
    description:
      "List the workspaces this connection can access (id and name). The first is the default; pass another one's id as workspace_id to the workspace-scoped tools to act in it. Domains and links belong to one workspace each.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
    annotations: {
      title: "Get workspace details",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: WORKSPACES_OUTPUT,
  },
  {
    name: "batchDeleteLinks",
    description: "Batch delete multiple links",
    inputSchema: {
      type: "object",
      properties: {
        ids: {
          type: "array",
          items: {
            type: "integer",
          },
          description: "Array of link IDs to delete",
        },
      },
      required: ["ids"],
    },
    annotations: {
      title: "Batch delete links",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: true,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "update_workspace",
    description:
      "Update workspace settings. Only the fields provided are changed; omitted fields keep their current values.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Workspace name",
        },
        webhooks: {
          type: "array",
          items: { type: "string" },
          description:
            "REPLACES the workspace's full webhook subscription list. Omit to leave webhooks unchanged; prefer subscribe_webhook / unsubscribe_webhook for adding or removing a single URL.",
        },
      },
      required: [],
    },
    annotations: {
      title: "Update workspace settings",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: true,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "list_links",
    description: "List links with sorting and search",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "integer",
        },
        page_size: {
          type: "integer",
        },
        search: {
          type: "string",
          description: "Search Query",
        },
        folder: {
          type: "string",
          description:
            "Only list the links filed in this folder, by name (not case-sensitive). A folder that doesn't exist returns no links.",
        },
        sort_by: {
          type: "string",
          description: "Field to sort by",
        },
        sort_dir: {
          type: "string",
          enum: ["asc", "desc"],
          description: "Sort direction",
        },
      },
      required: [],
    },
    annotations: {
      title: "List links",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: LINKS_OUTPUT,
  },
  {
    name: "ping",
    description: "Health check",
    inputSchema: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "a message to ping , default to Hello From Linkkly",
        },
      },
      required: ["message"],
    },
    annotations: {
      title: "Ping server",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
  },
  {
    name: "create_link",
    description:
      "Create short links and URL shorteners. Use this when the user asks to shorten a URL, create a short link, or make a link shorter.",
    annotations: {
      title: "Create short link",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description:
            "The destination URL for the link (required). To make a contact card or an event page instead, " +
            "use a URL on the Linkly page hosts, with every value percent-encoded: " +
            "https://contact.linkly.link/?first_name=Jane&last_name=Doe&email=jane%40example.com " +
            "(also organization, job_title, phone, phone_work, website, address, linkedin, instagram, twitter) or " +
            "https://calendar.linkly.link/?title=Summer%20party&start=2027-06-26T18:00&timezone=Europe%2FLondon " +
            "(also end, location, description, all_day=1). An event's start and end are local time at the venue, " +
            "and timezone is an IANA zone, required unless all_day. Linkly checks the details and signs the URL when the link is saved.",
        },
        name: {
          type: "string",
          description: "A nickname for the link to identify it later",
        },
        note: {
          type: "string",
          description: "A private note about this link",
        },
        folder: {
          type: "string",
          description:
            "Name of the folder to file the link in, to keep related links together. A name the workspace doesn't have yet creates the folder; names are not case-sensitive.",
        },
        metadata: {
          type: "object",
          description:
            "Your own key-value data to attach to the link, such as IDs from your system, e.g. {\"order_id\": \"A-10293\"}. Values are stored as strings (numbers and booleans are converted). Up to 20 keys, keys up to 40 characters, values up to 500 characters. Also included in webhook payloads.",
          additionalProperties: { type: ["string", "number", "boolean"] },
        },
        domain: {
          type: "string",
          description:
            "Custom domain for the short link as a bare hostname, e.g. \"go.example.com\" (no https://, no trailing /). Must be a domain that already belongs to the workspace you are acting in (pass workspace_id if it is not the default) — call list_domains for that workspace to get valid values. Required whenever slug is set.",
        },
        slug: {
          type: "string",
          description:
            "Custom slug/suffix for the link (must start with /). Only valid together with domain: setting slug without a workspace-owned domain is rejected by the API.",
        },
        enabled: {
          type: "boolean",
          description: "Whether the link is active (default: true)",
        },
        utm_source: {
          type: "string",
          description: "UTM source parameter",
        },
        utm_medium: {
          type: "string",
          description: "UTM medium parameter",
        },
        utm_campaign: {
          type: "string",
          description: "UTM campaign parameter",
        },
        utm_term: {
          type: "string",
          description: "UTM term parameter",
        },
        utm_content: {
          type: "string",
          description: "UTM content parameter",
        },
        og_title: {
          type: "string",
          description: "Open Graph title for social media previews",
        },
        og_description: {
          type: "string",
          description: "Open Graph description for social media previews",
        },
        og_image: {
          type: "string",
          description: "Open Graph image URL for social media previews",
        },
        fb_pixel_id: {
          type: "string",
          description: "Meta/Facebook Pixel ID for tracking",
        },
        ga4_tag_id: {
          type: "string",
          description: "Google Analytics 4 tag ID",
        },
        gtm_id: {
          type: "string",
          description: "Google Tag Manager container ID",
        },
        cloaking: {
          type: "boolean",
          description: "Hide destination URL by opening in an iframe",
        },
        forward_params: {
          type: "boolean",
          description: "Forward URL parameters to the destination",
        },
        block_bots: {
          type: "boolean",
          description: "Block known bots and spiders from following the link",
        },
        hide_referrer: {
          type: "boolean",
          description: "Hide referrer information when users click",
        },
        expiry_datetime: {
          type: "string",
          description: "ISO 8601 datetime when the link should expire",
        },
        expiry_destination: {
          type: "string",
          description: "Fallback URL after expiry (404 if blank)",
        },
        rules: RULES_INPUT,
      },
      required: ["url"],
    },
    outputSchema: LINK_OUTPUT,
  },
  {
    name: "update_link",
    description: "Update an existing Linkly link by its ID",
    inputSchema: {
      type: "object",
      properties: {
        link_id: {
          type: "integer",
          description: "The ID of the link to update (required)",
        },
        url: {
          type: "string",
          description:
            "New destination URL. For a contact card or event page, send the full page URL (same format as create_link) " +
            "with the changed details; get_link returns the current one.",
        },
        name: {
          type: "string",
          description: "New nickname for the link",
        },
        note: {
          type: "string",
          description: "New private note",
        },
        folder: {
          type: ["string", "null"],
          description:
            "Name of the folder to move the link to (created if it is new; not case-sensitive), or null to take it out of its folder. Leave it out to keep the current folder.",
        },
        metadata: {
          type: "object",
          description:
            "Key-value data to attach to the link, such as IDs from your system. Keys you send are merged into the link's existing metadata and other keys are left alone; set a key to null to remove it. Values are stored as strings. Up to 20 keys, keys up to 40 characters, values up to 500 characters. Also included in webhook payloads.",
          additionalProperties: { type: ["string", "number", "boolean", "null"] },
        },
        enabled: {
          type: "boolean",
          description: "Whether the link is active",
        },
        utm_source: { type: "string", description: "UTM source parameter" },
        utm_medium: { type: "string", description: "UTM medium parameter" },
        utm_campaign: { type: "string", description: "UTM campaign parameter" },
        utm_term: { type: "string", description: "UTM term parameter" },
        utm_content: { type: "string", description: "UTM content parameter" },
        og_title: { type: "string", description: "Open Graph title" },
        og_description: {
          type: "string",
          description: "Open Graph description",
        },
        og_image: { type: "string", description: "Open Graph image URL" },
        fb_pixel_id: { type: "string", description: "Meta Pixel ID" },
        ga4_tag_id: {
          type: "string",
          description: "Google Analytics 4 tag ID",
        },
        gtm_id: { type: "string", description: "Google Tag Manager ID" },
        cloaking: { type: "boolean", description: "Enable URL cloaking" },
        forward_params: {
          type: "boolean",
          description: "Forward URL parameters",
        },
        block_bots: { type: "boolean", description: "Block bots" },
        hide_referrer: { type: "boolean", description: "Hide referrer" },
        expiry_datetime: {
          type: "string",
          description: "Expiry datetime (ISO 8601)",
        },
        expiry_destination: {
          type: "string",
          description: "Fallback URL after expiry",
        },
        rules: RULES_INPUT,
      },
      required: ["link_id"],
    },
    annotations: {
      title: "Update link",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: true,
    },
    outputSchema: LINK_OUTPUT,
  },
  {
    name: "delete_link",
    description: "Delete a Linkly link by its ID",
    inputSchema: {
      type: "object",
      properties: {
        link_id: {
          type: "integer",
          description: "The ID of the link to delete",
        },
      },
      required: ["link_id"],
    },
    annotations: {
      title: "Delete link",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: true,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "get_link",
    description: "Get details of a specific Linkly link by its ID",
    inputSchema: {
      type: "object",
      properties: {
        link_id: {
          type: "integer",
          description: "The ID of the link to retrieve",
        },
      },
      required: ["link_id"],
    },
    annotations: {
      title: "Get link details",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: LINK_OUTPUT,
  },
  {
    name: "get_clicks",
    description: "Get recent click data for the workspace",
    inputSchema: {
      type: "object",
      properties: {
        link_id: {
          type: "integer",
          description: "Optional: filter clicks by link ID",
        },
      },
      required: [],
    },
    annotations: {
      title: "Get recent clicks",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: CLICKS_OUTPUT,
  },
  {
    name: "get_analytics",
    description:
      "Get time-series click analytics data for charting. Returns click counts over time.",
    inputSchema: {
      type: "object",
      properties: {
        start: {
          type: "string",
          description: "Start date in YYYY-MM-DD format (default: 30 days ago)",
        },
        end: {
          type: "string",
          description: "End date in YYYY-MM-DD format (default: today)",
        },
        link_id: {
          type: "integer",
          description: "Filter by specific link ID",
        },
        frequency: {
          type: "string",
          enum: ["day", "hour"],
          description: "Time granularity: 'day' (default) or 'hour'",
        },
        country: {
          type: "string",
          description: "Filter by country code (e.g., 'US', 'GB')",
        },
        platform: {
          type: "string",
          description:
            "Filter by platform (e.g., 'desktop', 'mobile', 'tablet')",
        },
        browser: {
          type: "string",
          description: "Filter by browser name",
        },
        unique: {
          type: "boolean",
          description: "Count unique clicks only (by IP)",
        },
        bots: {
          type: "string",
          enum: ["include", "exclude", "only"],
          description: "Bot filtering: include (default), exclude, or only",
        },
      },
      required: [],
    },
    annotations: {
      title: "Get click analytics",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "get_analytics_by",
    description:
      "Get click counts grouped by a dimension (country, platform, referrer, etc.). Useful for breakdowns and top-N reports.",
    inputSchema: {
      type: "object",
      properties: {
        counter: {
          type: "string",
          enum: [
            "country",
            "platform",
            "referer",
            "isp",
            "link_id",
            "destination",
            "bot_name",
          ],
          description: "Dimension to group by (required)",
        },
        start: {
          type: "string",
          description: "Start date in YYYY-MM-DD format (default: 30 days ago)",
        },
        end: {
          type: "string",
          description: "End date in YYYY-MM-DD format (default: today)",
        },
        link_id: {
          type: "integer",
          description: "Filter by specific link ID",
        },
        country: {
          type: "string",
          description: "Filter by country code",
        },
        platform: {
          type: "string",
          description: "Filter by platform",
        },
        unique: {
          type: "boolean",
          description: "Count unique clicks only",
        },
        bots: {
          type: "string",
          enum: ["include", "exclude", "only"],
          description: "Bot filtering",
        },
      },
      required: ["counter"],
    },
    annotations: {
      title: "Get analytics by dimension",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "export_clicks",
    description:
      "Export detailed click records with full information (timestamp, browser, country, URL, platform, referer, bot, ISP, params).",
    inputSchema: {
      type: "object",
      properties: {
        start: {
          type: "string",
          description: "Start date in YYYY-MM-DD format (default: 30 days ago)",
        },
        end: {
          type: "string",
          description: "End date in YYYY-MM-DD format (default: yesterday)",
        },
        link_id: {
          type: "integer",
          description: "Filter by specific link ID",
        },
        country: {
          type: "string",
          description: "Filter by country code",
        },
        platform: {
          type: "string",
          description: "Filter by platform",
        },
        bots: {
          type: "string",
          enum: ["include", "exclude", "only"],
          description: "Bot filtering",
        },
      },
      required: [],
    },
    annotations: {
      title: "Export click records",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: CLICKS_OUTPUT,
  },
  // Domain Management
  {
    name: "list_domains",
    description: "List all custom domains in the workspace.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
    annotations: {
      title: "List custom domains",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: DOMAINS_OUTPUT,
  },
  {
    name: "create_domain",
    description:
      "Add a custom domain to the workspace. The domain must be configured to point to Linkly's servers.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "The domain name (e.g., 'links.example.com')",
        },
      },
      required: ["name"],
    },
    annotations: {
      title: "Add custom domain",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: false,
    },
    outputSchema: DOMAIN_OUTPUT,
  },
  {
    name: "delete_domain",
    description: "Remove a custom domain from the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        domain_id: {
          type: "integer",
          description: "The ID of the domain to delete",
        },
      },
      required: ["domain_id"],
    },
    annotations: {
      title: "Delete custom domain",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: true,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "update_domain_favicon",
    description: "Update the favicon URL for a custom domain.",
    inputSchema: {
      type: "object",
      properties: {
        domain_id: {
          type: "integer",
          description: "The ID of the domain to update",
        },
        favicon_url: {
          type: "string",
          description: "URL to the favicon image",
        },
      },
      required: ["domain_id", "favicon_url"],
    },
    annotations: {
      title: "Update domain favicon",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: true,
      destructiveHint: true,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  // Link Search
  {
    name: "search_links",
    description:
      "Search for links by name, URL, or note. Returns matching links with click statistics.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Search query to match against link names, URLs, and notes",
        },
      },
      required: ["query"],
    },
    annotations: {
      title: "Search links",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: LINKS_OUTPUT,
  },
  // Workspace Webhooks
  {
    name: "list_webhooks",
    description:
      "List all webhook URLs subscribed to the workspace. These receive click events for all links.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
    },
    annotations: {
      title: "List webhooks",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: WEBHOOKS_OUTPUT,
  },
  {
    name: "subscribe_webhook",
    description:
      "Subscribe a webhook URL to receive click events for all links in the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "The webhook URL to receive click event notifications",
        },
      },
      required: ["url"],
    },
    annotations: {
      title: "Add workspace webhook",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: false,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "unsubscribe_webhook",
    description: "Unsubscribe a webhook URL from workspace click events.",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "The webhook URL to unsubscribe",
        },
      },
      required: ["url"],
    },
    annotations: {
      title: "Remove workspace webhook",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: true,
    },
  },
  // Link Webhooks
  {
    name: "list_link_webhooks",
    description: "List all webhook URLs subscribed to a specific link.",
    inputSchema: {
      type: "object",
      properties: {
        link_id: {
          type: "integer",
          description: "The ID of the link",
        },
      },
      required: ["link_id"],
    },
    annotations: {
      title: "List link webhooks",
      openWorldHint: false,
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
    },
    outputSchema: WEBHOOKS_OUTPUT,
  },
  {
    name: "subscribe_link_webhook",
    description:
      "Subscribe a webhook URL to receive click events for a specific link.",
    inputSchema: {
      type: "object",
      properties: {
        link_id: {
          type: "integer",
          description: "The ID of the link",
        },
        url: {
          type: "string",
          description: "The webhook URL to receive click event notifications",
        },
      },
      required: ["link_id", "url"],
    },
    annotations: {
      title: "Add link webhook",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: false,
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    name: "unsubscribe_link_webhook",
    description:
      "Unsubscribe a webhook URL from a specific link's click events.",
    inputSchema: {
      type: "object",
      properties: {
        link_id: {
          type: "integer",
          description: "The ID of the link",
        },
        url: {
          type: "string",
          description: "The webhook URL to unsubscribe",
        },
      },
      required: ["link_id", "url"],
    },
    annotations: {
      title: "Remove link webhook",
      openWorldHint: false,
      readOnlyHint: false,
      idempotentHint: false,
      destructiveHint: true,
    },
  },
  {
    "name": "restore_links",
    "description": "Restore deleted links. Use list_links with deleted=true to find them. Restored links work again on their original short URLs.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ids": {
          "type": "array",
          "items": {
            "type": "integer"
          },
          "description": "IDs of the deleted links to restore"
        }
      },
      "required": [
        "ids"
      ]
    },
    "annotations": {
      "title": "Restore deleted links",
      "openWorldHint": false,
      "readOnlyHint": false,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "bulk_create_or_update_links",
    "description": "Create or update up to 1000 links in one call. Each item uses the same fields as create_link; include an `id` to update that link instead of creating one. Always succeeds at the request level: check each item's `status` in the response.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "links": {
          "type": "array",
          "maxItems": 1000,
          "items": {
            "type": "object",
            "additionalProperties": true,
            "description": "A link, with the same fields as create_link. Add `id` to update an existing link.",
            "properties": {
              "id": {
                "type": "integer",
                "description": "Set to update this existing link"
              },
              "url": {
                "type": "string"
              }
            }
          },
          "description": "The links to create or update"
        }
      },
      "required": [
        "links"
      ]
    },
    "annotations": {
      "title": "Create or update links in bulk",
      "openWorldHint": false,
      "readOnlyHint": false,
      "idempotentHint": false,
      "destructiveHint": true
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "list_folders",
    "description": "List the workspace's folders (id and name) and the maximum number of folders allowed.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "required": []
    },
    "annotations": {
      "title": "List folders",
      "openWorldHint": false,
      "readOnlyHint": true,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "create_folder",
    "description": "Create a folder to group links. Folders are flat (no nesting).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Folder name"
        }
      },
      "required": [
        "name"
      ]
    },
    "annotations": {
      "title": "Create folder",
      "openWorldHint": false,
      "readOnlyHint": false,
      "idempotentHint": false,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "rename_folder",
    "description": "Rename a folder.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "folder_id": {
          "type": "integer",
          "description": "The folder's ID (from list_folders)"
        },
        "name": {
          "type": "string",
          "description": "New folder name"
        }
      },
      "required": [
        "folder_id",
        "name"
      ]
    },
    "annotations": {
      "title": "Rename folder",
      "openWorldHint": false,
      "readOnlyHint": false,
      "idempotentHint": true,
      "destructiveHint": true
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "delete_folder",
    "description": "Delete a folder. The links inside it are NOT deleted; they just stop being in a folder.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "folder_id": {
          "type": "integer",
          "description": "The folder's ID (from list_folders)"
        }
      },
      "required": [
        "folder_id"
      ]
    },
    "annotations": {
      "title": "Delete folder",
      "openWorldHint": false,
      "readOnlyHint": false,
      "idempotentHint": true,
      "destructiveHint": true
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "move_links_to_folder",
    "description": "Move links into a folder by folder name (a new name creates the folder). Pass folder null to take the links out of their folder.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "ids": {
          "type": "array",
          "items": {
            "type": "integer"
          },
          "description": "IDs of the links to move (up to the API's per-request limit)"
        },
        "folder": {
          "type": [
            "string",
            "null"
          ],
          "description": "Folder name to move the links into, or null to remove them from any folder"
        }
      },
      "required": [
        "ids",
        "folder"
      ]
    },
    "annotations": {
      "title": "Move links to a folder",
      "openWorldHint": false,
      "readOnlyHint": false,
      "idempotentHint": true,
      "destructiveHint": true
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "get_link_history",
    "description": "Get the edit, delete and restore history of one link (newest first, paged). Link creation is not logged; the link itself records who created it.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "link_id": {
          "type": "integer",
          "description": "The link ID"
        },
        "before": {
          "type": "string",
          "description": "Cursor from the previous page's response to get older events"
        }
      },
      "required": [
        "link_id"
      ]
    },
    "annotations": {
      "title": "Get link history",
      "openWorldHint": false,
      "readOnlyHint": true,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "get_qr_code",
    "description": "Get a link's QR code as a PNG image. Uses the link's saved QR styling, which the optional arguments can override.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "link_id": {
          "type": "integer",
          "description": "The link ID"
        },
        "size": {
          "type": "integer",
          "description": "Image size in pixels"
        },
        "fgColor": {
          "type": "string",
          "description": "Foreground colour, e.g. #000000"
        },
        "bgColor": {
          "type": "string",
          "description": "Background colour, e.g. #ffffff"
        },
        "qrStyle": {
          "type": "string",
          "description": "Dot style, e.g. squares or dots"
        },
        "eyeStyle": {
          "type": "string",
          "description": "Corner eye style"
        },
        "eyeColorInner": {
          "type": "string",
          "description": "Inner eye colour"
        },
        "eyeColorOuter": {
          "type": "string",
          "description": "Outer eye colour"
        }
      },
      "required": [
        "link_id"
      ]
    },
    "annotations": {
      "title": "Get QR code",
      "openWorldHint": false,
      "readOnlyHint": true,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "report_conversion",
    "description": "Report a conversion (a signup, purchase or other outcome) so it is attributed to the link that drove it. Reporting the same event_id twice does not create a second conversion.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "event_name": {
          "type": "string",
          "description": "What happened, e.g. purchase, signup, trial_started"
        },
        "event_type": {
          "type": "string",
          "enum": [
            "lead",
            "sale",
            "custom"
          ],
          "description": "lead establishes customer identity, sale records revenue. Defaults to custom."
        },
        "amount_cents": {
          "type": "integer",
          "description": "Value in the smallest currency unit. May be negative to record a refund or chargeback."
        },
        "currency": {
          "type": "string",
          "description": "ISO 4217 currency code. Defaults to USD."
        },
        "event_id": {
          "type": "string",
          "description": "Your identifier for this event, used as an idempotency key"
        },
        "external_id": {
          "type": "string",
          "description": "Your identifier for the customer. Send it on every event: it links a later sale back to the click behind the signup."
        },
        "linkly_cid": {
          "type": "string",
          "description": "The attribution token captured from the landing page URL. Omit if unavailable."
        },
        "occurred_at": {
          "type": "string",
          "description": "When it happened (ISO 8601). Defaults to now."
        },
        "country": {
          "type": "string",
          "description": "Two-letter country code of the customer. Supply it for server-side reports."
        },
        "visitor_ip": {
          "type": "string",
          "description": "The customer's IP, if your server has it. Never returned by the API; sending it asserts you have a lawful basis to share it."
        },
        "metadata": {
          "type": "object",
          "additionalProperties": true,
          "description": "Arbitrary JSON, up to 10,000 bytes"
        }
      },
      "required": [
        "event_name"
      ]
    },
    "annotations": {
      "title": "Report a conversion",
      "openWorldHint": false,
      "readOnlyHint": false,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "list_conversions",
    "description": "List the workspace's conversions, newest first. With `after` or `since` they come oldest first, for paging through the full history.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "limit": {
          "type": "integer",
          "description": "How many to return (default 100)"
        },
        "after": {
          "type": "string",
          "description": "Cursor from the previous page: return conversions after it, oldest first"
        },
        "since": {
          "type": "string",
          "description": "Only conversions since this ISO 8601 time, oldest first"
        }
      },
      "required": []
    },
    "annotations": {
      "title": "List conversions",
      "openWorldHint": false,
      "readOnlyHint": true,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "conversions_daily",
    "description": "Conversions per day, with the same click filters as the analytics tools applied (country, platform, ISP, referrer, bots, link).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "description": "Start date YYYY-MM-DD"
        },
        "to": {
          "type": "string",
          "description": "End date YYYY-MM-DD"
        },
        "link_id": {
          "type": "integer",
          "description": "Filter by one link"
        },
        "country": {
          "type": "string",
          "description": "Filter by country code"
        },
        "platform": {
          "type": "string",
          "description": "Filter by platform"
        },
        "bots": {
          "type": "string",
          "enum": [
            "include",
            "exclude",
            "only"
          ],
          "description": "Bot filtering"
        }
      },
      "required": [
        "from",
        "to"
      ]
    },
    "annotations": {
      "title": "Conversions per day",
      "openWorldHint": false,
      "readOnlyHint": true,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "conversions_by_link",
    "description": "Conversions and revenue per link: which links drive results. Takes the same filters as conversions_daily.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "description": "Start date YYYY-MM-DD"
        },
        "to": {
          "type": "string",
          "description": "End date YYYY-MM-DD"
        },
        "country": {
          "type": "string",
          "description": "Filter by country code"
        },
        "platform": {
          "type": "string",
          "description": "Filter by platform"
        },
        "bots": {
          "type": "string",
          "enum": [
            "include",
            "exclude",
            "only"
          ],
          "description": "Bot filtering"
        }
      },
      "required": [
        "from",
        "to"
      ]
    },
    "annotations": {
      "title": "Conversions by link",
      "openWorldHint": false,
      "readOnlyHint": true,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
  {
    "name": "conversion_readiness",
    "description": "Check whether conversion tracking is set up: which destination domains are reporting conversions from the tracking script, and which rely on an integration (Shopify, Stripe, Calendly).",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "required": []
    },
    "annotations": {
      "title": "Conversion tracking readiness",
      "openWorldHint": false,
      "readOnlyHint": true,
      "idempotentHint": true,
      "destructiveHint": false
    },
    outputSchema: OBJECT_OUTPUT,
  },
] as const;

/**
 * Fields the API accepts that the tool definitions above don't declare. Merged
 * into the published schemas below so clients no longer drop them.
 */
const EXTRA_INPUTS: Record<string, Record<string, unknown>> = {
  "create_link": {
    "body_tags": {
      "type": "string",
      "description": "Custom HTML added to the end of the body of the link's landing page (for example a tracking snippet). Raw HTML; only use content you trust."
    },
    "head_tags": {
      "type": "string",
      "description": "Custom HTML added to the <head> of the link's landing page (for example a tracking snippet). Raw HTML; only use content you trust."
    },
    "domain_id": {
      "type": "integer",
      "description": "ID of the custom domain, as an alternative to passing the domain name. It must belong to the workspace you are acting in (see list_domains)."
    },
    "expiry_clicks": {
      "type": "integer",
      "description": "Expire the link after this many human clicks (bots, crawlers and link previews are not counted)"
    },
    "linkify_words": {
      "type": "string",
      "description": "Words on the destination page to turn into links"
    },
    "privacy_mode": {
      "type": "boolean",
      "description": "Record clicks without personal data (no IP, location, network, user agent, referrer or query parameters). Paid plans only."
    },
    "public_analytics": {
      "type": "boolean",
      "description": "Make the link's analytics publicly viewable"
    },
    "qr_styles": {
      "type": "object",
      "additionalProperties": true,
      "description": "QR code styling options saved with the link (colours, dot style, logo and so on)"
    },
    "replacements": {
      "type": "string",
      "description": "Text replacement rules applied to the destination page"
    },
    "skip_social_crawler_tracking": {
      "type": "boolean",
      "description": "Don't count social media crawlers and link-preview fetches as visits"
    },
    "sticky_rotator": {
      "type": "boolean",
      "description": "Rotator links only: send a returning visitor to the same destination as last time, remembered in a cookie"
    },
    "tiktok_pixel_id": {
      "type": "string",
      "description": "TikTok Pixel ID to fire when the link is clicked"
    },
    "webhooks": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "Webhook URLs that receive this link's click events"
    }
  },
  "update_link": {
    "body_tags": {
      "type": "string",
      "description": "Custom HTML added to the end of the body of the link's landing page (for example a tracking snippet). Raw HTML; only use content you trust."
    },
    "head_tags": {
      "type": "string",
      "description": "Custom HTML added to the <head> of the link's landing page (for example a tracking snippet). Raw HTML; only use content you trust."
    },
    "domain_id": {
      "type": "integer",
      "description": "ID of the custom domain, as an alternative to passing the domain name. It must belong to the workspace you are acting in (see list_domains)."
    },
    "expiry_clicks": {
      "type": "integer",
      "description": "Expire the link after this many human clicks (bots, crawlers and link previews are not counted)"
    },
    "linkify_words": {
      "type": "string",
      "description": "Words on the destination page to turn into links"
    },
    "privacy_mode": {
      "type": "boolean",
      "description": "Record clicks without personal data (no IP, location, network, user agent, referrer or query parameters). Paid plans only."
    },
    "public_analytics": {
      "type": "boolean",
      "description": "Make the link's analytics publicly viewable"
    },
    "qr_styles": {
      "type": "object",
      "additionalProperties": true,
      "description": "QR code styling options saved with the link (colours, dot style, logo and so on)"
    },
    "replacements": {
      "type": "string",
      "description": "Text replacement rules applied to the destination page"
    },
    "skip_social_crawler_tracking": {
      "type": "boolean",
      "description": "Don't count social media crawlers and link-preview fetches as visits"
    },
    "sticky_rotator": {
      "type": "boolean",
      "description": "Rotator links only: send a returning visitor to the same destination as last time, remembered in a cookie"
    },
    "tiktok_pixel_id": {
      "type": "string",
      "description": "TikTok Pixel ID to fire when the link is clicked"
    },
    "webhooks": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "Webhook URLs that receive this link's click events"
    },
    "domain": {
      "type": "string",
      "description": "Custom domain for the short link as a bare hostname, e.g. \"go.example.com\" (no https://, no trailing /). Must belong to the workspace you are acting in. Changing the domain or slug changes the link's short URL."
    },
    "slug": {
      "type": "string",
      "description": "Custom slug for the link (must start with /). Only valid together with a domain. Changing it changes the link's short URL."
    }
  },
  "get_analytics": {
    "referer": {
      "type": "string",
      "description": "Filter by referrer domain (e.g. 'news.ycombinator.com')"
    },
    "isp": {
      "type": "string",
      "description": "Filter by Internet Service Provider name"
    },
    "timezone": {
      "type": "string",
      "description": "IANA timezone for date calculations (e.g. 'Europe/London')"
    },
    "link_ids": {
      "type": "array",
      "items": {
        "type": "integer"
      },
      "description": "Filter by several link IDs at once"
    }
  },
  "get_analytics_by": {
    "browser": {
      "type": "string",
      "description": "Filter by browser name"
    },
    "referer": {
      "type": "string",
      "description": "Filter by referrer domain (e.g. 'news.ycombinator.com')"
    },
    "isp": {
      "type": "string",
      "description": "Filter by Internet Service Provider name"
    },
    "timezone": {
      "type": "string",
      "description": "IANA timezone for date calculations (e.g. 'Europe/London')"
    },
    "link_ids": {
      "type": "array",
      "items": {
        "type": "integer"
      },
      "description": "Filter by several link IDs at once"
    }
  },
  "export_clicks": {
    "browser": {
      "type": "string",
      "description": "Filter by browser name"
    },
    "unique": {
      "type": "boolean",
      "description": "Count unique clicks only (by IP)"
    },
    "referer": {
      "type": "string",
      "description": "Filter by referrer domain (e.g. 'news.ycombinator.com')"
    },
    "isp": {
      "type": "string",
      "description": "Filter by Internet Service Provider name"
    },
    "timezone": {
      "type": "string",
      "description": "IANA timezone for date calculations (e.g. 'Europe/London')"
    },
    "link_ids": {
      "type": "array",
      "items": {
        "type": "integer"
      },
      "description": "Filter by several link IDs at once"
    }
  },
  "list_links": {
    "deleted": {
      "type": "boolean",
      "description": "List soft-deleted (trashed) links instead of active ones. Use restore_links to bring them back."
    },
    "domain": {
      "type": "string",
      "description": "Only links on this exact domain (bare hostname)"
    },
    "slug": {
      "type": "string",
      "description": "Only links with this exact slug (starts with /)"
    },
    "utm_source": {
      "type": "string",
      "description": "Only links with this exact utm_source"
    },
    "utm_medium": {
      "type": "string",
      "description": "Only links with this exact utm_medium"
    },
    "utm_campaign": {
      "type": "string",
      "description": "Only links with this exact utm_campaign"
    },
    "utm_term": {
      "type": "string",
      "description": "Only links with this exact utm_term"
    },
    "utm_content": {
      "type": "string",
      "description": "Only links with this exact utm_content"
    }
  }
};

/**
 * Tools that act inside one workspace. A connection may be granted several
 * workspaces, so each of these accepts an optional `workspace_id` (default: the
 * first workspace from list_workspaces). Added here rather than on each tool so
 * the description stays identical everywhere.
 */
const WORKSPACE_SCOPED_TOOLS = new Set<string>([
  "update_workspace",
  "create_link",
  "update_link",
  "list_links",
  "batchDeleteLinks",
  "delete_link",
  "get_clicks",
  "get_analytics",
  "get_analytics_by",
  "export_clicks",
  "list_domains",
  "create_domain",
  "delete_domain",
  "update_domain_favicon",
  "search_links",
  "list_webhooks",
  "subscribe_webhook",
  "unsubscribe_webhook",
  "restore_links",
  "bulk_create_or_update_links",
  "list_folders",
  "create_folder",
  "rename_folder",
  "delete_folder",
  "move_links_to_folder",
  "get_link_history",
  "get_qr_code",
  "report_conversion",
  "list_conversions",
  "conversions_daily",
  "conversions_by_link",
  "conversion_readiness",
]);

const WORKSPACE_ID_INPUT = {
  type: "integer",
  description:
    "Which workspace to act in. Only needed when this connection has access to several workspaces: call list_workspaces to see them. Defaults to the first one listed.",
} as const;

const TOOLS = TOOLS_BASE.map((tool) => {
  const scoped = WORKSPACE_SCOPED_TOOLS.has(tool.name);
  const extra = EXTRA_INPUTS[tool.name];
  if (!scoped && !extra) return tool;
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        ...tool.inputSchema.properties,
        ...extra,
        ...(scoped ? { workspace_id: WORKSPACE_ID_INPUT } : {}),
      },
    },
  };
});

function jsonRpcResponse(id: any, result: any) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(id: any, code: number, message: string) {
  return {
    jsonrpc: "2.0",
    id,
    error: { code, message },
  };
}

// Get OAuth state from meta parameters
function getOAuthState(meta?: any): OAuthState | null {
  if (!meta?._meta?.oauth) {
    return null;
  }

  const oauth = meta._meta.oauth;
  return {
    accessToken: oauth.access_token,
    refreshToken: oauth.refresh_token,
    expiresAt: oauth.expires_at,
    scopes: oauth.scopes,
  };
}

// Check if user is authenticated
function isAuthenticated(oauthState: OAuthState | null): boolean {
  if (!oauthState?.accessToken) {
    return false;
  }

  // Check if token is expired
  if (oauthState.expiresAt && oauthState.expiresAt < Date.now()) {
    return false;
  }

  return true;
}

/** Error from the upstream Linkly API, carrying the parsed response body. */
class LinklyApiError extends Error {
  status?: number;
  body?: unknown;
  /** Times the request was re-sent before this error was thrown. */
  retries?: number;
  /**
   * Set when the API rate limited us and we stopped retrying: seconds the
   * caller should wait. Never set for quota 429s, which waiting does not clear.
   */
  retryAfterSeconds?: number;
}

/** Retry slots shared by every call in this isolate; see RetrySlots. */
const retrySlots = new RetrySlots();

async function callLinkly(
  token: string,
  method: RequestInit["method"],
  path: string,
  body: any = null,
  logCtx?: LogContext
) {
  const url = `https://app.linklyhq.com${path}`;

  const options: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: token,
    },
  };

  if (body) options.body = JSON.stringify(body);
  // Retries 429s (the API rate limits per workspace) and transient 5xx on
  // reads. The token keys the shared retry queue; it is never logged.
  const { resp, text, retries, retryAfterSeconds } = await fetchWithRetry(
    url,
    options,
    token,
    retrySlots
  );
  if (logCtx && retries > 0) logCtx.retries = (logCtx.retries ?? 0) + retries;

  if (!resp.ok) {
    // Carry the API's validation body as structured data rather than
    // concatenating it into the message. Better Stack then indexes the
    // field names (e.g. slug, domain), so failures can be grouped and
    // alerted on per-field instead of by string-matching a message.
    const err = new LinklyApiError(`Linkly API ${resp.status}:`);
    err.status = resp.status;
    err.retries = retries;
    err.retryAfterSeconds = retryAfterSeconds;
    try {
      err.body = JSON.parse(text);
    } catch {
      err.body = text;
    }
    throw err;
  }

  // Some endpoints (e.g. webhook DELETEs) reply 200 with an empty body;
  // resp.json() would throw on those and turn a successful call into -32603.
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Per-request scratch space for facts worth logging that are only discovered
 * partway through handling a tool call. Populated as a side effect and read by
 * the caller when it writes the log event.
 */
type LogContext = {
  workspace_id?: number;
  workspace_name?: string;
  /** Set when the connection can reach more than one workspace. */
  workspace_count?: number;
  /** API re-sends made while handling this call (rate limits, transient 5xx). */
  retries?: number;
};

/**
 * Resolve the workspace a tool acts on. A connection can be granted several
 * workspaces; the first one /api/v1/workspaces returns is the default, and a
 * tool call may name another with `workspace_id`. The chosen workspace is
 * returned first, so callers keep using `workspaces[0]`.
 *
 * Recording the id on logCtx here is what makes log events attributable to a
 * workspace: it is not present on the incoming request, and is only learned by
 * making this call.
 */
async function resolveWorkspaces(
  token: string,
  logCtx?: LogContext,
  requestedId?: unknown
): Promise<{ id: number; name: string }[]> {
  let workspaces = await cachedWorkspaces(token, logCtx);
  if (requestedId !== undefined && requestedId !== null && requestedId !== "") {
    const chosen = workspaces.find((w) => w.id === Number(requestedId));
    if (!chosen) {
      const err = new LinklyApiError(
        `workspace_id ${requestedId} is not one of this connection's workspaces. ` +
          `Call list_workspaces to see them: ${workspaces
            .map((w) => `${w.name} (${w.id})`)
            .join(", ")}.`
      );
      err.status = 400;
      err.body = err.message;
      throw err;
    }
    workspaces = [chosen, ...workspaces.filter((w) => w !== chosen)];
  }
  if (logCtx) {
    logCtx.workspace_id = workspaces?.[0]?.id;
    logCtx.workspace_name = workspaces?.[0]?.name;
    logCtx.workspace_count = workspaces?.length;
  }
  return workspaces;
}

type Workspaces = { id: number; name: string }[];

/**
 * Workspace lookups for the last few seconds, keyed by the full access token,
 * so one user's workspaces can never be served to another token. The cached
 * value is the in-flight promise, so a burst of parallel tool calls from one
 * token shares a single API request instead of each making its own.
 *
 * Per isolate and short-lived on purpose: it saves a request per call during
 * a burst, and a changed workspace is picked up within seconds. Failures are
 * dropped so a rate-limited lookup is retried by the next call.
 */
const WORKSPACES_TTL_MS = 10_000;
const workspaceCache = new Map<
  string,
  { expires: number; promise: Promise<Workspaces> }
>();

function cachedWorkspaces(
  token: string,
  logCtx?: LogContext
): Promise<Workspaces> {
  const now = Date.now();
  for (const [key, entry] of workspaceCache) {
    if (entry.expires <= now) workspaceCache.delete(key);
  }
  const hit = workspaceCache.get(token);
  if (hit) return hit.promise;

  const promise = callLinkly(
    token,
    "GET",
    `/api/v1/workspaces`,
    null,
    logCtx
  ) as Promise<Workspaces>;
  const entry = { expires: now + WORKSPACES_TTL_MS, promise };
  workspaceCache.set(token, entry);
  promise.catch(() => {
    if (workspaceCache.get(token) === entry) workspaceCache.delete(token);
  });
  return promise;
}

/**
 * Append the click filters present in `a` to a query string. `link_ids` goes
 * out hyphen-separated, as the API expects; unset and false values are skipped.
 */
function appendClickFilters(params: URLSearchParams, a: any, keys: string[]) {
  for (const key of keys) {
    const value = a[key];
    if (value === undefined || value === null || value === "" || value === false)
      continue;
    params.append(key, Array.isArray(value) ? value.join("-") : `${value}`);
  }
}

const CLICK_FILTER_KEYS = [
  "start",
  "end",
  "link_id",
  "link_ids",
  "country",
  "platform",
  "browser",
  "referer",
  "isp",
  "timezone",
  "unique",
  "bots",
];

/** A client-side mistake (HTTP 400 semantics) the model can read and fix. */
function badRequest(message: string): LinklyApiError {
  const err = new LinklyApiError(message);
  err.status = 400;
  err.body = message;
  return err;
}

/** Fetch a binary (image) response from the Linkly API as base64. */
async function callLinklyBinary(token: string, path: string) {
  const resp = await fetch(`https://app.linklyhq.com${path}`, {
    // The API negotiates on "json" only, so Accept needs */* or it answers 406.
    headers: { Authorization: token, Accept: "image/png, */*" },
  });
  if (!resp.ok) {
    const err = new LinklyApiError(`Linkly API ${resp.status}:`);
    err.status = resp.status;
    err.body = await resp.text();
    throw err;
  }
  const bytes = new Uint8Array(await resp.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * When a connection can reach several workspaces, say which one a result came
 * from, so the model (and the user) never has to guess where a change landed.
 * Adds one text item to a successful JSON tool result; anything else (single
 * workspace, errors, non-JSON bodies such as CSV exports) passes through as is.
 */
async function noteWorkspace(
  response: Response,
  logCtx: LogContext
): Promise<Response> {
  if (!logCtx.workspace_count || logCtx.workspace_count < 2) return response;
  try {
    const body: any = await response.clone().json();
    const content = body?.result?.content;
    if (!Array.isArray(content) || body.result.isError) return response;
    content.push({
      type: "text",
      text: `(Acted on workspace "${logCtx.workspace_name}", id ${logCtx.workspace_id}. This connection can access ${logCtx.workspace_count} workspaces; pass workspace_id to use another.)`,
    });
    return new Response(JSON.stringify(body), {
      status: response.status,
      headers: response.headers,
    });
  } catch {
    return response;
  }
}

/**
 * Server instructions sent at `initialize`. The static text always goes out. If
 * the client already presented its token, the connection's workspaces are
 * appended so the agent knows up front which ones exist and which is the
 * default. That lookup is best effort and bounded: a slow or failing API must
 * never hold up or break the handshake, so any problem falls back to the
 * static text alone.
 */
const BASE_INSTRUCTIONS =
  "Linkly is a link-management and analytics platform. Use these tools to create, update, search, and delete short links; manage custom domains and favicons; configure click webhooks; and read click analytics and exports. " +
  "A connection can be authorised for one or several Linkly workspaces. Call list_workspaces first to see which: the first is the default, and every workspace-scoped tool (create_link, list_links, search_links, list_domains, analytics, webhooks, etc.) takes an optional workspace_id to act in another one. " +
  "Links and domains belong to a single workspace, so a domain from one workspace cannot be used in another. If the user names a workspace, brand or domain that is not the default, pass its workspace_id rather than assuming; if it is unclear which workspace they mean, ask. Results say which workspace they came from when there is more than one. " +
  "Find a link's id with search_links or list_links before calling get_link, update_link, or delete_link.";

const INSTRUCTIONS_LOOKUP_TIMEOUT_MS = 1500;

// Workspace names are user-controlled text going into the agent's
// instructions: keep them to a short single line of plain characters.
function cleanWorkspaceName(name: unknown): string {
  return String(name ?? "")
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

async function buildInstructions(
  authorization: string | null,
  logCtx: LogContext
): Promise<string> {
  if (!authorization) return BASE_INSTRUCTIONS;
  try {
    const workspaces = await Promise.race([
      cachedWorkspaces(authorization, logCtx),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("workspace lookup timed out")),
          INSTRUCTIONS_LOOKUP_TIMEOUT_MS
        )
      ),
    ]);
    if (!Array.isArray(workspaces) || workspaces.length < 2) {
      return BASE_INSTRUCTIONS;
    }
    const list = workspaces
      .slice(0, 25)
      .map(
        (w, i) =>
          `${JSON.stringify(cleanWorkspaceName(w.name))} (id ${w.id})${
            i === 0 ? " [default]" : ""
          }`
      )
      .join(", ");
    return `${BASE_INSTRUCTIONS} This connection can access ${workspaces.length} workspaces: ${list}.`;
  } catch {
    return BASE_INSTRUCTIONS;
  }
}

// Handle tool execution
async function handleToolCall(
  id: string,
  { name, args }: ToolCall,
  token: string,
  logCtx?: LogContext
) {
  // const { workspaceId: WORKSPACE_ID } = env;
  // Every API call below goes through this so retries made on behalf of this
  // tool call are recorded on logCtx.
  const apiRequest = (
    t: string,
    method: RequestInit["method"],
    path: string,
    body: any = null
  ) => callLinkly(t, method, path, body, logCtx);
  switch (name) {
    case "ping": {
      const { message } = args;
      return new Response(
        JSON.stringify(
          jsonRpcResponse(id, {
            content: [
              {
                type: "text",
                text: `Hello , its working fine with message : ${message}`,
              },
            ],
            isError: false,
          })
        ),
        { headers: { "Content-Type": "application/json" } }
      );
    }
    case "test_authentication": {
      const result = await apiRequest(token, "POST", "/api/v1/test");
      return toolResult(id, result);
    }
    case "update_workspace": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "PATCH",
        `/api/v1/workspace/${workspaceID[0].id}`,
        args
      );
      // The cached lookup carries the workspace name.
      workspaceCache.delete(token);
      return toolResult(id, result);
    }
    case "create_link": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/workspace/${workspaceID[0].id}/links`,
        args
      );
      return toolResult(id, result);
    }
    case "update_link": {
      const { link_id, ...updateData } = args;
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/workspace/${workspaceID[0].id}/links`,
        { id: link_id, ...updateData }
      );
      return toolResult(id, result);
    }
    case "list_links": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const listParams = new URLSearchParams();
      if (args.page != null) listParams.append("page", `${args.page}`);
      if (args.page_size != null)
        listParams.append("page_size", `${args.page_size}`);
      if (args.search != null) listParams.append("search", `${args.search}`);
      if (args.folder != null && `${args.folder}` !== "")
        listParams.append("filter[folder]", `${args.folder}`);
      if (args.sort_by != null) listParams.append("sort_by", `${args.sort_by}`);
      if (args.sort_dir != null)
        listParams.append("sort_dir", `${args.sort_dir}`);
      const la = args as any;
      if (la.deleted) listParams.append("deleted", "true");
      for (const key of [
        "domain",
        "slug",
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content",
      ]) {
        if (la[key] != null && `${la[key]}` !== "")
          listParams.append(`filter[${key}]`, `${la[key]}`);
      }
      const listQs = listParams.toString();
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/workspace/${workspaceID[0].id}/list_links${
          listQs ? `?${listQs}` : ""
        }`
      );
      return toolResult(id, result);
    }
    case "batchDeleteLinks": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "DELETE",
        `/api/v1/workspace/${workspaceID[0].id}/links`,
        args
      );
      return toolResult(id, result);
    }
    case "delete_link": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "DELETE",
        `/api/v1/workspace/${workspaceID[0].id}/links/${args.link_id}`
      );
      return toolResult(id, result);
    }
    case "get_link": {
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/get_link/${args.link_id}`
      );
      return toolResult(id, result);
    }
    case "list_workspaces": {
      const result = await apiRequest(token, "GET", `/api/v1/workspaces`);
      return toolResult(id, result);
    }
    case "get_clicks": {
      const params = new URLSearchParams();
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      params.append("format", "json");
      if (args.link_id) params.append("link_id", `${args.link_id}`);
      const url = `/api/v1/workspace/${
        workspaceID[0].id
      }/clicks/export?${params.toString()}`;

      const result = await apiRequest(token, "GET", url);

      return toolResult(id, result);
    }
    case "get_analytics": {
      const params = new URLSearchParams();
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      if ((args as any).frequency) params.append("frequency", `${(args as any).frequency}`);
      appendClickFilters(params, args, CLICK_FILTER_KEYS);

      const queryString = params.toString();
      const url = `/api/v1/workspace/${workspaceID[0].id}/clicks${
        queryString ? `?${queryString}` : ""
      }`;
      const result = await apiRequest(token, "GET", url);

      return toolResult(id, result);
    }
    case "get_analytics_by": {
      const params = new URLSearchParams();
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      params.append("counter", `${args.counter}`);
      appendClickFilters(params, args, CLICK_FILTER_KEYS);

      const url = `/api/v1/workspace/${workspaceID[0].id}/clicks/counters/${
        args.counter
      }?${params.toString()}`;
      const result = await apiRequest(token, "GET", url);

      return toolResult(id, result);
    }
    case "export_clicks": {
      const params = new URLSearchParams();
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      params.append("format", "json");
      appendClickFilters(params, args, CLICK_FILTER_KEYS);

      const url = `/api/v1/workspace/${
        workspaceID[0].id
      }/clicks/export?${params.toString()}`;
      const result = await apiRequest(token, "GET", url);
      return toolResult(id, result);
    }

    // Domain Management
    case "list_domains": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/workspace/${workspaceID[0].id}/domains`
      );
      return toolResult(id, result);
    }
    case "create_domain": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/workspace/${workspaceID[0].id}/domains`,
        { name: args.name }
      );
      return toolResult(id, result);
    }
    case "delete_domain": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "DELETE",
        `/api/v1/workspace/${workspaceID[0].id}/domains/${args.domain_id}`
      );
      return toolResult(id, result);
    }
    case "update_domain_favicon": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "PATCH",
        `/api/v1/workspace/${workspaceID[0].id}/domains/${args.domain_id}/favicon`,
        { favicon_url: args.favicon_url }
      );
      return toolResult(id, result);
    }

    // Link Search
    case "search_links": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const params = new URLSearchParams();
      params.append("search", `${args.query}`);
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/workspace/${
          workspaceID[0].id
        }/links/export?${params.toString()}`
      );
      return toolResult(id, result);
    }

    // Workspace Webhooks
    case "list_webhooks": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/workspace/${workspaceID[0].id}/webhooks`
      );
      return toolResult(id, result);
    }
    case "subscribe_webhook": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/workspace/${workspaceID[0].id}/webhooks`,
        { url: args.url }
      );
      return toolResult(id, result);
    }
    case "unsubscribe_webhook": {
      const workspaceID = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const encodedUrl = encodeURIComponent(`${args.url}`);
      await apiRequest(
        token,
        "DELETE",
        `/api/v1/workspace/${workspaceID[0].id}/webhooks/${encodedUrl}`
      );
      return new Response(
        JSON.stringify(
          jsonRpcResponse(id, {
            content: [
              {
                type: "text",
                text: JSON.stringify({ success: true }, null, 2),
              },
            ],
            isError: false,
          })
        ),
        { headers: { "Content-Type": "application/json" } }
      );
    }
    // Link Webhooks
    case "list_link_webhooks": {
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/link/${args.link_id}/webhooks`
      );
      return toolResult(id, result);
    }
    case "subscribe_link_webhook": {
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/link/${args.link_id}/webhooks`,
        { url: args.url }
      );
      return toolResult(id, result);
    }
    case "unsubscribe_link_webhook": {
      const encodedUrl = encodeURIComponent(`${args.url}`);
      await apiRequest(
        token,
        "DELETE",
        `/api/v1/link/${args.link_id}/webhooks/${encodedUrl}`
      );
      return new Response(
        JSON.stringify(
          jsonRpcResponse(id, {
            content: [
              {
                type: "text",
                text: JSON.stringify({ success: true }, null, 2),
              },
            ],
            isError: false,
          })
        ),
        { headers: { "Content-Type": "application/json" } }
      );
    }
    // Restore, bulk, folders, history, QR codes
    case "restore_links": {
      const a = args as any;
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/workspace/${ws[0].id}/links/restore`,
        { ids: a.ids }
      );
      return toolResult(id, result);
    }
    case "bulk_create_or_update_links": {
      const a = args as any;
      if (!Array.isArray(a.links) || a.links.length === 0)
        throw badRequest("links must be a non-empty array of link objects.");
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/links?workspace_id=${ws[0].id}`,
        a.links
      );
      return toolResult(id, result);
    }
    case "list_folders": {
      const ws = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/workspace/${ws[0].id}/folders`
      );
      return toolResult(id, result);
    }
    case "create_folder": {
      const a = args as any;
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/workspace/${ws[0].id}/folders`,
        { name: a.name }
      );
      return toolResult(id, result);
    }
    case "rename_folder": {
      const a = args as any;
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const result = await apiRequest(
        token,
        "PATCH",
        `/api/v1/workspace/${ws[0].id}/folders/${a.folder_id}`,
        { name: a.name }
      );
      return toolResult(id, result);
    }
    case "delete_folder": {
      const a = args as any;
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const result = await apiRequest(
        token,
        "DELETE",
        `/api/v1/workspace/${ws[0].id}/folders/${a.folder_id}`
      );
      return toolResult(id, result ?? { ok: true });
    }
    case "move_links_to_folder": {
      const a = args as any;
      // The API treats a missing folder as a malformed request, never as "unfile
      // these links"; require the caller to say so explicitly with null.
      if (a.folder === undefined)
        throw badRequest(
          "folder is required: pass a folder name, or null to take the links out of their folder."
        );
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/workspace/${ws[0].id}/links/move`,
        { ids: a.ids, folder: a.folder }
      );
      return toolResult(id, result);
    }
    case "get_link_history": {
      const a = args as any;
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const qs = a.before ? `?before=${encodeURIComponent(`${a.before}`)}` : "";
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/workspace/${ws[0].id}/links/${a.link_id}/history${qs}`
      );
      return toolResult(id, result);
    }
    case "get_qr_code": {
      const a = args as any;
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const params = new URLSearchParams({ workspace_id: `${ws[0].id}` });
      for (const key of [
        "size",
        "fgColor",
        "bgColor",
        "qrStyle",
        "eyeStyle",
        "eyeColorInner",
        "eyeColorOuter",
      ]) {
        if (a[key] != null && `${a[key]}` !== "") params.append(key, `${a[key]}`);
      }
      const data = await callLinklyBinary(
        token,
        `/api/v1/link/${a.link_id}/qr/png?${params.toString()}`
      );
      return new Response(
        JSON.stringify(
          jsonRpcResponse(id, {
            content: [
              { type: "image", data, mimeType: "image/png" },
              { type: "text", text: `QR code for link ${a.link_id}` },
            ],
            isError: false,
          })
        ),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    // Conversions
    case "report_conversion": {
      const { workspace_id: requested, ...body } = args as any;
      const ws = await resolveWorkspaces(token, logCtx, requested);
      const result = await apiRequest(
        token,
        "POST",
        `/api/v1/conversions?workspace_id=${ws[0].id}`,
        body
      );
      return toolResult(id, result);
    }
    case "list_conversions": {
      const a = args as any;
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const params = new URLSearchParams({ workspace_id: `${ws[0].id}` });
      for (const key of ["limit", "after", "since"]) {
        if (a[key] != null && `${a[key]}` !== "") params.append(key, `${a[key]}`);
      }
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/conversions?${params.toString()}`
      );
      return toolResult(id, result);
    }
    case "conversions_daily":
    case "conversions_by_link": {
      const a = args as any;
      const ws = await resolveWorkspaces(token, logCtx, a.workspace_id);
      const params = new URLSearchParams({
        workspace_id: `${ws[0].id}`,
        from: `${a.from}`,
        to: `${a.to}`,
      });
      appendClickFilters(params, a, ["link_id", "country", "platform", "bots"]);
      const path = name === "conversions_daily" ? "daily" : "by_link";
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/conversions/${path}?${params.toString()}`
      );
      return toolResult(id, result);
    }
    case "conversion_readiness": {
      const ws = await resolveWorkspaces(token, logCtx, (args as any).workspace_id);
      const result = await apiRequest(
        token,
        "GET",
        `/api/v1/conversions/readiness?workspace_id=${ws[0].id}`
      );
      return toolResult(id, result);
    }
    default:
      return new Response(
        JSON.stringify(
          jsonRpcResponse(id, {
            content: [{ type: "text", text: `Unknown tool: ${name}` }],
            isError: true,
          })
        ),
        { headers: { "Content-Type": "application/json" } }
      );
  }
}

// ============================================================================
// OAuth proxy helpers
// ============================================================================
//
// The Linkly Phoenix app at app.linklyhq.com only supports OAuth 2.0
// authorization_code grant with pre-registered confidential clients — no DCR,
// no PKCE, no refresh_token, and no localhost redirect URIs. The MCP SDK needs
// all of those. So this Worker stands in as a self-contained OAuth proxy:
//
//   1. /register   — RFC 7591 dynamic client registration (returns a synthetic
//                    public client_id; we don't track it).
//   2. /authorize  — Wraps the MCP client's redirect_uri + PKCE challenge into
//                    a signed `state`, then redirects to the upstream Linkly
//                    authorize page using the worker's pre-registered
//                    confidential client (LINKLY_CLIENT_ID/SECRET).
//   3. /oauth/callback — Receives the upstream code, exchanges it for an
//                    upstream access_token, mints its own signed authorization
//                    code wrapping the access_token, and redirects to the
//                    original MCP client redirect_uri.
//   4. /token      — Verifies the worker's auth code + PKCE code_verifier,
//                    returns the wrapped upstream access_token.
//
// Worker-issued auth codes embed the token directly so no server-side state is
// needed. They're HMAC-signed with SIGNING_SECRET and short-lived.

interface MCPEnv {
  LINKLY_CLIENT_ID: string;
  LINKLY_CLIENT_SECRET: string;
  SIGNING_SECRET: string;
  // Optional Better Stack (Telemetry) log shipping — see logToBetterStack.
  // BETTERSTACK_INGEST_URL is a committed plaintext var; the source token is
  // an encrypted secret (`wrangler secret put BETTERSTACK_SOURCE_TOKEN`).
  BETTERSTACK_INGEST_URL?: string;
  BETTERSTACK_SOURCE_TOKEN?: string;
  // Populated by the version_metadata binding in wrangler.jsonc.
  CF_VERSION_METADATA?: { id: string; tag?: string; timestamp?: string };
}

/**
 * Identifies this codebase in Better Stack. The source is shared with other
 * emitters, so every event carries it to make "who logged this?" answerable
 * by filtering rather than inference.
 */
const LOG_SERVICE = "linkly-mcp-server-worker";

/**
 * Ship a structured log event to Better Stack via its HTTP ingestion
 * endpoint. Fire-and-forget through ctx.waitUntil so it never blocks or
 * fails the MCP response — a logging outage must not take the server down.
 * No-ops when the source isn't configured, so the worker still runs in
 * local dev and forks without Better Stack credentials.
 */
function logToBetterStack(
  env: MCPEnv,
  ctx: ExecutionContext,
  event: Record<string, unknown>
): void {
  const url = env.BETTERSTACK_INGEST_URL;
  const token = env.BETTERSTACK_SOURCE_TOKEN;
  if (!url || !token) return;

  const body = JSON.stringify({
    dt: new Date().toISOString(),
    service: LOG_SERVICE,
    version: env.CF_VERSION_METADATA?.id,
    version_tag: env.CF_VERSION_METADATA?.tag,
    ...event,
  });
  ctx.waitUntil(
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body,
    }).catch(() => {
      // Swallow — a failed log must never surface on the request path.
    })
  );
}

/**
 * What a signed client_id carries. The worker has no storage, so the
 * registration IS the identifier: `/register` signs this with SIGNING_SECRET
 * and hands it back as the client_id, and `/authorize` verifies it. Same
 * trick already used for `state` and authorization codes.
 */
interface ClientReg {
  ru: string[]; // registered redirect_uris
  cn?: string; // client_name the client declared at registration (self-asserted)
  iat: number;
}

const CLIENT_ID_PREFIX = "mcpc_";

/**
 * RFC 8252 §7.3: a native client's loopback redirect may use a different port
 * at authorize time than it registered, and servers MUST allow that. Compare
 * loopback URIs with the port removed; everything else must match exactly.
 */
function normalizeRedirect(raw: string): string {
  try {
    const u = new URL(raw);
    const h = u.hostname;
    if (h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1") {
      u.port = "";
      return u.toString();
    }
    return raw;
  } catch {
    return raw;
  }
}

function redirectMatches(registered: string[], presented: string): boolean {
  if (registered.includes(presented)) return true;
  const p = normalizeRedirect(presented);
  return registered.some((r) => normalizeRedirect(r) === p);
}

/**
 * Break a client-supplied redirect_uri into the fields we need to decide how
 * to enforce redirect binding later, without assuming it parses. Deliberately
 * records the full URI: it is client-supplied, non-secret, and the exact
 * string is what any future exact-match rule would be compared against.
 *
 * `loopback` follows RFC 8252 §7.3 — loopback redirects may vary their port
 * between registration and use, so a naive exact match would break native
 * clients. We log `port` separately to size that population.
 */
function describeRedirectUri(raw: string | null): Record<string, unknown> {
  if (!raw) return { redirect_uri: null, redirect_parsed: false };
  try {
    const u = new URL(raw);
    const host = u.hostname;
    return {
      redirect_uri: raw,
      redirect_parsed: true,
      redirect_scheme: u.protocol.replace(/:$/, ""),
      redirect_host: host,
      redirect_port: u.port || null,
      redirect_loopback:
        host === "localhost" || host === "127.0.0.1" || host === "[::1]",
    };
  } catch {
    // Custom-scheme redirects (vscode://, cursor://) mostly do parse, but
    // anything that does not still needs to show up in the data.
    return { redirect_uri: raw, redirect_parsed: false };
  }
}

function b64uEncode(data: Uint8Array | string): string {
  const bytes =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  let str = "";
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64uDecode(str: string): Uint8Array {
  let s = str.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function hmacSign(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload)
  );
  return b64uEncode(new Uint8Array(sig));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

async function signPayload<T>(secret: string, payload: T): Promise<string> {
  const encoded = b64uEncode(JSON.stringify(payload));
  const sig = await hmacSign(secret, encoded);
  return `${encoded}.${sig}`;
}

async function verifyPayload<T = any>(
  secret: string,
  token: string
): Promise<T | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = await hmacSign(secret, encoded);
  if (!constantTimeEqual(expected, sig)) return null;
  try {
    const json = new TextDecoder().decode(b64uDecode(encoded));
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

async function verifyPKCE(
  verifier: string,
  challenge: string,
  method: string
): Promise<boolean> {
  if (method === "plain") return verifier === challenge;
  if (method === "S256") {
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(verifier)
    );
    return b64uEncode(new Uint8Array(hash)) === challenge;
  }
  return false;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

const UPSTREAM = "https://app.linklyhq.com";
const SELF_ORIGIN = "https://mcp.linklyhq.com";
const CALLBACK_PATH = "/oauth/callback";

interface AuthState {
  rd: string; // MCP client redirect_uri
  st?: string; // MCP client state
  cc?: string; // PKCE code_challenge
  ccm?: string; // PKCE code_challenge_method
  cn?: string; // client_name declared at registration (self-asserted)
  rh?: string; // hostname of the MCP client's redirect_uri
  exp: number;
}

interface AuthCodePayload {
  at: string; // upstream access_token
  rd: string; // MCP client redirect_uri (for binding)
  cc?: string;
  ccm?: string;
  exp: number;
}

export default {
  async fetch(request: Request, env: MCPEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Fail loud if the upstream OAuth credentials are missing, instead of
    // silently forwarding `client_id=undefined` to Linkly (which returns
    // invalid_client and looks like an upstream fault). This masked a 3-week
    // outage in June 2026 after the creds were moved from hardcoded to env
    // but never set on the deployment. A 500 here surfaces in observability.
    if (
      (url.pathname === "/authorize" || url.pathname === CALLBACK_PATH) &&
      (!env.LINKLY_CLIENT_ID || !env.LINKLY_CLIENT_SECRET)
    ) {
      return jsonResponse(
        {
          error: "server_error",
          error_description:
            "MCP OAuth is misconfigured: LINKLY_CLIENT_ID / LINKLY_CLIENT_SECRET not set",
        },
        500
      );
    }

    // ------------------------------------------------------------------
    // OAuth callback — Linkly redirects here after the user approves
    // ------------------------------------------------------------------
    if (url.pathname === CALLBACK_PATH && request.method === "GET") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const upstreamError = url.searchParams.get("error");

      if (upstreamError) {
        return new Response(
          `OAuth error from Linkly: ${upstreamError}`,
          { status: 400, headers: { "Content-Type": "text/plain" } }
        );
      }
      if (!code || !state) {
        return new Response("Missing code or state", { status: 400 });
      }

      const authState = await verifyPayload<AuthState>(
        env.SIGNING_SECRET,
        state
      );
      if (!authState || authState.exp < Date.now()) {
        return new Response("Invalid or expired state", { status: 400 });
      }

      // Exchange the upstream code for an upstream access token using the
      // worker's pre-registered client credentials.
      const tokenForm = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: `${SELF_ORIGIN}${CALLBACK_PATH}`,
        client_id: env.LINKLY_CLIENT_ID,
        client_secret: env.LINKLY_CLIENT_SECRET,
      });
      // Tell Shortr which end client this token is for, so it can label the
      // access token (the worker is one confidential client for all of them).
      if (authState.cn) tokenForm.set("mcp_client_name", authState.cn);
      if (authState.rh) tokenForm.set("mcp_redirect_host", authState.rh);

      const upstreamResp = await fetch(`${UPSTREAM}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: tokenForm.toString(),
      });

      if (!upstreamResp.ok) {
        const text = await upstreamResp.text();
        console.log("Upstream token exchange failed:", upstreamResp.status, text);
        logToBetterStack(env, ctx, {
          level: "error",
          message: "upstream_token_exchange_failed",
          status: upstreamResp.status,
          detail: text,
        });
        return new Response(
          `Upstream token exchange failed (${upstreamResp.status}): ${text}`,
          { status: 502, headers: { "Content-Type": "text/plain" } }
        );
      }

      const upstreamToken = (await upstreamResp.json()) as {
        access_token: string;
        token_type?: string;
        scope?: string;
      };

      // Mint a worker auth code wrapping the upstream token. Short TTL since
      // the MCP client should redeem it within seconds.
      const authCode = await signPayload<AuthCodePayload>(env.SIGNING_SECRET, {
        at: upstreamToken.access_token,
        rd: authState.rd,
        cc: authState.cc,
        ccm: authState.ccm,
        exp: Date.now() + 5 * 60 * 1000,
      });

      // Redirect back to the MCP client's original redirect_uri.
      const finalRedirect = new URL(authState.rd);
      finalRedirect.searchParams.set("code", authCode);
      if (authState.st) finalRedirect.searchParams.set("state", authState.st);
      return Response.redirect(finalRedirect.toString(), 302);
    }

    // ------------------------------------------------------------------
    // ChatGPT app verification challenge (unchanged)
    // ------------------------------------------------------------------
    if (
      url.pathname === "/.well-known/openai-apps-challenge" &&
      request.method === "GET"
    ) {
      return new Response("cIb4e-RR-9Sn82Ewkgjp6OcJrN1BvPcdLEtYUjUzDBA");
    }

    // ------------------------------------------------------------------
    // RFC 9728 — OAuth 2.0 Protected Resource Metadata
    // ------------------------------------------------------------------
    if (
      url.pathname === "/.well-known/oauth-protected-resource" &&
      request.method === "GET"
    ) {
      return jsonResponse({
        resource: SELF_ORIGIN,
        authorization_servers: [SELF_ORIGIN],
        scopes_supported: ["full_access"],
        bearer_methods_supported: ["header"],
      });
    }

    // ------------------------------------------------------------------
    // RFC 8414 — OAuth 2.0 Authorization Server Metadata
    // ------------------------------------------------------------------
    if (
      url.pathname === "/.well-known/oauth-authorization-server" &&
      request.method === "GET"
    ) {
      return jsonResponse({
        issuer: SELF_ORIGIN,
        authorization_endpoint: `${SELF_ORIGIN}/authorize`,
        token_endpoint: `${SELF_ORIGIN}/token`,
        registration_endpoint: `${SELF_ORIGIN}/register`,
        revocation_endpoint: `${UPSTREAM}/oauth/revoke`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code"],
        token_endpoint_auth_methods_supported: [
          "none",
          "client_secret_post",
          "client_secret_basic",
        ],
        code_challenge_methods_supported: ["S256"],
        scopes_supported: ["full_access"],
      });
    }

    // ------------------------------------------------------------------
    // RFC 7591 — Dynamic Client Registration
    //
    // We don't actually track per-client metadata; PKCE is the security
    // boundary. We hand back a synthetic public client_id so the MCP SDK
    // can move past discovery.
    // ------------------------------------------------------------------
    if (url.pathname === "/register" && request.method === "POST") {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        // tolerate empty body
      }
      const registeredRedirects: string[] = Array.isArray(body.redirect_uris)
        ? body.redirect_uris.filter((u: unknown) => typeof u === "string")
        : [];

      // The client_id carries its own registration, signed. A client that
      // registers no redirect_uris has nothing to bind, so it keeps the old
      // unbound shape and takes the grace path at /authorize.
      // The declared client_name rides along in the signed id so /authorize
      // can pass it upstream and Shortr can label the access token with it.
      // Self-asserted, so it is an analytics label and never used for a
      // security decision.
      const declaredName =
        typeof body.client_name === "string"
          ? body.client_name.trim().slice(0, 100) || undefined
          : undefined;
      const clientId = registeredRedirects.length
        ? CLIENT_ID_PREFIX +
          (await signPayload<ClientReg>(env.SIGNING_SECRET, {
            ru: registeredRedirects,
            cn: declaredName,
            iat: Date.now(),
          }))
        : `mcp-${crypto.randomUUID()}`;

      // Instrumentation only — nothing here rejects. Sizes the populations
      // that a future redirect_uri/client binding would have to accommodate:
      // clients registering zero redirect_uris (today silently defaulted to
      // []), and loopback clients whose port may drift before /authorize.
      logToBetterStack(env, ctx, {
        level: "info",
        message: "oauth_register",
        client_id: clientId,
        client_name: body.client_name ?? null,
        redirect_uris: registeredRedirects,
        redirect_uri_count: registeredRedirects.length,
        redirect_uris_empty: registeredRedirects.length === 0,
        redirects: registeredRedirects.map((r) => describeRedirectUri(r)),
        token_endpoint_auth_method: body.token_endpoint_auth_method ?? null,
        grant_types: body.grant_types ?? null,
        ua: request.headers.get("User-Agent") ?? null,
      });

      return jsonResponse(
        {
          client_id: clientId,
          client_id_issued_at: Math.floor(Date.now() / 1000),
          redirect_uris: body.redirect_uris ?? [],
          grant_types: ["authorization_code"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
          client_name: body.client_name ?? "Linkly MCP Client",
        },
        201
      );
    }

    // ------------------------------------------------------------------
    // /authorize — wrap MCP redirect + PKCE in a signed state and forward
    // to upstream Linkly using our pre-registered client_id.
    // ------------------------------------------------------------------
    if (url.pathname === "/authorize" && request.method === "GET") {
      const redirectUri = url.searchParams.get("redirect_uri");
      const responseType = url.searchParams.get("response_type") ?? "code";
      const codeChallenge = url.searchParams.get("code_challenge") ?? undefined;
      const codeChallengeMethod =
        url.searchParams.get("code_challenge_method") ?? undefined;
      const mcpState = url.searchParams.get("state") ?? undefined;
      const clientId = url.searchParams.get("client_id");

      // Instrumentation only — logged before the validations below so that
      // requests this endpoint already rejects are counted too. `client_id`
      // is currently ignored by this handler entirely (/register does not
      // persist anything), so this is the first visibility into whether real
      // clients even send one, and whether they send a redirect_uri matching
      // what they registered. `state` is deliberately not logged.
      logToBetterStack(env, ctx, {
        level: "info",
        message: "oauth_authorize",
        client_id: clientId,
        client_id_present: clientId !== null,
        // Every id minted so far has this shape and carries no bound redirect
        // list, so this marks the population a grace window would need to
        // keep accepting.
        client_id_legacy_shape: clientId ? clientId.startsWith("mcp-") : false,
        response_type: responseType,
        pkce_present: codeChallenge !== undefined,
        code_challenge_method: codeChallengeMethod ?? null,
        scope: url.searchParams.get("scope") ?? null,
        ua: request.headers.get("User-Agent") ?? null,
        ...describeRedirectUri(redirectUri),
      });

      if (!redirectUri) {
        return new Response("Missing redirect_uri", { status: 400 });
      }
      if (responseType !== "code") {
        return new Response("Only response_type=code is supported", {
          status: 400,
        });
      }
      // Redirect binding. A signed client_id carries the redirect_uris its
      // owner registered, so we can require the presented one to be among
      // them without any storage. An unsigned (legacy) or absent client_id
      // cannot be checked — those take the grace path: allowed, but logged,
      // so the population can be sized before this is tightened.
      //
      // Registration stays open to anyone. This only requires a client to use
      // the redirect_uri it registered itself; it is not an allowlist and
      // nothing is approved by us.
      let clientName: string | undefined;
      if (clientId && clientId.startsWith(CLIENT_ID_PREFIX)) {
        const reg = await verifyPayload<ClientReg>(
          env.SIGNING_SECRET,
          clientId.slice(CLIENT_ID_PREFIX.length)
        );
        if (!reg) {
          logToBetterStack(env, ctx, {
            level: "warn",
            message: "oauth_binding_reject",
            reason: "unverifiable_client_id",
            client_id: clientId,
            redirect_uri: redirectUri,
          });
          return new Response("Invalid client_id", { status: 400 });
        }
        clientName = reg.cn;
        if (!redirectUri || !redirectMatches(reg.ru, redirectUri)) {
          logToBetterStack(env, ctx, {
            level: "warn",
            message: "oauth_binding_reject",
            reason: "redirect_uri_not_registered",
            client_id: clientId,
            redirect_uri: redirectUri,
            registered_redirect_uris: reg.ru,
          });
          return new Response(
            "redirect_uri does not match this client's registration",
            { status: 400 }
          );
        }
      } else {
        logToBetterStack(env, ctx, {
          level: "info",
          message: "oauth_binding_grace",
          reason: clientId ? "legacy_client_id" : "no_client_id",
          client_id: clientId,
          redirect_uri: redirectUri,
        });
      }

      // PKCE is mandatory. It was previously enforced only when the caller
      // volunteered a challenge, which let anyone opt out by simply omitting
      // the parameter. Every observed client sends S256 already, and the
      // server metadata has only ever advertised S256.
      //
      // NB this does not by itself stop an attacker-chosen redirect_uri: an
      // attacker who starts the flow runs their own challenge and verifier,
      // so PKCE is satisfied and the code still lands wherever they asked.
      // Binding redirect_uri to the registering client is the fix for that;
      // this closes the downgrade, nothing more.
      if (!codeChallenge) {
        return new Response(
          "Missing code_challenge — PKCE is required (S256)",
          { status: 400 }
        );
      }
      // RFC 7636 §4.3: an absent code_challenge_method means "plain", which
      // we do not support, so it must be stated explicitly.
      if (codeChallengeMethod !== "S256") {
        return new Response(
          "Only S256 code_challenge_method is supported",
          { status: 400 }
        );
      }

      let redirectHost: string | undefined;
      try {
        redirectHost = new URL(redirectUri).hostname || undefined;
      } catch {
        // describeRedirectUri already logged an unparseable redirect_uri
      }

      const authState = await signPayload<AuthState>(env.SIGNING_SECRET, {
        rd: redirectUri,
        st: mcpState,
        cc: codeChallenge,
        ccm: codeChallengeMethod,
        cn: clientName,
        rh: redirectHost,
        exp: Date.now() + 10 * 60 * 1000,
      });

      const target = new URL(`${UPSTREAM}/oauth/authorize`);
      target.searchParams.set("client_id", env.LINKLY_CLIENT_ID);
      target.searchParams.set("redirect_uri", `${SELF_ORIGIN}${CALLBACK_PATH}`);
      target.searchParams.set("response_type", "code");
      target.searchParams.set("state", authState);
      // Let the consent screen say which app is asking. Both are self-declared
      // by the client at /register (the host comes from its bound redirect_uri),
      // so Linkly shows them as unverified. Older Phoenix builds ignore them.
      if (clientName) target.searchParams.set("mcp_client_name", clientName);
      if (redirectHost) target.searchParams.set("mcp_redirect_host", redirectHost);
      const scope = url.searchParams.get("scope");
      if (scope) target.searchParams.set("scope", scope);

      return Response.redirect(target.toString(), 302);
    }

    // ------------------------------------------------------------------
    // /token — exchange the worker's signed auth code (verifying PKCE) for
    // the upstream access_token wrapped inside.
    // ------------------------------------------------------------------
    if (url.pathname === "/token" && request.method === "POST") {
      const ctype = request.headers.get("Content-Type") || "";
      let params: URLSearchParams;
      if (ctype.includes("application/json")) {
        const body = (await request.json()) as Record<string, string>;
        params = new URLSearchParams(body as any);
      } else {
        params = new URLSearchParams(await request.text());
      }

      const grantType = params.get("grant_type");
      if (grantType !== "authorization_code") {
        return jsonResponse(
          {
            error: "unsupported_grant_type",
            error_description: "Only authorization_code is supported",
          },
          400
        );
      }
      const code = params.get("code");
      const redirectUri = params.get("redirect_uri");
      const codeVerifier = params.get("code_verifier");
      if (!code || !redirectUri) {
        return jsonResponse(
          {
            error: "invalid_request",
            error_description: "Missing code or redirect_uri",
          },
          400
        );
      }

      const payload = await verifyPayload<AuthCodePayload>(
        env.SIGNING_SECRET,
        code
      );
      if (!payload || payload.exp < Date.now()) {
        return jsonResponse(
          {
            error: "invalid_grant",
            error_description: "Invalid or expired authorization code",
          },
          400
        );
      }
      if (payload.rd !== redirectUri) {
        return jsonResponse(
          {
            error: "invalid_grant",
            error_description: "redirect_uri does not match",
          },
          400
        );
      }
      // A code minted without a challenge can only come from the pre-PKCE
      // /authorize, so refuse it rather than falling back to no verification.
      // Codes live 5 minutes, so this can only affect a flow already in
      // flight across the deploy that introduced mandatory PKCE.
      if (!payload.cc) {
        return jsonResponse(
          {
            error: "invalid_grant",
            error_description:
              "Authorization code was not bound to a PKCE challenge",
          },
          400
        );
      }
      if (!codeVerifier) {
        return jsonResponse(
          {
            error: "invalid_request",
            error_description: "Missing code_verifier",
          },
          400
        );
      }
      const pkceOk = await verifyPKCE(
        codeVerifier,
        payload.cc,
        payload.ccm || "S256"
      );
      if (!pkceOk) {
        return jsonResponse(
          {
            error: "invalid_grant",
            error_description: "PKCE verification failed",
          },
          400
        );
      }

      // Linkly issues no expires_in or refresh_token. Advertise a long TTL so
      // MCP clients don't try to refresh prematurely; if the underlying token
      // is rejected, the client will re-run the full auth flow.
      return jsonResponse({
        access_token: payload.at,
        token_type: "Bearer",
        expires_in: 60 * 60 * 24 * 365,
        scope: "full_access",
      });
    }

    // ------------------------------------------------------------------
    // CORS preflight (browsers + some MCP clients send this)
    // ------------------------------------------------------------------
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers":
            "Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    const apiKey = url.searchParams.get("apiKey") || "";
    const workspaceId = url.searchParams.get("workspaceId") || "";

    // ------------------------------------------------------------------
    // GET / — MCP Streamable HTTP optionally lets clients open a long
    // lived SSE stream via GET. We don't initiate server→client messages,
    // so per spec we return 405 with Accept-Post so the client falls back
    // to POST cleanly. Browsers without an event-stream Accept get the
    // human-readable welcome text.
    // ------------------------------------------------------------------
    if (url.pathname === "/" && request.method === "GET") {
      const accept = request.headers.get("Accept") || "";
      if (accept.includes("text/event-stream")) {
        return new Response(null, {
          status: 405,
          headers: {
            Allow: "POST",
            "Accept-Post": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        });
      }
      return new Response(
        "Linkly MCP Server. For documentation please visit https://linklyhq.com/support/mcp-server",
        {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Accept-Post": "application/json",
          },
        }
      );
    }

    // if (!apiKey || !workspaceId) {
    //   return new Response(
    //     JSON.stringify({ error: "Missing api key or workspaceId" }),
    //     { status: 400, headers: { "Content-Type": "application/json" } }
    //   );
    // }

    // MCP endpoint
    if (request.method === "POST") {
      let body: any;
      try {
        body = await request.json();
      } catch {
        return new Response(
          JSON.stringify(jsonRpcError(null, -32700, "Parse error")),
          { status: 400 }
        );
      }

      const { id, method, params } = body;
      // First 8 chars only — enough to correlate a log line back to a user
      // with a prefix match against the tokens table, far too little to be a
      // usable credential if the log store is ever exposed.
      const tokenPrefix =
        (request.headers.get("Authorization") || "")
          .replace(/^Bearer\s+/i, "")
          .slice(0, 8) || undefined;

      // Filled in during tool dispatch, then read by the completion and error
      // logs below. Declared out here so the catch block can still see whatever
      // was resolved before the failure.
      const logCtx: LogContext = {};

      logToBetterStack(env, ctx, {
        level: "info",
        message: "mcp_request",
        method,
        tool: method === "tools/call" ? params?.name : undefined,
        // Full argument values, per explicit request. Note these can include
        // destination URLs, which sometimes carry tokens in query strings.
        args: method === "tools/call" ? params?.arguments : undefined,
        // Which MCP client is calling (Claude, ChatGPT, Cursor, ...).
        client: params?.clientInfo?.name,
        client_version: params?.clientInfo?.version,
        token_prefix: tokenPrefix,
        // Explicit, because a missing token_prefix is ambiguous: most traffic
        // is pre-auth discovery (initialize/tools/list are served without a
        // token; only tools/call requires one), so "no user" is the normal
        // case rather than a failure to capture one.
        has_auth: tokenPrefix !== undefined,
        // Correlators that work before a user authenticates: identifies the
        // calling software, and groups a session's requests together.
        user_agent: request.headers.get("User-Agent") || undefined,
        session: request.headers.get("Mcp-Session-Id") || undefined,
      });
      try {
        const oauthState = getOAuthState(params);
        // ---- initialize ----
        if (method === "initialize") {
          // Per the MCP spec, the server should echo back the client's
          // requested protocolVersion when it can support it. We support
          // the two most-deployed revisions; anything else falls back to
          // the latest we know.
          const SUPPORTED_PROTOCOL_VERSIONS = [
            "2025-06-18",
            "2025-03-26",
            "2024-11-05",
          ];
          const requested = params?.protocolVersion;
          const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : "2025-06-18";

          return new Response(
            JSON.stringify(
              jsonRpcResponse(id, {
                protocolVersion,
                capabilities: {
                  tools: { listChanged: false },
                },
                serverInfo: {
                  name: "linkly",
                  title: "Linkly",
                  version: "2.0.0",
                  websiteUrl: "https://linklyhq.com",
                  icons: [
                    { src: "https://mcp.linklyhq.com/icons/icon-16x16.png", mimeType: "image/png", size: "16x16" },
                    { src: "https://mcp.linklyhq.com/icons/icon-32x32.png", mimeType: "image/png", size: "32x32" },
                    { src: "https://mcp.linklyhq.com/icons/icon-48x48.png", mimeType: "image/png", size: "48x48" },
                    { src: "https://mcp.linklyhq.com/icons/icon-64x64.png", mimeType: "image/png", size: "64x64" },
                    { src: "https://mcp.linklyhq.com/icons/icon-128x128.png", mimeType: "image/png", size: "128x128" },
                    { src: "https://mcp.linklyhq.com/icons/icon-256x256.png", mimeType: "image/png", size: "256x256" },
                  ],
                },
                instructions: await buildInstructions(
                  request.headers.get("Authorization"),
                  logCtx
                ),
              })
            ),
            { headers: { "Content-Type": "application/json" } }
          );
        }

        // ---- ping ----
        // Spec-required utility method: the server must answer with an empty
        // result. This previously fell through to "Method not found", which
        // reads as a dead server to uptime monitors and to the directory
        // crawlers that probe it right after initialize.
        if (method === "ping") {
          return new Response(JSON.stringify(jsonRpcResponse(id, {})), {
            headers: { "Content-Type": "application/json" },
          });
        }

        // ---- notifications/* ----
        // Notifications carry no id and expect no response. Match the whole
        // namespace rather than just notifications/initialized: clients also
        // send roots/list_changed and cancelled, both of which used to 404.
        // 202 with an empty body is what the Streamable HTTP spec requires.
        if (typeof method === "string" && method.startsWith("notifications/")) {
          return new Response(null, { status: 202 });
        }

        // ---- tools/list ----
        if (method === "tools/list") {
          return new Response(
            JSON.stringify(
              jsonRpcResponse(id, {
                tools: TOOLS,
              })
            ),
            { headers: { "Content-Type": "application/json" } }
          );
        }

        // ---- resources/list, prompts/list ----
        // We expose neither, but directory scanners (Smithery, Glama, …) and
        // some clients probe these right after initialize regardless of the
        // advertised capabilities. Answering with empty lists is spec-correct;
        // falling through to -32601 made the scan log a "Failed to list
        // resources" error against an otherwise healthy server.
        if (method === "resources/list") {
          return new Response(
            JSON.stringify(jsonRpcResponse(id, { resources: [] })),
            { headers: { "Content-Type": "application/json" } }
          );
        }
        if (method === "prompts/list") {
          return new Response(
            JSON.stringify(jsonRpcResponse(id, { prompts: [] })),
            { headers: { "Content-Type": "application/json" } }
          );
        }

        // ---- tools/call ----
        if (method === "tools/call") {
          const name = params?.name;
          const args = params?.arguments || {};
          if (request.headers.get("Authorization") === null) {
            // RFC 9728 §5.1: WWW-Authenticate must point at the protected
            // resource metadata so the MCP SDK can start the OAuth flow.
            return new Response(
              JSON.stringify(jsonRpcError(null, -32001, "Unauthenticated")),
              {
                status: 401,
                headers: {
                  "Content-Type": "application/json",
                  "WWW-Authenticate": `Bearer error="invalid_token", error_description="No access token provided", resource_metadata="${SELF_ORIGIN}/.well-known/oauth-protected-resource"`,
                  "Access-Control-Allow-Origin": "*",
                },
              }
            );
          }

          const startedAt = Date.now();
          const toolResponse = await handleToolCall(
            id,
            { name, args },
            request.headers.get("Authorization")!,
            logCtx
          );
          const annotated = await noteWorkspace(toolResponse, logCtx);
          logToBetterStack(env, ctx, {
            level: "info",
            message: "tool_call_complete",
            tool: name,
            duration_ms: Date.now() - startedAt,
            token_prefix: tokenPrefix,
            workspace_id: logCtx.workspace_id,
            workspace_name: logCtx.workspace_name,
            retries: logCtx.retries ?? 0,
          });
          return annotated;
        }

        // ---- method not found ----
        return new Response(
          JSON.stringify(jsonRpcError(id, -32601, "Method not found")),
          { status: 404 }
        );
      } catch (e: any) {
        console.log(e);
        logToBetterStack(env, ctx, {
          level: "error",
          message: "mcp_error",
          method,
          tool: method === "tools/call" ? params?.name : undefined,
          args: method === "tools/call" ? params?.arguments : undefined,
          token_prefix: tokenPrefix,
          // May be unset if the failure happened before the workspace lookup.
          workspace_id: logCtx.workspace_id,
          workspace_name: logCtx.workspace_name,
          error: String(e?.message ?? e),
          // Present only for upstream API failures (see LinklyApiError).
          error_json: e instanceof LinklyApiError ? e.body : undefined,
          status: e instanceof LinklyApiError ? e.status : undefined,
          // Re-sends before giving up, summed over the tool call's requests.
          retries: logCtx.retries ?? 0,
          retry_after:
            e instanceof LinklyApiError ? e.retryAfterSeconds : undefined,
          stack: e?.stack,
        });
        // Upstream API rejections (4xx validation, auth, limits) are tool
        // execution failures, not protocol errors: return them as a normal
        // tools/call result with isError:true so the model sees the actual
        // message ("Domain exists but isn't pointing to Linkly") instead of
        // an opaque -32603. Protocol errors stay reserved for real bugs.
        if (
          e instanceof LinklyApiError &&
          typeof e.status === "number" &&
          e.status < 500 &&
          method === "tools/call"
        ) {
          const detail =
            typeof e.body === "string" ? e.body : JSON.stringify(e.body);
          // Rate limited and out of retries: say so plainly, with a wait the
          // model can act on, rather than handing it the raw 429 body. Quota
          // 429s have no retryAfterSeconds and fall through to the raw body.
          const text =
            e.status === 429 && e.retryAfterSeconds !== undefined
              ? `Rate limited by Linkly API. Retry in ${e.retryAfterSeconds} second${
                  e.retryAfterSeconds === 1 ? "" : "s"
                }. Too many requests were sent at once; send them one at a time or wait before retrying.`
              : `Linkly API error (HTTP ${e.status}): ${detail}`;
          return new Response(
            JSON.stringify(
              jsonRpcResponse(id, {
                content: [{ type: "text", text }],
                isError: true,
              })
            ),
            { headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify(jsonRpcError(id, -32603, "Internal error")),
          { status: 500 }
        );
      }
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env & MCPEnv>;
