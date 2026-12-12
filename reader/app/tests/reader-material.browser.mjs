// Run after vite build. All books, preferences and messages are demo fixtures.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";
import { chooseShelfOrder } from "./fixtures/shelf-toolbar.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = new URL("../../../artifacts/local/material-expressive/", import.meta.url);
await mkdir(output, { recursive: true });
const server = await preview({ root, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true });
const stop = () => new Promise(resolve => server.httpServer.close(resolve));

async function perform(width, height, theme) {
  const suffix = `${width}-${theme}`;
  const page = await browser.newPage({
    viewport: { width, height }, reducedMotion: "reduce", hasTouch: width < 900, colorScheme: theme,
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  const external = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (request.url().startsWith("http") && !request.url().startsWith(origin + "/")) external.push(request.url()); });
  const nav = page.getByRole("navigation", { name: "主导航" });
  const button = name => page.getByRole("button", { name, exact: true });
  const tab = name => page.getByRole("tab", { name, exact: true });
  const enter = name => nav.getByRole("button", { name }).click();
  const save = async name => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} fits ${width}`);
    await page.screenshot({ path: fileURLToPath(new URL(`${name}-${suffix}.png`, output)), animations: "disabled" });
  };
  const back = async () => assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  const waitReader = () => page.waitForFunction(() =>
    document.querySelector(".reader-root")?.dataset.screenReady === "true" && !document.querySelector(".opening-back"));
  try {
    await page.goto(origin + "/");
    await nav.waitFor();
    assert.deepEqual(await nav.getByRole("button").evaluateAll(buttons => buttons.map(
      button => button.getAttribute("aria-label") || button.textContent.trim()
    )), [...(width >= 900 ? ["展开主导航"] : []), "书架", "记忆", "设置"]);
    const navBounds = await nav.boundingBox();
    if (width < 900) assert.deepEqual([navBounds.x, navBounds.width, navBounds.y + navBounds.height], [0, width, height]);
    else assert.ok(navBounds.x < 100 && navBounds.width <= 100);
    assert.equal(await nav.getByRole("button", { name: "书架" }).getAttribute("aria-current"), "page");

    const scope = page.getByRole("tablist", { name: "藏书范围" });
    const shelfSearch = page.getByRole("searchbox", { name: "搜索书名、作者、标签或系列" });
    await scope.getByRole("tab", { name: "收藏" }).click();
    await chooseShelfOrder(page, "书名", "Z–A");
    assert.equal(await scope.getByRole("tab", { name: "收藏" }).getAttribute("aria-selected"), "true");
    await scope.getByRole("tab", { name: "全部藏书" }).click();
    await shelfSearch.fill("潮汐");
    const book = page.locator("[data-shelf-open]").first();
    await book.waitFor();
    if (width < 900) {
      const field = await shelfSearch.boundingBox();
      const clear = await button("清空搜索").boundingBox();
      const importBook = await button("导入").boundingBox();
      assert.ok(field.width >= 110 && field.x + field.width <= clear.x && clear.height >= 44 &&
        field.y + field.height <= importBook.y, JSON.stringify({ field, clear, importBook }));
      await button("选择").click();
      const all = page.getByRole("group", { name: "批量选择" }).getByRole("button", { name: "全选" });
      await all.waitFor();
      assert.deepEqual(await button("导入").boundingBox(), importBook, "entering selection keeps Import in place");
      const resultCount = await page.getByText("已选 0 册", { exact: true }).boundingBox();
      assert.ok(resultCount.x + resultCount.width <= importBook.x, "selected count remains visible beside Import");
      await button("退出选择").click();
    }
    await save("shelf");
    const fab = button("展开最近在读");
    await fab.click();
    const drawer = page.getByRole("dialog", { name: "最近在读" });
    await drawer.waitFor();
    await back();
    await drawer.waitFor({ state: "hidden" });
    assert.ok(await fab.evaluate(el => document.activeElement === el));

    await enter("记忆");
    const memory = page.getByRole("main", { name: "记忆" });
    await memory.locator(".hit-open").first().waitFor();
    await save("memory");
    await memory.getByRole("button", { name: "挑书" }).click();
    const picker = page.getByRole("dialog", { name: "挑书" });
    await picker.getByRole("searchbox").fill("潮汐");
    await picker.locator(".picker-row").filter({ hasText: "潮汐" }).waitFor();
    await back();
    await picker.waitFor({ state: "hidden" });
    const hit = memory.locator(".hit-open").first();
    await hit.click();
    await button("更多操作").click();
    await page.getByRole("menuitem", { name: "历史快照" }).click();
    await page.getByRole("dialog", { name: "原文历史快照" }).waitFor();
    await save("snapshot");
    await back();
    await button("更多操作").waitFor();
    await back();
    assert.ok(await hit.evaluate(el => document.activeElement === el));

    await enter("设置");
    await save("settings");
    await page.locator("[data-setting=typography]").click();
    const slider = page.getByRole("slider", { name: "页面字号" });
    await slider.focus();
    const initial = Number(await slider.getAttribute("aria-valuenow"));
    await page.keyboard.press("ArrowRight");
    const done = initial + 1;
    const savedFont = () => page.evaluate(() => JSON.parse(localStorage.getItem("atha.reader.application.v1")).preferences.fontSize);
    assert.equal(await savedFont(), done);
    if (width < 900) {
      const cdp = await page.context().newCDPSession(page);
      const track = await slider.locator("xpath=ancestor::*[contains(@class,'mtrl-slider')][last()]").boundingBox();
      assert.ok(track, "slider track");
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: track.x + track.width * 0.6, y: track.y + track.height / 2 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: track.x + track.width * 0.85, y: track.y + track.height / 2 }] });
      assert.equal(await savedFont(), done, "drag does not write");
      await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await cdp.detach();
      assert.equal(await savedFont(), done, "cancel does not write");
      assert.equal(Number(await slider.getAttribute("aria-valuenow")), done, "cancel restores readout");
    }
    await save("typography");
    await button("恢复默认").click();
    const alert = page.getByRole("alertdialog", { name: "恢复全书阅读默认？" });
    await alert.waitFor();
    await back();
    await alert.waitFor({ state: "hidden" });
    assert.equal(await savedFont(), done);

    await enter("书架");
    await book.click();
    await waitReader();
    if (!(await button("排版与主题设置").isVisible())) await page.keyboard.press("h");
    await save("reader");
    const progressTrigger = button("进度");
    for (const action of ["目录与全书搜索", "打开笔记与对话", "进度", "排版与主题设置"]) {
      const bounds = await button(action).boundingBox();
      assert.ok(bounds.width >= 44 && bounds.height >= 44 && bounds.x >= 0 && bounds.x + bounds.width <= width);
    }
    if (width >= 900) {
      await page.emulateMedia({ forcedColors: "active" });
      await button("目录与全书搜索").focus();
      assert.ok(await button("目录与全书搜索").evaluate(el =>
        getComputedStyle(el).forcedColorAdjust === "auto" && getComputedStyle(el).outlineStyle === "solid"));
      await page.emulateMedia({ forcedColors: "none" });
    }
    await button("目录与全书搜索").focus();
    for (const action of ["打开笔记与对话", "进度"]) {
      await page.keyboard.press("ArrowRight");
      assert.ok(await button(action).evaluate(el => document.activeElement === el), `toolbar arrow to ${action}`);
    }
    await page.keyboard.press("Enter");
    const progress = page.getByRole("dialog", { name: "阅读进度", exact: true });
    await progress.waitFor();
    await save("reader-progress");
    await page.keyboard.press("Escape");
    await progress.waitFor({ state: "hidden" });
    assert.ok(await progressTrigger.evaluate(el => document.activeElement === el));
    await button("目录与全书搜索").click();
    await tab("全书搜索").click();
    await page.getByRole("searchbox", { name: "搜索本书正文" }).fill("潮汐");
    await button("搜索").click();
    await page.locator(".search-hit-row").first().waitFor();
    await save("reader-search");
    await back();
    if (!(await button("排版与主题设置").isVisible())) await page.keyboard.press("h");
    await button("排版与主题设置").click();
    const settings = page.getByRole("dialog", { name: "阅读排版设置" });
    if (width < 900) {
      await settings.getByText("阅读排版设置", { exact: true }).waitFor();
      const handle = settings.getByRole("button", { name: "关闭面板", exact: true });
      assert.equal(await handle.count(), 1);
      assert.equal(await settings.getByRole("button", { name: /^(关闭|收起排版设置)$/ }).count(), 0);
      const track = (name) => settings.getByRole("slider", { name }).evaluate(
        (slider) => slider.closest(".mtrl-slider").getBoundingClientRect().toJSON());
      const font = await track("页面字号");
      const brightness = await track("画面亮度");
      assert.ok(font.width > 220 && brightness.width > 220 && brightness.y > font.y, JSON.stringify({ font, brightness }));
      await save("reader-default-settings");
    }
    await settings.getByRole("tab", { name: "本书" }).click();
    await save("reader-book-settings");
    await settings.getByRole("button", { name: width < 900 ? "关闭面板" : "关闭", exact: true }).click();
    await settings.waitFor({ state: "hidden" });
    if (!(await button("打开笔记与对话").isVisible())) await page.keyboard.press("h");
    await button("打开笔记与对话").click();
    await page.getByRole("complementary", { name: "笔记列表" }).waitFor();
    await button("导出笔记").click();
    await page.getByRole("menuitem", { name: "导出全书笔记" }).waitFor();
    await back();
    await save("notes");
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(`${suffix}: navigation, shelf, recent, memory, snapshots, typography, reader, search and notes`);
  } catch (error) {
    await page.screenshot({ path: fileURLToPath(new URL(`failure-${suffix}.png`, output)) });
    console.error(JSON.stringify(await page.locator("dialog[open]").evaluateAll(nodes =>
      nodes.map(node => ({ name: node.getAttribute("aria-label"),
        tabs: [...node.querySelectorAll("[role=tab]")].map(tab => [tab.textContent, tab.getAttribute("aria-selected")]),
        inputs: [...node.querySelectorAll("input")].map(input => [input.outerHTML, input.getBoundingClientRect().toJSON()]),
      })))));
    throw error;
  } finally {
    await page.close();
  }
}

try {
  const compactOnly = process.argv.includes("--compact");
  await perform(320, 760, "light");
  if (!compactOnly) await perform(1440, 900, "dark");
} finally {
  await browser.close();
  await stop();
}
