import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const large = process.argv.includes("--large-search");

test(large ? "大书全文检索" : "独立阅读内核：检索、分页、书签、续读、快照和草稿", async t => {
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
  const open = async () => {
    await page.goto(server.resolvedUrls.local[0] + "tests/kernel.html");
    await page.addStyleTag({ url: "/assets/" + css });
    const state = await page.evaluate(async manifestPath => {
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
        host: frame.querySelector(".reader-content-host"), bridgeRoot: document.querySelector("#bridge"),
        isBodyVisible: () => frame.checkVisibility(), manifestPath,
      });
      return { error: engine.error, ready: engine.ready, pages: engine.pages, page: engine.page, bookmarked: engine.isBookmarked };
    }, large ? "book/manifest.json" : "demo/manifest.json");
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
  assert.ok(initial.pages > 1);
  assert.equal(initial.page, 0);
  await page.evaluate(async () => {
    await window.engine.nextPage();
    await window.engine.toggleBookmark();
    window.engine.destroy();
  });
  const resumed = await open();
  assert.equal(resumed.page, 1);
  assert.equal(resumed.bookmarked, true);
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
    const { composerDraftKey, loadDraft, readDraft, saveDraft, selectionDrafts, submitDraft } =
      await import("/src/lib/data/note-drafts.ts");
    const { submitThreadNote } = await import("/src/lib/data/note-submission.ts");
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
    const pending = submitDraft(sent, async () => (await submitThreadNote(client, target, payload, refresh)) === "refreshed");
    saveDraft(replyKey, context, "markdown", "继续输入", "继续输入");
    const pendingResult = await pending;
    const afterReply = await refresh();
    const message = afterReply.messages.at(-1);
    const editKey = composerDraftKey(edition, null, message, root.id);
    saveDraft(editKey, empty, "markdown", "修改", "修改");
    const edit = { kind: "edit", message };
    const revision = { text: "修改", richText: null };
    let refreshResult;
    const committed = await submitDraft(loadDraft(editKey).stored, async () => {
      refreshResult = await submitThreadNote(client, edit, revision, () => client.conversation("不存在的对话"));
      return true;
    });
    const conflict = saveDraft(editKey, empty, "markdown", "冲突正文", "冲突正文");
    const rejected = await submitDraft(conflict, async () => {
      await submitThreadNote(client, edit, revision, refresh);
      return true;
    });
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
      committed, refreshResult, rejected, retained: readDraft(editKey).body,
      revisionCount: (await client.revisions(message.id)).length,
    };
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(results, {
    identities: true, selected: true, pendingResult: "unchanged", newBody: "继续输入",
    context: true, message: true, committed: "cleared", refreshResult: "refresh-failed",
    rejected: "write-failed", retained: "冲突正文", revisionCount: 2,
  });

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
  assert.deepEqual(errors, []);
});
