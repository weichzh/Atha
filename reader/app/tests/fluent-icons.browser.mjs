import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const readerRoot = new URL("../../", import.meta.url);
const evidence = new URL("../../../artifacts/local/fluent-app-icons/", import.meta.url);
const capture = (page, name) => page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, evidence)), animations: "disabled" });

async function assertRendered(page, selector) {
  const result = await page.locator(selector).evaluateAll((icons) => {
    return icons.reduce(({ rendered, missing }, svg) => {
      if (!svg.getClientRects().length || getComputedStyle(svg).visibility !== "visible") return { rendered, missing };
      const use = svg.querySelector("use");
      const symbol = use && document.getElementById(use.getAttribute("href")?.slice(1));
      const rect = use?.getBBox();
      if (symbol?.localName !== "symbol" || !rect?.width || !rect.height) {
        missing.push(use?.getAttribute("href") ?? svg.outerHTML.slice(0, 120));
      }
      return { rendered: rendered + 1, missing };
    }, { rendered: 0, missing: [] });
  });
  assert.ok(result.rendered > 0, `No visible icons: ${selector}`);
  assert.deepEqual(result.missing, [], `Broken icons: ${selector}`);
}

async function expectIcon(control, name) {
  const icon = control.locator("svg[data-icon]");
  assert.equal(await icon.getAttribute("data-icon"), name);
  assert.equal(await icon.getAttribute("aria-hidden"), "true");
}

async function exerciseApp(browser, url, width) {
  const page = await browser.newPage({
    viewport: { width, height: width === 320 ? 790 : 900 },
    colorScheme: width === 320 ? "dark" : "light",
    reducedMotion: "reduce",
    hasTouch: width === 320,
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(url);
    const nav = page.getByRole("navigation", { name: "主导航" });
    const navButton = (name) => nav.getByRole("button", { name, exact: true });
    const all = page.getByRole("tab", { name: "全部藏书" });
    const favorites = page.getByRole("tab", { name: "收藏" });
    await page.locator(".shelf-catalog [data-shelf-open]").first().waitFor();
    await expectIcon(all, "library-filled");
    await expectIcon(favorites, "heart");
    await expectIcon(navButton("书架"), "library-filled");
    await assertRendered(page, "svg[data-icon]");
    await capture(page, `shelf-all-${width}`);
    await favorites.click();
    assert.equal(await favorites.getAttribute("aria-selected"), "true");
    await expectIcon(all, "library");
    await expectIcon(favorites, "heart-filled");
    await assertRendered(page, "svg[data-icon]");
    await capture(page, `shelf-favorites-${width}`);

    await navButton("记忆").click();
    await expectIcon(navButton("记忆"), "sparkle-filled");
    await assertRendered(page, "svg[data-icon]");
    await capture(page, `memory-${width}`);
    await navButton("设置").click();
    await expectIcon(navButton("设置"), "settings-filled");
    await assertRendered(page, "svg[data-icon]");
    await capture(page, `settings-${width}`);

    await navButton("书架").click();
    await page.locator(".shelf-catalog [data-shelf-open]").first().click();
    await page.waitForFunction(() => document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
      !document.querySelector(".opening-art, .opening-back"));
    await assertRendered(page, ".reader-root svg[data-icon]");
    const addBookmark = page.getByRole("button", { name: "添加当前页书签", exact: true });
    if (!await addBookmark.isVisible()) await page.keyboard.press("h");
    await addBookmark.waitFor();
    await capture(page, `reader-${width}`);
    await expectIcon(addBookmark, "bookmark");
    await addBookmark.click();
    const removeBookmark = page.getByRole("button", { name: "取消当前页书签", exact: true });
    await expectIcon(removeBookmark, "bookmark-filled");
    await removeBookmark.click();
    await expectIcon(addBookmark, "bookmark");
    assert.deepEqual(errors, []);
    console.log(`Fluent controls: ${width}px shell, reader and selected variants passed`);
  } finally {
    await page.close();
  }
}

async function exerciseWarningUnderCsp(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 }, reducedMotion: "reduce" });
  try {
    await page.addInitScript(() => {
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (options) {
        return attach.call(this, this.classList.contains("reader-content-host") ? { ...options, mode: "open" } : options);
      };
    });
    // The browser demo normally runs without the Tauri header. Keep the
    // production image restrictions for this actual compiled asset check.
    const config = JSON.parse(await readFile(new URL("src-tauri/tauri.conf.json", new URL("../", import.meta.url)), "utf8"));
    const imgSrc = config.app.security.csp.split(";").map(part => part.trim()).find(part => part.startsWith("img-src "));
    assert.ok(imgSrc && !imgSrc.includes("data:"));
    await page.route(url, async (route) => route.fulfill({
      response: await route.fetch(), headers: { "Content-Security-Policy": imgSrc },
    }));
    const resource = page.waitForResponse(response => /\/assets\/fluent-warning-[^/]+\.svg$/.test(response.url()));
    await page.goto(url);
    await page.locator(".shelf-catalog [data-shelf-open]").first().click();
    await page.waitForFunction(() => document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
      !document.querySelector(".opening-art, .opening-back"));
    const mask = await page.evaluate(() => {
      const book = document.querySelector(".reader-content-host").shadowRoot.querySelector(".book");
      const marker = document.createElement("span");
      marker.className = "atha-image-error";
      marker.dataset.label = "示例失败图片";
      book.prepend(marker);
      return getComputedStyle(marker, "::after").maskImage;
    });
    const response = await resource;
    assert.ok(response.ok());
    assert.equal(new URL(response.url()).origin, new URL(url).origin);
    assert.equal(mask, `url("${response.url()}")`);
    console.log("Compiled warning icon: loads in the book shadow root under production img-src");
  } finally {
    await page.close();
  }
}

async function exerciseLegacy(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 }, offline: true });
  try {
    const html = await readFile(new URL("atha-reader.html", readerRoot), "utf8");
    const styles = await Promise.all(["theme.css", "atha-reader.css"].map(file => readFile(new URL(file, readerRoot), "utf8")));
    // The static host packages these same local resources separately. Test the
    // actual template and CSS without needing a host, Segoe, or remote URLs.
    await page.setContent(html.replace(/<script\b[^>]*><\/script>/gu, "").replace(/<link\b[^>]*\/>/gu, ""));
    await page.addStyleTag({ content: styles.join("\n") });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-reader-ready", "");
      document.documentElement.setAttribute("data-reader-tools", "");
    });
    await assertRendered(page, "svg.fluent-icon");
    const bookmark = page.locator("#add-bookmark");
    assert.ok(await bookmark.locator(".bookmark-regular").isVisible());
    assert.equal(await bookmark.locator(".bookmark-filled").isVisible(), false);
    await bookmark.evaluate((button) => button.setAttribute("aria-pressed", "true"));
    assert.ok(await bookmark.locator(".bookmark-filled").isVisible());
    assert.equal(await bookmark.locator(".bookmark-regular").isVisible(), false);
    await capture(page, "static-reader-390");
    await page.locator(".reader-tool.preferences").evaluate((details) => { details.open = true; });
    await assertRendered(page, ".preferences-panel svg.fluent-icon");
    console.log("Legacy HTML: offline inline icons, settings and bookmark states passed");
  } finally {
    await page.close();
  }
}

await mkdir(evidence, { recursive: true });
const server = await preview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
let browser;
try {
  browser = await chromium.launch();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  for (const width of [320, 1440]) await exerciseApp(browser, url, width);
  await exerciseWarningUnderCsp(browser, url);
  await exerciseLegacy(browser);
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
