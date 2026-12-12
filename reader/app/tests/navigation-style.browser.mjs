// From any directory: build reader/app, then node reader/app/tests/navigation-style.browser.mjs.
// The production bundle covers settings, first frame and responsive shells. One Vite source
// session also drives the preference directly, without adding a test API to the product.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import { buildDemoMessageSeed } from "../src/lib/data/demo-seed.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = new URL("../../../artifacts/local/navigation-style/", import.meta.url);
await mkdir(out, { recursive: true });
const localhost = { host: "127.0.0.1", port: 0, strictPort: true };
const production = await preview({ root, preview: localhost });
const url = server => `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true });
const profile = await mkdtemp(fileURLToPath(new URL("profile-", out)));
let dev, persistent;

const nav = page => page.getByRole("navigation", { name: "主导航" });
const button = (parent, name) => parent.getByRole("button", { name, exact: true });
const choose = (page, label, value) => page.getByRole("radiogroup", { name: label }).getByText(value, { exact: true }).click();
const styleGroup = "主导航风格";
const waitStyle = (page, style) => page.locator(`.app-frame[data-ui-style="${style}"]`).waitFor();
const shot = (page, name) => page.screenshot({ path: fileURLToPath(new URL(name + ".png", out)), animations: "disabled" });
const errors = [];
const observePage = page => {
  page.setDefaultTimeout(6000);
  page.on("pageerror", error => errors.push(error.message));
  return page;
};
const paper = JSON.stringify({ schema: 1, preferences: {
  theme: "paper", dayTheme: "paper", nightTheme: "warm-dark", brightness: 94,
  fontSize: 24, fontFamily: "serif", density: "comfortable",
} });

async function settingsAndShells() {
  const launch = async () => {
    persistent = await chromium.launchPersistentContext(profile, {
      viewport: { width: 390, height: 844 }, reducedMotion: "reduce", colorScheme: "dark",
    });
    return observePage(persistent.pages()[0]);
  };
  let page = await launch();
  await page.addInitScript((paper) => {
    localStorage.setItem("atha.ui.prefs.v1", JSON.stringify({ readerChromeStyle: "minimal", shelfMobileColumns: 4 }));
    localStorage.setItem("atha.reader.application.v1", paper);
  }, paper);
  const observeNavigation = () => {
    // Observe every insertion, starting before the product runs: a restored classic
    // shell must never have mounted Material navigation, even for a single frame.
    window.firstNavs = [];
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        const sel = ".classic-navigation, m-navigation-rail, m-navigation-bar";
        const found = [node, ...node.querySelectorAll(sel)].filter(n => n.matches(sel));
        window.firstNavs.push(...found.map(n => n.matches(".classic-navigation") ? "classic" : "material"));
      }
    }).observe(document, { childList: true, subtree: true });
  };
  await page.addInitScript(observeNavigation);
  await page.goto(url(production));
  await waitStyle(page, "material");
  await button(nav(page), "设置").click();
  await button(page, "搜索设置项").click();
  await page.getByRole("searchbox", { name: "搜索设置" }).fill("风格");
  await page.locator("[data-setting=appearance]").click();
  const detail = await page.locator(".settings-detail").elementHandle();
  await choose(page, "应用外观模式", "浅色");
  await choose(page, styleGroup, "经典");
  await waitStyle(page, "classic");
  assert.equal(await detail.evaluate(node => node.isConnected), true);
  assert.equal(await button(nav(page), "设置").getAttribute("aria-current"), "page");
  assert.equal(await page.getByRole("radio", { name: "浅色" }).isChecked(), true);
  await shot(page, "settings-classic-phone");
  for (const style of ["Material 3", "经典"]) await choose(page, styleGroup, style);
  await page.evaluate(() => window.__athaHandleBack());
  assert.equal(await page.getByRole("searchbox", { name: "搜索设置" }).inputValue(), "风格");
  assert.equal(await page.locator("[data-setting=appearance]").evaluate(el => el === document.activeElement), true);
  assert.deepEqual(await page.evaluate(() => {
    const ui = JSON.parse(localStorage.getItem("atha.ui.prefs.v1"));
    return [ui.uiStyle, ui.readerChromeStyle, ui.shelfMobileColumns, localStorage.getItem("atha.reader.application.v1"), document.documentElement.dataset.themeMode];
  }), ["classic", "minimal", 4, paper, "light"]);
  await persistent.close();
  page = await launch();
  await page.addInitScript(observeNavigation);
  await page.addInitScript(() => { window.AthaSystemBars = { postMessage() {} }; });
  await page.goto(url(production));
  await nav(page).waitFor();
  assert.deepEqual(await page.evaluate(() => [...new Set(window.firstNavs)]), ["classic"]);
  assert.equal(await button(nav(page), "书架").getAttribute("aria-current"), "page");

  const sendInsets = imeVisible => page.evaluate(imeVisible => {
    const appInsets = { top: 16, left: 12, right: 18, bottom: 20 };
    window.AthaSystemBars.onmessage({ data: JSON.stringify({
      ...appInsets, appInsets, imeVisible, hostWidth: innerWidth, hostHeight: innerHeight,
    }) });
  }, imeVisible);
  await sendInsets(false);
  for (const [width, height, side] of [[390,844,0], [844,390,84], [920,740,84], [1280,520,84], [1280,800,232]]) {
    await page.setViewportSize({ width, height });
    const bar = await nav(page).boundingBox();
    assert.ok(bar);
    const action = button(nav(page), "设置");
    for (const target of [button(nav(page), "书架"), button(nav(page), "记忆"), action, button(page, "展开最近在读")]) {
      const b = await target.boundingBox();
      assert.ok(b && b.x >= 12 && b.y >= 16 && b.x+b.width <= width-18 && b.y+b.height <= height-20, JSON.stringify(b));
      await target.click({ trial: true });
    }
    if (side) {
      assert.deepEqual([bar.x, bar.y, bar.width, bar.height], [0, 0, side+12, height]);
      assert.ok((await page.locator(".book-grid").boundingBox()).x >= bar.width);
    } else {
      assert.deepEqual([bar.x, height-bar.y-bar.height], [24, 30]);
      const fab = await button(page, "展开最近在读").boundingBox();
      assert.ok(fab.y + fab.height < bar.y);
    }
    await shot(page, `classic-${width}x${height}`);
    if (width < 900) {
      await button(page, "选择").click();
      assert.equal(await nav(page).count(), side ? 1 : 0);
      const actions = await page.locator(".shelf-actions").boundingBox();
      if (side) assert.ok(actions.x >= bar.width);
      assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
      await page.locator(".shelf-actions").waitFor({ state: "hidden" });
      const search = page.getByRole("searchbox");
      await search.fill("潮汐");
      await sendInsets(true);
      assert.equal(await nav(page).count(), 0);
      assert.equal(await button(page, "展开最近在读").count(), 0);
      await sendInsets(false);
      await nav(page).waitFor();
      assert.equal(await search.inputValue(), "潮汐");
      await search.fill("");
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  await button(nav(page), "设置").click();
  await choose(page, "应用外观模式", "跟随系统");
  assert.equal(await page.locator(".classic-navigation").evaluate(n => getComputedStyle(n).backgroundColor), "rgb(27, 27, 28)");
  const sharedFill = () => page.locator(".app-frame").evaluate(n => getComputedStyle(n).backgroundColor);
  const fill = await sharedFill();
  await choose(page, styleGroup, "Material 3");
  assert.equal(await sharedFill(), fill, "classic palette belongs only to navigation");
  await button(nav(page), "展开主导航").click();
  await button(nav(page), "收起主导航").waitFor();
  assert.equal((await nav(page).boundingBox()).width, 280);
  assert.ok((await page.locator(".settings-layout").boundingBox()).x >= 292);
  await button(nav(page), "收起主导航").click();
  await shot(page, "material-dark-wide");
  for (const [width,height] of [[900,440], [844,390], [320,640]]) {
    await page.setViewportSize({ width, height });
    for (const name of ["书架", "记忆", "设置"]) await button(nav(page), name).click({ trial: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await shot(page, `material-${width}x${height}`);
  }
  assert.equal(await page.evaluate(() => localStorage.getItem("atha.reader.application.v1")), paper);
  // A rejected storage write must leave both the actual shell and the radio group on Material.
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "atha.ui.prefs.v1") throw new DOMException("Storage full", "QuotaExceededError");
      return save.call(this, key, value);
    };
  });
  await choose(page, styleGroup, "经典");
  await page.getByText("未能保存主导航风格").waitFor();
  assert.equal(await page.getByRole("radio", { name: "Material 3" }).isChecked(), true);
  await waitStyle(page, "material");
  await persistent.close();
  persistent = null;
}

async function memoryRoundTrip() {
  dev = await createServer({ root, server: { ...localhost, hmr: false } });
  await dev.listen();
  const page = observePage(await browser.newPage({ viewport: { width: 844, height: 390 }, reducedMotion: "reduce" }));
  const seed = buildDemoMessageSeed();
  const conversation = seed.conversations[0];
  const original = conversation.messages[0];
  conversation.messages.push(...Array.from({ length: 36 }, (_, i) => ({
    ...conversation.messages[1], id: (100 + i).toString(16).padStart(32, "0"),
    text: "潮汐线观测记录 " + i, updatedAt: original.updatedAt + i,
  })));
  await page.addInitScript(seed => {
    localStorage.setItem("atha.ui.prefs.v1", JSON.stringify({ uiStyle: "classic" }));
    localStorage.setItem("atha.demo.messages.v1", JSON.stringify(seed));
  }, seed);
  await page.goto(url(dev));
  await button(nav(page), "记忆").click();
  const search = page.getByRole("searchbox", { name: "搜索笔记与回复" });
  await search.fill("潮汐线");
  const rows = page.locator(".hit-row");
  await page.waitForFunction(() => document.querySelectorAll(".hit-row").length >= 36 &&
    document.querySelector(".memory-hits h2")?.textContent === "搜索笔记与回复");
  await page.evaluate(() => scrollTo({ top: 480, behavior: "instant" }));
  const y = await page.evaluate(() => scrollY);
  assert.ok(y >= 400);
  const memory = await page.locator(".memory-shell").elementHandle();
  const first = await rows.first().elementHandle();
  for (const style of ["material", "classic"]) {
    await page.evaluate(async style => {
      const { uiPrefs } = await import("/src/lib/data/ui-prefs.svelte.ts");
      if (!uiPrefs.setUiStyle(style)) throw new Error("fixture cannot change UI style");
    }, style);
    await waitStyle(page, style);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.equal(await memory.evaluate(n => n.isConnected), true);
    assert.equal(await first.evaluate(n => n.isConnected), true);
    assert.equal(await page.evaluate(() => scrollY), y);
    assert.equal(await search.inputValue(), "潮汐线");
    assert.equal(await button(nav(page), "记忆").getAttribute("aria-current"), "page");
    await shot(page, `memory-scrolled-${style}`);
  }
  console.log(`Memory: ${await rows.count()} hits; classic → Material 3 → classic at scrollY=${y}.`);
  await page.close();
}

try {
  await settingsAndShells();
  await memoryRoundTrip();
  assert.deepEqual(errors, []);
  console.log("Navigation style, first mount, independent preferences, Back, safe areas and viewport checks passed (Chromium).");
} finally {
  await persistent?.close();
  await rm(profile, { recursive: true, force: true });
  await browser.close();
  await dev?.close();
  await new Promise(resolve => production.httpServer.close(resolve));
}
