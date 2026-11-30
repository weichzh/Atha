import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const captures = path.resolve(appRoot, "../../artifacts/local/notes-message-search");
const query = "朱砂边注";
const reply = ".message-node";
const quote = ".editorial-quote-box";
const storeKey = "atha.demo.messages.v1";
const scrollTerm = "长线档案";

const server = await preview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
const url = `http://127.0.0.1:${server.httpServer.address().port}/?manifest=demo/manifest.json`;
const browser = await chromium.launch();

async function openNotes(page) {
  await page.goto(url);
  await page.waitForSelector('html[data-reader-ready]');
  await page.keyboard.press("n");
  await page.getByRole("complementary", { name: "笔记列表" }).waitFor();
}

const panel = page => page.getByRole("complementary", { name: "笔记列表" });
const search = page => panel(page).getByRole("searchbox");
const result = (page, value) => panel(page).getByRole("button", { name: new RegExp(value) });
const thread = page => page.getByRole("region", { name: "当前消息线程" });
const screenshot = (page, name) => page.screenshot({
  path: path.join(captures, `${name}.png`), animations: "disabled",
});

async function assertLanded(page, selector, value) {
  const item = thread(page).locator(`${selector}[data-notes-match]`, { hasText: value });
  await item.waitFor();
  await page.waitForFunction(selector => document.activeElement?.matches(selector), `${selector}[data-notes-match]`);
  assert.ok(await item.evaluate(el => {
    const box = el.getBoundingClientRect();
    const frame = el.closest(".thread-scroll").getBoundingClientRect();
    return box.top >= frame.top - 1 && box.top < frame.bottom && box.bottom <= frame.bottom + 1;
  }), `exact target must be visible in the thread: ${value}`);
}

async function assertOldReply(page) {
  await search(page).fill(query);
  try {
    await result(page, query).waitFor({ timeout: 2300 });
  } catch (error) {
    await screenshot(page, "baseline-no-earlier-reply");
    throw new Error(`结果列表漏掉旧回复「${query}」：${await panel(page).locator(".pane-b-list").innerText()}`, { cause: error });
  }
  const match = result(page, query);
  assert.equal(await match.locator("mark").textContent(), query);
  await match.press("Enter");
  await assertLanded(page, reply, query);
}

async function selectChapter(page, label) {
  await panel(page).getByRole("combobox", { name: "按章节筛选" }).click();
  await page.getByRole("option", { name: label }).click();
}

async function wideCases(page) {
  await openNotes(page);
  await assertOldReply(page);
  await screenshot(page, "wide-hit-thread");
  const composer = thread(page).getByRole("textbox", { name: "写下笔记或回复…" });
  await composer.fill("未发送的草稿");

  await search(page).fill("单向接收");
  const quoteHit = result(page, "单向接收");
  await quoteHit.waitFor();
  assert.equal(await quoteHit.count(), 1, "one root quote, not one copy per reply");
  assert.match(await quoteHit.innerText(), /^原文/);
  await quoteHit.click();
  await assertLanded(page, quote, "单向接收");
  assert.equal(await composer.innerText(), "未发送的草稿", "same-thread result must not replace the composer");

  await search(page).fill("孤立表单");
  const noteHit = result(page, "孤立表单");
  await noteHit.waitFor();
  assert.match(await noteHit.innerText(), /^笔记/);
  await noteHit.click();
  await assertLanded(page, reply, "孤立表单");
  assert.equal(await composer.innerText(), "未发送的草稿");

  const firstChapter = "第一章";
  const secondChapter = "第二章";
  await search(page).fill("现场的归现场");
  await result(page, "现场的归现场").waitFor();
  await selectChapter(page, new RegExp(firstChapter));
  await panel(page).getByText("没有找到「现场的归现场」").waitFor();
  await selectChapter(page, new RegExp(secondChapter));
  const elsewhere = result(page, "现场的归现场");
  await elsewhere.waitFor();
  assert.match(await elsewhere.innerText(), new RegExp(secondChapter));
  assert.match(await thread(page).locator(".source-quote").innerText(), /单向接收/,
    "typing and chapter changes must leave the current conversation in place");
  await search(page).press("Enter");
  assert.equal(await composer.innerText(), "未发送的草稿");
  assert.equal(await thread(page).locator(".msg-content").getByText("未发送的草稿").count(), 0);

  await elsewhere.click();
  await assertLanded(page, quote, "现场的归现场");
  await page.evaluate(() => window.__athaHandleBack());
  await thread(page).waitFor({ state: "hidden" });
  assert.equal(await search(page).inputValue(), "现场的归现场");
  assert.match(await panel(page).getByRole("combobox", { name: "按章节筛选" }).inputValue(), new RegExp(secondChapter));
  assert.ok(await elsewhere.evaluate(el => document.activeElement === el), "Back restores result focus");
  await panel(page).getByRole("button", { name: "清空搜索" }).click();
  assert.equal(await search(page).inputValue(), "");
  assert.equal(await panel(page).locator(".note-index-row").count(), 1, "empty query keeps chapter-filtered roots");
}

