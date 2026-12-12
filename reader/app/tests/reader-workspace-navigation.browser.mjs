import assert from "node:assert/strict";
import { join } from "node:path";
import { DEMO_PRIMARY_BOOK_ID } from "../src/lib/data/demo-seed.ts";

const quote = "石桥下的第九盏灯只在退潮时亮起。";
const archivedQuote = "石桥旧记：退潮时才看得见灯。";
const before = Array.from({ length: 64 }, (_, i) =>
  `手记 ${i + 1}：清晨河风把树影推上石阶，渡口的人们按旧例在薄雾里等候。`);
const after = Array.from({ length: 64 }, (_, i) =>
  `归程 ${i + 1}：有人记得船帆的颜色，有人只记得抵岸时湿透的鞋袜。`);
const note = "回跳应恢复石桥下的灯";
const offset = before.join("").length;
const progressKey = `atha.reader.progress.${DEMO_PRIMARY_BOOK_ID.slice(0, 16)}.v1`;

function originalIsVisible(quote) {
  const paper = document.querySelector(".page").getBoundingClientRect();
  const frame = document.querySelector(".reader-frame").getBoundingClientRect();
  const ranges = ["atha-annotations", "atha-active-annotation"].flatMap(name =>
    [...CSS.highlights.get(name) ?? []]).filter(range => range.toString() === quote);
  return ranges.length === 1 && [...ranges[0].getClientRects()].some(rect => {
    const left = Math.max(rect.left, paper.left, frame.left);
    const right = Math.min(rect.right, paper.right, frame.right);
    const top = Math.max(rect.top, paper.top, frame.top);
    const bottom = Math.min(rect.bottom, paper.bottom, frame.bottom);
    return right > left && bottom > top &&
      document.elementFromPoint((left + right) / 2, (top + bottom) / 2)?.matches(".reader-content-host");
  });
}

async function waitForOriginal(page) {
  await page.waitForFunction(originalIsVisible, quote);
}

async function progress(page) {
  return page.evaluate(key => JSON.parse(JSON.parse(localStorage.getItem(key)).locator).start, progressKey);
}

async function verifyQuoteMenu(page, thread, jump, width, touch, later) {
  const more = thread.getByRole("button", { name: "更多原文操作" });
  const menu = page.getByRole("menu", { name: "更多原文操作" });
  const entry = menu.getByRole("menuitem", { name: "历史快照" });
  const dialog = page.getByRole("dialog", { name: "原文历史快照" });
  const close = dialog.getByRole("button", { name: "关闭" });
  const evidence = process.env.ATHA_QUOTE_EVIDENCE;
  const screenshot = async name => {
    if (evidence) await page.screenshot({ path: join(evidence, `${width}-${name}.png`), animations: "disabled" });
  };
  const focused = locator => locator.evaluate(el => document.activeElement === el);
  const back = () => page.evaluate(() => window.__athaHandleBack());
  const waitForMenuFocus = () => page.waitForFunction(() => document.activeElement?.matches('[role="menuitem"]'));

  await jump.waitFor();
  assert.equal(await thread.getByRole("button", { name: "跳回原文", exact: true }).count(), 0);
  assert.equal(await thread.getByRole("button", { name: "历史快照", exact: true }).count(), 0);
  assert.equal(await page.evaluate(originalIsVisible, quote), false, "fixture must start from a wrong page");
  await screenshot("quote");
  if (touch) {
    for (const control of [jump, more]) {
      const rect = await control.boundingBox();
      assert.ok(rect.height >= 44 && rect.width >= 44);
    }
    await more.tap();
  } else {
    await jump.focus();
    await page.keyboard.press("Tab");
    assert.equal(await focused(more), true, "primary quote precedes its menu in keyboard order");
    await page.keyboard.press("ArrowDown");
  }
  await entry.waitFor();
  assert.equal(await more.getAttribute("aria-expanded"), "true");
  assert.equal(await dialog.isVisible(), false);
  assert.deepEqual(await progress(page), later, "opening the menu must not navigate");
  if (!touch) {
    await waitForMenuFocus();
    assert.ok(await entry.evaluate(el => {
      const style = getComputedStyle(el);
      return (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) ||
        style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
        parseFloat(getComputedStyle(el, "::before").opacity) > 0;
    }), "keyboard-highlighted stock menu item has a visible focus indicator");
  }
  await screenshot("menu");

  if (touch) assert.equal(await back(), true);
  else await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await focused(more), true);
  await thread.waitFor();
  assert.deepEqual(await progress(page), later);

  if (touch) {
    await more.tap();
    await entry.tap();
  } else {
    await page.keyboard.press("ArrowDown");
    await waitForMenuFocus();
    await page.keyboard.press("Enter");
  }
  await menu.waitFor({ state: "hidden" });
  await dialog.locator('.book[data-theme="paper"]').getByText(quote, { exact: true }).waitFor();
  await dialog.locator('.book[data-theme="dark"]').getByText(archivedQuote, { exact: true }).waitFor();
  assert.equal(await dialog.locator(".snapshot-shadow-host").count(), 2);
  await page.waitForFunction(() => document.activeElement?.matches('[role="dialog"] button[aria-label="关闭"]'));
  assert.equal(await focused(close), true, "menu must hand focus into the snapshot dialog");
  assert.deepEqual(await progress(page), later, "viewing the archive must not navigate");
  await screenshot("snapshot");

  if (touch) assert.equal(await back(), true);
  else await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await focused(more), true, "close restores focus to the root's more button");
  await thread.waitFor();
  assert.equal(await page.evaluate(originalIsVisible, quote), false);
}

