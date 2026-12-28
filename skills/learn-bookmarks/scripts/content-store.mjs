#!/usr/bin/env node

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildDashboardPayload, buildReportHtml, renderHtmlReport } from "./render-html.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(SCRIPT_DIR, "..");
const PROJECT_ROOT = path.resolve(SKILL_DIR, "..", "..");
export const DEFAULT_DATA_DIR = path.join(SKILL_DIR, "data");
export const DEFAULT_CONTENT_FILE = path.join(DEFAULT_DATA_DIR, "content.json");
export const DEFAULT_REPORT_FILE = path.join(PROJECT_ROOT, "report", "index.html");
export const DEFAULT_LEGACY_DIR = path.join(os.homedir(), ".learn-bookmarks");
const MAX_PATCH_BYTES = 1024;
const VALID_STATUSES = new Set(["unread", "picked", "done", "archived"]);

const CATEGORY_RULES = [
  {
    name: "swift-ios",
    patterns: [
      /\bswiftui\b/i,
      /\bswift\b/i,
      /\bxcode\b/i,
      /\bios\b/i,
      /\breact\s*native\b/i,
      /\bexpo\b/i
    ]
  },
  {
    name: "design-system",
    patterns: [
      /design\s*system/i,
      /设计系统/,
      /组件库/,
      /\bfigma\b/i,
      /\bstencil\b/i,
      /web\s*component/i,
      /\bui\s*\/?\s*ux\b/i,
      /\bcss\b/i,
      /\btailwind\b/i,
      /交互效果/,
      /界面/,
      /排版/,
      /动效/
    ]
  },
  {
    name: "fullstack-ts-db",
    patterns: [
      /\btypescript\b/i,
      /\bjavascript\b|\bjs\b/i,
      /\bnever\b.*类型|类型.*\bnever\b/i,
      /\breact\b/i,
      /\bnext\.?js\b/i,
      /\bnode\.?js\b/i,
      /\bexpress\b/i,
      /\bpostgres(?:ql)?\b/i,
      /\bsql\b/i,
      /\bprisma\b/i,
      /\bdrizzle\b/i,
      /\bsupabase\b/i,
      /\bcloudflare\b/i,
      /\bworkers?\b/i,
      /\bdocker\b/i,
      /\bci\s*\/?\s*cd\b/i,
      /\bgit(?:hub)?\b/i,
      /\bplaywright\b/i,
      /\bjest\b/i,
      /后端/,
      /数据库/,
      /全栈/,
      /前端/,
      /部署/
    ]
  },
  {
    name: "ai-workflow",
    patterns: [
      /\bai\b/i,
      /\bagents?\b/i,
      /\bskills?\b/i,
      /技能/,
      /\bmcp\b/i,
      /\bprompts?\b/i,
      /提示词/,
      /\bclaude\b/i,
      /\bcodex\b/i,
      /\bcursor\b/i,
      /\bchatgpt\b|\bgpt\b/i,
      /\bgemini\b/i,
      /\bnotebooklm\b/i,
      /\bopenclaw\b|\bclawdbot\b/i,
      /\bobsidian\b/i,
      /\bllm\b|\brag\b/i,
      /大模型/,
      /vibe\s*coding/i,
      /\bevals?\b/i,
      /工作流/,
      /需求编译/,
      /共享记忆/
    ]
  },
  {
    name: "system-design",
    patterns: [
      /system\s*design/i,
      /系统设计/,
      /架构/,
      /分布式/,
      /高并发/,
      /缓存/,
      /微服务/,
      /算法/,
      /时间复杂度/
    ]
  },
  {
    name: "product-indie",
    patterns: [
      /独立开发/,
      /出海/,
      /\bsaas\b/i,
      /副业/,
      /变现/,
      /产品经理|做产品/,
      /获客|增长/,
      /知识库/,
      /效率|神器|神级网站/
    ]
  },
  {
    name: "career-interview",
    patterns: [
      /面试/,
      /简历/,
      /大厂/,
      /离职/,
      /跳槽/,
      /晋升/,
      /求职/,
      /职场/
    ]
  },
  {
    name: "other-stack",
    patterns: [
      /\bvue\b/i,
      /script\s*setup/i,
      /\bnuxt\b/i,
      /\bangular\b/i,
      /\bflutter\b/i,
      /\bsvelte\b/i,
      /\bjava\b/i,
      /\bspring\b/i,
      /小程序/,
      /\bphp\b/i,
      /\bpython\b/i
    ]
  },
  {
    name: "lifestyle-misc",
    patterns: [
      /健身|减脂|增肌|拉伸|体态/,
      /好吃|食谱|做饭|美食|菜谱/,
      /旅行|旅游|酒店|攻略/,
      /穿搭|护肤|咖啡|音乐/
    ]
  }
];

