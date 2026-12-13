import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const large = process.argv.includes("--large-search");

test(large ? "大书全文检索" : "独立阅读内核与本地资料恢复", async t => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  let publicDir = join(root, "dist");
  if (large) {
    publicDir = await mkdtemp(join(tmpdir(), "atha-search-"));
    t.after(() => rm(publicDir, { recursive: true, force: true }));
    await cp(join(root, "dist"), publicDir, { recursive: true });
    const book = join(publicDir, "book");
    await cp(join(root, "../../fixtures/local/math-history-r8"), book, { recursive: true });
    await rename(join(book, ".atha-reader.json"), join(book, "manifest.json"));
  }
  const server = await createServer({ root, publicDir, server: { host: "127.0.0.1", port: 0, hmr: false } });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const css = (await readdir(root + "dist/assets")).find(file => /^reader-.*\.css$/.test(file));
  assert.ok(css);
  const open = async (reuse = false, initialJump = null) => {
    if (!reuse) {
      await page.goto(server.resolvedUrls.local[0] + "tests/kernel.html");
      await page.addStyleTag({ url: "/assets/" + css });
      await page.evaluate(() => {
        window.originals = [fetch, setInterval, window.addEventListener, document.addEventListener];
      });
    }
    const state = await page.evaluate(async ({ manifestPath, initialJump }) => {
      history.replaceState(null, "", "/");
      const { ReaderEngine } = await import("/reader.js");
      const { contentVersion } = await (await fetch(manifestPath)).json();
      const frame = document.querySelector(".reader-frame");
      const engine = new ReaderEngine({
        contentVersion, bookTitle: "公开样书",
        callbacks: {
          onToggleChrome: () => frame.toggleAttribute("data-active"),
          onOpenLightbox: target => target.focus(),
        },
      });
      window.engine = engine;
      await engine.mount({
        frame, reader: frame.querySelector(".reader"), page: frame.querySelector(".page"),
        host: frame.querySelector(".reader-content-host"),
        isBodyVisible: () => frame.checkVisibility(), manifestPath, initialJump,
      });
      return { error: engine.error, ready: engine.ready, pages: engine.pages, page: engine.page, bookmarked: engine.isBookmarked };
    }, { manifestPath: large ? "book/manifest.json" : "demo/manifest.json", initialJump });
    assert.equal(state.error, null);
    assert.equal(state.ready, true);
    assert.ok(state.pages > 0);
    return state;
  };
  const initial = await open();
  const search = await page.evaluate(async query => {
    const { status, count, sections, truncated, lastError } = await window.engine.runBookSearch(query);
    return { status, count, sections: sections.length, truncated, lastError };
  }, large ? "数学" : "书页");
  assert.deepEqual(search, {
    status: "complete", count: large ? 288 : 2, sections: large ? 104 : 1, truncated: false, lastError: null,
  });
  if (large) {
    assert.deepEqual(errors, []);
    return;
  }
  await t.test("同页重挂、关闭队列和失效记忆后的续读", () => verifySessions(page, open, initial));
  await t.test("检索取消、原文回跳、翻页和书签写入失败", () => verifyNavigation(page));
  await t.test("快照、草稿并发、刷新失败和修订冲突", () => verifyNotes(page));
  await t.test("样式迁移、引文失效和隐藏时的进度", () => verifyProgress(page, open));
  await t.test("备份下载、拒绝损坏数据与恢复分组", () => verifyRecovery(page));
  assert.deepEqual(errors, []);
});

async function verifySessions(page, open, initial) {
  assert.ok(initial.pages > 1);
  assert.equal(initial.page, 0);
  await page.evaluate(async () => {
    await window.engine.nextPage();
    await window.engine.toggleBookmark();
    window.engine.destroy();
  });
  assert.equal(await page.locator(".reader-content-host > *").count(), 0);
  const resumed = await open(true);
  assert.equal(resumed.page, 1);
  assert.equal(resumed.bookmarked, true);
  assert.equal(await page.evaluate(() =>
    [fetch, setInterval, window.addEventListener, document.addEventListener].every((fn, i) => fn === window.originals[i])
  ), true);
  const missing = await page.evaluate(async () => {
    const { contentVersion } = await (await fetch("demo/manifest.json")).json();
    window.engine.destroy();
    return { editionId: contentVersion, conversationId: "missing", rootMessageId: "missing", messageId: "missing" };
  });
  await open(true, missing);
  assert.equal(await page.evaluate(() => window.engine.initialJumpLocated), false);
  await page.evaluate(() => window.engine.destroy());
  assert.equal((await open(true)).page, 1);
  const queued = await page.evaluate(async () => {
    const engine = window.engine;
    const first = engine.goToProgressPercent(60);
    const second = engine.goToProgressPercent(90);
    engine.destroy();
    return [await first, await second, engine.sessionState, document.documentElement.hasAttribute("data-reader-ready")];
  });
  assert.deepEqual(queued, [false, false, "closed", false]);
  await open(true, missing);
  const jump = await page.evaluate(async () => {
    const engine = window.engine;
    const [hit] = (await engine.runBookSearch("书页")).results;
    const located = await engine.jumpToSearchHit(hit);
    const text = [...CSS.highlights.get("atha-search")].map(range => range.toString());
    engine.destroy();
    return { located, text };
  });
  assert.deepEqual(jump, { located: true, text: ["书页"] });
  await open(true);
  assert.equal(await page.evaluate(() => window.engine.currentSectionId), "ch3");
}