function recordLayoutRuns(page) {
  return page.addInitScript(() => {
    window.testLayouts = [];
    const setProperty = CSSStyleDeclaration.prototype.setProperty;
    CSSStyleDeclaration.prototype.setProperty = function (name, ...args) {
      // This write is made by Pagination.layout(), not by either resize producer.
      if (name === "--atha-display-formula-margin") {
        const frame = document.querySelector(".reader-frame");
        window.testLayouts.push(`${frame.clientWidth}x${frame.clientHeight}`);
      }
      return setProperty.call(this, name, ...args);
    };
  });
}

const takeLayoutRuns = page => page.evaluate(() => window.testLayouts.splice(0));
const viewportSettled = (page, geometry) => page.locator(`html[data-viewport-stable="${geometry}"]`)
  .waitFor({ state: "attached" });
async function notifyResize(page, geometry, event = "resize") {
  await page.evaluate(name => window.dispatchEvent(new Event(name)), event);
  await viewportSettled(page, geometry);
  return takeLayoutRuns(page);
}

export async function verifyReaderViewportRelayout(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 713 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const imageReleased = Promise.withResolvers();
  const layouts = () => takeLayoutRuns(page);
  const entered = () => page.waitForFunction(() =>
    document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
    !document.querySelector(".opening-cover, .opening-back"));
  try {
    await recordLayoutRuns(page);
    await page.route("**/demo/manifest.json", async route => {
      const manifest = await (await route.fetch()).json();
      manifest.resources.push("late.png");
      await route.fulfill({ json: manifest });
    });
    await page.route(/\/demo\/ch[12]\.xhtml$/, route => {
      const first = route.request().url().endsWith("/ch1.xhtml");
      return route.fulfill({
        contentType: "application/xhtml+xml",
        body: `<html xmlns="http://www.w3.org/1999/xhtml"><body>
          <h1 id="sec-${first ? 1 : 2}">${first ? "渡口手记" : "归程手记"}</h1>
          ${first ? "" : '<p><img src="late.png" alt="迟到的渡口图"/></p>'}
          ${(first ? [...before, ...after] : after).map(text => `<p>${text}</p>`).join("")}
          </body></html>`,
      });
    });
    await page.route("**/demo/late.png", async route => {
      // Keep a dimensionless image past the renderer's first-paint timeout.
      await imageReleased.promise;
      // A real PNG from a canvas, large enough to move the following columns.
      const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 460;
        return canvas.toDataURL().split(",")[1];
      });
      await route.fulfill({ contentType: "image/png", body: Buffer.from(png, "base64") });
    });
    await page.goto(`${url}?manifest=demo/manifest.json`);
    await entered();
    const firstPage = await progress(page);
    await page.locator(".reader-shell").focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(({ key, before }) =>
      JSON.parse(JSON.parse(localStorage.getItem(key)).locator).start.offset > before &&
      /本节 2\//.test(document.querySelector(".running-foot").textContent),
    { key: progressKey, before: firstPage.offset });
    const secondPage = await progress(page);

    await layouts();
    await page.setViewportSize({ width: 1040, height: 713 });
    const geometry = "1040x557";
    await viewportSettled(page, geometry);
    const resized = await layouts();
    const repeated = await notifyResize(page, geometry);
    const locatorAfterResize = await progress(page);
    console.log("Reader viewport layout runs:", { resized, repeated });
    assert.deepEqual({ resized, repeated }, { resized: [geometry], repeated: [] });
    assert.deepEqual(locatorAfterResize, secondPage);

    await page.locator(".running-chapter").click();
    await Promise.all([
      page.waitForRequest("**/demo/late.png"),
      page.getByRole("button", { name: "第二章 · 纸页上的时间层（Palimpsest）", exact: true }).click(),
    ]);
    await page.waitForFunction(key => JSON.parse(JSON.parse(localStorage.getItem(key)).locator).start.section === "ch2",
      progressKey);
    assert.ok((await layouts()).includes(geometry), "Opening another section at the same size must lay it out");
    assert.deepEqual(await notifyResize(page, geometry), [geometry], "The new section must not inherit the previous viewport baseline");
    assert.deepEqual(await notifyResize(page, geometry), []);
    const folio = () => page.locator(".running-foot").textContent();
    const chapterStart = await progress(page);
    const beforeImage = (await folio()).match(/本节 1\/(\d+)/)[1];
    imageReleased.resolve();
    await page.waitForFunction(before => {
      const pages = document.querySelector(".running-foot")?.textContent.match(/本节 1\/(\d+)/)?.[1];
      return pages && Number(pages) > Number(before);
    }, beforeImage);
    assert.ok((await layouts()).includes(geometry), "The delayed image must cause actual pagination at the same size");
    assert.deepEqual(await progress(page), chapterStart);

    await page.setViewportSize({ width: 360, height: 713 });
    const compact = "360x557";
    await viewportSettled(page, compact);
    assert.deepEqual(await layouts(), [compact]);
    assert.deepEqual(await notifyResize(page, compact, "atha-safe-area-change"), []);
    assert.deepEqual(await progress(page), chapterStart);

    assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
    await page.locator(".reader-root").waitFor({ state: "detached" });
    await page.locator(`[data-shelf-area="catalog"][data-shelf-open="${DEMO_PRIMARY_BOOK_ID}"]`).click();
    await entered();
    assert.ok((await layouts()).includes(compact), "A new reader must lay out even at the previous reader's size");
    assert.deepEqual(await progress(page), chapterStart);
    assert.deepEqual(errors, []);
    console.log("Reader viewport: chapter switch, late image, compact safe-area notification and remount passed");
  } finally {
    imageReleased.resolve();
    await page.close();
  }
}

