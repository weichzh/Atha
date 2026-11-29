import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview as startPreview } from "vite";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const captures = new URL("../../../artifacts/local/audits/reader-first-open/", import.meta.url);
const primaryId = "a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff";
const secondId = "b".repeat(64);
const coverSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720" viewBox="0 0 480 720">' +
  '<path fill="#186452" d="M0 0h480v720H0z"/><path fill="none" stroke="#e0bb6d" stroke-width="5" d="M32 32h416v656H32z"/>' +
  '<path fill="#e0bb6d" d="M96 440h288v84H96z"/><text x="240" y="489" text-anchor="middle" font-family="serif" font-size="25" fill="#26352a">Atha Opening Smoke</text></svg>';
const atRest = (page) => page.waitForFunction(() =>
  document.querySelector(".reader-root")?.dataset.screenReady === "true" &&
  !document.querySelector(".opening-cover, .opening-back"));
const firstScreen = (page) => page.waitForFunction(() =>
  document.querySelector(".reader-root")?.dataset.screenReady === "true");
const stage = (page) => page.locator(".opening-cover");
const leaf = (page, id = primaryId) => page.locator('[data-shelf-area="catalog"][data-shelf-open="' + id + '"]');
const coverReply = (route) => route.fulfill({ contentType: "image/svg+xml", body: coverSvg });

async function fixture(browser, url, { width = 390, height = 844, android = true, cover = "image", ...options } = {}) {
  const page = await browser.newPage({
    viewport: { width, height },
    ...(android ? { hasTouch: true, userAgent: "Atha Android browser test" } : {}),
    ...options,
  });
  page.setDefaultTimeout(5000);
  await page.addInitScript(({ primaryId, secondId, cover }) => {
    const book = {
      id: primaryId, title: "Atha Opening Smoke", authors: ["Atha fixture"],
      importedAt: 0, prepared: true,
      hasCover: cover !== "none", hasCustomCover: cover !== "none",
    };
    localStorage.setItem("atha.demo.seeded.v1", "1");
    localStorage.setItem("atha.demo.books.v1", JSON.stringify([
      book, { ...book, id: secondId, title: "Second opening", hasCover: false, hasCustomCover: false },
    ]));
    localStorage.setItem("atha.demo.custom_covers.v1", JSON.stringify({ [primaryId]: "/opening-source.svg" }));
    // Only the new image gets a cold load; the already painted shelf keeps its own image.
    const cloneNode = Node.prototype.cloneNode;
    Node.prototype.cloneNode = function (deep) {
      const clone = cloneNode.call(this, deep);
      if (window.coldCoverClone && this instanceof HTMLElement && this.classList.contains("cover-art")) {
        const image = clone.querySelector("img");
        if (image) image.src = "/opening-clone.svg";
      }
      return clone;
    };
  }, { primaryId, secondId, cover });
  await page.route("**/opening-source.svg", cover === "bad" ? route => route.abort() : coverReply);
  await page.goto(url);
  await leaf(page).waitFor();
  return page;
}

async function pixels(page, file, box) {
  const shot = await page.screenshot({ path: fileURLToPath(new URL(file + ".png", captures)), scale: "css" });
  return page.evaluate(async ({ base64, box }) => {
    const png = new Blob([Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))], { type: "image/png" });
    const bitmap = await createImageBitmap(png);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { x, y, width, height } = box ?? { x: 0, y: 0, width: canvas.width, height: canvas.height };
    const rgba = context.getImageData(x, y, width, height).data;
    let green = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i] < 45 && rgba[i + 1] > 85 && rgba[i + 1] < 120 && rgba[i + 2] > 65 && rgba[i + 2] < 105) green += 1;
    }
    return green;
  }, { base64: shot.toString("base64"), box });
}

async function holdClone(page, reply = coverReply) {
  const { promise: allowed, resolve: release } = Promise.withResolvers();
  await page.route("**/opening-clone.svg", async route => {
    await allowed;
    await reply(route);
  }, { times: 1 });
  await page.evaluate(() => { window.coldCoverClone = true; });
  return release;
}

const openWithColdClone = (page, trigger = leaf(page)) =>
  Promise.all([page.waitForRequest("**/opening-clone.svg"), trigger.click()]);

async function readyShelfArt(page, trigger = leaf(page)) {
  const image = trigger.locator("img.loaded");
  await image.waitFor();
  await image.evaluate(async node => {
    await node.decode();
    await Promise.all(node.getAnimations().map(animation => animation.finished));
  });
}

