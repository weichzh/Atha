import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";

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
  const position = page.locator("footer span");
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
  await page.getByRole("button", { name: "下一页" }).click();
  await page.waitForFunction(first => document.querySelector("footer span")?.innerText !== first, start);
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
  assert.equal(await position.innerText(), saved);
  await page.keyboard.press("Escape");
  await page.getByLabel("搜索", { exact: true }).waitFor();
  await page.locator(".popup").waitFor({ state: "hidden" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await resume.tap();
  await page.locator("html[data-reader-ready]").waitFor();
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
  await position.waitFor();
  const next = page.getByRole("button", { name: "下一页" });
  for (let i = 0; i < 30 && await next.isEnabled(); i++) {
    const before = await position.innerText();
    await next.tap();
    await page.waitForFunction(previous => document.querySelector("footer span")?.innerText !== previous, before);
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
  await button("下一页").waitFor();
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
