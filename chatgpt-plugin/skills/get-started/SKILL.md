---
name: get-started
description: How to use Linkly from ChatGPT or Codex: shorten URLs, create and edit short links, make add-to-calendar event links, read click analytics, and manage custom domains and webhooks. Use when the user mentions short links, URL shortening, QR code links, link analytics, or adding an event to a calendar from a link.
---

# Getting started with Linkly

Linkly turns long URLs into short links you can track, and can also make links that add an event to someone's calendar. Everything runs against the signed-in user's own Linkly workspace.

## Typical requests

- **Shorten a URL:** call `create_link` with `url`. Add `name` (a private nickname) when the user gives one. Use `domain` only for a domain that already belongs to the workspace (call `list_domains` to see them); a custom `slug` only works together with such a domain.
- **Find or review links:** `list_links` for a page of links, `search_links` for a keyword, `get_link` for one link by ID.
- **Edit a link:** `update_link` with `link_id` and only the fields that change.
- **See how links perform:** `get_analytics` for clicks over time, `get_analytics_by` to group clicks by country, platform, referrer, internet provider, link or destination, `get_clicks` or `export_clicks` for the raw clicks. Dates are `YYYY-MM-DD`; the default is the last 30 days.
- **Custom domains and webhooks:** `list_domains`, `create_domain`, `update_domain_favicon`, and the webhook tools for per-workspace and per-link click notifications.

## Add-to-calendar links

To make a link that adds an event to a calendar, call `create_link` with `calendar_event` **instead of** `url`:

- `title` (required), `start` (required) as local time at the venue with no offset, for example `2027-06-26T18:00`.
- `timezone` as an IANA zone such as `Europe/London`. It is required unless the event is `all_day`.
- Optional: `end` (after the start; defaults to one hour later), `all_day` (then use dates like `2027-06-26`), `location`, `description`, `url` (an event web page).

Ask the user for anything missing, especially the timezone, rather than guessing. The result's `url` is the calendar file and `full_url` is the short link to share or turn into a QR code. To change an event later, call `update_link` with the full `calendar_event` again: it replaces the whole event, so include every field to keep (`get_link` shows the current one).

## Be careful with deletes

`delete_link`, `batchDeleteLinks`, `delete_domain` and the unsubscribe tools remove data. Confirm with the user which items will be affected before calling them.

## If something fails

If a call reports an authentication problem, ask the user to reconnect Linkly. If the workspace has no custom domains, short links use Linkly's shared domain, which is fine.
