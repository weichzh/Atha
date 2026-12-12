// Build reader/app first. Use the same Playwright setup as reader-app.browser.mjs.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { preview as startPreview } from "vite";

const { chromium } = createRequire(import.meta.url)("playwright");
const appRoot = fileURLToPath(new URL("../", import.meta.url));
const artifacts = new URL("../../../artifacts/local/audits/reader-settings-minimal-controls/", import.meta.url);
const screenshot = (page, name) => page.screenshot({
  path: fileURLToPath(new URL(name + ".png", artifacts)),
  animations: "disabled",
});
const preview = await startPreview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
const base = `http://127.0.0.1:${preview.httpServer.address().port}/`;

async function open(page) {
  await page.goto(base);
  const book = page.locator('[data-shelf-area="catalog"]').first();
  const version = await book.getAttribute("data-book-id");
  assert.match(version, /^[0-9a-f]{64}$/);
  await book.click();
  await page.waitForFunction(() => document.documentElement.dataset.status === "pass" &&
    document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
    !document.querySelector(".opening-cover, .opening-back"));
  return version.slice(0, 16);
}

async function verticalTouch(page) {
  const cdp = await page.context().newCDPSession(page);
  const box = await page.locator(".reader-frame").boundingBox();
  const y = Math.round(box.y + box.height * 0.46);
  const x = Math.round(box.x + box.width * 0.52);
  const send = (type, delta) => cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: delta === undefined ? [] : [{ x, y: y + delta }],
  });
  await send("touchStart", 0);
  return {
    move: delta => send("touchMove", delta),
    async finish(cancel = false) {
      await send(cancel ? "touchCancel" : "touchEnd");
      await cdp.detach();
    },
  };
}

async function regionGeometry(page) {
  const box = async selector => page.locator(selector).boundingBox();
  const [top, frame, bottom] = await Promise.all([box(".reader-top-bar"), box(".reader-frame"), box(".reader-bottom-bar")]);
  assert.ok(top.y + top.height <= frame.y && bottom.y >= frame.y + frame.height,
    JSON.stringify({ top, frame, bottom }));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  return frame;
}

const runningStatus = page => page.locator(".running-foot");
const settings = page => page.getByRole("dialog", { name: "阅读排版设置" });
const more = page => page.getByRole("button", { name: "更多阅读操作" });
const menu = page => page.locator(".reader-quick-actions");
const settingsHandle = page => settings(page).getByRole("button", { name: /^(关闭面板|关闭)$/ });
const classicSettings = page => page.getByRole("button", { name: "排版与主题设置" });
const notes = page => page.getByRole("button", { name: "打开笔记与对话" });
const scope = (page, name) => settings(page).getByRole("tab", { name, exact: true });
const pane = page => page.locator(".pane-b");
const back = page => page.evaluate(() => window.__athaHandleBack());
const lamp = page => page.locator(".bookmark-lamp");
const markedPage = page => page.locator(".running-head svg[aria-label='当前页已加书签']");
const settle = page => page.waitForFunction(() => !document.querySelector(".reader.pulling"));
const appKey = "atha.reader.application.v1";
const expectFocus = button => button.evaluate(el => el === document.activeElement).then(assert.ok);

