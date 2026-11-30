// Build reader/app first. Uses the same public EPUB writer as reader:verify source-return.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview as startPreview } from "vite";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const writer = fileURLToPath(new URL("../../../scripts/tests/reader-linux-epub.py", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "atha-source-return-"));
const epub = join(temp, "Public.epub");
let chapters;
try {
  execFileSync("python3", [writer, epub]);
  chapters = JSON.parse(execFileSync("python3", ["-c", `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as book:
    print(json.dumps({key: book.read(name).decode() for key, name in
        [('ch1','one.xhtml'), ('ch2','two.xhtml'), ('illustration','landscape.svg')]}))
`, epub], { encoding: "utf-8" }));
} finally {
  rmSync(temp, { recursive: true });
}

const unique = "青铜钟下的一只白鹭";
const repeated = "渡船沿石堤缓缓靠岸";
const progressKey = "atha.reader.progress.a1b2c3d4e5f60718.v1";
const cases = {
  "stale-unique": { quote: unique, selector: "#unique", stale: true },
  "exact-duplicate": { quote: repeated, selector: "p:nth-of-type(64)", savedChapter: "ch2" },
  "stale-duplicate": { quote: repeated, stale: true, reject: true },
  "missing-in-chapter": { quote: "卷首", stale: true, reject: true },
  "cross-section": { quote: unique, selector: "#unique" },
  // XHTML retains &#13; as CR. Snapshot fragment parsing in HTML turns it into LF.
  "rich-snapshot-text": { quote: "沿着旧\n石阶走。", selector: "#rich", savedChapter: "ch2" },
  "hidden-text": { quote: "沉入水下的碑文。", selector: "[hidden]", savedChapter: "ch2", reject: true },
};

