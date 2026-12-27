# AgyChat2MD (`agy-export`) — Project Guide

Public repository: `https://github.com/Aiuanyu/AgyChat2MD`
Git author for this repo: `Aiuanyu <aiuanyu777@gmail.com>`

> Keep this repository 100% free of personal local paths (always use `Path.home()`), private nicknames, or credentials.

## Architecture & Files

- `agy-export` — Single-file Python 3.9+ executable (standard library only, zero third-party dependencies) providing:
  - CLI (`list`, `export`, `latest`, `gui`, `serve`)
  - Local HTTP server (`ThreadingHTTPServer` on `127.0.0.1:18765`, CORS enabled) serving the Web UI (`/`), JSON API (`/api/conversations`, `/api/status/<cid>`, `/api/export/<cid>`, `/api/health`), and embedded Tampermonkey userscript (`/agy-remote-export.user.js` from `USERSCRIPT_JS`).
  - Embedded Tampermonkey userscript (`USERSCRIPT_JS`) for Antigravity Remote (`https://antigravity.google.com/r/*` and `https://antigravity.static.usercontent.goog/web/*`), with `@updateURL` and `@downloadURL` pointing to `http://127.0.0.1:18765/agy-remote-export.user.js`.

## Local Data Sources & Config (`~/.gemini` & `~/.config`)

- Conversation index: `~/.gemini/antigravity/conversation_summaries.db` (`conversation_summaries` table).
- Transcripts: `.system_generated/logs/transcript_full.jsonl` (fallback `transcript.jsonl`) searched across `~/.gemini/{app_data_dir,antigravity-cli,antigravity,antigravity-ide}/brain/<cid>/`. Note: CLI sessions often have `app_data_dir='antigravity'` in the DB even though their `brain/` lives under `antigravity-cli/`.
- Local config (never committed): `~/.config/agy-export/config.json` with `{"archive_dir": "<path>"}` (overridable via `--archive-dir` or `AGY_ARCHIVE_DIR`).
- Web Remote title cache (never committed): `~/.config/agy-export/titles.json` mapping `conversation_id -> title`.

## Key Design Decisions & Pitfalls

1. **Python 3.9 compatibility**: Keep `from __future__ import annotations` and `typing` generics (`Optional`, `List`, `Dict`); `datetime.fromisoformat()` in 3.9 does not accept trailing `Z` (replace `Z` with `+00:00` before parsing).
2. **UTC+8 everywhere**: All timestamps in `list`, Web UI, YAML frontmatter (`last_modified`, `exported_at`), and per-step headers must convert to `TZ_UTC8` (`+08:00`).
3. **Unified title & filename resolution**: `resolve_title()` + `clean_title()` + `safe_filename()` are shared across CLI, Web UI, and `/api/export/`.
   - Priority: explicit `title_override` → `titles.json` cache → DB `title` → `preview[:60]` → `conversation_id`.
   - `clean_title()` strips emoji, lone UTF-16 surrogates, `\uFFFD`, and control chars.
   - `safe_filename()` keeps normal spaces (no underscores `_`).
4. **Tampermonkey cross-origin iframe + Trusted Types**:
   - The chat input box (`#antigravity.agentSidePanelInputBox`, or `"This chat is archived."` banner for archived chats) lives inside the cross-origin iframe `https://antigravity.static.usercontent.goog/web/*`, while `conversation_id` (`?p=c/<uuid>`) and `document.title` live in the top window (`https://antigravity.google.com/r/*`).
   - Top window and iframe communicate via `window.postMessage` (`AGY_LOCAL_STATUS_CHECK`, `AGY_LOCAL_STATUS`, `AGY_LOCAL_EXPORT`, `AGY_LOCAL_EXPORT_DONE`).
   - `antigravity.google.com` enforces **Trusted Types** (`TrustedHTML`): never use `innerHTML` in the userscript; always build DOM nodes with `document.createElement` and `document.createTextNode`.
   - Top window watches `<title>` mutations and syncs renamed/generated titles to `/api/status/<cid>?title=...` so local `titles.json` stays current.
   - Use JS regex `/u` flag when stripping emoji so UTF-16 surrogate pairs are never split.
5. **Web UI Light/Dark contrast**: Badge colors in `GUI_HTML` must use CSS variables under `:root` and `@media (prefers-color-scheme: light)` so `✓ 已最新` and `↻ 有更新` stay legible in light mode.
6. **Runtime sync**: When updating `agy-export`, ensure `~/.local/bin/agy-export` (or `~/bin/agy-export`) symlinks to the repo file, restart `agy-export serve` if running, and bump `@version` inside `USERSCRIPT_JS` when changing the userscript.

## Attention ("待我回應") & Push Notifications

