import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";
import { seedBrowserShelf, shelfSortSeed, shelfSortSeries } from "./fixtures/shelf-sort.mjs";

const catalog = ".shelf-catalog [data-shelf-open]";
const [a, b, c, d, e] = shelfSortSeed.map(({ title }) => title);
const button = (page, name) => page.getByRole("button", { name, exact: true });
const card = (page, name, count) => button(page, `${name} ${count} 册`);
const heading = (page, name) => page.getByRole("heading", { name, exact: true });
const dialog = (page) => page.getByRole("dialog");
const search = (page) => page.getByRole("searchbox");
const titles = (page) => page.locator(catalog).evaluateAll((elements) => elements.map((el) => el.title));
const book = (page, id) => page.locator(`${catalog}[data-book-id="${String(id).repeat(64)}"]`);

async function focused(locator) {
  const handle = await locator.elementHandle();
  try {
    await handle.ownerFrame().then((frame) =>
      frame.waitForFunction((element) => element === document.activeElement, handle));
  } finally {
    await handle.dispose();
  }
}

async function createGroup(page, name) {
  await button(page, "新建分组").click();
  const input = dialog(page).getByLabel("分组名称");
  await focused(input);
  await input.fill(name);
  await button(dialog(page), "新建").click();
  await card(page, name, 0).waitFor();
  await focused(button(page, "新建分组"));
}

async function move(page, option) {
  await button(page, "移动分组").click();
  const chooser = dialog(page).getByLabel("移至");
  await chooser.selectOption({ label: option });
  await button(dialog(page), "移动").click();
  await dialog(page).waitFor({ state: "hidden" });
  await button(page, "选择").waitFor();
}

async function leaveGroup(page, focus) {
  await button(page, "返回全部藏书").click();
  await focused(focus);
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
    await page.goto(url);
    await book(page, 1).waitFor();
    assert.deepEqual(await titles(page), [a, b, c, d, e]);
    await card(page, "未分组", 5).waitFor();
    if (width === 320) await page.screenshot({ path: join(captures, "first-run-320.png") });
    await createGroup(page, "案头书");
    await createGroup(page, "周末");
    await card(page, "周末", 0).click();
    await focused(heading(page, "周末"));
    await page.getByText("这个分组还没有书籍。").waitFor();
    await button(page, "管理分组").waitFor();
    await leaveGroup(page, card(page, "周末", 0));

    // Select five, narrow to two and then one, and widen again. Hidden books stay unselected.
    await button(page, "选择").click();
    await button(page, "全选").click();
    await button(page, "展开搜索").click();
    await search(page).fill("Alpha");
    await page.getByText("已选 2 册").waitFor();
    await search(page).fill("验收标签");
    await page.getByText("已选 1 册").waitFor();
    await search(page).fill("Alpha");
    assert.deepEqual(await titles(page), [a, b]);
    assert.equal(await book(page, 2).getAttribute("aria-pressed"), "false");
    await move(page, "案头书");
    await card(page, "案头书", 1).waitFor();
    await card(page, "未分组", 4).waitFor();

    await card(page, "案头书", 1).click();
    await focused(heading(page, "案头书"));
    assert.equal(await search(page).inputValue(), "");
    assert.equal(await button(page, "导入").count(), 0);
    assert.deepEqual(await titles(page), [a]);
    // In-group search, view mode and actual open/return use the same catalog and focus.
    await search(page).fill("验收标签");
    await button(page, "清单列表").click();
    await page.getByRole("button", { name: "作者", exact: true }).click();
    await book(page, 1).click();
    await page.locator(".reader-content-host").waitFor({ state: "visible" });
    const back = button(page, "返回书架");
    if (!await back.isVisible()) await page.locator(".reader-content-host").click();
    await back.click();
    await focused(book(page, 1));
    assert.equal(await search(page).inputValue(), "验收标签");
    assert.deepEqual(await titles(page), [a]);
    await page.screenshot({ path: join(captures, `group-${width}.png`) });
    await leaveGroup(page, card(page, "案头书", 1));
    assert.equal(await search(page).inputValue(), "Alpha");
    await button(page, "清空搜索").click();

    // A real batch move; transfer only one explicitly selected member to the second group.
    await search(page).fill("Lin 2");
    await button(page, "选择").click();
    await button(page, "全选").click();
    await page.getByText("已选 2 册").waitFor();
    await move(page, "案头书");
    await card(page, "案头书", 3).click();
    assert.deepEqual(await titles(page), [b, d, a]);
    await button(page, "选择").click();
    await book(page, 2).click();
    await leaveGroup(page, card(page, "案头书", 3));
    assert.equal(await button(page, "移动分组").count(), 0);
    await card(page, "案头书", 3).click();
    await button(page, "选择").click();
    assert.equal(await book(page, 2).getAttribute("aria-pressed"), "false");
    await book(page, 2).click();
    const action = button(page, "移动分组");
    const box = await action.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: join(captures, `selection-${width}.png`) });
    await move(page, "周末");
    await leaveGroup(page, card(page, "案头书", 2));
    await card(page, "周末", 1).click();
    assert.deepEqual(await titles(page), [b]);

    await button(page, "管理分组").click();
    await dialog(page).getByLabel("分组名称").fill("周末读");
    await button(dialog(page), "保存").click();
    await heading(page, "周末读").waitFor();
    await focused(button(page, "管理分组"));
    await page.reload();
    await heading(page, "周末读").waitFor();
    assert.deepEqual(await titles(page), [b]);
    // Move out of the group without removing the book from the library.
    await button(page, "选择").click();
    await button(page, "全选").click();
    await move(page, "未分组（移出分组）");
    await page.getByText("这个分组还没有书籍。").waitFor();
    await leaveGroup(page, card(page, "周末读", 0));

    await card(page, "案头书", 2).click();
    await button(page, "管理分组").click();
    await button(dialog(page), "删除分组").click();
    const confirmation = page.getByRole("alertdialog", { name: "删除分组？" });
    assert.match(await confirmation.textContent(), /书籍和阅读进度都会保留/);
    await button(confirmation, "取消").click();
    await focused(button(page, "管理分组"));
    assert.deepEqual(await titles(page), [d, a]);
    await button(page, "管理分组").click();
    await button(dialog(page), "删除分组").click();
    await focused(confirmation);
    await confirmation.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    await page.screenshot({ path: join(captures, `delete-${width}.png`) });
    await button(confirmation, "删除分组").click();
    await confirmation.waitFor({ state: "hidden" });
    await focused(button(page, "新建分组"));
    await card(page, "未分组", 5).waitFor();
    assert.equal(await page.locator('[data-group-card][title="案头书"]').count(), 0);
    await card(page, "未分组", 5).click();
    assert.deepEqual(new Set(await titles(page)), new Set([a, b, c, d, e]));
    assert.ok(await book(page, 1).locator(".list-percent").isVisible());
    await leaveGroup(page, card(page, "未分组", 5));
    if (await search(page).inputValue()) await button(page, "清空搜索").click();
    await page.screenshot({ path: join(captures, `shelf-${width}.png`) });
    assert.deepEqual(errors, []);
    console.log(`manual groups, current results and reader return: ${width}px passed`);
  } finally {
    await page.close();
  }
}

