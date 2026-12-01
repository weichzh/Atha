// Build reader/app first. CHROMIUM_PATH can point at Chrome for Testing 114.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview as startPreview } from "vite";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const artifacts = new URL("../../../artifacts/local/reader-annotation/", import.meta.url);
const preview = await startPreview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
const base = `http://127.0.0.1:${preview.httpServer.address().port}/`;
const passage = "AthaClipboard";
const chapter = `<html xmlns="http://www.w3.org/1999/xhtml"><body>
  <div style="text-align: center">
    <p id="decoy">${passage}</p>
    <p id="target">${passage}</p>
    <p id="copy">FreshSelection</p>
  </div>
  <p id="cross-start">CrossStart</p>
  <p id="cross-middle">x</p>
  <p id="cross-end">CrossEnd</p>
  ${Array.from({ length: 60 }, (_, i) => `<p>Public fixture, paragraph ${i + 1}. Each next page keeps its own reading position.</p>`).join("")}
</body></html>`;

const open = async (page, index = 0) => {
  await page.locator('[data-shelf-area="catalog"]').nth(index).click();
  await page.waitForFunction(() => document.documentElement.dataset.status === "pass" &&
    document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
    !document.querySelector(".opening-cover,.opening-back"));
};
const capsule = page => page.locator(".selection-capsule");
const button = (root, name) => root.getByRole("button", { name, exact: true });
const back = page => page.evaluate(() => window.__athaHandleBack());
const lookup = async (page, passage) => {
  const card = page.getByLabel("离线查词结果");
  await button(capsule(page), "查词").click();
  await card.getByText(passage, { exact: true }).waitFor();
  assert.equal(await back(page), true, "native Back closes the lookup before dismissing the selection");
  await card.waitFor({ state: "hidden" });
};
const close = async page => {
  const exit = button(page, "返回书架");
  if (!(await exit.isVisible())) await page.keyboard.press("h");
  await exit.click();
  await page.locator(".reader-root").waitFor({ state: "hidden" });
};

const textBox = (page, id) => page.evaluate(id => {
  const element = window.annotationFixtureBook.querySelector(id);
  const range = document.createRange();
  range.selectNodeContents(element.firstChild);
  const { x, y, width, height } = range.getBoundingClientRect();
  return { x: Math.ceil(x), y: Math.ceil(y), width: Math.floor(width) - 1, height: Math.floor(height) - 1 };
}, id);

const sample = async (page, id, name) => page.screenshot({
  clip: await textBox(page, id),
  animations: "disabled",
  path: name ? fileURLToPath(new URL(name + ".png", artifacts)) : undefined,
});
const clickText = async (page, id, select = false) => {
  const { x, y, width, height } = await textBox(page, id);
  assert.ok(x >= 0 && x + width < page.viewportSize().width && y >= 0 && y + height < page.viewportSize().height);
  const point = [x + width / 2, y + height / 2];
  if (select) await page.mouse.dblclick(...point);
  else await page.mouse.click(...point);
};
const readMark = (page, name = "atha-highlights") => page.evaluate(name =>
  [...(CSS.highlights?.get(name) ?? [])].map(range => ({
    text: range.toString(),
    parent: range.startContainer.parentElement?.id,
  })), name);
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem("atha.demo.messages.v1")).conversations);
const uiKey = "atha.ui.prefs.v1";
const warmNight = process.env.ATHA_HIGHLIGHT_WARM_DARK === "1";
const progress = page => page.evaluate(() => {
  window.__athaFlushOnExit();
  return Object.fromEntries(Object.keys(localStorage)
    .filter(key => key.startsWith("atha.reader.progress."))
    .map(key => [key, JSON.parse(localStorage.getItem(key)).locator]));
});

