import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { buildDemoMessageSeed } from "../src/lib/data/demo-seed.ts";

const editionId = "a".repeat(64);
const rootId = "1".repeat(32);
const replyId = "2".repeat(32);
const missingId = "3".repeat(32);
const title = "潮间带观测手记";
const missingTitle = title; // Same metadata cannot stand in for the missing Edition.
const query = "潮汐线";
const selectedText = "涨潮时，北岸的石阶仍然露出水面。";
const replyText = "北岸的风向与湿度观察。".repeat(18) + "潮汐线每日让水位一日两次越过台阶，需再测一次。";
const missingText = "潮汐线旧稿：渡口更靠北。";

async function verifyAndroidMemory(browser, url, evidenceDir) {
  const page = await browser.newPage({
    viewport: { width: 320, height: 640 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
    userAgent: "Atha Android browser test",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const [sampleCapture] = Object.values(buildDemoMessageSeed().captures)[0];
  await page.addInitScript((fixture) => {
    const { editionId, rootId, replyId, missingId, title, missingTitle, query,
      selectedText, replyText, missingText, sampleCapture } = fixture;
    const root = {
      messageId: rootId, rootMessageId: rootId, conversationId: "4".repeat(32), editionId, title,
      authors: [], section: "ch1", canonicalLocator: "{}", selectedText, text: "", updatedAt: 1_700_000_000_000,
    };
    const reply = { ...root, messageId: replyId, text: replyText, updatedAt: root.updatedAt + 60000 };
    const missing = {
      ...root, messageId: missingId, rootMessageId: missingId, conversationId: "5".repeat(32),
      editionId: "b".repeat(64), title: missingTitle, text: missingText, updatedAt: reply.updatedAt + 60000,
    };
    const capture = (hit, text, current = true) => ({
      ...sampleCapture, current, source: { ...sampleCapture.source, id: hit.messageId + String(current) },
      snapshot: { ...sampleCapture.snapshot, fragmentHtml: `<p>${text}</p>`, resources: [] },
    });
    const extraBooks = Array.from({ length: 14 }, (_, i) => ({
      id: (48 + i).toString(16).repeat(32),
      title: i === 13 ? "未读的远洋手册" : `公共书目 ${i + 1}`,
      authors: [i === 13 ? "远洋作者" : "样本作者"],
      tags: ["不能用标签挑书"],
      prepared: true, hasCover: false, hasCustomCover: false, importedAt: i + 1,
    }));
    const calls = { queries: [], copies: [], pending: {}, failCopy: false, failSearch: true, registration: "first" };
    window.memoryFixture = calls;
    window.AthaSystemBars = { onmessage: null, postMessage() {} };
    localStorage.setItem("atha.reader.statistics.v1", JSON.stringify({
      schema: 1, days: [{ date: "2026-08-13", durationMs: 90000 }],
      books: [
        { contentVersion: editionId, durationMs: 90000, lastReadDate: "2026-08-13" },
        ...extraBooks.slice(0, 13).map(({ id }, i) => ({
          contentVersion: id, durationMs: 1, lastReadDate: `2026-08-${String(i + 1).padStart(2, "0")}`,
        })),
      ],
    }));
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: () => 1,
      unregisterCallback() {},
      async invoke(command, args) {
        switch (command) {
          case "list_library_shelf": {
            const books = await this.invoke("list_library_books");
            return { books, grouping: { groups: [], members: [] } };
          }
          case "list_library_books": return [{
            id: editionId, title, authors: ["实录作者"], prepared: true, hasCover: false, hasCustomCover: false,
            importedAt: 0, registration: calls.registration,
          }, ...extraBooks];
          case "pending_library_book_deletions": return [];
          case "plugin:event|listen": return 1;
          case "reading_memory_search": {
            calls.queries.push(args);
            const scoped = (hits) => args.editionId ? hits.filter(hit => hit.editionId === args.editionId) : hits;
            if (calls.holdScope && args.editionId) {
              return new Promise(resolve => { calls.pending.scope = () => resolve(scoped([reply])); });
            }
            if (args.query === "迟到请求") {
              return new Promise(resolve => { calls.pending.search = () => resolve([root]); });
            }
            if (args.query === "" || args.query === " ") {
              if (args.filter === "annotation") return scoped([root]);
              if (args.filter === "conversation") return scoped([missing, reply]);
              return scoped([missing, reply, root]);
            }
            if (args.query === query) {
              if (calls.failSearch) {
                calls.failSearch = false;
                throw "fixture-search-failed";
              }
              if (args.filter === "annotation") return [];
              return scoped(args.sort === "recent" ? [missing, reply] : [reply, missing]);
            }
            return [];
          }
          case "reading_memory_source_captures":
            if (args.rootMessageId === rootId) {
              return new Promise(resolve => {
                calls.pending.snapshot = () => resolve([capture(root, "这条旧请求应被忽略")]);
              });
            }
            return [capture(missing, "这是缺书的当前快照"), capture(missing, "这是缺书的历史快照", false)];
          case "plugin:clipboard-manager|write_text":
            calls.copies.push(args.text);
            if (calls.holdCopy) {
              return new Promise(resolve => { calls.pending.copy = () => resolve(null); });
            }
            if (calls.failCopy) throw "fixture-clipboard-failed";
            return null;
          case "plugin:clipboard-manager|read_text":
            throw new Error("Memory must not read the clipboard");
          default: return null;
        }
      },
    };
  }, { editionId, rootId, replyId, missingId, title, missingTitle, query, selectedText, replyText, missingText, sampleCapture });

  const tab = name => page.getByRole("tab", { name, exact: true });
  const memory = page.getByRole("main", { name: "记忆" });
  const search = memory.getByRole("searchbox");
  const sort = memory.getByRole("combobox", { name: "记忆排序" });
  const ids = () => memory.locator(".hit-row").evaluateAll(rows => rows.map(row => row.dataset.messageId));
  const row = id => memory.locator(`[data-message-id="${id}"]`);
  const ready = () => page.locator('.memory-hits[aria-busy="false"]').waitFor();
  const filter = name => memory.getByRole("group", { name: "记忆筛选" }).getByRole("button", { name });
  const take = name => page.screenshot({ path: join(evidenceDir, `${name}.png`), animations: "disabled" });
  const nav = page.getByRole("navigation", { name: "主导航" });
  const select = () => memory.getByRole("button", { name: "选择记忆" }).click();
  const finish = () => memory.getByRole("button", { name: "退出选择" }).click();
  const copy = memory.getByRole("button", { name: "复制所选" });
  const picker = memory.getByRole("button", { name: /^挑书/ });
  const pickerPanel = page.getByRole("dialog", { name: "挑书", exact: true });
  const bookSearch = pickerPanel.getByRole("searchbox", { name: "查找书名或作者" });
  const bookSort = pickerPanel.getByRole("combobox", { name: "挑书排序" });
  const draft = (name) => pickerPanel.getByRole("radio", { name }).locator("..").click();
  const confirm = () => pickerPanel.getByRole("button", { name: "确认", exact: true }).click();
  const cancel = () => pickerPanel.getByRole("button", { name: "取消" }).click();
  const pickerClosed = async () => {
    await pickerPanel.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.classList.contains("memory-picker-trigger"));
  };
  try {
    await page.goto(url);
    for (const width of [320, 360, 390, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      await tab("记忆").click();
      await ready();
      await page.evaluate(() => window.scrollTo(0, 0));
      const heading = memory.getByRole("heading", { level: 1, name: "记忆" });
      assert.equal(await heading.evaluate(el => getComputedStyle(el).clipPath), "inset(50%)");
      const view = memory.getByRole("button", { name: "切换到简约视图" });
      const choose = memory.getByRole("button", { name: "选择记忆" });
      const rowOne = await memory.locator(".find-bar").boundingBox();
      let right = 0;
      for (const control of [search, view, choose]) {
        const box = await control.boundingBox();
        assert.equal(box.y, rowOne.y);
        assert.equal(box.height, 44);
        assert.ok(box.width >= 44 && box.x >= right && box.x + box.width <= width);
        right = box.x + box.width;
      }
      assert.ok(await search.evaluate(el => [el, el.closest(".search-pill")].every(node =>
        getComputedStyle(node).borderTopWidth === "0px" && getComputedStyle(node).boxShadow === "none")));
      const refine = memory.locator(".refine-bar");
      const before = await refine.boundingBox();
      assert.equal(before.y - rowOne.y, 50, `${width}px toolbar uses the shelf's 6px gap`);
      assert.equal(before.height, 44);
      assert.equal(await refine.evaluate(el => getComputedStyle(el).borderBottomWidth), "0px");
      const categories = await memory.getByRole("group", { name: "记忆筛选" }).getByRole("button").all();
      right = 0;
      for (const control of [...categories, picker, sort]) {
        const box = await control.boundingBox();
        assert.equal(box.y, before.y);
        assert.equal(box.height, 44);
        assert.ok(box.width >= 44 && box.x >= right && box.x + box.width <= width);
        right = box.x + box.width;
      }
      assert.equal(await sort.isDisabled(), true);
      if (width !== 390) await take(`${width}-root-memory`);
      await select();
      await copy.waitFor();
      assert.deepEqual(await refine.boundingBox(), before, `${width}px selection must not move filters`);
      assert.ok(await memory.locator('input[type="search"]').evaluate(el => {
        el.focus();
        return el.closest(".search-field")?.inert && document.activeElement !== el;
      }), "collapsed search is inert");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await finish();
      if (width !== 360) {
        assert.equal(await memory.getByRole("heading", { name: "最近翻阅" }).count(), 0);
        const trigger = await picker.boundingBox();
        assert.ok(trigger.width >= 44 && trigger.height >= 44 && trigger.x + trigger.width <= width);
        const queryCount = await page.evaluate(() => window.memoryFixture.queries.length);
        if (width === 1440) {
          await picker.focus();
          await page.keyboard.press("Enter");
          await pickerPanel.waitFor();
          await page.keyboard.press("Tab");
          assert.ok(await bookSearch.evaluate(el => el === document.activeElement));
        } else {
          await picker.tap();
          await pickerPanel.waitFor();
        }
        const panel = await pickerPanel.boundingBox();
        assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= width && panel.height > 0);
        if (width < 500) assert.equal(panel.y, 0, "on phones the sheet drops from the top");
        assert.equal(await bookSort.inputValue(), "lastRead");
        const radios = pickerPanel.getByRole("radio");
        assert.equal(await radios.count(), 16, "includes older history and unread books, without the recent shelf cap");
        assert.match(await radios.nth(1).locator("..").textContent(), new RegExp(title));
        assert.match(await radios.nth(15).locator("..").textContent(), /未读的远洋手册/);
        await take(`${width}-book-picker`);
        await bookSearch.fill("远洋作者");
        assert.equal(await radios.count(), 2);
        await draft(/未读的远洋手册/);
        if (width === 1440) await page.keyboard.press("Escape");
        else if (width === 390) assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
        else await cancel();
        await pickerClosed();
        assert.equal(await search.inputValue(), "");
        assert.equal(await page.evaluate(() => window.memoryFixture.queries.length), queryCount);
      }
      await tab("书架").click();
    }

    await tab("记忆").click();
    await ready();
    assert.equal(await sort.inputValue(), "recent");
    assert.deepEqual(await ids(), [missingId, replyId, rootId]);
    const detailed = memory.getByRole("button", { name: "切换到简约视图" });
    assert.equal(await detailed.getAttribute("data-view"), "detailed");
    await take("1440-detailed");
    await detailed.click();
    const compact = memory.getByRole("button", { name: "切换到详细视图" });
    assert.equal(await compact.getAttribute("data-view"), "compact");
    assert.equal(await row(replyId).locator(".hit-note").count(), 0);
    assert.ok(await row(replyId).locator("time").isVisible());

    // One input burst should run only its final query; the issued request may still complete late.
    await search.evaluate(el => {
      el.value = "不应发出";
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
      el.value = "迟到请求";
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    await page.waitForFunction(() => window.memoryFixture.pending.search);
    assert.ok(await page.evaluate(() => !window.memoryFixture.queries.some(args => args.query === "不应发出")));
    await search.fill("短词");
    await ready();
    assert.equal(await sort.inputValue(), "recent");
    assert.ok(await sort.isDisabled(), "LIKE results have no FTS rank");
    await search.fill(query);
    await memory.getByText("暂时无法读取记忆。", { exact: true }).waitFor();
    await memory.getByRole("button", { name: "重试" }).click();
    await ready();
    assert.equal(await sort.inputValue(), "relevance");
    assert.deepEqual(await ids(), [replyId, missingId]);
    await page.evaluate(() => window.memoryFixture.pending.search());
    assert.deepEqual(await ids(), [replyId, missingId], "a stale search may not replace the current result");
    assert.match(await row(replyId).locator(".hit-snippet").textContent(), /潮汐线/);
    await sort.focus();
    await page.keyboard.press("Home");
    await ready();
    assert.equal(await sort.inputValue(), "recent");
    assert.deepEqual(await ids(), [missingId, replyId]);
    await filter("对话").click();
    await ready();
    await picker.click();
    await bookSort.selectOption("added");
    assert.match(await pickerPanel.getByRole("radio").nth(1).locator("..").textContent(), /未读的远洋手册/);
    await pickerPanel.getByRole("button", { name: /^反转挑书排序/ }).click();
    assert.match(await pickerPanel.getByRole("radio").nth(1).locator("..").textContent(), new RegExp(title));
    assert.deepEqual(await bookSort.locator("option").allTextContents(), ["最近阅读", "书名", "作者", "进度", "最近添加"]);
    await bookSearch.fill("不能用标签挑书");
    await pickerPanel.getByText("没有找到符合条件的书。").waitFor();
    await bookSearch.fill("实录作者");
    await draft(/潮间带观测手记/);
    await page.evaluate(() => { window.memoryFixture.registration = "replaced"; });
    await confirm();
    await pickerPanel.getByRole("alert").getByText("这本书已从书架变更，请重新选择。").waitFor();
    assert.ok(await pickerPanel.getByRole("button", { name: "确认", exact: true }).isDisabled());
    assert.deepEqual(await ids(), [missingId, replyId]);
    await draft(/潮间带观测手记/);
    await confirm();
    await pickerClosed();
    await ready();
    assert.deepEqual(await ids(), [replyId], "choose the live Edition, not the missing same-title hit");
    assert.equal(await search.inputValue(), query);
    assert.equal(await sort.inputValue(), "recent");
    assert.equal(await filter("对话").getAttribute("aria-pressed"), "true");
    assert.deepEqual(await page.evaluate(() => window.memoryFixture.queries.at(-1)),
      { query, filter: "conversation", sort: "recent", editionId });
    await select();
    await memory.getByRole("button", { name: "全选", exact: true }).click();
    await memory.getByText("已选 1 条", { exact: true }).waitFor();
    await page.evaluate(() => { window.memoryFixture.holdScope = true; });
    await sort.selectOption("relevance");
    await page.waitForFunction(() => window.memoryFixture.pending.scope);
    await picker.click();
    await draft("全部书籍");
    await confirm();
    await pickerClosed();
    await ready();
    await page.evaluate(() => window.memoryFixture.pending.scope());
    assert.deepEqual(await ids(), [replyId, missingId], "a pending Edition search cannot replace the current scope");
    assert.equal(await row(missingId).getByRole("checkbox").isChecked(), false);
    await finish();
    await sort.selectOption("recent");
    await ready();
    await filter("标注").click();
    await memory.getByText("没有符合条件的记忆。").waitFor();
    await memory.getByRole("button", { name: "清空搜索" }).click();
    await ready();
    assert.deepEqual(await ids(), [rootId]);
    await filter("全部").click();
    await ready();

    await page.setViewportSize({ width: 320, height: 640 });
    await select();
    await row(replyId).getByRole("checkbox").check();
    assert.equal(await row(rootId).getByRole("checkbox").isChecked(), false, "reply and root have independent identities");
    await memory.getByRole("button", { name: "全选", exact: true }).click();
    await memory.getByText("已选 3 条", { exact: true }).waitFor();
    await filter("对话").click();
    await ready();
    await memory.getByText("已选 2 条", { exact: true }).waitFor();
    await filter("全部").click();
    await ready();
    assert.equal(await row(rootId).getByRole("checkbox").isChecked(), false);
    await page.evaluate(() => { window.memoryFixture.failCopy = true; });
    await copy.click();
    await memory.getByText("复制失败，请重试。", { exact: true }).waitFor();
    await memory.getByText("已选 2 条", { exact: true }).waitFor();
    await take("320-compact-selection");
    await page.evaluate(() => { window.memoryFixture.failCopy = false; });
    await copy.click();
    await memory.getByText("已复制 2 条", { exact: true }).waitFor();
    const expectedCopy = `${missingTitle}\n${selectedText}\n${missingText}\n\n${title}\n${selectedText}\n${replyText}`;
    assert.deepEqual(await page.evaluate(() => window.memoryFixture.copies), [expectedCopy, expectedCopy]);

    await page.evaluate(() => { window.memoryFixture.holdCopy = true; });
    await copy.click();
    await page.waitForFunction(() => window.memoryFixture.pending.copy);
    await filter("标注").click();
    await ready();
    await page.evaluate(() => window.memoryFixture.pending.copy());
    await row(rootId).locator('input[type="checkbox"]:enabled').waitFor();
    assert.equal(await memory.locator(".copy-feedback").textContent(), "", "late clipboard feedback belongs to the old filter");
    assert.equal(await page.evaluate(() => window.memoryFixture.copies.at(-1)), expectedCopy, "the issued write keeps its original selection");
    await page.evaluate(() => { window.memoryFixture.holdCopy = false; });
    await filter("全部").click();
    await ready();
    await row(replyId).getByRole("checkbox").check();
    await row(missingId).getByRole("checkbox").check();

    const host = { top: 16, right: 0, left: 0, bottom: 20, hostWidth: 320, hostHeight: 640, imeVisible: false };
    const send = msg => page.evaluate(geometry => window.AthaSystemBars.onmessage({ data: JSON.stringify(geometry) }), msg);
    await send(host);
    await memory.getByRole("button", { name: "展开搜索" }).tap();
    await page.waitForFunction(() => document.activeElement?.matches('.memory-shell input[type="search"]'));
    await page.setViewportSize({ width: 320, height: 420 });
    await send({ ...host, bottom: 0, imeVisible: true });
    await nav.waitFor({ state: "hidden" });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: query, selectionStart: query.length, selectionEnd: query.length });
    await cdp.send("Input.insertText", { text: query });
    await ready();
    assert.equal(await search.inputValue(), query);
    assert.ok(await search.evaluate(el => el === document.activeElement && el.getBoundingClientRect().bottom < innerHeight));
    await take("320-android-ime");
    await send(host);
    assert.equal(await nav.isVisible(), false, "bridge close alone must not expose nav over the shrunken viewport");
    await page.setViewportSize({ width: 320, height: 640 });
    await nav.waitFor();
    assert.equal(await search.inputValue(), query);
    assert.equal(await search.evaluate(el => el === document.activeElement), false);
    await memory.getByRole("button", { name: "收起搜索" }).click();
    await memory.getByText("已选 2 条", { exact: true }).waitFor();
    await finish();
    assert.equal(await search.inputValue(), query);

    await page.setViewportSize({ width: 390, height: 844 });
    await send({ ...host, hostWidth: 390, hostHeight: 844 });
    await memory.getByRole("button", { name: "清空搜索" }).click();
    await ready();
    await row(rootId).getByRole("button", { name: "历史快照" }).click();
    const dialog = page.getByRole("dialog", { name: "原文历史快照" });
    await dialog.getByText("正在读取存档快照…").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await row(rootId).getByRole("button", { name: "历史快照" }).evaluate(el => el === document.activeElement));
    assert.equal(await row(missingId).getByRole("button", { name: "跳回原书" }).count(), 0);
    await row(missingId).getByRole("button", { name: "历史快照" }).click();
    await dialog.getByText("这是缺书的当前快照").waitFor();
    await dialog.getByText("这是缺书的历史快照").waitFor();
    await page.evaluate(() => window.memoryFixture.pending.snapshot());
    assert.equal(await dialog.getByText("这条旧请求应被忽略").count(), 0);
    assert.equal(await dialog.getByText(missingTitle, { exact: true }).count(), 1);
    await take("390-missing-snapshot");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function verifyBrowserClipboardAndReturn(browser, url, evidenceDir) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(url).origin });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  try {
    await page.goto(url);
    await page.getByRole("tab", { name: "记忆" }).click();
    const memory = page.getByRole("main", { name: "记忆" });
    await memory.locator(".hit-row").first().waitFor();
    await page.screenshot({ path: join(evidenceDir, "390-demo-detailed.png"), animations: "disabled" });
    const jump = memory.getByRole("button", { name: "跳回原书" }).first();
    await jump.click();
    await page.locator(".reader-root[data-screen-ready=true]").waitFor();
    await page.locator(".pane-c").getByRole("button", { name: "关闭笔记工作区" }).click();
    assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
    await jump.waitFor();
    const first = memory.locator(".hit-row").first();
    const expected = (await first.locator(".hit-book, .hit-quote, .hit-note").allTextContents()).join("\n");
    await memory.getByRole("button", { name: "选择记忆" }).click();
    await first.getByRole("checkbox").check();
    await memory.getByRole("button", { name: "复制所选" }).click();
    await memory.getByText("已复制 1 条", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected);
  } finally {
    await context.close();
  }
}

export async function verifyMemoryPage(browser, url, evidenceDir) {
  await mkdir(evidenceDir, { recursive: true });
  await verifyAndroidMemory(browser, url, evidenceDir);
  await verifyBrowserClipboardAndReturn(browser, url, evidenceDir);
}
