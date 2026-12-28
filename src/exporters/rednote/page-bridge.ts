(function bootstrapFavoritesExporterBridge(): void {
  type UnknownRecord = Record<string, unknown>;

  interface BridgeWindow extends Window {
    __REDNOTE_FAVORITES_EXPORTER_BRIDGE__?: boolean;
    __INITIAL_STATE__?: unknown;
  }

  interface PatchedXmlHttpRequest extends XMLHttpRequest {
    __rednoteFavoritesExporterMeta?: {
      method: string;
      url: string;
    };
  }

  interface NormalizedFavoriteItem {
    note_id: string;
    xsec_token: string | null;
    url: string;
    title: string | null;
    source: string;
    captured_at: string;
  }

  interface PageInfo {
    cursor: string | null;
    has_more: boolean;
    num: number | null;
    page: number | null;
  }

  interface SnapshotResult {
    items: NormalizedFavoriteItem[];
    page: PageInfo;
  }

  interface FoundNoteArray {
    items: unknown[];
    container: UnknownRecord | null;
  }

  const bridgeWindow = window as BridgeWindow;
  if (bridgeWindow.__REDNOTE_FAVORITES_EXPORTER_BRIDGE__) {
    return;
  }
  bridgeWindow.__REDNOTE_FAVORITES_EXPORTER_BRIDGE__ = true;

  const BRIDGE_SOURCE = "rednote-favorites-exporter";
  const COLLECT_PATH = "/api/sns/web/v2/note/collect/page";
  const API_PREFIX = "/api/sns/web/";
  const IGNORED_API_SEGMENTS: readonly string[] = [
    "/comment/",
    "/reply/",
    "/user/otherinfo",
    "/user/me",
    "/im/",
    "/notification",
    "/unread",
    "/like/page",
    "/user_posted",
    "/homefeed",
    "/search/notes",
    "/redcaptcha"
  ];
  let initialSnapshotSent = false;
  let pollAttempts = 0;
  const maxPollAttempts = 60;

  function emit(type: string, payload?: unknown): void {
    window.postMessage(
      {
        source: BRIDGE_SOURCE,
        type,
        payload: payload || {}
      },
      "*"
    );
  }

  function isRecord(value: unknown): value is UnknownRecord {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function isPlainObject(value: unknown): value is UnknownRecord {
    return Object.prototype.toString.call(value) === "[object Object]";
  }

  function unwrapReactive(value: unknown, depth = 0): unknown {
    if (depth > 8 || value == null) {
      return value;
    }

    if (Array.isArray(value)) {
      return value.map((item) => unwrapReactive(item, depth + 1));
    }

    if (!isRecord(value)) {
      return value;
    }

    if (Object.prototype.hasOwnProperty.call(value, "_rawValue")) {
      return unwrapReactive(value._rawValue, depth + 1);
    }

    if (Object.prototype.hasOwnProperty.call(value, "__v_raw")) {
      return unwrapReactive(value.__v_raw, depth + 1);
    }

    if (Object.prototype.hasOwnProperty.call(value, "value") && Object.keys(value).length <= 4) {
      return unwrapReactive(value.value, depth + 1);
    }

    return value;
  }

  function asRecord(value: unknown): UnknownRecord {
    const unwrapped = unwrapReactive(value);
    return isRecord(unwrapped) ? unwrapped : {};
  }

  function pickFirst(values: readonly unknown[]): unknown {
    for (const candidate of values) {
      if (candidate == null) {
        continue;
      }
      if (typeof candidate === "string" && candidate.trim() === "") {
        continue;
      }
      return candidate;
    }
    return null;
  }

  function toStringOrNull(value: unknown): string | null {
    return value == null ? null : String(value);
  }

  function extractNoteCard(item: UnknownRecord): UnknownRecord {
    const candidate = unwrapReactive(item.noteCard) || unwrapReactive(item.note_card) || unwrapReactive(item.note);
    return isRecord(candidate) ? candidate : item;
  }

  function normalizeFavoriteItem(rawItem: unknown, source: string): NormalizedFavoriteItem | null {
    const item = asRecord(rawItem);
    const noteCard = extractNoteCard(item);

    const noteId = pickFirst([
      item.note_id,
      item.noteId,
      item.id,
      noteCard.note_id,
      noteCard.noteId,
      noteCard.id
    ]);

    if (!noteId) {
      return null;
    }

    const xsecToken = pickFirst([
      item.xsec_token,
      item.xsecToken,
      noteCard.xsec_token,
      noteCard.xsecToken
    ]);

    const title = pickFirst([
      noteCard.displayTitle,
      noteCard.display_title,
      noteCard.title,
      item.displayTitle,
      item.display_title,
      item.title
    ]);

    const baseUrl = "https://www.xiaohongshu.com/explore/" + encodeURIComponent(String(noteId));
    const url = xsecToken ? baseUrl + "?xsec_token=" + encodeURIComponent(String(xsecToken)) : baseUrl;

    return {
      note_id: String(noteId),
      xsec_token: toStringOrNull(xsecToken),
      url,
      title: toStringOrNull(title),
      source,
      captured_at: new Date().toISOString()
    };
  }

  function normalizePageInfo(rawQuery: unknown): PageInfo {
    const query = asRecord(rawQuery);
    return {
      cursor: toStringOrNull(pickFirst([query.cursor])),
      has_more: Boolean(pickFirst([query.hasMore, query.has_more, query.hasMore === false ? false : null])),
      num: query.num == null ? null : Number(query.num),
      page: query.page == null ? null : Number(query.page)
    };
  }

  function looksLikeNoteItem(rawItem: unknown, requireToken: boolean): boolean {
    const item = unwrapReactive(rawItem);
    if (!isRecord(item)) {
      return false;
    }

    const noteCard = extractNoteCard(item);
    const noteId = pickFirst([
      item.note_id,
      item.noteId,
      item.id,
      noteCard.note_id,
      noteCard.noteId,
      noteCard.id
    ]);

    if (!noteId) {
      return false;
    }

    const xsecToken = pickFirst([
      item.xsec_token,
      item.xsecToken,
      noteCard.xsec_token,
      noteCard.xsecToken
    ]);

    if (requireToken) {
      return Boolean(xsecToken);
    }

    return Boolean(
      xsecToken ||
        noteCard.displayTitle ||
        noteCard.display_title ||
        item.displayTitle ||
        item.display_title ||
        item.noteCard ||
        item.note_card
    );
  }

  function extractFavoriteItems(rawCollection: unknown): unknown[] {
    const collection = unwrapReactive(rawCollection);
    if (Array.isArray(collection)) {
      return collection;
    }
    if (!isPlainObject(collection)) {
      return [];
    }

    const candidateKeys = ["notes", "note_list", "noteList", "items", "list", "board_notes", "boardNotes"];
    for (const key of candidateKeys) {
      const list = unwrapReactive(collection[key]);
      if (Array.isArray(list)) {
        return list;
      }
    }
    return [];
  }

  function findNoteArrayInObject(root: unknown, maxDepth: number, requireToken: boolean): FoundNoteArray | null {
    const visited = new Set<unknown>();

    function search(node: unknown, depth: number): FoundNoteArray | null {
      const current = unwrapReactive(node);
      if (!current || typeof current !== "object" || depth > maxDepth) {
        return null;
      }

      if (visited.has(current)) {
        return null;
      }
      visited.add(current);

      if (Array.isArray(current)) {
        if (current.length > 0 && current.some((entry) => looksLikeNoteItem(entry, requireToken))) {
          return { items: current, container: null };
        }
        return null;
      }

      const currentRecord = current as UnknownRecord;
      const direct = extractFavoriteItems(currentRecord);
      if (direct.length > 0 && direct.some((entry) => looksLikeNoteItem(entry, requireToken))) {
        return { items: direct, container: currentRecord };
      }

      for (const key of Object.keys(currentRecord)) {
        const found = search(currentRecord[key], depth + 1);
        if (found) {
          if (!found.container) {
            found.container = currentRecord;
          }
          return found;
        }
      }

      return null;
    }

    return search(root, 0);
  }

  function mapNormalizedItems(rawList: readonly unknown[], source: string): NormalizedFavoriteItem[] {
    const result: NormalizedFavoriteItem[] = [];
    for (const entry of rawList) {
      const normalized = normalizeFavoriteItem(entry, source);
      if (normalized) {
        result.push(normalized);
      }
    }
    return result;
  }

  function readBoardInitialSnapshot(state: UnknownRecord): SnapshotResult | null {
    const preferredRoots = [state.board, state.boardDetail, state.collection, state.favorite];
    for (const rawRoot of preferredRoots) {
      const root = unwrapReactive(rawRoot);
      if (!root) {
        continue;
      }
      const found = findNoteArrayInObject(root, 4, false);
      if (found && found.items.length > 0) {
        return {
          items: mapNormalizedItems(found.items, "ssr"),
          page: normalizePageInfo(found.container || root)
        };
      }
    }

    const fallback = findNoteArrayInObject(state, 4, true);
    if (fallback && fallback.items.length > 0) {
      return {
        items: mapNormalizedItems(fallback.items, "ssr"),
        page: normalizePageInfo(fallback.container)
      };
    }

    return null;
  }

  function readInitialSnapshot(): SnapshotResult | null {
    const state = unwrapReactive(bridgeWindow.__INITIAL_STATE__);
    if (!isRecord(state)) {
      return null;
    }

    if (window.location.pathname.indexOf("/board") === 0) {
      return readBoardInitialSnapshot(state);
    }

    if (!state.user) {
      return null;
    }

    const userState = asRecord(state.user);
    const notesCollection = unwrapReactive(userState.notes);
    const queriesCollection = unwrapReactive(userState.noteQueries);

    if (!notesCollection) {
      return null;
    }

    const favoriteList = Array.isArray(notesCollection)
      ? notesCollection[1]
      : isRecord(notesCollection)
        ? notesCollection["1"]
        : null;
    const favoriteQuery = Array.isArray(queriesCollection)
      ? queriesCollection[1]
      : isRecord(queriesCollection)
        ? queriesCollection["1"]
        : null;

    return {
      items: mapNormalizedItems(extractFavoriteItems(favoriteList), "ssr"),
      page: normalizePageInfo(favoriteQuery)
    };
  }

  function tryEmitInitialSnapshot(force: boolean): boolean {
    const snapshot = readInitialSnapshot();
    if (!snapshot) {
      return false;
    }
    if (!force && initialSnapshotSent && snapshot.items.length === 0) {
      return false;
    }
    if (snapshot.items.length > 0 || snapshot.page.cursor || snapshot.page.has_more) {
      emit("INITIAL_SNAPSHOT", snapshot);
      initialSnapshotSent = true;
      return true;
    }
    return false;
  }

  function startInitialStatePolling(): void {
    const timer = window.setInterval(() => {
      pollAttempts += 1;
      if (tryEmitInitialSnapshot(false) || pollAttempts >= maxPollAttempts) {
        window.clearInterval(timer);
      }
    }, 500);
  }

  function extractPathname(rawUrl: unknown): string {
    if (!rawUrl) {
      return "";
    }
    try {
      return new URL(String(rawUrl), window.location.origin).pathname || "";
    } catch {
      return String(rawUrl).split("?")[0] || "";
    }
  }

  function isExplicitCollectOrBoardPath(pathname: string): boolean {
    const lower = pathname.toLowerCase();
    return (
      lower.indexOf(COLLECT_PATH) !== -1 ||
      lower.indexOf("/collect/") !== -1 ||
      lower.indexOf("/board") !== -1
    );
  }

  function isCandidateApiPath(pathname: string): boolean {
    const lower = pathname.toLowerCase();
    if (lower.indexOf(API_PREFIX) === -1) {
      return false;
    }
    if (isExplicitCollectOrBoardPath(lower)) {
      return true;
    }
    for (const segment of IGNORED_API_SEGMENTS) {
      if (lower.indexOf(segment) !== -1) {
        return false;
      }
    }
    return true;
  }

  function isCandidateApiUrl(rawUrl: unknown): boolean {
    return isCandidateApiPath(extractPathname(rawUrl));
  }

  function extractNotesFromApiData(
    data: unknown,
    isExplicitPath: boolean
  ): { notes: unknown[]; container: UnknownRecord | null } {
    const unwrapped = unwrapReactive(data);
    if (!isRecord(unwrapped)) {
      return { notes: [], container: null };
    }

    const direct = extractFavoriteItems(unwrapped);
    if (direct.length > 0) {
      return { notes: direct, container: unwrapped };
    }

    const found = findNoteArrayInObject(unwrapped, 3, !isExplicitPath);
    if (found) {
      return { notes: found.items, container: found.container || unwrapped };
    }

    return { notes: [], container: unwrapped };
  }

  function parseCollectPayload(responseText: string, reportError: boolean): unknown {
    try {
      return JSON.parse(responseText);
    } catch (error) {
      if (reportError) {
        emit("XHR_PARSE_ERROR", { message: String(error) });
      }
      return null;
    }
  }

  function handleApiResponse(
    payload: unknown,
    responseUrl: string,
    status: number,
    startedAt: number,
    transport: string
  ): void {
    if (!isRecord(payload)) {
      return;
    }

    const apiPath = extractPathname(responseUrl);
    if (!isCandidateApiPath(apiPath)) {
      return;
    }

    const isExplicitPath = isExplicitCollectOrBoardPath(apiPath);
    const data = unwrapReactive(payload.data);
    if (!isRecord(data)) {
      return;
    }

    const extracted = extractNotesFromApiData(data, isExplicitPath);
    const rawNotes = extracted.notes;
    const pageContainer = extracted.container || data;

    if (!isExplicitPath) {
      if (!rawNotes.some((item) => looksLikeNoteItem(item, true))) {
        return;
      }
    } else if (
      rawNotes.length === 0 &&
      pageContainer.cursor == null &&
      pageContainer.has_more == null &&
      pageContainer.hasMore == null
    ) {
      return;
    }

    const items = mapNormalizedItems(rawNotes, transport);
    if (!isExplicitPath && items.length === 0) {
      return;
    }

    emit("COLLECT_PAGE", {
      transport,
      status,
      url: responseUrl,
      api_path: apiPath,
      duration_ms: Date.now() - startedAt,
      page: normalizePageInfo(pageContainer),
      items
    });
  }

  function handleApiResponseText(
    responseText: string,
    responseUrl: string,
    status: number,
    startedAt: number,
    transport: string
  ): void {
    const apiPath = extractPathname(responseUrl);
    if (!isCandidateApiPath(apiPath)) {
      return;
    }
    const payload = parseCollectPayload(responseText, isExplicitCollectOrBoardPath(apiPath));
    if (!payload) {
      return;
    }
    handleApiResponse(payload, responseUrl, status, startedAt, transport);
  }

  function installXmlHttpRequestHook(): void {
    const originalOpen = XMLHttpRequest.prototype.open;
    const originalSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function patchedOpen(
      this: PatchedXmlHttpRequest,
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null
    ): void {
      this.__rednoteFavoritesExporterMeta = {
        method: method ? String(method) : "GET",
        url: url ? String(url) : ""
      };
      if (async === undefined) {
        originalOpen.call(this, method, url, true);
        return;
      }
      originalOpen.call(this, method, url, async, username ?? null, password ?? null);
    };

    XMLHttpRequest.prototype.send = function patchedSend(
      this: PatchedXmlHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null
    ): void {
      const meta = this.__rednoteFavoritesExporterMeta;
      const startedAt = Date.now();

      if (meta && meta.url && isCandidateApiUrl(meta.url)) {
        this.addEventListener(
          "load",
          () => {
            const responseUrl = this.responseURL || meta.url || "";
            if (!isCandidateApiUrl(responseUrl)) {
              return;
            }
            if (this.responseType === "json") {
              handleApiResponse(this.response, responseUrl, this.status, startedAt, "xhr");
              return;
            }
            if (this.responseType !== "" && this.responseType !== "text") {
              return;
            }
            handleApiResponseText(this.responseText, responseUrl, this.status, startedAt, "xhr");
          },
          { once: true }
        );
      }

      originalSend.call(this, body);
    };
  }

  function resolveFetchUrl(input: RequestInfo | URL): string {
    if (typeof input === "string") {
      return input;
    }
    if (input instanceof URL) {
      return input.href;
    }
    if (input && typeof input.url === "string") {
      return input.url;
    }
    return "";
  }

  function inspectFetchResponse(response: Response, fallbackUrl: string, startedAt: number): void {
    if (!response || typeof response.clone !== "function") {
      return;
    }
    const responseUrl = response.url || fallbackUrl || "";
    if (!isCandidateApiUrl(responseUrl)) {
      return;
    }

    let cloned: Response;
    try {
      cloned = response.clone();
    } catch {
      return;
    }

    cloned.text().then(
      (responseText) => {
        if (!responseText) {
          return;
        }
        handleApiResponseText(responseText, responseUrl, response.status, startedAt, "fetch");
      },
      () => {
        // Ignore cloned response read errors so host page fetch is unaffected.
      }
    );
  }

  function installFetchHook(): void {
    if (typeof window.fetch !== "function") {
      return;
    }

    const originalFetch = window.fetch;
    window.fetch = function patchedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const requestUrl = resolveFetchUrl(input);
      const startedAt = Date.now();
      const fetchPromise = originalFetch.call(this, input, init);

      if (isCandidateApiUrl(requestUrl) && fetchPromise && typeof fetchPromise.then === "function") {
        fetchPromise.then(
          (response) => {
            inspectFetchResponse(response, requestUrl, startedAt);
          },
          () => {
            // Do not interfere with rejected page requests.
          }
        );
      }

      return fetchPromise;
    };
  }

  window.addEventListener("rednote-favorites-exporter:scan-now", () => {
    tryEmitInitialSnapshot(true);
  });

  installXmlHttpRequestHook();
  installFetchHook();
  startInitialStatePolling();
  emit("BRIDGE_READY", {
    collect_path: COLLECT_PATH,
    api_prefix: API_PREFIX
  });
})();