function expandHome(inputPath, fallbackPath) {
  if (!inputPath) {
    return fallbackPath;
  }
  if (inputPath === "~") {
    return os.homedir();
  }
  if (inputPath.startsWith("~/")) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return path.resolve(inputPath);
}

function parseFlags(args) {
  const positionals = [];
  const flags = {};

  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = args[index + 1];
      if (!next || next.startsWith("--")) {
        flags[key] = true;
      } else {
        flags[key] = next;
        index += 1;
      }
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

export function loadContentStore(contentFile = DEFAULT_CONTENT_FILE) {
  if (!fs.existsSync(contentFile)) {
    return { version: 2, updated_at: null, deleted_ids: [], items: {} };
  }

  const parsed = JSON.parse(fs.readFileSync(contentFile, "utf8"));
  if (!parsed || typeof parsed !== "object" || typeof parsed.items !== "object" || Array.isArray(parsed.items)) {
    throw new Error(`Invalid content store format in ${contentFile}`);
  }
  return {
    ...parsed,
    deleted_ids: Array.isArray(parsed.deleted_ids) ? parsed.deleted_ids : []
  };
}

export function saveContentStore(contentFile, storeData) {
  const targetDir = path.dirname(contentFile);
  fs.mkdirSync(targetDir, { recursive: true });
  storeData.version = 2;
  storeData.updated_at = new Date().toISOString();
  storeData.deleted_ids = Array.from(new Set(Array.isArray(storeData.deleted_ids) ? storeData.deleted_ids : []));

  const tempFile = path.join(targetDir, `.${path.basename(contentFile)}.${process.pid}.tmp`);
  fs.writeFileSync(tempFile, `${JSON.stringify(storeData, null, 2)}\n`, "utf8");
  fs.renameSync(tempFile, contentFile);
}

export function classifyTitle(title) {
  const text = String(title || "");
  const matched = [];

  for (const rule of CATEGORY_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(text))) {
      matched.push(rule.name);
    }
  }

  if (matched.length === 0) {
    return { primary: "general", tags: ["general"] };
  }

  const coreMatches = matched.filter((name) => name !== "other-stack");
  const primary = coreMatches.length > 0 ? coreMatches[0] : "other-stack";
  return { primary, tags: matched };
}

export function inferPlatform(rawUrl) {
  const url = String(rawUrl || "").toLowerCase();
  if (url.includes("xiaohongshu.com") || url.includes("xhslink.com")) {
    return "rednote";
  }
  if (url.includes("mp.weixin.qq.com") || url.includes("weixin.qq.com")) {
    return "wechat";
  }
  if (url.includes("x.com/") || url.includes("twitter.com/")) {
    return "x";
  }
  if (url.includes("youtube.com") || url.includes("youtu.be")) {
    return "youtube";
  }
  return "unknown";
}

function normalizePlatform(value, fallbackUrl) {
  const trimmed = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (trimmed && trimmed !== "unknown") {
    return trimmed === "xhs" ? "rednote" : trimmed;
  }
  return inferPlatform(fallbackUrl);
}

function stripUnusedFields(item) {
  const { author: _author, liked_count: _likedCount, note_type: _noteType, ...rest } = item;
  return rest;
}

function normalizeImportedItem(rawItem, sourceFile, defaultPlatform = null) {
  const id = String(rawItem.note_id || rawItem.id || "").trim();
  if (!id) {
    return null;
  }

  const title = rawItem.title ? String(rawItem.title).trim() : "";
  const url = rawItem.url ? String(rawItem.url).trim() : null;
  const classification = classifyTitle(title);
  const now = new Date().toISOString();

  return {
    id,
    platform: normalizePlatform(rawItem.platform || defaultPlatform, url),
    title: title || "(Untitled)",
    url,
    has_token: Boolean(rawItem.xsec_token || (url && url.includes("xsec_token="))),
    category: classification.primary,
    tags: classification.tags,
    status: "unread",
    takeaway: null,
    source_file: path.basename(sourceFile),
    imported_at: now,
    updated_at: now,
    detail: null
  };
}