async function verifyNavigation(page) {
  const commands = await page.evaluate(async () => {
    const engine = window.engine;
    const pending = engine.runBookSearch("书页");
    engine.clearSearch();
    const canceled = (await pending).status;
    const idle = engine.searchStatus;
    const [hit] = (await engine.runBookSearch("书页")).results;
    const located = await engine.jumpToSearchHit(hit);
    const section = engine.currentSectionId;
    engine.clearSearch();
    const stale = await engine.jumpToSearchHit(hit);
    const missing = await engine.removeBookmarkById("missing");
    await engine.goToProgressPercent(0);
    return { canceled, idle, located, section, stale, missing, page: engine.page };
  });
  assert.deepEqual(commands, {
    canceled: "canceled", idle: "idle", located: true, section: "ch3", stale: false,
    missing: { ok: false, error: "bookmark-missing" }, page: 0,
  });
  await page.keyboard.press("PageDown");
  await page.waitForFunction(() => window.engine.page === 1, null, { timeout: 3000 });
  const notes = await page.evaluate(async () => {
    const engine = window.engine;
    const { getMessageClient } = await import("/src/lib/data/message-adapter.ts");
    const { contentVersion } = await (await fetch("demo/manifest.json")).json();
    const threads = await getMessageClient().conversations(contentVersion);
    const thread = threads.find(item => item.messages[0].source.section === "ch2");
    const root = thread.messages[0];
    const hit = {
      conversationId: thread.id, messageId: root.id, section: root.source.section,
      target: { kind: "source", rootMessageId: root.id, versionId: root.source.id },
    };
    const stale = await engine.jumpToNote({ ...hit, target: { ...hit.target, versionId: "old" } });
    const previous = [engine.currentSectionId, engine.page];
    const located = await engine.jumpToNote(hit);
    const section = engine.currentSectionId;
    await engine.visitHistory(-1);
    const back = [engine.currentSectionId, engine.page];
    const original = engine.preferences.application.fontSize;
    await engine.setFontSize(22);
    const font = engine.preferences.application.fontSize;
    await engine.setFontSize(original);
    return { stale, previous, located, section, back, font };
  });
  assert.deepEqual(notes, {
    stale: false, previous: ["ch1", 1], located: true, section: "ch2", back: ["ch1", 1], font: 22,
  });
  const quota = await page.evaluate(async () => {
    const engine = window.engine;
    await engine.goToProgressPercent(0);
    const count = engine.bookmarks.length;
    const key = "quota-test";
    let size = 0;
    try {
      for (let step = 2 ** 22; step >= 1; step /= 2) {
        try {
          localStorage.setItem(key, "x".repeat(size + step));
          size += step;
        } catch (error) {
          if (error.name !== "QuotaExceededError") throw error;
        }
      }
      const result = await engine.toggleBookmark();
      return { result, unchanged: count === engine.bookmarks.length };
    } finally {
      localStorage.removeItem(key);
    }
  });
  assert.deepEqual(quota, { result: { ok: false, error: "state-write" }, unchanged: true });
}

