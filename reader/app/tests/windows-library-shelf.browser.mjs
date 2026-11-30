// Windows shelf gate driver. The browser fixture uses the same shelf assertions
// on the production Svelte build, with only the native picker/data adapter replaced.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { preview } from "vite";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const pickerScript = fileURLToPath(new URL("../../../scripts/lib/submit-library-shelf-picker.ps1", import.meta.url));
const cardSelector = ".shelf-catalog [data-shelf-open]";
const timeout = 10_000;
const loadTimeout = 30_000;
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const shelf = (page) => page.locator("main.library-shell[aria-busy=false]");
const search = (page) => shelf(page).getByRole("searchbox");
const range = (page, name) => shelf(page).getByRole("tablist", { name: "藏书范围" })
  .getByRole("tab", { name, exact: true });
const sort = (page) => shelf(page).getByRole("group", { name: "书架排序" });
const selectionHeader = (page) => shelf(page).getByRole("group", { name: "批量选择", exact: true });
const select = (page) => shelf(page).getByRole("group", { name: "选中书籍操作" });
const card = (page, id) => shelf(page).locator(`${cardSelector}[data-shelf-open="${id}"]`);

class ShelfStageError extends Error {
  constructor(stage, cause) {
    super(`Shelf ${stage} failed.`, { cause });
  }
}

async function stage(name, work) {
  try {
    return await work();
  } catch (error) {
    throw new ShelfStageError(name, error);
  }
}

function watchPage(page, checkHttp) {
  const failures = { page: 0, console: 0, http: 0 };
  page.on("pageerror", () => failures.page++);
  page.on("console", (message) => { if (message.type() === "error") failures.console++; });
  if (checkHttp) {
    page.on("response", (response) => {
      if (response.status() >= 400 && !new URL(response.url()).pathname.endsWith("/favicon.ico")) failures.http++;
    });
  }
  return () => assert.deepEqual(failures, { page: 0, console: 0, http: 0 });
}

function configurePage(page) {
  page.setDefaultTimeout(timeout);
}

function waitForOrder(page, ids) {
  return page.waitForFunction(({ selector, ids }) => {
    if (!document.querySelector("main.library-shell[aria-busy=false]")) return false;
    const cards = [...document.querySelectorAll(selector)];
    return cards.length === ids.length && cards.every((el, index) => el.dataset.shelfOpen === ids[index]);
  }, { selector: cardSelector, ids }, { timeout });
}

function waitForAttribute(page, selector, name, value) {
  return page.waitForFunction(({ selector, name, value }) =>
    document.querySelector(selector)?.getAttribute(name) === value, { selector, name, value }, { timeout });
}

async function readBooks(page) {
  const books = await shelf(page).locator(cardSelector).evaluateAll((cards) => cards.map((el) => ({
    id: el.dataset.shelfOpen,
    title: el.title,
    author: el.closest(".book-card")?.querySelector(".book-author")?.textContent.trim() ?? "",
  })));
  for (const { id, title } of books) assert.ok(/^[a-f0-9]{64}$/.test(id) && title);
  return books;
}

async function waitForCount(page, count) {
  await shelf(page).waitFor();
  await page.waitForFunction(({ selector, count }) =>
    document.querySelectorAll(selector).length === count,
    { selector: cardSelector, count }, { timeout: loadTimeout });
}

function expectNoMatches(page) {
  return shelf(page).getByText("没有符合当前条件的书籍。", { exact: true }).waitFor();
}

async function runPicker(page, processId, bookPath, powershell) {
  const controller = new AbortController();
  const picker = promisify(execFile)(powershell, [
    "-NoProfile", "-NonInteractive", "-File", pickerScript,
    "-ProcessId", processId,
  ], {
    env: { ...process.env, ATHA_SHELF_GATE_PICKER_BOOK: bookPath },
    windowsHide: true, signal: controller.signal, timeout: 25_000,
  });
  try {
    await Promise.all([picker, button(shelf(page), "导入").click()]);
  } finally {
    controller.abort();
  }
}

async function importBook(page, knownBooks, pick) {
  await pick();
  await waitForCount(page, knownBooks.length + 1);
  await shelf(page).getByText("已导入新书至书架", { exact: true }).waitFor();
  const books = await readBooks(page);
  assert.ok(knownBooks.every(({ id }) => books.some((book) => book.id === id)));
  const added = books.filter(({ id }) => !knownBooks.some((book) => book.id === id));
  assert.equal(added.length, 1);
  return added[0];
}

