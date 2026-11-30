import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

const primary = "a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const navButton = (page, name) => page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name, exact: true });
const visual = (locator) => locator.evaluate((node) => {
  const css = getComputedStyle(node);
  return {
    focus: node.matches(":focus-visible"),
    fill: css.backgroundColor,
    outline: css.outlineStyle === "none" ? 0 : parseFloat(css.outlineWidth),
    border: [css.borderTop, css.borderRight, css.borderBottom, css.borderLeft].map(line => line.startsWith("0px") ? "none" : line),
    shadow: css.boxShadow,
  };
});

function noFrame(before, after) {
  assert.equal(after.outline, 0);
  assert.deepEqual(after.border, before.border);
  assert.ok(!/(?:0px 0px 0px [1-9]|inset)/.test(after.shadow), after.shadow);
}

async function focus(page, target) {
  // Use keyboard modality even after testing pointer states.
  await page.keyboard.press("Tab");
  await target.focus();
  assert.equal((await visual(target)).focus, true);
}

async function launch(browser, url, theme, forcedColors = "none") {
  const page = await browser.newPage({
    viewport: { width: theme === "dark" ? 1280 : 390, height: 800 },
    colorScheme: theme, forcedColors, reducedMotion: "reduce",
  });
  page.setDefaultTimeout(6000);
  await page.addInitScript(({ theme, primary }) => {
    localStorage.setItem("atha.app.appearance.v1", JSON.stringify({ schema: 1, theme }));
    localStorage.setItem("atha.reader.application.v1", JSON.stringify({
      schema: 1, preferences: { theme, brightness: 100, density: "standard", fontFamily: "book", fontSize: 19 },
    }));
    if (!localStorage.getItem("atha.demo.shelf_groups.v1")) localStorage.setItem("atha.demo.shelf_groups.v1", JSON.stringify({
      groups: [{ id: "a".repeat(32), name: "对话试读" }],
      members: [{ id: primary, registration: "legacy:1764096000000", groupId: "a".repeat(32) }],
    }));
  }, { theme, primary });
  await page.goto(url);
  return page;
}

async function covers(page, captures, tag) {
  const folder = button(page, "对话试读 1 册");
  await folder.waitFor();
  const folderRest = await visual(folder);
  await focus(page, folder);
  noFrame(folderRest, await visual(folder));
  assert.ok(await folder.locator(".cover-focus-cue").isVisible());
  await button(page, "选择").click();
  const card = page.locator(".shelf-catalog .book-open-trigger").first();
  const cardRest = await visual(card);
  await card.click();
  const selected = await visual(card);
  noFrame(cardRest, selected);
  assert.equal(await card.getAttribute("aria-pressed"), "true");
  assert.ok(await card.locator(".book-selection-mark svg").isVisible());
  assert.equal(await card.locator(".cover-focus-cue").isVisible(), false);
  await focus(page, card);
  const focused = await visual(card);
  noFrame(cardRest, focused);
  for (const style of [focused, selected]) {
    assert.match(style.fill, /, 0\)$/, "a fill behind full artwork would look like a frame");
  }
  assert.ok(await card.locator(".cover-focus-cue").isVisible());
  assert.ok(await card.locator(".book-selection-mark svg").isVisible());
  assert.notEqual(
    await card.locator(".cover-focus-cue").evaluate(el => getComputedStyle(el).backgroundColor),
    await card.locator(".book-selection-mark").evaluate(el => getComputedStyle(el).backgroundColor),
  );
  await page.screenshot({ path: join(captures, `feedback-shelf-${tag}.png`) });
  await button(page, "退出选择").click();
}