async function verifyNotes(page) {
  const snapshot = await page.evaluate(async () => {
    const { loadSnapshot } = await import("/snapshot.js");
    const { getMessageClient } = await import("/src/lib/data/message-adapter.ts");
    const client = getMessageClient();
    const [capture] = await client.sourceCaptures(window.engine.roots[0].id);
    const controller = new AbortController();
    const element = await loadSnapshot(capture, client, controller.signal);
    const matches = element.shadowRoot.querySelector(".book").textContent.includes(capture.source.selectedText);
    controller.abort();
    return matches;
  });
  assert.equal(snapshot, true);
  const results = await page.evaluate(async () => {
    const { composerDraftKey, loadDraft, readDraft, saveDraft, selectionDrafts } =
      await import("/src/lib/data/note-drafts.ts");
    const { submitThreadDraft } = await import("/src/lib/data/note-submission.ts");
    const { getMessageClient } = await import("/src/lib/data/message-adapter.ts");
    const { DEMO_PRIMARY_BOOK_ID: edition } = await import("/src/lib/data/demo-seed.ts");
    const client = getMessageClient();
    const [thread] = await client.conversations(edition);
    const [root, child] = thread.messages;
    const source = { text: root.source.selectedText, anchor: root.source, snapshot: (await client.sourceCaptures(root.id))[0].snapshot };
    const empty = { reply: null, references: [], source: null };
    const sourceKey = composerDraftKey(edition, source, null, null);
    saveDraft(sourceKey, { ...empty, source }, "markdown", "**选区**", "**选区**");
    const context = {
      ...empty, reply: { id: child.id, rootId: root.id, preview: child.text },
      references: [{ id: root.id, label: "引用" }],
    };
    const replyKey = composerDraftKey(edition, null, null, root.id);
    const target = { kind: "reply", conversationId: thread.id, rootId: root.id, ...context };
    const document = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "已发送" }] }] };
    const payload = { text: "已发送", richText: { schema: 1, document } };
    const sent = saveDraft(replyKey, context, "visual", JSON.stringify(document), payload.text);
    const refresh = () => client.conversation(thread.id);
    const pending = submitThreadDraft(client, target, payload, refresh, sent);
    saveDraft(replyKey, context, "markdown", "继续输入", "继续输入");
    const pendingResult = await pending;
    const afterReply = await refresh();
    const message = afterReply.messages.at(-1);
    const editKey = composerDraftKey(edition, null, message, root.id);
    saveDraft(editKey, empty, "markdown", "修改", "修改");
    const edit = { kind: "edit", message };
    const revision = { text: "修改", richText: null };
    const committed = await submitThreadDraft(
      client, edit, revision, () => client.conversation("不存在的对话"), loadDraft(editKey).stored,
    );
    const conflict = saveDraft(editKey, empty, "markdown", "冲突正文", "冲突正文");
    const rejected = await submitThreadDraft(client, edit, revision, refresh, conflict);
    const updated = (await refresh()).messages.at(-1);
    return {
      identities: sourceKey === `atha.draft.v1.${edition}.source:${source.anchor.canonicalLocator}` &&
        replyKey === `atha.draft.v1.${edition}.reply:${root.id}` &&
        editKey === `atha.draft.v1.${edition}.edit:${message.id}:${message.revisionId}` &&
        editKey !== composerDraftKey(edition, null, updated, root.id),
      selected: selectionDrafts(edition)[0].source.text === source.text && !selectionDrafts("另一版本").length,
      pendingResult, newBody: readDraft(replyKey).body,
      context: readDraft(replyKey).reply.id === child.id && readDraft(replyKey).references[0].id === root.id,
      message: message.replyToMessageId === child.id && message.referenceIds[0] === root.id &&
        message.text === payload.text && message.contentJson === JSON.stringify(document),
      committed, rejected: rejected.reason, retained: readDraft(editKey).body,
      revisionCount: (await client.revisions(message.id)).length,
    };
  });
  assert.deepEqual(results, {
    identities: true, selected: true, pendingResult: { saved: true, cleanup: "unchanged", refresh: "refreshed" }, newBody: "继续输入",
    context: true, message: true, committed: { saved: true, cleanup: "cleared", refresh: "refresh-failed" },
    rejected: "write-failed", retained: "冲突正文", revisionCount: 2,
  });
}