export async function exerciseShelf(page, target, control, { native = false } = {}) {
  const ascending = await stage("title order", async () => {
    const title = button(sort(page), "书名");
    assert.equal(await title.getAttribute("title"), "A–Z");
    const books = await readBooks(page);
    assert.equal(books.length, 2);
    assert.notEqual(target.title, control.title, "distinct titles are required for ordering");
    const asc = books.map(({ id }) => id);
    // The browser fixture has fixed titles; the Windows input may be any
    // authored EPUB, so compare the two identities before and after reversing.
    if (!native) assert.deepEqual(asc, [target.id, control.id]);
    assert.equal(await title.getAttribute("aria-pressed"), "true");
    await title.click();
    await waitForOrder(page, [...asc].reverse());
    assert.equal(await title.getAttribute("title"), "Z–A");
    await button(shelf(page), "清单列表").click();
    await shelf(page).locator(".book-list.shelf-catalog").waitFor();
    await waitForOrder(page, [...asc].reverse());
    return asc;
  });

  await stage("author and latest-added order", async () => {
    if (native) {
      // The EPUB has a named author; the isolated TXT has none. Named authors sort first.
      await button(sort(page), "作者").click();
      await waitForOrder(page, [target.id, control.id]);
    }
    await button(sort(page), "最近添加").click();
    await waitForOrder(page, [control.id, target.id]);
    await button(sort(page), "最近添加").click();
    await waitForOrder(page, [target.id, control.id]);
    await button(sort(page), "书名").click();
    await waitForOrder(page, ascending);
    await button(sort(page), "书名").click();
    await waitForOrder(page, [...ascending].reverse());
  });

  await stage("title and author search", async () => {
    assert.ok(target.author, "an authored EPUB is required");
    const fold = (value) => value.normalize("NFKC").toLocaleLowerCase();
    for (const query of [target.title, target.author.split(" / ")[0]]) {
      await search(page).fill(`no-shelf-match-${Date.now()}`);
      await expectNoMatches(page);
      await waitForOrder(page, []);
      await search(page).fill(query);
      // A caller's EPUB can share a search term with the title of the untagged
      // TXT control. In that case both identities must still be returned.
      const shared = native && fold(query).trim().split(/\s+/u)
        .every((part) => fold(control.title).includes(part));
      await waitForOrder(page, shared ? [...ascending].reverse() : [target.id]);
    }
    await button(shelf(page), "清空搜索").click();
    await waitForOrder(page, [...ascending].reverse());
  });

  await stage("selection and favorite", async () => {
    await button(shelf(page), "选择").click();
    await card(page, target.id).click();
    await card(page, control.id).click();
    await selectionHeader(page).getByText("已选 2 册", { exact: true }).waitFor();
    for (const { id } of [target, control]) assert.equal(await card(page, id).getAttribute("aria-pressed"), "true");
    await button(selectionHeader(page), "退出选择").click();
    await select(page).waitFor({ state: "hidden" });
    assert.equal(await card(page, target.id).getAttribute("aria-pressed"), null);
    await waitForOrder(page, [...ascending].reverse());

    await card(page, target.id).press("Shift+F10");
    if (native) await page.getByRole("menuitem", { name: "选中此书" }).click();
    await selectionHeader(page).getByText("已选 1 册", { exact: true }).waitFor();
    assert.equal(await card(page, target.id).getAttribute("aria-pressed"), "true");
    await button(select(page), "收藏").click();
    await page.getByText("已收藏 1 册", { exact: true }).waitFor();
    await select(page).waitFor({ state: "hidden" });

    const favorite = range(page, "收藏");
    await favorite.click();
    await waitForOrder(page, [target.id]);
    assert.equal(await favorite.getAttribute("aria-selected"), "true");
    await range(page, "全部藏书").click();
    await waitForOrder(page, [...ascending].reverse());
    await favorite.click();
    await waitForOrder(page, [target.id]);
    assert.equal(await button(sort(page), "书名").getAttribute("title"), "Z–A");
  });

  await stage("open book and return to shelf", async () => {
    await search(page).fill(target.title);
    await waitForOrder(page, [target.id]);
    if (native) assert.equal(new URL(page.url()).pathname, "/");
    await card(page, target.id).click();
    await page.waitForFunction(() =>
      document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
      !document.querySelector(".opening-art, .opening-veil"), null, { timeout: loadTimeout });
    assert.equal(await page.locator(".reader-route [role=alert]").count(), 0);
    const back = button(page, "返回书架");
    if (!await back.isVisible()) await page.locator(".reader-content-host").click();
    await back.waitFor();
    if (native) {
      const url = new URL(page.url());
      assert.equal(url.origin, "https://tauri.localhost");
      assert.equal(url.pathname, "/index.html");
      assert.equal(url.searchParams.get("version"), target.id);
    }
    await back.click();
    await shelf(page).locator(".book-list.shelf-catalog").waitFor();
    await waitForOrder(page, [target.id]);
    await page.waitForFunction((id) => document.activeElement?.dataset.shelfOpen === id, target.id, { timeout });
    assert.equal(await search(page).inputValue(), target.title);
    assert.equal(await range(page, "收藏").getAttribute("aria-selected"), "true");
    assert.equal(await button(sort(page), "书名").getAttribute("aria-pressed"), "true");
    assert.equal(await button(sort(page), "书名").getAttribute("title"), "Z–A");
    if (native) assert.equal(page.url(), "https://tauri.localhost/");
  });

  await stage("cancel then confirm removal", async () => {
    await button(shelf(page), "选择").click();
    await card(page, target.id).click();
    await selectionHeader(page).getByText("已选 1 册", { exact: true }).waitFor();
    const confirmation = page.getByRole("alertdialog", { name: "将书籍移出书架？" });
    await button(select(page), "移出").click();
    await confirmation.waitFor();
    await button(confirmation, "取消").click();
    await confirmation.waitFor({ state: "hidden" });
    await waitForOrder(page, [target.id]);
    assert.equal(await card(page, target.id).getAttribute("aria-pressed"), "true");
    await button(select(page), "移出").click();
    await button(confirmation, "移出书架").click();
    await confirmation.waitFor({ state: "hidden" });
    await select(page).waitFor({ state: "hidden" });
    await expectNoMatches(page);
    await button(shelf(page), "显示全部收藏").click();
    await shelf(page).getByText("还没有收藏的书籍。", { exact: true }).waitFor();
    await waitForOrder(page, []);
    await range(page, "全部藏书").click();
    await waitForOrder(page, [control.id]);
    await page.reload();
    await waitForOrder(page, [control.id]);
  });
}

