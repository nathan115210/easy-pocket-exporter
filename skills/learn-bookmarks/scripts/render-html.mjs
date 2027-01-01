import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(SCRIPT_DIR, "..");
const PROJECT_ROOT = path.resolve(SKILL_DIR, "..", "..");
const DEFAULT_CONTENT_FILE = path.join(SKILL_DIR, "data", "content.json");
const DEFAULT_OUTPUT_FILE = path.join(PROJECT_ROOT, "report", "index.html");

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function loadDetailsMap(storeDir) {
  const detailsDir = path.join(storeDir, "details");
  const detailsById = {};

  if (!fs.existsSync(detailsDir)) {
    return detailsById;
  }

  for (const fileName of fs.readdirSync(detailsDir)) {
    if (!fileName.endsWith(".json")) {
      continue;
    }
    const fullPath = path.join(detailsDir, fileName);
    try {
      const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8"));
      const id = String(parsed.id || fileName.slice(0, -5)).trim();
      if (id) {
        detailsById[id] = parsed;
      }
    } catch (error) {
      // Skip malformed detail files rather than aborting full render.
      console.warn(`Skipped detail file ${fullPath}: ${error.message}`);
    }
  }

  return detailsById;
}

export function buildDashboardPayload({ storeDir = null, indexData = null, contentData = null } = {}) {
  const sourceData = contentData || indexData || { items: {} };
  const detailsById = storeDir ? loadDetailsMap(storeDir) : {};
  const items = Object.values(sourceData.items || {}).map((item) => {
    const detail = item.detail || detailsById[item.id] || null;
    return {
      id: item.id,
      platform: item.platform || "unknown",
      title: item.title,
      url: item.url,
      duration: detail?.duration || null,
      category: item.category || "general",
      status: item.status || "unread",
      tldr: detail?.tldr || null,
      has_detail: Boolean(detail),
      detail
    };
  });

  return {
    generated_at: sourceData.updated_at || new Date().toISOString(),
    total_items: items.length,
    detailed_count: items.filter((item) => item.has_detail).length,
    items
  };
}