async function verifySettings(page, label, motion, key) {
  const dialog = settings(page);
  const handle = settingsHandle(page);
  const bookKey = `atha.reader.book.${key}.v1`;
  const progressKey = `atha.reader.progress.${key}.v1`;
  const readerData = () => page.evaluate(keys => keys.map(key => localStorage.getItem(key)),
    [appKey, bookKey, progressKey]);
  const captureGeometry = () => Promise.all([
    dialog.boundingBox(), handle.boundingBox(), dialog.getByRole("tablist").boundingBox(),
  ]);
  const before = await readerData();
  assert.ok(JSON.parse(before[2])?.locator, "requires a saved reading position");

  await classicSettings(page).click();
  await dialog.waitFor();
  await dialog.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
  });
  const original = await captureGeometry();
  assert.ok(original[1].height >= 44 && original[1].width >= 44);
  await screenshot(page, label + "-default");

  await scope(page, "默认").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await scope(page, "本书").getAttribute("aria-selected"), "true");
  await expectFocus(scope(page, "本书"));
  assert.ok(await scope(page, "本书").evaluate(el => el.classList.contains("mtrl-tab--active")
    && el.closest(".mtrl-tabs").querySelectorAll(".mtrl-tab--active").length === 1));
  assert.deepEqual(await captureGeometry(), original);
  const body = dialog.getByRole("tabpanel");
  const animation = () => body.locator(".scope-content").evaluate(el => getComputedStyle(el).animationName);
  assert.equal((await animation()) !== "none", motion);
  assert.equal(await dialog.getByRole("tabpanel").count(), 1);
  await screenshot(page, label + "-book");

  await page.keyboard.press("ArrowRight");
  assert.equal(await scope(page, "CSS").getAttribute("aria-selected"), "true");
  await expectFocus(scope(page, "CSS"));
  assert.deepEqual(await captureGeometry(), original);
  const newModule = dialog.getByRole("button", { name: "新建模块" });
  await newModule.waitFor();
  assert.deepEqual(await captureGeometry(), original, "loading CSS must not size the outer panel");
  assert.deepEqual(await readerData(), before, "changing scopes must not write to reader state");
  await screenshot(page, label + "-css-tools");

  await newModule.click();
  const editor = dialog.locator(".cm-content");
  await editor.waitFor();
  await editor.click();
  assert.ok(await editor.evaluate(el => {
    const shell = el.closest(".cm-shell");
    const gutter = shell.querySelector(".cm-gutters");
    return shell.matches(":focus-within") && getComputedStyle(shell).outlineStyle === "none" &&
      getComputedStyle(gutter).borderRightWidth === "0px" &&
      getComputedStyle(gutter).backgroundColor !== getComputedStyle(shell).backgroundColor;
  }));
  await editor.press("Control+a");
  const css = ["/* 本书作用域夹具 */", ".book p { text-align: start; }",
    ...Array.from({ length: 18 }, (_, index) => `/* 测试编辑器滚动 ${index + 1} */`)].join("\n");
  await page.keyboard.insertText(css);
  await page.waitForFunction(({ bookKey, css }) =>
    JSON.parse(localStorage.getItem(bookKey))?.preferences?.styleModules?.[0]?.css === css,
  { bookKey, css });
  const book = (await readerData())[1];
  assert.ok(book);
  assert.equal((await readerData())[0], before[0]);
  await editor.press("Control+End");
  await page.keyboard.insertText('\n@import "fixture.css";');
  await dialog.locator(".validation-status.invalid").waitFor();
  assert.equal((await readerData())[1], book, "invalid edits must not write book preferences");
  await dialog.locator(".validation-status").scrollIntoViewIfNeeded();
  const cssScroll = await body.evaluate(el => el.scrollTop);
  assert.ok(cssScroll > 0, "the CSS panel must provide its own scrollport");
  await scope(page, "本书").click();
  assert.equal(await editor.isVisible(), false);
  assert.equal(await dialog.getByRole("tabpanel").count(), 1);
  await scope(page, "CSS").click();
  await dialog.locator(".validation-status.invalid").waitFor();
  assert.match(await editor.innerText(), /fixture\.css/);
  assert.equal(await body.evaluate(el => el.scrollTop), cssScroll);
  assert.deepEqual(await captureGeometry(), original);

  // The keyboard may shorten the host viewport; only the inner panel scrolls.
  const viewport = page.viewportSize();
  const locatorBeforeResize = (await readerData())[2];
  if (!motion) {
    await editor.click();
    await page.setViewportSize({ ...viewport, height: 482 });
    const clip = await body.boundingBox();
    assert.ok(clip.height > 0 && clip.y + clip.height <= 482, JSON.stringify(clip));
    await expectFocus(editor);
    assert.match(await editor.innerText(), /fixture\.css/);
    await page.setViewportSize(viewport);
  }
  await dialog.locator(".validation-status").scrollIntoViewIfNeeded();
  assert.deepEqual(await captureGeometry(), original);
  await screenshot(page, label + "-css");

  await scope(page, "本书").click();
  const reset = dialog.getByRole("button", { name: "恢复本书默认覆盖" });
  await reset.click();
  const confirmation = page.getByRole("alertdialog", { name: "恢复本书覆盖设置？" });
  await confirmation.waitFor();
  assert.equal(await back(page), true);
  await confirmation.waitFor({ state: "hidden" });
  assert.ok(await dialog.isVisible());
  assert.equal((await readerData())[1], book, "Back must cancel, not reset");
  await reset.click();
  await confirmation.waitFor();
  await confirmation.getByRole("button", { name: "取消" }).click();
  await confirmation.waitFor({ state: "hidden" });

  await scope(page, "默认").click();
  const fontSize = dialog.getByRole("slider", { name: "页面字号" });
  const brightness = dialog.getByRole("slider", { name: "画面亮度" });
  assert.equal(await fontSize.getAttribute("aria-valuetext"), `${await fontSize.getAttribute("aria-valuenow")} px`);
  assert.equal(await brightness.getAttribute("aria-valuetext"), "100%");
  await brightness.press("ArrowLeft");
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.preferences?.brightness === 99, appKey);
  assert.equal(await brightness.getAttribute("aria-valuetext"), "99%");
  assert.equal((await readerData())[1], book, "default preference changes must not write the book record");
  await brightness.press("ArrowRight");
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.preferences?.brightness === 100, appKey);
  const beforeClose = await readerData();
  assert.equal(beforeClose[2], locatorBeforeResize, "editing and viewport recovery must preserve the reading Locator");
  if (motion) await page.keyboard.press("Escape");
  else await handle.tap();
  await dialog.waitFor({ state: "hidden" });
  await expectFocus(classicSettings(page));
  assert.deepEqual(await readerData(), beforeClose, "closing without changes must preserve the Locator and preferences");
  console.log(JSON.stringify({ label, viewport, panel: original[0], tabMotion: motion }));
}