export async function runNative(cdp, processId, bookPath, controlPath, powershell) {
  assert.ok(bookPath, "expected a native EPUB input");
  const browser = await chromium.connectOverCDP(cdp, { timeout });
  try {
    const [context] = browser.contexts();
    assert.ok(context && context.pages().length <= 1, "expected one isolated native webview");
    const page = context.pages()[0] ?? await context.waitForEvent("page", { timeout });
    configurePage(page);
    const assertClean = watchPage(page, false);

    const [target, control] = await stage("native launch and picker imports", async () => {
      await page.waitForURL("https://tauri.localhost/", { waitUntil: "domcontentloaded", timeout });
      assert.equal(await page.evaluate(() => typeof window.__TAURI_INTERNALS__?.invoke), "function");
      await waitForCount(page, 0);
      await shelf(page).getByText("书架还没有藏书。", { exact: true }).waitFor();
      const target = await importBook(page, [], () => runPicker(page, processId, bookPath, powershell));
      const control = await importBook(page, [target], () => runPicker(page, processId, controlPath, powershell));
      assert.equal(control.title, path.parse(controlPath).name);
      assert.equal(control.author, "佚名");
      assertClean();
      return [target, control];
    });
    await exerciseShelf(page, target, control, { native: true });
    await stage("native console and page errors", async () => assertClean());
  } finally {
    // A connected Playwright client disconnects; PowerShell owns the process.
    await browser.close();
  }
}