function mergeRecord(existing, incoming) {
  const cleanExisting = stripUnusedFields(existing);
  const cleanIncoming = stripUnusedFields(incoming);
  const nextUrl =
    cleanIncoming.has_token || !cleanExisting.has_token
      ? cleanIncoming.url || cleanExisting.url
      : cleanExisting.url;
  const resolvedCategory =
    !cleanExisting.category || cleanExisting.category === "general"
      ? cleanIncoming.category
      : cleanExisting.category;
  const resolvedPlatform = normalizePlatform(
    cleanExisting.platform && cleanExisting.platform !== "unknown"
      ? cleanExisting.platform
      : cleanIncoming.platform,
    nextUrl
  );

  return {
    ...cleanExisting,
    platform: resolvedPlatform,
    title: cleanIncoming.title !== "(Untitled)" ? cleanIncoming.title : cleanExisting.title,
    url: nextUrl,
    has_token: Boolean(cleanExisting.has_token || cleanIncoming.has_token),
    category: resolvedCategory,
    tags: Array.from(new Set([...(cleanExisting.tags || []), ...(cleanIncoming.tags || [])])),
    detail: cleanExisting.detail || cleanIncoming.detail || null,
    updated_at: new Date().toISOString()
  };
}

export function buildStats(storeData) {
  const byCategory = {};
  const byStatus = {};
  const byPlatform = {};
  const values = Object.values(storeData.items || {});
  let detailedCount = 0;

  for (const item of values) {
    const category = item.category || "general";
    const status = item.status || "unread";
    const platform = normalizePlatform(item.platform, item.url);
    byCategory[category] = (byCategory[category] || 0) + 1;
    byStatus[status] = (byStatus[status] || 0) + 1;
    byPlatform[platform] = (byPlatform[platform] || 0) + 1;
    if (item.detail) {
      detailedCount += 1;
    }
  }

  return {
    total: values.length,
    detailed_count: detailedCount,
    deleted_count: Array.isArray(storeData.deleted_ids) ? storeData.deleted_ids.length : 0,
    by_platform: byPlatform,
    by_category: byCategory,
    by_status: byStatus
  };
}

export function importBookmarks({ inputFile, platform = null, contentFile = DEFAULT_CONTENT_FILE }) {
  const resolvedInput = expandHome(inputFile, "");
  if (!resolvedInput || !fs.existsSync(resolvedInput)) {
    throw new Error(`Input file not found: ${resolvedInput}`);
  }

  const exported = JSON.parse(fs.readFileSync(resolvedInput, "utf8"));
  const defaultPlatform = platform || (!Array.isArray(exported) ? exported?.platform : null) || null;
  const rawItems = Array.isArray(exported)
    ? exported
    : Array.isArray(exported?.items)
      ? exported.items
      : null;
  if (!rawItems) {
    throw new Error("Input JSON must be an array or an object with an 'items' array.");
  }

  const storeData = loadContentStore(contentFile);
  const deletedSet = new Set(storeData.deleted_ids);
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let ignoredDeleted = 0;

  for (const rawItem of rawItems) {
    const normalized = normalizeImportedItem(rawItem, resolvedInput, defaultPlatform);
    if (!normalized) {
      skipped += 1;
      continue;
    }

    if (deletedSet.has(normalized.id)) {
      ignoredDeleted += 1;
      continue;
    }

    const existing = storeData.items[normalized.id];
    if (!existing) {
      storeData.items[normalized.id] = normalized;
      added += 1;
      continue;
    }

    storeData.items[normalized.id] = mergeRecord(existing, normalized);
    updated += 1;
  }

  saveContentStore(contentFile, storeData);
  const summary = buildStats(storeData);

  return {
    content_file: contentFile,
    input_count: rawItems.length,
    added,
    updated,
    skipped,
    ignored_deleted: ignoredDeleted,
    total_indexed: summary.total,
    detailed_count: summary.detailed_count,
    deleted_count: summary.deleted_count,
    by_category: summary.by_category,
    by_status: summary.by_status
  };
}