let browser;
try {
  await mkdir(artifacts, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const errors = [];
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, reducedMotion: "reduce",
  });
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 820 }, reducedMotion: "no-preference" });
  for (const page of [phone, desktop]) {
    page.setDefaultTimeout(7000);
    page.on("pageerror", error => errors.push(error.message));
  }
  const phoneKey = await open(phone);
  assert.match(await runningStatus(phone).textContent(), /本节 \d+\/\d+ 页/);
  assert.match(await phone.locator(".running-foot time").textContent(), /\d{1,2}:\d{2}/);
  assert.equal(await phone.locator(".battery-status").count(), 0);
  const startTitle = await phone.title();
  const startFrame = await phone.locator(".reader-frame").boundingBox();
  await screenshot(phone, "quiet-phone");

  await phone.locator(".running-chapter").tap();
  const directory = phone.getByRole("dialog", { name: "目录、书签与全书搜索" });
  await directory.waitFor();
  const directoryBox = await directory.boundingBox();
  assert.equal(directoryBox.y + directoryBox.height, 844);
  const tabs = await directory.getByRole("tab").all();
  const widths = await Promise.all(tabs.map(tab => tab.boundingBox().then(box => box.width)));
  assert.ok(Math.max(...widths) - Math.min(...widths) < 2);
  await screenshot(phone, "directory-phone");
  assert.equal(await back(phone), true);
  await directory.waitFor({ state: "hidden" });
  await phone.waitForFunction(() => document.activeElement?.matches(".running-chapter"));

  // Move, retreat under the threshold, and release without a save.
  let drag = await verticalTouch(phone);
  await drag.move(55);
  await lamp(phone).waitFor();
  const first = await lamp(phone).locator(".lamp-bulb").boundingBox();
  await drag.move(155);
  await lamp(phone).getByText("松开添加书签").waitFor();
  const armed = await lamp(phone).locator(".lamp-bulb").boundingBox();
  assert.ok(armed.y > first.y + 25, "the lamp must follow the finger");
  assert.equal(await lamp(phone).evaluate(el => el.classList.contains("lit")), true);
  await screenshot(phone, "bookmark-phone");
  await drag.move(34);
  await lamp(phone).getByText("下拉书签").waitFor();
  await drag.finish();
  await settle(phone);
  assert.equal(await markedPage(phone).count(), 0);

  drag = await verticalTouch(phone);
  await drag.move(148);
  await lamp(phone).getByText("松开添加书签").waitFor();
  await drag.finish(true);
  await settle(phone);
  assert.equal(await markedPage(phone).count(), 0);
  drag = await verticalTouch(phone);
  await drag.move(148);
  await drag.finish();
  await markedPage(phone).waitFor();
  drag = await verticalTouch(phone);
  await drag.move(148);
  await lamp(phone).getByText("松开取消书签").waitFor();
  assert.equal(await lamp(phone).evaluate(el => el.classList.contains("lit")), false);
  await drag.finish();
  await markedPage(phone).waitFor({ state: "detached" });
  assert.equal(await phone.title(), startTitle);

  await phone.keyboard.press("h");
  await phone.locator('[data-chrome="classic"]').waitFor();
  assert.deepEqual(await regionGeometry(phone), startFrame);
  const classicActions = phone.locator(".classic-dock-row button");
  assert.deepEqual(await classicActions.evaluateAll(actions => actions.map(action => {
    const label = action.cloneNode(true);
    label.querySelector(".notes-badge")?.remove();
    return label.textContent.trim();
  })), ["目录", "笔记", "进度", "夜间", "样式"]);
  const progress = phone.getByRole("dialog", { name: "阅读进度", exact: true });
  const progressTrigger = phone.getByRole("button", { name: "进度", exact: true });
  assert.equal(await phone.getByRole("slider").count(), 0);
  await screenshot(phone, "classic-phone");
  const beforeProgress = await phone.title();
  await progressTrigger.tap();
  await progress.waitFor();
  assert.deepEqual(await regionGeometry(phone), startFrame);
  await screenshot(phone, "classic-progress-phone");
  await progress.getByRole("button", { name: "下一页" }).tap();
  await phone.waitForFunction(title => document.title !== title, beforeProgress);
  await progress.getByRole("button", { name: "上一页" }).tap();
  await phone.waitForFunction(title => document.title === title, beforeProgress);
  await phone.keyboard.press("Escape");
  await progress.waitFor({ state: "hidden" });
  await phone.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "进度");
  await phone.getByRole("button", { name: "切换夜间模式" }).tap();
  await phone.waitForSelector('.reader-root[data-reader-theme="dark"]');
  await phone.getByRole("button", { name: "切换日间模式" }).tap();
  await phone.waitForSelector('.reader-root:not([data-reader-theme="dark"])');
  await phone.getByRole("button", { name: "排版与主题设置" }).tap();
  await settings(phone).getByRole("radiogroup", { name: "日间默认" }).getByRole("radio", { name: "暖纸" }).locator("..").locator("label").tap();
  await settings(phone).getByRole("radiogroup", { name: "当前书页色调" }).getByRole("radio", { name: "暖纸" }).locator("..").locator("label").tap();
  await phone.waitForSelector('.reader-root[data-reader-theme="paper"]');
  await phone.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.preferences?.theme === "paper", appKey);
  await settings(phone).getByRole("radiogroup", { name: "当前书页色调" }).getByRole("radio", { name: "深色" }).locator("..").locator("label").tap();
  await phone.waitForSelector('.reader-root[data-reader-theme="dark"]');
  await settings(phone).getByRole("button", { name: /^(关闭面板|关闭)$/ }).tap();
  await phone.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.preferences?.theme === "dark", appKey);
  await verifySettings(phone, "phone-dark", false, phoneKey);
  await phone.getByRole("button", { name: "切换日间模式" }).tap();
  await phone.waitForSelector('.reader-root[data-reader-theme="paper"]');
  await phone.getByRole("button", { name: "排版与主题设置" }).tap();
  await settings(phone).getByRole("button", { name: "极简", exact: true }).tap();
  await settings(phone).getByRole("button", { name: /^(关闭面板|关闭)$/ }).tap();
  await phone.locator('[data-chrome="minimal"]').waitFor();
  assert.deepEqual(await regionGeometry(phone), startFrame);
  const top = phone.locator(".reader-top-bar");
  const [leading, chapterBox, trailing] = await Promise.all([
    top.getByRole("button", { name: "返回书架" }).boundingBox(),
    top.getByRole("button", { name: /打开目录$/ }).boundingBox(),
    more(phone).boundingBox(),
  ]);
  assert.ok(leading.x < chapterBox.x && chapterBox.x < trailing.x, "leading action, chapter and overflow stay in visual order");
  await screenshot(phone, "minimal-phone");

  // Android Back closes the anchored actions first, then controls; Escape agrees.
  await more(phone).tap();
  await menu(phone).waitFor();
  assert.deepEqual((await menu(phone).getByRole("menuitem").allTextContents()).map(text => text.trim()),
    ["样式设置", "退出极简模式"]);
  assert.equal(await menu(phone).getByRole("menuitem", { name: "退出极简模式", exact: true })
    .evaluate(el => getComputedStyle(el).boxShadow), "none");
  assert.equal(await phone.locator(".reader-bottom-bar").getByText("上滑打开笔记").count(), 0);
  assert.equal(await notes(phone).count(), 0, "the gesture remains the touch entry in paginated mode when enabled");
  await screenshot(phone, "minimal-menu-phone");
  await menu(phone).getByRole("menuitem", { name: "样式设置", exact: true }).tap();
  await settings(phone).waitFor();
  assert.equal(await back(phone), true);
  await settings(phone).waitFor({ state: "hidden" });
  await expectFocus(more(phone));
  const minimalProgress = phone.getByRole("button", { name: /^进度：/ });
  await minimalProgress.tap();
  await progress.waitFor();
  assert.equal(await back(phone), true);
  await progress.waitFor({ state: "hidden" });
  await expectFocus(minimalProgress);
  await more(phone).tap();
  const switchClassic = menu(phone).getByRole("menuitem", { name: "退出极简模式", exact: true });
  await switchClassic.tap();
  await phone.locator('[data-chrome="classic"]').waitFor();
  assert.deepEqual(await regionGeometry(phone), startFrame);
  await phone.getByRole("button", { name: "排版与主题设置" }).tap();
  await settings(phone).getByRole("button", { name: "极简", exact: true }).tap();
  await settings(phone).getByRole("button", { name: /^(关闭面板|关闭)$/ }).tap();
  await more(phone).tap();
  assert.equal(await back(phone), true);
  await menu(phone).waitFor({ state: "hidden" });
  assert.equal(await more(phone).getAttribute("aria-expanded"), "false");
  await more(phone).tap();
  await phone.keyboard.press("Escape");
  await phone.waitForFunction(() => document.querySelector('[aria-label="更多阅读操作"]')?.getAttribute("aria-expanded") === "false");

  const chapter = phone.locator(".island-chapter");
  const startChapter = await chapter.textContent();
  await phone.getByRole("button", { name: "下一章" }).tap();
  await phone.waitForFunction((label) => document.querySelector(".island-chapter")?.textContent !== label, startChapter);
  await phone.getByRole("button", { name: "上一章" }).tap();
  await phone.waitForFunction((label) => document.querySelector(".island-chapter")?.textContent === label, startChapter);
  await phone.keyboard.press("h");
  await runningStatus(phone).waitFor();
  drag = await verticalTouch(phone);
  await drag.move(-145);
  await phone.getByText("松开打开笔记", { exact: true }).waitFor();
  await drag.finish();
  await pane(phone).waitFor();
  assert.equal(await back(phone), true);
  await pane(phone).waitFor({ state: "hidden" });
  await runningStatus(phone).waitFor();
  assert.equal(await phone.title(), startTitle);

  // Changing the mode in a scroll book does not force it to repaginate.
  await phone.keyboard.press("h");
  await more(phone).tap();
  await menu(phone).getByRole("menuitem", { name: "样式设置", exact: true }).tap();
  await scope(phone, "本书").tap();
  await settings(phone).getByRole("button", { name: "连续滚动" }).tap();
  await phone.waitForSelector('.reader[data-reading-mode="scroll"]');
  await phone.waitForFunction(key => JSON.parse(localStorage.getItem(`atha.reader.book.${key}.v1`))
    ?.preferences?.readingMode === "scroll", phoneKey);
  await phone.evaluate(() => {
    const now = Date.now;
    const checkoutTime = now();
    Date.now = () => checkoutTime;
    window.restoreBackTestClock = () => { Date.now = now; };
  });
  await settingsHandle(phone).tap();
  await notes(phone).tap();
  await pane(phone).waitFor();
  await screenshot(phone, "minimal-scroll-notes");
  assert.equal(await back(phone), true);
  await pane(phone).waitFor({ state: "hidden" });
  await phone.evaluate(() => window.restoreBackTestClock());
  assert.equal(await phone.locator(".reader").getAttribute("data-reading-mode"), "scroll");
  await phone.keyboard.press("h");
  await more(phone).tap();
  await menu(phone).getByRole("menuitem", { name: "样式设置", exact: true }).tap();
  await scope(phone, "默认").tap();
  await settings(phone).getByRole("button", { name: "经典", exact: true }).tap();
  await settings(phone).getByRole("button", { name: /^(关闭面板|关闭)$/ }).tap();
  await phone.locator('[data-chrome="classic"]').waitFor();
  await phone.keyboard.press("h");
  await runningStatus(phone).waitFor();
  drag = await verticalTouch(phone);
  await drag.move(-145);
  await drag.finish();
  await phone.waitForFunction(() => document.querySelector(".reader")?.scrollTop > 0);
  assert.equal(await lamp(phone).count(), 0);
  assert.equal(await pane(phone).count(), 0);
  assert.equal(await phone.locator(".reader").getAttribute("data-reading-mode"), "scroll");

  // Select a known span through the normal selection listener; exercise the real clipboard
  // in Chromium, then make a subsequent write fail without losing the selected passage.
  await desktop.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await desktop.addInitScript(() => {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      return attach.call(this, this.classList.contains("reader-content-host") ? { ...options, mode: "open" } : options);
    };
  });
  await desktop.bringToFront();
  const desktopKey = await open(desktop);
  const select = async () => {
    const { x, y } = await desktop.locator(".reader-content-host").evaluate(host => {
      const text = host.shadowRoot.querySelector("p").firstChild;
      const start = text.textContent.indexOf("MARGINS");
      if (start < 0) throw new Error("Expected the sample EPUB opening line");
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, start + "MARGINS".length);
      const box = range.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await desktop.mouse.dblclick(x, y);
    return desktop.evaluate(() => window.getSelection().toString().trim());
  };
  // The Material toolbar role lives inside shadow DOM; its slotted buttons
  // remain light-DOM siblings of that shadow subtree for Playwright locators.
  const selectionActions = desktop.locator(".selection-capsule");
  const toolbar = selectionActions.getByRole("toolbar", { name: "选区操作" });
  const copy = selectionActions.getByRole("button", { name: "复制", exact: true });
  const selectedText = await select();
  assert.equal(selectedText, "MARGINS");
  await toolbar.waitFor();
  await copy.click();
  await desktop.getByRole("status").getByText("已复制").waitFor();
  assert.equal(await desktop.evaluate(() => navigator.clipboard.readText()), selectedText);
  await copy.waitFor({ state: "detached" });
  await screenshot(desktop, "copy-desktop");
  await desktop.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException("Fixture denied clipboard", "NotAllowedError"));
  });
  assert.equal(await select(), selectedText);
  await toolbar.waitFor();
  await copy.click();
  await desktop.getByRole("status").getByText("未能复制，请重试").waitFor();
  assert.equal(await copy.isVisible(), true);
  assert.equal(await desktop.evaluate(() => window.getSelection().toString().trim()), selectedText);
  await desktop.keyboard.press("Escape");
  await copy.waitFor({ state: "detached" });
  await desktop.getByRole("status").getByText("未能复制，请重试").waitFor({ state: "hidden" });
  await desktop.keyboard.press("h");
  await regionGeometry(desktop);
  await screenshot(desktop, "classic-desktop");
  await verifySettings(desktop, "desktop-light", true, desktopKey);

  const noGesture = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true });
  noGesture.on("pageerror", error => errors.push(error.message));
  await noGesture.addInitScript(() => localStorage.setItem("atha.ui.prefs.v1",
    JSON.stringify({ readerChromeStyle: "minimal", gestureSwipeUpNotes: false })));
  await open(noGesture);
  assert.equal(await notes(noGesture).count(), 0, "there must be no persistent touch entry with controls closed");
  await noGesture.keyboard.press("h");
  await notes(noGesture).tap();
  await pane(noGesture).waitFor();
  assert.equal(await back(noGesture), true);
  await pane(noGesture).waitFor({ state: "hidden" });
  await noGesture.keyboard.press("n");
  await pane(noGesture).waitFor();
  assert.equal(await noGesture.locator(".reader").getAttribute("data-reading-mode"), "paged");
  assert.deepEqual(errors, []);
  console.log("Reader controls, fixed scopes, CSS editing, storage scope, Back/focus, touch and clipboard passed.");
} finally {
  await browser?.close();
  await new Promise(resolve => preview.httpServer.close(resolve));
}