async function verifyResponsive(page, screenshots) {
  const openGeometry = () => page.evaluate(() => {
    const grid = document.querySelector(".book-grid.shelf-catalog");
    const controls = [...document.querySelectorAll(
      ".range-tab, .search-pill, .shelf-layout-toggle, .select-trigger, .import-btn, .sort-option",
    )];
    const sizes = controls.map((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width >= 44 && rect.height >= 44;
    });
    return {
      withinViewport: document.documentElement.scrollWidth <= innerWidth + 1,
      controlsValid: sizes.length === 10 && sizes.every(Boolean),
      columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
      books: grid.querySelectorAll("[data-shelf-open]").length,
    };
  });
  for (const [width, height] of [[360, 800], [412, 915], [768, 1024], [1280, 900]]) {
    await page.setViewportSize({ width, height });
    const grid = shelf(page).locator(".book-grid.shelf-catalog");
    await grid.waitFor();
    const { withinViewport, controlsValid, columns, books } = await openGeometry();
    assert.ok(withinViewport && controlsValid, `shelf geometry at ${width}x${height}`);
    assert.ok(width < 900 ? columns === 3 : columns >= 4, `grid columns at ${width}x${height}`);
    assert.ok(books > columns, "geometry fixture must have multiple rows");
    await button(shelf(page), "选择").click();
    const last = grid.locator("[data-shelf-open]").last();
    await last.click();
    await selectionHeader(page).getByText("已选 1 册", { exact: true }).waitFor();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const lastBox = await last.boundingBox();
    const actionsBox = await select(page).boundingBox();
    const removeBox = await button(select(page), "移出").boundingBox();
    assert.ok(lastBox.y + lastBox.height <= actionsBox.y + 1, `last row behind actions at ${width}x${height}`);
    assert.ok(removeBox.width >= 44 && removeBox.height >= 44);
    await button(selectionHeader(page), "退出选择").click();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (width === 360 || width === 1280) {
      await page.screenshot({ path: path.join(screenshots, `library-shelf-${width}x${height}.png`) });
    }
  }
}

async function verifySettings(page, screenshots) {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "设置", exact: true }).click();
  const settings = page.locator(".settings-shell");
  const settingsBack = () => button(settings, "返回设置").click();
  const section = (id) => settings.locator(`button[data-setting="${id}"]`).click();
  const appearanceKey = "atha.app.appearance.v1";
  await section("appearance");
  const color = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const mode = (name) => settings.getByRole("radio", { name, exact: true });
  for (const label of ["跟随系统", "浅色纸感", "黑曜石暗色"]) await mode(label).waitFor();
  await mode("黑曜石暗色").click();
  const dark = await color();
  await mode("浅色纸感").click();
  assert.notEqual(await color(), dark);
  assert.equal(await page.locator("html").getAttribute("data-app-theme"), "light");
  assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).theme, appearanceKey), "light");
  await settingsBack();

  await verifyReaderDefaults(page, settings, screenshots);
  await settingsBack();

  await section("appearance");
  await mode("黑曜石暗色").click();
  await settingsBack();
  await section("typography");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator(".typography-block").waitFor();
  assert.equal(await page.locator("html").getAttribute("data-app-theme"), "dark");
  await settings.getByText("已切换应用外观", { exact: true }).waitFor({ state: "hidden" });
  await page.screenshot({ path: path.join(screenshots, "reader-default-typography-dark-1280.png") });
  await page.setViewportSize({ width: 360, height: 800 });
  await settingsBack();
  await section("appearance");
  await mode("浅色纸感").click();
  await settingsBack();

  await section("dictionary");
  const scales = settings.getByRole("radiogroup", { name: "词典字号缩放" });
  await scales.waitFor();
  assert.equal(await scales.getByRole("radio").count(), 6);
  await button(settings, "导入本地词典").waitFor();
  await settings.getByRole("button", { name: /^移除词典：/ }).first().waitFor();
  await settingsBack();
  await section("storage");
  await settings.getByText("本机存储占用", { exact: true }).waitFor();
  await button(settings, "导出 .atha-data 完整备份").waitFor();
  await button(settings, "从备份文件恢复").waitFor();
  assert.equal(await settings.locator("main.library-shell, .library-management").count(), 0);
  assert.ok(await settings.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return bounds.width > 0 && bounds.left >= 0 && bounds.right <= innerWidth + 1;
  }));
}