async function verifyAtWidth(browser, url, width, height, threePanes, verifyReturnRefresh = false) {
  // Keep the real pane outros: a read just after a Svelte update may see a transitioning flex box.
  const touch = width === 360 && !verifyReturnRefresh;
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
  const regionA = page.locator(".region-a");
  const thread = page.locator(".pane-c");
  const close = async () => {
    await thread.getByRole("button", { name: "关闭笔记工作区" }).click();
    await thread.waitFor({ state: "hidden" });
    await page.waitForFunction(() => {
      const frame = document.querySelector(".reader-frame");
      const reader = frame?.querySelector(".reader");
      return Math.abs(reader?.getBoundingClientRect().width - frame?.clientWidth) <= 1 &&
        frame?.clientWidth === window.innerWidth;
    });
  };
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    if (threePanes) await recordLayoutRuns(page);
    await page.route("**/demo/ch1.xhtml", route => route.fulfill({
      contentType: "application/xhtml+xml",
      body: `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>渡口手记</title></head><body>${[...before, quote, ...after].map(text => `<p>${text}</p>`).join("")}</body></html>`,
    }));
    await page.goto(url);
    await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "记忆" }).click();
    await page.getByRole("heading", { name: "最近记忆片段" }).waitFor();
    const { sourceLocator, editionId } = await page.evaluate(({ quote, archivedQuote, note, offset, progressKey, verifyReturnRefresh }) => {
      const key = "atha.demo.messages.v1";
      const store = JSON.parse(localStorage.getItem(key));
      const { messages } = store.conversations[0];
      const root = messages[0];
      const locator = JSON.parse(root.source.canonicalLocator);
      // Prove the live button uses the current anchor rather than the old capture position.
      root.source.originalLocator = JSON.stringify({
        ...locator, start: { ...locator.start, offset: 0 }, end: { ...locator.end, offset: quote.length },
      });
      locator.start.offset = offset;
      locator.end.offset = offset + quote.length;
      root.source.canonicalLocator = JSON.stringify(locator);
      root.source.selectedText = quote;
      root.source.prefixText = root.source.suffixText = "";
      const [current] = store.captures[root.id];
      const archived = structuredClone(current);
      current.source = { ...root.source };
      current.snapshot.fragmentHtml = `<p>${quote}</p>`;
      archived.source.id = "aa".repeat(16);
      archived.source.selectedText = archivedQuote;
      archived.snapshot.fragmentHtml = `<p>${archivedQuote}</p>`;
      archived.snapshot.presentationJson = JSON.stringify({
        ...JSON.parse(archived.snapshot.presentationJson), theme: "dark",
      });
      archived.current = false;
      store.captures[root.id] = [current, archived];
      messages[1].text = note;
      if (verifyReturnRefresh) {
        const { editionId } = store.conversations[0];
        const missingEdition = "9a".repeat(32);
        store.editions[missingEdition] = { ...store.editions[editionId], contentVersion: missingEdition };
        store.conversations.push({
          id: "9b".repeat(16),
          editionId: missingEdition,
          messages: [{ ...root, id: "9c".repeat(16), text: `${note}（已移出的同名版本）`, kind: "text" }],
        });
      }
      localStorage.setItem(key, JSON.stringify(store));
      localStorage.removeItem(progressKey);
      return { sourceLocator: root.source.canonicalLocator, editionId: store.conversations[0].editionId };
    }, { quote, archivedQuote, note, offset, progressKey, verifyReturnRefresh });

    await page.getByRole("searchbox", { name: "搜索笔记与回复" }).fill(note);
    const missing = page.locator(".hit-row").getByText(`${note}（已移出的同名版本）`, { exact: true });
    if (verifyReturnRefresh) {
      await missing.waitFor();
      await page.getByRole("button", { name: "挑书", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "挑书", exact: true });
      await dialog.locator(`.mtrl-radios__item:has(> input[value="${editionId}"]) > label`).click();
      await dialog.getByRole("button", { name: "确认" }).click();
      await dialog.waitFor({ state: "hidden" });
      await missing.waitFor({ state: "hidden" });
    }
    await page.locator(".hit-row").filter({ hasText: note }).getByRole("button", { name: /^查看记忆/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /跳回原书/ }).click();
    await page.waitForSelector(".reader-root[data-screen-ready=true] .pane-c");
    await thread.getByText(quote, { exact: true }).waitFor();
    const newReply = `${note}，我在退潮时确认了第二次。`;
    if (verifyReturnRefresh) {
      await thread.locator(".ProseMirror").fill(newReply);
      await thread.locator(".send-btn").click();
      await thread.locator(".message-node").getByText(newReply, { exact: true }).waitFor();
    }

    const medium = width >= 800 && !threePanes;
    if (medium) {
      await regionA.waitFor({ state: "hidden" });
      // Let the kernel's window-resize debounce finish while only the workspace is visible.
      await page.setViewportSize({ width: width + 10, height });
      await page.locator("html[data-viewport-stable]").waitFor({ state: "attached" });
    } else if (threePanes) {
      await waitForOriginal(page);
      assert.equal(await page.locator(".reader").getAttribute("data-reader-spread"), null);
      const panes = await page.locator(".region-a, .pane-b, .pane-c").evaluateAll(nodes =>
        nodes.map(node => node.getBoundingClientRect().toJSON()));
      assert.equal(panes.length, 3);
      assert.ok(panes[0].width >= 600 && panes[0].right <= panes[1].left && panes[1].right <= panes[2].left);
      const frame = page.locator(".reader-frame");
      const geometry = await frame.evaluate(el => `${el.clientWidth}x${el.clientHeight}`);
      await notifyResize(page, geometry);
      await thread.getByRole("button", { name: "专注对话" }).click();
      await regionA.waitFor({ state: "hidden" });
      await thread.getByRole("button", { name: "退出专注" }).click();
      await page.waitForFunction(visibleGeometry => window.testLayouts.includes(visibleGeometry), geometry);
      await waitForOriginal(page);
    }

    await close();
    await waitForOriginal(page);
    if (threePanes) {
      const spread = page.locator(".reader[data-reader-spread]");
      await spread.waitFor();
      const beforeNotes = await progress(page);
      const list = page.locator(".pane-b");
      await page.locator(".reader-shell").focus();
      await page.keyboard.press("n");
      await list.waitFor();
      await list.locator(".note-index-row", { hasText: quote }).click();
      await thread.waitFor();
      await spread.waitFor({ state: "detached" });
      await waitForOriginal(page);
      if (process.env.ATHA_DESKTOP_EVIDENCE) {
        await page.screenshot({ path: process.env.ATHA_DESKTOP_EVIDENCE, animations: "disabled" });
      }
      await close();
      await spread.waitFor();
      await waitForOriginal(page);
      assert.deepEqual(await progress(page), beforeNotes);
    }

    if (!verifyReturnRefresh && (medium || touch || threePanes)) {
      // Later reading actions supersede the memory jump, even in the same chapter.
      const next = async () => {
        const previous = await progress(page);
        await page.locator(".reader-shell").focus();
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction(({ progressKey, previous }) => {
          const { start } = JSON.parse(JSON.parse(localStorage.getItem(progressKey)).locator);
          return start.section === previous.section && start.offset > previous.offset;
        }, { progressKey, previous });
      };
      const openThread = async () => {
        await page.locator(".reader-shell").focus();
        await page.keyboard.press("n");
        // Opening the notes list really reflows A before B+C hides it.
        if (medium) await page.waitForFunction(() => {
          const frame = document.querySelector(".reader-frame");
          const reader = frame?.querySelector(".reader");
          return frame?.clientWidth > 0 && frame.clientWidth < innerWidth - 100 &&
            Math.abs(reader?.getBoundingClientRect().width - frame.clientWidth) <= 1;
        });
        const row = page.locator(".note-index-row", { hasText: quote });
        await (touch ? row.tap() : row.click());
        if (medium) await regionA.waitFor({ state: "hidden" });
      };
      if (threePanes) {
        await openThread();
        // Test the menu after the wide desktop has finished reflowing from facing pages.
        await page.locator(".reader[data-reader-spread]").waitFor({ state: "detached" });
        await waitForOriginal(page);
      }
      await next();
      await next();
      const later = await progress(page);
      assert.ok(later.offset > offset + quote.length);
      if (!threePanes) await openThread();
      if (medium) {
        await close();
        assert.deepEqual(await progress(page), later);
        await openThread();
      }
      const jump = thread.getByRole("button", { name: `跳回原文：${quote}`, exact: true });
      if (touch || threePanes) await verifyQuoteMenu(page, thread, jump, width, touch, later);
      const draft = "未发送：再读一次原文。";
      const composer = thread.locator(".ProseMirror");
      const markdown = thread.getByRole("textbox", { name: "Markdown 源码" });
      if (!threePanes) {
        await thread.getByRole("button", { name: "消息操作" }).first().click();
        await page.getByRole("menuitem", { name: touch ? "回复这条消息" : "编辑正文" }).click();
        if (touch) {
          await composer.fill(draft);
          await thread.getByRole("button", { name: "取消回复" }).waitFor();
        } else {
          await thread.getByRole("button", { name: "排版工具" }).click();
          await thread.getByRole("button", { name: "切换 Markdown 源码模式" }).click();
          await markdown.fill(`**${draft}**\n\n下一段`);
        }
      }
      if (touch) await jump.getByText(quote, { exact: true }).tap();
      else if (threePanes) await jump.press("Space");
      else await jump.getByText(quote, { exact: true }).click();
      await page.waitForFunction(({ progressKey, later }) =>
        JSON.parse(JSON.parse(localStorage.getItem(progressKey)).locator).start.offset < later.offset,
      { progressKey, later });
      if (threePanes) await thread.waitFor();
      else {
        await thread.waitFor({ state: "hidden" });
        assert.ok(await page.locator(".reader-shell").evaluate(el => document.activeElement === el));
      }
      await waitForOriginal(page);
      if (process.env.ATHA_QUOTE_EVIDENCE) {
        await page.screenshot({
          path: join(process.env.ATHA_QUOTE_EVIDENCE, `${width}x${height}-returned.png`),
          animations: "disabled",
        });
      }
      if (threePanes) {
        await close();
        await waitForOriginal(page);
      } else {
        assert.equal(await page.evaluate(() => localStorage.getItem("atha.demo.messages.v1").includes("未发送：")), false);
        await page.keyboard.press("n");
        await thread.waitFor({ timeout: 2000 });
        if (touch) {
          assert.equal(await composer.innerText(), draft);
          await thread.getByRole("button", { name: "取消回复" }).waitFor();
        } else {
          assert.equal(await markdown.inputValue(), `**${draft}**\n\n下一段`);
          await thread.getByRole("button", { name: "保存修订" }).waitFor();
        }
        await close();
        await waitForOriginal(page);
      }
    }

    assert.equal(await page.evaluate(() =>
      JSON.parse(localStorage.getItem("atha.demo.messages.v1")).conversations[0].messages[0].source.canonicalLocator
    ), sourceLocator);
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
    await page.locator(".memory-shell").getByText(note, { exact: true }).waitFor();
    if (verifyReturnRefresh) {
      await page.locator(".memory-shell").getByText(newReply, { exact: true }).waitFor();
      assert.equal(await page.locator(".memory-shell").getByRole("searchbox").inputValue(), note);
      assert.ok(await page.getByRole("button", { name: /^挑书：潮汐与纸页/ }).isVisible());
      assert.equal(await missing.count(), 0);
    }
  } finally {
    await page.close();
  }
}