async function expectPaint(page, plain, painted, rgb, alpha) {
  // Use actual RGBA screenshot pixels. The most frequent RGB is the
  // background between glyphs inside this tightly cropped text range.
  const [base, actual] = await page.evaluate(async images => Promise.all(images.map(async image => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const counts = new Map();
    let mostFrequent, max = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const key = pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2];
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      if (count > max) {
        [mostFrequent, max] = [key, count];
      }
    }
    return [mostFrequent >> 16, (mostFrequent >> 8) & 255, mostFrequent & 255];
  })), [plain, painted].map(bytes => bytes.toString("base64")));
  const expected = rgb.map((component, i) => Math.round(component * alpha + base[i] * (1 - alpha)));
  assert.ok(actual.every((component, i) => Math.abs(component - expected[i]) <= 2),
    `visible range background ${actual}, expected ${expected} over ${base}`);
}

const openSettings = async (page, chromeOpen = false) => {
  if (!chromeOpen) await page.keyboard.press("h");
  await button(page, "排版与主题设置").click();
  return page.getByRole("dialog", { name: "阅读排版设置" });
};
const closeSettings = async (page, settings) => {
  const closeButton = settings.getByRole("button", { name: /^(关闭面板|关闭)$/ });
  await closeButton.click();
  await settings.waitFor({ state: "hidden" });
  await page.keyboard.press("h");
};
const choice = (settings, name) => settings.getByRole("radio", { name, exact: true });
const radioLabel = locator => locator.locator("..").locator("label");


async function preparePage(page, errors) {
  page.setDefaultTimeout(6500);
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(uiKey => {
    // Retain a test-only handle without changing the real closed ShadowRoot.
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      const root = attach.call(this, options);
      if (this.classList.contains("reader-content-host")) window.annotationFixtureBook = root;
      return root;
    };
    if (!localStorage.getItem(uiKey)) localStorage.setItem(uiKey, JSON.stringify({ shelfMobileColumns: 3 }));
    if (!localStorage.getItem("atha.demo.messages.v1")) {
      localStorage.setItem("atha.demo.messages.v1", JSON.stringify({
        editions: {}, conversations: [], revisions: {}, captures: {},
      }));
    }
  }, uiKey);
  await page.route("**/demo/ch1.xhtml", route => route.fulfill({
    contentType: "application/xhtml+xml", body: chapter,
  }));
  await page.goto(base);
  await open(page);
}