async function verifyReaderDefaults(page, settings, screenshots) {
  const primary = "a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff";
  const key = "atha.reader.application.v1";
  const bookKey = `atha.reader.book.${primary.slice(0, 16)}.v1`;
  const progressKey = `atha.reader.progress.${primary.slice(0, 16)}.v1`;
  const initial = { theme: "paper", brightness: 93, fontSize: 24, fontFamily: "serif", density: "compact" };
  const adjusted = { theme: "paper", brightness: 119, fontSize: 25, fontFamily: "sans", density: "comfortable" };
  const defaultPrefs = { theme: "system", brightness: 100, fontSize: 19, fontFamily: "book", density: "standard" };
  const bookPrefs = { sourceStyles: true, userStylesEnabled: true, readingMode: "paged",
    pageMargin: "wide", paragraphIndent: "two", paragraphSpacing: "book", styleModules: [] };
  const record = (name) => page.evaluate((name) => localStorage.getItem(name), name);
  const prefs = async () => JSON.parse(await record(key)).preferences;
  const openTypography = () => settings.locator('[data-setting="typography"]').tap();
  const size = settings.getByRole("slider", { name: "页面字号" });
  const light = settings.getByRole("slider", { name: "画面亮度" });
  const choice = (name) => settings.getByRole("radio", { name, exact: true });
  const track = (slider) => slider.locator('xpath=ancestor::*[@data-slot="slider"]');
  const section = settings.locator(".settings-detail");
  const selectedChoice = (value) => section.locator(`[role="radio"][data-value="${value}"]`);
  const displayed = async ({ fontSize, brightness, fontFamily, density }) => {
    assert.equal(await size.getAttribute("aria-valuenow"), String(fontSize));
    assert.equal(await size.getAttribute("aria-valuetext"), `${fontSize} px`);
    assert.equal(await light.getAttribute("aria-valuenow"), String(brightness));
    assert.equal(await light.getAttribute("aria-valuetext"), `${brightness}%`);
    assert.ok(await selectedChoice(fontFamily).isChecked());
    assert.ok(await selectedChoice(density).isChecked());
  };
  const checkFit = () => section.evaluate((node) =>
    node.scrollWidth <= node.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
  const checkFocus = (input) => input.evaluate((node) => {
    const target = node.closest('[data-slot="slider"]') ?? node;
    const css = getComputedStyle(target);
    return node.matches(":focus-visible") && css.outlineStyle === "none" &&
      css.backgroundColor !== "rgba(0, 0, 0, 0)";
  });
  await page.evaluate(({ key, bookKey, initial, bookPrefs }) => {
    localStorage.setItem(key, JSON.stringify({ schema: 1, preferences: initial }));
    localStorage.setItem(bookKey, JSON.stringify({ schema: 1, preferences: bookPrefs, bookmarks: [] }));
  }, { key, bookKey, initial, bookPrefs });
  const savedBook = await record(bookKey);
  const appearanceKey = "atha.app.appearance.v1";
  const appearance = await record(appearanceKey);

  await button(settings, "搜索设置项").tap();
  await settings.getByRole("searchbox").fill("字体");
  await openTypography();
  await size.waitFor();
  await displayed(initial);
  await page.setViewportSize({ width: 320, height: 800 });
  assert.ok(await checkFit());
  for (const target of [track(size), track(light), choice("舒展"), button(settings, "恢复默认")]) {
    const hit = await target.boundingBox();
    assert.ok(hit.width >= 44 && hit.height >= 44);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await size.press("ArrowRight");
  assert.ok(await checkFocus(size));
  assert.deepEqual(await prefs(), { ...initial, fontSize: 25 });
  await choice("人文衬线").press("ArrowRight");
  assert.ok(await choice("现代无衬线").isChecked());
  assert.ok(await checkFocus(choice("现代无衬线")));
  await settings.getByText("舒展", { exact: true }).tap();
  const lightTrack = track(light);
  const box = await lightTrack.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const touch = (fraction) => [{ x: Math.round(box.x + box.width * fraction), y: Math.round(box.y + box.height / 2) }];
  try {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: touch(0.46) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: touch(0.86) });
    assert.notEqual(await light.getAttribute("aria-valuenow"), "93", "the dragged preview must visibly change");
    assert.equal((await prefs()).brightness, 93);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    assert.equal(await light.getAttribute("aria-valuenow"), "93", "touch cancellation restores the slider");
    assert.equal((await prefs()).brightness, 93, "touch cancellation must not write");
  } finally {
    await cdp.detach();
  }
  await page.mouse.move(box.x + box.width * 0.46, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 2, box.y + box.height / 2);
  assert.equal(await light.getAttribute("aria-valuenow"), "120");
  assert.equal((await prefs()).brightness, 93, "drag must not write until released");
  await page.mouse.up();
  assert.equal((await prefs()).brightness, 120);
  await lightTrack.tap({ position: { x: box.width / 2, y: box.height / 2 } });
  assert.equal((await prefs()).brightness, 95);
  await light.press("End");
  assert.equal(await light.getAttribute("aria-valuenow"), "120");
  await light.press("ArrowLeft");
  await displayed(adjusted);
  assert.deepEqual(await prefs(), adjusted);
  assert.equal(await record(appearanceKey), appearance);
  assert.equal(await record(bookKey), savedBook);
  assert.ok(await checkFit());
  await page.screenshot({ path: path.join(screenshots, "reader-default-typography-focus-360.png") });
  await size.evaluate(el => (document.activeElement)?.blur());
  await page.screenshot({ path: path.join(screenshots, "reader-default-typography-360.png") });

  await page.reload();
  await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "设置", exact: true }).tap();
  await openTypography();
  await displayed(adjusted);
  await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "书架", exact: true }).tap();
  await card(page, primary).tap();
  await page.waitForFunction(() => document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
    !document.querySelector(".opening-cover, .opening-back"));
  const book = page.locator(".reader-content-host .book");
  await book.waitFor();
  const reader = page.locator(".reader-frame .reader");
  const render = await book.evaluate((node) => {
    const css = getComputedStyle(node);
    return { fontSize: css.fontSize, font: css.fontFamily, lineHeight: parseFloat(css.lineHeight),
      density: node.dataset.density, theme: node.dataset.theme, indent: node.dataset.paragraphIndent };
  });
  assert.equal(render.fontSize, "25px");
  assert.match(render.font, /Noto Sans SC/);
  assert.equal(render.lineHeight, 49.5);
  assert.equal(render.density, "comfortable");
  assert.equal(render.theme, "paper");
  assert.equal(render.indent, "two");
  assert.equal(await reader.evaluate((node) => getComputedStyle(node).filter), "brightness(1.19)");

  await page.keyboard.press("h");
  await button(page, "排版与主题设置").tap();
  const dialog = page.getByRole("dialog", { name: "阅读排版设置" });
  await button(dialog, "标准").tap();
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).preferences.density === "standard", key);
  await button(dialog, "收起排版设置").tap();
  await button(page, "返回书架").tap();
  await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "设置", exact: true }).tap();
  await openTypography();
  const readerChange = { ...adjusted, density: "standard" };
  await displayed(readerChange);
  const savedProgress = await record(progressKey);
  assert.ok(savedProgress, "opening the public book should save its reading position");

  await page.evaluate((key) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, data) {
      if (name === key && window.__blockReaderDefaults) throw new DOMException("Fixture write denied", "QuotaExceededError");
      return write.call(this, name, data);
    };
    window.__blockReaderDefaults = true;
  }, key);
  const error = settings.getByRole("status").filter({ hasText: "排版未保存，请重试。" });
  await size.press("ArrowRight");
  await error.waitFor();
  await displayed(readerChange);
  await light.press("ArrowLeft");
  await displayed(readerChange);
  await settings.getByText("书籍原设", { exact: true }).tap();
  await displayed(readerChange);
  assert.deepEqual(await prefs(), readerChange);
  assert.equal(await settings.getByText(/^已恢复全书/).count(), 0);
  await page.evaluate(() => { window.__blockReaderDefaults = false; });
  await size.press("ArrowRight");
  await settings.getByText("书籍原设", { exact: true }).tap();
  const retried = { ...readerChange, fontSize: 26, fontFamily: "book" };
  await displayed(retried);
  await error.waitFor({ state: "hidden" });
  assert.deepEqual(await prefs(), retried);

  await page.setViewportSize({ width: 1280, height: 900 });
  await displayed(retried);
  assert.ok(await checkFit());
  await page.screenshot({ path: path.join(screenshots, "reader-default-typography-1280.png") });
  const reset = button(settings, "恢复默认");
  const confirm = page.getByRole("alertdialog", { name: "恢复全书阅读默认？" });
  const resetWith = async (action) => {
    await reset.tap();
    await button(confirm, action).tap();
    await confirm.waitFor({ state: "hidden" });
  };
  await resetWith("取消");
  await displayed(retried);
  assert.deepEqual(await prefs(), retried);
  await page.evaluate(() => { window.__blockReaderDefaults = true; });
  await resetWith("确认恢复");
  await settings.getByText("恢复默认失败，请重试。", { exact: true }).waitFor();
  assert.equal(await settings.getByText(/^已恢复全书/).count(), 0);
  await displayed(retried);
  assert.deepEqual(await prefs(), retried);
  await page.evaluate(() => { window.__blockReaderDefaults = false; });

  await resetWith("确认恢复");
  await settings.getByText("已恢复全书阅读默认排版", { exact: true }).waitFor();
  await displayed(defaultPrefs);
  assert.deepEqual(await prefs(), defaultPrefs);
  assert.equal(await record(bookKey), savedBook);
  assert.equal(await record(progressKey), savedProgress);
  assert.equal(await record(appearanceKey), appearance);
  await page.setViewportSize({ width: 360, height: 800 });
  const partial = JSON.stringify({ schema: 1, preferences: { theme: "paper" } });
  await page.evaluate(({ key, partial }) => localStorage.setItem(key, partial), { key, partial });
  await page.reload();
  await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "设置", exact: true }).tap();
  await openTypography();
  await size.waitFor();
  await displayed(defaultPrefs);
  assert.equal(await record(key), partial);
  await size.press("ArrowRight");
  assert.deepEqual(await prefs(), { ...defaultPrefs, theme: "paper", fontSize: 20 });
  assert.equal(await record(bookKey), savedBook);
  assert.equal(await record(appearanceKey), appearance);
}