export function buildReportHtml({ storeDir = null, indexData = null, contentData = null } = {}) {
  const payload = buildDashboardPayload({ storeDir, indexData, contentData });

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>Learn Bookmarks · Favorites Index</title>
  <style>
    :root {
      color-scheme: light dark;

      --bg-light: #f6f6f3;
      --bg-dark: #141413;
      --surface-light: #ffffff;
      --surface-dark: #1d1d1b;
      --surface-subtle-light: #f1f0eb;
      --surface-subtle-dark: #252522;
      --border-light: rgba(24, 24, 22, 0.1);
      --border-dark: rgba(245, 245, 240, 0.12);
      --text-light: #1b1b18;
      --text-dark: #f1f0ea;
      --muted-light: #63625c;
      --muted-dark: #a6a49a;
      --accent-light: #d92b4b;
      --accent-dark: #ff6b81;
      --ok-light: #16794c;
      --ok-dark: #4ad295;
      --ok-soft-light: rgba(22, 121, 76, 0.09);
      --ok-soft-dark: rgba(74, 210, 149, 0.14);

      --bg: var(--bg-light);
      --surface: var(--surface-light);
      --surface-subtle: var(--surface-subtle-light);
      --border: var(--border-light);
      --text: var(--text-light);
      --muted: var(--muted-light);
      --accent: var(--accent-light);
      --ok: var(--ok-light);
      --ok-soft: var(--ok-soft-light);
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --bg: var(--bg-dark);
        --surface: var(--surface-dark);
        --surface-subtle: var(--surface-subtle-dark);
        --border: var(--border-dark);
        --text: var(--text-dark);
        --muted: var(--muted-dark);
        --accent: var(--accent-dark);
        --ok: var(--ok-dark);
        --ok-soft: var(--ok-soft-dark);
      }
    }

    @supports (color: light-dark(white, black)) {
      :root {
        --bg: light-dark(var(--bg-light), var(--bg-dark));
        --surface: light-dark(var(--surface-light), var(--surface-dark));
        --surface-subtle: light-dark(var(--surface-subtle-light), var(--surface-subtle-dark));
        --border: light-dark(var(--border-light), var(--border-dark));
        --text: light-dark(var(--text-light), var(--text-dark));
        --muted: light-dark(var(--muted-light), var(--muted-dark));
        --accent: light-dark(var(--accent-light), var(--accent-dark));
        --ok: light-dark(var(--ok-light), var(--ok-dark));
        --ok-soft: light-dark(var(--ok-soft-light), var(--ok-soft-dark));
      }
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", sans-serif;
      line-height: 1.65;
      accent-color: var(--accent);
    }

    .container {
      max-width: 1200px;
      margin: 0 auto;
      padding: 28px 24px 64px;
    }

    header.report-header {
      margin-bottom: 20px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border);
    }

    .eyebrow {
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--muted);
      margin: 0 0 6px;
    }

    h1 {
      font-size: 24px;
      line-height: 1.3;
      margin: 0 0 10px;
    }

    .summary-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 10px;
      border-radius: 999px;
      background: var(--surface-subtle);
      border: 1px solid var(--border);
      color: var(--text);
      font-size: 12px;
      font-weight: 500;
    }

    .pill.ok {
      background: var(--ok-soft);
      border-color: transparent;
      color: var(--ok);
    }

    .controls-row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      margin-bottom: 14px;
    }

    .search-input {
      flex: 1 1 260px;
      padding: 9px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-size: 14px;
    }

    .storage-note {
      margin: 8px 0 0;
      font-size: 12px;
      color: var(--muted);
    }

    .toggle-group {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }

    .toggle-chip {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 8px 13px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      user-select: none;
    }

    .toggle-chip:hover {
      color: var(--text);
      border-color: var(--text);
    }

    .toggle-chip input {
      inline-size: 15px;
      block-size: 15px;
      margin: 0;
      accent-color: var(--accent);
      cursor: pointer;
    }

    .toggle-chip:has(input:checked) {
      color: var(--text);
      border-color: var(--text);
      background: var(--surface-subtle);
      font-weight: 600;
    }

    .filter-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 18px;
    }

    .filter-btn {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
    }

    .filter-btn:hover {
      color: var(--text);
      border-color: var(--text);
    }

    .filter-btn[aria-pressed="true"] {
      background: var(--text);
      border-color: var(--text);
      color: var(--bg);
      font-weight: 600;
    }

    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
      gap: 18px;
    }

    article.note-card {
      display: flex;
      flex-direction: column;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
      transition: opacity 0.16s ease;
    }

    article.note-card.is-completed {
      opacity: 0.58;
    }

    article.note-card.is-completed .note-title {
      text-decoration: line-through;
      color: var(--muted);
    }

    .card-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 12px;
    }

    .meta-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }

    .source-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 5px 12px;
      border-radius: 999px;
      background: var(--accent);
      color: #fff;
      text-decoration: none;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }

    .source-link.platform-rednote {
      background: #ff2442;
      color: #fff;
    }

    .source-link.platform-wechat {
      background: #07c160;
      color: #fff;
    }

    .source-link.platform-x {
      background: #111111;
      color: #ffffff;
    }

    @media (prefers-color-scheme: dark) {
      .source-link.platform-x {
        background: #f1f0ea;
        color: #141413;
      }
    }

    .source-link.platform-youtube {
      background: #cc0000;
      color: #fff;
    }

    .source-link:hover { opacity: 0.9; }

    .note-title {
      font-size: 17px;
      line-height: 1.38;
      margin: 0 0 12px;
    }

    .tldr {
      background: var(--surface-subtle);
      border-left: 3px solid var(--accent);
      border-radius: 8px;
      padding: 11px 13px;
      margin: 0 0 16px;
      font-size: 13.5px;
      flex: 1;
    }

    .tldr strong { color: var(--accent); }

    .tldr.pending {
      border-left-color: var(--border);
      color: var(--muted);
    }

    .card-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-top: 12px;
      border-top: 1px solid var(--border);
    }

    .completed-toggle {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
      cursor: pointer;
      user-select: none;
    }

    .completed-toggle input {
      inline-size: 16px;
      block-size: 16px;
      margin: 0;
      accent-color: var(--ok);
      cursor: pointer;
    }

    .completed-toggle input:checked + span {
      color: var(--ok);
      font-weight: 600;
    }

    .card-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .read-more-btn {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--surface-subtle);
      color: var(--text);
      border-radius: 10px;
      padding: 7px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }

    .read-more-btn:hover {
      border-color: var(--text);
    }

    .delete-btn {
      appearance: none;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--muted);
      border-radius: 10px;
      padding: 7px 12px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
    }

    .delete-btn:hover {
      color: var(--accent);
      border-color: var(--accent);
    }

    .delete-btn:disabled {
      opacity: 0.5;
      cursor: wait;
    }

    .load-more-wrap {
      display: flex;
      justify-content: center;
      margin-top: 24px;
    }

    .load-more-btn {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      border-radius: 999px;
      padding: 10px 22px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }

    .empty-state {
      text-align: center;
      padding: 48px 16px;
      color: var(--muted);
      font-size: 14px;
    }

    /* Native Modal Dialog */
    dialog.note-modal {
      width: min(760px, calc(100vw - 32px));
      max-height: calc(100dvh - 48px);
      padding: 0;
      border: 1px solid var(--border);
      border-radius: 18px;
      background: var(--surface);
      color: var(--text);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
      overflow: hidden;
    }

    dialog.note-modal:modal { overscroll-behavior: contain; }

    dialog.note-modal::backdrop {
      background: rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(3px);
      overflow: hidden;
      overscroll-behavior: contain;
    }

    .modal-shell {
      display: flex;
      flex-direction: column;
      max-height: calc(100dvh - 48px);
    }

    .modal-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 18px 22px;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
    }

    .modal-header-main { min-width: 0; }

    .modal-title {
      font-size: 19px;
      line-height: 1.35;
      margin: 8px 0 0;
    }

    .modal-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    .modal-close-btn {
      appearance: none;
      width: 32px;
      height: 32px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-subtle);
      color: var(--text);
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
    }

    .modal-body {
      padding: 18px 22px 24px;
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    .section-label {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.03em;
      color: var(--muted);
      margin: 16px 0 8px;
    }

    ol.key-points {
      margin: 0 0 18px;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 10px;
      font-size: 14px;
    }

    ol.key-points > li {
      background: var(--surface-subtle);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 14px;
    }

    .point-head {
      display: flex;
      align-items: baseline;
      gap: 8px;
      margin-bottom: 6px;
    }

    .point-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 22px;
      height: 22px;
      padding: 0 6px;
      border-radius: 999px;
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--text);
      font-size: 12px;
      font-weight: 700;
      flex-shrink: 0;
    }

    .point-title { font-size: 14px; font-weight: 700; }

    .point-time {
      margin-left: auto;
      font-size: 11px;
      color: var(--muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }

    .point-desc { margin: 0 0 6px; font-size: 13.5px; }

    .point-sublist {
      margin: 0;
      padding-left: 18px;
      font-size: 13px;
      color: var(--muted);
    }

    .point-sublist li { margin-bottom: 3px; }
    .point-sublist strong { color: var(--text); }

    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.9em;
      padding: 1px 5px;
      border-radius: 5px;
      background: var(--surface);
      border: 1px solid var(--border);
    }

    .practice-box {
      background: var(--ok-soft);
      border-radius: 12px;
      padding: 14px 16px;
      margin: 14px 0 16px;
    }

    .practice-box .section-label { margin-top: 0; color: var(--ok); }

    .task-item {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      font-size: 14px;
      cursor: pointer;
    }

    .task-item input {
      margin-top: 4px;
      inline-size: 16px;
      block-size: 16px;
      flex-shrink: 0;
    }

    .task-item input:checked + span {
      text-decoration: line-through;
      color: var(--muted);
    }

    details {
      border-top: 1px solid var(--border);
      padding-top: 12px;
      margin-top: 12px;
    }

    summary {
      list-style: none;
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      font-size: 13px;
      font-weight: 600;
      color: var(--muted);
    }

    summary::-webkit-details-marker { display: none; }
    summary::before { content: "▸"; display: inline-block; font-size: 12px; }
    details[open] > summary::before { transform: rotate(90deg); }

    .detail-body { margin-top: 10px; font-size: 13px; color: var(--muted); }

    pre.prompt-block {
      margin: 8px 0 0;
      padding: 12px;
      border-radius: 10px;
      background: var(--surface-subtle);
      color: var(--text);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      line-height: 1.6;
      white-space: pre-wrap;
      overflow-x: auto;
    }

    footer {
      text-align: center;
      font-size: 12px;
      color: var(--muted);
      margin-top: 28px;
    }
  </style>
