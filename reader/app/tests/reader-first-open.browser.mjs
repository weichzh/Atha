import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview as startPreview } from "vite";
import { artworkTitle, edgeCover, edgeInks, shelfCoverArt } from "./fixtures/shelf-cover-art.mjs";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const captures = new URL("../../../artifacts/local/audits/reader-first-open/", import.meta.url);
const primaryId = "a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff";
const secondId = "b".repeat(64);
const artIds = { landscape: primaryId, portrait: "c".repeat(64), narrow: "d".repeat(64), bad: "e".repeat(64) };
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
const artworkReply = (shape) => (route) => route.fulfill({ contentType: "image/svg+xml", body: shape ? edgeCover(shape) : coverSvg });
const coverReply = artworkReply();

async function fixture(browser, url, { width = 390, height = 844, android = true, cover = "image", shape, gallery = false, recentGallery = false, ...options } = {}) {
  const page = await browser.newPage({
    viewport: { width, height },
    ...(android ? { hasTouch: true, userAgent: "Atha Android browser test" } : {}),
    ...options,
  });
  page.setDefaultTimeout(5000);
  const primaryTitle = shape ? artworkTitle(shape) : "Atha Opening Smoke";
  const galleryArt = gallery ? ["portrait", "narrow", "bad"] : [];
  const galleryBooks = galleryArt.map(name => ({
    id: artIds[name], title: name === "bad" ? "Broken artwork" : artworkTitle(name),
    favorite: name === "portrait",
    ...(name === "portrait" ? { percent: 37 } : {}),
    path: `/opening-${name}.svg`,
  }));
  await page.addInitScript(({ primaryId, secondId, cover, primaryTitle, galleryBooks, gallery, recentGallery }) => {
    const book = {
      id: primaryId, title: primaryTitle, authors: ["Atha fixture"],
      importedAt: 0, prepared: true,
      hasCover: cover !== "none", hasCustomCover: cover !== "none",
    };
    localStorage.setItem("atha.demo.seeded.v1", "1");
    localStorage.setItem("atha.demo.books.v1", JSON.stringify([
      book, { ...book, id: secondId, title: "Second opening", hasCover: false, hasCustomCover: false },
      ...galleryBooks.map(({ id, title, favorite }) => ({ ...book, id, title, favorite })),
    ]));
    localStorage.setItem("atha.demo.custom_covers.v1", JSON.stringify({
      [primaryId]: "/opening-source.svg",
      ...Object.fromEntries(galleryBooks.map(({ id, path }) => [id, path])),
    }));
    if (gallery) localStorage.setItem("atha.ui.prefs.v1", JSON.stringify({ shelfMobileColumns: 4 }));
    const readings = recentGallery
      ? [{ id: primaryId, percent: 42 }, ...galleryBooks.map(book => ({ ...book, percent: 37 })), { id: secondId, percent: 12 }]
      : galleryBooks;
    for (const [index, { id, percent }] of readings.entries()) {
      if (!percent) continue;
      const locator = JSON.stringify({ schema: 1, contentVersion: id, start: { section: "ch1", offset: 0 } });
      localStorage.setItem(`atha.reader.progress.${id.slice(0, 16)}.v1`, JSON.stringify({ schema: 1, contentVersion: id, locator }));
      localStorage.setItem(`atha.reader.reading.${id}.v1`, JSON.stringify({
        schema: 1, locator, percent, completed: false, lastReadDate: `2026-01-0${8 - index}`, lastReadAt: Date.UTC(2026, 0, 8 - index, 12),
      }));
    }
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
  }, { primaryId, secondId, cover, primaryTitle, galleryBooks, gallery, recentGallery });
  await page.route("**/opening-source.svg", cover === "bad" ? route => route.abort() : artworkReply(shape));
  for (const name of galleryArt) {
    await page.route(`**/opening-${name}.svg`, name === "bad" ? route => route.abort() : artworkReply(name));
  }
  await page.goto(url);
  await leaf(page).waitFor();
  return page;
}

async function screenshot(page, file) {
  return page.screenshot({ path: fileURLToPath(new URL(file + ".png", captures)), scale: "css" });
}