const currentFolio = async (page) => (await page.locator(".running-foot").innerText()).match(/本节.+/)?.[0];
const savedLocator = (page) => page.evaluate(id =>
  JSON.parse(localStorage.getItem("atha.reader.progress." + id.slice(0, 16) + ".v1") ?? "null")?.locator,
primaryId);
async function back(page) {
  assert.equal(await page.evaluate(() => window.__athaHandleBack()), true);
  await page.locator(".reader-route").waitFor({ state: "detached" });
  await leaf(page).waitFor();
}

async function verifyPixels(browser, url) {
  const page = await fixture(browser, url, { deviceScaleFactor: 3 });
  try {
    await readyShelfArt(page);
    // Hold the first frame of lift so that screenshots cannot miss it.
    const holdLift = () => page.addStyleTag({ content: ".cover-plane { animation-play-state: paused !important }" });
    const pause = await holdLift();
    const before = await pixels(page, "01-shelf");
    assert.ok(before > 3000, "expected painted shelf artwork, got " + before);
    assert.equal(await savedLocator(page), undefined);
    const release = await holdClone(page);
    let waiting, handoff;
    try {
      await openWithColdClone(page);
      await firstScreen(page); // the cover may be pending, not the body
      waiting = await pixels(page, "02-cold-pending");
      assert.ok(waiting > before * 0.85, "painted cover vanished while clone was unavailable: " + before + " → " + waiting + " px");
      assert.equal(await page.locator("body").getByText(/正在(打开|开启|排版)|加载中/).count(), 0);
      release();
      await stage(page).waitFor();
      handoff = await pixels(page, "03-cold-handoff");
      assert.ok(handoff > before * 0.70, "first lift did not paint artwork: " + handoff);
    } finally {
      release();
    }
    await pause.evaluate(node => node.remove());
    await atRest(page);
    await page.locator("html[data-reader-ready]").waitFor();
    const folio = await currentFolio(page);
    const locator = await savedLocator(page);
    assert.ok(locator);
    await back(page);
    await page.evaluate(() => { window.coldCoverClone = false; });
    await readyShelfArt(page);
    const warmPause = await holdLift();
    await leaf(page).click();
    await stage(page).waitFor();
    const warm = await pixels(page, "04-repeat-handoff");
    assert.ok(warm > before * 0.70, "repeat lift did not paint artwork: " + warm);
    await warmPause.evaluate(node => node.remove());
    await atRest(page);
    assert.equal(await currentFolio(page), folio, "cold and repeat end at the same folio");
    assert.equal(await savedLocator(page), locator, "cold and repeat resolve to the same original text");
    console.log("cover CSS screenshot pixels:", { before, waiting, handoff, warm });
  } finally {
    await page.close();
  }
}

async function verifyPaper(browser, url, { width, height, android, resize, suspendMeasure }) {
  const page = await fixture(browser, url, { width, height, android, deviceScaleFactor: android ? 3 : 1 });
  try {
    await readyShelfArt(page);
    if (android) await page.addStyleTag({ content: ":root { --safe-area-top: 27px; --safe-area-left: 12px; }" });
    // Pause the geometry-bearing stages, then let the real animations finish.
    const paused = await page.addStyleTag({ content:
      ".entry-turning, .reader-camera, .cover-hinge, .cover-plane.approaching, .cover-hinge .cover-back " +
      "{ animation-play-state: paused !important }" });
    const noPaper = suspendMeasure && await page.addStyleTag({
      content: '.reader-root[data-screen-ready="true"] .page { width: 0 !important }',
    });
    await leaf(page).click();
    await firstScreen(page);
    if (resize) {
      await page.setViewportSize({ width, height: resize });
      await page.waitForFunction(() => document.documentElement.dataset.viewportStable);
      assert.equal(await stage(page).count(), 1, "IME-like resize before the turn must hold the cover, not skip to full size");
    }
    const camera = page.locator("[data-opening-camera]");
    if (noPaper) {
      await stage(page).waitFor();
      // Pass both existing lift and dwell durations while the reading column is zero-width.
      await page.waitForTimeout(1150);
      assert.equal(await stage(page).count(), 1);
      assert.equal(await camera.count(), 0, "an absent paper may not start a viewport-width camera");
      await noPaper.evaluate(node => node.remove());
    }
    await camera.waitFor();
    const basis = await camera.evaluate(node => {
      const rect = (el) => el.getBoundingClientRect();
      const cover = rect(document.querySelector(".cover-plane"));
      const page = rect(node.querySelector(".page"));
      const paper = rect(node.querySelector(".region-a"));
      const reader = node.querySelector(".reader");
      const styles = getComputedStyle(reader);
      const scale = rect(reader).width / reader.offsetWidth;
      const left = Math.max(rect(reader).left, page.left - parseFloat(styles.paddingLeft) * scale);
      const right = Math.min(rect(reader).right, page.right + parseFloat(styles.paddingRight) * scale);
      return {
        spine: Math.abs(cover.left - left),
        top: Math.abs(cover.top - paper.top),
        width: Math.abs(cover.width - (right - left)),
        facing: reader.hasAttribute("data-reader-spread"),
        head: node.querySelector(".running-head")?.textContent,
        foot: node.querySelector(".running-foot")?.textContent.match(/本节.+/)?.[0],
        ratio: cover.width / cover.height,
      };
    });
    assert.ok(basis.spine < 1 && basis.top < 1 && basis.width < 1, JSON.stringify(basis));
    assert.equal(basis.facing, !android);
    assert.ok(Math.abs(basis.ratio - 5 / 7) < 0.002, "lift scales the shelf cover without stretching");
    assert.ok(basis.head?.includes("第一章") && basis.foot, "the actual running matter belongs to the turning paper");
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        if (["turn-cover", "release-cover", "approach-paper", "reveal-paper", "approach-book"]
          .some(name => animation.animationName?.endsWith(name))) {
          animation.currentTime = 575;
        }
      }
    });
    await pixels(page, suspendMeasure ? "08-delayed-paper" : android ? "05-mobile-paper" : "06-facing-paper");
    await paused.evaluate(node => node.remove());
    await atRest(page);
    assert.equal(await currentFolio(page), basis.foot);
    console.log("paper", width, resize ?? height, basis);
  } finally {
    await page.close();
  }
}