</head>
<body>
  <main class="container">
    <header class="report-header">
      <p class="eyebrow">Learn Bookmarks · Favorites Index</p>
      <h1>Saved Bookmarks Dashboard</h1>
      <div class="summary-bar" id="summaryBar"></div>
      <p class="storage-note">Completion state is saved in <code>content.json</code></p>
    </header>

    <div class="controls-row">
      <input type="search" id="searchInput" class="search-input" placeholder="Search title, category, or note_id..." aria-label="Search bookmarks">
      <div class="toggle-group" role="group" aria-label="Completion filter">
        <label class="toggle-chip">
          <input type="radio" name="completedFilter" value="all" checked>
          <span>Show all</span>
        </label>
        <label class="toggle-chip">
          <input type="radio" name="completedFilter" value="completed" id="showCompletedOnly">
          <span>Show completed only</span>
        </label>
      </div>
    </div>

    <div class="filter-bar" id="categoryFilterBar" role="group" aria-label="Filter by category"></div>

    <section class="cards-grid" id="cardsGrid" aria-label="Bookmark cards"></section>
    <div class="empty-state" id="emptyState" hidden>No matching bookmarks. Try another keyword or category.</div>
    <div class="load-more-wrap" id="loadMoreWrap" hidden>
      <button type="button" class="load-more-btn" id="loadMoreBtn">Load more</button>
    </div>

    <footer>
      &copy; <span id="copyrightYear"></span> Easy Pocket Exporter
    </footer>
  </main>

  <dialog id="noteModal" class="note-modal" closedby="any" aria-labelledby="modalTitle">
    <div class="modal-shell">
      <div class="modal-header">
        <div class="modal-header-main">
          <div class="meta-tags" id="modalMeta"></div>
          <h2 class="modal-title" id="modalTitle"></h2>
        </div>
        <div class="modal-actions">
          <a class="source-link" id="modalSourceLink" href="#" target="_blank" rel="noopener noreferrer">Open source ↗</a>
          <button type="button" class="modal-close-btn" id="modalCloseBtn" aria-label="Close modal">×</button>
        </div>
      </div>
      <div class="modal-body" id="modalBody"></div>
    </div>
  </dialog>

  ${contentData || indexData ? `<script type="application/json" id="bookmarks">${escapeScriptJson(payload)}</script>` : ""}
  <script>
    (async function bootstrapDashboard() {
      const PAGE_SIZE = 60;
      const STORAGE_KEY = "learn-bookmarks:dashboard-v1";
      let data = { generated_at: "", total_items: 0, detailed_count: 0, items: [] };
      let items = [];

      document.getElementById("copyrightYear").textContent = new Date().getFullYear();
      const summaryBar = document.getElementById("summaryBar");
      const searchInput = document.getElementById("searchInput");
      const completedFilterInputs = document.querySelectorAll('input[name="completedFilter"]');
      const showCompletedOnly = document.getElementById("showCompletedOnly");
      const categoryFilterBar = document.getElementById("categoryFilterBar");
      const cardsGrid = document.getElementById("cardsGrid");
      const emptyState = document.getElementById("emptyState");
      const loadMoreWrap = document.getElementById("loadMoreWrap");
      const loadMoreBtn = document.getElementById("loadMoreBtn");

      const dialog = document.getElementById("noteModal");
      const modalTitle = document.getElementById("modalTitle");
      const modalMeta = document.getElementById("modalMeta");
      const modalSourceLink = document.getElementById("modalSourceLink");
      const modalBody = document.getElementById("modalBody");
      const modalCloseBtn = document.getElementById("modalCloseBtn");

      let activeCategory = "all";
      let visibleLimit = PAGE_SIZE;
      let savedState = {};

      const PLATFORM_LABELS = {
        rednote: "RedNote",
        wechat: "WeChat",
        x: "X",
        youtube: "YouTube"
      };

      function applyPlatformStyle(linkEl, platform) {
        const key = String(platform || "unknown").toLowerCase().replace(/[^a-z0-9-]/g, "");
        linkEl.className = "source-link" + (key && key !== "unknown" ? " platform-" + key : "");
        const label = PLATFORM_LABELS[key] || (key && key !== "unknown" ? key : "Open source");
        linkEl.textContent = label + " ↗";
      }

      try {
        savedState = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      } catch {
        savedState = {};
      }

      async function loadDataFromJson() {
        if (window.location.protocol === "file:") {
          const snapshot = document.getElementById("bookmarks");
          if (snapshot) return JSON.parse(snapshot.textContent);
          throw new Error(
            "Direct file:// access cannot fetch content.json. Run 'npm run serve' (or 'node skills/learn-bookmarks/scripts/content-store.mjs serve') and open http://127.0.0.1:4173."
          );
        }

        let response = await fetch("/api/content", { cache: "no-store" });
        if (!response.ok) {
          response = await fetch("../skills/learn-bookmarks/data/content.json", { cache: "no-store" });
        }
        if (!response.ok) {
          throw new Error("Failed to load content.json (" + response.status + ").");
        }

        const raw = await response.json();
        if (Array.isArray(raw.items)) {
          return raw;
        }

        const list = Object.values(raw.items || {}).map((item) => {
          const detail = item.detail || null;
          return {
            id: item.id,
            platform: item.platform || "unknown",
            title: item.title,
            url: item.url,
            duration: detail?.duration || null,
            category: item.category || "general",
            status: item.status || "unread",
            tldr: detail?.tldr || null,
            has_detail: Boolean(detail),
            detail
          };
        });

        return {
          generated_at: raw.updated_at || new Date().toISOString(),
          total_items: list.length,
          detailed_count: list.filter((entry) => entry.has_detail).length,
          items: list
        };
      }

      try {
        data = await loadDataFromJson();
        items = data.items || [];
      } catch (error) {
        emptyState.hidden = false;
        emptyState.textContent = error.message || "Failed to load content.json.";
        return;
      }

      function persistState() {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(savedState));
        } catch {
          // Ignore storage errors under restricted file:// contexts.
        }
      }

      // Completion lives in content.json; drop the copies older dashboards kept in this browser.
      const staleCardKeys = Object.keys(savedState).filter((key) => key.startsWith("card:"));
      if (staleCardKeys.length > 0) {
        staleCardKeys.forEach((key) => delete savedState[key]);
        persistState();
      }

      function isCardCompleted(item) {
        return item.status === "done";
      }

      async function saveCompleted(item, completed) {
        const response = await fetch("/api/items/" + encodeURIComponent(item.id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ completed })
        });
        if (!response.ok) {
          const errBody = await response.json().catch(() => ({}));
          throw new Error(errBody.error || "Save failed (" + response.status + ")");
        }
        item.status = (await response.json()).status;
      }

      function renderSummary() {
        const completedCount = items.filter(isCardCompleted).length;
        summaryBar.innerHTML = "";
        const pills = [
          { text: "Total: " + data.total_items },
          { text: "Scanned: " + data.detailed_count },
          { text: "Completed: " + completedCount, ok: completedCount > 0 },
          { text: "Updated: " + String(data.generated_at).slice(0, 10) }
        ];
        pills.forEach((info) => {
          const span = document.createElement("span");
          span.className = info.ok ? "pill ok" : "pill";
          span.textContent = info.text;
          summaryBar.appendChild(span);
        });
      }

      function buildCategoryFilter() {
        const counts = new Map();
        items.forEach((item) => {
          const cat = item.category || "general";
          counts.set(cat, (counts.get(cat) || 0) + 1);
        });

        const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
        const allEntries = [["all", items.length], ...sorted];

        categoryFilterBar.innerHTML = "";
        allEntries.forEach(([category, count]) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "filter-btn";
          button.dataset.filter = category;
          button.setAttribute("aria-pressed", String(category === activeCategory));
          button.textContent = (category === "all" ? "All" : category) + " (" + count + ")";
          button.addEventListener("click", () => {
            activeCategory = category;
            visibleLimit = PAGE_SIZE;
            categoryFilterBar.querySelectorAll(".filter-btn").forEach((btn) => {
              btn.setAttribute("aria-pressed", String(btn.dataset.filter === activeCategory));
            });
            renderGrid();
          });
          categoryFilterBar.appendChild(button);
        });
      }

      function getFilteredItems() {
        const query = searchInput.value.trim().toLowerCase();
        const completedOnly = showCompletedOnly.checked;

        const filtered = items.filter((item) => {
          if (activeCategory !== "all" && item.category !== activeCategory) return false;
          if (completedOnly && !isCardCompleted(item)) return false;
          if (query) {
            const platformKey = String(item.platform || "").toLowerCase();
            const haystack = (
              item.title + " " + item.category + " " + platformKey + " " + (PLATFORM_LABELS[platformKey] || "") + " " + item.id
            ).toLowerCase();
            if (!haystack.includes(query)) return false;
          }
          return true;
        });

        filtered.sort((a, b) => Number(b.has_detail) - Number(a.has_detail));
        return filtered;
      }

      function createPill(text, isOk) {
        const span = document.createElement("span");
        span.className = isOk ? "pill ok" : "pill";
        span.textContent = text;
        return span;
      }

      function openModal(item) {
        modalTitle.textContent = item.title;
        modalSourceLink.href = item.url || "#";
        applyPlatformStyle(modalSourceLink, item.platform);
        modalMeta.innerHTML = "";
        modalMeta.appendChild(createPill(item.category));

        modalBody.innerHTML = "";

        if (!item.detail) {
          const box = document.createElement("p");
          box.className = "tldr pending";
          box.textContent = "This item has not been deep-dived yet. Click 'Open source ↗' above, or send this prompt to an AI agent to extract its summary into content.json:";
          modalBody.appendChild(box);

          const pre = document.createElement("pre");
          pre.className = "prompt-block";
          pre.textContent = "Use learn-bookmarks to deep-dive " + item.id + " (" + item.title + ") and save detail into content.json";
          modalBody.appendChild(pre);
          dialog.showModal();
          return;
        }

        const detail = item.detail;
        const tldr = document.createElement("p");
        tldr.className = "tldr";
        const tldrLead = document.createElement("strong");
        tldrLead.textContent = "TL;DR: ";
        tldr.appendChild(tldrLead);
        tldr.appendChild(document.createTextNode(detail.tldr || ""));
        modalBody.appendChild(tldr);

        if (Array.isArray(detail.points) && detail.points.length > 0) {
          const label = document.createElement("div");
          label.className = "section-label";
          label.textContent = detail.points_heading || "Key points";
          modalBody.appendChild(label);

          const list = document.createElement("ol");
          list.className = "key-points";

          detail.points.forEach((point, idx) => {
            const li = document.createElement("li");
            const head = document.createElement("div");
            head.className = "point-head";

            const num = document.createElement("span");
            num.className = "point-num";
            num.textContent = String(idx + 1);
            head.appendChild(num);

            const title = document.createElement("span");
            title.className = "point-title";
            title.textContent = point.title || "";
            head.appendChild(title);

            if (point.time) {
              const time = document.createElement("span");
              time.className = "point-time";
              time.textContent = point.time;
              head.appendChild(time);
            }
            li.appendChild(head);

            if (point.desc) {
              const desc = document.createElement("p");
              desc.className = "point-desc";
              desc.textContent = point.desc;
              li.appendChild(desc);
            }

            if (Array.isArray(point.bullets) && point.bullets.length > 0) {
              const ul = document.createElement("ul");
              ul.className = "point-sublist";
              point.bullets.forEach((bullet) => {
                const subLi = document.createElement("li");
                if (typeof bullet === "string") {
                  subLi.textContent = bullet;
                } else {
                  if (bullet.lead) {
                    const strong = document.createElement("strong");
                    strong.textContent = bullet.lead + "：";
                    subLi.appendChild(strong);
                  }
                  subLi.appendChild(document.createTextNode(bullet.text || ""));
                }
                ul.appendChild(subLi);
              });
              li.appendChild(ul);
            }

            list.appendChild(li);
          });

          modalBody.appendChild(list);
        }

        if (detail.practice) {
          const practiceBox = document.createElement("div");
          practiceBox.className = "practice-box";

          const pLabel = document.createElement("div");
          pLabel.className = "section-label";
          pLabel.textContent = detail.practice_heading || "Hands-on practice (15–30 min)";
          practiceBox.appendChild(pLabel);

          const taskLabel = document.createElement("label");
          taskLabel.className = "task-item";
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          const taskKey = "task:" + item.id;
          checkbox.checked = Boolean(savedState[taskKey]);
          checkbox.addEventListener("change", () => {
            savedState[taskKey] = checkbox.checked;
            persistState();
          });
          const span = document.createElement("span");
          span.textContent = detail.practice;
          taskLabel.appendChild(checkbox);
          taskLabel.appendChild(span);
          practiceBox.appendChild(taskLabel);
          modalBody.appendChild(practiceBox);
        }

        if (detail.original_copy || detail.comments_summary || detail.prompt) {
          const detailsEl = document.createElement("details");
          const summaryEl = document.createElement("summary");
          summaryEl.textContent = "Show original copy, comments summary & prompt";
          detailsEl.appendChild(summaryEl);

          const bodyEl = document.createElement("div");
          bodyEl.className = "detail-body";

          if (detail.original_copy) {
            const p = document.createElement("p");
            const strong = document.createElement("strong");
            strong.textContent = "Original copy: ";
            p.appendChild(strong);
            p.appendChild(document.createTextNode(detail.original_copy));
            bodyEl.appendChild(p);
          }

          if (detail.comments_summary) {
            const p = document.createElement("p");
            const strong = document.createElement("strong");
            strong.textContent = "Comments summary: ";
            p.appendChild(strong);
            p.appendChild(document.createTextNode(detail.comments_summary));
            bodyEl.appendChild(p);
          }

          if (detail.prompt) {
            const pre = document.createElement("pre");
            pre.className = "prompt-block";
            pre.textContent = detail.prompt;
            bodyEl.appendChild(pre);
          }

          detailsEl.appendChild(bodyEl);
          modalBody.appendChild(detailsEl);
        }

        modalBody.scrollTop = 0;
        dialog.showModal();
      }

      function renderCard(item) {
        const card = document.createElement("article");
        card.className = "note-card";
        if (isCardCompleted(item)) {
          card.classList.add("is-completed");
        }

        const top = document.createElement("div");
        top.className = "card-top";

        const meta = document.createElement("div");
        meta.className = "meta-tags";
        meta.appendChild(createPill(item.category));

        const link = document.createElement("a");
        link.href = item.url || "#";
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        applyPlatformStyle(link, item.platform);

        top.appendChild(meta);
        top.appendChild(link);
        card.appendChild(top);

        const title = document.createElement("h2");
        title.className = "note-title";
        title.textContent = item.title;
        card.appendChild(title);

        const tldr = document.createElement("p");
        tldr.className = item.tldr ? "tldr" : "tldr pending";
        if (item.tldr) {
          const strong = document.createElement("strong");
          strong.textContent = "TL;DR: ";
          tldr.appendChild(strong);
          tldr.appendChild(document.createTextNode(item.tldr));
        } else {
          tldr.textContent = "Not scanned yet · Open source above or click Read more for the scan prompt.";
        }
        card.appendChild(tldr);

        const footer = document.createElement("div");
        footer.className = "card-footer";

        const label = document.createElement("label");
        label.className = "completed-toggle";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = isCardCompleted(item);
        checkbox.addEventListener("change", async () => {
          if (window.location.protocol === "file:") {
            checkbox.checked = isCardCompleted(item);
            window.alert(
              "To save to content.json, open the dashboard via:\\nnode skills/learn-bookmarks/scripts/content-store.mjs serve"
            );
            return;
          }

          checkbox.disabled = true;
          try {
            await saveCompleted(item, checkbox.checked);
          } catch (error) {
            checkbox.checked = isCardCompleted(item);
            window.alert(error.message || "Failed to save item.");
            return;
          } finally {
            checkbox.disabled = false;
          }
          card.classList.toggle("is-completed", isCardCompleted(item));
          renderSummary();
          if (showCompletedOnly.checked && !isCardCompleted(item)) {
            renderGrid();
            searchInput.focus();
          }
        });
        const labelText = document.createElement("span");
        labelText.textContent = "Completed";
        label.appendChild(checkbox);
        label.appendChild(labelText);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "delete-btn";
        deleteBtn.textContent = "Delete";
        deleteBtn.addEventListener("click", async () => {
          if (window.location.protocol === "file:") {
            window.alert(
              "To delete directly from content.json, open the dashboard via:\\nnode skills/learn-bookmarks/scripts/content-store.mjs serve"
            );
            return;
          }
          if (!window.confirm('Delete "' + item.title + '" from content.json permanently?')) {
            return;
          }

          deleteBtn.disabled = true;
          deleteBtn.textContent = "Deleting...";
          try {
            const response = await fetch("/api/items/" + encodeURIComponent(item.id), {
              method: "DELETE"
            });
            if (!response.ok) {
              const errBody = await response.json().catch(() => ({}));
              throw new Error(errBody.error || "Delete failed (" + response.status + ")");
            }

            const idx = data.items.findIndex((entry) => entry.id === item.id);
            if (idx >= 0) {
              data.items.splice(idx, 1);
            }
            data.total_items = data.items.length;
            data.detailed_count = data.items.filter((entry) => entry.has_detail).length;
            renderSummary();
            buildCategoryFilter();
            renderGrid();
          } catch (error) {
            deleteBtn.disabled = false;
            deleteBtn.textContent = "Delete";
            window.alert(error.message || "Failed to delete item.");
          }
        });

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "read-more-btn";
        btn.textContent = "Read more";
        btn.addEventListener("click", () => openModal(item));

        actions.appendChild(deleteBtn);
        actions.appendChild(btn);
        footer.appendChild(label);
        footer.appendChild(actions);
        card.appendChild(footer);

        return card;
      }

      function renderGrid() {
        const filtered = getFilteredItems();
        cardsGrid.innerHTML = "";

        if (filtered.length === 0) {
          emptyState.hidden = false;
          loadMoreWrap.hidden = true;
          return;
        }

        emptyState.hidden = true;
        const slice = filtered.slice(0, visibleLimit);
        const fragment = document.createDocumentFragment();
        slice.forEach((item) => fragment.appendChild(renderCard(item)));
        cardsGrid.appendChild(fragment);

        if (filtered.length > visibleLimit) {
          loadMoreWrap.hidden = false;
          loadMoreBtn.textContent =
            "Load more (showing " + slice.length + " / " + filtered.length + ")";
        } else {
          loadMoreWrap.hidden = true;
        }
      }

      searchInput.addEventListener("input", () => {
        visibleLimit = PAGE_SIZE;
        renderGrid();
      });
      completedFilterInputs.forEach((input) => {
        input.addEventListener("change", () => {
          visibleLimit = PAGE_SIZE;
          renderGrid();
        });
      });
      loadMoreBtn.addEventListener("click", () => {
        visibleLimit += PAGE_SIZE;
        renderGrid();
      });

      modalCloseBtn.addEventListener("click", () => dialog.close());
      if (!("closedBy" in HTMLDialogElement.prototype)) {
        dialog.addEventListener("click", (event) => {
          if (event.target !== dialog) return;
          const rect = dialog.getBoundingClientRect();
          const inside =
            rect.top <= event.clientY &&
            event.clientY <= rect.top + rect.height &&
            rect.left <= event.clientX &&
            event.clientX <= rect.left + rect.width;
          if (!inside) dialog.close();
        });
      }

      renderSummary();
      buildCategoryFilter();
      renderGrid();
    })();
  </script>
</body>
</html>
`;

  return { html, payload };
}

export function renderHtmlReport({ storeDir = null, indexData = null, contentData = null, outputFile = DEFAULT_OUTPUT_FILE }) {
  const { html, payload } = buildReportHtml({ storeDir, indexData, contentData });
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, html, "utf8");
  return {
    output_file: outputFile,
    total_items: payload.total_items,
    detailed_count: payload.detailed_count
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    const fileIndex = args.indexOf("--file");
    const outIndex = args.indexOf("--out");
    const contentFile = fileIndex >= 0 && args[fileIndex + 1] ? path.resolve(args[fileIndex + 1]) : DEFAULT_CONTENT_FILE;
    const outputFile = outIndex >= 0 && args[outIndex + 1] ? path.resolve(args[outIndex + 1]) : DEFAULT_OUTPUT_FILE;
    const contentData = JSON.parse(fs.readFileSync(contentFile, "utf8"));
    const result = renderHtmlReport({ contentData, outputFile });
    console.log(JSON.stringify({ content_file: contentFile, ...result }, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