- State store: `~/.config/agy-export/attention.json` (never committed). Levels: `red` = blocked on permission/approval (Claude `PermissionRequest`, or `Notification` whose message mentions permission), `yellow` = turn finished / idle (Claude `Stop`, Agy `RUNNING→IDLE` transition seen by the 6s poller, Gemini `streaming→idle` from the userscript). Only observed *transitions* create records; long-idle conversations are never flagged.
- Clearing: Claude `UserPromptSubmit`/`SessionEnd`; Agy back to `RUNNING`; Gemini streaming again; a red Claude item also self-clears when its transcript file is written after the prompt (no PreToolUse/PostToolUse hook needed). Manual: `POST /api/attention {action: ack|snooze, key, minutes}`. Records expire (red 24h, yellow 12h).
- `/dashboard` pins the section at the top, sets `(N) 待回應` in the tab title and a count favicon badge.
- Notifier (`attention_notify_tick`, every 20s) reads `~/.config/agy-export/notify.json` (never committed; defaults in `NOTIFY_DEFAULTS`): macOS notification for `mac_levels`, then Telegram escalation for `escalate_levels` after `escalate_after_min`, repeating every `repeat_every_min` up to `max_repeats`, silent during `quiet_hours` (UTC+8). **Telegram text is generic counts only — never put conversation titles/content in push messages.**
- Telegram setup: create a bot with BotFather, put `{"telegram_bot_token": "..."}` in `notify.json`, message the bot once, then run `agy-export notify-test` (auto-discovers and saves `telegram_chat_id`, sends a test).

## Auto export (`POST /api/autoexport`)

- Idle browser tabs post Markdown; files go to `auto_export_dir` (default: `自動匯出/` next to `archive_dir`), one file per conversation, `<title>__<hash>.md`.
- Requires `X-AutoExport-Token` (`~/.config/agy-export/auto_export_token`); web-page Origins and non-loopback Hosts are rejected. Keep it that way: this route writes files.
- A capture shorter than 60% of the saved file is rejected (half-loaded page guard).
- `GET /autoexport/<name>.user.js` serves locally built userscripts that contain the token. Never add CORS headers to it, and never commit built scripts.

## Access control (all routes)

Every request passes `check_access` (`Handler.parse_request`) before routing. Rejected: non-loopback `X-Forwarded-For`, unknown `Host`, unlisted `Origin`, and cross-site requests without `Origin` (except top-level page navigation). CORS echoes allowed origins only, never `*`.

- Allowlist: `~/.config/agy-export/allowlist.json` (re-read per request). Entries carry `who`, `why`, `added`.
- Blocked log: `~/.config/agy-export/blocked.log` (size-capped; no bodies, query strings or tokens).
- CLI: `agy-export access list|blocked|allow|remove|mode`. `mode observe` logs without blocking.
- GM_xmlhttpRequest under Violentmonkey on Firefox sends no `Origin` and `Sec-Fetch-Site: same-origin`; other managers may differ, check `access blocked` first.
- Tests: `python3 -B -m unittest discover -s tests`.

## Claude app chats (`agy-export claude-app-mcp --container <name>`)

- Stdio MCP server with one tool, `export_this_chat`. It opens a background claude.ai tab through a local browser-kit server, exports the most recently updated chat into the `Claude/` auto export folder, and closes the tab.
- The account is chosen by `--container` in each app's config (empty = default container), never by the model.
- It asks instead of guessing when the newest chat is stale or two chats were active within minutes. Tool results must not include chat content.
- Current-conversation exports (`export-current`, `claude-app-mcp`) share `render_chat_markdown()`, which follows the GeminiChat2MD exporter format plus a signature hashtag per section. The account segment comes only from `"account_tags"` in the local config (`{"<config dir>": "<tag>", "container:<name>": "<tag>"}`); never infer it.
- Those exports keep the file name matching the current conversation title (same short code, one file; a hand-renamed file is renamed back). Browser autosave posts keep the first name.
- Model names: Claude Code and Orca read the model of each reply from the transcript; claude.ai only reports the conversation's current model, so app exports cannot show mid-chat switches. Never fill in a model that was not reported.
- `agy-export web-export gemini [--title]` reads gemini.google.com through the same background tab (`batchexecute` RPCs `MaZiqc` for the list, `hNvQHb` for turns; no scrolling, tab may stay hidden). Attachments, Deep Research reports and canvases are not included.
- `agy-export gemini-app-mcp` exposes the same `export_this_chat` tool to the Gemini Mac app (added in the app as a custom Local MCP connected app; do not register it in `~/.gemini/config/mcp_config.json`, which is shared with other tools). Without a title it exports the newest chat only when that choice is unambiguous and was written to within 2 minutes. `title` also accepts a chat URL or id. Task mode threads are missing from `MaZiqc`, so the list also reads the sidebar links.
- `agy-export web-export muse` (home thread only) opens a background tab and reads the 40 newest messages from the page's IndexedDB cache; when they overlap the saved file it appends the new ones. Otherwise it reruns the built userscript's scroll capture (also in the background tab). If that capture fails or is incomplete, the cached messages are appended behind a visible gap warning and the command exits 2; `--wait-visible` retries once the user brings the tab into view. `--full-scroll` forces the recapture.
