import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";
import { seedBrowserShelf, shelfSortSeed, shelfSortSeries } from "./fixtures/shelf-sort.mjs";

import { chooseShelfOrder, shelfOrderTrigger } from "./fixtures/shelf-toolbar.mjs";

const catalog = ".shelf-catalog";
const [a, b, c, d, e] = shelfSortSeed.map(({ title }) => title);
const button = (root, name) => root.getByRole("button", { name, exact: true });
const card = (page, name, count) => button(page, `${name} ${count} 册`);
const heading = (page, name) => page.getByRole("heading", { name, exact: true });
const dialog = (page) => page.getByRole("dialog");
const range = (page, name) => page.getByRole("tablist", { name: "藏书范围" })
  .getByRole("tab", { name, exact: true });
const search = (page) => page.getByRole("searchbox");
const books = (page) => page.locator(`${catalog} [data-shelf-open]`);
const book = (page, id) => page.locator(`${catalog} [data-book-id="${String(id).repeat(64)}"]`);
const order = (page) => page.locator(`${catalog} :is([data-shelf-open], [data-group-card])`)
  .evaluateAll((elements) => elements.map((el) => el.title));
const writes = (page) => page.evaluate(() => window.groupWrites.length);

async function focused(locator) {
  const handle = await locator.elementHandle();
  try {
    await handle.ownerFrame().then((frame) =>
      frame.waitForFunction((element) => element === document.activeElement, handle));
  } finally {
    await handle.dispose();
  }
}

async function nameGroup(page, name, pickerCapture) {
  await button(page, "分组到").click();
  await page.getByRole("dialog", { name: "书籍分组" }).waitFor();
  assert.equal(await dialog(page).locator("select").count(), 0);
  if (pickerCapture) await page.screenshot({ path: pickerCapture });
  await button(dialog(page), "新建分组").click();
  const input = dialog(page).getByLabel("分组名称");
  await focused(input);
  await input.fill(name);
}

async function move(page, label) {
  const before = await writes(page);
  await button(page, "分组到").click();
  await button(dialog(page), label).click();
  await dialog(page).waitFor({ state: "hidden" });
  await button(page, "选择").waitFor();
  assert.equal(await writes(page), before + 1, "direct choice is one write");
}

async function leave(page, focus) {
  await button(page, "返回全部藏书").click();
  await focused(focus);
}

async function staleBatch(page, create) {
  const before = await writes(page);
  await search(page).fill("Alpha");
  await button(page, "选择").click();
  await button(page, "全选").click();
  if (create) await nameGroup(page, "失效批次");
  else await button(page, "分组到").click();
  const submit = button(dialog(page), create ? "新建并移入" : "稍后");
  await page.evaluate(() => {
    const key = "atha.demo.books.v1";
    const rows = JSON.parse(localStorage.getItem(key));
    const row = rows.find(({ id }) => id === "1".repeat(64));
    row.importedAt += 10;
    localStorage.setItem(key, JSON.stringify(rows));
  });
  await submit.click();
  await page.getByRole("alert").filter({ hasText: "书架登记有变化" }).waitFor();
  await page.waitForFunction(() => document.querySelector(
    `[data-book-id="${"1".repeat(64)}"]`,
  )?.getAttribute("aria-pressed") === "false");
  assert.ok(await submit.isDisabled(), "the same dialog must not submit the remaining book");
  const cancel = button(dialog(page), "取消");
  await focused(cancel);
  await cancel.click();
  await focused(button(page, "选择"));
  assert.equal(await writes(page), before);
  await button(page, "清空搜索").click();
}