async function verify(browser, url, name, sample) {
  const page = await browser.newPage({ viewport: { width: 360, height: 713 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.route("**/demo/ch*.xhtml", route => {
      const section = new URL(route.request().url()).pathname.split("/").at(-1).split(".")[0];
      assert.ok(chapters[section], `unexpected chapter ${section}`);
      return route.fulfill({ contentType: "application/xhtml+xml", body: chapters[section] });
    });
    await page.route("**/demo/landscape.svg", route =>
      route.fulfill({ contentType: "image/svg+xml", body: chapters.illustration }));
    await page.route("**/demo/manifest.json", async route => {
      const response = await route.fetch();
      const manifest = await response.json();
      manifest.sections = manifest.sections.slice(0, 2);
      manifest.toc = [];
      manifest.resources = ["landscape.svg"];
      await route.fulfill({ json: manifest });
    });
    await page.goto(url);
    await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "记忆" }).click();
    await page.getByRole("heading", { name: "最近记忆片段" }).waitFor();
    const note = "合成验收：精确回跳";
    const before = await page.evaluate(({ chapters, sample, progressKey, note }) => {
      const storeKey = "atha.demo.messages.v1";
      const store = JSON.parse(localStorage.getItem(storeKey));
      const { messages, editionId } = store.conversations[0];
      const root = messages[0];
      const source = root.source;
      const chapter = new DOMParser().parseFromString(chapters.ch2, "application/xhtml+xml").body;
      const offsetIn = (selector, text) => {
        const el = chapter.querySelector(selector);
        const prefix = document.createRange();
        prefix.setStart(chapter, 0);
        prefix.setEndBefore(el);
        return prefix.toString().length + el.textContent.replaceAll("\r", "\n").indexOf(text);
      };
      const start = sample.stale ? 0 : offsetIn(sample.selector, sample.quote);
      const locator = (section, offset) =>
        ({ schema: 1, contentVersion: editionId, start: { section, offset } });
      source.section = "ch2";
      source.selectedText = sample.quote;
      const sourceLocator = locator("ch2", start);
      sourceLocator.end = { section: "ch2", offset: start + sample.quote.length };
      source.originalLocator = source.canonicalLocator = JSON.stringify(sourceLocator);
      const fragment = document.createElement("p");
      if (sample.selector === "#rich") {
        const selection = document.createRange();
        selection.selectNodeContents(chapter.querySelector("#rich"));
        fragment.append(selection.cloneContents());
        const snapshot = document.createElement("template");
        snapshot.innerHTML = fragment.innerHTML;
        if (snapshot.content.textContent !== sample.quote || selection.toString() === sample.quote) {
          throw new Error("expected a same-length XHTML-to-snapshot text difference");
        }
      } else {
        fragment.textContent = sample.quote;
      }
      store.captures[root.id][0].snapshot.fragmentHtml = fragment.outerHTML;
      messages[1].text = note;
      localStorage.setItem(storeKey, JSON.stringify(store));
      const savedChapter = sample.savedChapter ?? "ch1";
      const savedOffset = savedChapter === "ch2" ? offsetIn("#unique", "看") : 0;
      const progress = { schema: 1, contentVersion: editionId, locator: JSON.stringify(locator(savedChapter, savedOffset)) };
      const reading = { ...progress, percent: 30, completed: false, lastReadAt: 1700000000000, lastReadDate: "2023-11-14" };
      const readingKey = `atha.reader.reading.${editionId}.v1`;
      localStorage.setItem(progressKey, JSON.stringify(progress));
      localStorage.setItem(readingKey, JSON.stringify(reading));
      window.sourceFixtureSections = [];
      new MutationObserver(() => window.sourceFixtureSections.push(document.documentElement.dataset.sectionPosition))
        .observe(document.documentElement, { attributes: true, attributeFilter: ["data-section-position"] });
      return { readingKey, reading, progress, source, snapshot: fragment.outerHTML, id: root.id };
    }, { chapters, sample, progressKey, note });
    const search = page.getByRole("searchbox", { name: "搜索笔记与回复" });
    await search.fill(note);
    const row = page.locator(".hit-row").filter({ hasText: note });
    await row.waitFor();
    // #44 puts the same action behind entry details.
    const details = row.getByRole("button", { name: /^查看记忆/ });
    const openDetails = await details.count() > 0;
    if (openDetails) await details.click();
    const actions = openDetails ? page.getByRole("dialog") : row;
    await actions.getByRole("button", { name: /跳回原书/ }).click();
    const thread = page.locator(".pane-c");
    await page.locator(".reader-root[data-screen-ready=true]").waitFor();

    if (sample.reject) {
      assert.equal(await thread.count(), 0, "a rejected anchor must not open its thread");
      await page.getByText("未找到原文位置，可返回记忆查看历史快照").waitFor();
      const expectedSection = sample.savedChapter === "ch2" ? "2 / 2" : "1 / 2";
      assert.equal(await page.locator("html").getAttribute("data-section-position"), expectedSection);
      if (expectedSection === "1 / 2") {
        assert.ok(!(await page.evaluate(() => window.sourceFixtureSections)).includes("2 / 2"),
          "missing or ambiguous text should be rejected before activating its chapter");
      }
      // A passive viewport change must not replace the restored progress either.
      await page.setViewportSize({ width: 390, height: 720 });
      await page.locator("html[data-viewport-stable]").waitFor({ state: "attached" });
    } else {
      await thread.waitFor();
      await thread.getByRole("button", { name: "关闭笔记工作区" }).click();
      await thread.waitFor({ state: "hidden" });
      // Prove the text Range of this occurrence, not an identical string in another
      // paragraph, is actually in the clipped reading surface.
      await page.waitForFunction(({ quote, selector }) => {
        const frame = document.querySelector(".reader-frame").getBoundingClientRect();
        const paper = document.querySelector(".page").getBoundingClientRect();
        const ranges = ["atha-annotations", "atha-active-annotation"].flatMap(key =>
          [...CSS.highlights.get(key) ?? []]);
        return ranges.some(range => {
          const node = range.startContainer.parentElement;
          if (!node.closest(selector) || range.toString().replaceAll("\r", "\n") !== quote) return false;
          return [...range.getClientRects()].some(rect => {
            const left = Math.max(rect.left, frame.left, paper.left, 0);
            const right = Math.min(rect.right, frame.right, paper.right, innerWidth);
            const top = Math.max(rect.top, frame.top, paper.top, 0);
            const bottom = Math.min(rect.bottom, frame.bottom, paper.bottom, innerHeight);
            return right > left && bottom > top &&
              document.elementFromPoint((left + right) / 2, (top + bottom) / 2)?.matches(".reader-content-host");
          });
        });
      }, sample);
      assert.equal(await page.locator("html").getAttribute("data-section-position"), "2 / 2");
    }

    assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
    await row.waitFor();
    assert.equal(await search.inputValue(), note);
    const after = await page.evaluate(({ id, progressKey, readingKey }) => {
      const store = JSON.parse(localStorage.getItem("atha.demo.messages.v1"));
      return {
        source: store.conversations[0].messages[0].source,
        snapshot: store.captures[id][0].snapshot.fragmentHtml,
        progress: JSON.parse(localStorage.getItem(progressKey)),
        reading: JSON.parse(localStorage.getItem(readingKey)),
      };
    }, { id: before.id, progressKey, readingKey: before.readingKey });
    assert.deepEqual(after.source, before.source);
    assert.equal(after.snapshot, before.snapshot);
    if (sample.reject) {
      assert.deepEqual(after.progress, before.progress);
      assert.deepEqual(after.reading, before.reading);
    }
    if (name === "missing-in-chapter") {
      if (openDetails) {
        await details.click();
        await page.getByRole("button", { name: "更多操作" }).click();
        await page.getByRole("menuitem", { name: "历史快照" }).click();
      } else {
        await row.getByRole("button", { name: "历史快照" }).click();
      }
      await page.locator(".snapshot-shadow-host").getByText(sample.quote, { exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(`${name}: PASS`);
  } finally {
    await page.close();
  }
}

const preview = await startPreview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
  const url = `http://127.0.0.1:${preview.httpServer.address().port}/`;
  const selected = process.argv.slice(2);
  let failures = 0;
  for (const name of selected.length ? selected : Object.keys(cases)) {
    assert.ok(cases[name], `unknown source return case: ${name}`);
    try {
      await verify(browser, url, name, cases[name]);
    } catch (error) {
      failures += 1;
      console.error(`${name}: FAIL`, error);
    }
  }
  assert.equal(failures, 0, "source-return cases failed");
} finally {
  await browser?.close();
  await new Promise(resolve => preview.httpServer.close(resolve));
}