async function feedback(browser, url, captures, theme) {
  const page = await launch(browser, url, theme);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    await covers(page, captures, theme);
    await navButton(page, "设置").click();
    await page.locator('[data-setting="shelf"]').click();
    const column = button(page, "2 列");
    const idle = await visual(column);
    const box = await column.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const down = await visual(column);
    noFrame(idle, down);
    assert.notEqual(idle.fill, down.fill);
    await page.mouse.up();
    const active = await visual(column);
    noFrame(idle, active);
    assert.equal(await column.getAttribute("aria-pressed"), "true");
    assert.notEqual(active.fill, down.fill);
    await focus(page, column);
    noFrame(active, await visual(column));
    assert.notEqual((await visual(column)).fill, active.fill);
    await page.screenshot({ path: join(captures, `feedback-settings-${theme}.png`) });

    await navButton(page, "记忆").click();
    const hit = page.locator(".hit-open").first();
    await hit.waitFor();
    await button(page, "选择记忆").click();
    const checkbox = page.getByRole("checkbox").first();
    const selectionLabel = page.locator(".hit-select").first();
    const unselected = await visual(selectionLabel);
    await checkbox.check();
    assert.equal(await checkbox.isChecked(), true);
    const selected = await visual(selectionLabel);
    await focus(page, checkbox);
    const checkboxFocus = await visual(selectionLabel);
    noFrame(unselected, checkboxFocus);
    assert.notEqual(checkboxFocus.fill, selected.fill);
    assert.ok(await selectionLabel.locator(".hit-check svg").isVisible());
    await page.screenshot({ path: join(captures, `feedback-memory-${theme}.png`) });
    await button(page, "退出选择").click();
    // This grouped title must still resolve its original source and open the thread.
    await hit.click();
    await page.getByRole("dialog").getByRole("button", { name: /跳回原书/ }).click();
    await page.locator(".workspace-overlay .pane-c").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("version"), primary);
    const editor = page.locator(".pane-c .ProseMirror");
    await editor.waitFor();
    const composer = page.locator(".pane-c .composer-pill");
    const before = await visual(composer);
    await focus(page, editor);
    const after = await visual(composer);
    noFrame(before, after);
    assert.equal(after.fill, theme === "dark" ? "rgb(64, 88, 101)" : "rgb(203, 223, 233)");
    await page.screenshot({ path: join(captures, `feedback-conversation-${theme}.png`) });
    await button(page.locator(".pane-c"), "关闭笔记工作区").click();
    await page.locator(".workspace-overlay").waitFor({ state: "hidden" });
    const returnToShelf = button(page, "返回书架");
    if (!await returnToShelf.isVisible()) await page.locator(".reader-content-host").click();
    const plain = await visual(returnToShelf);
    await focus(page, returnToShelf);
    const readerFocus = await visual(returnToShelf);
    noFrame(plain, readerFocus);
    assert.notEqual(plain.fill, readerFocus.fill);
    await page.screenshot({ path: join(captures, `feedback-reader-${theme}.png`) });
    assert.deepEqual(errors, []);
    console.log(`fill-only shelf, preferences, memory, reader and conversation: ${theme}`);
  } finally { await page.close(); }
}

async function forcedReaderChoice(page, captures) {
  await button(page, "对话试读 1 册").click();
  await page.locator(".shelf-catalog [data-shelf-open]").first().click();
  await page.locator(".reader-content-host").waitFor();
  const settings = button(page, "排版与主题设置");
  if (!await settings.isVisible()) await page.locator(".reader-content-host").click();
  await settings.click();
  const controls = page.getByRole("group", { name: "阅读控件" });
  const classic = button(controls, "经典");
  const minimal = button(controls, "极简");
  const mark = (choice) => choice.locator(".chrome-choice-mark");
  const rest = await visual(minimal);
  await focus(page, minimal);
  const focused = await visual(minimal);
  noFrame(rest, focused);
  assert.notEqual(rest.fill, focused.fill);
  assert.ok(await mark(classic).isVisible(), "classic must remain visibly selected with focus elsewhere");
  assert.equal(await mark(minimal).isVisible(), false);
  await page.screenshot({ path: join(captures, "feedback-reader-choice-forced.png") });
  await page.keyboard.press("Enter");
  assert.equal(await mark(classic).isVisible(), false);
  assert.ok(await mark(minimal).isVisible());
}

async function desktopMenu(browser, url, captures) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: "dark", reducedMotion: "reduce" });
  page.setDefaultTimeout(6000);
  try {
    await page.addInitScript(() => {
      localStorage.setItem("atha.app.appearance.v1", JSON.stringify({ schema: 1, theme: "dark" }));
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        transformCallback: () => 1,
        unregisterCallback() {},
        async invoke(command) {
          if (command === "list_library_shelf") return {
            books: [{
              id: "a".repeat(64), title: "菜单测试书", authors: [], prepared: true,
              hasCover: false, favorite: false, importedAt: 1, tags: [], subjects: [], series: [],
            }],
            grouping: { groups: [], members: [] },
          };
          if (command === "pending_library_book_deletions") return [];
          if (command === "plugin:event|listen") return 1;
          return null;
        },
      };
    });
    await page.goto(url);
    await button(page, "菜单测试书").click({ button: "right" });
    const menu = page.getByRole("menu");
    await menu.waitFor();
    await page.keyboard.press("ArrowDown");
    const item = page.locator(".menu-item[data-highlighted]");
    await item.waitFor();
    assert.equal((await visual(menu)).outline, 0);
    assert.equal((await visual(item)).outline, 0);
    assert.notEqual((await visual(item)).fill, "rgba(0, 0, 0, 0)");
    await page.screenshot({ path: join(captures, "feedback-menu-dark.png") });
    await page.keyboard.press("Escape");
  } finally { await page.close(); }
}

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const captures = fileURLToPath(new URL("../../../artifacts/local/manual-book-groups/folders/", import.meta.url));
const server = await preview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
let browser;
try {
  await mkdir(captures, { recursive: true });
  browser = await chromium.launch();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  for (const theme of ["light", "dark"]) await feedback(browser, url, captures, theme);
  await desktopMenu(browser, url, captures);
  const forced = await launch(browser, url, "light", "active");
  try {
    await covers(forced, captures, "forced");
    await forcedReaderChoice(forced, captures);
  }
  finally { await forced.close(); }
  console.log("forced colors preserve independent shelf and reader selection and focus");
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