async function verifyFallback(browser, url, cover) {
  const injected = cover === "clone-bad" || cover === "cancel";
  const page = await fixture(browser, url, {
    cover: cover === "reduced" || injected ? "image" : cover,
    reducedMotion: cover === "reduced" ? "reduce" : "no-preference",
  });
  const cold = injected ? await holdClone(page, cover === "clone-bad"
    ? route => route.fulfill({ contentType: "image/svg+xml", body: "bad image payload" })
    : coverReply) : null;
  try {
    if (cover === "none" || cover === "bad") {
      await leaf(page).locator(".cover-fallback").waitFor();
      if (cover === "bad") await leaf(page).locator("img").waitFor({ state: "detached" });
    } else {
      await readyShelfArt(page);
    }
    if (cold) await openWithColdClone(page);
    else await leaf(page).click();
    if (cover === "cancel") {
      await firstScreen(page);
      await back(page);
      assert.ok(await leaf(page).evaluate(node => node === document.activeElement));
      await leaf(page, secondId).click();
      await stage(page).locator(".cover-mini-title").getByText("Second opening", { exact: true }).waitFor();
      cold();
      await atRest(page);
      assert.equal(new URL(page.url()).searchParams.get("version"), secondId);
    } else {
      if (cover === "clone-bad") {
        await firstScreen(page);
        assert.ok(await pixels(page, "07-failed-clone-pending") > 3000);
        cold();
      } else if (cover === "none" || cover === "bad") {
        await stage(page).locator(".cover-fallback").waitFor();
      } else {
        await firstScreen(page);
        assert.equal(await stage(page).count(), 0);
      }
      await atRest(page);
    }
    console.log("fallback:", cover, "passed");
  } finally {
    cold?.();
    await page.close();
  }
}

async function verifyReaderFailure(browser, url) {
  const page = await fixture(browser, url);
  try {
    await readyShelfArt(page);
    await page.route("**/demo/manifest.json", route => route.abort());
    await leaf(page).click();
    await page.getByRole("heading", { name: "无法渲染本书章节" }).waitFor();
    assert.equal(await stage(page).count(), 0);
    await page.locator("#error-back").click();
    await leaf(page).waitFor();
    assert.ok(await pixels(page, "09-book-error-return") > 3000);
  } finally {
    await page.close();
  }
}