async function readPixels(page, shot, { area, boxes, points } = {}) {
  return page.evaluate(async ({ base64, area, boxes, points, edgeInks }) => {
    const png = new Blob([Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))], { type: "image/png" });
    const bitmap = await createImageBitmap(png);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    if (points) return Object.fromEntries(Object.entries(points).map(([name, [x, y]]) => [
      name, context.getImageData(x, y, 1, 1).data[0],
    ]));
    if (boxes) return boxes.flatMap(({ x, y, width, height }, i) => {
      const left = Math.ceil(x) + 1, right = Math.floor(x + width) - 2;
      const top = Math.ceil(y) + 1, bottom = Math.floor(y + height) - 2;
      const midX = Math.floor(x + width / 2), midY = Math.floor(y + height / 2);
      return [
        ["top", left, top], ["top", midX, top], ["top", right, top],
        ["left", left, midY], ["right", right, midY],
        ["bottom", left, bottom], ["bottom", midX, bottom], ["bottom", right, bottom],
      ].flatMap(([edge, px, py]) => {
        const rgb = [...context.getImageData(px, py, 1, 1).data].slice(0, 3);
        const wanted = edgeInks[edge].slice(1).match(/../g).map(byte => parseInt(byte, 16));
        return rgb.every((value, c) => Math.abs(value - wanted[c]) < 36) ? [] : [{ book: i + 1, edge, px, py, rgb }];
      });
    });
    const { x, y, width, height } = area ?? { x: 0, y: 0, width: canvas.width, height: canvas.height };
    const rgba = context.getImageData(x, y, width, height).data;
    let green = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i] < 45 && rgba[i + 1] > 85 && rgba[i + 1] < 120 && rgba[i + 2] > 65 && rgba[i + 2] < 105) green += 1;
    }
    return green;
  }, { base64: shot.toString("base64"), area, boxes, points, edgeInks });
}

const pixels = async (page, file, area) => readPixels(page, await screenshot(page, file), { area });

async function checkEdges(page, shot, boxes) {
  assert.deepEqual(await readPixels(page, shot, { boxes }), [],
    "all four painted edges and four square corners must remain in the artwork");
}

const matchRect = (a, b) => assert.ok(
  ["x", "y", "width", "height"].every(key => Math.abs(a[key] - b[key]) < 1),
  `first lift must match the painted source: ${JSON.stringify({ source: a, lift: b })}`,
);