function nextUnreadBookmark(items, afterId) {
  const bookmarks = Object.values(items);
  if (afterId && !Object.hasOwn(items, afterId)) throw new Error("Unknown scan cursor");
  const start = afterId ? bookmarks.findIndex(item => item.id === afterId) + 1 : 0;
  const next = bookmarks.slice(start).find(item => item.status === "unread" && !item.detail);
  return next ? { id: next.id, url: next.url } : null;
}

export function saveItemDetail({
  noteId,
  detail,
  category = null,
  takeaway = undefined,
  contentFile = DEFAULT_CONTENT_FILE
}) {
  if (!noteId) {
    throw new Error("noteId is required.");
  }
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) {
    throw new Error("detail must be a JSON object.");
  }

  const storeData = loadContentStore(contentFile);
  const existing = storeData.items[noteId];
  if (!existing) {
    throw new Error(`Note not found in ${contentFile}: ${noteId}`);
  }

  const body = typeof detail.original_copy === "string" ? detail.original_copy.trim() : "";
  if (detail.observed_note_id !== noteId || !body || body === existing.title?.trim()) {
    throw new Error("Missing matching body evidence. Leave this note unread and use next-unread --after <note-id>.");
  }
  existing.detail = { ...detail, id: noteId };
  if (category) {
    const normalizedCategory = category.trim().toLowerCase();
    existing.category = normalizedCategory;
    existing.tags = Array.from(new Set([...(existing.tags || []), normalizedCategory]));
  }
  if (takeaway !== undefined) {
    existing.takeaway = takeaway.trim();
  }
  existing.updated_at = new Date().toISOString();

  saveContentStore(contentFile, storeData);

  return {
    content_file: contentFile,
    id: noteId,
    status: existing.status,
    category: existing.category,
    next_unread: nextUnreadBookmark(storeData.items, noteId),
    has_detail: true
  };
}

export function markItems({
  noteIds,
  status = null,
  category = null,
  takeaway = undefined,
  contentFile = DEFAULT_CONTENT_FILE
}) {
  if (status && !VALID_STATUSES.has(status)) {
    throw new Error(`--status must be one of: ${Array.from(VALID_STATUSES).join(", ")}`);
  }
  if (!status && !category && takeaway === undefined) {
    throw new Error("Provide at least one of --status, --category, or --note.");
  }
  if (!Array.isArray(noteIds) || noteIds.length === 0) {
    throw new Error("At least one note ID is required.");
  }

  const storeData = loadContentStore(contentFile);
  const updatedIds = [];
  const missingIds = [];

  for (const id of noteIds) {
    const existing = storeData.items[id];
    if (!existing) {
      missingIds.push(id);
      continue;
    }

    if (status === "done" && !existing.detail) {
      throw new Error("Save verified detail before marking a bookmark done.");
    }
    if (status) {
      existing.status = status;
    }
    if (category) {
      const normalizedCategory = category.trim().toLowerCase();
      existing.category = normalizedCategory;
      existing.tags = Array.from(new Set([...(existing.tags || []), normalizedCategory]));
    }
    if (takeaway !== undefined) {
      existing.takeaway = takeaway.trim();
    }
    existing.updated_at = new Date().toISOString();
    updatedIds.push(id);
  }

  if (updatedIds.length > 0) {
    saveContentStore(contentFile, storeData);
  }

  return { content_file: contentFile, updated: updatedIds, missing: missingIds, status, category };
}

// The dashboard checkbox is the user's own click, so it needs no scanned detail.
export function setCompleted({ noteId, completed, contentFile = DEFAULT_CONTENT_FILE }) {
  const storeData = loadContentStore(contentFile);
  if (!Object.hasOwn(storeData.items, noteId)) {
    return null;
  }

  const existing = storeData.items[noteId];
  existing.status = completed ? "done" : "unread";
  existing.updated_at = new Date().toISOString();
  saveContentStore(contentFile, storeData);
  return { id: noteId, status: existing.status };
}

