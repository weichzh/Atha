import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { buildDemoMessageSeed } from "../src/lib/data/demo-seed.ts";

const editionId = "a".repeat(64);
const rootId = "1".repeat(32);
const replyId = "2".repeat(32);
const missingId = "3".repeat(32);
const title = "潮间带观测手记";
const author = "林北岸";
const missingTitle = "旧版航海手记";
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
    const { editionId, rootId, replyId, missingId, title, author, missingTitle, query,
      selectedText, replyText, missingText, sampleCapture } = fixture;
    const root = {
      messageId: rootId, rootMessageId: rootId, conversationId: "4".repeat(32), editionId, title,
      authors: [author], section: "ch1", canonicalLocator: "{}", selectedText, text: "", updatedAt: 1_700_000_000_000,
    };
    const reply = { ...root, messageId: replyId, text: replyText, updatedAt: root.updatedAt + 60000 };
    const missing = {
      ...root, messageId: missingId, rootMessageId: missingId, conversationId: "5".repeat(32),
      editionId: "b".repeat(64), title: missingTitle, authors: [], text: missingText, updatedAt: reply.updatedAt + 60000,
    };
    const capture = (hit, text, current = true) => ({
      ...sampleCapture, current, source: { ...sampleCapture.source, id: hit.messageId + String(current) },
      snapshot: { ...sampleCapture.snapshot, fragmentHtml: `<p>${text}</p>`, resources: [] },
    });
    const calls = { queries: [], copies: [], opens: [], pending: {}, failCopy: false, failSearch: true };
    window.memoryFixture = calls;
    window.AthaSystemBars = { onmessage: null, postMessage() {} };
    localStorage.setItem("atha.reader.statistics.v1", JSON.stringify({
      schema: 1, days: [{ date: "2026-08-13", durationMs: 90000 }],
      books: [{ contentVersion: editionId, durationMs: 90000, lastReadDate: "2026-08-13" }],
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
            id: editionId, title, authors: [], prepared: true, hasCover: false, hasCustomCover: false, importedAt: 0,
          }, {
            id: "c".repeat(64), title: missingTitle, authors: [], prepared: true, hasCover: false, hasCustomCover: false, importedAt: 0,
          }];
          case "pending_library_book_deletions": return [];
          case "plugin:event|listen": return 1;
          case "open_library_book":
            calls.opens.push(args.id);
            throw new Error("Invalid fixture targets must not reach book launch");
          case "reading_memory_search": {
            calls.queries.push(args);
            if (args.query === "迟到请求") {
              return new Promise(resolve => { calls.pending.search = () => resolve([root]); });
            }
            if (args.query === "" || args.query === " ") {
              if (args.filter === "annotation") return [root];
              if (args.filter === "conversation") return [missing, reply];
              return [missing, reply, root];
            }
            if (args.query === query) {
              if (calls.failSearch) {
                calls.failSearch = false;
                throw "fixture-search-failed";
              }
              if (args.filter === "annotation") return [];
              return args.sort === "recent" ? [missing, reply] : [reply, missing];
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
  }, { editionId, rootId, replyId, missingId, title, author, missingTitle, query, selectedText, replyText, missingText, sampleCapture });

  const tab = name => page.getByRole("tab", { name, exact: true });
  const memory = page.getByRole("main", { name: "记忆" });
  const search = memory.getByRole("searchbox");
  const sort = memory.getByRole("combobox", { name: "记忆排序" });
  const ids = () => memory.locator(".hit-row").evaluateAll(rows => rows.map(row => row.dataset.messageId));
  const row = id => memory.locator(`[data-message-id="${id}"]`);
  const entry = id => row(id).getByRole("button", { name: /^查看记忆/ });
  const snapshot = page.getByRole("dialog", { name: "原文历史快照" });
  const details = title => page.getByRole("dialog", { name: title, exact: true });
  const more = dialog => dialog.getByRole("button", { name: "更多操作" });
  const menuItem = page.getByRole("menuitem", { name: "历史快照" });
  const back = () => page.evaluate(() => window.__athaHandleBack());
  const shouldFocus = locator => locator.evaluate(el => el === document.activeElement);
  const ready = () => page.locator('.memory-hits[aria-busy="false"]').waitFor();
  const filter = name => memory.getByRole("group", { name: "记忆筛选" }).getByRole("button", { name });
  const take = name => page.screenshot({ path: join(evidenceDir, `${name}.png`), animations: "disabled" });
  const nav = page.getByRole("navigation", { name: "主导航" });
  const select = () => memory.getByRole("button", { name: "选择记忆" }).click();
  const finish = () => memory.getByRole("button", { name: "退出选择" }).click();
  const copy = memory.getByRole("button", { name: "复制所选" });
  try {
    await page.goto(url);
    for (const width of [320, 360, 390, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      const shelf = page.getByRole("main", { name: "书架" });
      const measure = async (scope, toggle) => {
        const [heading, input, control] = await Promise.all([
          scope.getByRole("heading", { level: 1 }).boundingBox(),
          scope.getByRole("searchbox").boundingBox(),
          scope.locator(toggle).boundingBox(),
        ]);
        return { left: heading.x, headingY: heading.y, headingHeight: heading.height,
          searchX: input.x, searchY: input.y, searchHeight: input.height,
          controlY: control.y, controlHeight: control.height, controlRight: control.x + control.width };
      };
      const baseline = await measure(shelf, ".select-trigger");
      await tab("记忆").click();
      await ready();
      assert.deepEqual(await measure(memory, ".select-trigger"), baseline, `${width}px matches shelf toolbar`);
      assert.ok(await search.evaluate(el => [el, el.closest(".search-pill")].every(node =>
        getComputedStyle(node).borderTopWidth === "0px" && getComputedStyle(node).boxShadow === "none")));
      const refine = memory.locator(".refine-bar");
      const before = await refine.boundingBox();
      await select();
      await copy.waitFor();
      assert.deepEqual(await refine.boundingBox(), before, `${width}px selection must not move filters`);
      assert.ok(await memory.locator('input[type="search"]').evaluate(el => {
        el.focus();
        return el.closest(".search-field")?.inert && document.activeElement !== el;
      }), "collapsed search is inert");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await finish();
      if (width === 320) {
        await entry(replyId).evaluate(el => el.scrollIntoView({ block: "center" }));
        const beforeScroll = await page.evaluate(() => window.scrollY);
        assert.ok(beforeScroll > 0, "the list is actually scrolled before opening the drawer");
        await entry(replyId).tap();
        const dialog = details(title);
        await dialog.getByRole("heading", { name: "回复" }).waitFor();
        assert.ok(await dialog.getByText(replyText, { exact: true }).isVisible());
        assert.ok(await dialog.evaluate(el => {
          const box = el.getBoundingClientRect();
          return box.width === innerWidth && box.top >= 0 && box.bottom === innerHeight &&
            el.scrollWidth <= el.clientWidth;
        }));
        await take("320-entry");
        assert.equal(await back(), true);
        await dialog.waitFor({ state: "hidden" });
        await page.waitForFunction(() => document.activeElement?.matches(".hit-open"));
        assert.ok(await shouldFocus(entry(replyId)));
        assert.equal(await page.evaluate(() => window.scrollY), beforeScroll);
      }
      await tab("书架").click();
    }

    await tab("记忆").click();
    await ready();
    assert.equal(await sort.inputValue(), "recent");
    assert.deepEqual(await ids(), [missingId, replyId, rootId]);
    assert.ok(await memory.getByRole("region", { name: "最近阅读" }).getByRole("button", { name: new RegExp(title) }).isVisible());
    const detailed = memory.getByRole("button", { name: "切换到简约视图" });
    assert.equal(await detailed.getAttribute("data-view"), "detailed");
    assert.equal(await memory.locator(".hit-row button").count(), 3, "only the entry itself is actionable");
    assert.equal(await memory.locator(".hit-row").getByRole("button", { name: /历史快照|跳回原书/ }).count(), 0);
    assert.equal(await row(rootId).locator(".hit-note").count(), 0, "an annotation has no invented text");
    assert.equal(await row(replyId).locator(".hit-quote").textContent(), selectedText);
    assert.equal(await row(replyId).locator(".hit-note").textContent(), replyText);
    assert.equal(await row(replyId).locator(".hit-authors").textContent(), author);
    assert.ok(await row(replyId).locator("time").isVisible());
    await take("1440-detailed");
    await entry(replyId).focus();
    await page.keyboard.press("Enter");
    const wideDetail = details(title);
    await wideDetail.waitFor();
    assert.ok(await wideDetail.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.width < innerWidth && Math.abs((box.left + box.right) / 2 - innerWidth / 2) <= 1;
    }));
    await take("1440-entry");
    await page.keyboard.press("Escape");
    await wideDetail.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.matches(".hit-open"));
    assert.ok(await shouldFocus(entry(replyId)));
    await detailed.click();
    const compact = memory.getByRole("button", { name: "切换到详细视图" });
    assert.equal(await compact.getAttribute("data-view"), "compact");
    assert.equal(await memory.locator(".hit-row .hit-note, .hit-row .hit-quote, .hit-row .hit-authors, .hit-row time").count(), 0);
    assert.equal(await memory.locator(".hit-row .hit-snippet").count(), 3);
    await take("1440-compact");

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
    await sort.selectOption("recent");
    await ready();
    assert.deepEqual(await ids(), [missingId, replyId]);
    await filter("标注").click();
    await memory.getByText("没有符合条件的记忆。").waitFor();
    await memory.getByRole("button", { name: "清空搜索" }).click();
    await ready();
    assert.deepEqual(await ids(), [rootId]);
    await filter("全部").click();
    await ready();

    await page.setViewportSize({ width: 320, height: 640 });
    await select();
    await row(replyId).locator(".hit-snippet").tap();
    assert.ok(await row(replyId).getByRole("checkbox").isChecked());
    assert.equal(await page.getByRole("dialog").count(), 0, "selecting a card never opens it");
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
    const searchResult = entry(replyId);
    await searchResult.focus();
    await page.keyboard.press("Space");
    await details(title).waitFor();
    await details(title).getByRole("button", { name: "关闭条目详情" }).click();
    await details(title).waitFor({ state: "hidden" });
    assert.equal(await search.inputValue(), query);
    assert.equal(await sort.inputValue(), "recent");
    assert.deepEqual(await ids(), [missingId, replyId]);

    await memory.getByRole("button", { name: "清空搜索" }).click();
    await ready();
    // The filtered list and its focus are restored after visiting a snapshot.
    await compact.click();
    await filter("标注").click();
    await ready();
    const root = details(title);
    await entry(rootId).click();
    await root.waitFor();
    assert.equal(await root.getByRole("heading", { name: "笔记" }).count(), 0);
    await root.getByRole("button", { name: /跳回原书/ }).click();
    await root.getByText(/无法跳回原文/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.memoryFixture.opens), []);

    await more(root).focus();
    await page.keyboard.press("ArrowDown");
    await menuItem.waitFor();
    await page.keyboard.press("Escape");
    await menuItem.waitFor({ state: "hidden" });
    assert.ok(await root.isVisible(), "Escape closes the menu before the detail");
    assert.ok(await shouldFocus(more(root)));
    await page.keyboard.press("Enter");
    await menuItem.waitFor();
    await page.keyboard.press("Enter");
    await snapshot.getByText("正在读取存档快照…").waitFor();
    await page.keyboard.press("Escape");
    await root.waitFor();
    assert.ok(await shouldFocus(more(root)));
    assert.equal(await back(), true);
    await root.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.matches(".hit-open"));
    assert.ok(await shouldFocus(entry(rootId)));
    assert.equal(await filter("标注").getAttribute("aria-pressed"), "true");
    await filter("全部").click();
    await ready();

    await entry(missingId).click();
    const missing = details(missingTitle);
    assert.equal(await missing.getByRole("button", { name: /跳回原书/ }).count(), 0);
    assert.ok(await missing.getByText(selectedText, { exact: true }).isVisible());
    assert.ok(await missing.getByText("原书不在书架").isVisible());
    await take("390-missing-entry");
    await more(missing).click();
    await menuItem.click();
    await snapshot.getByText("这是缺书的当前快照").waitFor();
    await snapshot.getByText("这是缺书的历史快照").waitFor();
    await page.evaluate(async () => {
      window.memoryFixture.pending.snapshot();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await snapshot.getByText("这条旧请求应被忽略").count(), 0);
    assert.equal(await snapshot.getByText(missingTitle, { exact: true }).count(), 1);
    assert.ok(await snapshot.getByText("这是缺书的历史快照").evaluate(el =>
      el.getRootNode() instanceof ShadowRoot && el.getRootNode().host.parentElement.matches(".snapshot-shadow-host")));
    await take("390-missing-snapshot");
    assert.equal(await back(), true);
    await missing.waitFor();
    assert.ok(await shouldFocus(more(missing)));
    await missing.getByRole("button", { name: "关闭条目详情" }).click();
    await missing.waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

export async function verifyMemorySnapshotImage(page) {
  // Restore an archived inline image from bytes, not from the current book or a remote URL.
  await page.evaluate(() => {
    const key = "atha.demo.messages.v1";
    const store = JSON.parse(localStorage.getItem(key));
    const bytes = Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), c => c.charCodeAt(0));
    for (const entries of Object.values(store.captures)) {
      for (const capture of entries) {
        capture.snapshot.fragmentHtml += '<img src="Images/archived.gif" alt="历史图像">';
        capture.snapshot.resources.push({
          path: "Images/archived.gif", mediaType: "image/gif", contentHash: "a".repeat(64),
          bytes, byteLength: bytes.length,
        });
      }
    }
    localStorage.setItem(key, JSON.stringify(store));
  });
  await page.locator(".hit-open").first().click();
  await page.getByRole("dialog").getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "历史快照" }).click();
  const archivedImage = page.locator(".snapshot-shadow-host img[alt='历史图像']").first();
  await archivedImage.waitFor();
  assert.ok(await archivedImage.evaluate(async (image) => {
    await image.decode();
    return image.naturalWidth === 1 && image.src.startsWith("blob:");
  }));
  await page.getByRole("button", { name: "返回条目详情" }).click();
  await page.getByRole("button", { name: "关闭条目详情" }).click();
}

