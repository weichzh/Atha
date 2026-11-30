import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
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
  const portrait = { width: selectionCopyOnly ? 320 : 390, height: 844 };
  page = await browser.newPage({
    viewport: portrait,
    deviceScaleFactor: 2,
    hasTouch: true,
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

  const landscape = { width: 740, height: 328 };
  const hostBounds = ({ width, height }) => ({ hostWidth: width * 2, hostHeight: height * 2 });
  const safe = { top: 96, right: 36, bottom: 48, left: 24, imeVisible: false, ...hostBounds(portrait) };
  const resize = async (viewport) => {
    await page.setViewportSize(viewport);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  };
  const send = (payload) => {
    const { top, right, bottom, left, appInsets = { top, right, bottom, left } } = payload;
    const message = "hostWidth" in payload ? { ...payload, appInsets } : payload;
    return page.evaluate((data) => {
      window.AthaSystemBars.onmessage({ data });
    }, JSON.stringify(message));
  };
  const waitForMode = (name) => page.waitForFunction((prefix) =>
    window.systemBarsMessages.filter((message) => message.startsWith(prefix.split(":")[0] + ":"))
      .at(-1)?.startsWith(prefix), name);
  const viewportHeight = () => page.evaluate(() => +parseFloat(
    document.documentElement.style.getPropertyValue("--reader-height"),
  ));
  const withinSafeArea = async (selector) => {
    await page.locator(selector).waitFor();
    const box = await page.locator(selector).boundingBox();
    const { width, height } = page.viewportSize();
    assert.ok(box && box.y >= 48 && box.x >= 12 &&
      box.x + box.width <= width - 18 && box.y + box.height <= height - 24, `${selector}: ${JSON.stringify(box)}`);
  };
  const navShell = page.locator(".nav-shell");
  const nav = page.getByRole("navigation", { name: "主导航" });
  const fab = page.getByRole("button", { name: "展开最近在读" });
  const checkMobileDock = async () => {
    await withinSafeArea(".compact-navigation m-navigation-bar");
    const box = await nav.boundingBox();
    assert.equal(page.viewportSize().height - 24 - box.y - box.height, 0, "targets stop at the bottom safe inset");
    assert.equal(box.x, 12);
    assert.equal(box.x + box.width, page.viewportSize().width - 18);
    const shell = await navShell.boundingBox();
    assert.equal(shell.y + shell.height, page.viewportSize().height, "surface extends below its targets");
    const targets = await nav.getByRole("button").evaluateAll(items => items.map(item => {
      const { x, y, width, height } = item.getBoundingClientRect();
      const hit = item.getRootNode().elementFromPoint(x + width / 2, y + height / 2);
      return width >= 44 && height >= 44 && item.contains(hit);
    }));
    assert.deepEqual(targets, [true, true, true], "each tab must present a reachable touch target");
    await withinSafeArea("[data-shelf-recent-return]");
    const fabBox = await fab.boundingBox();
    assert.deepEqual([fabBox.width, fabBox.height, box.y - fabBox.y - fabBox.height], [56, 56, 12]);
    return { nav: box, fab: fabBox };
  };
  const checkHiddenDock = async () => {
    assert.equal(await nav.count(), 0, "hidden navigation must leave the accessibility tree");
    assert.equal(await fab.count(), 0, "recent FAB must not move over compact search results");
    assert.equal(await page.locator(".library-shell").evaluate(el => getComputedStyle(el).paddingBottom), "20px");
  };
  const capture = async (name) => {
    const dir = process.env.ATHA_NAV_SCREENSHOT_DIR;
    if (!dir) return;
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: join(dir, name + ".png"), animations: "disabled", scale: "css" });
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
    // Give the 320px viewport asymmetric side insets, the tighter case for
    // the capsule anchored near a book's left margin.
    const selectionSafe = { ...safe, left: 104, right: 80 };
    await send(selectionSafe);
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--safe-area-left") === "52px");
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
        if (event.target.closest('.selection-capsule button[aria-label="复制"]')) {
          window.copyPress = [event.pointerType, event.defaultPrevented];
        }
      });
    });
    const toolbar = page.getByRole("toolbar", { name: "选区操作" });
    const copy = toolbar.getByRole("button", { name: "复制", exact: true });
    const toast = page.locator(".reader-toast");
    const expected = "\u00a0当前正文选区\u00a0";
    assert.equal(await selectBody(), expected);
    await page.waitForFunction(() => Boolean(document.querySelector(".selection-capsule")?.style.top));
    await capture("selection-toolbar-320");
    const assertToolbarGeometry = async (insets, rowCount) => {
      const { fits, targets, coarse, scrollWidth, clientWidth, rows } = await toolbar.evaluate((element, insets) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const items = [...element.querySelectorAll("button")];
        return {
          coarse: matchMedia("(pointer: coarse)").matches,
          fits: left >= insets.left / 2 && right <= innerWidth - insets.right / 2 &&
            top >= insets.top / 2 && bottom <= innerHeight - insets.bottom / 2,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          rows: new Set(items.map(item => item.getBoundingClientRect().top)).size,
          targets: items.map(item => {
            const r = item.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return r.width === 44 && r.height === 44 && r.left >= left && r.right <= right && item.contains(hit);
          }),
        };
      }, insets);
      assert.equal(coarse, true);
      assert.equal(fits, true, "capsule must stay inside the narrow viewport's insets");
      assert.equal(scrollWidth, clientWidth, "the touch toolbar must not scroll horizontally");
      assert.equal(rows, rowCount);
      assert.deepEqual(targets, [true, true, true, true, true], "all five 44px touch targets must be fully visible and directly reachable");
    };
    await assertToolbarGeometry(selectionSafe, 1);
    const translate = toolbar.getByRole("button", { name: "翻译", exact: true });
    const translation = page.getByRole("dialog", { name: "翻译", exact: true });
    const calls = () => page.evaluate(() => window.clipboardCalls);
    const readingPage = page.locator(".running-foot > span");
    const originalPage = await readingPage.textContent();
    const progressLocator = () => page.evaluate(() => {
      const key = Object.keys(localStorage).find(key => key.startsWith("atha.reader.progress."));
      return JSON.parse(localStorage.getItem(key)).locator;
    });
    const originalLocator = await progressLocator();
    await translate.tap();
    await translation.getByText("暂未接入翻译", { exact: true }).waitFor();
    await capture("translation-panel-320");
    assert.deepEqual(await calls(), [], "translation must not invoke the host");
    assert.equal(await progressLocator(), originalLocator);
    await waitForMode("bars:immersive");
    assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
    await translation.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.matches(".reader-shell"));
    assert.equal(await readingPage.textContent(), originalPage);
    assert.equal(await progressLocator(), originalLocator);

    // With 212 CSS px available, wrap the controls instead of shrinking any target.
    const tighter = { ...selectionSafe, right: 112 };
    await send(tighter);
    await selectBody();
    await page.waitForFunction(() => document.querySelector(".selection-capsule")?.getBoundingClientRect().right <= 264);
    await assertToolbarGeometry(tighter, 2);
    await capture("selection-toolbar-wrap");
    await send(selectionSafe);
    await selectBody();
    await page.waitForFunction(() => document.querySelector(".selection-capsule")?.clientWidth === 228);
    await waitForMode("selection:body");
    await copy.tap();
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
    console.log("Android touch toolbar fit/wrap, translation and Back, exact copy IPC, failure/retry and later selection passed (Chromium mock).");
    return;
  }
  const unobstructed = { top: 0, right: 0, bottom: 48, left: 0 };
  const gestureOnly = { ...safe, top: 116, left: 60, right: 60, appInsets: unobstructed };
  const grid = page.locator(".book-grid");
  await grid.waitFor();
  await send(gestureOnly);
  const fullGrid = await grid.boundingBox();
  assert.deepEqual([fullGrid.x, fullGrid.width], [16, portrait.width - 32]);
  assert.deepEqual(await page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    return ["--safe-area-left", "--safe-area-right", "--safe-area-top"]
      .map((name) => css.getPropertyValue(name).trim());
  }), ["30px", "30px", "58px"], "the reader still reserves the stable geometry");
  await capture("shelf-390-gesture-only");
  await send({ ...gestureOnly, appInsets: { ...unobstructed, top: 56, left: 40 } });
  const obstructedGrid = await grid.boundingBox();
  assert.deepEqual([obstructedGrid.x, obstructedGrid.width, obstructedGrid.y - fullGrid.y],
    [36, portrait.width - 52, 28], "actual cutout and visible status bar still move the shell");
  await send(safe);
  await send({ ...safe, left: -2 });
  await withinSafeArea(".search-pill");
  const initialDock = await checkMobileDock();
  await capture("shelf-390");
  await fab.click();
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
  assert.equal(await nav.isVisible(), true, "focus alone (e.g. hardware keyboard) must not hide navigation");
  // Native margin and bridge delivery can reach the page in either order.
  await page.setViewportSize({ width: 390, height: 488 });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const resizedNav = await navShell.boundingBox();
  assert.equal(resizedNav, null, `navigation must not jump above the keyboard before the bridge message: ${JSON.stringify(resizedNav)}`);
  await checkHiddenDock();
  await send({ ...safe, bottom: 0, imeVisible: true });
  assert.equal(await shelfSearch.evaluate(el => el.getBoundingClientRect().bottom < window.innerHeight &&
    document.elementFromPoint(el.getBoundingClientRect().left + 4, el.getBoundingClientRect().top + 4) === el), true);
  assert.equal(await shelfSearch.evaluate((el) => el.matches(":focus")), true);
  await capture("shelf-390-ime");
  await send(safe);
  assert.equal(await shelfSearch.evaluate((el) => el.matches(":focus")), false);
  assert.equal(await navShell.boundingBox(), null, "IME false before resize must not expose the nav on the keyboard edge");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(await checkMobileDock(), initialDock);
  assert.equal(await shelfSearch.inputValue(), "阅读");
  await shelfSearch.fill("");
  await send(safe);
  assert.equal(await shelfSearch.evaluate((el) => el.matches(":focus")), true, "stable IME state must not blur");

  const dockRegressions = [];
  const expectDock = async (phase, visible) => {
    const observed = [await nav.isVisible(), await fab.isVisible()];
    if (observed.some(value => value !== visible)) dockRegressions.push({ phase, visible, observed });
  };
  for (const phases of [
    ["short", "dismiss", "host", "full"],
    ["host", "short", "full", "dismiss"],
    ["short", "full", "dismiss", "host"],
  ]) {
    let host = portrait;
    let imeVisible = true;
    const publish = () => send({ ...safe, ...hostBounds(host), imeVisible, bottom: imeVisible ? 0 : safe.bottom });
    await shelfSearch.fill("阅读");
    await resize({ ...portrait, height: 488 });
    await publish();
    for (const phase of phases) {
      if (phase === "short") await resize({ ...landscape, height: 202 });
      if (phase === "full") await resize(landscape);
      if (phase === "host" || phase === "dismiss") {
        if (phase === "host") host = landscape;
        else imeVisible = false;
        await publish();
      }
      await expectDock(`${phases.join(" → ")}: ${phase}`, phase === phases.at(-1));
    }
    assert.equal(await shelfSearch.evaluate(el => el.matches(":focus")), false, "native dismissal still blurs search");
    assert.equal(await shelfSearch.inputValue(), "阅读");
    await resize(portrait);
    await send(safe);
  }

  for (const falseEcho of [false, true]) {
    const shortenedWindow = { ...portrait, height: 750 };
    const shortHost = { ...safe, ...hostBounds(shortenedWindow) };
    await shelfSearch.fill("阅读");
    await resize(shortenedWindow);
    await expectDock(`unconfirmed resize, false echo ${falseEcho}: pending`, false);
    if (falseEcho) await send(safe); // stale host bounds, no true/false edge
    assert.equal(await shelfSearch.evaluate(el => el.matches(":focus")), true, "an idle false does not blur search");
    await shelfSearch.blur();
    await expectDock(`unconfirmed resize, false echo ${falseEcho}: blur`, true);
    assert.equal(await shelfSearch.inputValue(), "阅读");
    await shelfSearch.focus();
    await expectDock(`unconfirmed resize, false echo ${falseEcho}: refocus at new height`, true);
    await send(shortHost);
    await resize({ ...portrait, height: 749 });
    await expectDock(`unconfirmed resize, false echo ${falseEcho}: next keyboard before its true`, false);
    await resize({ ...portrait, height: 475 });
    await send({ ...shortHost, bottom: 0, imeVisible: true });
    await send(shortHost);
    await expectDock(`unconfirmed resize, false echo ${falseEcho}: next keyboard before layout recovery`, false);
    await resize({ ...portrait, height: 749 });
    await expectDock(`unconfirmed resize, false echo ${falseEcho}: layout is still one pixel short`, false);
    await resize(shortenedWindow);
    await expectDock(`unconfirmed resize, false echo ${falseEcho}: next keyboard restored to 750`, true);
    await resize(portrait);
    await send(safe);
  }
  assert.deepEqual(dockRegressions, [], "rotation and hardware resize must not misidentify a full viewport");
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  assert.equal(await shelfSearch.inputValue(), "", "a subsequent app Back clears the preserved query");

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
    const top = document.querySelector(".reader-top-bar");
    return top && top.getBoundingClientRect().top >= 48;
  });
  await withinSafeArea(".reader-top-bar");
  await withinSafeArea(".reader-bottom-bar");
  if (process.env.ATHA_INSETS_SCREENSHOT) {
    await page.screenshot({ path: process.env.ATHA_INSETS_SCREENSHOT, animations: "disabled" });
  }
  assert.equal(await viewportHeight(), initialHeight);
  const upper = await page.locator(".reader-top-bar").boundingBox();
  const lower = await page.locator(".reader-bottom-bar").boundingBox();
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
  for (const viewport of [{ width: 320, height: 640 }, landscape]) {
    await page.setViewportSize(viewport);
    const fullHost = { ...safe, ...hostBounds(viewport) };
    await send(fullHost);
    const fullDock = await checkMobileDock();
    await capture(`shelf-${viewport.width}x${viewport.height}`);
    if (viewport.width === 320) {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const lastBook = await page.locator(".book-card").last().boundingBox();
      assert.ok(lastBook.y + lastBook.height < fullDock.fab.y, "the last row can scroll clear of both floating controls");
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await shelfSearch.fill("阅读");
    // The opposite ordering: visibility arrives before the first resize, and
    // the viewport is restored before the bridge confirms dismissal.
    await send({ ...fullHost, bottom: 0, imeVisible: true });
    await checkHiddenDock();
    await page.setViewportSize({ ...viewport, height: viewport.height - 128 });
    await checkHiddenDock();
    assert.equal(await shelfSearch.evaluate(el =>
      el.matches(":focus") && el.getBoundingClientRect().bottom < window.innerHeight), true);
    await page.setViewportSize(viewport);
    await checkHiddenDock();
    await send(fullHost);
    assert.deepEqual(await checkMobileDock(), fullDock);
    assert.equal(await shelfSearch.inputValue(), "阅读");
    await shelfSearch.fill("");
  }
  await nav.getByRole("button", { name: "书架" }).focus();
  await page.keyboard.press("Tab");
  const memory = nav.getByRole("button", { name: "记忆" });
  assert.equal(await memory.evaluate(el => {
    const indicator = el.querySelector(".mtrl-navigation-bar__indicator");
    return el.matches(":focus-visible") && getComputedStyle(indicator).outlineStyle === "solid" &&
      parseFloat(getComputedStyle(indicator).outlineWidth) >= 2;
  }), true);
  await page.keyboard.press("Enter");
  assert.equal(await memory.getAttribute("aria-current"), "page");
  const currentNav = () => nav.locator('[aria-current="page"]');
  assert.equal(await currentNav().count(), 1);
  const settings = nav.getByRole("button", { name: "设置" });
  await settings.press("Space");
  assert.equal(await settings.getAttribute("aria-current"), "page");
  assert.equal(await currentNav().count(), 1);
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  assert.equal(await nav.getByRole("button", { name: "书架" }).getAttribute("aria-current"), "page");

  await page.setViewportSize({ width: 1280, height: 820 });
  const rail = await nav.boundingBox();
  const railSurface = await navShell.boundingBox();
  assert.equal(rail.width, 96);
  assert.ok(rail.x >= 12 && rail.y >= 48 && railSurface.height === 820,
    "rail targets respect insets and the surface spans the window");
  if (process.env.ATHA_NAV_SCREENSHOT_DIR) {
    await send({ ...safe, ...hostBounds(page.viewportSize()), top: 0, right: 0, bottom: 0, left: 0 });
    await capture("shelf-1280");
    await send(safe);
  }
  await settings.click();
  assert.equal(await settings.getAttribute("aria-current"), "page");
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  assert.equal(await nav.getByRole("button", { name: "书架" }).getAttribute("aria-current"), "page");
  if (process.env.ATHA_NAV_SCREENSHOT_DIR) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { Object.assign(document.documentElement.dataset, { appTheme: "dark", themeMode: "dark" }); });
    await capture("shelf-390-dark");
  }

  const fallback = await browser.newPage({
    viewport: { width: 360, height: 760 },
    userAgent: "Atha Android browser test",
  });
  await fallback.goto(url);
  const fallbackNav = fallback.getByRole("navigation", { name: "主导航" });
  const fallbackSearch = fallback.getByRole("searchbox");
  await fallbackSearch.fill("阅读");
  await fallbackNav.waitFor();
  await fallback.setViewportSize({ width: 360, height: 440 });
  await fallbackNav.waitFor({ state: "hidden" });
  await fallback.setViewportSize({ width: 360, height: 760 });
  await fallbackNav.waitFor();
  assert.equal(await fallbackSearch.evaluate(el => el.matches(":focus")), true, "without a bridge, the dock guard must not synthesize a blur");
  await fallback.setViewportSize({ width: 360, height: 690 });
  await fallbackNav.waitFor({ state: "hidden" });
  await fallbackSearch.blur();
  await fallbackNav.waitFor();
  await fallbackSearch.focus();
  await fallback.setViewportSize({ width: 360, height: 420 });
  await fallbackNav.waitFor({ state: "hidden" });
  await fallback.setViewportSize({ width: 360, height: 690 });
  await fallbackNav.waitFor();
  await fallback.close();
  assert.deepEqual(errors, []);
  console.log("Android insets, floating nav/FAB, IME ordering and bridge-free resize fallback, selection, footnote and same-document return passed (Chromium mock).");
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