async function verifyMouseAndKeyboardFeedback(browser, errors, prefix) {
  // Resizing the touch context does not enable desktop hover.
  const page = await browser.newPage({ viewport: { width: 1320, height: 804 }, reducedMotion: "reduce" });
  try {
    await preparePage(page, errors);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    assert.ok(await page.evaluate(() => matchMedia("(hover: hover)").matches));
    await clickText(page, "#copy", true);
    const copy = button(capsule(page), "复制");
    assert.equal(await copy.evaluate(el => getComputedStyle(el, "::before").opacity), "0");
    await copy.hover();
    await page.waitForFunction(el => Number(getComputedStyle(el, "::before").opacity) > 0, await copy.elementHandle());
    await page.mouse.down();
    assert.equal(await copy.locator(".mtrl-ripple-wave.active:not(.fade-out)").count(), 1);
    await page.mouse.up();
    await page.getByRole("status").getByText("已复制").waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "FreshSelection");
    await capsule(page).waitFor({ state: "hidden" });

    await page.evaluate(() => navigator.clipboard.writeText("keyboard-copy sentinel"));
    await clickText(page, "#copy", true);
    // Enter the toolbar through the normal tab sequence, then traverse all its actions.
    const focusedAction = () => page.evaluate(() => document.activeElement
      ?.closest(".selection-capsule button")?.getAttribute("aria-label"));
    for (let i = 0; i < 20 && !await focusedAction(); i++) await page.keyboard.press("Tab");
    assert.equal(await focusedAction(), "标注");
    for (const name of ["对话", "查词", "翻译", "复制"]) {
      await page.keyboard.press("ArrowRight");
      assert.equal(await focusedAction(), name);
    }
    const focus = await copy.evaluate(el => {
      const style = getComputedStyle(el);
      return { visible: el.matches(":focus-visible"), outline: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    assert.ok(focus.visible && focus.outline !== "none" && focus.width > 0, "stock focus ring is visible");
    await capsule(page).screenshot({ path: fileURLToPath(new URL(prefix + "-selection-focus.png", artifacts)) });
    await page.keyboard.press("Enter");
    await capsule(page).waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "FreshSelection");
  } finally {
    await page.close();
  }
}


let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage({
    viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, colorScheme: "light", reducedMotion: "reduce", hasTouch: true,
  });
  const errors = [];
  await preparePage(page, errors);
  const sectionPage = () => page.locator(".running-foot");
  const next = async () => {
    await page.keyboard.press("ArrowRight");
    await sectionPage().getByText(/^本节 2\//).waitFor();
  };
  const prev = async () => {
    await page.keyboard.press("ArrowLeft");
    await sectionPage().getByText(/^本节 1\//).waitFor();
  };
  const prefix = browser.version();
  const before = await sample(page, "#target", prefix + "-mark-before");
  const neighbor = await sample(page, "#decoy");
  await next();
  const paper = page.locator(".page");
  const secondPage = await paper.screenshot();
  await prev();

  await clickText(page, "#target", true);
  await capsule(page).screenshot({ path: fileURLToPath(new URL(prefix + "-selection-menu.png", artifacts)) });
  await assertActions(page, ["标注", "对话", "查词", "翻译", "复制"]);
  await lookup(page, passage);
  await button(capsule(page), "对话").click();
  await page.locator(".source-quote").getByText(passage, { exact: true }).waitFor();
  await button(page, "放弃草稿").click();
  assert.deepEqual(await stored(page), [], "opening and discarding a conversation must not save a mark");
  await button(page, "关闭笔记工作区").click();
  await clickText(page, "#target", true);
  await button(capsule(page), "标注").click();
  await page.getByRole("status").getByText("已高亮原文").waitFor();
  await capsule(page).waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => getSelection()?.toString()), "");
  assert.equal(await page.locator(".conversation-block").count(), 0);
  assert.deepEqual(await readMark(page), [{ text: passage, parent: "target" }]);
  const saved = await stored(page);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].messages[0].source.selectedText, passage);
  const marked = await sample(page, "#target", prefix + "-mark-after");
  assert.ok(!marked.equals(before), `${prefix}: injected Range saved and selectable but did not paint after selection cleared`);
  assert.ok(neighbor.equals(await sample(page, "#decoy")), "same neighboring text must not be painted");

  await next();
  assert.ok(secondPage.equals(await paper.screenshot()), "advancing must leave no highlight on the wrong page");
  await prev();
  assert.ok(marked.equals(await sample(page, "#target")), "returning must restore the same painted passage");

  const targetMark = [{ text: passage, parent: "target" }];
  await clickText(page, "#target");
  await assertStoredActions(page);
  await lookup(page, passage);
  await button(capsule(page), "对话").click();
  await page.locator(".editorial-quote-box").getByText(passage, { exact: true }).waitFor();
  assert.deepEqual(await readMark(page, "atha-active-annotation"), targetMark);
  await button(page, `跳回原文：${passage}`).getByText(passage, { exact: true }).click();
  await page.waitForFunction(() => [...(CSS.highlights.get("atha-search") ?? [])][0]?.toString() === "AthaClipboard");
  assert.deepEqual(await readMark(page, "atha-search"), targetMark);
  await page.locator(".editorial-quote-box").waitFor({ state: "hidden" });
  await sectionPage().getByText(/^本节 1\//).waitFor();
  assert.deepEqual(await readMark(page), targetMark, "closing the thread restores the ordinary mark");

  await close(page);
  assert.deepEqual(await readMark(page), [], "closing clears the registry");
  await open(page);
  assert.ok(marked.equals(await sample(page, "#target")), "reopening reprojects the durable mark");
  assert.deepEqual(await stored(page), saved, "reopening does not rewrite the source");
  await clickText(page, "#target");
  await assertStoredActions(page);
  await page.screenshot({ path: fileURLToPath(new URL(prefix + "-stored-menu.png", artifacts)) });
  assert.equal(await back(page), true);
  await capsule(page).waitFor({ state: "hidden" });

  const pageLabel = await sectionPage().textContent();
  const savedProgress = await progress(page);
  assert.ok(Object.keys(savedProgress).length > 0);
  const noteData = await page.evaluate(() => localStorage.getItem("atha.demo.messages.v1"));
  const otherRoles = [
    ["atha-annotations", "#copy", [168, 68, 44], 0.16],
    ["atha-active-annotation", "#cross-start", [168, 68, 44], 0.30],
    ["atha-search", "#cross-end", [56, 130, 196], 0.28],
  ];
  // Isolate the existing named paint roles on adjacent text with no overlays.
  // The release app above already exercised the real thread and source-return actions.
  const plainRoles = await Promise.all(otherRoles.map(([, id]) => sample(page, id)));
  await page.evaluate(roles => {
    window.markBeforeRestyle = [...CSS.highlights.get("atha-highlights")][0];
    for (const [name, id] of roles) {
      const range = document.createRange();
      range.selectNodeContents(window.annotationFixtureBook.querySelector(id).firstChild);
      CSS.highlights.set(name, new Highlight(range));
    }
  }, otherRoles);
  const paintedRoles = [];
  for (const [index, [, id, rgb, alpha]] of otherRoles.entries()) {
    const painted = await sample(page, id);
    await expectPaint(page, plainRoles[index], painted, rgb, alpha);
    paintedRoles.push(painted);
  }
  const styleSettings = await openSettings(page);
  const warmYellow = choice(styleSettings, "暖黄");
  await radioLabel(warmYellow).waitFor();
  assert.ok(await warmYellow.isChecked(), "legacy preferences retain the historical default");
  assert.ok(await choice(styleSettings, "柔和").isChecked());
  await expectPaint(page, before, marked, [217, 155, 67], 0.26);
  await warmYellow.focus();
  await page.keyboard.press("ArrowRight");
  assert.ok(await choice(styleSettings, "青绿").isChecked());
  const clear = choice(styleSettings, "清晰");
  const target = await radioLabel(clear).boundingBox();
  assert.ok(target.width >= 44 && target.height >= 44);
  await styleSettings.screenshot({ path: fileURLToPath(new URL(prefix + "-style-light-narrow.png", artifacts)) });
  await closeSettings(page, styleSettings);
  const tealSoft = await sample(page, "#target");
  await expectPaint(page, before, tealSoft, [47, 161, 128], 0.25);

  await openSettings(page);
  await radioLabel(clear).tap();
  assert.ok(await clear.isChecked());
  await page.evaluate(uiKey => {
    const persist = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, data) {
      if (key === uiKey) throw new DOMException("fixture write failure", "QuotaExceededError");
      return persist.call(this, key, data);
    };
    window.restoreStyleStorage = () => { Storage.prototype.setItem = persist; };
  }, uiKey);
  await choice(styleSettings, "青绿").focus();
  await page.keyboard.press("ArrowRight");
  await styleSettings.getByRole("alert").getByText("未能保存高亮样式，仍使用原样式。请重试。").waitFor();
  assert.ok(await choice(styleSettings, "青绿").isChecked());
  assert.equal(await choice(styleSettings, "蓝色").isChecked(), false);
  await closeSettings(page, styleSettings);
  const tealClear = await sample(page, "#target", prefix + "-mark-teal-clear");
  await expectPaint(page, before, tealClear, [47, 161, 128], 0.43);
  assert.ok(neighbor.equals(await sample(page, "#decoy")));
  assert.equal(await sectionPage().textContent(), pageLabel);
  assert.deepEqual(await progress(page), savedProgress);
  assert.equal(await page.evaluate(() => [...CSS.highlights.get("atha-highlights")][0] === window.markBeforeRestyle), true);
  assert.equal(await page.evaluate(() => localStorage.getItem("atha.demo.messages.v1")), noteData);
  for (const [index, [name, id]] of otherRoles.entries()) {
    assert.ok(paintedRoles[index].equals(await sample(page, id)), `${name} keeps its original paint`);
  }
  await page.evaluate(() => window.restoreStyleStorage());
  await openSettings(page);
  await radioLabel(choice(styleSettings, "蓝色")).click();
  await closeSettings(page, styleSettings);
  await expectPaint(page, before, await sample(page, "#target"), [106, 117, 219], 0.42);
  await openSettings(page);
  await radioLabel(choice(styleSettings, "青绿")).click();
  await closeSettings(page, styleSettings);

  await close(page);
  await page.setViewportSize({ width: 1320, height: 804 });
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page, 1);
  await page.waitForSelector('.reader-root[data-app-theme="dark"]');
  await openSettings(page);
  assert.ok(await choice(styleSettings, "青绿").isChecked(), "preference is shared across books");
  assert.ok(await clear.isChecked());
  await styleSettings.screenshot({ path: fileURLToPath(new URL(prefix + "-style-dark-wide.png", artifacts)) });
  await closeSettings(page, styleSettings);
  await close(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.reload();
  await open(page);
  assert.ok(tealClear.equals(await sample(page, "#target")), "persisted preference paints after a full reload");

  // Reflow into a desktop spread, then change mode/theme and let the native scrollport move.
  await page.setViewportSize({ width: 1320, height: 804 });
  await page.waitForSelector(".reader[data-reader-spread]");
  await clickText(page, "#target");
  await assertStoredActions(page);
  await back(page);

  await clickText(page, "#copy", true);
  const translate = button(capsule(page), "翻译");
  const copy = button(capsule(page), "复制");
  await translate.waitFor();
  await assertActions(page, ["标注", "对话", "查词", "翻译", "复制"]);
  const translation = page.getByRole("dialog", { name: "翻译", exact: true });
  const closeTranslation = button(translation, "关闭翻译");
  const progressLocator = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith("atha.reader.progress."));
    return JSON.parse(localStorage.getItem(key)).locator;
  });
  const originalLocator = await progressLocator();
  const requests = [];
  const recordRequest = request => requests.push(request.method());
  page.on("request", recordRequest);
  for (const action of ["close", "escape"]) {
    if (action === "close") {
      await translate.click();
    } else {
      await translate.focus();
      await page.keyboard.press("Enter");
    }
    await translation.getByText("暂未接入翻译", { exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "关闭翻译");
    assert.equal(await translation.getByText("FreshSelection", { exact: false }).count(), 0);
    assert.equal(await progressLocator(), originalLocator);
    if (action === "close") {
      await page.screenshot({ path: fileURLToPath(new URL(prefix + "-translation-panel-1320.png", artifacts)) });
      await closeTranslation.click();
    } else {
      await page.keyboard.press("Escape");
    }
    await translation.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.matches(".reader-shell"));
    assert.equal(await progressLocator(), originalLocator);
  }
  page.off("request", recordRequest);
  assert.deepEqual(requests, [], "translation makes no requests");
  assert.deepEqual(await stored(page), saved, "translation leaves the saved messages and anchors intact");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await copy.click();
  await capsule(page).waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "FreshSelection",
    "the original selection is still available for copy when the panel closes");

  await page.keyboard.press("h");
  await button(page, "排版与主题设置").click();
  const settings = page.getByRole("dialog", { name: "阅读排版设置" });
  await radioLabel(settings.getByRole("radiogroup", { name: "夜间默认" }).getByRole("radio", { name: "暖暗" })).click();
  await button(settings, "关闭").click();
  await button(page, "切换夜间模式").click();
  await page.waitForSelector('.reader-root[data-reader-theme="warm-dark"] .reader[data-theme="dark"]');
  await button(page, "排版与主题设置").click();
  await settings.getByRole("tab", { name: "本书", exact: true }).click();
  await button(settings, "连续滚动").click();
  await page.waitForSelector('.reader[data-reading-mode="scroll"]');
  await button(settings, "关闭").click();
  await page.keyboard.press("h");
  const visible = await textBox(page, "#target");
  await page.mouse.move(visible.x + visible.width / 2, visible.y + visible.height / 2);
  await page.mouse.wheel(0, 560);
  await page.waitForFunction(() => document.querySelector(".reader").scrollTop >= 500);
  assert.ok((await textBox(page, "#target")).y < 0);
  await page.mouse.wheel(0, -1200);
  await page.waitForFunction(() => document.querySelector(".reader").scrollTop === 0);
  if (warmNight) {
    assert.equal(await page.locator(".reader-root").getAttribute("data-reader-theme"), "warm-dark");
    assert.equal(await page.evaluate(() => window.annotationFixtureBook.querySelector(".book").dataset.themePalette), "warm-dark");
  }
  const dark = await sample(page, "#target", prefix + "-mark-dark");
  await clickText(page, "#target");
  await assertStoredActions(page);
  await button(capsule(page), "对话").click();
  const warmQuote = page.locator(".editorial-quote-box").getByText(passage, { exact: true });
  await warmQuote.waitFor();
  assert.equal(await warmQuote.evaluate(el => getComputedStyle(el).color), "rgb(234, 219, 198)");
  await page.screenshot({ path: fileURLToPath(new URL(prefix + "-warm-conversation.png", artifacts)) });
  await button(page.locator(".pane-c"), "关闭笔记工作区").click();
  await clickText(page, "#target");
  await assertStoredActions(page);
  await button(capsule(page), "删除").click();
  await button(page, "确认删除").click();
  await page.getByRole("status").getByText("已删除标注与对话").waitFor();
  await capsule(page).waitFor({ state: "hidden" });
  assert.deepEqual(await readMark(page), []);
  await expectPaint(page, await sample(page, "#target", prefix + "-mark-deleted"), dark, [81, 193, 153], 0.38);
  assert.ok((await stored(page))[0].messages[0].deleted);

  // A new warm-dark capture retains its own ink and canvas in the history view.
  await clickText(page, "#copy", true);
  await button(capsule(page), "标注").click();
  await page.getByRole("status").getByText("已高亮原文").waitFor();
  await clickText(page, "#copy");
  await button(capsule(page), "对话").click();
  await button(page, "更多原文操作").click();
  await page.getByRole("menuitem", { name: "历史快照" }).click();
  const snapshot = page.getByRole("dialog", { name: "原文历史快照" });
  const captured = snapshot.locator('.book[data-theme="dark"][data-theme-palette="warm-dark"]');
  await captured.getByText("FreshSelection").waitFor();
  assert.deepEqual(await captured.evaluate(el => {
    const computed = getComputedStyle(el);
    return [computed.color, computed.backgroundColor, computed.colorScheme];
  }), ["rgb(234, 219, 198)", "rgb(43, 34, 28)", "dark"]);
  await button(snapshot, "关闭").click();
  await button(page.locator(".pane-c"), "关闭笔记工作区").click();

  // A stale locator with two identical candidates must project neither one.
  await close(page);
  await page.evaluate(saved => {
    const state = JSON.parse(localStorage.getItem("atha.demo.messages.v1"));
    const source = saved[0].messages[0].source;
    const locator = JSON.parse(source.canonicalLocator);
    locator.start.offset = 0;
    locator.end.offset = source.selectedText.length;
    source.canonicalLocator = JSON.stringify(locator);
    state.conversations = saved;
    localStorage.setItem("atha.demo.messages.v1", JSON.stringify(state));
  }, saved);
  await open(page);
  assert.deepEqual(await readMark(page), [], "never mark the first identical string by default");
  await close(page);
  await page.evaluate(uiKey => localStorage.setItem(uiKey, JSON.stringify({
    shelfMobileColumns: 3, annotationHighlightColor: "blue; color:red", annotationHighlightStrength: ["clear"],
  })), uiKey);
  await page.reload();
  await open(page);
  await openSettings(page);
  assert.ok(await warmYellow.isChecked(), "unrecognized values fall back to the default color");
  assert.ok(await choice(styleSettings, "柔和").isChecked(), "unrecognized values fall back to soft");
  await closeSettings(page, styleSettings);

  // Reset the public demo to test a new paginated book with a cross-paragraph mark.
  await page.evaluate(() => localStorage.clear());
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(base);
  await open(page);
  await openSettings(page);
  await radioLabel(choice(styleSettings, "青绿")).click();
  await radioLabel(clear).click();
  await closeSettings(page, styleSettings);
  const plainNew = await sample(page, "#cross-middle");
  const start = await textBox(page, "#cross-start");
  const end = await textBox(page, "#cross-end");
  const selectAcrossParagraphs = async () => {
    await page.mouse.move(start.x + 5, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width - 5, end.y + end.height / 2, { steps: 8 });
    await page.mouse.up();
    assert.match(await page.evaluate(() => getSelection().toString()), /Start\s+x\s+Cross/);
  };
  await selectAcrossParagraphs();
  await button(capsule(page), "对话").click();
  const draft = page.locator(".pane-c");
  await draft.locator(".source-quote").waitFor();
  assert.equal(await draft.locator(".source-quote").getByRole("button").count(), 0);
  assert.equal(await button(draft, "更多原文操作").count(), 0);
  await button(draft, "放弃草稿").click();
  await draft.waitFor({ state: "hidden" });
  await button(page, "关闭笔记工作区").click();
  await page.locator(".workspace-overlay").waitFor({ state: "hidden" });
  await selectAcrossParagraphs();
  assert.ok(!plainNew.equals(await sample(page, "#cross-middle")), "native selection still paints");
  await button(capsule(page), "标注").click();
  await capsule(page).waitFor({ state: "hidden" });
  await page.waitForFunction(() => [...(CSS.highlights.get("atha-highlights") ?? [])].length === 1);
  await expectPaint(page, plainNew, await sample(page, "#cross-middle"), [47, 161, 128], 0.43);
  await clickText(page, "#cross-middle");
  await assertStoredActions(page);
  await back(page);
  await capsule(page).waitFor({ state: "hidden" });
  const gapX = await page.evaluate(() => window.annotationFixtureBook
    .querySelector("#cross-middle").getBoundingClientRect().right - 4);
  const middle = await textBox(page, "#cross-middle");
  assert.ok(gapX > page.viewportSize().width * 0.65 && gapX > middle.x + middle.width);
  await page.mouse.click(gapX, middle.y + middle.height / 2);
  await sectionPage().getByText(/^本节 2\//).waitFor();
  assert.equal(await capsule(page).count(), 0, "only painted text should claim the tap");

  console.log(`${prefix}${warmNight ? " / 暖暗" : ""}：纯标注像素、样式选择、保存失败回退、跨书和重载通过。`);

  await verifyMouseAndKeyboardFeedback(browser, errors, prefix);
  assert.deepEqual(errors, []);
  console.log(`${prefix}：选区菜单、翻译壳鼠标／键盘与 Locator、复制、纯标注、精确 Range、翻页、重开、回跳、对页、暗色滚动和删除通过。`);
} finally {
  await browser?.close();
  await new Promise(resolve => preview.httpServer.close(resolve));
}

