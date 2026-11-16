# AgyChat2MD (`agy-export`)

Export local Google Antigravity (Agy) conversations—both CLI and IDE/App sessions—into clean Markdown with YAML frontmatter and `UTC+8` timestamps. Includes:

1. **Single-command CLI** (`agy-export`)
2. **Zero-dependency Local Web GUI** (`agy-export gui`) with archive status filtering (`未下載` / `有更新` / `已最新`)
3. **Tampermonkey Userscript** (`agy-remote-export.user.js`) for Antigravity Remote (`https://antigravity.google.com/r/*`), mounting a **`⬇ Export .md`** button above `#antigravity.agentSidePanelInputBox` (or the `This chat is archived.` banner) backed by `agy-export serve`.

## Requirements

- Python 3.9+ (standard library only, no third-party packages required)
- Local Antigravity data under `~/.gemini/` (`conversation_summaries.db` and `brain/<id>/.system_generated/logs/transcript_full.jsonl` or `transcript.jsonl`)

## Installation

```bash
chmod +x agy-export
ln -sf "$(pwd)/agy-export" ~/.local/bin/agy-export
```

## CLI Usage

```bash
# List recent conversations
agy-export list
agy-export list -s "search keyword" -n 20

# Export the latest conversation with an accessible transcript
agy-export latest

# Export by conversation ID or unique prefix
agy-export f7f6efc5
agy-export f7f6efc5 -o output.md
agy-export f7f6efc5 -o -   # print to stdout

# Include model thinking, tool calls/outputs, system messages, or raw user tags
agy-export f7f6efc5 --include-thinking --include-tools --include-system --raw-user
```

## Local Web GUI & Archive Tracking

```bash
agy-export gui
```

Starts a local HTTP server on `http://127.0.0.1:18765/` and opens your browser with live search, archive status filter, Markdown preview, export option toggles, one-click copy, and `.md` download.

To enable archive status detection (`未下載` / `↻ 有更新` / `✓ 已最新`), create `~/.config/agy-export/config.json`:

```json
{
  "archive_dir": "/path/to/your/markdown/archive/folder"
}
```

Or pass `--archive-dir /path/to/folder` (or `AGY_ARCHIVE_DIR` env var) to `gui` / `serve`.

## Tampermonkey Userscript (Antigravity Remote)

1. Start the local API server:
   ```bash
   agy-export serve
   ```
2. Open `http://127.0.0.1:18765/agy-remote-export.user.js` in your browser to install `agy-remote-export.user.js` in Tampermonkey.
3. Refresh any `https://antigravity.google.com/r/...` tab:
   - A **`⬇ Export .md`** button (with **`⚙`** options) appears above the input box (or archived banner), showing whether the local archive is missing, up-to-date, or has new updates.
   - Opening or renaming conversations on Antigravity Remote automatically syncs their titles to `~/.config/agy-export/titles.json` for use in the local Web UI and CLI.