export function deleteItems({ noteIds, contentFile = DEFAULT_CONTENT_FILE }) {
  if (!Array.isArray(noteIds) || noteIds.length === 0) {
    throw new Error("At least one note ID is required.");
  }

  const storeData = loadContentStore(contentFile);
  const deletedSet = new Set(storeData.deleted_ids);
  const deletedIds = [];
  const missingIds = [];

  for (const id of noteIds) {
    if (Object.prototype.hasOwnProperty.call(storeData.items, id)) {
      delete storeData.items[id];
      deletedSet.add(id);
      deletedIds.push(id);
    } else {
      missingIds.push(id);
    }
  }

  if (deletedIds.length > 0) {
    storeData.deleted_ids = Array.from(deletedSet);
    saveContentStore(contentFile, storeData);
  }

  return {
    content_file: contentFile,
    deleted: deletedIds,
    missing: missingIds,
    deleted_ids_count: storeData.deleted_ids.length,
    total_remaining: Object.keys(storeData.items).length
  };
}

function scoreItem(item, terms) {
  const haystack = `${item.title} ${item.category} ${(item.tags || []).join(" ")}`.toLowerCase();
  let matchScore = 0;

  for (const term of terms) {
    if (haystack.includes(term)) {
      matchScore += item.title.toLowerCase().includes(term) ? 10 : 4;
    }
  }

  if (terms.length > 0 && matchScore === 0) {
    return 0;
  }

  const tokenBoost = item.has_token ? 1 : 0;
  return matchScore + tokenBoost;
}

export function queryItems({
  terms = [],
  platform = null,
  category = null,
  status = "active",
  limit = 5,
  contentFile = DEFAULT_CONTENT_FILE
}) {
  const storeData = loadContentStore(contentFile);
  const normalizedTerms = terms.map((term) => term.toLowerCase()).filter(Boolean);
  const normalizedPlatform = typeof platform === "string" ? platform.trim().toLowerCase() : null;
  const boundedLimit = Math.max(1, Math.min(50, Number.parseInt(String(limit), 10) || 5));

  const candidates = Object.values(storeData.items)
    .filter((item) => {
      if (normalizedPlatform && normalizePlatform(item.platform, item.url) !== normalizedPlatform) {
        return false;
      }
      if (category && item.category !== category && !(item.tags || []).includes(category)) {
        return false;
      }
      if (status === "active") {
        return item.status === "unread" || item.status === "picked";
      }
      if (status !== "all") {
        return item.status === status;
      }
      return true;
    })
    .map((item) => ({ item, score: scoreItem(item, normalizedTerms) }))
    .filter((entry) => normalizedTerms.length === 0 || entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, boundedLimit)
    .map(({ item }) => ({
      id: item.id,
      platform: normalizePlatform(item.platform, item.url),
      title: item.title,
      category: item.category,
      status: item.status,
      has_detail: Boolean(item.detail),
      url: item.url,
      takeaway: item.takeaway
    }));

  return {
    content_file: contentFile,
    query: normalizedTerms,
    platform: normalizedPlatform,
    category,
    status,
    count: candidates.length,
    results: candidates
  };
}

function loadLegacyDetails(legacyDir) {
  const detailsDir = path.join(legacyDir, "details");
  const detailsById = {};
  if (!fs.existsSync(detailsDir)) {
    return detailsById;
  }

  for (const fileName of fs.readdirSync(detailsDir)) {
    if (!fileName.endsWith(".json")) {
      continue;
    }
    const fullPath = path.join(detailsDir, fileName);
    const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    const id = String(parsed.id || fileName.slice(0, -5)).trim();
    if (id) {
      detailsById[id] = { ...parsed, id };
    }
  }

  return detailsById;
}

