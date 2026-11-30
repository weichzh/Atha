// Build reader/app first. This exercises trusted Chromium input with only Tauri IPC mocked.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview as startPreview } from "vite";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const preview = await startPreview({ root: appRoot, preview: { host: "127.0.0.1", port: 0 } });
const base = `http://127.0.0.1:${preview.httpServer.address().port}/`;
const scenarios = [];
const rightMenu = { type: "contextmenu", trusted: true, pointer: "mouse", button: 2, canceled: true };
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent: "Atha Android browser test",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.stack ?? error.message));
  await page.addInitScript(() => {
    const books = [{
      id: "a".repeat(64), title: "右键测试样书", authors: [],
      prepared: true, hasCover: false, hasCustomCover: false, importedAt: 0,
    }];
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback: () => 1,
      unregisterCallback() {},
      async invoke(command) {
        switch (command) {
          case "list_library_books":
            return books;
          case "list_library_shelf":
            return { grouping: { groups: [], members: [] }, books };
          case "pending_library_book_deletions":
          case "reading_memory_search":
          case "list_local_dictionaries":
          case "message_roots":
            return [];
          case "plugin:event|listen":
            return 1;
          default:
            return null;
        }
      },
    };
    // Read hit geometry without changing the production selection or input handlers.
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      return attach.call(this, this.classList.contains("reader-content-host") ? { ...options, mode: "open" } : options);
    };
    window.menuEvents = [];
    for (const type of ["contextmenu", "keydown", "pointerdown"]) {
      window.addEventListener(type, event => {
        if (!event.isTrusted) return;
        if (type === "keydown" && event.key !== "ContextMenu" && event.key !== "F10") return;
        const record = {
          type, key: event.key ?? null, trusted: event.isTrusted, pointer: event.pointerType ?? null,
          button: event.button ?? null, touch: event.sourceCapabilities?.firesTouchEvents ?? null,
        };
        // Read after all application listeners, including the window bubble listener.
        const batch = window.menuEvents;
        setTimeout(() => batch.push({ ...record, canceled: event.defaultPrevented }), 0);
      });
    }
  });
  const record = async (label, input, expected) => {
    await page.evaluate(() => { window.menuEvents = []; });
    await input();
    try {
      await page.waitForFunction(type => window.menuEvents.some(event => event.type === type), expected.type);
    } catch (error) {
      throw new Error(`${label}: no ${expected.type} event (${JSON.stringify(
        await page.evaluate(() => window.menuEvents))})`, { cause: error });
    }
    const events = await page.evaluate(() => window.menuEvents);
    scenarios.push({ label, events, expected });
  };
  const right = (label, target, position) => record(label,
    () => target.click({ button: "right", position }), rightMenu);

  const client = await page.context().newCDPSession(page);
  const hold = ({ x, y }) => client.send("Input.synthesizeTapGesture",
    { x, y, duration: 700, gestureSourceType: "touch" });
  const holdAt = async (locator) => {
    const { x, y, width, height } = await locator.boundingBox();
    await hold({ x: x + width / 4, y: y + height / 2 });
  };
  // Desktop Chromium does not emit the Android edit/handle contextmenu for a
  // CDP touch hold. Exercise those event shapes separately, not as native UI.
  const touchMenuShapes = (target) => target.evaluate(el => {
    const base = { bubbles: true, composed: true, cancelable: true };
    const touch = new InputDeviceCapabilities({ firesTouchEvents: true });
    return [
      new PointerEvent("contextmenu", { ...base, pointerType: "touch", button: 2 }),
      new PointerEvent("contextmenu", { ...base, pointerType: "pen", button: 0 }),
      new PointerEvent("contextmenu", { ...base, pointerType: "mouse", button: 0 }),
      new PointerEvent("contextmenu", { ...base, pointerType: "mouse", button: 2, sourceCapabilities: touch }),
      new MouseEvent("contextmenu", { ...base, button: 0 }),
      new MouseEvent("contextmenu", { ...base, button: 2, sourceCapabilities: touch }),
    ].map(event => el.dispatchEvent(event));
  });
  const keyboardMenu = (key) => ({ type: "keydown", key, trusted: true, canceled: true });

  await page.goto(base);
  const card = page.locator("[data-shelf-area=catalog]").first();
  await card.waitFor();
  await right("shelf toolbar", page.locator(".shelf-header"));
  await right("shelf card (already handled)", card);
  const batch = page.getByRole("group", { name: "批量选择", exact: true });
  await batch.getByText("已选 1 册").waitFor();
  await page.keyboard.press("Escape");
  await batch.waitFor({ state: "hidden" });
  await record("shelf touch hold", () => holdAt(card),
    { type: "pointerdown", trusted: true, pointer: "touch", button: 0, canceled: false });
  await batch.getByText("已选 1 册").waitFor();
  await page.keyboard.press("Escape");
  await batch.waitFor({ state: "hidden" });
  await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "记忆" }).click();
  const search = page.getByRole("searchbox", { name: "搜索笔记与回复" });
  await right("memory search", search);
  await record("ContextMenu", () => search.press("ContextMenu"), keyboardMenu("ContextMenu"));
  await record("Shift+F10", () => search.press("Shift+F10"), keyboardMenu("F10"));
  await search.fill("AthaSelection");
  await search.selectText();
  assert.deepEqual(await touchMenuShapes(search), Array(6).fill(true), "touch edit menu shapes are not canceled");
  assert.deepEqual(await search.evaluate(el => {
    const init = { bubbles: true, composed: true, cancelable: true };
    return [
      new MouseEvent("contextmenu", { ...init, button: 2 }),
      new PointerEvent("contextmenu", { ...init, button: 2 }),
      new KeyboardEvent("keydown", { ...init, key: "F10" }),
      new KeyboardEvent("keydown", { ...init, key: "F10", shiftKey: true, isComposing: true }),
    ].map(event => el.dispatchEvent(event));
  }), [false, false, true, true], "only proven legacy right presses are canceled; normal and composing keys remain");
  assert.equal(await search.evaluate(el => el.selectionEnd - el.selectionStart), "AthaSelection".length);
  assert.equal(await search.evaluate(el => el === document.activeElement), true);
  await client.send("Input.imeSetComposition", { text: "试用", selectionStart: 2, selectionEnd: 2 });
  await client.send("Input.insertText", { text: "试用" });
  assert.equal(await search.inputValue(), "试用");

  await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "设置" }).click();
  await right("settings heading", page.getByRole("heading", { name: "设置", exact: true }));

  const demo = new URL("../public/demo/", import.meta.url);
  const { contentVersion } = JSON.parse(await readFile(new URL("manifest.json", demo), "utf8"));
  await page.route(/^https:\/\/atha-book\.localhost\/demo\/(?:ch[123]\.xhtml|book\.css|manifest\.json)$/, async route => {
    const file = new URL(route.request().url()).pathname.split("/").pop();
    const headers = { "access-control-allow-origin": new URL(base).origin };
    if (file === "ch1.xhtml") {
      const chapter = await readFile(new URL(file, demo), "utf8");
      await route.fulfill({
        headers, contentType: "application/xhtml+xml",
        body: chapter.replace("<body>", '<body><p><span id="menu-word">AthaSelection</span> next words</p>'),
      });
    } else {
      await route.fulfill({ headers, path: fileURLToPath(new URL(file, demo)) });
    }
  });
  await page.goto(`${base}?manifest=demo/manifest.json&version=${contentVersion}&verify=1`);
  await page.locator("html[data-reader-ready]").waitFor();
  assert.equal(await page.locator("html").getAttribute("data-status"), "pass");
  const word = page.locator("#menu-word");
  const blank = page.locator(".reader-frame");
  const blankPoint = { x: 10, y: 10 };
  const toolbar = page.getByRole("toolbar", { name: "选区操作" });
  await right("unselected reader text", word);
  assert.equal(await toolbar.count(), 0);
  const { x, y, width, height } = await word.boundingBox();
  await page.mouse.move(x + 1, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width - 1, y + height / 2, { steps: 8 });
  await page.mouse.up();
  const copy = toolbar.getByRole("button", { name: "复制" });
  await copy.waitFor();
  assert.deepEqual(await touchMenuShapes(word), Array(6).fill(true), "touch selection menu shapes are not canceled");
  const currentText = await page.evaluate(() => window.getSelection().toString());
  await right("reader selected text", word);
  assert.equal(await page.evaluate(() => window.getSelection().toString()), currentText);
  assert.equal(await copy.isVisible(), true);
  await blank.click({ position: blankPoint });
  await toolbar.waitFor({ state: "hidden" });
  await right("reader blank", blank, blankPoint);
  await right("previously selected reader text", word);
  assert.equal(await toolbar.count(), 0);
  await page.keyboard.press("Control+f");
  const dialogSearch = page.getByRole("searchbox", { name: "搜索本书正文" });
  await right("reader dialog search", dialogSearch);
  assert.equal(await page.getByRole("menu", { name: "快捷操作" }).count(), 0);
  assert.deepEqual(errors, []);
  for (const { label, events, expected } of scenarios) {
    const event = events.find(item => item.type === expected.type && (expected.key === undefined || item.key === expected.key));
    console.log(`${label}: ${JSON.stringify(event)}`);
  }
  for (const { label, events, expected } of scenarios) {
    assert.ok(events.some(event => Object.entries(expected).every(([key, value]) => event[key] === value)),
      `${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(events)}`);
    if (expected.type === "keydown") {
      assert.ok(!events.some(event => event.type === "contextmenu" && !event.canceled), label);
    }
  }
  console.log("Android App context menu routing, touch selection input, and composition passed (Chromium mock).");
} finally {
  await browser?.close();
  await new Promise(resolve => preview.httpServer.close(resolve));
}
