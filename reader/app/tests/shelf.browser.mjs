import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";

async function showReaderTools(page) {
  await page.locator(".folio").waitFor();
  await page.locator(".opening").waitFor({ state: "hidden" });
  const body = page.locator(".reader-frame");
  const before = await body.boundingBox();
  const { width, height } = page.viewportSize();
  await page.touchscreen.tap(width / 2, Math.round(height * 0.625));
  await page.locator("header.reader-tools").waitFor();
  assert.deepEqual(await body.boundingBox(), before);
  const header = await page.locator("header.reader-tools").boundingBox();
  const footer = await page.locator("footer.reader-tools").boundingBox();
  assert.deepEqual(header, await page.locator(".running-head").boundingBox());
  assert.deepEqual(footer, await page.locator(".folio").boundingBox());
  assert.equal(before.y, header.y + header.height);
  assert.equal(before.y + before.height, footer.y);
}

test("从书架搜索样书，翻页后返回并在刷新后续读", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 720 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  const sort = page.getByRole("button", { name: "排序" });
  const sheet = page.locator(".sheet-modal.modal-in");
  for (const label of ["搜索", "排序"]) {
    const button = page.getByRole("button", { name: label, exact: true });
    const box = await button.boundingBox();
    const icon = await button.locator("svg").boundingBox();
    assert.ok(box && icon && box.width >= 48 && box.height >= 48);
    assert.equal(box.x + box.width / 2, icon.x + icon.width / 2);
    assert.equal(box.y + box.height / 2, icon.y + icon.height / 2);
  }
  const selectionMode = node => getComputedStyle(node).userSelect;
  assert.equal(await page.locator("h1").evaluate(selectionMode), "none");
  assert.equal(await page.locator("main button b").first().evaluate(selectionMode), "none");
  const searchLocation = await page.getByRole("button", { name: "搜索", exact: true }).boundingBox();
  const sortLocation = await sort.boundingBox();
  assert.equal(searchLocation.y + searchLocation.height, sortLocation.y);
  const firstCover = await page.locator("main .cover").first().boundingBox();
  const navbar = await page.locator(".navbar-inner").boundingBox();
  assert.equal(searchLocation.y - navbar.y, firstCover.y - sortLocation.y - sortLocation.height);
  await page.evaluate(() => document.documentElement.style.setProperty("--app-safe-area-top", "39px"));
  const safeSearch = await page.getByRole("button", { name: "搜索", exact: true }).boundingBox();
  const safeSort = await sort.boundingBox();
  assert.equal(safeSearch.y, searchLocation.y + 39);
  assert.equal(safeSort.y, sortLocation.y + 39);
  await page.evaluate(() => document.documentElement.style.removeProperty("--app-safe-area-top"));
  await sort.tap();
  await sheet.waitFor();
  assert.equal(await sheet.getByLabel("默认排序").isChecked(), true);
  await sheet.getByText("书名", { exact: true }).tap();
  await sheet.waitFor({ state: "hidden" });
  await page.getByLabel("搜索", { exact: true }).tap();
  const field = page.getByRole("searchbox");
  assert.equal(await field.evaluate(node => node === document.activeElement), true);
  assert.equal(await field.evaluate(selectionMode), "text");
  assert.deepEqual(await sort.boundingBox(), sortLocation);
  await field.fill("不存在的书名");
  await page.getByText("没有找到相关书籍").waitFor();
  await page.getByRole("button", { name: "清除搜索" }).tap();
  assert.equal(await field.inputValue(), "");
  await field.fill("vance");
  await page.getByRole("button", { name: "清空输入" }).tap();
  assert.equal(await field.inputValue(), "");
  await page.getByRole("button", { name: "退出搜索" }).tap();
  await page.getByLabel("搜索", { exact: true }).tap();
  await field.fill("vance");
  await page.getByRole("button", { name: /潮汐与纸页/ }).click();
  await page.locator("html[data-reader-ready]").waitFor();
  await showReaderTools(page);
  const position = page.locator(".folio span");
  const start = await position.innerText();
  assert.equal(await page.locator(".reader-content-host").evaluate(selectionMode), "text");
  const menu = page.getByRole("group", { name: "正文选区" });
  const touch = await page.context().newCDPSession(page);
  for (const gesture of ["长按", "拖选"]) {
    if (gesture === "长按") {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 140, y: 393 }] });
      await menu.waitFor();
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await page.mouse.move(40, 394);
      await page.mouse.down();
      await page.mouse.move(261, 394, { steps: 14 });
      await page.mouse.up();
    }
    await menu.getByRole("button", { name: "复制" }).waitFor();
    assert.ok(await page.evaluate(() => document.getSelection()?.toString().trim()));
    if (gesture === "长按") await menu.getByText("取消").tap();
    else await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await position.innerText(), start);
    assert.equal(await page.evaluate(() => document.getSelection()?.toString()), "");
  }
  const footer = await page.locator("footer").boundingBox();
  assert.ok(footer && footer.height < 100);
  for (const item of await page.locator("footer > *").all()) {
    const box = await item.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 360 && box.y + box.height <= 720);
  }
  await page.touchscreen.tap(332, 460);
  await page.waitForFunction(first => document.querySelector(".folio span")?.innerText !== first, start);
  const saved = await position.innerText();
  await page.getByRole("button", { name: /书架/ }).click();
  assert.equal(await field.inputValue(), "vance");
  await field.fill("");
  const resume = page.getByRole("button", { name: /继续阅读/ });
  await resume.waitFor();
  const bar = await resume.boundingBox();
  assert.ok(bar && bar.x > 0 && bar.x + bar.width < 360);
  assert.equal(await page.getByRole("main").getByRole("button", { name: /潮汐与纸页/ }).count(), 1);
  await page.reload();
  await sort.tap();
  await sheet.waitFor();
  assert.equal(await sheet.getByLabel("书名").isChecked(), true);
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /继续阅读/ }).tap();
  await page.locator("html[data-reader-ready]").waitFor();
  await showReaderTools(page);
  assert.equal(await position.innerText(), saved);
  await page.keyboard.press("Escape");
  await page.getByLabel("搜索", { exact: true }).waitFor();
  await page.locator(".popup").waitFor({ state: "hidden" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await resume.tap();
  await page.locator("html[data-reader-ready]").waitFor();
  await showReaderTools(page);
  const dragDown = async y => {
    for (let offset = 0; offset <= 400; offset += 50) {
      await touch.send("Input.dispatchTouchEvent", {
        type: offset ? "touchMove" : "touchStart",
        touchPoints: [{ x: 180, y: y + offset }],
      });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await dragDown(120);
  assert.ok(await page.locator(".popup.modal-in").isVisible());
  await page.locator("header.reader-tools").waitFor();
  await dragDown(25);
  await page.locator(".popup").waitFor({ state: "hidden" });
  await resume.waitFor();
  await resume.tap();
  await showReaderTools(page);
  await position.waitFor();
  for (let i = 0; i < 30; i++) {
    const chapter = await page.locator(".running-head span").innerText();
    const before = await position.innerText();
    const [current, total] = before.split(" / ");
    if (chapter.includes("第三章") && current === total) break;
    await page.touchscreen.tap(332, 460);
    await page.waitForFunction(([title, folio]) =>
      document.querySelector(".running-head span")?.innerText !== title ||
      document.querySelector(".folio span")?.innerText !== folio, [chapter, before]);
  }
  await page.getByRole("button", { name: /书架/ }).tap();
  await resume.waitFor();
  const metadata = page.locator("main button small").first();
  assert.equal(await metadata.locator(".percent").innerText(), "100%");
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 720 });
    const row = await metadata.boundingBox();
    const author = await metadata.locator(".author").boundingBox();
    const percent = await metadata.locator(".percent").boundingBox();
    assert.equal(row.x, author.x);
    assert.ok(author.x + author.width < percent.x);
    assert.equal(percent.x + percent.width, row.x + row.width);
    assert.ok(await metadata.locator(".author").evaluate(node => node.scrollWidth > node.clientWidth));
    assert.ok(await metadata.locator(".percent").evaluate(node => node.scrollWidth === node.clientWidth));
  }
  assert.deepEqual(errors, []);
});