export async function verifyReaderWorkspaceNavigation(browser, url) {
  for (const [width, height, threePanes] of [[1000, 713, false], [360, 713, false], [1400, 1100, false], [1400, 900, true]]) {
    await verifyAtWidth(browser, url, width, height, threePanes);
  }
  console.log("Reader workspace (1000×713, 360×713, 1400×1100, 1400×900): original passage, pane return and quote actions passed");
}

// The memory slice reuses the real original-passage assertion at one target width.
export async function verifyReadingMemoryJump(browser, url) {
  await verifyAtWidth(browser, url, 360, 713, false, true);

  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const staleNote = "分章变更后原锚不可定位";
  const archived = "已保存的原始引文";
  try {
    await page.goto(url);
    await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "记忆" }).click();
    await page.locator(".hit-open").first().waitFor();
    const editionId = await page.evaluate(({ staleNote, archived, progressKey }) => {
      const key = "atha.demo.messages.v1";
      const store = JSON.parse(localStorage.getItem(key));
      const conv = store.conversations[0];
      const root = conv.messages[0];
      const locator = JSON.parse(root.source.canonicalLocator);
      locator.start.section = locator.end.section = "no-such-section";
      root.source.canonicalLocator = JSON.stringify(locator);
      conv.messages[1].text = staleNote;
      store.captures[root.id][0].snapshot.fragmentHtml = `<p>${archived}</p>`;
      localStorage.setItem(key, JSON.stringify(store));
      localStorage.removeItem(progressKey);
      return conv.editionId;
    }, { staleNote, archived, progressKey });
    const search = page.getByRole("searchbox", { name: "搜索笔记与回复" });
    await search.fill(staleNote);
    const entry = page.locator(".hit-row").filter({ hasText: staleNote }).getByRole("button", { name: /^查看记忆/ });
    await entry.click();
    await page.getByRole("dialog").getByRole("button", { name: /跳回原书/ }).click();
    const reader = page.locator(".reader-root[data-screen-ready=true]");
    await reader.getByText("未找到原文位置，可返回记忆查看历史快照").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("version"), editionId);
    assert.equal(await reader.locator(".pane-c").count(), 0, "a fallback page must not imply source resolution");

    assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
    await entry.waitFor();
    assert.equal(await search.inputValue(), staleNote);
    await entry.click();
    await page.getByRole("button", { name: "更多操作" }).click();
    await page.getByRole("menuitem", { name: "历史快照" }).click();
    await page.getByRole("dialog", { name: "原文历史快照" }).getByText(archived).waitFor();
  } finally {
    await page.close();
  }
}
