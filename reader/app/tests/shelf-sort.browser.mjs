import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";
import { seedBrowserShelf, shelfSortSeed, shelfSortSeries } from "./fixtures/shelf-sort.mjs";

import { chooseShelfOrder, shelfOrderItem, shelfOrderMenu, shelfOrderTrigger } from "./fixtures/shelf-toolbar.mjs";

const [a, b, c, d, e] = shelfSortSeed.map(({ title }) => title);
const cards = ".shelf-catalog [data-shelf-open]";
const key = "atha.app.shelf.session.v1";
const labels = ["书名", "作者", "进度", "最近添加"];
const ranges = (page) => page.getByRole("tablist", { name: "藏书范围" });
const range = (page, name) => ranges(page).getByRole("tab", { name, exact: true });
const focused = (control) => control.evaluate((el) => el === document.activeElement);
const query = (page) => page.getByRole("searchbox");
const assertOrder = async (page, expected) => assert.deepEqual(
  await page.locator(cards).evaluateAll((els) => els.map((el) => el.title)), expected,
);
async function assertSort(page, name, direction) {
  const trigger = shelfOrderTrigger(page);
  assert.equal(await trigger.getAttribute("aria-label"), `排序：${name} · ${direction}`);
  assert.equal(await trigger.locator(".sort-field").innerText(), name);
  assert.equal(await trigger.locator(".sort-direction").innerText(), direction);
}

async function assertRange(page, name) {
  const tab = range(page, name);
  assert.equal(await tab.getAttribute("aria-selected"), "true");
  assert.equal(await ranges(page).getByRole("tab").evaluateAll(tabs => tabs.filter(tab => tab.tabIndex === 0).length), 1);
  const panel = page.getByRole("tabpanel", { name, exact: true });
  assert.equal(await panel.getAttribute("id"), await tab.getAttribute("aria-controls"));
  assert.equal(await tab.getAttribute("id"), await panel.getAttribute("aria-labelledby"));
  assert.equal(await page.getByRole("tabpanel").count(), 1);
}

async function assertToolbarsFit(page) {
  const bound = await page.locator(".shelf-header").evaluate((header) => {
    const box = (selector) => header.querySelector(selector).getBoundingClientRect();
    const [tabs, group, search, add, sort, view, select] = [
      ".range-tabs", '[data-slot="input-group"]', ".search-pill .mtrl-text-field", ".import-btn", ".sort-menu-trigger",
      ".shelf-layout-toggle", ".select-trigger",
    ].map(box);
    const mid = (rect) => (rect.top + rect.bottom) / 2;
    return document.documentElement.scrollWidth <= innerWidth &&
      tabs.left >= 0 && tabs.right <= group.left && search.left >= group.left && search.right <= group.right &&
      search.width >= 132 && Math.abs(mid(tabs) - mid(search)) < 1 &&
      search.bottom <= sort.top && sort.right <= add.left && add.right <= view.left && view.right <= select.left &&
      Math.abs(select.right - group.right) < 1 && [add, view, select].every((rect) => Math.abs(mid(sort) - mid(rect)) < 1) &&
      [tabs, search, add, sort, view, select].every((rect) => rect.height >= 44) &&
      header.querySelector(".sort-menu-trigger").scrollWidth <= sort.width;
  });
  assert.ok(bound, "the two rows fit, with non-overlapping tools and a fixed pair on the right");
}