test("选择模式替换续读栏，搜索、详情和返回操作保留上下文", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 720 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  const button = name => page.getByRole("button", { name, exact: true });
  const book = page.locator("main button").first();
  const actions = page.getByRole("group", { name: "书籍操作", exact: true });
  const gesture = await page.context().newCDPSession(page);
  const rect = await book.boundingBox();
  await gesture.send("Input.dispatchTouchEvent", {
    type: "touchStart", touchPoints: [{ x: rect.x + 25, y: rect.y + 40 }],
  });
  await actions.waitFor();
  await gesture.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 90, y: 245 }] });
  assert.deepEqual(await book.boundingBox(), rect);
  await gesture.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.equal(await book.getAttribute("aria-pressed"), "true");
  await button("退出选择").tap();
  await button("选择书籍").tap();
  await actions.waitFor();
  assert.ok(await button("详情").isDisabled());
  const count = await page.getByText("已选 0 本").boundingBox();
  const selectAll = await button("全选").boundingBox();
  assert.ok(count.height <= 48 && count.x + count.width < selectAll.x);
  assert.ok(selectAll.x + selectAll.width >= 340);
  await book.tap();
  assert.equal(await book.getAttribute("aria-pressed"), "true");
  await button("置顶").tap();
  await actions.waitFor({ state: "hidden" });
  await page.reload();
  await book.getByLabel("已置顶").waitFor();
  await button("选择书籍").tap();
  await book.tap();
  await button("取消置顶").tap();
  await actions.waitFor({ state: "hidden" });
  assert.equal(await book.getByLabel("已置顶").count(), 0);
  await button("选择书籍").tap();
  await book.tap();
  await button("详情").tap();
  await button("关闭").waitFor();
  await page.keyboard.press("Escape");
  await button("关闭").waitFor({ state: "hidden" });
  await button("取消全选").tap();
  assert.equal(await book.getAttribute("aria-pressed"), "false");
  await button("全选").tap();
  await button("退出选择").tap();
  await actions.waitFor({ state: "hidden" });
  await book.tap();
  await showReaderTools(page);
  await button("进度").waitFor();
  await page.keyboard.press("Escape");
  const resume = page.getByRole("button", { name: /继续阅读/ });
  await resume.waitFor();
  await button("搜索").tap();
  await page.getByRole("searchbox").fill("vance");
  const box = await book.boundingBox();
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart", touchPoints: [{ x: box.x + 20, y: box.y + 25 }],
  });
  await actions.waitFor();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.getByText("已选 1 本").waitFor();
  assert.equal(await resume.count(), 0);
  assert.equal(await book.getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape");
  await resume.waitFor();
  assert.equal(await page.getByRole("searchbox").inputValue(), "vance");
  assert.deepEqual(errors, []);
});

