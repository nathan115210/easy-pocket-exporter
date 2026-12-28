import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import {
  createReportServer,
  deleteItems,
  importBookmarks,
  loadContentStore,
  markItems,
  saveItemDetail,
  syncFromLegacyStore
} from "./content-store.mjs";
import { renderHtmlReport } from "./render-html.mjs";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "content-store-test-"));
}

test("import deduplicates by note_id and preserves existing progress and detail", () => {
  const tempDir = makeTempDir();
  try {
    const contentFile = path.join(tempDir, "content.json");
    const firstExport = path.join(tempDir, "export-1.json");
    const secondExport = path.join(tempDir, "export-2.json");

    fs.writeFileSync(
      firstExport,
      JSON.stringify({
        platform: "rednote",
        items: [
          {
            note_id: "note-1",
            title: "Claude Agent Workflow Guide",
            author: "Author A",
            url: "https://example.com/note-1",
            liked_count: "120",
            note_type: "video"
          }
        ]
      })
    );

    const firstResult = importBookmarks({ inputFile: firstExport, contentFile });
    assert.equal(firstResult.added, 1);
    assert.equal(firstResult.updated, 0);

    saveItemDetail({
      noteId: "note-1",
      detail: { observed_note_id: "note-1", original_copy: "A detail from the body", tldr: "Core summary", points: [{ title: "Point 1", desc: "Details" }] },
      category: "custom-ai",
      takeaway: "Tried in project",
      contentFile
    });
    markItems({ noteIds: ["note-1"], status: "done", contentFile });

    fs.writeFileSync(
      secondExport,
      JSON.stringify({
        items: [
          {
            note_id: "note-1",
            title: "Claude Agent Workflow Guide",
            author: "Author A",
            url: "https://example.com/note-1?xsec_token=fresh",
            liked_count: "2.3k",
            note_type: "video"
          },
          {
            note_id: "note-2",
            title: "SwiftUI Layout Tips",
            author: "Author B",
            url: "https://example.com/note-2",
            liked_count: "88",
            note_type: "normal"
          }
        ]
      })
    );

    const secondResult = importBookmarks({ inputFile: secondExport, platform: "youtube", contentFile });
    assert.equal(secondResult.added, 1);
    assert.equal(secondResult.updated, 1);
    assert.equal(secondResult.total_indexed, 2);
    assert.equal(secondResult.detailed_count, 1);

    const store = loadContentStore(contentFile);
    assert.equal(store.items["note-1"].status, "done");
    assert.equal(store.items["note-1"].platform, "rednote");
    assert.equal(store.items["note-1"].category, "custom-ai");
    assert.equal(store.items["note-1"].takeaway, "Tried in project");
    assert.equal(store.items["note-1"].url, "https://example.com/note-1?xsec_token=fresh");
    assert.equal(store.items["note-1"].detail.tldr, "Core summary");
    assert.equal("author" in store.items["note-1"], false);
    assert.equal("liked_count" in store.items["note-1"], false);
    assert.equal("note_type" in store.items["note-1"], false);
    assert.equal(store.items["note-2"].platform, "youtube");
    assert.equal(store.items["note-2"].category, "swift-ios");
    assert.equal(store.items["note-2"].detail, null);
    assert.equal("author" in store.items["note-2"], false);
    assert.equal("liked_count" in store.items["note-2"], false);
    assert.equal("note_type" in store.items["note-2"], false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("scan rejects unverified notes and returns the next bookmark after saving", (t) => {
  const directory = makeTempDir();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const contentFile = path.join(directory, "content.json");
  const inputFile = path.join(directory, "export.json");
  fs.writeFileSync(inputFile, JSON.stringify(["a", "b"].map(id => ({
    note_id: id, title: "Title " + id, url: "https://example.com/" + id
  }))));
  importBookmarks({ inputFile, contentFile, platform: "rednote" });
  const before = fs.readFileSync(contentFile, "utf8");
  const save = detail => saveItemDetail({ noteId: "a", contentFile, detail });
  for (const detail of [{ tldr: "Guess" }, { observed_note_id: "b", original_copy: "Body" },
    { observed_note_id: "a", original_copy: "Title a" }]) {
    assert.throws(() => save(detail), /body evidence/);
  }
  assert.throws(() => markItems({ noteIds: ["a"], status: "done", contentFile }), /detail/);
  assert.equal(fs.readFileSync(contentFile, "utf8"), before);
  const saved = save({ observed_note_id: "a", original_copy: "Visible body text", tldr: "Summary" });
  assert.equal(saved.next_unread.id, "b");
  assert.equal(loadContentStore(contentFile).items.a.status, "unread");
});

test("mark and delete update content.json without leaving orphaned records", () => {
  const tempDir = makeTempDir();
  try {
    const contentFile = path.join(tempDir, "content.json");
    const exportFile = path.join(tempDir, "export.json");
    fs.writeFileSync(
      exportFile,
      JSON.stringify([
        { note_id: "a1", title: "TypeScript Tips" },
        { note_id: "a2", title: "Figma Design System" }
      ])
    );

    importBookmarks({ inputFile: exportFile, contentFile });

    const markResult = markItems({
      noteIds: ["a1", "missing-id"],
      status: "picked",
      takeaway: "To read",
      contentFile
    });
    assert.deepEqual(markResult.updated, ["a1"]);
    assert.deepEqual(markResult.missing, ["missing-id"]);

    const deleteResult = deleteItems({ noteIds: ["a2", "missing-id"], contentFile });
    assert.deepEqual(deleteResult.deleted, ["a2"]);
    assert.deepEqual(deleteResult.missing, ["missing-id"]);
    assert.equal(deleteResult.deleted_ids_count, 1);
    assert.equal(deleteResult.total_remaining, 1);

    const store = loadContentStore(contentFile);
    assert.equal(store.items.a2, undefined);
    assert.deepEqual(store.deleted_ids, ["a2"]);
    assert.equal(store.items.a1.status, "picked");

    // Re-importing the same export must ignore deleted_ids and never restore a2.
    const reimportResult = importBookmarks({ inputFile: exportFile, contentFile });
    assert.equal(reimportResult.added, 0);
    assert.equal(reimportResult.ignored_deleted, 1);
    assert.equal(reimportResult.total_indexed, 1);
    assert.equal(loadContentStore(contentFile).items.a2, undefined);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("syncFromLegacyStore copies index and details read-only into content.json", () => {
  const tempDir = makeTempDir();
  try {
    const legacyDir = path.join(tempDir, "legacy");
    const detailsDir = path.join(legacyDir, "details");
    fs.mkdirSync(detailsDir, { recursive: true });

    fs.writeFileSync(
      path.join(legacyDir, "index.json"),
      JSON.stringify({
        version: 1,
        items: {
          n1: {
            id: "n1",
            title: "AI Research Workflow",
            author: "Legacy Author",
            liked_count: 99,
            note_type: "video",
            category: "ai-workflow",
            status: "done",
            takeaway: "Useful"
          }
        }
      })
    );
    fs.writeFileSync(
      path.join(detailsDir, "n1.json"),
      JSON.stringify({ id: "n1", tldr: "Legacy detail body" })
    );

    const contentFile = path.join(tempDir, "content.json");
    const syncResult = syncFromLegacyStore({ legacyDir, contentFile });
    assert.equal(syncResult.added, 1);
    assert.equal(syncResult.details_merged, 1);
    assert.equal(syncResult.detailed_count, 1);

    const store = loadContentStore(contentFile);
    assert.equal(store.items.n1.detail.tldr, "Legacy detail body");
    assert.equal("author" in store.items.n1, false);
    assert.equal("liked_count" in store.items.n1, false);
    assert.equal("note_type" in store.items.n1, false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("renderHtmlReport renders directly from content.json data without storeDir", () => {
  const tempDir = makeTempDir();
  try {
    const outputFile = path.join(tempDir, "index.html");
    const result = renderHtmlReport({
      contentData: {
        version: 2,
        items: {
          n1: {
            id: "n1",
            title: "AI Practice",
            url: "https://example.com/n1",
            category: "ai-workflow",
            status: "done",
            detail: { id: "n1", tldr: "Key takeaway", points: [] }
          },
          n2: {
            id: "n2",
            title: "Unscanned Item",
            url: "https://example.com/n2",
            category: "general",
            status: "unread",
            detail: null
          }
        }
      },
      outputFile
    });

    assert.equal(result.total_items, 2);
    assert.equal(result.detailed_count, 1);
    const html = fs.readFileSync(outputFile, "utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    new Script(script);
    const snapshot = html.match(/<script type="application\/json" id="bookmarks">([\s\S]*?)<\/script>/)[1];
    assert.equal(JSON.parse(snapshot).items.length, 2);
    assert.match(html, /\/api\/content/);
    assert.match(html, /platform-rednote/);
    assert.match(html, /delete-btn/);
    assert.equal(JSON.parse(snapshot).items[0].tldr, "Key takeaway");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("the server merges source.json changes and keeps existing bookmarks", async (context) => {
  const directory = makeTempDir();
  const contentFile = path.join(directory, "content.json");
  const sourceFile = path.join(directory, "source.json");
  const server = createReportServer({ contentFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const waitForBookmark = async (id) => {
    const deadline = Date.now() + 3000;
    while (!loadContentStore(contentFile).items[id] && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(loadContentStore(contentFile).items[id]);
  };
  fs.writeFileSync(sourceFile, JSON.stringify([{ note_id: "first" }]));
  await waitForBookmark("first");
  const failedImport = new Promise((resolve) => {
    context.mock.method(console, "error", resolve, { times: 1 });
  });
  fs.writeFileSync(sourceFile, '{"items":');
  await failedImport;
  assert.ok(loadContentStore(contentFile).items.first);

  const replacement = path.join(directory, "export.json");
  fs.writeFileSync(replacement, JSON.stringify({ items: [{ note_id: "second" }] }));
  fs.renameSync(replacement, sourceFile);
  await waitForBookmark("second");
  assert.deepEqual(Object.keys(loadContentStore(contentFile).items), ["first", "second"]);
});

test("createReportServer serves dynamic /api/content, deletes from content.json, and blocks foreign origins", async () => {
  const tempDir = makeTempDir();
  const contentFile = path.join(tempDir, "content.json");
  const exportFile = path.join(tempDir, "export.json");
  fs.writeFileSync(
    exportFile,
    JSON.stringify({
      platform: "rednote",
      items: [
        { note_id: "x1", title: "Keep Item" },
        { note_id: "x2", title: "Remove Item" }
      ]
    })
  );
  importBookmarks({ inputFile: exportFile, contentFile });

  const server = createReportServer({ contentFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  try {
    const { port } = server.address();
    const liveHtml = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.doesNotMatch(liveHtml, /id="bookmarks"/);
    new Script(liveHtml.match(/<script>([\s\S]*?)<\/script>/)[1]);
    const baseUrl = `http://127.0.0.1:${port}`;

    const contentRes = await fetch(`${baseUrl}/api/content`);
    assert.equal(contentRes.status, 200);
    const contentPayload = await contentRes.json();
    assert.equal(contentPayload.total_items, 2);
    assert.equal(contentPayload.items[0].platform, "rednote");

    const forbiddenRes = await fetch(`${baseUrl}/api/items/x2`, {
      method: "DELETE",
      headers: { Origin: "https://evil.example" }
    });
    assert.equal(forbiddenRes.status, 403);

    const deleteRes = await fetch(`${baseUrl}/api/items/x2`, {
      method: "DELETE",
      headers: { Origin: baseUrl }
    });
    assert.equal(deleteRes.status, 200);
    const body = await deleteRes.json();
    assert.deepEqual(body.deleted, ["x2"]);
    assert.equal(body.total_remaining, 1);

    const store = loadContentStore(contentFile);
    assert.equal(store.items.x2, undefined);
    assert.deepEqual(store.deleted_ids, ["x2"]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("save-detail refuses --status so a scan cannot mark a bookmark done", (t) => {
  const directory = makeTempDir();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const contentFile = path.join(directory, "content.json");
  const inputFile = path.join(directory, "export.json");
  fs.writeFileSync(inputFile, JSON.stringify([{ note_id: "a", title: "Title a" }]));
  importBookmarks({ inputFile, contentFile });
  const before = fs.readFileSync(contentFile, "utf8");
  const detail = JSON.stringify({ observed_note_id: "a", original_copy: "Visible body text" });
  const script = fileURLToPath(new URL("./content-store.mjs", import.meta.url));

  const result = spawnSync(process.execPath, [script, "save-detail", "a", "--json", detail, "--status", "done", "--file", contentFile], { encoding: "utf8" });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /does not accept --status/);
  assert.equal(fs.readFileSync(contentFile, "utf8"), before);
});

test("PATCH /api/items saves the completed checkbox to content.json and rejects bad requests", async (t) => {
  const directory = makeTempDir();
  const contentFile = path.join(directory, "content.json");
  const inputFile = path.join(directory, "export.json");
  fs.writeFileSync(inputFile, JSON.stringify([{ note_id: "p1", title: "Not scanned yet" }]));
  importBookmarks({ inputFile, contentFile });
  const server = createReportServer({ contentFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const patch = (id, body, origin = baseUrl) =>
    fetch(`${baseUrl}/api/items/${id}`, { method: "PATCH", headers: { Origin: origin }, body });
  const status = () => loadContentStore(contentFile).items.p1.status;

  assert.equal((await patch("p1", '{"completed":true}')).status, 200);
  assert.equal(status(), "done");
  assert.equal((await patch("p1", '{"completed":false}')).status, 200);
  assert.equal(status(), "unread");
  assert.equal((await patch("p1", '{"completed":true}', "https://evil.example")).status, 403);
  assert.equal((await patch("p1", '{"completed":"yes"}')).status, 400);
  assert.equal((await patch("p1", "not json")).status, 400);
  assert.equal((await patch("p1", " ".repeat(2000))).status, 413);
  assert.equal((await patch("missing", '{"completed":true}')).status, 404);
  assert.equal(status(), "unread");
});
