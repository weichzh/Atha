// Page-by-page visual coverage tour. Run after `vite build`; uses demo fixtures only.
// Usage: node tests/ui-tour.browser.mjs [--only=phone,landscape,narrow,wide] [--out=DIR] [--steps=a,b]
// Each step is independent: a failed step is logged and the tour continues, so the
// output is a coverage receipt, not a pass/fail gate. Directed checks live elsewhere.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const arg = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];
const output = arg("out") ? new URL(`file://${arg("out")}/`) : new URL("../../../artifacts/local/material-expressive/tour/", import.meta.url);
const viewports = {
  phone: { width: 390, height: 844, touch: true, theme: "light" },
  landscape: { width: 844, height: 390, touch: true, theme: "light" },
  narrow: { width: 560, height: 820, touch: false, theme: "dark" },
  wide: { width: 1440, height: 900, touch: false, theme: "light" },
};
const only = arg("only")?.split(",");
const stepFilter = arg("steps")?.split(",");
const server = await preview({ root, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true });
const receipt = [];

async function tour(name, viewport) {
  const dir = new URL(`${name}/`, output);
  await mkdir(dir, { recursive: true });
  // A fresh context per step: demo preferences, queries and selections live in storage.
  let context;
  let page;
  const errors = [];
  const fresh = async () => {
    await context?.close();
    context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      reducedMotion: "reduce", hasTouch: viewport.touch, isMobile: false, colorScheme: viewport.theme,
    });
    page = await context.newPage();
    page.setDefaultTimeout(4000);
    page.on("pageerror", (error) => errors.push(`${error.message}`));
  };
  const button = (label) => page.getByRole("button", { name: label, exact: true });
  const nav = { waitFor: () => page.getByRole("navigation", { name: "主导航" }).waitFor(),
    getByRole: (...args) => page.getByRole("navigation", { name: "主导航" }).getByRole(...args) };
  const shot = async (state) => {
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await page.screenshot({ path: fileURLToPath(new URL(`${state}.png`, dir)), animations: "disabled" });
    receipt.push({ viewport: name, state, ok: true, overflow });
  };
  const back = () => page.evaluate(() => window.__athaHandleBack?.());
  const showChrome = async () => {
    if (!(await button("排版与主题设置").isVisible().catch(() => false))) await page.keyboard.press("h");
    await button("排版与主题设置").waitFor();
  };
  const step = async (state, fn) => {
    if (stepFilter && !stepFilter.some((prefix) => state.startsWith(prefix))) return;
    try { await fresh(); await fn(); } catch (error) {
      receipt.push({ viewport: name, state, ok: false, error: String(error.message).split("\n")[0] });
      await page.keyboard.press("Escape").catch(() => {});
    }
  };
  const home = async (tab = "书架") => {
    await page.goto(origin + "/");
    await nav.waitFor();
    if (tab !== "书架") await nav.getByRole("button", { name: tab }).click();
    await page.waitForTimeout(300);
  };
  const openReader = async () => {
    await home();
    await page.locator("[data-shelf-open]").first().click();
    await page.waitForFunction(() => document.querySelector(".reader-root")?.dataset.screenReady === "true" && !document.querySelector(".opening-back"));
    await page.waitForTimeout(400);
  };

  // Shelf
  await step("shelf-browse", async () => { await home(); await shot("shelf-browse"); });
  await step("shelf-list", async () => {
    await home();
    await page.locator(".shelf-layout-toggle").click();
    await shot("shelf-list");
    await page.locator(".shelf-layout-toggle").click();
  });
  await step("shelf-search", async () => {
    await home();
    await page.getByRole("searchbox", { name: "搜索书名、作者、标签或系列" }).fill("潮汐");
    await shot("shelf-search");
    await page.getByRole("searchbox", { name: "搜索书名、作者、标签或系列" }).fill("zzzz不存在");
    await shot("shelf-search-empty");
  });
  await step("shelf-sort", async () => {
    await home();
    await page.getByRole("button", { name: /^排序：/ }).click();
    await shot("shelf-sort-menu");
  });
  await step("shelf-favorites", async () => {
    await home();
    await page.getByRole("tab", { name: "收藏" }).click();
    await shot("shelf-favorites");
  });
  await step("shelf-select", async () => {
    await home();
    await button("选择").click();
    await shot("shelf-select-empty");
    await page.locator("[data-shelf-open]").first().click();
    await shot("shelf-select-one");
    await page.locator("[data-shelf-open]").nth(1).click();
    await shot("shelf-select-many");
    await page.getByRole("button", { name: "删除" }).click();
    await page.getByRole("alertdialog").waitFor();
    await shot("shelf-confirm-delete");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "分组到" }).click();
    await shot("shelf-group-move");
    await page.keyboard.press("Escape");
  });
  await step("shelf-edit", async () => {
    await home();
    await button("选择").click();
    await page.locator("[data-shelf-open]").first().click();
    await page.getByRole("button", { name: "编辑信息" }).click();
    await page.getByRole("dialog", { name: "编辑分类" }).waitFor();
    await shot("shelf-edit");
  });
  await step("shelf-recent", async () => {
    await home();
    await button("展开最近在读").click();
    await page.getByRole("dialog", { name: "最近在读" }).waitFor();
    await shot("shelf-recent");
  });
  await step("shelf-group", async () => {
    await home();
    const folder = page.locator("[data-group-card]").first();
    if (!(await folder.count())) throw new Error("no demo group");
    await folder.click();
    await shot("shelf-group");
  });

  // Memory
  await step("memory-list", async () => {
    await home("记忆");
    await page.locator(".hit-open").first().waitFor();
    await shot("memory-list");
  });
  await step("memory-search", async () => {
    await home("记忆");
    await page.getByRole("main", { name: "记忆" }).getByRole("searchbox").first().fill("潮汐");
    await shot("memory-search");
  });
  await step("memory-picker", async () => {
    await home("记忆");
    await page.getByRole("button", { name: "挑书" }).click();
    await page.getByRole("dialog", { name: "挑书" }).waitFor();
    await shot("memory-picker");
  });
  await step("memory-detail", async () => {
    await home("记忆");
    await page.locator(".hit-open").first().click();
    await page.waitForTimeout(300);
    await shot("memory-detail");
    await button("更多操作").click();
    await shot("memory-detail-menu");
    await page.getByRole("menuitem", { name: "历史快照" }).click();
    await page.getByRole("dialog", { name: "原文历史快照" }).waitFor();
    await shot("memory-snapshot");
  });

  // Settings
  const sections = ["appearance", "shelf", "reading", "typography", "dictionary", "storage"];
  await step("settings-root", async () => { await home("设置"); await shot("settings-root"); });
  for (const section of sections) {
    await step(`settings-${section}`, async () => {
      await home("设置");
      await page.locator(`[data-setting=${section}]`).click();
      await page.waitForTimeout(300);
      await shot(`settings-${section}`);
    });
  }

  // Reader
  await step("reader-immersive", async () => {
    await openReader();
    if (await button("排版与主题设置").isVisible().catch(() => false)) await page.keyboard.press("h");
    await shot("reader-immersive");
  });
  await step("reader-chrome", async () => { await openReader(); await showChrome(); await shot("reader-chrome"); });
  await step("reader-toc", async () => {
    await openReader(); await showChrome();
    await button("目录与全书搜索").click();
    await page.waitForTimeout(300);
    await shot("reader-toc");
    const bookmarks = page.getByRole("tab", { name: "书签" });
    if (await bookmarks.count()) { await bookmarks.click(); await shot("reader-bookmarks"); }
    await page.getByRole("tab", { name: "全书搜索" }).click();
    await page.getByRole("searchbox", { name: "搜索本书正文" }).fill("潮汐");
    await button("搜索").click();
    await page.locator(".search-hit-row").first().waitFor();
    await shot("reader-search");
  });
  await step("reader-progress", async () => {
    await openReader(); await showChrome();
    await button("进度").click();
    await page.getByRole("dialog", { name: "阅读进度", exact: true }).waitFor();
    await shot("reader-progress");
  });
  await step("reader-typography", async () => {
    await openReader(); await showChrome();
    await button("排版与主题设置").click();
    const settings = page.getByRole("dialog", { name: "阅读排版设置" });
    await settings.waitFor();
    await shot("reader-typography");
    await settings.getByRole("tab", { name: "本书" }).click();
    await shot("reader-typography-book");
  });
  await step("reader-selection", async () => {
    await openReader();
    const target = await page.evaluate(() => {
      const host = document.querySelector("[data-book-host], .book-host, .reader-page");
      const rootNode = host?.shadowRoot ?? document;
      const walker = document.createTreeWalker(rootNode.querySelector("body, main, article, section, div") ?? rootNode, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if ((node.textContent ?? "").trim().length > 12) {
          const range = document.createRange();
          range.setStart(node, 0); range.setEnd(node, Math.min(node.textContent.length, 6));
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 && rect.top > 60 && rect.bottom < innerHeight - 60) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }
      }
      return null;
    });
    if (!target) throw new Error("no text target");
    await page.mouse.dblclick(target.x, target.y);
    await page.waitForTimeout(400);
    await shot("reader-selection");
    const lookup = page.getByRole("button", { name: /查词|词典/ }).first();
    if (await lookup.count()) { await lookup.click(); await page.waitForTimeout(400); await shot("reader-dictionary"); }
  });
  await step("reader-notes", async () => {
    await openReader(); await showChrome();
    await button("打开笔记与对话").click();
    await page.getByRole("complementary", { name: "笔记列表" }).waitFor();
    await shot("reader-notes");
    const conversation = page.locator("[data-conversation-id], .conversation-row, .note-row").first();
    if (await conversation.count()) { await conversation.click(); await page.waitForTimeout(400); await shot("reader-conversation"); }
  });

  receipt.push({ viewport: name, state: "errors", ok: errors.length === 0, errors });
  await context?.close();
}

try {
  for (const [name, viewport] of Object.entries(viewports)) {
    if (!only || only.includes(name)) await tour(name, viewport);
  }
} finally {
  await mkdir(output, { recursive: true });
  await writeFile(new URL("receipt.json", output), JSON.stringify(receipt, null, 1));
  for (const entry of receipt) if (!entry.ok || entry.overflow > 0) console.log(JSON.stringify(entry));
  console.log(`${receipt.filter((entry) => entry.ok).length}/${receipt.length} ok`);
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