async function exercise(browser, url, width, captures) {
  const page = await browser.newPage({
    viewport: { width, height: width === 320 ? 640 : 800 },
    colorScheme: "light",
    reducedMotion: "reduce",
    ...(width < 500 ? { hasTouch: true, userAgent: "Atha Android shelf groups regression" } : {}),
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.addInitScript(seedBrowserShelf, { entries: shelfSortSeed, series: shelfSortSeries });
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      const key = "atha.demo.shelf_groups.v1";
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
        groups: ["周末", "稍后"].map((name, index) => ({ name, id: String(index + 1).repeat(32) })),
        members: [],
      }));
      const seed = localStorage.getItem("atha.demo.books.v1");
      // The demo fixture serves original vector covers through the real BookCover path.
      if (seed) localStorage.setItem("atha.demo.books.v1", JSON.stringify(JSON.parse(seed).map(book => ({ ...book, hasCover: true }))));
      window.groupWrites = [];
      Storage.prototype.setItem = function (name, value) {
        if (this === localStorage && name === key) {
          if (window.failNextGroupWrite) {
            window.failNextGroupWrite = false;
            throw Error("fixture write failed");
          }
          window.groupWrites.push(JSON.parse(value));
        }
        return set.call(this, name, value);
      };
    });
    await page.goto(url);
    await card(page, "稍后", 0).waitFor();
    assert.deepEqual(await order(page), [a, b, c, d, e, "周末", "稍后"]);
    assert.equal(await page.getByRole("button", { name: /未分组/ }).count(), 0);
    const emptyFolder = card(page, "稍后", 0);
    await emptyFolder.scrollIntoViewIfNeeded();
    await emptyFolder.evaluate((node) => node.addEventListener("click", () => {
      window.scopeOrigin = { y: window.scrollY, top: node.getBoundingClientRect().top };
    }, { capture: true, once: true }));
    await emptyFolder.click();
    const beforeScope = await page.evaluate(() => window.scopeOrigin);
    if (width === 320) assert.ok(beforeScope.y > 0);
    await focused(heading(page, "稍后"));
    await page.getByText("这个分组还没有书籍。").waitFor();
    await button(page, "管理分组").waitFor();
    await leave(page, emptyFolder);
    const groupId = await emptyFolder.getAttribute("data-group-card");
    await page.waitForFunction(({ id, top }) => {
      const target = document.querySelector(`[data-group-card="${id}"]`);
      return target && Math.abs(target.getBoundingClientRect().top - top) < 2;
    }, { id: groupId, top: beforeScope.top });

    await button(page, "选择").click();
    await button(page, "全选").click();
    await page.getByText("已选 5 册").waitFor();
    assert.ok(await card(page, "周末", 0).isDisabled());
    await search(page).fill("Alpha");
    await page.getByText("已选 2 册").waitFor();
    await search(page).fill("验收标签");
    await page.getByText("已选 1 册").waitFor();
    await search(page).fill("Alpha");
    assert.deepEqual(await order(page), [a, b]);
    assert.equal(await book(page, 2).getAttribute("aria-pressed"), "false");
    await book(page, 2).click();
    if (width === 320) {
      const box = await button(page, "分组到").boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44 && box.x + box.width <= width);
    }
    await nameGroup(page, "取消测试");
    await button(dialog(page), "取消").click();
    await page.getByText("已选 2 册").waitFor();
    assert.equal(await writes(page), 0);

    await nameGroup(page, "案头书", width === 390 ? join(captures, "direct-picker-390.png") : undefined);
    if (width === 390) {
      await page.evaluate(() => { window.failNextGroupWrite = true; });
      await button(dialog(page), "新建并移入").click();
      await page.getByRole("alert").filter({ hasText: "未能保存分组" }).waitFor();
      assert.equal(await writes(page), 0);
      assert.equal(await dialog(page).getByLabel("分组名称").inputValue(), "案头书");
      assert.equal(await book(page, 1).getAttribute("aria-pressed"), "true");
      assert.equal(await book(page, 2).getAttribute("aria-pressed"), "true");
    }
    await button(dialog(page), "新建并移入").click();
    await dialog(page).waitFor({ state: "hidden" });
    assert.equal(await writes(page), 1);
    assert.deepEqual(await order(page), [a, b], "root queries show grouped books, not folders");
    await button(page, "清空搜索").click();
    const folder = card(page, "案头书", 2);
    await folder.waitFor();
    assert.deepEqual(await order(page), ["案头书", c, d, e, "周末", "稍后"]);
    assert.equal(await books(page).count(), 3, "two books collapse to one root position");
    await button(page, "展开最近在读").waitFor();

    await range(page, "收藏").click();
    assert.deepEqual(await order(page), [a, c], "收藏平铺组内与未分组收藏，不显示文件夹");
    await button(page, "选择").click();
    await button(page, "全选").click();
    await page.getByText("已选 2 册").waitFor();
    assert.deepEqual(
      await books(page).and(page.locator('[aria-pressed="true"]')).evaluateAll((nodes) => nodes.map((el) => el.title)),
      [a, c],
    );
    await range(page, "全部藏书").click();
    await page.getByText("已选 1 册").waitFor(); // Folder members are hidden in the root projection.
    await range(page, "收藏").click();
    assert.equal(await book(page, 1).getAttribute("aria-pressed"), "false");
    await button(page, "退出选择").click();
    assert.equal(await range(page, "收藏").getAttribute("aria-selected"), "true");
    await search(page).fill("Alpha 10");
    assert.deepEqual(await order(page), []);
    await range(page, "全部藏书").click();
    assert.deepEqual(await order(page), [b], "保留查询并显示匹配的组内非收藏书");
    await button(page, "清空搜索").click();
    await page.screenshot({ path: join(captures, `mixed-${width}.png`) });

    await chooseShelfOrder(page, "最近添加");
    assert.deepEqual(await order(page), [e, d, c, "案头书", "周末", "稍后"]);
    await chooseShelfOrder(page, "最近添加", "由旧到新");
    assert.deepEqual(await order(page), ["案头书", c, d, e, "周末", "稍后"]);
    await button(page, "清单列表").click();
    assert.deepEqual(await order(page), ["案头书", c, d, e, "周末", "稍后"]);

    const folderId = await folder.getAttribute("data-group-card");
    await folder.click();
    await focused(heading(page, "案头书"));
    assert.equal(await page.getByRole("tablist", { name: "藏书范围" }).count(), 0);
    assert.deepEqual(await order(page), [a, b]);
    assert.deepEqual(await page.evaluate(() => {
      const { scope, range, sort, layout } = JSON.parse(sessionStorage.getItem("atha.app.shelf.session.v1"));
      return { scope, range, sort, layout };
    }), { scope: folderId, range: "all",
      sort: { field: "added", reversed: true }, layout: "list" });
    await search(page).fill("札记");
    await page.getByText("没有符合当前条件的书籍。").waitFor();
    await search(page).fill("验收标签");
    assert.deepEqual(await order(page), [a]);
    await page.reload();
    await heading(page, "案头书").waitFor();
    await page.locator(".book-list").waitFor();
    assert.equal(await search(page).inputValue(), "验收标签");
    assert.equal(await shelfOrderTrigger(page).getAttribute("aria-label"), "排序：最近添加 · 由旧到新");
    assert.deepEqual(await order(page), [a]);
    await book(page, 1).click();
    await page.locator(".reader-content-host").waitFor({ state: "visible" });
    const back = button(page, "返回书架");
    if (!await back.isVisible()) await page.locator(".reader-content-host").click();
    await back.click();
    await focused(book(page, 1));
    assert.equal(await search(page).inputValue(), "验收标签");
    await button(page, "清空搜索").click();
    await button(page, "选择").click();
    await book(page, 2).click();
    await leave(page, folder);
    assert.equal(await button(page, "分组到").count(), 0);
    await folder.click();
    await button(page, "选择").click();
    await book(page, 2).click();
    await move(page, "周末");
    await leave(page, card(page, "案头书", 1));

    await card(page, "周末", 1).click();
    await button(page, "管理分组").click();
    await dialog(page).getByLabel("分组名称").fill("周末读");
    await button(dialog(page), "保存").click();
    await focused(button(page, "管理分组"));
    await button(page, "选择").click();
    await button(page, "全选").click();
    await move(page, "移出分组");
    await page.getByText("这个分组还没有书籍。").waitFor();
    await leave(page, card(page, "周末读", 0));
    await card(page, "案头书", 1).click();
    const confirm = page.getByRole("alertdialog", { name: "删除分组？" });
    const ask = async () => {
      await button(page, "管理分组").click();
      await button(dialog(page), "删除分组").click();
    };
    await ask();
    assert.match(await confirm.textContent(), /书籍和阅读进度都会保留/);
    await button(confirm, "取消").click();
    await focused(button(page, "管理分组"));
    await ask();
    await button(confirm, "删除分组").click();
    await confirm.waitFor({ state: "hidden" });
    await focused(range(page, "全部藏书"));
    assert.deepEqual(await order(page), [a, b, c, d, e, "周末读", "稍后"]);
    assert.ok(await book(page, 1).locator(".list-percent").isVisible());

    if (width === 390) {
      await staleBatch(page, true);
      await staleBatch(page, false);
    }

    if (width === 1280) {
      await search(page).fill(shelfSortSeries);
      await button(page, "选择").click();
      await button(page, "全选").click();
      await move(page, "稍后");
      await button(page, "清空搜索").click();
      await button(page, "封面网格").click();
      const packed = card(page, "稍后", 5);
      await packed.waitFor();
      const images = packed.locator(".folder-preview img.loaded");
      await images.nth(3).waitFor();
      assert.equal(await images.count(), 4);
      assert.ok(await images.evaluateAll(items => items.every(img =>
        img.naturalWidth > 0 && getComputedStyle(img).objectFit === "contain")));
      assert.deepEqual(await order(page), ["稍后", "周末读"]);
      await packed.focus();
      await page.screenshot({ path: join(captures, "folder-four-covers-1280.png") });
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log(`folder projection and atomic picker ${width}px passed`);
  } finally {
    await page.close();
  }
}

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const captures = fileURLToPath(new URL("../../../artifacts/local/manual-book-groups/folders/", import.meta.url));
const server = await preview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
let browser;
try {
  await mkdir(captures, { recursive: true });
  browser = await chromium.launch();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  for (const width of [320, 390, 1280]) await exercise(browser, url, width, captures);
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
