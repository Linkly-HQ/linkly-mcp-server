# Linkly plugin package for ChatGPT / Codex

Source for the ZIP uploaded at <https://platform.openai.com/plugins>. Agent Plugins format: `plugin.json` + `mcp.json` + one onboarding skill + two icons, wrapping the hosted MCP server at `https://mcp.linklyhq.com`.

**This is a new version of the existing plugin** (`plugin_asdk_app_69536057b5048191a73aa81ab1e35cdb`, migrated from the original app). Open its page and use **Create draft from ZIP**; do not use "Upload new plugin" or you get a second listing. Two consequences:

- `name` must be the existing package name (`app-69536057b5048191a73aa81ab1e35cdb`), and the listing fields (display name, tagline, category, long description) are kept identical to the published version.
- `mcp.json` **must carry an `auth` block that matches the live connection** (OpenAI's docs: `auth.type` is required in every ZIP, including metadata-only updates). The live ChatGPT app authenticates directly against the Linkly app, **not** the worker: `authorizationUrl`/`tokenUrl` on `https://app.linklyhq.com/oauth/...`, client mode `provided` with the OpenAI client ID (`linkly_openai_90af9feccbc6496e`; the secret lives only in the dashboard), scope `full_access`. 2.2.0 and 2.2.1 had no block and failed to publish with `Invalid plugin bundle`. After upload, open MCP → *New configuration detected* and compare with live. **Do not click Stage Update** unless the diff is intended: staging and publishing it switches every existing install to the new auth settings. Pointing the block at `mcp.linklyhq.com` (the worker's OAuth proxy) is wrong for this app.

Reviewer credentials, tool annotations and their justifications are **not** in the ZIP: credentials are rejected in the package, annotations come from "Scan Tools" against the live server (justifications: `../chatgpt-app-submission.json`).

## Rebuild

```sh
python3 validate.py .          # checks the limits from OpenAI's submission docs
zip -X -D -r ../linkly-chatgpt-plugin-<version>.zip plugin.json mcp.json skills assets
```

Bump `version` in `plugin.json` first (semver). `-D` leaves out directory entries. Keep the files at the archive root.