export function syncFromLegacyStore({
  legacyDir = DEFAULT_LEGACY_DIR,
  contentFile = DEFAULT_CONTENT_FILE
} = {}) {
  const resolvedLegacyDir = expandHome(legacyDir, DEFAULT_LEGACY_DIR);
  const legacyIndexFile = path.join(resolvedLegacyDir, "index.json");
  if (!fs.existsSync(legacyIndexFile)) {
    throw new Error(`Legacy index file not found: ${legacyIndexFile}`);
  }

  const legacyIndex = JSON.parse(fs.readFileSync(legacyIndexFile, "utf8"));
  const legacyDetails = loadLegacyDetails(resolvedLegacyDir);
  const storeData = loadContentStore(contentFile);
  const deletedSet = new Set(storeData.deleted_ids);

  let added = 0;
  let updated = 0;
  let detailsMerged = 0;
  let ignoredDeleted = 0;

  for (const [id, legacyItem] of Object.entries(legacyIndex.items || {})) {
    if (deletedSet.has(id)) {
      ignoredDeleted += 1;
      continue;
    }

    const legacyDetail = legacyDetails[id] || null;
    const existing = storeData.items[id];

    const cleanLegacy = stripUnusedFields(legacyItem);
    if (!existing) {
      storeData.items[id] = { ...cleanLegacy, detail: legacyDetail };
      added += 1;
      if (legacyDetail) {
        detailsMerged += 1;
      }
      continue;
    }

    const mergedDetail = legacyDetail || existing.detail || null;
    if (legacyDetail) {
      detailsMerged += 1;
    }

    storeData.items[id] = {
      ...mergeRecord(existing, { ...cleanLegacy, detail: mergedDetail }),
      status: cleanLegacy.status && cleanLegacy.status !== "unread" ? cleanLegacy.status : existing.status,
      takeaway: cleanLegacy.takeaway || existing.takeaway || null,
      detail: mergedDetail
    };
    updated += 1;
  }

  saveContentStore(contentFile, storeData);
  const summary = buildStats(storeData);

  return {
    legacy_dir: resolvedLegacyDir,
    content_file: contentFile,
    added,
    updated,
    ignored_deleted: ignoredDeleted,
    details_merged: detailsMerged,
    total_indexed: summary.total,
    detailed_count: summary.detailed_count
  };
}

function isAllowedLocalOrigin(origin) {
  if (!origin) {
    return true;
  }
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin);
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function handleDelete(res, noteId, contentFile) {
  const result = deleteItems({ noteIds: [noteId], contentFile });
  if (result.deleted.length === 0) {
    sendJson(res, 404, { error: "Note not found", id: noteId });
    return;
  }
  sendJson(res, 200, result);
}

async function handlePatch(req, res, noteId, contentFile) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_PATCH_BYTES) chunks.push(chunk);
  }
  if (size > MAX_PATCH_BYTES) {
    sendJson(res, 413, { error: "Request body too large" });
    return;
  }

  let completed;
  try {
    completed = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.completed;
  } catch {
    sendJson(res, 400, { error: "Invalid JSON body" });
    return;
  }
  if (typeof completed !== "boolean") {
    sendJson(res, 400, { error: "completed must be true or false" });
    return;
  }

  const result = setCompleted({ noteId, completed, contentFile });
  if (!result) {
    sendJson(res, 404, { error: "Note not found", id: noteId });
    return;
  }
  sendJson(res, 200, result);
}

