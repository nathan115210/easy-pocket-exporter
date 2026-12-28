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

## Common Prompts

### 1. Scan a Small Batch (Recommended for Daily Use)

```text
Use learn-bookmarks to scan 10 unread notes from skills/learn-bookmarks/data/source.json into skills/learn-bookmarks/data/content.json. Do not touch HTML.
```

Prioritize a specific category (e.g., `ai-workflow`, `fullstack-ts-db`, `design-system`):

```text
Use learn-bookmarks to scan 10 unread notes from skills/learn-bookmarks/data/source.json into skills/learn-bookmarks/data/content.json, prioritizing the ai-workflow category. Do not touch HTML.
```

### 2. Continuous Scan (Run Until Context/Quota Runs Out)

Start a new conversation with `/goal`:

```text
/goal Use learn-bookmarks to scan unread notes (where detail is null) from skills/learn-bookmarks/data/source.json into skills/learn-bookmarks/data/content.json one by one. Keep going without pausing to ask, do not touch HTML, and stop only if blocked by login, CAPTCHA, or rate limits (then report how many were completed).
```

> Note: Continuous browsing may trigger platform login walls, CAPTCHAs, or rate limits. The agent will stop immediately and report progress rather than attempting to bypass bot checks.

### 3. Search Saved Bookmarks by Topic

```text
Use learn-bookmarks to find saved notes about <topic>.
```

### 4. Render the HTML Report on Demand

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

# Save structured deep-dive detail for one note (updates content.json only)
node skills/learn-bookmarks/scripts/content-store.mjs save-detail <note-id> --json '<detail-json>' --status done --category ai-workflow --note "<short takeaway>"

# Update status or category
node skills/learn-bookmarks/scripts/content-store.mjs mark <note-id> --status done --category <category>

# Delete one or more items from content.json
node skills/learn-bookmarks/scripts/content-store.mjs delete <note-id...>

# Render content.json to report/index.html on demand (both commands are equivalent)
node skills/learn-bookmarks/scripts/content-store.mjs render
node skills/learn-bookmarks/scripts/render-html.mjs

# Start the local dashboard server (enables direct Delete button writes to content.json)
node skills/learn-bookmarks/scripts/content-store.mjs serve --port 4173

# Run unit tests
node --test skills/learn-bookmarks/scripts/content-store.test.mjs
```