async function verifyProgress(page, open) {
  for (const [theme, color, enabled] of [
    ["dark", "rgb(20, 20, 19)", true],
    ["warm-dark", "rgb(43, 34, 28)", false],
  ]) {
    const css = enabled ? "p { line-height: 1.8; }" : "/*" + "字".repeat(23000) + "*/";
    const bookKey = await page.evaluate(async ({ theme, css }) => {
      await window.engine.updatePreferences("application", { theme });
      window.engine.destroy();
      const key = Object.keys(localStorage).find(key => key.startsWith("atha.reader.book."));
      const book = JSON.parse(localStorage.getItem(key));
      book.preferences = { sourceStyles: true, userStylesEnabled: true, userStylesheet: css };
      localStorage.setItem(key, JSON.stringify(book));
      return key;
    }, { theme, css });
    await open();
    const restored = await page.evaluate(async key => {
      await window.engine.toggleBookmark();
      const { preferences } = JSON.parse(localStorage.getItem(key));
      return {
        background: getComputedStyle(document.querySelector(".reader")).backgroundColor,
        modules: preferences.styleModules,
      };
    }, bookKey);
    assert.equal(restored.background, color);
    assert.equal(restored.modules.length, 1);
    assert.equal(restored.modules[0].enabled, enabled);
    assert.equal(restored.modules[0].css, css);
  }

  const detached = await page.evaluate(async () => {
    const { getMessageClient } = await import("/src/lib/data/message-adapter.ts");
    const client = getMessageClient();
    const { contentVersion } = await (await fetch("demo/manifest.json")).json();
    const threads = await client.conversations(contentVersion);
    const root = threads.find(thread => thread.messages[0].source.section === "ch2").messages[0];
    const [capture] = await client.sourceCaptures(root.id);
    const created = await client.createRoot({
      edition: { contentVersion, title: "公开样书", authors: [] },
      anchor: { ...root.source, selectedText: "本版本已移除的原文" },
      snapshot: capture.snapshot, text: null,
    });
    const source = (await client.conversation(created.conversationId)).messages[0].source;
    const engine = window.engine;
    const key = Object.keys(localStorage).find(key => key.startsWith("atha.reader.progress."));
    engine.flushOnExit();
    const before = localStorage.getItem(key);
    const located = await engine.jumpToNote({
      conversationId: created.conversationId, messageId: created.messageId, section: source.section,
      target: { kind: "source", rootMessageId: created.messageId, versionId: source.id },
    });
    engine.flushOnExit();
    return { located, section: engine.currentSectionId, preserved: before !== null && before === localStorage.getItem(key) };
  });
  assert.deepEqual(detached, { located: false, section: "ch1", preserved: true });

  const progress = await page.evaluate(async () => {
    await window.engine.updatePreferences("book", { readingMode: "scroll" });
    const reader = document.querySelector(".reader");
    const key = Object.keys(localStorage).find(key => key.startsWith("atha.reader.progress."));
    window.engine.flushOnExit();
    const before = localStorage.getItem(key);
    reader.scrollTop += 100;
    const moved = reader.scrollTop > 0;
    document.querySelector(".reader-frame").hidden = true;
    window.engine.destroy();
    return { before, after: localStorage.getItem(key), moved };
  });
  assert.ok(progress.moved && progress.before);
  assert.equal(progress.after, progress.before);
}

async function verifyRecovery(page) {
  const download = page.waitForEvent("download");
  const exported = await page.evaluate(async () => {
    const { backupLibraryResult } = await import("/src/lib/data/library-maintenance.ts");
    const { changeLibraryShelfGroups, listLibraryShelf } = await import("/src/lib/data/library-adapter.ts");
    const { shelfRegistration } = await import("/src/library.ts");
    const { books } = await listLibraryShelf();
    await changeLibraryShelfGroups({ kind: "createAndMove", name: "样书", books: [shelfRegistration(books[0])] });
    return (await backupLibraryResult()).ok;
  });
  assert.equal(exported, true);
  const backup = JSON.parse(await readFile(await (await download).path(), "utf8"));
  const recovery = await page.evaluate(async data => {
    const { restoreLibraryResult } = await import("/src/lib/data/library-maintenance.ts");
    const { listLibraryShelf, changeLibraryShelfGroups } = await import("/src/lib/data/library-adapter.ts");
    const restore = value => restoreLibraryResult(
      new File([JSON.stringify(value)], "demo.atha-data.json"), async () => true,
    );
    await changeLibraryShelfGroups({ kind: "delete", id: data.grouping.groups[0].id });
    const before = JSON.stringify(localStorage);
    const failures = [];
    for (const invalid of [{ books: [null] }, { grouping: { groups: [] } }, { dictionaries: [{}] }]) {
      failures.push((await restore({ ...data, ...invalid })).reason);
    }
    const unchanged = JSON.stringify(localStorage) === before;
    const restored = (await restore(data)).ok;
    const shelf = await listLibraryShelf();
    return { failures, unchanged, restored, grouping: shelf.grouping };
  }, backup);
  assert.deepEqual(recovery, {
    failures: Array(3).fill("invalid-backup"), unchanged: true, restored: true, grouping: backup.grouping,
  });
}