async function verifyBrowserClipboardAndRecent(browser, url, evidenceDir) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(url).origin });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  try {
    await page.goto(url);
    await page.getByRole("tab", { name: "记忆" }).click();
    const memory = page.getByRole("main", { name: "记忆" });
    await memory.locator(".hit-row").first().waitFor();
    const recent = memory.getByRole("region", { name: "最近阅读" }).getByRole("button").first();
    await page.screenshot({ path: join(evidenceDir, "390-demo-detailed.png"), animations: "disabled" });
    await recent.click();
    await page.locator(".reader-root[data-screen-ready=true]").waitFor();
    assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
    await recent.waitFor();
    const first = memory.locator(".hit-row").first();
    const expected = (await first.locator(".hit-book, .hit-quote, .hit-note").allTextContents()).join("\n");
    await memory.getByRole("button", { name: "选择记忆" }).click();
    await first.getByRole("checkbox").check();
    await memory.getByRole("button", { name: "复制所选" }).click();
    await memory.getByText("已复制 1 条", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected);
    await memory.getByRole("button", { name: "退出选择" }).click();
    await verifyMemorySnapshotImage(page);
  } finally {
    await context.close();
  }
}

export async function verifyMemoryPage(browser, url, evidenceDir) {
  await mkdir(evidenceDir, { recursive: true });
  await verifyAndroidMemory(browser, url, evidenceDir);
  await verifyBrowserClipboardAndRecent(browser, url, evidenceDir);
}
