---
name: learn-bookmarks
description: >
  Turn exported social-media bookmark JSON files into an on-demand learning index:
  triage and deduplicate by title, then deep-dive unread bookmarks in batches of up to
  30 items with short hands-on practice tasks. Use when the user asks to import bookmarks, find
  saved notes for a topic, or study from exported favorites (e.g. "import bookmarks",
  "find saved notes", "learn-bookmarks").
---

# learn-bookmarks

Treat saved technical bookmarks as an **on-demand reference index**, not a linear backlog.
Never bulk-fetch full post bodies for hundreds of items.

Helper script: `scripts/content-store.mjs` (Node.js, zero dependencies).
Single local database file: `skills/learn-bookmarks/data/content.json` (inside the skill
folder; override with `--file <path>`).

## Store location when scanning (required)

`content.json` is not tracked by git, so changes made in a worktree copy are invisible and easy to lose. When running a scan (or any command that writes `content.json`), always update the **main checkout's** file, never a worktree's copy:

- Main checkout store: the first entry of `git worktree list` + `/skills/learn-bookmarks/data/content.json` (e.g. `/Users/hongyuzhao/dev/easy-pocket-exporter/skills/learn-bookmarks/data/content.json`).
- If running from a worktree, pass that absolute path with `--file <path>` on every `content-store.mjs` command. Do not create or edit a `content.json` inside the worktree.

## Default invocation

When invoked as `/learn-bookmarks` or by name alone, start or resume the scan immediately. An explicit import, search, topic, or item count takes precedence.

For a continuous run on a host with native ongoing goals, activate or reuse its ongoing goal for this scan when authorized. Keep the goal open across individual saves and skips. On other hosts, perform the loop with successive tool calls in this turn.

1. Read the local store and select unread notes with no saved detail in store order. If the store is missing and a source export exists, import it using step 1 below.
2. Follow the deep-dive workflow for each note. Save each completed note before moving on. At 30 items, start the next batch automatically. Start with `next-unread`. Each successful save returns `next_unread`: immediately open that target as the next tool action. Report individual progress only as an intermediate update.
3. If one link still fails after the navigation checks, leave it unread, skip its ID for the rest of this run, and run `next-unread --after <failed-note-id>` and immediately open the returned target. A null result ends the pass. Report skipped IDs when the run ends.
4. Continue until the user stops the scan, no eligible notes remain, the host ends execution, or a blocker prevents further scanning. Stop on login, CAPTCHA, or rate limits. Check available browser connections before reporting that none is usable. If saving fails, preserve the current position and report the error. The next invocation resumes from the saved store.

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

### 3. Deep-Dive & Practice (batches of up to 30, JSON only)

Process unread notes in batches of up to **30**. Within each batch, process notes
**one at a time** (read 1 note → immediately write its structured
`detail` into `skills/learn-bookmarks/data/content.json`). **Do not render or touch
`report/index.html` during scanning** — HTML rendering is decoupled and run separately on
demand.

1. **Read actual content**:
   - If the current AI tool has browser capability, open the item's URL (preserving
     `?xsec_token=...` when present).
   - For Codex and Antigravity connection steps, see [Browser setup for reading notes](README.md#browser-setup-for-reading-notes). Verify the destination note ID and readable content before saving each item. If the previous note is still visible, follow the tab and navigation checks in the guide. Empty comments alone do not block scanning.
   - For `normal` (image/text) notes: extract full post copy, hashtags, pinned/author
     comments, and read text inside key carousel images when copy is brief.
   - For `video` notes: extract full caption, pinned/author comments, and visible on-screen
     subtitles/slides. State plainly if speech cannot be read without audio playback.
   - If blocked by login, CAPTCHA, or rate limit, stop immediately and report it; never
     bypass bot checks.
   - If the current AI tool has no browser capability, give the user the direct URL and
     summarize from text/screenshots the user pastes back.
2. **Save structured deep-dive directly to `content.json`**:
   - Supply `observed_note_id` from the opened note and `original_copy` from its actual body, image text or visible captions. A loading message, a description of a failed read, or text from the previous note is invalid. If either piece of evidence is unavailable, skip this item without writing. Use the helper from this skill directory for every scan command. If the store is elsewhere, pass the same absolute `--file` on every command.
   - Save each deep-dived note into `skills/learn-bookmarks/data/content.json` using
     `save-detail` (fields: optional `duration`, `tldr`, `points_heading`, `points[]` with
     `title`/`time`/`desc`/`bullets[]`, `practice`, `original_copy`, `comments_summary`,
     `prompt`):

     ```bash
     node <skill-dir>/scripts/content-store.mjs save-detail <note-id> --json '<detail-json>' --category <category> --note "<short takeaway>"
     ```

     (Or pass a temporary detail JSON file path instead of `--json`.)
   Scanning never changes `status`: a scanned note stays `unread` and its saved `detail`
   shows that it was scanned. Only the user marks a note `done`, with the **Completed**
   checkbox in the dashboard or by asking for it.
3. **Update progress, categories, or delete items** in `content.json`:

   ```bash
   node <skill-dir>/scripts/content-store.mjs mark <note-id> --status picked --category <category> --note "<short takeaway>"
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
