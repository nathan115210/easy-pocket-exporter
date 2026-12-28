#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHtmlReport } from "./render-html.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "..", "..", "..");
const DEFAULT_STORE_DIR = path.join(os.homedir(), ".learn-bookmarks");
const VALID_STATUSES = new Set(["unread", "picked", "done", "archived"]);

const CATEGORY_RULES = [
  {
    name: "swift-ios",
    priority: 1,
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
    priority: 2,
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
    priority: 3,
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
    priority: 4,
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
    priority: 5,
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
    priority: 6,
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
    priority: 7,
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
    priority: 8,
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
    priority: 9,
    patterns: [
      /健身|减脂|增肌|拉伸|体态/,
      /好吃|食谱|做饭|美食|菜谱/,
      /旅行|旅游|酒店|攻略/,
      /穿搭|护肤|咖啡|音乐/
    ]
  }
];

function expandHome(inputPath) {
  if (!inputPath) {
    return DEFAULT_STORE_DIR;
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

function getIndexPath(storeFlag) {
  const storeDir = expandHome(typeof storeFlag === "string" ? storeFlag : DEFAULT_STORE_DIR);
  return { storeDir, indexFile: path.join(storeDir, "index.json") };
}

function loadIndex(indexFile) {
  if (!fs.existsSync(indexFile)) {
    return { version: 1, updated_at: null, items: {} };
  }

  const rawText = fs.readFileSync(indexFile, "utf8");
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== "object" || typeof parsed.items !== "object") {
    throw new Error(`Invalid index format in ${indexFile}`);
  }
  return parsed;
}

function saveIndex(storeDir, indexFile, indexData) {
  fs.mkdirSync(storeDir, { recursive: true });
  indexData.updated_at = new Date().toISOString();
  fs.writeFileSync(indexFile, `${JSON.stringify(indexData, null, 2)}\n`, "utf8");
}

function parseLikeCount(rawLikes) {
  if (rawLikes == null) {
    return 0;
  }
  const text = String(rawLikes).trim().toLowerCase();
  if (!text) {
    return 0;
  }
  if (text.endsWith("万") || text.endsWith("w")) {
    const num = Number.parseFloat(text.slice(0, -1));
    return Number.isFinite(num) ? Math.round(num * 10000) : 0;
  }
  if (text.endsWith("k")) {
    const num = Number.parseFloat(text.slice(0, -1));
    return Number.isFinite(num) ? Math.round(num * 1000) : 0;
  }
  const num = Number.parseInt(text.replace(/[^\d]/g, ""), 10);
  return Number.isFinite(num) ? num : 0;
}

function classifyTitle(title) {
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

  // Prefer core tracks over other-stack when both match (e.g., AI + Vue).
  const coreMatches = matched.filter((name) => name !== "other-stack");
  const primary = coreMatches.length > 0 ? coreMatches[0] : "other-stack";
  return { primary, tags: matched };
}

function normalizeImportedItem(rawItem, sourceFile) {
  const id = String(rawItem.note_id || rawItem.id || "").trim();
  if (!id) {
    return null;
  }

  const title = rawItem.title ? String(rawItem.title).trim() : "";
  const classification = classifyTitle(title);

  return {
    id,
    title: title || "(Untitled)",
    author: rawItem.author ? String(rawItem.author).trim() : null,
    url: rawItem.url ? String(rawItem.url).trim() : null,
    note_type: rawItem.note_type ? String(rawItem.note_type).trim() : "unknown",
    liked_count: parseLikeCount(rawItem.liked_count),
    has_token: Boolean(rawItem.xsec_token || (rawItem.url && String(rawItem.url).includes("xsec_token="))),
    category: classification.primary,
    tags: classification.tags,
    status: "unread",
    takeaway: null,
    source_file: path.basename(sourceFile),
    imported_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

function handleImport(positionals, flags) {
  const inputPath = positionals[0];
  if (!inputPath) {
    throw new Error("Usage: bookmarks.mjs import <exported.json> [--store <dir>]");
  }

  const resolvedInput = expandHome(inputPath);
  if (!fs.existsSync(resolvedInput)) {
    throw new Error(`Input file not found: ${resolvedInput}`);
  }

  const exported = JSON.parse(fs.readFileSync(resolvedInput, "utf8"));
  const rawItems = Array.isArray(exported) ? exported : Array.isArray(exported.items) ? exported.items : null;
  if (!rawItems) {
    throw new Error("Input JSON must be an array or an object with an 'items' array.");
  }

  const { storeDir, indexFile } = getIndexPath(flags.store);
  const indexData = loadIndex(indexFile);

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const rawItem of rawItems) {
    const normalized = normalizeImportedItem(rawItem, resolvedInput);
    if (!normalized) {
      skipped += 1;
      continue;
    }

    const existing = indexData.items[normalized.id];
    if (!existing) {
      indexData.items[normalized.id] = normalized;
      added += 1;
      continue;
    }

    // Preserve user progress (status, takeaway, imported_at) while refreshing metadata.
    const nextUrl = normalized.has_token || !existing.has_token ? normalized.url || existing.url : existing.url;
    const resolvedCategory =
      !existing.category || existing.category === "general"
        ? normalized.category
        : existing.category;
    indexData.items[normalized.id] = {
      ...existing,
      title: normalized.title !== "(Untitled)" ? normalized.title : existing.title,
      author: normalized.author || existing.author,
      url: nextUrl,
      note_type: normalized.note_type !== "unknown" ? normalized.note_type : existing.note_type,
      liked_count: Math.max(existing.liked_count || 0, normalized.liked_count || 0),
      has_token: existing.has_token || normalized.has_token,
      category: resolvedCategory,
      tags: Array.from(new Set([...(existing.tags || []), ...normalized.tags])),
      updated_at: new Date().toISOString()
    };
    updated += 1;
  }

  saveIndex(storeDir, indexFile, indexData);

  const summary = buildStats(indexData);
  console.log(
    JSON.stringify(
      {
        index_file: indexFile,
        input_count: rawItems.length,
        added,
        updated,
        skipped,
        total_indexed: summary.total,
        by_category: summary.by_category,
        by_status: summary.by_status
      },
      null,
      2
    )
  );
}

function buildStats(indexData) {
  const byCategory = {};
  const byStatus = {};
  const values = Object.values(indexData.items);

  for (const item of values) {
    byCategory[item.category] = (byCategory[item.category] || 0) + 1;
    byStatus[item.status] = (byStatus[item.status] || 0) + 1;
  }

  return {
    total: values.length,
    by_category: byCategory,
    by_status: byStatus
  };
}

function handleStats(flags) {
  const { indexFile } = getIndexPath(flags.store);
  const indexData = loadIndex(indexFile);
  console.log(JSON.stringify({ index_file: indexFile, ...buildStats(indexData) }, null, 2));
}

function scoreItem(item, terms) {
  const haystack = `${item.title} ${item.author || ""} ${item.category} ${(item.tags || []).join(" ")}`.toLowerCase();
  let matchScore = 0;

  for (const term of terms) {
    if (haystack.includes(term)) {
      matchScore += item.title.toLowerCase().includes(term) ? 10 : 4;
    }
  }

  if (terms.length > 0 && matchScore === 0) {
    return 0;
  }

  const popularityBoost = Math.min(5, Math.log10((item.liked_count || 0) + 1));
  const tokenBoost = item.has_token ? 1 : 0;
  return matchScore + popularityBoost + tokenBoost;
}

function handleQuery(positionals, flags) {
  const { indexFile } = getIndexPath(flags.store);
  const indexData = loadIndex(indexFile);

  const terms = positionals.map((term) => term.toLowerCase()).filter(Boolean);
  const categoryFilter = typeof flags.category === "string" ? flags.category : null;
  const statusFilter = typeof flags.status === "string" ? flags.status : "active";
  const limit = Math.max(1, Math.min(20, Number.parseInt(flags.limit || "5", 10) || 5));

  const candidates = Object.values(indexData.items)
    .filter((item) => {
      if (categoryFilter && item.category !== categoryFilter && !(item.tags || []).includes(categoryFilter)) {
        return false;
      }
      if (statusFilter === "active") {
        return item.status === "unread" || item.status === "picked";
      }
      if (statusFilter !== "all") {
        return item.status === statusFilter;
      }
      return true;
    })
    .map((item) => ({ item, score: scoreItem(item, terms) }))
    .filter((entry) => terms.length === 0 || entry.score > 0)
    .sort((left, right) => right.score - left.score || (right.item.liked_count || 0) - (left.item.liked_count || 0))
    .slice(0, limit)
    .map(({ item }) => ({
      id: item.id,
      title: item.title,
      author: item.author,
      note_type: item.note_type,
      liked_count: item.liked_count,
      category: item.category,
      status: item.status,
      url: item.url,
      takeaway: item.takeaway
    }));

  console.log(
    JSON.stringify(
      {
        query: terms,
        category: categoryFilter,
        status: statusFilter,
        count: candidates.length,
        results: candidates
      },
      null,
      2
    )
  );
}

function handleMark(positionals, flags) {
  const status = typeof flags.status === "string" ? flags.status : null;
  const category = typeof flags.category === "string" ? flags.category.trim().toLowerCase() : null;
  const hasNote = typeof flags.note === "string";

  if (status && !VALID_STATUSES.has(status)) {
    throw new Error(`--status must be one of: ${Array.from(VALID_STATUSES).join(", ")}`);
  }

  if (!status && !category && !hasNote) {
    throw new Error(
      "Provide at least one of --status, --category, or --note.\n" +
        "Usage: bookmarks.mjs mark <note-id...> [--status <unread|picked|done|archived>] [--category <name>] [--note <text>]"
    );
  }

  if (positionals.length === 0) {
    throw new Error(
      "Usage: bookmarks.mjs mark <note-id...> [--status <unread|picked|done|archived>] [--category <name>] [--note <text>]"
    );
  }

  const { storeDir, indexFile } = getIndexPath(flags.store);
  const indexData = loadIndex(indexFile);
  const updatedIds = [];
  const missingIds = [];

  for (const id of positionals) {
    const existing = indexData.items[id];
    if (!existing) {
      missingIds.push(id);
      continue;
    }

    if (status) {
      existing.status = status;
    }
    if (category) {
      existing.category = category;
      existing.tags = Array.from(new Set([...(existing.tags || []), category]));
    }
    if (hasNote) {
      existing.takeaway = flags.note.trim();
    }
    existing.updated_at = new Date().toISOString();
    updatedIds.push(id);
  }

  if (updatedIds.length > 0) {
    saveIndex(storeDir, indexFile, indexData);
  }

  console.log(
    JSON.stringify({ updated: updatedIds, missing: missingIds, status, category }, null, 2)
  );
}

function resolveDefaultReportFile(storeDir) {
  if (fs.existsSync(path.join(PROJECT_ROOT, "manifest.json"))) {
    return path.join(PROJECT_ROOT, "report", "index.html");
  }
  return path.join(storeDir, "reports", "index.html");
}

function handleRender(flags) {
  const { storeDir, indexFile } = getIndexPath(flags.store);
  const indexData = loadIndex(indexFile);
  const outputFile =
    typeof flags.out === "string"
      ? expandHome(flags.out)
      : resolveDefaultReportFile(storeDir);

  const result = renderHtmlReport({ storeDir, indexData, outputFile });
  console.log(JSON.stringify(result, null, 2));
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { positionals, flags } = parseFlags(rest);

  if (command === "import") {
    handleImport(positionals, flags);
    return;
  }
  if (command === "query") {
    handleQuery(positionals, flags);
    return;
  }
  if (command === "mark") {
    handleMark(positionals, flags);
    return;
  }
  if (command === "stats") {
    handleStats(flags);
    return;
  }
  if (command === "render") {
    handleRender(flags);
    return;
  }

  console.error(
    "Usage: bookmarks.mjs <import|query|mark|stats|render> [args] [--store <dir>]"
  );
  process.exit(1);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
