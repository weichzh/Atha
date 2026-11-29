import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const selectionCopyOnly = args.includes("--selection-copy");
let url = args.find(arg => arg !== "--selection-copy");
let preview;
let browser;

let page;
async function run() {
  if (!url) {
    const { preview: startPreview } = await import("vite");
    preview = await startPreview({
      root: fileURLToPath(new URL("../", import.meta.url)),
      preview: { host: "127.0.0.1", port: 0, strictPort: true },
    });
    url = `http://127.0.0.1:${preview.httpServer.address().port}/`;
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: selectionCopyOnly,
    userAgent: selectionCopyOnly ? "Atha Android browser test" : undefined,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    // Emulate only the page-side AndroidX message port, not native WebView behavior.
    window.systemBarsMessages = [];
    window.AthaSystemBars = {
      onmessage: null,
      postMessage(message) {
        window.systemBarsMessages.push(message);
      },
    };
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      return attach.call(this, this.classList.contains("reader-content-host")
        ? { ...options, mode: "open" } : options);
    };
  });
  const chapter = await readFile(new URL("../public/demo/ch1.xhtml", import.meta.url), "utf8");
  const bodyText = selectionCopyOnly ? "&#160;当前正文选区&#160;" : "当前正文选区 ";
  await page.route("**/demo/ch1.xhtml", (route) => route.fulfill({
    contentType: "application/xhtml+xml",
    body: chapter.replace("<body>", `<body>
      <p id="body-line">${bodyText}<a id="note-ref" href="#note-text" role="doc-noteref">[1]</a></p>
      ${selectionCopyOnly ? '<p id="copy-lines">甲<br/>乙</p>' : ""}
      <aside id="note-text">不换页的脚注正文</aside>`),
  }));

  const safe = { top: 96, right: 36, bottom: 48, left: 24, imeVisible: false };
  const send = (payload) => page.evaluate((data) => {
    window.AthaSystemBars.onmessage({ data });
  }, JSON.stringify(payload));
  const waitForMode = (name) => page.waitForFunction((prefix) =>
    window.systemBarsMessages.filter((message) => message.startsWith(prefix.split(":")[0] + ":"))
      .at(-1)?.startsWith(prefix), name);
  const viewportHeight = () => page.evaluate(() => +parseFloat(
    document.documentElement.style.getPropertyValue("--reader-height"),
  ));
  const withinSafeArea = async (selector) => {
    await page.locator(selector).waitFor();
    const box = await page.locator(selector).boundingBox();
    assert.ok(box && box.y >= 48 && box.x >= 12 &&
      box.x + box.width <= 390 - 18 && box.y + box.height <= 844 - 24, `${selector}: ${JSON.stringify(box)}`);
  };
  const openBook = async () => {
    const book = page.locator('[data-shelf-area="catalog"]').first();
    await book.click();
    await page.waitForFunction(() =>
      document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
      !document.querySelector(".opening-back, .opening-cover"));
    await waitForMode("bars:immersive");
    return book;
  };
  const selectBody = (end) => page.locator("#body-line").evaluate((line, offset) => {
    const node = line.firstChild;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, offset ?? node.length);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return range.toString();
  }, end);

  if (selectionCopyOnly) {
    // Boot the real demo UI with the native Clipboard API denied, then mock only
    // the application's IPC transport once the reader is open.
    await page.route(url, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), "permissions-policy": "clipboard-read=(), clipboard-write=()" },
      });
    });
  }
  await page.goto(url);
  await page.waitForFunction(() => window.systemBarsMessages.includes("subscribe"));
  await waitForMode("bars:visible");
  await send(safe);
  if (selectionCopyOnly) {
    await openBook();
    await page.evaluate(() => {
      window.clipboardCalls = [];
      window.__TAURI_INTERNALS__ = {
        invoke(command, args) {
          window.clipboardCalls.push({ command, args });
          return new Promise((resolve, reject) => {
            window.finishClipboard = ok => ok ? resolve() : reject(new Error("Fixture denied clipboard"));
          });
        },
      };
      window.addEventListener("pointerdown", (event) => {
        if (event.target.closest(".selection-capsule button")?.textContent.trim() === "复制") {
          window.copyPress = [event.pointerType, event.defaultPrevented];
        }
      });
    });
    const copy = page.getByRole("toolbar", { name: "选区操作" }).getByRole("button", { name: "复制" });
    const toast = page.locator(".reader-toast");
    const expected = "\u00a0当前正文选区\u00a0";
    assert.equal(await selectBody(), expected);
    await copy.tap();
    const calls = () => page.evaluate(() => window.clipboardCalls);
    const expectedCall = { command: "plugin:clipboard-manager|write_text", args: { text: expected } };
    assert.deepEqual(await calls(), [expectedCall], "Android must write the exact selected text through native IPC");
    assert.deepEqual(await page.evaluate(() => window.copyPress), ["touch", true], "touch down must not collapse selection");
    assert.equal(await toast.getByText("已复制", { exact: true }).count(), 0,
      "a pending write must not report success");
    await page.evaluate(() => window.finishClipboard(false));
    await toast.getByText("未能复制，请重试").waitFor();
    assert.equal(await copy.isVisible(), true);
    assert.equal(await page.evaluate(() => window.getSelection().toString()), expected);

    await copy.tap();
    assert.deepEqual(await calls(), [expectedCall, expectedCall]);
    await page.evaluate(() => window.finishClipboard(true));
    await toast.getByText("已复制", { exact: true }).waitFor();
    await waitForMode("selection:none");
    await copy.waitFor({ state: "detached" });

    await selectBody();
    await copy.tap();
    // Change the native selection and finish the original write in the same
    // task, before selectionchange can refresh the Svelte state.
    const newText = await page.locator("#body-line").evaluate((line) => {
      const range = document.createRange();
      range.setStart(line.firstChild, 1);
      range.setEnd(line.firstChild, 3);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      window.finishClipboard(true);
      return range.toString();
    });
    assert.equal(newText, "当前");
    assert.equal(await page.evaluate(() => window.getSelection().toString()), newText);
    assert.equal(await copy.isVisible(), true);
    assert.deepEqual(await calls(), [expectedCall, expectedCall, expectedCall]);

    await selectBody();
    await copy.tap();
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await copy.waitFor({ state: "detached" });
    await selectBody();
    await copy.waitFor();
    const reselected = await page.evaluate(async () => {
      window.finishClipboard(true);
      await new Promise(requestAnimationFrame);
      return window.getSelection().toString();
    });

    await page.locator("#copy-lines").evaluate((line) => {
      const range = document.createRange();
      range.setStart(line.firstChild, 0);
      range.setEnd(line.lastChild, line.lastChild.length);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await copy.tap();
    const copiedLines = (await calls()).at(-1)?.args.text;
    await page.evaluate(() => window.finishClipboard(true));
    assert.deepEqual({ reselected, copiedLines }, { reselected: expected, copiedLines: "甲\n乙" },
      "a new selection of the same text survives, and copied text retains explicit line breaks");
    assert.deepEqual(errors, []);
    console.log("Android touch copy, native IPC payload, failure/retry and later selection passed (Chromium mock).");
    return;
  }
  await send({ ...safe, left: -2 });
  await withinSafeArea(".search-pill");
  // The bottom shell intentionally paints edge-to-edge; its controls stay inside the insets.
  for (const n of [1, 2, 3]) await withinSafeArea(`.nav-shell .nav-item:nth-child(${n})`);
  await withinSafeArea("[data-shelf-recent-return]");
  const fab = await page.locator("[data-shelf-recent-return]").boundingBox();
  const nav = await page.locator(".nav-shell").boundingBox();
  assert.deepEqual([fab.width, fab.height], [56, 56]);
  assert.ok(fab.y + fab.height <= nav.y, "recent reading must stay above navigation");
  await page.getByRole("button", { name: "展开最近在读" }).click();
  await withinSafeArea(".recent-drawer .drawer-head");
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  await page.getByRole("dialog", { name: "最近在读" }).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "选择", exact: true }).click();
  await withinSafeArea(".shelf-actions .selection-hint");
  assert.equal(await page.locator("[data-shelf-recent-return]").count(), 0);
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  await page.locator(".shelf-actions").waitFor({ state: "hidden" });
  const shelfSearch = page.getByRole("searchbox");
  await shelfSearch.fill("阅读");
  await send({ ...safe, bottom: 0, imeVisible: true });
  assert.equal(await shelfSearch.evaluate((el) => el.matches(":focus")), true);
  await send(safe);
  assert.equal(await shelfSearch.evaluate((el) => el.matches(":focus")), false);
  assert.equal(await shelfSearch.inputValue(), "阅读");
  await shelfSearch.fill("");
  await send(safe);
  assert.equal(await shelfSearch.evaluate((el) => el.matches(":focus")), true, "stable IME state must not blur");

  const book = await openBook();
  const frame = await page.locator(".reader-frame").boundingBox();
  const initialHeight = frame.height * 2;
  assert.equal(await viewportHeight(), initialHeight, "pagination must fit the inset frame, not crop the page");
  assert.ok(frame.y > 48 && frame.y + frame.height < 844 - 24, "reader rails stay within all insets");
  await page.waitForFunction(() => window.systemBarsMessages.includes("battery:read"));
  await send({ batteryPercent: 67 });
  await page.locator(".battery-status").getByText("67%").waitFor();
  await send({ batteryPercent: 101 });
  assert.equal(await page.locator(".battery-status").textContent(), "67%");
  await send({ batteryPercent: null });
  await page.locator(".battery-status").waitFor({ state: "detached" });
  await send({ ...safe, top: 104 });
  await page.waitForFunction((height) =>
    document.documentElement.style.getPropertyValue("--reader-height") === height + "px", initialHeight - 8);
  await send(safe);
  await page.waitForFunction((height) =>
    document.documentElement.style.getPropertyValue("--reader-height") === height + "px", initialHeight);

  await selectBody(7);
  await waitForMode("selection:body");
  await page.getByRole("toolbar", { name: "选区操作" }).waitFor();
  await page.waitForFunction(() => Boolean(document.querySelector(".selection-capsule")?.style.top));
  await withinSafeArea(".selection-capsule");
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  await waitForMode("selection:none");

  await page.locator("#note-ref").click();
  await page.getByRole("dialog", { name: /^脚注/ }).getByText("不换页的脚注正文", { exact: true }).waitFor();
  await waitForMode("bars:visible");
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  await waitForMode("bars:immersive");

  await page.keyboard.press("h");
  await waitForMode("bars:visible");
  await page.waitForFunction(() => {
    const top = document.querySelector(".top-island");
    return top && top.getBoundingClientRect().top >= 58 - 1;
  });
  await withinSafeArea(".top-island");
  await withinSafeArea(".bottom-island");
  if (process.env.ATHA_INSETS_SCREENSHOT) {
    await page.screenshot({ path: process.env.ATHA_INSETS_SCREENSHOT, animations: "disabled" });
  }
  assert.equal(await viewportHeight(), initialHeight);
  const upper = await page.locator(".top-island").boundingBox();
  const lower = await page.locator(".bottom-island").boundingBox();
  assert.ok(upper.y + upper.height <= frame.y && lower.y >= frame.y + frame.height, "chrome must not cover body");
  await page.keyboard.press("Control+f");
  const bookSearch = page.getByRole("searchbox", { name: "搜索本书正文" });
  await withinSafeArea(".directory-dialog");
  await bookSearch.fill("正文");
  await send({ ...safe, bottom: 0, imeVisible: true });
  await send(safe);
  assert.equal(await bookSearch.evaluate((el) => el.matches(":focus")), false);
  assert.equal(await bookSearch.inputValue(), "正文");
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  await page.getByRole("dialog", { name: "目录、书签与全书搜索" }).waitFor({ state: "hidden" });

  // Plain editors and controls are outside the search-specific IME blur contract.
  await page.evaluate(() => {
    const editor = document.createElement("textarea");
    editor.setAttribute("aria-label", "IME editor fixture");
    document.body.append(editor);
    editor.focus();
  });
  const editor = page.getByRole("textbox", { name: "IME editor fixture" });
  await send({ ...safe, bottom: 0, imeVisible: true });
  await send(safe);
  assert.equal(await editor.evaluate((el) => el.matches(":focus")), true);
  assert.equal(await page.evaluate(() => window.systemBarsMessages.filter((m) => m === "selection:body").length), 1);
  await editor.evaluate((el) => el.remove());

  // Overlay-close guard is time based; wait for the UI to settle before invoking Back again.
  await page.waitForTimeout(140);
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  await page.locator(".reader-root").waitFor({ state: "detached" });
  await book.waitFor();
  await page.waitForFunction(() => document.activeElement?.matches('[data-shelf-area="catalog"]'));
  await waitForMode("bars:visible");
  assert.deepEqual(errors, []);
  console.log("Android system bars bridge, IME, selection, footnote and same-document return passed (Chromium mock).");
}

try {
  await run();
} catch (error) {
  if (page) {
    console.error(await page.evaluate(() => ({
      readerReady: document.querySelector(".reader-root")?.dataset.screenReady,
      nativeMessages: window.systemBarsMessages,
      errors: document.querySelector('[role="alert"]')?.textContent,
    })));
  }
  throw error;
} finally {
  await browser?.close();
  if (preview) await new Promise(resolve => preview.httpServer.close(resolve));
}
