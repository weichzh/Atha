import assert from "node:assert/strict";
import { DEMO_PRIMARY_BOOK_ID } from "../src/lib/data/demo-seed.ts";

const quote = "石桥下的第九盏灯只在退潮时亮起。";
const before = Array.from({ length: 64 }, (_, i) =>
  `手记 ${i + 1}：清晨河风把树影推上石阶，渡口的人们按旧例在薄雾里等候。`);
const after = Array.from({ length: 64 }, (_, i) =>
  `归程 ${i + 1}：有人记得船帆的颜色，有人只记得抵岸时湿透的鞋袜。`);
const note = "回跳应恢复石桥下的灯";
const offset = before.join("").length;
const progressKey = `atha.reader.progress.${DEMO_PRIMARY_BOOK_ID.slice(0, 16)}.v1`;

async function waitForOriginal(page) {
  await page.waitForFunction((quote) => {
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
  }, quote);
}

async function progress(page) {
  return page.evaluate(key => JSON.parse(JSON.parse(localStorage.getItem(key)).locator).start, progressKey);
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
  const page = await browser.newPage({ viewport: { width, height } });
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
    await page.getByRole("tab", { name: "记忆" }).click();
    await page.getByRole("heading", { name: "最近记忆片段" }).waitFor();
    const sourceLocator = await page.evaluate(({ quote, note, offset, progressKey }) => {
      const key = "atha.demo.messages.v1";
      const store = JSON.parse(localStorage.getItem(key));
      const { messages } = store.conversations[0];
      const root = messages[0];
      const locator = JSON.parse(root.source.canonicalLocator);
      locator.start.offset = offset;
      locator.end.offset = offset + quote.length;
      root.source.originalLocator = root.source.canonicalLocator = JSON.stringify(locator);
      root.source.selectedText = quote;
      root.source.prefixText = root.source.suffixText = "";
      messages[1].text = note;
      localStorage.setItem(key, JSON.stringify(store));
      localStorage.removeItem(progressKey);
      return root.source.canonicalLocator;
    }, { quote, note, offset, progressKey });

    await page.getByRole("searchbox", { name: "搜索笔记与回复" }).fill(note);
    await page.locator(".hit-row").filter({ hasText: note }).getByRole("button", { name: "跳回原书" }).click();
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

    if (width === 1000) {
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
      await next();
      await next();
      const later = await progress(page);
      assert.ok(later.offset > offset + quote.length);
      const openThread = async () => {
        await page.keyboard.press("n");
        // Opening the notes list really reflows A before B+C hides it.
        await page.waitForFunction(() => {
          const frame = document.querySelector(".reader-frame");
          const reader = frame?.querySelector(".reader");
          return frame?.clientWidth > 0 && frame.clientWidth < innerWidth - 100 &&
            Math.abs(reader?.getBoundingClientRect().width - frame.clientWidth) <= 1;
        });
        await page.locator(".note-index-row", { hasText: quote }).click();
        await regionA.waitFor({ state: "hidden" });
      };
      await openThread();
      await close();
      assert.deepEqual(await progress(page), later);

      // An explicit jump from inside B+C replaces that later position.
      await openThread();
      await thread.getByRole("button", { name: "跳回原文" }).click();
      await page.waitForFunction(({ progressKey, later }) =>
        JSON.parse(JSON.parse(localStorage.getItem(progressKey)).locator).start.offset < later.offset,
      { progressKey, later });
      await close();
      await waitForOriginal(page);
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
    }
  } finally {
    await page.close();
  }
}

export async function verifyReaderWorkspaceNavigation(browser, url) {
  for (const [width, height, threePanes] of [[1000, 713, false], [360, 713, false], [1400, 1100, false], [1400, 900, true]]) {
    await verifyAtWidth(browser, url, width, height, threePanes);
  }
}

// The memory slice reuses the real original-passage assertion at one target width.
export function verifyReadingMemoryJump(browser, url) {
  return verifyAtWidth(browser, url, 360, 713, false, true);
}