async function narrowCases(page) {
  await openNotes(page);
  await page.evaluate(({ storeKey, scrollTerm }) => {
    const store = JSON.parse(localStorage.getItem(storeKey));
    const seed = store.conversations[0];
    const earlier = seed.messages[1];
    seed.messages.splice(1, 0, ...Array.from({ length: 8 }, (_, i) => ({
      ...earlier,
      id: `search-earlier-padding-${i}`,
      text: `第 ${i + 1} 条铺垫回复。把原有旧回复移到需要滚动才能看到的位置。`,
      contentJson: "",
    })));
    for (let i = 0; i < 16; i++) {
      const root = structuredClone(seed.messages[0]);
      root.id = `search-root-${i}`;
      root.text = `${scrollTerm}第 ${i} 份：同章的公开浏览器夹具。`;
      root.contentJson = "";
      root.updatedAt += i * 60_000;
      store.conversations.push({ ...seed, id: `search-conversation-${i}`, messages: [root] });
    }
    localStorage.setItem(storeKey, JSON.stringify(store));
  }, { storeKey, scrollTerm });
  await openNotes(page);
  await search(page).fill(query);
  await result(page, query).waitFor();
  await screenshot(page, "narrow-results");
  await result(page, query).tap();
  await assertLanded(page, reply, query);
  assert.ok(await thread(page).locator(".thread-scroll").evaluate(el => el.scrollTop) > 350,
    "opening the hit must actually scroll the timeline, not merely focus a visible item");
  await screenshot(page, "narrow-hit-thread");
  await thread(page).getByRole("button", { name: "返回笔记列表" }).tap();
  await thread(page).waitFor({ state: "hidden" });

  await selectChapter(page, /第一章/);
  await search(page).fill(scrollTerm);
  const oldest = result(page, `${scrollTerm}第 0 份`);
  await oldest.scrollIntoViewIfNeeded();
  const scroller = panel(page).locator(".pane-b-list");
  const saved = await scroller.evaluate(el => el.scrollTop);
  assert.ok(saved > 150, "fixture must require a substantial scroll");
  await oldest.tap();
  await assertLanded(page, reply, `${scrollTerm}第 0 份`);
  await page.evaluate(() => window.__athaHandleBack());
  await thread(page).waitFor({ state: "hidden" });
  await page.waitForFunction(top => Math.abs(document.querySelector(".pane-b-list").scrollTop - top) <= 1, saved);
  assert.equal(await search(page).inputValue(), scrollTerm);
  assert.match(await panel(page).getByRole("combobox", { name: "按章节筛选" }).inputValue(), /第一章/);
  assert.ok(await oldest.evaluate(el => document.activeElement === el));

  await scroller.evaluate(el => { el.scrollTop = 0; });
  await page.keyboard.press("Shift+Tab");
  const previous = result(page, `${scrollTerm}第 1 份`);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(await previous.evaluate(el => document.activeElement === el),
    "after restoring the result, scrolling and keyboard navigation must be independent");
}

async function cappedRootCases(page) {
  await openNotes(page);
  const term = "旧档案里的专属回复";
  // Simulate a thread outside the bounded root index without creating 1,000 entries.
  // The mounted root store still reads the unchanged demo index on refresh.
  await page.evaluate(({ storeKey, term }) => {
    const { conversations } = JSON.parse(localStorage.getItem(storeKey));
    const older = structuredClone(conversations[0]);
    const [root, message] = older.messages;
    older.id = "aa".repeat(16);
    root.id = "bb".repeat(16);
    message.id = "cc".repeat(16);
    message.replyToMessageId = root.id;
    message.text = term;
    message.contentJson = "";
    older.messages = [root, message];
    const hit = {
      messageId: message.id,
      conversationId: older.id,
      section: root.source.section,
      selectedText: root.source.selectedText,
      text: message.text,
      target: {
        kind: "message",
        rootMessageId: root.id,
        versionId: message.revisionId,
        updatedAt: message.updatedAt,
      },
    };
    window.__TAURI_INTERNALS__ = {
      invoke(command, args) {
        if (command === "message_search" && args.search.text === term) return Promise.resolve([hit]);
        if (command === "message_conversation" && args.conversationId === older.id) return Promise.resolve(older);
        if (command === "message_conversations") return Promise.resolve([...conversations, older]);
        throw new Error(`Unexpected test IPC: ${command}`);
      },
    };
  }, { storeKey, term });
  await search(page).fill(term);
  await result(page, term).click();
  const match = thread(page).locator(`${reply}[data-notes-match]`, { hasText: term });
  await match.or(panel(page).getByText("暂时无法定位这条结果，请重试。")).waitFor();
  assert.equal(await match.count(), 1, "exact search hit must open even if its root is outside the list");
  await assertLanded(page, reply, term);
}

