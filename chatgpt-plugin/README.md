# Linkly plugin package for ChatGPT / Codex

Source for the ZIP uploaded at <https://platform.openai.com/plugins>. Agent Plugins format: `plugin.json` + `mcp.json` + one onboarding skill + two icons, wrapping the hosted MCP server at `https://mcp.linklyhq.com`.

**This is a new version of the existing plugin** (`plugin_asdk_app_69536057b5048191a73aa81ab1e35cdb`, migrated from the original app). Open its page and use **Create draft from ZIP**; do not use "Upload new plugin" or you get a second listing. Two consequences:

- `name` must be the existing package name (`app-69536057b5048191a73aa81ab1e35cdb`), and the listing fields (display name, tagline, category, long description) are kept identical to the published version.
- `mcp.json` has **no** `auth` block: the dashboard rejects an auth override on an app that already has authentication configured ("Keep the existing MCP connection"). OAuth/DCR settings live on the existing app. For a brand-new plugin you would add `extensions["com.openai"].auth` with `type: oauth`, `authorizationUrl` / `tokenUrl` / `registrationUrl` from `/.well-known/oauth-authorization-server` and `client.mode: dcr`.

Reviewer credentials, tool annotations and their justifications are **not** in the ZIP: credentials are rejected in the package, annotations come from "Scan Tools" against the live server (justifications: `../chatgpt-app-submission.json`).

## Rebuild

```sh
python3 validate.py .          # checks the limits from OpenAI's submission docs
zip -X -D -r ../linkly-chatgpt-plugin-<version>.zip plugin.json mcp.json skills assets
```

Bump `version` in `plugin.json` first (semver). `-D` leaves out directory entries. Keep the files at the archive root.