async function verifyRecent(browser, url, outcome) {
  const page = await fixture(browser, url, { reducedMotion: "reduce" });
  let release;
  try {
    await leaf(page).click();
    await atRest(page);
    await page.locator("html[data-reader-ready]").waitFor();
    const folio = await currentFolio(page);
    const locator = await savedLocator(page);
    assert.ok(locator);
    await back(page);
    const launcher = page.getByRole("button", { name: "展开最近在读" });
    const drawer = page.locator(".recent-drawer");
    const modal = page.locator(".recent-drawer:modal");
    const trigger = drawer.locator('.recent-book[data-book-id="' + primaryId + '"]');
    if (outcome === "lift") {
      await launcher.click();
      await modal.waitFor();
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "hidden" });
      assert.ok(await launcher.evaluate(node => node === document.activeElement));
    }
    if (outcome !== "reduced") await page.emulateMedia({ reducedMotion: "no-preference" });
    await launcher.click();
    await modal.waitFor();
    await readyShelfArt(page, trigger);
    if (outcome === "reduced") {
      await trigger.click();
      await atRest(page);
      await drawer.waitFor({ state: "hidden" });
      assert.equal(await currentFolio(page), folio);
      return;
    }
    const box = await trigger.locator(".cover-art").boundingBox();
    assert.ok(box);
    const before = await pixels(page, "10-recent-shelf-" + outcome, box);
    assert.ok(before > 3000);
    const pause = outcome === "lift" && await page.addStyleTag({
      content: ".cover-plane { animation-play-state: paused !important }",
    });
    await page.evaluate(() => {
      window.openingLifts = 0;
      window.addEventListener("animationstart", (event) => {
        if (event.animationName.endsWith("lift-book")) window.openingLifts += 1;
      });
    });
    release = await holdClone(page, outcome === "bad"
      ? route => route.fulfill({ contentType: "image/svg+xml", body: "bad image payload" })
      : coverReply);
    await openWithColdClone(page, trigger);
    await firstScreen(page);
    const waiting = await pixels(page, "11-recent-pending-" + outcome, box);
    assert.ok(waiting > before * 0.85, "recent drawer artwork vanished while clone was unavailable: " + before + " → " + waiting + " px");
    assert.deepEqual(await trigger.locator(".cover-art").boundingBox(), box, "retained drawer artwork stays in place");
    assert.equal(await modal.count(), 0, "the retained image must not block the app in a modal");
    assert.ok(await page.locator(".opening-back").evaluate(node => node === document.activeElement));
    if (outcome === "cancel") {
      await page.locator(".opening-back").click();
      await page.locator(".reader-route").waitFor({ state: "detached" });
      await drawer.waitFor({ state: "hidden" });
      assert.ok(await page.evaluate(() => document.activeElement?.matches('.resume-book, [data-shelf-recent-return]')));
      await leaf(page, secondId).click();
      await stage(page).locator(".cover-mini-title").getByText("Second opening", { exact: true }).waitFor();
      release();
      await atRest(page);
      assert.equal(new URL(page.url()).searchParams.get("version"), secondId);
    } else {
      release();
      if (pause) {
        await stage(page).waitFor();
        await drawer.waitFor({ state: "hidden" });
        const lifted = await pixels(page, "12-recent-handoff", box);
        assert.ok(lifted > before * 0.70, "recent drawer's painted cover must hand off in place: " + lifted);
        await pause.evaluate(node => node.remove());
      }
      await atRest(page);
      await drawer.waitFor({ state: "hidden" });
      assert.equal(await currentFolio(page), folio);
      assert.equal(await savedLocator(page), locator);
      assert.equal(await page.evaluate(() => window.openingLifts), outcome === "lift" ? 1 : 0);
    }
    console.log("recent drawer CSS screenshot pixels:", { outcome, before, waiting });
  } finally {
    release?.();
    await page.close();
  }
}

await mkdir(captures, { recursive: true });
const preview = await startPreview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
const url = "http://127.0.0.1:" + preview.httpServer.address().port + "/";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const cases = {
    cover: () => verifyPixels(browser, url),
    mobile: () => verifyPaper(browser, url, { width: 390, height: 620, resize: 844, android: true }),
    facing: () => verifyPaper(browser, url, { width: 1440, height: 900, android: false }),
    "delayed-paper": () => verifyPaper(browser, url, { width: 1440, height: 900, android: false, suspendMeasure: true }),
    "reader-failure": () => verifyReaderFailure(browser, url),
    recent: () => verifyRecent(browser, url, "lift"),
    "recent-cancel": () => verifyRecent(browser, url, "cancel"),
    "recent-bad": () => verifyRecent(browser, url, "bad"),
    "recent-reduced": () => verifyRecent(browser, url, "reduced"),
    ...Object.fromEntries(["none", "bad", "clone-bad", "reduced", "cancel"].map(name =>
      [name, () => verifyFallback(browser, url, name)])),
  };
  for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cases)) await cases[name]();
} finally {
  await browser.close();
  await new Promise((resolve, reject) => preview.httpServer.close(error => error ? reject(error) : resolve()));
}
