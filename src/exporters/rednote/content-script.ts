(function bootstrapFavoritesExporterContentScript(): void {
  interface ExporterWindow extends Window {
    __REDNOTE_FAVORITES_EXPORTER_CONTENT__?: boolean;
  }

  interface RawCapturedRecord {
    note_id?: string | number | null;
    xsec_token?: string | null;
    url?: string | null;
    title?: string | null;
    source?: string | null;
    sources?: readonly string[];
    first_seen_at?: string | null;
    last_seen_at?: string | null;
    captured_at?: string | null;
  }

  interface FavoriteRecord {
    note_id: string;
    xsec_token: string | null;
    url: string | null;
    title: string | null;
    source: string;
    sources: string[];
    first_seen_at: string;
    last_seen_at: string;
  }

  interface PageInfo {
    cursor: string | null;
    has_more: boolean;
    num: number | null;
    page: number | null;
  }

  interface BridgeMessagePayload {
    page?: PageInfo | null;
    items?: RawCapturedRecord[];
    transport?: string;
    api_path?: string;
    url?: string;
    message?: string;
  }

  interface BridgeMessage {
    source?: string;
    type?: string;
    payload?: BridgeMessagePayload;
  }

  interface SourceCounts {
    ssr: number;
    xhr: number;
    fetch: number;
    dom: number;
  }

  interface ExporterState {
    items: Map<string, FavoriteRecord>;
    running: boolean;
    idleRounds: number;
    bridgeReady: boolean;
    lastGrowthAt: number;
    lastNetworkAt: number;
    lastDomScanAt: number;
    lastApiPath: string | null;
    pageInfo: PageInfo | null;
    statusText: string;
    timerId: number | null;
  }

  interface PanelUi {
    host: HTMLDivElement | null;
    shadow: ShadowRoot | null;
    countValue: HTMLElement | null;
    tokenValue: HTMLElement | null;
    sourceValue: HTMLElement | null;
    lastApiValue: HTMLElement | null;
    statusValue: HTMLElement | null;
    startButton: HTMLButtonElement | null;
    stopButton: HTMLButtonElement | null;
    exportButton: HTMLButtonElement | null;
    resetButton: HTMLButtonElement | null;
    scanButton: HTMLButtonElement | null;
  }

  const exporterWindow = window as ExporterWindow;
  if (exporterWindow.__REDNOTE_FAVORITES_EXPORTER_CONTENT__) {
    return;
  }
  exporterWindow.__REDNOTE_FAVORITES_EXPORTER_CONTENT__ = true;

  const BRIDGE_SOURCE = "rednote-favorites-exporter";
  const SHADOW_HOST_ID = "rednote-favorites-exporter-host";
  const SCAN_EVENT = "rednote-favorites-exporter:scan-now";
  const AUTO_SCROLL_DELAY_MS = 1400;
  const MAX_IDLE_ROUNDS = 6;
  const MAX_TITLE_LENGTH = 120;

  const state: ExporterState = {
    items: new Map(),
    running: false,
    idleRounds: 0,
    bridgeReady: false,
    lastGrowthAt: 0,
    lastNetworkAt: 0,
    lastDomScanAt: 0,
    lastApiPath: null,
    pageInfo: null,
    statusText: "Waiting for page ready",
    timerId: null
  };

  const ui: PanelUi = {
    host: null,
    shadow: null,
    countValue: null,
    tokenValue: null,
    sourceValue: null,
    lastApiValue: null,
    statusValue: null,
    startButton: null,
    stopButton: null,
    exportButton: null,
    resetButton: null,
    scanButton: null
  };

  function injectPageBridge(): void {
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("page-bridge.js");
    script.async = false;
    script.dataset.rednoteFavoritesExporter = "true";
    script.addEventListener("load", () => {
      script.remove();
    });

    (document.head || document.documentElement).appendChild(script);
  }

  function ensurePanel(): void {
    if (ui.host) {
      return;
    }

    const host = document.createElement("div");
    host.id = SHADOW_HOST_ID;
    host.style.position = "fixed";
    host.style.right = "16px";
    host.style.bottom = "16px";
    host.style.zIndex = "2147483647";

    const root = host.attachShadow({ mode: "open" });
    root.innerHTML =
      "<style>" +
      "#panel{" +
      "width:320px;" +
      "background:linear-gradient(180deg,#fffef6 0%,#fff 100%);" +
      "border:1px solid rgba(34,34,34,0.14);" +
      "border-radius:14px;" +
      "box-shadow:0 18px 40px rgba(34,34,34,0.12);" +
      'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif;' +
      "color:#222;" +
      "padding:14px;" +
      "}" +
      ".title{font-size:15px;font-weight:700;margin-bottom:10px;}" +
      ".meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;}" +
      ".card{background:#fff;border:1px solid rgba(34,34,34,0.08);border-radius:10px;padding:8px 10px;}" +
      ".label{font-size:11px;color:#666;margin-bottom:4px;}" +
      ".value{font-size:14px;font-weight:600;word-break:break-word;}" +
      ".value.mono{font-size:12px;font-weight:500;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}" +
      ".status{font-size:12px;line-height:1.5;background:#fff;border:1px solid rgba(34,34,34,0.08);border-radius:10px;padding:10px;margin-bottom:10px;}" +
      ".buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}" +
      "button{appearance:none;border:none;border-radius:10px;padding:10px 12px;font-size:13px;font-weight:600;cursor:pointer;transition:transform .12s ease,opacity .12s ease;}" +
      "button:hover{transform:translateY(-1px);}" +
      "button:disabled{opacity:.55;cursor:not-allowed;transform:none;}" +
      ".primary{background:#ff2442;color:#fff;}" +
      ".secondary{background:#222;color:#fff;}" +
      ".ghost{background:#f3f3f0;color:#222;}" +
      ".warn{background:#fff0df;color:#9f4c00;}" +
      ".hint{font-size:11px;line-height:1.5;color:#666;margin-top:10px;}" +
      "</style>" +
      '<div id="panel">' +
      '<div class="title">RedNote Favorites Exporter</div>' +
      '<div class="meta">' +
      '<div class="card"><div class="label">Items</div><div class="value" data-role="count">0</div></div>' +
      '<div class="card"><div class="label">Missing token</div><div class="value" data-role="token-missing">0</div></div>' +
      '<div class="card" style="grid-column:1 / -1;"><div class="label">Sources</div><div class="value" data-role="sources">Not started</div></div>' +
      '<div class="card" style="grid-column:1 / -1;"><div class="label">Last API</div><div class="value mono" data-role="last-api">None yet</div></div>' +
      "</div>" +
      '<div class="status" data-role="status">Waiting for page ready</div>' +
      '<div class="buttons">' +
      '<button class="primary" data-action="start">Start</button>' +
      '<button class="secondary" data-action="stop">Stop</button>' +
      '<button class="ghost" data-action="scan">Rescan SSR</button>' +
      '<button class="ghost" data-action="export">Export JSON</button>' +
      '<button class="warn" data-action="reset" style="grid-column:1 / -1;">Clear results</button>' +
      "</div>" +
      '<div class="hint">Supports profile Collects tab and /board/ pages: refresh once, then click Start to capture SSR and paginated XHR/Fetch responses.</div>' +
      "</div>";

    ui.host = host;
    ui.shadow = root;
    ui.countValue = root.querySelector<HTMLElement>('[data-role="count"]');
    ui.tokenValue = root.querySelector<HTMLElement>('[data-role="token-missing"]');
    ui.sourceValue = root.querySelector<HTMLElement>('[data-role="sources"]');
    ui.lastApiValue = root.querySelector<HTMLElement>('[data-role="last-api"]');
    ui.statusValue = root.querySelector<HTMLElement>('[data-role="status"]');
    ui.startButton = root.querySelector<HTMLButtonElement>('[data-action="start"]');
    ui.stopButton = root.querySelector<HTMLButtonElement>('[data-action="stop"]');
    ui.exportButton = root.querySelector<HTMLButtonElement>('[data-action="export"]');
    ui.resetButton = root.querySelector<HTMLButtonElement>('[data-action="reset"]');
    ui.scanButton = root.querySelector<HTMLButtonElement>('[data-action="scan"]');

    ui.startButton?.addEventListener("click", startCollection);
    ui.stopButton?.addEventListener("click", () => {
      stopCollection();
    });
    ui.exportButton?.addEventListener("click", exportResults);
    ui.resetButton?.addEventListener("click", resetResults);
    ui.scanButton?.addEventListener("click", requestInitialSnapshot);

    (document.body || document.documentElement).appendChild(host);
    render();
  }

  function setStatus(text: string): void {
    state.statusText = text;
    render();
  }

  function normalizeText(value: unknown): string | null {
    if (value == null) {
      return null;
    }

    const text = String(value).replace(/\s+/g, " ").trim();
    if (!text) {
      return null;
    }
    return text.slice(0, MAX_TITLE_LENGTH);
  }

  function buildExploreUrl(noteId: string, token: string | null): string {
    const baseUrl = "https://www.xiaohongshu.com/explore/" + encodeURIComponent(noteId);
    return token ? baseUrl + "?xsec_token=" + encodeURIComponent(token) : baseUrl;
  }

  function sanitizeRecord(input: RawCapturedRecord | null | undefined): FavoriteRecord | null {
    if (!input || !input.note_id) {
      return null;
    }

    const noteId = String(input.note_id);
    const rawToken = input.xsec_token == null ? "" : String(input.xsec_token).trim();
    const token = rawToken || null;
    const sources = Array.isArray(input.sources)
      ? input.sources.filter((entry): entry is string => Boolean(entry))
      : input.source
        ? [String(input.source)]
        : [];
    const resolvedUrl = token
      ? buildExploreUrl(noteId, token)
      : input.url || buildExploreUrl(noteId, null);
    const now = new Date().toISOString();

    return {
      note_id: noteId,
      xsec_token: token,
      url: resolvedUrl,
      title: normalizeText(input.title),
      source: sources.join(","),
      sources,
      first_seen_at: input.first_seen_at || input.captured_at || now,
      last_seen_at: input.last_seen_at || input.captured_at || now
    };
  }

  function mergeRecord(existing: FavoriteRecord | undefined, incoming: FavoriteRecord): FavoriteRecord {
    const now = new Date().toISOString();
    const base: FavoriteRecord = existing
      ? {
          note_id: existing.note_id,
          xsec_token: existing.xsec_token,
          url: existing.url,
          title: existing.title,
          source: existing.source,
          sources: existing.sources.slice(),
          first_seen_at: existing.first_seen_at,
          last_seen_at: existing.last_seen_at
        }
      : {
          note_id: incoming.note_id,
          xsec_token: null,
          url: null,
          title: null,
          source: "",
          sources: [],
          first_seen_at: incoming.first_seen_at || now,
          last_seen_at: now
        };

    const isDomOnly = incoming.sources.length === 1 && incoming.sources[0] === "dom";

    type MergeableField = "xsec_token" | "url" | "title";
    const fields: readonly MergeableField[] = ["xsec_token", "url", "title"];

    for (const field of fields) {
      const nextValue = incoming[field];
      if (nextValue == null || nextValue.trim() === "") {
        continue;
      }
      const existingValue = base[field];
      if (isDomOnly && existingValue != null && existingValue.trim() !== "") {
        continue;
      }
      base[field] = nextValue;
    }

    if (base.note_id) {
      if (base.xsec_token) {
        base.url = buildExploreUrl(base.note_id, base.xsec_token);
      } else if (!base.url) {
        base.url = buildExploreUrl(base.note_id, null);
      }
    }

    const sourceList = new Set(base.sources);
    for (const source of incoming.sources) {
      if (source) {
        sourceList.add(source);
      }
    }
    base.sources = Array.from(sourceList);
    base.source = base.sources.join(",");
    base.last_seen_at = incoming.last_seen_at || now;

    return base;
  }

  function mergeItems(rawItems: readonly RawCapturedRecord[]): { added: number; updated: number } {
    let added = 0;
    let updated = 0;

    for (const rawItem of rawItems) {
      const item = sanitizeRecord(rawItem);
      if (!item) {
        continue;
      }

      const current = state.items.get(item.note_id);
      const merged = mergeRecord(current, item);

      if (!current) {
        added += 1;
      } else if (JSON.stringify(current) !== JSON.stringify(merged)) {
        updated += 1;
      }

      state.items.set(item.note_id, merged);
    }

    if (added > 0 || updated > 0) {
      state.lastGrowthAt = Date.now();
      render();
    }

    return { added, updated };
  }

  function parseNoteIdFromHref(href: string | null): {
    note_id: string;
    xsec_token: string | null;
    url: string;
  } | null {
    if (!href) {
      return null;
    }

    try {
      const url = new URL(href, window.location.origin);
      const match = url.pathname.match(/\/explore\/([^/?#]+)/);
      if (!match || !match[1]) {
        return null;
      }

      return {
        note_id: decodeURIComponent(match[1]),
        xsec_token: url.searchParams.get("xsec_token"),
        url: url.toString()
      };
    } catch {
      return null;
    }
  }

  function extractTitleFromAnchor(anchor: HTMLAnchorElement): string | null {
    const imageAlt = anchor.querySelector<HTMLImageElement>("img[alt]");
    if (imageAlt && normalizeText(imageAlt.alt)) {
      return normalizeText(imageAlt.alt);
    }
    return normalizeText(anchor.textContent);
  }

  function scanDomCards(): { added: number; updated: number } {
    const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/explore/"]'));
    const payload: RawCapturedRecord[] = [];

    for (const anchor of anchors) {
      const parsed = parseNoteIdFromHref(anchor.getAttribute("href") || anchor.href);
      if (!parsed || !parsed.note_id) {
        continue;
      }

      payload.push({
        note_id: parsed.note_id,
        xsec_token: parsed.xsec_token,
        url: parsed.url,
        title: extractTitleFromAnchor(anchor),
        source: "dom",
        captured_at: new Date().toISOString()
      });
    }

    state.lastDomScanAt = Date.now();
    return mergeItems(payload);
  }

  function countMissingTokens(): number {
    let total = 0;
    state.items.forEach((item) => {
      if (!item.xsec_token) {
        total += 1;
      }
    });
    return total;
  }

  function countSources(): SourceCounts {
    const summary: SourceCounts = { ssr: 0, xhr: 0, fetch: 0, dom: 0 };
    state.items.forEach((item) => {
      for (const source of item.sources) {
        if (source === "ssr" || source === "xhr" || source === "fetch" || source === "dom") {
          summary[source] += 1;
        }
      }
    });
    return summary;
  }

  function summarizeSources(): string {
    const summary = countSources();
    return `SSR ${summary.ssr} / XHR ${summary.xhr} / Fetch ${summary.fetch} / DOM ${summary.dom}`;
  }

  function render(): void {
    if (!ui.host) {
      return;
    }

    if (ui.countValue) ui.countValue.textContent = String(state.items.size);
    if (ui.tokenValue) ui.tokenValue.textContent = String(countMissingTokens());
    if (ui.sourceValue) ui.sourceValue.textContent = summarizeSources();
    if (ui.lastApiValue) ui.lastApiValue.textContent = state.lastApiPath || "None yet";
    if (ui.statusValue) ui.statusValue.textContent = state.statusText;
    if (ui.startButton) ui.startButton.disabled = state.running;
    if (ui.stopButton) ui.stopButton.disabled = !state.running;
    if (ui.exportButton) ui.exportButton.disabled = state.items.size === 0;
  }

  function requestInitialSnapshot(): void {
    window.dispatchEvent(new CustomEvent(SCAN_EVENT));
    setStatus("Requested initial SSR rescan");
  }

  function isNearBottom(): boolean {
    const scroller = document.scrollingElement || document.documentElement || document.body;
    if (!scroller) {
      return false;
    }
    return scroller.scrollTop + window.innerHeight >= scroller.scrollHeight - 120;
  }

  function scrollOnce(): void {
    const scroller = document.scrollingElement || document.documentElement || document.body;
    if (!scroller) {
      return;
    }
    scroller.scrollBy({
      top: Math.max(480, Math.floor(window.innerHeight * 0.82)),
      left: 0,
      behavior: "smooth"
    });
  }

  function stopCollection(reason?: string): void {
    state.running = false;
    if (state.timerId !== null) {
      window.clearTimeout(state.timerId);
      state.timerId = null;
    }
    setStatus(reason || "Collection stopped");
  }

  function scheduleNextTick(): void {
    state.timerId = window.setTimeout(() => {
      if (!state.running) {
        return;
      }

      const before = state.items.size;
      scanDomCards();
      scrollOnce();

      state.timerId = window.setTimeout(() => {
        if (!state.running) {
          return;
        }

        scanDomCards();

        const after = state.items.size;
        const grew = after > before || Date.now() - state.lastNetworkAt < AUTO_SCROLL_DELAY_MS;

        if (grew) {
          state.idleRounds = 0;
          setStatus(`Collecting... ${after} items captured`);
        } else {
          state.idleRounds += 1;
          setStatus(`Scrolling... no new items (${state.idleRounds} idle rounds)`);
        }

        if (state.idleRounds >= MAX_IDLE_ROUNDS && isNearBottom()) {
          stopCollection("Auto-stopped: reached bottom with no new items");
          return;
        }

        scheduleNextTick();
      }, AUTO_SCROLL_DELAY_MS);
    }, 120);
  }

  function startCollection(): void {
    if (state.running) {
      return;
    }

    state.running = true;
    state.idleRounds = 0;
    scanDomCards();
    requestInitialSnapshot();
    setStatus("Starting collection, scrolling favorites page");
    scheduleNextTick();
  }

  function resetResults(): void {
    stopCollection("Cleared current results");
    state.items.clear();
    state.pageInfo = null;
    state.lastApiPath = null;
    state.lastGrowthAt = 0;
    state.lastNetworkAt = 0;
    render();
  }

  function exportResults(): void {
    if (state.items.size === 0) {
      setStatus("No items available to export");
      return;
    }

    const items = Array.from(state.items.values()).sort((left, right) =>
      String(left.first_seen_at).localeCompare(String(right.first_seen_at))
    );

    const payload = {
      platform: "rednote",
      exported_at: new Date().toISOString(),
      page_url: window.location.href,
      total_items: items.length,
      missing_token_count: countMissingTokens(),
      source_counts: countSources(),
      last_api_path: state.lastApiPath,
      page_info: state.pageInfo,
      items
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const fileName = "rednote-favorites-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";

    anchor.href = url;
    anchor.download = fileName;
    anchor.style.display = "none";
    document.documentElement.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);

    setStatus(`Exported ${items.length} items to ${fileName}`);
  }

  function handleBridgeMessage(event: MessageEvent<unknown>): void {
    if (event.source !== window || !event.data || typeof event.data !== "object") {
      return;
    }
    const message = event.data as BridgeMessage;
    if (message.source !== BRIDGE_SOURCE) {
      return;
    }

    const type = message.type;
    const payload = message.payload || {};

    if (type === "BRIDGE_READY") {
      state.bridgeReady = true;
      setStatus("Injected. If you just enabled the extension, refresh the favorites page once before starting");
      return;
    }

    if (type === "INITIAL_SNAPSHOT") {
      state.pageInfo = payload.page || state.pageInfo;
      mergeItems(payload.items || []);
      setStatus(`Captured initial SSR data, ${state.items.size} items so far`);
      return;
    }

    if (type === "COLLECT_PAGE") {
      state.lastNetworkAt = Date.now();
      state.pageInfo = payload.page || state.pageInfo;
      const batchItems = Array.isArray(payload.items) ? payload.items : [];
      const transportLabel = payload.transport === "fetch" ? "Fetch" : "XHR";
      const apiPath = payload.api_path || payload.url || "unknown path";
      state.lastApiPath = `[${transportLabel}] ${apiPath} (${batchItems.length} items)`;
      mergeItems(batchItems);
      setStatus(`Captured ${transportLabel} page (${batchItems.length} items), ${state.items.size} total`);
      return;
    }

    if (type === "XHR_PARSE_ERROR") {
      setStatus(`Failed to parse paginated response: ${payload.message || "unknown error"}`);
    }
  }

  function bootstrap(): void {
    window.addEventListener("message", handleBridgeMessage, false);
    injectPageBridge();

    if (document.readyState === "loading") {
      document.addEventListener(
        "DOMContentLoaded",
        () => {
          ensurePanel();
          scanDomCards();
        },
        { once: true }
      );
    } else {
      ensurePanel();
      scanDomCards();
    }
  }

  bootstrap();
})();