async function withFixturePage(browser, setup, work, { hasTouch = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce", hasTouch });
  try {
    const page = await context.newPage();
    configurePage(page);
    const assertClean = watchPage(page, true);
    await setup?.(page);
    await work(page);
    assertClean();
  } finally {
    await context.close();
  }
}

export async function runBrowser(browser, screenshots, { settingsOnly = false } = {}) {
  const server = await preview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  try {
    await fs.mkdir(screenshots, { recursive: true });
    if (!settingsOnly) {
      await withFixturePage(browser, null, async (page) => {
        await page.goto(url);
        await stage("four-viewport grid and action geometry", () => verifyResponsive(page, screenshots));
      });
    }
    await withFixturePage(browser, (page) => page.addInitScript(() => {
      // Inspect the rendered book in this public fixture without changing production shadow access.
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (options) {
        return attach.call(this, this.classList.contains("reader-content-host")
          ? { ...options, mode: "open" } : options);
      };
    }), async (page) => {
      await page.goto(url);
      await stage("settings surfaces and independent defaults", () => verifySettings(page, screenshots));
    }, { hasTouch: true });
    if (settingsOnly) return;
    await withFixturePage(browser, async (page) => {
      await page.addInitScript(() => {
        if (localStorage.getItem("atha.demo.books.v1") === null) {
          localStorage.setItem("atha.demo.books.v1", JSON.stringify([{
            id: "e".repeat(64), title: "Atha Fixture Target", authors: ["Morgan Fixture"],
            hasCover: false, hasCustomCover: false, importedAt: 1, prepared: true, favorite: false,
          }]));
        }
      });
    }, async (page) => {
      await page.goto(url);
      const [target, control] = await stage("browser demo import", async () => {
        await waitForCount(page, 1);
        const [target] = await readBooks(page);
        const control = await importBook(page, [target], () => button(shelf(page), "导入").click());
        assert.equal(control.title, "新入书斋：数字文献装帧随笔");
        return [target, control];
      });
      await exerciseShelf(page, target, control);
    });
  } finally {
    await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, target, ...args] = process.argv.slice(2);
  try {
    if (mode === "settings" && target && args.length === 0) {
      const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
      try {
        await runBrowser(browser, target, { settingsOnly: true });
        console.log("Chromium application settings fixture passed.");
      } finally {
        await browser.close();
      }
    } else if (mode === "native" && args.length === 3) {
      const [processId, controlPath, powershell] = args;
      const bookPath = process.env.ATHA_SHELF_GATE_EPUB;
      delete process.env.ATHA_SHELF_GATE_EPUB;
      await runNative(target, processId, bookPath, controlPath, powershell);
    } else if (mode === "browser" && args.length === 1) {
      const browser = await chromium.connectOverCDP(target, { timeout });
      try {
        await runBrowser(browser, args[0]);
        console.log("Chromium production shelf fixture passed (not WebView2).");
      } finally {
        await browser.close();
      }
    } else {
      throw new Error("invalid shelf driver arguments");
    }
  } catch (error) {
    // Playwright diagnostics may contain private EPUB titles, identities, or
    // resource URLs. Expose only the fixed native stage, never the raw cause.
    console.error(mode === "native"
      ? error instanceof ShelfStageError ? error.message : "Native shelf driver could not attach or initialize."
      : error);
    process.exitCode = 1;
  }
}