async function matchLiftShadow(source, clone) {
  assert.equal(await source.evaluate(node => getComputedStyle(node).visibility), "hidden",
    "once the clone lifts, the source must not paint a second shadow");
  const shadow = node => getComputedStyle(node).boxShadow;
  assert.equal(await clone.evaluate(shadow), await source.evaluate(shadow),
    "the opening clone carries the source artwork's shadow in the first frame");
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

async function oneLine(label, trigger, title, mustTruncate = true) {
  const metrics = await label.evaluate(node => {
    const range = new Range();
    range.selectNodeContents(node);
    const lines = new Set(Array.from(range.getClientRects(), rect => Math.round(rect.top))).size;
    return { lines, overflows: node.scrollWidth > node.clientWidth };
  });
  assert.equal(metrics.lines, 1, JSON.stringify(metrics));
  if (mustTruncate) assert.equal(metrics.overflows, true, "the long title must exercise ellipsis");
  assert.equal(await trigger.getAttribute("title"), title);
  assert.ok((await trigger.ariaSnapshot()).includes(title), "accessible name retains the full title");
}

async function verifyShelfArtwork(browser, url) {
  for (const width of [1100, 320]) {
    const page = await fixture(browser, url, { width, height: 900, android: width < 500, shape: "landscape", gallery: true });
    const shapes = Object.keys(shelfCoverArt);
    try {
      for (const layout of ["grid", "list"]) {
        if (layout === "list") await page.getByRole("button", { name: "清单列表" }).click();
        const books = shapes.map(shape => leaf(page, artIds[shape]));
        await Promise.all(books.map(book => readyShelfArt(page, book)));
        const art = await Promise.all(books.map(book => book.locator(".cover-art").boundingBox()));
        const shot = await screenshot(page, `artwork-${layout}-${width}`);
        console.log("shelf artwork CSS size", width, layout, art.map(({ width, height }) => [width, height]));
        await checkEdges(page, shot, art);
        for (const [i, shape] of shapes.entries()) {
          const { width: w, height: h } = shelfCoverArt[shape];
          const stageBox = await books[i].locator(".cover-stage").boundingBox();
          const basis = Math.min(stageBox.width / w, stageBox.width * 1.4 / h);
          assert.ok(Math.abs(art[i].width - w * basis) < 1 && Math.abs(art[i].height - h * basis) < 1,
            `${shape} fits the existing size cap without a uniform frame`);
          const title = layout === "grid"
            ? page.locator(".book-card").filter({ has: books[i] }).locator(".book-title")
            : books[i].locator(".list-title");
          await oneLine(title, books[i], artworkTitle(shape), layout === "grid" || width < 500);
        }
        for (const id of [secondId, artIds.bad]) {
          const fallback = leaf(page, id).locator(".cover-fallback");
          await fallback.waitFor();
          const { width, height } = await fallback.boundingBox();
          assert.ok(Math.abs(width * 1.4 - height) < 1 && width > 0, "stable absent/failed-art placeholder");
        }
        const favorite = layout === "grid"
          ? page.locator(".book-card").filter({ has: books[1] })
          : books[1];
        assert.ok(await favorite.locator('[aria-label="已收藏"]').isVisible());
        if (layout === "grid") {
          assert.ok(await favorite.locator('[aria-label="阅读进度 37%"] .progress-fill').isVisible());
          assert.equal(await books[1].evaluate(button =>
            document.getElementById(button.getAttribute("aria-describedby"))?.textContent), "已收藏，阅读进度 37%");
          assert.equal(await books[0].getAttribute("aria-describedby"), null);
        } else {
          assert.equal(await books[1].locator(".list-percent").innerText(), "37%");
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      if (width === 320) {
        // The ultra-narrow list thumbnail is smaller than its row. Start at the art, not the hit area.
        const trigger = leaf(page, artIds.narrow);
        await trigger.focus();
        const source = trigger.locator(".cover-art");
        const sourceRect = await source.boundingBox();
        const pause = await page.addStyleTag({ content: ".cover-plane { animation-play-state: paused !important }" });
        await trigger.press("Enter");
        const lifted = stage(page).locator(".cover-art");
        await lifted.waitFor();
        const frame = await lifted.boundingBox();
        matchRect(sourceRect, frame);
        await matchLiftShadow(source, lifted);
        await checkEdges(page, await screenshot(page, "artwork-list-first-frame-320"), [frame]);
        await pause.evaluate(node => node.remove());
        await back(page);
        assert.ok(await trigger.evaluate(node => node === document.activeElement));
      }
    } finally {
      await page.close();
    }
  }
}

async function verifyShelfLighting(browser, url) {
  const results = [];
  for (const width of [1100, 320]) {
    for (const colorScheme of ["light", "dark"]) {
      const page = await fixture(browser, url, {
        width, height: 900, android: width < 500, shape: "landscape", gallery: true, colorScheme,
      });
      try {
        assert.equal(await page.locator("html").getAttribute("data-app-theme"), colorScheme);
        for (const layout of ["grid", "list"]) {
          if (layout === "list") await page.getByRole("button", { name: "清单列表" }).click();
          const trigger = leaf(page);
          await readyShelfArt(page, trigger);
          const art = trigger.locator(".cover-art");
          const { x, y, width: w, height: h } = await art.boundingBox();
          const midX = Math.floor(x + w / 2), midY = Math.floor(y + h / 2);
          const right = Math.ceil(x + w), bottom = Math.ceil(y + h);
          const points = {
            top: [midX, Math.floor(y) - 2], left: [Math.floor(x) - 2, midY], right: [right + 1, midY],
            foot: [midX, bottom], soft: [midX, bottom + 4], tail: [midX, bottom + 8],
            gutter: [right + 5, midY],
          };
          const label = `lighting-${colorScheme}-${layout}-${width}`;
          const shaded = await readPixels(page, await screenshot(page, label), { points });
          const off = await page.addStyleTag({ content: ".cover-art { box-shadow: none !important }" });
          const plain = await readPixels(page, await page.screenshot({ scale: "css" }), { points });
          await off.evaluate(node => node.remove());
          // Measure shadow against these same positions with the shadow off, not against a presumed canvas color.
          const depth = Object.fromEntries(Object.keys(points).map(name => [name, plain[name] - shaded[name]]));
          results.push({ label, depth });
        }
      } finally {
        await page.close();
      }
    }
  }
  for (const { label, depth } of results) console.log(label, depth);
  for (const { label, depth: { top, left, right, foot, soft, tail, gutter } } of results) {
    assert.ok(right >= left + 3 && foot >= top + 4, `${label}: light from upper left`);
    assert.ok(foot >= soft + 3 && soft >= tail && tail <= 2, `${label}: contact shadow fades quickly`);
    assert.ok(gutter <= 2, `${label}: shadow fades before the grid paint clip or list text gutter`);
  }
  for (let i = 0; i < results.length; i += 2) {
    assert.ok(results[i + 1].depth.soft < results[i].depth.soft, `${results[i + 1].label}: thumbnail has the shorter falloff`);
  }
}

async function verifyPixels(browser, url) {
  const page = await fixture(browser, url, { deviceScaleFactor: 3, shape: "portrait" });
  try {
    await readyShelfArt(page);
    // Hold the first frame of lift so that screenshots cannot miss it.
    const holdLift = () => page.addStyleTag({ content: ".cover-plane { animation-play-state: paused !important }" });
    const pause = await holdLift();
    const before = await pixels(page, "01-shelf");
    assert.ok(before > 3000, "expected painted shelf artwork, got " + before);
    assert.equal(await savedLocator(page), undefined);
    const release = await holdClone(page, artworkReply("portrait"));
    let waiting, handoff;
    try {
      await openWithColdClone(page);
      await firstScreen(page); // the cover may be pending, not the body
      waiting = await pixels(page, "02-cold-pending");
      assert.ok(waiting > before * 0.85, "painted cover vanished while clone was unavailable: " + before + " → " + waiting + " px");
      assert.equal(await page.locator("body").getByText(/正在(打开|开启|排版)|加载中/).count(), 0);
      const source = leaf(page).locator(".cover-art");
      const sourceRect = await source.boundingBox();
      release();
      const clone = stage(page).locator(".cover-art");
      await clone.waitFor();
      const firstFrame = await clone.boundingBox();
      matchRect(sourceRect, firstFrame);
      await matchLiftShadow(source, clone);
      const shot = await screenshot(page, "03-cold-handoff");
      await checkEdges(page, shot, [firstFrame]);
      handoff = await readPixels(page, shot);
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
  const shape = android ? "portrait" : "landscape";
  const art = shelfCoverArt[shape];
  const page = await fixture(browser, url, { width, height, android, shape, deviceScaleFactor: android ? 3 : 1 });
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
    assert.ok(Math.abs(basis.ratio - art.width / art.height) < 0.002, "lift scales the shelf cover without stretching");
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
  const shape = outcome === "lift" ? "landscape" : undefined;
  const cover = outcome === "no-cover" ? "none" : "image";
  const page = await fixture(browser, url, { reducedMotion: "reduce", shape, cover });
  let release;
  try {
    assert.equal(await page.locator("[data-shelf-recent-return]").count(), 0, "unread shelf should not show the FAB");
    await leaf(page).click();
    await atRest(page);
    await page.locator("html[data-reader-ready]").waitFor();
    const firstFolio = await currentFolio(page);
    const firstLocator = await savedLocator(page);
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(({ firstFolio, firstLocator, primaryId }) => {
      const folio = document.querySelector(".running-foot")?.innerText.match(/本节.+/)?.[0];
      const locator = JSON.parse(localStorage.getItem("atha.reader.progress." + primaryId.slice(0, 16) + ".v1") ?? "null")?.locator;
      return folio && folio !== firstFolio && locator && locator !== firstLocator;
    }, { firstFolio, firstLocator, primaryId });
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
    if (cover === "image") await readyShelfArt(page, trigger);
    await settledModal(modal);
    if (shape) await oneLine(trigger.locator(".recent-title"), trigger, artworkTitle(shape));
    if (outcome === "reduced" || outcome === "no-cover") {
      if (outcome === "reduced") assert.equal(await modal.evaluate(node => node.getAnimations().length), 0);
      else await trigger.locator(".cover-fallback").waitFor();
      await trigger.focus();
      await page.keyboard.press("Enter");
      await atRest(page);
      await drawer.waitFor({ state: "hidden" });
      assert.equal(await currentFolio(page), folio);
      await back(page);
      assert.ok(await launcher.evaluate(node => node === document.activeElement));
      return;
    }
    const box = await trigger.locator(".cover-art").boundingBox();
    assert.ok(box);
    const beforeShot = await screenshot(page, "10-recent-shelf-" + outcome);
    if (shape) await checkEdges(page, beforeShot, [box]);
    const before = await readPixels(page, beforeShot, { area: box });
    assert.ok(before > box.width * box.height * 0.4, "the drawer contains painted artwork");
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
      : artworkReply(shape));
    await openWithColdClone(page, trigger);
    await firstScreen(page);
    const waiting = await pixels(page, "11-recent-pending-" + outcome, box);
    assert.ok(waiting > before * 0.85, "recent drawer artwork vanished while clone was unavailable: " + before + " → " + waiting + " px");
    assert.deepEqual(await trigger.locator(".cover-art").boundingBox(), box, "retained drawer artwork stays in place");
    assert.equal(await modal.count(), 0, "the retained image must not block the app in a modal");
    assert.equal(await page.locator(".held-cover-scrim").count(), 1);
    assert.ok(await page.locator(".opening-back").evaluate(node => node === document.activeElement));
    if (outcome === "cancel") {
      await page.locator(".opening-back").click();
      await page.locator(".reader-route").waitFor({ state: "detached" });
      await drawer.waitFor({ state: "hidden" });
      assert.ok(await launcher.evaluate(node => node === document.activeElement));
      assert.equal(await page.locator(".held-cover-scrim").count(), 0);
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
        const firstFrame = await stage(page).locator(".cover-art").boundingBox();
        matchRect(box, firstFrame);
        const shot = await screenshot(page, "12-recent-handoff");
        await checkEdges(page, shot, [firstFrame]);
        const lifted = await readPixels(page, shot, { area: box });
        assert.ok(lifted > before * 0.70, "recent drawer's painted cover must hand off in place: " + lifted);
        await pause.evaluate(node => node.remove());
      }
      await atRest(page);
      await drawer.waitFor({ state: "hidden" });
      assert.equal(await currentFolio(page), folio);
      assert.equal(await savedLocator(page), locator);
      assert.equal(await page.evaluate(() => window.openingLifts), outcome === "lift" ? 1 : 0);
    }
    assert.equal(await page.locator(".held-cover-scrim").count(), 0);
    console.log("recent drawer CSS screenshot pixels:", { outcome, before, waiting });
  } finally {
    release?.();
    await page.close();
  }
}

async function settledModal(modal) {
  await modal.evaluate(async node => {
    await Promise.allSettled(node.getAnimations().map(animation => animation.finished));
  });
}

async function verifyRecentDrawer(browser, url) {
  const viewports = [
    { width: 360, height: 760, android: true, safe: [24, 0, 16, 0] },
    { width: 320, height: 640, android: true, safe: [0, 0, 0, 0], reducedMotion: "reduce" },
    { width: 740, height: 328, android: true, safe: [0, 32, 14, 24] },
    { width: 1280, height: 820, android: false, safe: [0, 0, 0, 0], colorScheme: "dark" },
  ];
  for (const { safe, ...viewport } of viewports) {
    const { width, height, android } = viewport;
    const page = await fixture(browser, url, { ...viewport, shape: "landscape", gallery: true, recentGallery: true });
    try {
      const fab = page.getByRole("button", { name: "展开最近在读" });
      const modal = page.locator(".recent-drawer:modal");
      const handle = modal.getByRole("button", { name: "收起最近在读" });
      const books = modal.locator(".recent-book");
      const strip = modal.locator(".recent-strip");
      const nav = page.getByRole("navigation", { name: "主导航" });
      const [top, right, bottom, left] = safe;
      await page.evaluate(insets => {
        for (const [index, side] of ["top", "right", "bottom", "left"].entries()) {
          document.documentElement.style.setProperty("--safe-area-" + side, insets[index] + "px");
          document.documentElement.style.setProperty("--app-safe-area-" + side, insets[index] + "px");
        }
      }, safe);
      const box = await fab.boundingBox();
      assert.deepEqual([box.width, box.height], [56, 56]);
      assert.ok(box.x + box.width <= width - right && box.y + box.height <= height - bottom);
      if (android) assert.ok(box.y + box.height <= (await nav.boundingBox()).y - 8);
      assert.deepEqual(await fab.locator("svg").boundingBox(), {
        x: box.x + 16, y: box.y + 16, width: 24, height: 24,
      });
      await readyShelfArt(page);
      await screenshot(page, `13-fab-${width}`);

      if (android) await fab.tap();
      else {
        await fab.focus();
        await page.keyboard.press("Enter");
      }
      await modal.waitFor();
      if (width === 360) {
        // Freeze this rendering frame to check the starting geometry and inspect the expansion.
        const origin = await modal.evaluate(async panel => {
          const motion = panel.getAnimations().find(a => a.effect.getKeyframes().some(frame => frame.clipPath));
          const [start] = motion.effect.getKeyframes();
          motion.pause();
          motion.currentTime = 45;
          await motion.ready;
          const rect = panel.getBoundingClientRect();
          const [top, right, bottom, left] = [...start.clipPath.matchAll(/(-?[\d.]+)px/g)].map(m => +m[1]);
          return { x: rect.left + left, y: rect.top + top, width: rect.width - left - right, height: rect.height - top - bottom };
        });
        matchRect(box, origin);
        await screenshot(page, "14-fab-expand-360");
        await modal.evaluate(node => node.getAnimations().filter(a => a.playState === "paused").forEach(a => a.play()));
      }
      await settledModal(modal);
      assert.ok(await handle.evaluate(el => document.activeElement === el));
      const scrim = await modal.evaluate(node => {
        const style = getComputedStyle(node, "::backdrop");
        return { blur: style.backdropFilter, background: style.backgroundColor };
      });
      assert.equal(scrim.blur, "none", "Material uses a scrim without backdrop blur");
      assert.notEqual(scrim.background, "rgba(0, 0, 0, 0)", "the modal still dims the shelf");
      const grip = await handle.boundingBox();
      assert.ok(grip.width >= 44 && grip.height >= 44 && grip.y >= top);
      const stripBox = await strip.boundingBox();
      assert.ok(stripBox.x >= left && stripBox.x + stripBox.width <= width - right);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, "shelf must not cause horizontal page overflow");
      assert.deepEqual(await books.evaluateAll(nodes => nodes.map(node => node.dataset.bookId)),
        [primaryId, artIds.portrait, artIds.narrow, artIds.bad, secondId]);
      await readyShelfArt(page, books.first());
      await screenshot(page, `15-drawer-${width}`);

      const assertClosed = async () => {
        await modal.waitFor({ state: "hidden" });
        assert.ok(await fab.evaluate(el => document.activeElement === el));
        assert.equal(await fab.getAttribute("aria-expanded"), "false");
        assert.equal(await page.locator(".held-cover-scrim").count(), 0);
      };
      if (width === 360) {
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, point) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
        const start = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
        const pull = async (x, y) => {
          await touch("touchStart", start);
          await touch("touchMove", { x: start.x + x, y: start.y + y });
        };
        const windowScroll = await page.evaluate(() => scrollY);
        const sheet = await modal.boundingBox();
        await pull(0, 36);
        await page.waitForFunction(sheetY => document.querySelector(".recent-drawer").getBoundingClientRect().y > sheetY + 30, sheet.y);
        await screenshot(page, "16-grip-down-short-360");
        await touch("touchEnd");
        await settledModal(modal);
        matchRect(sheet, await modal.boundingBox());
        await pull(92, 14);
        await touch("touchEnd");
        assert.equal(await modal.count(), 1, "horizontal movement starting on the handle must not close");
        await pull(0, -32);
        await touch("touchEnd");
        assert.equal(await modal.count(), 1, "upward motion must not close");
        await pull(0, 83);
        await touch("touchCancel");
        await settledModal(modal);
        matchRect(sheet, await modal.boundingBox());

        const art = await books.nth(1).locator(".cover-art").boundingBox();
        const onBook = { x: art.x + art.width / 2, y: art.y + art.height / 2 };
        await touch("touchStart", onBook);
        for (const dx of [30, 64, 100, 137]) await touch("touchMove", { x: onBook.x - dx, y: onBook.y + 8 });
        // Keep the finger down at rest before release: this tests a scroll, not a kinetic fling.
        await page.waitForFunction(() => document.querySelector(".recent-strip").scrollLeft > 34);
        await page.waitForTimeout(150);
        await touch("touchEnd");
        await page.waitForFunction(() => document.querySelector(".recent-strip").scrollLeft > 34);
        // Wait for momentum to settle to compare the retained position, not a moving scroll offset.
        const x = await strip.evaluate(node => new Promise(resolve => {
          let last = node.scrollLeft;
          let unchanged = 0;
          const step = () => {
            unchanged = node.scrollLeft === last ? unchanged + 1 : 0;
            last = node.scrollLeft;
            if (unchanged >= 5) resolve(last);
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }));
        assert.equal(await page.locator(".reader-route").count(), 0);
        matchRect(sheet, await modal.boundingBox());
        await touch("touchStart", start);
        for (const dy of [21, 44, 64, 83]) {
          await page.evaluate(() => new Promise(requestAnimationFrame));
          await touch("touchMove", { x: start.x, y: start.y + dy });
        }
        await touch("touchEnd");
        const exitingTop = await modal.evaluate(async panel => {
          const slide = panel.getAnimations().find(a => a.effect.getKeyframes().at(-1).transform?.includes("100%"));
          slide.pause();
          slide.currentTime = 80;
          await slide.ready;
          return panel.getBoundingClientRect().y;
        });
        assert.ok(exitingTop > sheet.y + 83, "the release should continue downward from the dragged position");
        await screenshot(page, "17-grip-exit-360");
        await modal.evaluate(node => node.getAnimations().filter(a => a.playState === "paused").forEach(a => a.play()));
        await assertClosed();

        await fab.tap();
        await settledModal(modal);
        assert.equal(await strip.evaluate(node => node.scrollLeft), x, "horizontal reading position survives closing");
        assert.equal(await page.evaluate(() => scrollY), windowScroll);
        await page.touchscreen.tap(12, 80);
        await assertClosed();
      } else if (width === 320) {
        // Test the legacy light-dismiss branch without letting Chromium dismiss natively.
        await modal.evaluate(node => {
          delete HTMLDialogElement.prototype.closedBy;
          node.removeAttribute("closedby");
        });
        await handle.tap();
        await assertClosed();
        await fab.tap();
        await page.touchscreen.tap(12, 80);
        await assertClosed();
      } else {
        await page.keyboard.press("Enter");
        await assertClosed();
      }
      console.log("recent drawer geometry:", { width, height, fab: box, handle: grip, strip: stripBox });
    } finally {
      await page.close();
    }
  }
}

await mkdir(captures, { recursive: true });
const preview = await startPreview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
const url = "http://127.0.0.1:" + preview.httpServer.address().port + "/";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const cases = {
    artwork: () => verifyShelfArtwork(browser, url),
    lighting: () => verifyShelfLighting(browser, url),
    cover: () => verifyPixels(browser, url),
    mobile: () => verifyPaper(browser, url, { width: 390, height: 620, resize: 844, android: true }),
    facing: () => verifyPaper(browser, url, { width: 1440, height: 900, android: false }),
    "delayed-paper": () => verifyPaper(browser, url, { width: 1440, height: 900, android: false, suspendMeasure: true }),
    "reader-failure": () => verifyReaderFailure(browser, url),
    recent: () => verifyRecent(browser, url, "lift"),
    "recent-cancel": () => verifyRecent(browser, url, "cancel"),
    "recent-bad": () => verifyRecent(browser, url, "bad"),
    "recent-reduced": () => verifyRecent(browser, url, "reduced"),
    "recent-no-cover": () => verifyRecent(browser, url, "no-cover"),
    "recent-drawer": () => verifyRecentDrawer(browser, url),
    ...Object.fromEntries(["none", "bad", "clone-bad", "reduced", "cancel"].map(name =>
      [name, () => verifyFallback(browser, url, name)])),
  };
  for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cases)) await cases[name]();
} finally {
  await browser.close();
  await new Promise((resolve, reject) => preview.httpServer.close(error => error ? reject(error) : resolve()));
}