test("沉浸阅读、目录跳转、进度回跳和排版恢复", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  const button = name => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const fullscreen = async () => {
    await page.waitForFunction(() => {
      const rect = document.querySelector(".reader-fullscreen [role=dialog]")?.getBoundingClientRect();
      return rect && rect.y === 0 && rect.height === innerHeight && rect.width === innerWidth;
    });
  };
  await page.getByRole("button", { name: /潮汐与纸页/ }).first().tap();
  await page.locator(".opening.ready").waitFor();
  assert.equal(await page.locator("html[data-reader-ready]").count(), 1);
  assert.equal(await page.locator(".preloader:visible").count(), 0);
  await page.locator(".folio").waitFor();
  assert.match(await page.locator(".folio time").innerText(), /^\d{2}:\d{2}$/);
  assert.equal(await button("目录").count(), 0);
  await showReaderTools(page);
  await page.touchscreen.tap(160, 400);
  await showReaderTools(page);
  const position = page.locator(".folio span");
  const start = await position.innerText();
  assert.deepEqual(await page.locator("footer button").evaluateAll(nodes => nodes.map(n => n.ariaLabel)),
    ["目录", "笔记", "进度", "主题", "排版"]);
  const bodyBox = await page.locator(".reader-frame").boundingBox();
  await button("进度").tap();
  await page.waitForFunction(() => document.querySelector(".dock-sheet.opened")?.getBoundingClientRect().bottom === innerHeight);
  assert.deepEqual(await page.locator(".reader-frame").boundingBox(), bodyBox);
  assert.equal(await page.locator(".dismiss-zone").evaluate(node => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)");
  const sheetBox = await dialog.boundingBox();
  const touch = await page.context().newCDPSession(page);
  for (let delta = 0; delta <= 180; delta += 30) {
    await touch.send("Input.dispatchTouchEvent", {
      type: delta ? "touchMove" : "touchStart",
      touchPoints: [{ x: 160, y: sheetBox.y + 16 + delta }],
    });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await dialog.waitFor({ state: "detached" });
  await button("排版").tap();
  await dialog.waitFor();
  assert.deepEqual(await page.locator(".reader-frame").boundingBox(), bodyBox);
  await button("增大字号").tap();
  await page.waitForFunction(old => document.querySelector(".folio span").innerText !== old, start);
  await button("减小字号").tap();
  await page.waitForFunction(old => document.querySelector(".folio span").innerText === old, start);
  // Check narrow 320px layout has no horizontal overflow inside typography panel
  assert.equal(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth), true);
  // Switch directly via persistent dock tabs to theme panel and back
  await dialog.getByRole("button", { name: "主题", exact: true }).tap();
  await dialog.getByRole("button", { name: "纸张" }).waitFor();
  await page.touchscreen.tap(160, 140);
  await dialog.waitFor({ state: "detached" });
  await button("目录").tap();
  assert.match(await dialog.locator('[aria-current="location"]').innerText(), /第一章/);
  await fullscreen();
  const search = dialog.getByRole("searchbox");
  await search.fill("纸页上的时间层");
  assert.equal(await dialog.locator(".results button").count(), 1);
  await dialog.getByRole("button", { name: /第二章/ }).tap();
  await button("进度").tap();
  await dialog.getByText(/第二章/).waitFor();
  await button("返回原位").tap();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await position.innerText(), start);
  await button("进度").tap();
  await dialog.getByRole("slider").press("End");
  await dialog.waitFor({ state: "detached" });
  await button("进度").tap();
  await dialog.getByRole("slider", { name: "全书进度" }).waitFor();
  assert.equal(await dialog.getByRole("slider").getAttribute("aria-valuenow"), "100");
  await page.touchscreen.tap(160, 140);
  await dialog.waitFor({ state: "detached" });
  await button("添加书签").tap();
  await button("移除书签").waitFor();
  await button("更多").tap();
  await dialog.getByText("阅读统计").waitFor();
  await page.waitForFunction(() => document.querySelector(".dock-sheet.opened")?.getBoundingClientRect().bottom === innerHeight);
  await page.touchscreen.tap(150, 150);
  await dialog.waitFor({ state: "detached" });
  await button("目录").tap();
  await button("书签").tap();
  await search.fill("无匹配");
  await dialog.getByText("没有匹配的书签").waitFor();
  await search.fill("第三章");
  await dialog.locator(".results button").first().tap();
  await button("移除书签").tap();
  await button("笔记").tap();
  await fullscreen();
  await dialog.locator(".entry span").first().waitFor();
  await dialog.getByRole("button", { name: "跳回原文" }).first().tap();
  await dialog.waitFor({ state: "hidden" });
  assert.match(await page.locator(".running-head span").innerText(), /第二章/);
  await button("目录").tap();
  await button("正文").tap();
  await search.fill("潮汐");
  await dialog.locator(".results button mark").first().waitFor();
  await dialog.locator(".results button").first().tap();
  await dialog.waitFor({ state: "hidden" });
  assert.match(await page.locator(".running-head span").innerText(), /第一章/);
  await button("主题").tap();
  await dialog.getByRole("button", { name: "切换到夜间" }).tap();
  await dialog.getByRole("button", { name: "切换到白天" }).waitFor();
  await dialog.getByRole("button", { name: "切换到白天" }).tap();
  await dialog.getByRole("button", { name: "切换到夜间" }).waitFor();
  await dialog.getByRole("button", { name: "深色" }).tap();
  await page.locator('.reader[data-theme-palette="dark"]').waitFor();
  await dialog.getByRole("button", { name: "排版", exact: true }).tap();
  await button("增大字号").tap();
  await page.waitForFunction(() =>
    document.querySelector('[role="slider"][aria-label="字号"]')?.getAttribute("aria-valuenow") === "20" &&
    document.querySelector('[role="slider"][aria-label="页边距"]')?.getAttribute("aria-disabled") === "false");
  await dialog.getByRole("slider", { name: "页边距" }).tap({ position: { x: 22, y: 20 } });
  await page.waitForFunction(() =>
    document.querySelector('[role="slider"][aria-label="页边距"]')?.getAttribute("aria-valuenow") === "0" &&
    document.querySelector('[role="slider"][aria-label="页边距"]')?.getAttribute("aria-disabled") === "false");
  await dialog.getByRole("button", { name: "原书" }).tap();
  await dialog.getByRole("button", { name: "人文衬线" }).tap();
  await page.locator('.reader-content-host[data-font-family="serif"]').waitFor();
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "翻页", exact: true }).waitFor();
  await dialog.getByRole("button", { name: "翻页", exact: true }).tap();
  await page.locator('.reader[data-reading-mode="scroll"]').waitFor();
  await dialog.getByRole("button", { name: "样式 CSS" }).tap();
  await dialog.getByRole("button", { name: "新建" }).tap();
  await dialog.getByPlaceholder("名称").fill("测试间距");
  await dialog.getByPlaceholder("CSS").fill("p { letter-spacing: 0.02em; }");
  await dialog.getByRole("button", { name: "保存" }).tap();
  await dialog.getByRole("switch", { name: "启用自定义样式" }).waitFor();
  await dialog.getByRole("switch", { name: "启用自定义样式" }).tap();
  assert.equal(await dialog.getByRole("switch", { name: "启用自定义样式" }).getAttribute("aria-checked"), "false");
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "样式 CSS" }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await page.touchscreen.tap(160, 320);
  await page.touchscreen.tap(180, 360);
  await button("返回书架").tap();
  await page.getByRole("button", { name: /继续阅读/ }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: /继续阅读/ }).tap();
  await page.locator('html[data-reader-ready] .reader[data-reading-mode="scroll"][data-theme-palette="dark"]').waitFor();
  await page.locator(".opening").waitFor({ state: "hidden" });
  await page.touchscreen.tap(180, 360);
  await button("排版").tap();
  await page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="字号"]')?.getAttribute("aria-valuenow") === "20");
  assert.equal(await dialog.getByRole("slider", { name: "页边距" }).getAttribute("aria-valuenow"), "0");
  await dialog.getByRole("button", { name: "滚动", exact: true }).tap();
  await page.locator('.reader[data-reading-mode="paged"]').waitFor();
  await page.touchscreen.tap(160, 140);
  await dialog.waitFor({ state: "detached" });
  await page.touchscreen.tap(160, 400);
  await page.locator(".folio").waitFor();
  assert.deepEqual(errors, []);
});

