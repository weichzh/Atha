import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

test("本机草稿、消息提交和重读", async t => {
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const url = server.resolvedUrls.local[0] + "?manifest=demo/manifest.json";
  const openThread = async () => {
    await page.goto(url);
    await page.waitForSelector("html[data-reader-ready]");
    await page.keyboard.press("n");
    await page.locator(".note-index-row", { hasText: "真正的阅读并非单向接收" }).click();
  };
  await openThread();
  const editor = page.getByRole("textbox", { name: "写下笔记或回复…" });
  const replyKeys = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.includes(".reply:")));
  await editor.fill("重新打开后继续");
  assert.equal((await replyKeys()).length, 1);
  await openThread();
  await editor.getByText("重新打开后继续").waitFor();
  await editor.press("Enter");
  await page.locator(".message-node", { hasText: "重新打开后继续" }).waitFor();
  assert.deepEqual(await replyKeys(), []);
  assert.equal((await editor.innerText()).trim(), "");

  await page.getByRole("button", { name: "排版工具" }).click();
  await page.getByRole("button", { name: "切换 Markdown 源码模式" }).click();
  const markdown = page.getByRole("textbox", { name: "Markdown 源码" });
  await markdown.fill("已发出的一条");
  await markdown.evaluate(input => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    input.value = "继续输入下一条";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await page.locator(".message-node", { hasText: "已发出的一条" }).waitFor();
  assert.equal(await markdown.inputValue(), "继续输入下一条");
  await openThread();
  assert.equal(await markdown.inputValue(), "继续输入下一条");
  await markdown.press("Control+Enter");
  const reply = page.locator(".message-node", { hasText: "继续输入下一条" });
  await reply.getByRole("button", { name: "消息操作" }).click();
  await page.getByRole("menuitem", { name: "编辑正文" }).click();
  await editor.fill("修订后的正文");
  await page.getByRole("button", { name: "保存修订" }).click();
  await page.locator(".message-node", { hasText: "修订后的正文" }).waitFor();
  assert.equal(await page.evaluate(() => Object.keys(localStorage).some(k => k.includes(".edit:"))), false);
  assert.deepEqual(await replyKeys(), []);

  const menu = page.locator(".message-node").filter({
    has: page.locator(".msg-content").getByText("修订后的正文", { exact: true }),
  }).getByRole("button", { name: "消息操作" });
  const send = page.getByRole("button", { name: "发送", exact: true });
  await menu.click();
  await page.getByRole("menuitem", { name: "回复这条消息" }).click();
  await menu.click();
  await page.getByRole("menuitem", { name: "引用此消息" }).click();
  await editor.fill("保存后重读失败");
  const committedStore = await send.evaluate(button => {
    button.click();
    const key = "atha.demo.messages.v1";
    const committed = localStorage.getItem(key);
    localStorage.setItem(key, "{}");
    return committed;
  });
  await page.getByText("这条对话暂时无法读取。").waitFor();
  await page.evaluate(store => localStorage.setItem("atha.demo.messages.v1", store), committedStore);
  await page.getByRole("button", { name: "重新读取" }).click();
  await editor.waitFor();
  assert.equal(await page.locator(".composer-chips").count(), 0);
  assert.equal(await page.locator(".message-node", { hasText: "保存后重读失败" }).count(), 1);
  assert.deepEqual(await replyKeys(), []);

  await page.getByRole("button", { name: "排版工具" }).click();
  await page.getByRole("button", { name: "切换 Markdown 源码模式" }).click();
  for (const [action, chip, text, duringRefresh] of [
    ["引用此消息", "移除引用", "发送期间新增引用", false],
    ["回复这条消息", "取消回复", "刷新期间选择回复目标", true],
  ]) {
    await markdown.fill(text);
    await menu.click();
    await page.getByRole("menuitem", { name: action }).evaluate(async (item, duringRefresh) => {
      document.querySelector(".markdown-textarea").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }),
      );
      if (duringRefresh) await Promise.resolve();
      for (let size = 2 ** 22; size >= 1; size /= 2) {
        try {
          localStorage.setItem("quota-" + size, "x".repeat(size));
        } catch (error) {
          if (error.name !== "QuotaExceededError") throw error;
        }
      }
      item.click();
    }, duringRefresh);
    await page.locator(".message-node", { hasText: text }).waitFor();
    await page.getByText("草稿未保存到本机，请先复制正文或发送。").waitFor();
    assert.equal(await markdown.inputValue(), text);
    await page.getByRole("button", { name: chip }).waitFor();
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith("quota-")) localStorage.removeItem(key);
    });
  }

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
});
