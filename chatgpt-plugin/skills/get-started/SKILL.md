---
name: get-started
description: How to use Linkly from ChatGPT or Codex: shorten URLs, create and edit short links, make contact-card and event links, read click analytics, and manage custom domains and webhooks. Use when the user mentions short links, URL shortening, QR code links, link analytics, a contact card, or adding an event to a calendar from a link.
---

# Getting started with Linkly

Linkly turns long URLs into short links you can track, and can also make links that add an event to someone's calendar. Everything runs against the signed-in user's own Linkly workspace.

## Typical requests

- **Shorten a URL:** call `create_link` with `url`. Add `name` (a private nickname) when the user gives one. Use `domain` only for a domain that already belongs to the workspace (call `list_domains` to see them); a custom `slug` only works together with such a domain.
- **Find or review links:** `list_links` for a page of links, `search_links` for a keyword, `get_link` for one link by ID.
- **Edit a link:** `update_link` with `link_id` and only the fields that change.
- **See how links perform:** `get_analytics` for clicks over time, `get_analytics_by` to group clicks by country, platform, referrer, internet provider, link or destination, `get_clicks` or `export_clicks` for the raw clicks. Dates are `YYYY-MM-DD`; the default is the last 30 days.
- **Custom domains and webhooks:** `list_domains`, `create_domain`, `update_domain_favicon`, and the webhook tools for per-workspace and per-link click notifications.

## Contact cards and event pages

Linkly can make a link that opens a contact card (with a Save contact button) or an event page (with an Add to calendar button). They are ordinary short links whose destination is a URL on the Linkly app host, so use `create_link` and `update_link` with `url`; there are no extra fields. Percent-encode every value.

- **Contact card:** `https://app.linklyhq.com/public/contact?first_name=Jane&last_name=Doe&email=jane%40example.com`. A first name, last name or organization is required. Also available: `organization`, `job_title`, `phone`, `phone_work`, `website`, `address`, `linkedin`, `instagram`, `twitter`.
- **Event page:** `https://app.linklyhq.com/public/event?title=Summer%20party&start=2027-06-26T18:00&timezone=Europe%2FLondon`. `title` and `start` are required. `start` and `end` are local time at the venue with no offset (`YYYY-MM-DDTHH:MM`), and `end` must be after `start`. `timezone` is an IANA zone such as `Europe/London` and is required unless the event is all-day (`all_day=1`, with dates like `2027-06-26`). Optional: `end`, `location`, `description`, `url`.

Ask the user for anything missing, especially the timezone, rather than guessing. Linkly checks the details and signs the URL when the link is saved, and the saved link's `url` is the page address. The short link (`full_url`) is what to share or turn into a QR code. To change one later, call `update_link` with the full page URL and the changed details (`get_link` shows the current one). Password protection, routing and expiry work on these links like any other.

## Be careful with deletes

`delete_link`, `batchDeleteLinks`, `delete_domain` and the unsubscribe tools remove data. Confirm with the user which items will be affected before calling them.

## If something fails

If a call reports an authentication problem, ask the user to reconnect Linkly. If the workspace has no custom domains, short links use Linkly's shared domain, which is fine.