async function handleItemRequest(req, res, rawId, contentFile) {
  if (!isAllowedLocalOrigin(req.headers.origin)) {
    sendJson(res, 403, { error: "Forbidden origin" });
    return;
  }

  let noteId = "";
  try {
    noteId = decodeURIComponent(rawId).trim();
  } catch {
    sendJson(res, 400, { error: "Invalid note ID encoding" });
    return;
  }
  if (!noteId || noteId.includes("/")) {
    sendJson(res, 400, { error: "Invalid note ID" });
    return;
  }

  try {
    if (req.method === "DELETE") {
      handleDelete(res, noteId, contentFile);
    } else {
      await handlePatch(req, res, noteId, contentFile);
    }
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
}

function watchSource(server, contentFile) {
  const inputFile = path.join(path.dirname(contentFile), "source.json");
  if (path.resolve(contentFile) === path.resolve(inputFile)) {
    throw new Error("The content store must be separate from source.json.");
  }

  const merge = (source) => {
    if (!source?.isFile()) return;
    try {
      const { added, updated } = importBookmarks({ inputFile, contentFile });
      console.log(`Merged source.json: ${added} added, ${updated} updated.`);
    } catch (error) {
      console.error(`Could not import source.json: ${error.message}`);
    }
  };

  server.on("listening", () => {
    fs.watchFile(inputFile, { interval: 500 }, merge);
    const source = fs.statSync(inputFile, { throwIfNoEntry: false });
    const store = fs.statSync(contentFile, { throwIfNoEntry: false });
    if (source && (!store || source.mtimeMs > store.mtimeMs)) merge(source);
  });
  server.on("close", () => fs.unwatchFile(inputFile, merge));
}

export function createReportServer({
  contentFile = DEFAULT_CONTENT_FILE,
  outputFile = DEFAULT_REPORT_FILE
} = {}) {
  const server = http.createServer((req, res) => {
    const requestUrl = new URL(req.url || "/", "http://127.0.0.1");

    if (req.method === "GET" && (requestUrl.pathname === "/" || requestUrl.pathname === "/index.html")) {
      try {
        const { html } = buildReportHtml();
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(html);
      } catch (error) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }

    if (req.method === "GET" && requestUrl.pathname === "/api/content") {
      try {
        const contentData = loadContentStore(contentFile);
        const payload = buildDashboardPayload({ contentData });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(payload));
      } catch (error) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }

    if ((req.method === "DELETE" || req.method === "PATCH") && requestUrl.pathname.startsWith("/api/items/")) {
      handleItemRequest(req, res, requestUrl.pathname.slice("/api/items/".length), contentFile);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Not found" }));
  });
  watchSource(server, contentFile);
  return server;
}

function runCli() {
  const [command, ...rest] = process.argv.slice(2);
  const { positionals, flags } = parseFlags(rest);
  const contentFile = expandHome(typeof flags.file === "string" ? flags.file : "", DEFAULT_CONTENT_FILE);

  if (command === "import") {
    const result = importBookmarks({
      inputFile: positionals[0],
      platform: typeof flags.platform === "string" ? flags.platform : null,
      contentFile
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "next-unread") {
    console.log(JSON.stringify(nextUnreadBookmark(loadContentStore(contentFile).items, flags.after)));
    return;
  }

  if (command === "save-detail") {
    if (flags.status !== undefined) {
      throw new Error("save-detail does not accept --status: only the user marks a bookmark done.");
    }
    const [noteId, detailPath] = positionals;
    let detail;
    if (typeof flags.json === "string") {
      detail = JSON.parse(flags.json);
    } else if (detailPath) {
      detail = JSON.parse(fs.readFileSync(expandHome(detailPath, ""), "utf8"));
    } else {
      throw new Error("Usage: content-store.mjs save-detail <note-id> <detail.json> | --json '<obj>'");
    }

    const result = saveItemDetail({
      noteId,
      detail,
      category: typeof flags.category === "string" ? flags.category : null,
      takeaway: typeof flags.note === "string" ? flags.note : undefined,
      contentFile
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "mark") {
    const result = markItems({
      noteIds: positionals,
      status: typeof flags.status === "string" ? flags.status : null,
      category: typeof flags.category === "string" ? flags.category : null,
      takeaway: typeof flags.note === "string" ? flags.note : undefined,
      contentFile
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "delete") {
    const result = deleteItems({ noteIds: positionals, contentFile });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "query") {
    const result = queryItems({
      terms: positionals,
      platform: typeof flags.platform === "string" ? flags.platform : null,
      category: typeof flags.category === "string" ? flags.category : null,
      status: typeof flags.status === "string" ? flags.status : "active",
      limit: flags.limit || 5,
      contentFile
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "stats") {
    const storeData = loadContentStore(contentFile);
    console.log(JSON.stringify({ content_file: contentFile, ...buildStats(storeData) }, null, 2));
    return;
  }

  if (command === "sync-legacy") {
    const legacyDir = typeof flags["legacy-dir"] === "string" ? flags["legacy-dir"] : DEFAULT_LEGACY_DIR;
    const result = syncFromLegacyStore({ legacyDir, contentFile });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "render") {
    const storeData = loadContentStore(contentFile);
    const outputFile = expandHome(typeof flags.out === "string" ? flags.out : "", DEFAULT_REPORT_FILE);
    const result = renderHtmlReport({ contentData: storeData, outputFile });
    console.log(JSON.stringify({ content_file: contentFile, ...result }, null, 2));
    return;
  }

  if (command === "serve") {
    const port = Number.parseInt(typeof flags.port === "string" ? flags.port : "4173", 10);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error("--port must be an integer between 0 and 65535.");
    }
    const outputFile = expandHome(typeof flags.out === "string" ? flags.out : "", DEFAULT_REPORT_FILE);
    const server = createReportServer({ contentFile, outputFile });
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const boundPort = typeof address === "object" && address ? address.port : port;
      console.log(`Serving Learn Bookmarks dashboard at http://127.0.0.1:${boundPort}`);
      console.log(`Live store: ${contentFile}`);
    });
    return;
  }

  console.error(
    "Usage: content-store.mjs <import|next-unread|save-detail|query|mark|delete|stats|sync-legacy|render|serve> [args] [--file <content.json>]"
  );
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    runCli();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