test("划线标注、草稿恢复、对话回复修订、快照、回收站恢复与检索回跳", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 720 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);

  const button = name => page.getByRole("button", { name, exact: true });
  const convDialog = page.getByRole("dialog", { name: "笔记对话" });
  const notesDialog = page.getByRole("dialog", { name: "笔记" });
  const selMenu = page.getByRole("group", { name: "正文选区" });
  const storedMenu = page.getByRole("group", { name: "标注操作" });

  await page.getByRole("button", { name: /潮汐与纸页/ }).first().tap();
  await page.locator(".folio").waitFor();
  await page.locator(".opening").waitFor({ state: "hidden" });

  // 1. Drag-select text -> check 320px/360px menu fits -> highlight
  const selectLine = async (y) => {
    await page.mouse.move(40, y);
    await page.mouse.down();
    await page.mouse.move(240, y, { steps: 12 });
    await page.mouse.up();
    await selMenu.waitFor();
  };
  await selectLine(394);
  const menuBox = await selMenu.boundingBox();
  assert.ok(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= 360);
  const hlRect = { x: 140, y: 394 };
  await selMenu.getByRole("button", { name: "划线" }).tap();
  await selMenu.waitFor({ state: "hidden" });
  await page.getByText("已高亮原文").waitFor();

  // Reload and confirm highlight persists & tapping pure highlight shows popover
  await page.reload();
  await page.locator(".folio").waitFor();
  await page.locator(".opening").waitFor({ state: "hidden" });
  await page.waitForTimeout(150);
  await page.touchscreen.tap(hlRect.x, hlRect.y);
  await storedMenu.waitFor();
  await storedMenu.getByRole("button", { name: "写笔记" }).tap();
  await convDialog.waitFor();

  // 2. Draft persistence across close & reopen on an existing pure highlight -> upgrade to note
  const input = convDialog.getByRole("textbox", { name: "输入笔记或回复" });
  await input.fill("未发出的草稿内容");
  await convDialog.getByRole("button", { name: "返回" }).tap();
  await convDialog.waitFor({ state: "hidden" });
  await page.touchscreen.tap(hlRect.x, hlRect.y);
  await storedMenu.getByRole("button", { name: "写笔记" }).tap();
  await convDialog.waitFor();
  assert.equal(await input.inputValue(), "未发出的草稿内容");

  // Send note (upgrades pure highlight root to text note)
  await input.fill("这是**加粗**的第一条想法");
  await convDialog.getByRole("button", { name: "发送" }).tap();
  await convDialog.locator(".message-body strong").filter({ hasText: "加粗" }).waitFor();
  assert.equal(await input.inputValue(), "");

  // 3. Reply, edit, view revision history, and preview source snapshot
  await convDialog.getByRole("button", { name: "回复" }).first().tap();
  await convDialog.locator(".context-bar").waitFor();
  await input.fill("隔天补充的一条回复");
  await convDialog.getByRole("button", { name: "发送" }).tap();
  await convDialog.locator(".msg").filter({ hasText: "隔天补充的一条回复" }).waitFor();

  const rootMsg = convDialog.locator(".msg.root-msg");
  await rootMsg.getByRole("button", { name: "编辑" }).tap();
  await input.fill("这是修改后的**加粗**想法");
  await convDialog.getByRole("button", { name: "保存修改" }).tap();
  await rootMsg.locator(".message-body").filter({ hasText: "修改后的" }).waitFor();

  await rootMsg.getByRole("button", { name: "修订" }).tap();
  await rootMsg.locator(".revisions .rev-item").nth(1).waitFor();
  await rootMsg.getByRole("button", { name: "收起修订" }).tap();

  await convDialog.getByRole("button", { name: "查看原文快照" }).tap();
  await convDialog.locator(".snapshot-host").first().waitFor();
  await convDialog.getByRole("button", { name: "收起快照" }).tap();

  // Check 360px no horizontal overflow in conversation
  assert.equal(await convDialog.evaluate(n => n.scrollWidth <= n.clientWidth), true);

  // 4. Delete reply -> open 笔记 -> 回收站 -> restore reply
  const replyMsg = convDialog.locator(".msg").filter({ hasText: "隔天补充的一条回复" });
  await replyMsg.getByRole("button", { name: "删除" }).tap();
  await replyMsg.waitFor({ state: "hidden" });

  // Delete conversation with inline confirm
  await convDialog.getByRole("button", { name: "对话操作" }).tap();
  await convDialog.getByRole("menuitem", { name: "删除对话" }).tap();
  await convDialog.locator(".confirm-strip").waitFor();
  await convDialog.getByRole("button", { name: "确认删除" }).tap();
  await convDialog.waitFor({ state: "hidden" });

  // Open 笔记 panel -> 回收站 -> restore root then reply
  await showReaderTools(page);
  await button("笔记").tap();
  await notesDialog.waitFor();
  await notesDialog.getByRole("button", { name: "回收站" }).tap();
  await notesDialog.getByRole("button", { name: "恢复" }).first().waitFor();
  const rootTrashRow = notesDialog.locator(".note-row").filter({ hasText: "对话" }).first();
  await rootTrashRow.getByRole("button", { name: "恢复" }).tap();
  await page.getByText("已恢复对话").waitFor();
  const replyTrashRow = notesDialog.locator(".note-row").filter({ hasText: "回复" }).first();
  await replyTrashRow.getByRole("button", { name: "恢复" }).tap();
  await page.getByText("已恢复回复").waitFor();

  // 5. Search notes -> open matched conversation -> jump back to source
  await notesDialog.getByRole("button", { name: "全部" }).tap();
  const search = notesDialog.getByRole("searchbox");
  await search.fill("隔天补充");
  await notesDialog.locator(".note-main.entry").filter({ hasText: "隔天补充" }).waitFor();
  await notesDialog.locator(".note-main.entry").filter({ hasText: "隔天补充" }).tap();
  await convDialog.waitFor();
  await convDialog.locator(".msg.highlighted").filter({ hasText: "隔天补充的一条回复" }).waitFor();
  await convDialog.getByRole("button", { name: "回原文" }).tap();
  await convDialog.waitFor({ state: "hidden" });
  await notesDialog.waitFor({ state: "hidden" });

  // 6. New selection -> 笔记 -> close without sending -> unsent draft appears in 笔记 panel
  await selectLine(310);
  await selMenu.getByRole("button", { name: "笔记" }).tap();
  await convDialog.waitFor();
  await input.fill("稍后再写的新草稿");
  await convDialog.getByRole("button", { name: "返回" }).tap();
  await convDialog.waitFor({ state: "hidden" });
  await button("笔记").tap();
  await notesDialog.waitFor();
  await notesDialog.locator(".drafts").filter({ hasText: "稍后再写的新草稿" }).waitFor();
  await notesDialog.locator(".drafts").getByRole("button", { name: "丢弃" }).tap();
  await notesDialog.locator(".drafts").waitFor({ state: "hidden" });

  // 7. Dark palette & 320px narrow check
  await notesDialog.getByRole("button", { name: "返回阅读" }).tap();
  await notesDialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 320, height: 640 });
  await button("主题").tap();
  await page.getByRole("button", { name: "深色" }).tap();
  await page.touchscreen.tap(160, 140);
  await button("笔记").tap();
  await notesDialog.waitFor();
  assert.equal(await notesDialog.evaluate(n => n.scrollWidth <= n.clientWidth), true);
  await notesDialog.locator(".note-main.entry").first().tap();
  await convDialog.waitFor();
  assert.equal(await convDialog.evaluate(n => n.scrollWidth <= n.clientWidth), true);
  assert.deepEqual(errors, []);
});
