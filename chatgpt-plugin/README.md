# Linkly plugin package for ChatGPT / Codex

Source for the ZIP uploaded at <https://platform.openai.com/plugins> ("Upload new or existing plugin"). Agent Plugins format: `plugin.json` + `mcp.json` + one onboarding skill + two icons, wrapping the hosted MCP server at `https://mcp.linklyhq.com` (OAuth, dynamic client registration).

Reviewer credentials, tool annotations and their justifications are **not** in the ZIP: the dashboard rejects credentials in the package, and annotations come from "Scan Tools" against the live server (justifications: `../chatgpt-app-submission.json`).

## Rebuild

```sh
python3 validate.py .          # checks the limits from OpenAI's submission docs
zip -X -D -r ../linkly-chatgpt-plugin-<version>.zip plugin.json mcp.json skills assets
```

Bump `version` in `plugin.json` first (semver). `-D` leaves out directory entries. Keep the files at the archive root.
