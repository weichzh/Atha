// Build reader/app once, then run this alongside the other Chromium reader checks.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const artifacts = process.env.ATHA_THEME_EVIDENCE ?? fileURLToPath(new URL(
  "../../../artifacts/local/audits/reader-day-night-themes/", import.meta.url,
));
const address = { host: "127.0.0.1", port: 0, strictPort: true };
const server = await preview({ root: appRoot, preview: address });
const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
const application = "atha.reader.application.v1";
const progress = "atha.reader.progress.a1b2c3d4e5f60718.v1";
const palette = {
  light: ["rgb(250, 249, 245)", "rgb(26, 25, 22)", "light"],
  paper: ["rgb(244, 239, 228)", "rgb(38, 33, 26)", "light"],
  dark: ["rgb(20, 20, 19)", "rgb(232, 227, 217)", "dark"],
  "warm-dark": ["rgb(43, 34, 28)", "rgb(234, 219, 198)", "dark"],
};
const title = "卷首手记";
const paragraphs = Array.from({ length: 120 }, (_, i) =>
  `第 ${i + 1} 段：晨光沿着回廊移动，潮水退去以后，石阶上还留着海风和青苔的气息。`);
const authored = `
  p { --authored-tone: light; }
  @media (prefers-color-scheme: dark) { p { --authored-tone: dark; letter-spacing: .12em } }`;
