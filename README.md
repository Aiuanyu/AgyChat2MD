# AgyChat2MD (`agy-export`)

Export local Google Antigravity (Agy) conversations—both CLI and IDE/App sessions—into clean Markdown. Includes:

1. **Single-command CLI** (`agy-export`)
2. **Zero-dependency Local Web GUI** (`agy-export gui`)
3. **Tampermonkey Userscript** (`agy-remote-export.user.js`) for `https://antigravity.google.com/r/*` that adds a floating **⬇ Export .md** button backed by the local `agy-export serve` API.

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

## Local Web GUI

```bash
agy-export gui
```

Starts a local HTTP server on `http://127.0.0.1:18765/` and opens your browser with live search, Markdown preview, export option toggles, one-click copy, and `.md` download.

## Tampermonkey Userscript (Antigravity Remote)

1. Start the local API server:
   ```bash
   agy-export serve
   ```
2. Open `http://127.0.0.1:18765/agy-remote-export.user.js` in your browser to install `agy-remote-export.user.js` in Tampermonkey (or copy-paste the file manually).
3. Refresh any `https://antigravity.google.com/r/...` tab. A floating **`⬇ Export .md`** button (with **`⚙`** options) will appear at the bottom-right corner.
