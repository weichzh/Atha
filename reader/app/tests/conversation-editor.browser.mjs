import assert from "node:assert/strict";
import path from "node:path";

export async function verifyConversationEditor(browser, previewUrl, screenshotDir) {
  const rootExcerpt = "真正的阅读并非单向接收";
  const openNotes = async (page) => {
    await page.goto(`${previewUrl}?manifest=demo/manifest.json`);
    await page.waitForSelector("html[data-reader-ready]");
    await page.keyboard.press("n");
    await page.getByRole("complementary", { name: "笔记列表" }).waitFor();
  };
  const snapshot = (page, name) => page.screenshot({
    path: path.join(screenshotDir, name),
    animations: "disabled",
  });
  const medium = await browser.newPage({
    viewport: { width: 1000, height: 713 }, colorScheme: "dark", reducedMotion: "reduce",
  });
  try {
    await openNotes(medium);
    await medium.locator(".note-index-row", { hasText: rootExcerpt }).click();
    const thread = medium.getByRole("region", { name: "当前消息线程" });
    const visual = thread.getByRole("textbox", { name: "写下笔记或回复…" });
    const send = thread.getByRole("button", { name: "发送", exact: true });
    const reader = medium.getByRole("region", { name: "正文阅读区" });
    const ordinary = "短回复仍可发送。";
    await send.waitFor();
    const normalPane = await thread.boundingBox();
    await visual.fill(ordinary);
    await send.click();
    const shortReply = thread.locator(".message-node", { hasText: ordinary });
    const shortBubble = await shortReply.locator(".message-bubble").boundingBox();
    assert.ok(shortBubble.height <= 52 && shortBubble.width < normalPane.width / 2,
      `one short line and its time must not take a menu-height footer: ${JSON.stringify(shortBubble)}`);
    await snapshot(medium, "conversation-medium-normal.png");

    // Author in the fixed-width wide pane, then lay out the saved reply in B+C.
    await medium.setViewportSize({ width: 1440, height: 900 });
    await reader.waitFor();
    const longReply = `单段开头 ${"风穿过回廊，纸页轻响。".repeat(132)} ${"BookSpan".repeat(18)} 单段末尾`;
    await visual.fill(longReply);
    assert.ok(await visual.evaluate((el) => {
      const input = el.closest(".editor-area");
      const line = el.closest(".composer-line");
      const send = line.querySelector(".send-btn");
      const pane = el.closest(".pane-c").getBoundingClientRect();
      const button = send.getBoundingClientRect();
      return input.scrollHeight > input.clientHeight &&
        button.right <= pane.right && button.bottom <= pane.bottom;
    }), "the long draft scrolls inside the editor without hiding Send");
    await send.click();
    const paragraph = thread.locator(".msg-content p").filter({ hasText: "单段开头" });
    await paragraph.waitFor();
    assert.deepEqual(await paragraph.allTextContents(), [longReply]);

    await medium.setViewportSize({ width: 1000, height: 713 });
    await reader.waitFor({ state: "hidden" });
    const notes = medium.getByRole("complementary", { name: "笔记列表" });
    await notes.waitFor();
    await snapshot(medium, "conversation-medium-long-reply.png");
    const pane = await thread.boundingBox();
    const button = await send.boundingBox();
    assert.ok(button.x >= pane.x && button.x + button.width <= Math.min(pane.x + pane.width, 1000),
      `Send must fit in the visible conversation pane: ${JSON.stringify({ pane, button })}`);
    assert.ok(button.y >= pane.y && button.y + button.height <= Math.min(pane.y + pane.height, 713));
    const list = await notes.boundingBox();
    assert.ok(list.x >= 0 && list.x + list.width <= pane.x && pane.x + pane.width <= 1000,
      "both B and C must fit in order without panning the workspace");
    assert.ok(normalPane.x + normalPane.width <= 1000, "ordinary replies must also fit in B+C");

    assert.ok(await paragraph.evaluate(el => {
      const scroller = el.closest(".thread-scroll");
      const scrollbox = scroller.getBoundingClientRect();
      if (scroller.scrollWidth > scroller.clientWidth + 1) return false;
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = [...range.getClientRects()];
      if (lines.length < 2 ||
          lines.some(line => line.left < scrollbox.left - 1 || line.right > scrollbox.right + 1)) {
        return false;
      }
      scroller.scrollTop = scroller.scrollHeight;
      const last = [...range.getClientRects()].at(-1);
      return last.top >= scrollbox.top && last.bottom <= scrollbox.bottom;
    }), "the complete paragraph must wrap in the thread and its last line must be reachable");

    const followup = "长回复之后继续发送。";
    await visual.fill(followup);
    await send.click();
    await thread.locator(".msg-content").getByText(followup, { exact: true }).waitFor();
  } finally {
    await medium.close();
  }

  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  try {
    await openNotes(desktop);
    await desktop.locator(".note-index-row", { hasText: rootExcerpt }).click();
    const thread = desktop.getByRole("region", { name: "当前消息线程" });
    const quote = thread.locator(".source-quote").first();
    assert.match(await quote.innerText(), new RegExp(rootExcerpt));
    assert.equal(await thread.locator(".thread-scroll").evaluate(el => el.scrollTop), 0);
    await snapshot(desktop, "conversation-desktop.png");
    const replyLink = thread.getByRole("button", { name: /^回复：过了一周/ });
    const repliedTo = thread.locator(".message-node").filter({
      has: desktop.locator(".msg-content").getByText(/^过了一周/),
    });
    await replyLink.press("Enter");
    assert.ok(await repliedTo.evaluate(el => el === document.activeElement),
      "a visible reply target in the same conversation receives focus");
    assert.equal(await thread.locator(".message-day").count(), 1);

    const visual = thread.getByRole("textbox", { name: "写下笔记或回复…" });
    const send = thread.getByRole("button", { name: "发送", exact: true });
    const formats = thread.getByRole("button", { name: "排版工具" });
    await visual.fill("桌面第一行");
    await visual.press("End");
    await visual.press("Shift+Enter");
    await desktop.keyboard.insertText("桌面第二行");
    await visual.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    assert.equal(await thread.getByText("桌面第一行", { exact: true }).count(), 0, "composition must not send");
    assert.equal((await visual.innerText()).trim(), "桌面第一行\n桌面第二行");
    await visual.press("Enter");
    const sent = thread.locator(".message-node", { hasText: "桌面第二行" });
    await sent.waitFor();
    assert.ok(await sent.evaluate(el => {
      const scroll = el.closest(".thread-scroll");
      return el.getBoundingClientRect().bottom <= scroll.getBoundingClientRect().bottom + 1;
    }), "sent reply should be brought into view");
    assert.equal(await sent.getByText(/已编辑/).count(), 0);
    await thread.locator('.composer-card[aria-busy="false"]').waitFor();
    assert.equal((await visual.innerText()).trim(), "");

    await formats.click();
    await thread.getByRole("button", { name: "切换 Markdown 源码模式" }).click();
    const markdown = thread.getByRole("textbox", { name: "Markdown 源码" });
    await markdown.fill("## 分段标题");
    await markdown.press("End");
    await markdown.press("Enter");
    await markdown.press("Enter");
    await desktop.keyboard.insertText("独立段落");
    assert.equal(await markdown.inputValue(), "## 分段标题\n\n独立段落");
    await markdown.press("Control+Enter");
    await thread.getByRole("heading", { name: "分段标题" }).waitFor();
    assert.equal(await formats.getAttribute("aria-expanded"), "false");

    await formats.click();
    await thread.getByRole("button", { name: "展开编辑器" }).click();
    await visual.fill("展开后留在编辑器");
    await visual.press("Enter");
    assert.match(await visual.innerText(), /展开后留在编辑器/);
    assert.equal(await thread.locator(".message-node", { hasText: "展开后留在编辑器" }).count(), 0);
    await thread.getByRole("button", { name: "收起编辑器" }).click();
    await visual.fill("");

    // Clip the selected root from both read projections after a simulated committed reply.
    await desktop.evaluate((excerpt) => {
      const key = "atha.demo.messages.v1";
      const original = localStorage.getItem(key);
      const store = JSON.parse(original);
      store.conversations = store.conversations.filter(c =>
        !c.messages[0].source.selectedText.startsWith(excerpt));
      globalThis.__TAURI_INTERNALS__ = {
        invoke(command) {
          if (command === "message_reply") {
            localStorage.setItem(key, JSON.stringify(store));
            return Promise.resolve({ messageId: "sent", revisionId: "sent" });
          }
          if (command === "message_conversations") {
            localStorage.setItem(key, original);
            delete globalThis.__TAURI_INTERNALS__;
            return Promise.resolve(store.conversations);
          }
          throw new Error(`Unexpected test IPC: ${command}`);
        },
      };
    }, rootExcerpt);
    await visual.fill("成功写入，读回失败");
    await send.click();
    await thread.getByText("这条对话暂时无法读取。").waitFor();
    await thread.getByRole("tab", { name: "本书" }).click();
    assert.equal(await thread.locator(".source-quote, .composer-pill").count(), 0);
    await thread.getByRole("button", { name: "重新读取" }).click();
    await thread.getByRole("tab", { name: "当前", selected: true }).waitFor();
    assert.match(await quote.innerText(), new RegExp(rootExcerpt));
    await visual.waitFor();

    // Real Material tabs keep their panel and roving keyboard selection linked.
    const scope = thread.getByRole("tablist", { name: "对话范围" });
    assert.ok(await scope.getByRole("tab").evaluateAll(tabs => tabs.every(tab =>
      document.getElementById(tab.getAttribute("aria-controls"))?.getAttribute("aria-labelledby") === tab.id)));
    await scope.getByRole("tab", { name: "当前" }).focus();
    await desktop.keyboard.press("ArrowRight");
    await scope.getByRole("tab", { name: "本章", selected: true }).waitFor();
    await desktop.keyboard.press("ArrowRight");
    await scope.getByRole("tab", { name: "本书", selected: true }).waitFor();
    // Replying in the book projection must target the clicked message's conversation.
    const other = thread.locator(".conversation-block").filter({
      hasNot: desktop.locator(".source-quote", { hasText: rootExcerpt }),
    }).filter({ has: desktop.locator(".msg-more-btn") }).first();
    const otherSource = await other.locator(".source-quote").innerText();
    await other.getByRole("button", { name: "消息操作" }).last().click();
    await desktop.getByRole("menuitem", { name: "回复这条消息" }).click();
    assert.equal(await thread.getByRole("tab", { name: "当前" }).getAttribute("aria-selected"), "true");
    assert.equal(await quote.innerText(), otherSource);
    await thread.getByRole("button", { name: "取消回复" }).waitFor();
    await visual.fill("回复只进入所选对话");
    await visual.press("Enter");
    const reply = thread.locator(".message-node", { hasText: "回复只进入所选对话" });
    await reply.waitFor();
    await reply.getByRole("button", { name: "消息操作" }).click();
    await desktop.getByRole("menuitem", { name: "编辑正文" }).click();
    assert.equal((await visual.innerText()).trim(), "回复只进入所选对话");
    await thread.getByRole("button", { name: "取消编辑" }).waitFor();
    await visual.fill("同一条回复的新修订");
    await thread.getByRole("button", { name: "保存修订" }).click();
    await thread.locator(".message-node", { hasText: "同一条回复的新修订" }).getByText(/已编辑/).waitFor();
    assert.equal(await reply.count(), 0);

    await desktop.evaluate(() => {
      globalThis.__TAURI_INTERNALS__ = { invoke: () => Promise.reject(new Error("fixture send failure")) };
    });
    const retry = "重试前保留草稿";
    await visual.fill(retry);
    await send.click();
    await thread.getByRole("alert").filter({ hasText: "发送失败，草稿已保留" }).waitFor();
    assert.equal(await visual.innerText(), retry);
    assert.equal(await thread.locator(".message-node", { hasText: retry }).count(), 0);
    await desktop.evaluate(() => { delete globalThis.__TAURI_INTERNALS__; });
    await send.click();
    await thread.locator(".msg-content").getByText(retry, { exact: true }).waitFor();

    const revised = thread.locator(".message-node").filter({
      has: desktop.locator(".msg-content").getByText("同一条回复的新修订", { exact: true }),
    });
    const more = revised.getByRole("button", { name: "消息操作" });
    await more.click();
    await desktop.getByRole("menuitem", { name: "修订历史" }).click();
    const history = desktop.getByRole("dialog", { name: "消息修订历史" });
    await history.getByText("回复只进入所选对话", { exact: true }).waitFor();
    await history.getByText("同一条回复的新修订", { exact: true }).waitFor();
    await history.getByRole("button", { name: "关闭" }).click();
    await history.waitFor({ state: "hidden" });

    await more.click();
    await desktop.getByRole("menuitem", { name: "引用此消息" }).click();
    const removeReference = thread.getByRole("button", { name: "移除引用" });
    await removeReference.press("Delete");
    await removeReference.waitFor({ state: "hidden" });
    await more.click();
    await desktop.getByRole("menuitem", { name: "引用此消息" }).click();
    await removeReference.waitFor();
    await visual.fill("带引用的回应");
    await send.click();
    const reference = thread.locator(".message-node", { hasText: "带引用的回应" }).locator(".provenance-chip");
    await reference.getByText("引用：同一条回复的新修订", { exact: true }).waitFor();
    await more.click();
    await desktop.getByRole("menuitem", { name: "删除此消息", exact: true }).click();
    await desktop.getByRole("button", { name: "确认删除" }).click();
    await revised.waitFor({ state: "hidden" });
    await reference.getByText("引用：已删除消息", { exact: true }).waitFor();
  } finally {
    await desktop.close();
  }

  const narrow = await browser.newPage({
    viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true, reducedMotion: "reduce",
  });
  try {
    await openNotes(narrow);
    await narrow.evaluate(() => {
      const key = "atha.demo.messages.v1";
      const store = JSON.parse(localStorage.getItem(key));
      const seed = store.conversations[0];
      // Older imports can contain a positive SQLite timestamp outside the JS Date range.
      const legacy = seed.messages[1];
      legacy.createdAt = legacy.updatedAt = Number.MAX_SAFE_INTEGER;
      for (let i = 0; i < 8; i++) {
        const root = structuredClone(seed.messages[0]);
        root.id = `extra-root-${i}`;
        root.updatedAt += (i + 1) * 86400000;
        store.conversations.push({
          ...seed, id: `extra-conversation-${i}`, messages: [root],
        });
      }
      localStorage.setItem(key, JSON.stringify(store));
    });
    await openNotes(narrow);
    const list = narrow.locator(".pane-b");
    const pane = narrow.locator(".pane-c");
    const before = await list.boundingBox();
    const note = list.locator(".note-index-row", { hasText: rootExcerpt }).last();
    const listScroll = list.locator(".pane-b-list");
    await note.scrollIntoViewIfNeeded();
    const savedTop = await listScroll.evaluate(el => el.scrollTop);
    assert.ok(savedTop > 0, "fixture must scroll the note index");
    await note.tap();
    await list.waitFor({ state: "hidden" });
    assert.deepEqual(await pane.boundingBox(), before, "list and thread share one bottom sheet");
    assert.equal(before.y + before.height, 760);
    assert.equal(await pane.locator(".message-node", { hasText: "时间未知" }).count(), 1);
    await pane.getByRole("button", { name: "返回笔记列表" }).tap();
    await pane.waitFor({ state: "hidden" });
    assert.deepEqual(await list.boundingBox(), before);
    await narrow.waitForFunction(top =>
      Math.abs(document.querySelector(".pane-b-list")?.scrollTop - top) <= 1, savedTop);
    await note.tap();
    await list.waitFor({ state: "hidden" });

    const visual = pane.getByRole("textbox", { name: "写下笔记或回复…" });
    await snapshot(narrow, "conversation-narrow.png");
    await visual.fill("触屏第一段");
    await visual.press("End");
    await visual.press("Enter");
    await narrow.keyboard.insertText("触屏第二段");
    assert.equal(await pane.locator(".message-node", { hasText: "触屏第一段" }).count(), 0);
    assert.deepEqual(await visual.locator("p").allTextContents(), ["触屏第一段", "触屏第二段"]);
    const send = pane.getByRole("button", { name: "发送", exact: true });
    const formats = pane.getByRole("button", { name: "排版工具" });
    for (const button of [send, formats, pane.getByRole("button", { name: "返回笔记列表" })]) {
      const box = await button.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44);
    }

    await formats.tap();
    assert.ok(await pane.evaluate(el => el.scrollWidth <= el.clientWidth + 1),
      "formatting controls must wrap without horizontal scrolling");
    await snapshot(narrow, "conversation-narrow-format.png");
    await send.tap();
    await pane.locator(".message-node", { hasText: "触屏第二段" }).waitFor();
    await snapshot(narrow, "conversation-narrow-sent.png");
    await narrow.keyboard.press("Escape");
    await pane.waitFor({ state: "hidden" });
    assert.deepEqual(await list.boundingBox(), before);
  } finally {
    await narrow.close();
  }
}