async function exercise(browser, url, width, captures) {
  const page = await browser.newPage({
    viewport: { width, height: 800 },
    reducedMotion: "reduce",
    ...(width < 500 ? { hasTouch: true, userAgent: "Atha Android shelf regression" } : {}),
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.addInitScript(seedBrowserShelf, { entries: shelfSortSeed, series: shelfSortSeries });
    await page.goto(url);
    await page.locator(cards).first().waitFor();
    await assertOrder(page, [a, b, c, d, e]);
    assert.equal(await page.locator(".filter-trigger,.quick-facets,.active-conditions").count(), 0);
    await assertSort(page, "书名", "A–Z");
    await assertRange(page, "全部藏书");
    await assertToolbarsFit(page);
    assert.match(await page.locator("main.library-shell").ariaSnapshot(), /heading "书架"/u);
    assert.ok(await page.getByRole("heading", { name: "书架", exact: true }).evaluate(
      (el) => el.getBoundingClientRect().height === 1,
    ));
    if (width === 360) {
      await page.screenshot({ path: join(captures, "mobile-360.png") });
      await page.setViewportSize({ width: 320, height: 800 });
      await assertToolbarsFit(page);
      const trigger = shelfOrderTrigger(page);
      const menu = shelfOrderMenu(page);
      assert.ok(await trigger.evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return width >= 44 && height >= 44 && el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }));
      await trigger.tap();
      const options = menu.getByRole("menuitemradio");
      await options.first().waitFor();
      assert.deepEqual((await options.allTextContents()).map(text => text.trim()), [...labels, "A–Z", "Z–A"]);
      assert.equal(await shelfOrderItem(page, "书名").getAttribute("aria-checked"), "true");
      assert.equal(await shelfOrderItem(page, "A–Z").getAttribute("aria-checked"), "true");
      assert.equal(await menu.evaluate(el => getComputedStyle(el).outlineStyle), "none");
      await page.screenshot({ path: join(captures, "mobile-320-sort.png") });
      assert.ok(await page.evaluate(() => window.__athaHandleBack()), "system Back closes the compact menu first");
      await menu.waitFor({ state: "hidden" });
      await page.waitForFunction(() => document.activeElement?.matches(".sort-menu-trigger"));
      await range(page, "全部藏书").focus();
      await page.keyboard.press("ArrowRight");
      await assertRange(page, "收藏");
      await assertOrder(page, [a, c]);
      const favorites = range(page, "收藏");
      assert.ok(await focused(favorites));
      assert.ok(await favorites.evaluate((el) => {
        const indicator = el.closest('[role="tablist"]').querySelector(".mtrl-tabs__indicator");
        const tab = el.getBoundingClientRect();
        const mark = indicator.getBoundingClientRect();
        return getComputedStyle(el).outlineStyle === "solid" &&
          mark.height >= 2 && Math.abs(tab.x + tab.width / 2 - mark.x - mark.width / 2) < 2;
      }), "the Material focus outline and selected underline are both visible");
      await page.screenshot({ path: join(captures, "mobile-320-keyboard.png") });
      await page.emulateMedia({ forcedColors: "active" });
      assert.ok(await favorites.evaluate((el) => {
        const style = getComputedStyle(el);
        const inactive = getComputedStyle(el.previousElementSibling);
        const indicator = getComputedStyle(el.closest('[role="tablist"]').querySelector(".mtrl-tabs__indicator"));
        return style.outlineStyle === "solid" && style.forcedColorAdjust === "none" &&
          style.backgroundColor !== inactive.backgroundColor &&
          indicator.backgroundColor === style.backgroundColor;
      }), "forced colors retain the focus cue and selection marker");
      await page.emulateMedia({ forcedColors: "none" });
      await page.keyboard.press("ArrowLeft");
      await assertRange(page, "全部藏书");
      await assertOrder(page, [a, b, c, d, e]);

      for (const control of [query(page), trigger, page.getByRole("button", { name: "导入", exact: true }),
        page.getByRole("button", { name: "清单列表" }), page.getByRole("button", { name: "选择", exact: true })]) {
        await page.keyboard.press("Tab");
        assert.ok(await focused(control), "Tab follows the visual rows");
      }
      for (const control of [page.getByRole("button", { name: "清单列表" }),
        page.getByRole("button", { name: "导入", exact: true }), trigger]) {
        await page.keyboard.press("Shift+Tab");
        assert.ok(await focused(control), "reverse Tab follows the same order");
      }
      await page.keyboard.press("Space");
      await shelfOrderItem(page, "最近添加").press("Enter");
      await menu.waitFor({ state: "hidden" });
      await assertSort(page, "最近添加", "由新到旧");
      await assertToolbarsFit(page);
      await assertOrder(page, [e, d, c, b, a]);
      await trigger.tap();
      await shelfOrderItem(page, "由旧到新").tap();
      await menu.waitFor({ state: "hidden" });
      await assertSort(page, "最近添加", "由旧到新");
      await assertToolbarsFit(page);
      await assertOrder(page, [a, b, c, d, e]);
      await page.setViewportSize({ width, height: 800 });
    }

    await chooseShelfOrder(page, "书名", "Z–A");
    await assertSort(page, "书名", "Z–A");
    await assertOrder(page, [e, d, c, b, a]);
    await page.getByRole("button", { name: "清单列表" }).click();
    for (const [label, forward, reverse, defaultOrder, reverseOrder] of [
      ["作者", "A–Z", "Z–A", [b, d, c, a, e], [a, c, b, d, e]],
      ["最近添加", "由新到旧", "由旧到新", [e, d, c, b, a], [a, b, c, d, e]],
      ["进度", "由高到低", "由低到高", [a, b, d, c, e], [b, d, a, c, e]],
    ]) {
      await chooseShelfOrder(page, label);
      await assertSort(page, label, forward);
      await assertOrder(page, defaultOrder);
      await chooseShelfOrder(page, label, reverse);
      await assertSort(page, label, reverse);
      await assertOrder(page, reverseOrder);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width > 500 && label === "进度") {
        assert.deepEqual(await page.locator(".list-percent").allTextContents(), ["10%", "10%", "80%"]);
        await page.screenshot({ path: join(captures, "desktop-1280.png") });
      }
    }

    // An old session can hide the whole shelf without rendering a single filter control.
    await page.evaluate((key) => sessionStorage.setItem(key, JSON.stringify({
      layout: "list", sort: "title-desc",
      filters: { favorite: true, tags: ["不存在"], subjects: ["旧主题"], status: ["unread"] },
    })), key);
    await page.reload();
    await page.locator(".book-list").waitFor();
    await assertSort(page, "书名", "Z–A");
    await assertOrder(page, [e, d, c, b, a]);
    assert.ok(await page.evaluate((key) => !Object.hasOwn(JSON.parse(sessionStorage.getItem(key)), "filters"), key));
    assert.equal(await page.locator(".search-chip").count(), 0);

    await page.evaluate((key) => sessionStorage.setItem(key, JSON.stringify({
      layout: "list", sort: "recent", query: "Lin", filters: { favorite: true, series: ["旧系列"], authors: ["旧作者"] },
    })), key);
    await page.reload();
    await page.locator(".book-list").waitFor();
    assert.equal(await query(page).inputValue(), "Lin");
    await assertSort(page, "书名", "A–Z");
    await assertOrder(page, [b, c, d]);
    await page.getByRole("heading", { name: "搜索结果" }).waitFor();
    await page.getByRole("button", { name: "搜索：Lin" }).click();
    await assertOrder(page, [a, b, c, d, e]);
    await query(page).fill("Alpha 10");
    await assertOrder(page, [b]);
    for (const term of ["Zhou", "验收标签", "验收系列", "验收主题"]) {
      await query(page).fill(term);
      await assertOrder(page, [a]);
    }
    for (const reversed of [false, true]) {
      await page.evaluate(({ key, reversed, term }) => sessionStorage.setItem(key, JSON.stringify({
        layout: "list", sort: { field: "favorite", reversed }, query: term, filters: { favorite: true },
      })), { key, reversed, term: shelfSortSeries });
      await page.reload();
      await page.locator(".book-list").waitFor();
      await assertRange(page, "全部藏书");
      await assertSort(page, "书名", "A–Z");
      assert.equal(await query(page).inputValue(), shelfSortSeries);
      await assertOrder(page, [a, b, c, d, e]);
    }

    await chooseShelfOrder(page, "进度", "由低到高");
    await assertOrder(page, [b, d, a, c, e]);
    await range(page, "收藏").click();
    await assertRange(page, "收藏");
    await assertSort(page, "进度", "由低到高");
    assert.equal(await query(page).inputValue(), shelfSortSeries);
    await assertOrder(page, [a, c]);
    await query(page).fill("Alpha 10");
    await assertOrder(page, []);
    await range(page, "全部藏书").click();
    await assertOrder(page, [b]);
    await range(page, "收藏").click();
    await page.getByRole("button", { name: "显示全部收藏" }).click();
    await assertOrder(page, [a, c]);
    await query(page).fill(shelfSortSeries);
    await page.waitForFunction((key) => JSON.parse(sessionStorage.getItem(key))?.range === "favorites", key);
    await page.reload();
    await page.locator(".book-list").waitFor();
    await assertRange(page, "收藏");
    await assertSort(page, "进度", "由低到高");
    assert.equal(await query(page).inputValue(), shelfSortSeries);
    await assertOrder(page, [a, c]);

    const waitForReader = () => page.waitForFunction(() => document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
      !document.querySelector(".opening-art, .opening-back"));
    await page.locator(`${cards}[title="${a}"]`).click();
    await waitForReader();
    assert.equal(await page.locator(".reader-route [role=alert]").count(), 0);
    // A saved position changes while the reader is open; the focused book must
    // follow its new position in the favorite results.
    await page.evaluate((id) => {
      const key = `atha.reader.reading.${id}.v1`;
      const fact = JSON.parse(localStorage.getItem(key));
      const { locator } = JSON.parse(localStorage.getItem(`atha.reader.progress.${id.slice(0, 16)}.v1`));
      localStorage.setItem(key, JSON.stringify({ ...fact, locator, percent: 20 }));
    }, "3".repeat(64));
    async function returnToShelf() {
      const back = page.getByRole("button", { name: "返回书架" });
      if (!await back.isVisible()) await page.locator(".reader-content-host").click();
      await back.click();
    }
    await returnToShelf();
    await page.locator(".book-list").waitFor();
    await page.waitForFunction((title) => {
      const rows = [...document.querySelectorAll(".book-list [data-shelf-open]")];
      return document.activeElement === rows[1] &&
        document.activeElement?.title === title && rows[0]?.querySelector(".list-percent")?.textContent === "20%";
    }, a).catch(async (error) => {
      console.error(await page.locator(cards).evaluateAll((rows) => ({
        rows: rows.map((row) => [row.title, row.querySelector(".list-percent")?.textContent]),
        active: document.activeElement?.outerHTML.slice(0, 160),
        scrollY: window.scrollY,
      })));
      throw error;
    });
    assert.equal(await query(page).inputValue(), shelfSortSeries);
    await assertSort(page, "进度", "由低到高");
    await assertRange(page, "收藏");
    await assertOrder(page, [c, a]);
    await range(page, "全部藏书").click();
    await assertOrder(page, [b, d, c, a, e]);
    await range(page, "收藏").click();

    await page.locator(`${cards}[title="${a}"]`).click();
    await waitForReader();
    await page.evaluate((title) => {
      const key = "atha.demo.books.v1";
      const rows = JSON.parse(localStorage.getItem(key));
      rows.find((book) => book.title === title).favorite = false;
      localStorage.setItem(key, JSON.stringify(rows));
    }, a);
    await returnToShelf();
    await page.waitForFunction(() => document.activeElement?.matches('[role="tab"][data-value="favorites"]'));
    await assertRange(page, "收藏");
    await assertOrder(page, [c]);
    await page.getByRole("button", { name: "清空搜索" }).click();
    await page.getByRole("button", { name: "展开最近在读" }).click();
    await page.locator(".recent-drawer[open] .recent-book").first().waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".recent-drawer[open]").waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
    console.log(`shelf sort, upgrade and focus: ${width}px passed`);
  } finally {
    await page.close();
  }
}

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const captures = fileURLToPath(new URL("../../../artifacts/local/shelf-toolbar-controls/", import.meta.url));
const server = await preview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
let browser;
try {
  await mkdir(captures, { recursive: true });
  browser = await chromium.launch();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  for (const width of [1280, 360]) await exercise(browser, url, width, captures);
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
