---
name: learn-bookmarks
description: >
  Turn exported social-media bookmark JSON files into an on-demand learning index:
  triage and deduplicate by title without scraping every post, pick 3–5 relevant items
  for the user's current project or question, and selectively deep-dive 1–3 items with
  a short hands-on practice task. Use when the user asks to import bookmarks, find
  saved notes for a topic, or study from exported favorites (e.g. "import bookmarks",
  "find saved notes", "learn-bookmarks"). Not for bulk-scraping entire bookmark lists.
---

# learn-bookmarks

Treat saved technical bookmarks as an **on-demand reference index**, not a linear backlog.
Never bulk-fetch full post bodies for hundreds of items.

Helper script: `scripts/content-store.mjs` (Node.js, zero dependencies).
Single local database file: `skills/learn-bookmarks/data/content.json` (inside the skill
folder; override with `--file <path>`).

## Workflow

### 1. Import & Triage (local only, no network)

When the user provides an exported bookmark JSON file:

1. If the user has a professional profile (e.g. `~/dev/nathan-home/docs/personal/professional.md`),
   read it to confirm their active learning tracks. Never copy personal profile contents into
   project files or commits.
2. Check whether the exported JSON already declares a `platform` (e.g. `rednote`, `wechat`,
   `x`, `youtube`). If not—and it cannot be inferred unambiguously from the item URLs—ask
   the user which platform the JSON came from before importing.
3. Run the import script (deduplicates by `note_id`, merges metadata, skips `deleted_ids`,
   and preserves existing `status`, `category`, `takeaway`, and scanned `detail`):

   ```bash
   node <skill-dir>/scripts/content-store.mjs import <path-to-exported.json> --platform <platform>
   ```

4. Report the summary plainly: total items, newly added, duplicates preserved, ignored
   deleted IDs, and counts per platform and category. The raw exported JSON does not need
   to be kept after import.
5. Do not open URLs or fetch post bodies during import.

### 2. Query & Pick (3–5 candidates)

When the user asks what to learn for a concrete project, bug, or topic:

1. Run a query against `content.json`:

   ```bash
   node <skill-dir>/scripts/content-store.mjs query <keywords...> --limit 5
   ```

   Optionally filter with `--category <category>` or `--status <status>`.
2. Present **3–5 best matches** with: title + clickable URL, type (`video` / `normal`),
   author, likes, category, and one line on why it fits their current task.
3. Stop and let the user pick **1–3 items** to deep-dive (or open the video directly).

### 3. Selective Deep-Dive & Practice (one-by-one loop, JSON only)

Process selected notes **one at a time** (read 1 note → immediately write its structured
`detail` into `skills/learn-bookmarks/data/content.json`). **Do not render or touch
`report/index.html` during scanning** — HTML rendering is decoupled and run separately on
demand.

1. **Read actual content**:
   - If the current AI tool has browser capability, open the item's URL (preserving
     `?xsec_token=...` when present).
   - For `normal` (image/text) notes: extract full post copy, hashtags, pinned/author
     comments, and read text inside key carousel images when copy is brief.
   - For `video` notes: extract full caption, pinned/author comments, and visible on-screen
     subtitles/slides. State plainly if speech cannot be read without audio playback.
   - If blocked by login, CAPTCHA, or rate limit, stop immediately and report it; never
     bypass bot checks.
   - If the current AI tool has no browser capability, give the user the direct URL and
     summarize from text/screenshots the user pastes back.
2. **Save structured deep-dive directly to `content.json`**:
   - Save each deep-dived note into `skills/learn-bookmarks/data/content.json` using
     `save-detail` (fields: optional `duration`, `tldr`, `points_heading`, `points[]` with
     `title`/`time`/`desc`/`bullets[]`, `practice`, `original_copy`, `comments_summary`,
     `prompt`):

     ```bash
     node <skill-dir>/scripts/content-store.mjs save-detail <note-id> --json '<detail-json>' --status done --category <category> --note "<short takeaway>"
     ```

     (Or pass a temporary detail JSON file path instead of `--json`.)
3. **Update progress, categories, or delete items** in `content.json`:

   ```bash
   node <skill-dir>/scripts/content-store.mjs mark <note-id> --status done --category <category> --note "<short takeaway>"
   node <skill-dir>/scripts/content-store.mjs delete <note-id>
   ```

   Use `--status archived` for outdated, duplicate, or off-track items.

## Categories (Dynamic)

`content-store.mjs` seeds initial buckets (`ai-workflow`, `fullstack-ts-db`, `design-system`,
`swift-ios`, `other-stack`, `general`) during `import`, **but categories are open-ended**:

- When a note clearly belongs to a new recurring theme (e.g. `career`, `product`,
  `system-design`, `testing`, `perf`), assign that lowercase `kebab-case` category via
  `content-store.mjs mark <id> --category <name>` or `save-detail --category <name>`.
- `content-store.mjs stats` and `query --category` automatically pick up newly added
  categories with zero code changes.