const read = (page, key = application) => page.evaluate(key => localStorage.getItem(key), key);
const settings = page => page.getByRole("dialog", { name: "阅读排版设置" });
const group = (page, name) => settings(page).getByRole("radiogroup", { name, exact: true });
const choice = (page, name, label) => group(page, name).getByRole("radio", { name: label, exact: true });
const current = (page, label) => choice(page, "当前书页色调", label);
const radioLabel = locator => locator.locator("..").locator("label");
const choose = async locator => {
  await radioLabel(locator).click();
  await locator.page().waitForFunction(el => el.checked, await locator.elementHandle());
};
const settled = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))));
const screenshot = (page, name) => page.screenshot({ path: join(artifacts, name + ".png"), scale: "css" });
const sectionPage = page => page.locator(".running-foot").getByText(/^本节 \d+\//);
const open = async page => {
  await page.locator('[data-shelf-area="catalog"]').first().click();
  await page.waitForSelector('.reader-root[data-screen-ready="true"]');
};
const openSettings = async page => {
  if (!(await page.locator(".reader-top-bar").isVisible())) await page.keyboard.press("h");
  await page.getByRole("button", { name: "排版与主题设置" }).click();
  await settings(page).waitFor();
};
const closeSettings = async page => {
  await settings(page).getByRole("button", { name: /^(关闭面板|关闭)$/ }).click();
  await settings(page).waitFor({ state: "hidden" });
};
const toggle = async (page, target) => {
  await page.getByRole("button", { name: `切换${target}模式`, exact: true }).click();
};
async function assertPalette(page, name) {
  await page.waitForFunction(({ name, expected }) => {
    const root = document.querySelector(".reader-root");
    if (root?.dataset.readerTheme !== name) return false;
    const book = window.themeTestShadow?.querySelector(".book");
    const paragraph = book?.querySelector("p");
    if (!paragraph) return false;
    const frame = document.querySelector(".reader-frame");
    const css = getComputedStyle(paragraph);
    return [
      getComputedStyle(frame).backgroundColor, css.color, getComputedStyle(book).colorScheme,
      css.getPropertyValue("--authored-tone").trim(), getComputedStyle(root).colorScheme,
    ].every((actual, i) => actual === expected[i === 0 ? 0 : i === 1 ? 1 : 2]);
  }, { name, expected: palette[name] });
}
async function containsPoint(page, offset) {
  await page.waitForFunction(offset => {
    const book = window.themeTestShadow.querySelector(".book");
    const page = document.querySelector(".reader-frame");
    const bounds = page.getBoundingClientRect();
    const walk = document.createTreeWalker(book, NodeFilter.SHOW_TEXT);
    for (let node; (node = walk.nextNode()); ) {
      if (offset >= node.length) { offset -= node.length; continue; }
      const range = new Range();
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      return [...range.getClientRects()].some(rect =>
        rect.right > bounds.left && rect.left < bounds.right &&
        rect.bottom > bounds.top && rect.top < bounds.bottom);
    }
    return false;
  }, offset);
}
async function readWrites(page) {
  await settled(page);
  return page.evaluate(() => [window.themeLayoutTouches, window.themePreferenceWrites]);
}

let browser;
try {
  await mkdir(artifacts, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage({
    viewport: { width: 360, height: 800 }, hasTouch: true, deviceScaleFactor: 2,
    reducedMotion: "reduce", colorScheme: "light",
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(key => {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      const shadow = attach.call(this, options);
      if (this.classList.contains("reader-content-host")) window.themeTestShadow = shadow;
      return shadow;
    };
    window.themeLayoutTouches = 0;
    window.themePreferenceWrites = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) {
        if (window.failThemeSave) throw new DOMException("injected test failure", "QuotaExceededError");
        window.themePreferenceWrites++;
      }
      return setItem.call(this, name, value);
    };
  }, application);
  await page.route("**/demo/ch1.xhtml", route => route.fulfill({
    contentType: "application/xhtml+xml",
    body: `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title><style>${authored}</style></head><body>${paragraphs.map(text => `<p>${text}</p>`).join("")}</body></html>`,
  }));
  await page.goto(base);
  const standard = { theme: "system", brightness: 85, fontSize: 19, fontFamily: "book", density: "standard" };
  const seed = prefs => page.evaluate(({ prefs, application }) => {
    localStorage.setItem(application, JSON.stringify({ schema: 1, preferences: prefs }));
    localStorage.setItem("atha.app.appearance.v1", JSON.stringify({ schema: 1, theme: "dark" }));
  }, { prefs, application });
  await seed({ ...standard, theme: "paper" });
  const old = await read(page);
  await page.reload();
  await open(page);
  await assertPalette(page, "paper");
  assert.equal(await read(page), old, "opening an old record must not backfill defaults");
  assert.equal(await page.locator("html").getAttribute("data-app-theme"), "dark");
  assert.equal(await page.locator(".reader-frame").evaluate(el => getComputedStyle(el).getPropertyValue("--reader-brightness").trim()), "0.85");
  await page.keyboard.press("PageDown");
  await sectionPage(page).filter({ hasText: /^本节 2\// }).waitFor();
  const startingPoint = JSON.parse(JSON.parse(await read(page, progress)).locator).start.offset;
  await containsPoint(page, startingPoint);
  await openSettings(page);
  await group(page, "日间默认").waitFor();
  await settled(page);
  await page.evaluate(() => {
    const shadow = window.themeTestShadow;
    const reader = document.querySelector(".reader");
    new MutationObserver(records => { window.themeLayoutTouches += records.length; })
      .observe(reader, { attributes: true, attributeFilter: ["style"] });
    new MutationObserver(records => { window.themeLayoutTouches += records.length; })
      .observe(shadow, { childList: true, characterData: true, subtree: true });
  });
  const originalBounds = await settings(page).boundingBox();
  const originalWrites = await readWrites(page);
  await choose(choice(page, "日间默认", "暖纸"));
  await choose(choice(page, "夜间默认", "暖暗"));
  assert.deepEqual(await readWrites(page), [originalWrites[0], originalWrites[1] + 2],
    "inactive defaults update storage without touching pagination or book CSS");
  await assertPalette(page, "paper");
  await containsPoint(page, startingPoint);

  // The clips are real separately colored sheets; checked state is a fill and checkmark.
  for (const [label, theme] of [["浅白", "light"], ["暖纸", "paper"], ["深色", "dark"], ["暖暗", "warm-dark"]]) {
    const item = choice(page, theme === "light" || theme === "paper" ? "日间默认" : "夜间默认", label);
    assert.deepEqual(await radioLabel(item).evaluate(el => {
      const swatch = getComputedStyle(el.querySelector(".theme-swatch"));
      const button = getComputedStyle(el);
      const { width, height } = el.getBoundingClientRect();
      return [swatch.backgroundColor, swatch.color, button.borderWidth, button.outlineStyle, width >= 44 && height >= 44];
    }), [...palette[theme].slice(0, 2), "0px", "none", true]);
  }
  for (const radio of await group(page, "当前书页色调").getByRole("radio").all()) {
    const { width, height } = await radioLabel(radio).boundingBox();
    assert.ok(width >= 44 && height >= 44, `undersized current control: ${width} × ${height}`);
  }
  await screenshot(page, "day-settings-360");
  const saved = await read(page);
  const savedPrefs = JSON.parse(saved).preferences;
  assert.deepEqual(savedPrefs, { ...standard, theme: "paper", dayTheme: "paper", nightTheme: "warm-dark" });

  await page.evaluate(() => { window.failThemeSave = true; });
  await radioLabel(choice(page, "夜间默认", "深色")).click();
  await settings(page).getByText("未能保存阅读主题，请重试。").waitFor();
  assert.equal(await choice(page, "夜间默认", "暖暗").isChecked(), true);
  assert.equal(await read(page), saved);
  assert.deepEqual(await readWrites(page), [originalWrites[0], originalWrites[1] + 2]);
  await radioLabel(current(page, "暖暗")).click();
  await settings(page).getByText("未能保存阅读主题，请重试。").waitFor();
  assert.equal(await current(page, "暖纸").isChecked(), true);
  await assertPalette(page, "paper");
  await containsPoint(page, startingPoint);
  await page.evaluate(() => { window.failThemeSave = false; });
  await choice(page, "夜间默认", "暖暗").focus();
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).preferences.nightTheme === "dark", application);
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).preferences.nightTheme === "warm-dark", application);

  // The #41 composition uses Bits Tabs with a fixed panel; both branches share this probe.
  if (process.argv.includes("--fixed-panel")) {
    for (const tab of ["本书", "CSS", "默认"]) {
      await settings(page).getByRole("tab", { name: tab, exact: true }).click();
      assert.deepEqual(await settings(page).boundingBox(), originalBounds, "scope must not move the panel");
    }
  }
  // Closing or switching scopes without making a choice never writes a preference.
  const beforeClose = await readWrites(page);
  await closeSettings(page);
  assert.equal((await readWrites(page))[1], beforeClose[1]);
  assert.equal(await read(page), saved);

  const beforeToggle = await readWrites(page);
  await toggle(page, "夜间");
  await assertPalette(page, "warm-dark");
  await containsPoint(page, startingPoint);
  assert.ok((await readWrites(page))[0] > beforeToggle[0]);
  await screenshot(page, "warm-page-360");
  await openSettings(page);
  await screenshot(page, "warm-settings-360");
  await closeSettings(page);
  await toggle(page, "日间");
  await assertPalette(page, "paper");
  await containsPoint(page, startingPoint);
  await openSettings(page);
  await choose(current(page, "跟随系统"));
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).preferences.theme === "system", application);
  await assertPalette(page, "paper");
  await closeSettings(page);
  const following = await read(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await assertPalette(page, "warm-dark");
  await containsPoint(page, startingPoint);
  await page.emulateMedia({ colorScheme: "light" });
  await assertPalette(page, "paper");
  await containsPoint(page, startingPoint);
  assert.equal(await read(page), following, "system changes never rewrite an explicit choice or defaults");

  await page.emulateMedia({ colorScheme: "dark" });
  await assertPalette(page, "warm-dark");
  await page.evaluate(() => {
    const observe = new MutationObserver(() => {
      const root = document.querySelector(".reader-root");
      if (!root) return;
      window.firstReaderPaint = [
        root.dataset.readerTheme, getComputedStyle(root.querySelector(".reader-frame")).backgroundColor,
      ];
      observe.disconnect();
    });
    // Begin after the current reader is gone; capture the next opening surface.
    window.watchNextPaper = () => observe.observe(document.getElementById("app"), { childList: true, subtree: true });
  });
  await page.getByRole("button", { name: "返回书架", exact: true }).click();
  await page.locator(".reader-root").waitFor({ state: "hidden" });
  await page.evaluate(() => window.watchNextPaper());
  await open(page);
  assert.deepEqual(await page.evaluate(() => window.firstReaderPaint), ["warm-dark", palette["warm-dark"][0]]);
  await assertPalette(page, "warm-dark");
  await containsPoint(page, startingPoint);
  assert.equal(await read(page), following);
  // Real first opens on old records, not just the storage parser.
  for (const [theme, system, expected] of [
    ["system", "light", "light"], ["system", "dark", "dark"], ["light", "dark", "light"], ["dark", "light", "dark"],
  ]) {
    await page.goto(base);
    await page.emulateMedia({ colorScheme: system });
    await seed({ ...standard, theme });
    const raw = await read(page);
    await open(page);
    await assertPalette(page, expected);
    assert.equal(await read(page), raw);
  }
  assert.deepEqual(errors, []);
  console.log("Reader palettes: real colors, source scheme, no inactive relayout, rollback, keyboard, Locator, first paint and reopen OK");
} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
