# learn-bookmarks

Turn exported social-media bookmark JSON files into an on-demand learning index. All indexed items and deep-dive summaries live in a single local database file (`skills/learn-bookmarks/data/content.json`). Scanning only updates `content.json`, and HTML rendering to `report/index.html` runs separately on demand.

## Directory Structure

Save your exported bookmarks JSON as `skills/learn-bookmarks/data/source.json`. Create the folder if needed. While `npm run serve` is running, each update merges into `content.json` in the same folder. Refresh the dashboard to see changes. Keep both files and the offline report private.

```text
skills/learn-bookmarks/
├── README.md                 # Usage guide (this file)
├── SKILL.md                  # Instructions for AI agents using this skill
├── data/
│   ├── source.json           # Exported data source JSON (e.g. from Chrome extension)
│   └── content.json          # Single local database (index + deep-dive `detail`)
├── scripts/
│   ├── content-store.mjs     # CLI for content.json (import / query / save-detail / mark / delete / stats / render)
│   ├── render-html.mjs       # Reads content.json and generates report/index.html
│   └── content-store.test.mjs
└── references/
    └── report-template.html
```

## Data Flow & Deduplication

1. **Import & Merge**: Pass any exported JSON file (from RedNote, WeChat, X, YouTube, etc.) to `import`. If the JSON does not declare a `platform` field, the skill asks which platform it came from and passes `--platform <name>`. The script deduplicates by `note_id` and merges into `data/content.json`:
   - **New items**: Appended with `platform`, `status: "unread"`, `detail: null`, and an initial category from title keywords.
   - **Duplicate items**: Preserves existing `detail`, `status`, `takeaway`, and manually assigned `category`, while refreshing the title and any newer `xsec_token` URL.
   - **Deleted items (`deleted_ids`)**: Deleting an item removes it completely from `items` and records its `note_id` in `deleted_ids`. Future imports automatically ignore any ID in `deleted_ids` so deleted bookmarks are never re-added.
   - Raw exported JSON files do not need to be stored permanently after import.
   - Unused fields (`author`, `liked_count`, `note_type`) are stripped to keep `content.json` lean.
2. **Checking Scan Progress**: Inspect each item's `detail` field in `content.json` — `null` means not scanned yet; a non-null object means deep-dive content is saved.
3. **Decoupled HTML Rendering**: Scanning never rewrites `report/index.html`. Render HTML manually or via prompt whenever you want to view the updated dashboard.

## Browser setup for reading notes

### Codex desktop with Google Chrome

1. Open the Chrome profile where you use RedNote (小红书). Install OpenAI’s **ChatGPT** extension in that profile. [Chrome Web Store listing](https://chromewebstore.google.com/detail/chatgpt/hehggadaopoacecdllhhajmbjkdcmajg)
2. In the ChatGPT desktop app, open **Settings → Computer Use → Google Chrome**. Follow the plugin setup if prompted. Confirm Chrome shows **Manage** and its toggle is on. [OpenAI setup guide](https://learn.chatgpt.com/docs/chrome-extension)
3. Start a Codex chat with computer access. Select **@Chrome** from the mention menu and give it the one-note check below.

### Antigravity

- **App with a built-in browser** — Open the side-panel browser and sign in to RedNote there. It has its own cookies. Give the agent the one-note check in that session. [Browser profiles](https://antigravity.google/docs/ide/separate-chrome-profile/)
- **IDE, CLI, or App showing “Requires Google Chrome”** — Use a local workspace with Node.js (`npx` on your path) and Chrome 144 or later. Open the signed-in Chrome profile, visit `chrome://inspect/#remote-debugging`, and enable **Allow remote debugging for this browser instance**. In Antigravity, type `/browser` followed by the check below. Approve Chrome’s connection prompt within 60 seconds. [Google setup guide](https://antigravity.google/docs/browser/)

### Verify one note before scanning

> Open the first unread RedNote URL from content.json, including its original query string. Report the note ID shown by the destination URL and one specific detail you can read in the body, carousel image, or visible video caption. Leave the file untouched during this check.

Compare the destination note ID with the selected bookmark and check the detail against the page. A title alone cannot establish that the body loaded. If login, CAPTCHA, or a rate limit blocks access, stop and report the visible message.

During a requested batch, open each bookmark’s own saved URL, preserving any `xsec_token`. If the previous note stays on screen, check whether navigation opened another tab. If needed, open the target URL in a fresh tab in the same connected browser and check its ID and body again before saving. An empty comments section is a valid observation. If navigation still fails, leave that item unread and report the expected and observed IDs, navigation error if available, and completed count.

## Common Prompts

### Start or resume scanning

```text
/learn-bookmarks
```

Each completed note is saved immediately. The next batch starts automatically after 30 notes. To limit a run, include the desired count in your request.

### Search Saved Bookmarks by Topic

```text
Use learn-bookmarks to find saved notes about <topic>.
```

### Render the HTML Report on Demand

Via prompt:

```text
Render skills/learn-bookmarks/data/content.json into report/index.html.
```

## CLI Commands

```bash
# Import a newly exported JSON file (deduplicates and merges into data/content.json)
node skills/learn-bookmarks/scripts/content-store.mjs import <path-to-exported.json> --platform rednote

# Show total count, scanned count, and breakdown by platform/category/status
node skills/learn-bookmarks/scripts/content-store.mjs stats

# Query items by keywords, platform, and/or category
node skills/learn-bookmarks/scripts/content-store.mjs query <keywords...> --platform rednote --category ai-workflow --limit 5

# Find the next unread bookmark after a skipped note
node skills/learn-bookmarks/scripts/content-store.mjs next-unread --after <note-id>

# Save detail with observed_note_id and original_copy from the opened note. The result includes next_unread.
node skills/learn-bookmarks/scripts/content-store.mjs save-detail <note-id> --json '<detail-json>' --category ai-workflow --note "<short takeaway>"

# Update status or category
node skills/learn-bookmarks/scripts/content-store.mjs mark <note-id> --status picked --category <category>

# Delete one or more items from content.json
node skills/learn-bookmarks/scripts/content-store.mjs delete <note-id...>

# Render content.json to report/index.html on demand (both commands are equivalent)
node skills/learn-bookmarks/scripts/content-store.mjs render
node skills/learn-bookmarks/scripts/render-html.mjs

# Start the local dashboard server (lets the Completed checkbox and Delete button write to content.json)
node skills/learn-bookmarks/scripts/content-store.mjs serve --port 4173

# From a git worktree, which has no data of its own: serve the main checkout's content.json
npm run serve:main

# Run unit tests
node --test skills/learn-bookmarks/scripts/content-store.test.mjs
```
