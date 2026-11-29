import assert from "node:assert/strict";

const quote = "石桥下的第九盏灯只在退潮时亮起。";
const before = Array.from({ length: 64 }, (_, i) =>
  `手记 ${i + 1}：清晨河风把树影推上石阶，渡口的人们按旧例在薄雾里等候。`);
const after = Array.from({ length: 64 }, (_, i) =>
  `归程 ${i + 1}：有人记得船帆的颜色，有人只记得抵岸时湿透的鞋袜。`);
const note = "回跳应恢复石桥下的灯";
const offset = before.join("").length;
const progressKey = "atha.reader.progress.a1b2c3d4e5f60718.v1";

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
    await page.route("**/demo/ch1.xhtml", route => route.fulfill({
      contentType: "application/xhtml+xml",
      body: `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>渡口手记</title></head><body>${[...before, quote, ...after].map(text => `<p>${text}</p>`).join("")}</body></html>`,
    }));
    await page.goto(url);
    await page.getByRole("tab", { name: "记忆" }).click();
    await page.getByRole("heading", { name: "最近记忆片段" }).waitFor();
    const { sourceLocator, editionId } = await page.evaluate(({ quote, note, offset, progressKey, verifyReturnRefresh }) => {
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
    }, { quote, note, offset, progressKey, verifyReturnRefresh });

    await page.getByRole("searchbox", { name: "搜索笔记与回复" }).fill(note);
    const missing = page.locator(".hit-row").getByText(`${note}（已移出的同名版本）`, { exact: true });
    if (verifyReturnRefresh) {
      await missing.waitFor();
      await page.getByRole("button", { name: "挑书", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "挑书", exact: true });
      await dialog.locator(`label:has(input[value="${editionId}"])`).click();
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
      await thread.getByRole("button", { name: "专注对话" }).click();
      await regionA.waitFor({ state: "hidden" });
      await thread.getByRole("button", { name: "退出专注" }).click();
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
}

// The memory slice reuses the real original-passage assertion at one target width.
export async function verifyReadingMemoryJump(browser, url) {
  await verifyAtWidth(browser, url, 360, 713, false, true);

  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const staleNote = "分章变更后原锚不可定位";
  const archived = "已保存的原始引文";
  try {
    await page.goto(url);
    await page.getByRole("tab", { name: "记忆" }).click();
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