async function jumpFromMemory(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(6000);
  try {
    const title = "潮汐与纸页：数字阅读中的对话形态";
    const edition = "a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff";
    await page.goto(url);
    await search(page).fill(title);
    await button(page, "选择").click();
    await button(page, "全选").click();
    await button(page, "移动分组").click();
    await button(dialog(page), "新建分组").click();
    const input = dialog(page).getByLabel("分组名称");
    await focused(input);
    await input.fill("有笔记的书");
    await button(dialog(page), "新建").click();
    await focused(dialog(page).getByLabel("移至"));
    await button(dialog(page), "移动").click();
    await card(page, "有笔记的书", 1).click();
    const nav = (name) => page.getByRole("tab", { name, exact: true });
    await nav("记忆").click();
    const original = page.locator(".jump-btn").first();
    await original.click();
    await page.locator(".reader-content-host").waitFor({ state: "visible" });
    assert.equal(new URL(page.url()).searchParams.get("version"), edition);
    // The located source opens its thread; close that layer before revealing reader chrome.
    await page.locator(".workspace-overlay .pane-c").waitFor();
    await button(page, "关闭笔记工作区").click();
    await page.locator(".workspace-overlay").waitFor({ state: "hidden" });
    const back = button(page, "返回书架");
    if (!await back.isVisible()) await page.locator(".reader-content-host").click();
    await back.click();
    await nav("书架").click();
    await heading(page, "有笔记的书").waitFor();
    assert.deepEqual(await titles(page), [title]);
    console.log("memory jump opens the original Edition while grouped");
  } finally {
    await page.close();
  }
}

async function recoverPendingRollback(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  page.setDefaultTimeout(6000);
  try {
    await page.addInitScript(() => {
      window.rollbackCalls = [];
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        transformCallback: () => 1,
        unregisterCallback() {},
        async invoke(command, args) {
          window.rollbackCalls.push(command);
          if (command === "pending_local_data_restore") return {
            token: "r", rollback: true, browserState: { schema: 1, records: [] },
          };
          if (command === "finish_local_data_restore" && args.token === "r") return;
          if (command === "pending_library_book_deletions") return [];
          if (command === "list_library_shelf" && window.rollbackCalls.includes("finish_local_data_restore")) return {
            books: [],
            grouping: { groups: [{ id: "f".repeat(32), name: "恢复前空组" }], members: [] },
          };
          if (command === "take_startup_import") return null;
          if (command === "plugin:event|listen") return 1;
          throw new Error(`Unexpected invoke: ${command}`);
        },
      };
    });
    await page.goto(url);
    await card(page, "恢复前空组", 0).waitFor();
    const calls = await page.evaluate(() => window.rollbackCalls);
    assert.ok(calls.indexOf("finish_local_data_restore") < calls.indexOf("list_library_shelf"));
    assert.ok(!calls.includes("abort_local_data_restore"));
    console.log("shelf startup confirms browser rollback before reopening groups");
  } finally {
    await page.close();
  }
}

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const captures = fileURLToPath(new URL("../../../artifacts/local/manual-book-groups/", import.meta.url));
const server = await preview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
let browser;
try {
  await mkdir(captures, { recursive: true });
  browser = await chromium.launch();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  for (const width of [320, 390, 1280]) await exercise(browser, url, width, captures);
  await jumpFromMemory(browser, url);
  await recoverPendingRollback(browser, url);
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
