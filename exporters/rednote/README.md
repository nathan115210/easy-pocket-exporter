# RedNote Favorites Exporter

A Chrome extension that exports your RedNote (Xiaohongshu) Favorites list into structured JSON using your existing logged-in browser session.

It does not replay private APIs, require packet sniffing, or store passwords. It passively captures your own favorites from the page you are already signed into.

## Features

- Reads initial SSR data (`__INITIAL_STATE__`) to capture the first page of favorites
- Passively intercepts paginated favorites XHR/Fetch responses triggered by the page
- Auto-scrolls the favorites page to trigger pagination
- Scans DOM cards as a fallback data source
- Deduplicates and merges all three sources (`ssr` / `xhr` / `dom`) automatically
- Exports everything to a JSON file tagged with `"platform": "rednote"`

## Installation

1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer mode** in the top right
3. Click **Load unpacked** and select this folder (`exporters/rednote/`)

## Usage

1. Open RedNote (`https://www.xiaohongshu.com`) and sign in
2. Go to your profile page → **Collects (Favorites)** tab (or a `/board/` collection page)
3. **Refresh the page once** (ensures the injected script runs before page JS)
4. Click **Start** in the floating panel at the bottom right
5. Wait for auto-scroll to finish (stops automatically at the bottom after idle rounds)
6. Click **Export JSON** to download `rednote-favorites-<timestamp>.json`

<p align="center">
  <img src="screenshot.png" width="360" alt="RedNote Favorites Exporter control panel">
</p>

## Export Format

```json
{
  "platform": "rednote",
  "exported_at": "2026-04-13T12:00:00.000Z",
  "page_url": "https://www.xiaohongshu.com/user/profile/...",
  "total_items": 87,
  "missing_token_count": 3,
  "page_info": {
    "cursor": "...",
    "has_more": false
  },
  "items": [
    {
      "note_id": "6805d5dc000000001c0328ce",
      "xsec_token": "ABCD1234",
      "url": "https://www.xiaohongshu.com/explore/6805d5dc000000001c0328ce?xsec_token=ABCD1234",
      "title": "Sample title",
      "sources": ["ssr", "xhr"]
    }
  ]
}
```

## How It Works

```text
┌─────────────────────────────────────────────┐
│  page-bridge.js (Page context)              │
│  1. Read __INITIAL_STATE__ → SSR data       │
│  2. Patch XMLHttpRequest / Fetch to observe │
│     paginated favorites responses           │
│  3. Forward batches via postMessage         │
├─────────────────────────────────────────────┤
│  content-script.js (Extension context)      │
│  1. Inject page-bridge.js at document_start │
│  2. Scan DOM cards (a[href*="/explore/"])   │
│  3. Auto-scroll to trigger pagination       │
│  4. Deduplicate & merge all three sources   │
│  5. Render Shadow DOM panel & export JSON   │
└─────────────────────────────────────────────┘
```

## Risk-Control Note for Exported Links

Opening an exported link cold from outside the browser may trigger a RedNote session verification check. Open any RedNote page in the same browser first so the site initializes its session cookies, then open exported links in that browser.

## Known Limitations

- Exports favorite list metadata only; use [skills/learn-bookmarks](../../skills/learn-bookmarks/README.md) for selective deep-dives
- A small number of DOM-only cards may lack `xsec_token`
- Initial SSR capture requires refreshing the favorites page once after enabling the extension
- Auto-scroll uses a conservative pace (~1.4 s per round) for reliability