async function assertActions(page, labels) {
  await capsule(page).getByRole("toolbar", { name: "选区操作" }).waitFor();
  const actions = await capsule(page).getByRole("button").evaluateAll(buttons => buttons.map(item => {
    const { width, height, color, backgroundColor } = getComputedStyle(item);
    return {
      name: item.getAttribute("aria-label"), title: item.title, text: item.textContent.trim(),
      icon: Boolean(item.querySelector('svg[aria-hidden="true"]')),
      width, height, color, backgroundColor,
    };
  }));
  assert.deepEqual(actions.map(({ name, title, text, icon }) => ({ name, title, text, icon })),
    labels.map(name => ({ name, title: name, text: "", icon: true })));
  const neutral = actions.filter(({ name }) => name !== "删除");
  for (const { width, height, color, backgroundColor } of neutral) {
    assert.equal(width, height, "each control has a square hit area");
    assert.equal(width, neutral[0].width, "all ordinary buttons have equal dimensions");
    assert.equal(color, neutral[0].color, "all ordinary icons have equal emphasis");
    assert.equal(backgroundColor, "rgba(0, 0, 0, 0)", "no ordinary action is highlighted by default");
  }
}

async function assertStoredActions(page) {
  await button(capsule(page), "删除").waitFor();
  await assertActions(page, ["对话", "查词", "删除"]);
}