async function raceAndImeCases(page) {
  await openNotes(page);
  await page.evaluate(storeKey => {
    const store = JSON.parse(localStorage.getItem(storeKey));
    const conv = store.conversations[0];
    const root = conv.messages[0];
    const earlier = conv.messages[1];
    const makeHit = (message, kind) => ({
      messageId: message.id,
      conversationId: conv.id,
      section: root.source.section,
      selectedText: root.source.selectedText,
      text: message.text,
      target: {
        kind, rootMessageId: root.id, versionId: kind === "source" ? root.source.id : message.revisionId,
        updatedAt: message.updatedAt,
      },
    });
    const requests = new Map();
    window.notesSearchTest = {
      requests,
      opens: [],
      writes: 0,
      resolveSearch(text, kind) {
        requests.get(text).resolve([kind === "source" ? makeHit(root, kind) : makeHit(earlier, kind)]);
      },
      resolveOpen(index) { this.opens[index].resolve(conv); },
    };
    window.__TAURI_INTERNALS__ = {
      invoke(command, args) {
        if (command === "message_search") {
          if (args.matchTargets !== true || args.search.editionId !== conv.editionId) {
            throw new Error("Expected target-aware search for the active edition");
          }
          const pending = Promise.withResolvers();
          requests.set(args.search.text, pending);
          return pending.promise;
        }
        if (command === "message_conversation" && args.conversationId === conv.id) {
          const pending = Promise.withResolvers();
          window.notesSearchTest.opens.push(pending);
          return pending.promise;
        }
        window.notesSearchTest.writes += Number(/^message_(reply|create_root|revise)$/.test(command));
        throw new Error(`Unexpected test IPC: ${command}`);
      },
    };
  }, storeKey);
  const requested = text => page.waitForFunction(text => window.notesSearchTest.requests.has(text), text);
  const resolve = (text, kind) => page.evaluate(([text, kind]) =>
    window.notesSearchTest.resolveSearch(text, kind), [text, kind]);
  await search(page).fill(query);
  await requested(query);
  await search(page).fill("单向接收");
  await requested("单向接收");
  await resolve("单向接收", "source");
  await result(page, "单向接收").waitFor();
  await resolve(query, "message");
  assert.equal(await result(page, query).count(), 0, "old result cannot replace new results");

  await search(page).dispatchEvent("compositionstart");
  await search(page).fill("中世纪写本");
  await search(page).dispatchEvent("keydown", { key: "Enter", isComposing: true });
  // Cross the search debounce window; intermediate composition input must not request results.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 170)));
  assert.equal(await page.evaluate(() => window.notesSearchTest.requests.has("中世纪写本")), false);
  assert.equal(await result(page, "单向接收").count(), 1);
  await search(page).dispatchEvent("compositionend");
  await requested("中世纪写本");
  await resolve("中世纪写本", "message");
  const hit = result(page, "中世纪写本");
  await hit.waitFor();
  assert.equal(await page.evaluate(() => window.notesSearchTest.writes), 0);
  assert.equal(await thread(page).count(), 0);

  await hit.click();
  await page.waitForFunction(() => window.notesSearchTest.opens.length === 1);
  await page.evaluate(() => window.__athaHandleBack());
  await panel(page).waitFor({ state: "hidden" });
  await page.evaluate(() => window.notesSearchTest.resolveOpen(0));
  assert.equal(await thread(page).count(), 0, "a read that resolves after Back cannot open a thread");
  await page.keyboard.press("n");
  await hit.waitFor();
  assert.equal(await search(page).inputValue(), "中世纪写本");
  await page.evaluate(() => { delete window.__TAURI_INTERNALS__; });
}

async function staleTargetCases(page) {
  await openNotes(page);
  async function changeOldReply(deleted) {
    await page.evaluate(({ storeKey, deleted }) => {
      const store = JSON.parse(localStorage.getItem(storeKey));
      const old = store.conversations[0].messages[1];
      old.revisionId += "-new";
      old.text += "已重新核对。";
      old.contentJson = "";
      old.deleted = deleted;
      if (deleted) old.kind = "deleted";
      localStorage.setItem(storeKey, JSON.stringify(store));
    }, { storeKey, deleted });
  }
  await search(page).fill(query);
  await result(page, query).waitFor();
  await changeOldReply(false);
  const status = panel(page).getByText("这条结果已变更，请查看更新后的结果。");
  await result(page, query).click();
  await status.waitFor();
  assert.equal(await thread(page).count(), 0, "an old revision cannot select a different body");
  const fresh = result(page, "已重新核对");
  await fresh.waitFor();
  await fresh.click();
  await assertLanded(page, reply, "已重新核对");
  await page.keyboard.press("Escape");
  await thread(page).waitFor({ state: "hidden" });
  await changeOldReply(true);
  await fresh.click();
  await status.waitFor();
  await panel(page).getByText(`没有找到「${query}」`).waitFor();
  assert.equal(await thread(page).count(), 0, "a tombstone cannot fall back to the conversation root");
}

try {
  await mkdir(captures, { recursive: true });
  const desktop = { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" };
  const phone = { viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" };
  for (const [run, options] of [
    [cappedRootCases, desktop], [wideCases, desktop], [narrowCases, phone], [raceAndImeCases, desktop],
    [staleTargetCases, desktop],
  ]) {
    const page = await browser.newPage(options);
    page.setDefaultTimeout(6000);
    try {
      await run(page);
      console.log(`PASS ${run.name}`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
