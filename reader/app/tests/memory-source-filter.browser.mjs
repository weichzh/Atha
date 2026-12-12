import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { buildDemoMessageSeed } from "../src/lib/data/demo-seed.ts";

export async function verifyMemorySourceFilter(browser, url, evidenceDir) {
  const context = await browser.newContext({ viewport: { width: 320, height: 760 }, reducedMotion: "reduce" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(url).origin });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const seed = buildDemoMessageSeed();
  const [withNote, annotation] = seed.conversations;
  const [root, ...replies] = withNote.messages;
  const bare = annotation.messages[0];
  const deleted = { ...withNote, id: "d".repeat(32), messages: [
    { ...root, id: "e".repeat(32), deleted: true },
    { ...replies[0], id: "f".repeat(32), replyToMessageId: "e".repeat(32) },
  ] };
  seed.conversations = [withNote, annotation, deleted];
  await page.addInitScript(seed => {
    localStorage.setItem("atha.demo.messages.v1", JSON.stringify(seed));
  }, seed);
  try {
    await page.goto(url);
    await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "记忆" }).click();
    const memory = page.getByRole("main", { name: "记忆" });
    const group = memory.getByRole("group", { name: "记忆筛选" });
    const filter = name => group.getByRole("button", { name, exact: true });
    const rows = memory.locator(".hit-row");
    const ids = () => rows.evaluateAll(items => items.map(el => el.dataset.messageId).sort());
    const ready = () => memory.locator('.memory-hits[aria-busy="false"]').waitFor();
    const input = memory.getByRole("searchbox");
    const sort = memory.getByRole("combobox", { name: "记忆排序" });
    const search = async text => {
      await input.fill(text);
      await ready();
    };
    await ready();
    assert.deepEqual(await group.getByRole("button").allTextContents(), ["全部", "原文", "标注", "对话"]);
    assert.deepEqual(await ids(), [root.id, ...replies.map(reply => reply.id), bare.id].sort());
    await filter("全部").focus();
    await page.keyboard.press("Tab");
    assert.ok(await filter("原文").evaluate(el => document.activeElement === el));
    await page.keyboard.press("Space");
    await ready();
    assert.equal(await filter("原文").getAttribute("aria-pressed"), "true");
    assert.equal(await group.locator('[aria-pressed="true"]').count(), 1);
    assert.deepEqual(await ids(), [root.id, bare.id].sort(), "replies and deleted roots are not source projections");
    const rootRow = memory.locator(`.hit-row[data-message-id="${root.id}"]`);
    assert.equal(await rootRow.locator(".hit-quote").textContent(), root.source.selectedText);
    assert.equal(await rootRow.locator(".hit-note").count(), 0, "an original is neither a note nor labeled as a pure marking");
    assert.equal(await sort.inputValue(), "最近");
    assert.ok(await sort.isDisabled());
    await search("潮汐");
    assert.deepEqual(await ids(), [root.id]);
    assert.ok(await sort.isDisabled(), "two characters use recent order");
    for (const query of ["与书同行", "朱砂边注", "与纸页"]) {
      await search(query);
      assert.deepEqual(await ids(), [], `the quote does not contain ${query}`);
    }
    await search("潮汐线");
    assert.equal(await sort.inputValue(), "相关");
    assert.deepEqual(await ids(), [root.id], "the quote matches the long query only once");
    await sort.click();
    await page.getByRole("option", { name: "最近", exact: true }).click();
    await ready();
    assert.equal(await sort.inputValue(), "最近");
    assert.deepEqual(await ids(), [root.id]);

    await mkdir(evidenceDir, { recursive: true });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 760 : 900 });
      const buttons = await group.getByRole("button").evaluateAll(items => items.map(el => {
        const { width, height, top, right } = el.getBoundingClientRect();
        return { width, height, top, right, border: getComputedStyle(el).borderTopWidth };
      }));
      assert.ok(buttons.every(button => button.top === buttons[0].top && button.width >= 44
        && button.height >= 44 && button.right <= width && button.border === "0px"), `four borderless, reachable targets at ${width}px`);
      const sortBox = await sort.boundingBox();
      assert.ok(sortBox.x >= buttons.at(-1).right && sortBox.x + sortBox.width <= width,
        `sorting still fits on the same row at ${width}px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: join(evidenceDir, `source-filter-${width}.png`), animations: "disabled" });
    }

    await memory.getByRole("button", { name: "切换到简约视图" }).click();
    assert.match(await rows.locator(".hit-snippet").textContent(), /潮汐线/);
    await memory.getByRole("button", { name: "选择记忆" }).click();
    await rows.getByRole("checkbox").check();
    await memory.getByRole("button", { name: "复制所选" }).click();
    await memory.getByText("已复制 1 条", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
      `${seed.editions[withNote.editionId].title}\n${root.source.selectedText}`);
    await memory.getByRole("button", { name: "退出选择" }).click();

    await search("");
    await filter("标注").click();
    await ready();
    assert.deepEqual(await ids(), [bare.id]);
    await filter("对话").click();
    await ready();
    assert.deepEqual(await ids(), [root.id, ...replies.map(reply => reply.id)].sort());
    await filter("全部").click();
    await ready();
    assert.deepEqual(await ids(), [root.id, ...replies.map(reply => reply.id), bare.id].sort());
    console.log("Memory source filter: visible roots only, literal quote queries, keyboard, clipboard and legacy filters passed");
  } finally {
    await context.close();
  }
}
