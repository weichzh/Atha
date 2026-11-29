// Exercise the production preference controller, Navigation, Content and
// Pagination with real CSSOM and columns (no layout or storage mocks).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import ts from "typescript";

const root = new URL("../../../", import.meta.url);
// Optional Git ref/tree for the original baseline or a read-only composition.
const baseline = process.env.ATHA_LAYOUT_BASELINE;
const source = path => baseline
  ? execFileSync("git", ["show", `${baseline}:${path}`], { cwd: root, encoding: "utf8" })
  : readFile(new URL(path, root), "utf8");
const modules = ["content", "locator", "navigation", "pagination", "reader-themes", "style-module-package", "user-stylesheet"];
const files = new Map(await Promise.all(modules.map(async name => [
  `/reader/web/${name}.mjs`, ["text/javascript", await source(`reader/web/${name}.mjs`)],
])));
const prefs = "/reader/app/src/lib/engine/preferences.ts";
const readerPrefs = await source(prefs.slice(1));
const typedSources = new Map([[prefs, readerPrefs]]);
for (const file of [
  "/reader/app/src/lib/engine/kernel-globals.ts",
  ...(readerPrefs.includes("../data/reader-application-preferences.ts")
    ? ["/reader/app/src/lib/data/reader-application-preferences.ts"] : []),
]) {
  typedSources.set(file, await source(file.slice(1)));
}
for (const [file, code] of typedSources) {
  files.set(file, ["text/javascript", ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
  }).outputText]);
}
for (const css of ["app", "book-theme", "book-reader"]) {
  files.set(`/${css}.css`, ["text/css", await source(`reader/app/src/styles/${css}.css`)]);
}
const paragraphs = Array.from({ length: 72 }, (_, i) =>
  `<p>Paragraph ${i + 1}. Under an open sky the narrow road climbs past the shore and the abandoned railway station.</p>`).join("");
const css = '.book[data-theme="paper"] p { font-size: 31px } .book[data-theme-palette="warm-dark"] p { font-size: 32px }';
const chapter = (style, body) => `<html xmlns="http://www.w3.org/1999/xhtml"><head>${style}</head><body>${body}</body></html>`;
files.set("/one.xhtml", ["application/xhtml+xml", chapter(`<style>${css}
  @media (prefers-color-scheme: dark) { .book p { --scheme-proof: dark } }
</style>`, paragraphs)]);
files.set("/two.xhtml", ["application/xhtml+xml", chapter("", "<p>Second chapter.</p>" + paragraphs)]);
files.set("/", ["text/html", `<!doctype html><link rel="stylesheet" href="/app.css">
  <div class="reader-frame" style="width:100vw;height:100vh"><main class="reader"><div class="page">
  <div class="reader-content-host"></div></div></main></div>`]);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 620, height: 640 }, colorScheme: "light" });
  await page.route("https://effective-layout.test/**", route => {
    const file = files.get(new URL(route.request().url()).pathname);
    return file ? route.fulfill({ contentType: file[0], body: file[1] }) : route.abort();
  });
  await page.goto("https://effective-layout.test/");
  const result = await page.evaluate(async (prefs) => {
    const { ensureKernelGlobals } = await import("/reader/app/src/lib/engine/kernel-globals.ts");
    ensureKernelGlobals();
    const { createReaderPreferences } = await import(prefs);
    const [{ createContent }, { createLocator }, { createNavigation }, { createPagination }] = await Promise.all(
      ["content", "locator", "navigation", "pagination"].map(name => import(`/reader/web/${name}.mjs`)),
    );
    const check = (value, note) => { if (!value) throw new Error(note); };
    const equal = (actual, expected, note) => check(
      JSON.stringify(actual) === JSON.stringify(expected),
      `${note}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
    );
    const reader = document.querySelector(".reader"), frame = reader.closest(".reader-frame");
    const host = reader.querySelector(".reader-content-host");
    let shadow, layouts = 0, styleEdits = 0;
    const attach = host.attachShadow.bind(host);
    host.attachShadow = (...args) => (shadow = attach(...args));
    const remove = reader.removeAttribute.bind(reader);
    reader.removeAttribute = (key) => {
      // layout() always resets the native page scroll mode, even for a single leaf.
      if (key === "data-native-page-scroll") layouts++;
      return remove(key);
    };
    let navigation;
    const content = createContent({
      host, reader, themeStyleSource: { href: "/book-theme.css" },
      readerStyleSource: { href: "/book-reader.css" },
      onLateLayout: (anchor) => navigation.resize(anchor.offset, index, anchor.pageIndex, anchor.scrollTop),
    });
    await content.initialize();
    const preferences = createReaderPreferences({ content, reader, host, frame });
    preferences.restore(preferences.snapshot());
    const fontSizeControl = Object.assign(document.createElement("input"), { type: "range", min: "16", max: "40" });
    const pagination = createPagination({
      reader, book: content.book, page: reader.querySelector(".page"), fontSizeControl,
      previous: document.createElement("button"), next: document.createElement("button"),
      progressRange: document.createElement("input"),
      measureViewportHeight: () => frame.clientHeight, wantsFacingPages: () => innerWidth >= 1000,
      position: {}, onLayout: content.invalidateImageGeometry,
      onPageShown: (...args) => content.loadVisible(...args), assert: check, fail: note => check(false, note),
    });
    pagination.initialize();
    const sections = ["one", "two"].map(id => ({ id, href: `${id}.xhtml`, url: location.href + id + ".xhtml" }));
    const book = { contentVersion: "a".repeat(64), sections, toc: [] };
    const locator = createLocator({ assert: check });
    let index = 0, scopeRejected = null;
    const session = {
      describe: () => book,
      snapshot: () => ({ currentIndex: index, currentSection: sections[index].id, sections: sections.length }),
      async open(next) {
        content.activateSection(await content.prepareSection(new URL(sections[next].url), null, "section-load"));
        await content.renderCached();
        await pagination.renderFromStart();
        index = next;
        return true;
      },
    };
    navigation = createNavigation({
      session, pagination, locator, preferences,
      toc: {}, chapterLabel: {}, progressChapter: {}, progressBook: {}, progressPosition: {},
      progressRange: Object.assign(new EventTarget(), { max: 100 }), previous: {}, next: {},
      onPreferences(scope) {
        if (scopeRejected === scope) return false;
        localStorage.setItem(scope, JSON.stringify(preferences.snapshot()[scope]));
        return true;
      },
      onStable() {}, assert: check, fail: note => check(false, note),
    });
    await session.open(0);
    await navigation.next();
    await navigation.next();
    const observe = new MutationObserver(changes => { styleEdits += changes.length; });
    const sheets = [...shadow.querySelectorAll("style")];
    for (const sheet of sheets) observe.observe(sheet, { childList: true, subtree: true, characterData: true });
    const counts = [];
    const app = patch => navigation.setPreferences("application", patch);
    const style = (patch) => navigation.setPreferences("book", patch);
    const before = () => [pagination.snapshot().page, navigation.snapshot().current];
    const live = () => sheets.map(sheet => sheet.textContent);
    const font = () => getComputedStyle(content.book.querySelector("p")).fontSize;
    const density = () => getComputedStyle(content.book.querySelector("p")).lineHeight;
    const brightness = () => getComputedStyle(reader).filter;
    const write = scope => JSON.parse(localStorage.getItem(scope));
    const visiblePoint = () => check(pagination.isOffsetVisible(JSON.parse(navigation.snapshot().current).start.offset),
      "Live Locator must point to visible text");
    const operation = async (label, expectedLayout, expectedStyles, fn) => {
      const layout0 = layouts, style0 = styleEdits;
      await fn();
      const delta = [layouts - layout0, styleEdits - style0];
      equal(delta[0], expectedLayout, label + " / layouts");
      equal(delta[1] > 0, expectedStyles, label + " / style elements");
      counts.push([label, ...delta]);
    };
    const original = before(), originalSheets = live();
    await operation("same font", 0, false, () => navigation.setFontSize("19"));
    await operation("equivalent reset", 0, false, () => navigation.resetPreferences("book"));
    const range = new Range();
    let offset = JSON.parse(navigation.snapshot().current).start.offset;
    for (const paragraph of content.book.querySelectorAll("p")) {
      const node = paragraph.firstChild;
      if (offset < node.length) {
        range.setStart(node, offset);
        range.setEnd(node, Math.min(offset + 9, node.length));
        break;
      }
      offset -= node.length;
    }
    check(!range.collapsed, "Must select text on the current page");
    check(content.setSelectionRange(range), "Must establish native selection");
    const assertSelection = () => {
      const actual = content.selectionTextSnapshot();
      equal(actual?.text, range.toString(), "native selection text");
      check(actual.range.startContainer === range.startContainer && actual.range.endContainer === range.endContainer,
        "native selection nodes");
      equal([actual.range.startOffset, actual.range.endOffset],
        [range.startOffset, range.endOffset], "native selection boundaries");
    };
    await operation("brightness and same font", 0, false, () => app({ brightness: 90, fontSize: 19 }));
    equal(brightness(), "brightness(0.9)", "live filter");
    equal(write("application").brightness, 90, "saved brightness");
    assertSelection();
    await operation("inactive palette default", 0, false, () => app({ nightTheme: "warm-dark" }));
    equal(write("application").nightTheme, "warm-dark", "saved inactive default");
    const first = { id: "first", name: "First", group: "", enabled: false, css: ".book p {font-size: 26px}" };
    await operation("disabled module", 0, false, () => style({ styleModules: [first] }));
    equal(write("book").styleModules, [first], "saved disabled module");
    equal(before(), original, "unchanged folio and full Locator");
    equal(live(), originalSheets, "unchanged live styles");

    scopeRejected = "application";
    async function rejects(action) {
      try { await action(); }
      catch (error) { equal(error.message, "state-write", "store failure"); return; }
      throw new Error("write unexpectedly succeeded");
    }
    await operation("brightness rollback", 0, false, () => rejects(() => app({ brightness: 70 })));
    assertSelection();
    equal(before(), original, "brightness rollback folio and full Locator");
    equal(live(), originalSheets, "brightness rollback CSS");
    equal(brightness(), "brightness(0.9)", "brightness rollback filter");
    equal(write("application").brightness, 90, "brightness rollback storage");
    scopeRejected = null;
    await operation("brightness retry", 0, false, () => app({ brightness: 70 }));
    equal(brightness(), "brightness(0.7)", "brightness retry filter");
    assertSelection();
    content.clearSelection();

    await operation("font", 1, false, () => app({ fontSize: 22 }));
    equal(font(), "22px", "larger rendered type");
    await operation("density", 1, false, () => app({ density: "compact" }));
    check(parseFloat(density()) < 22 * 1.78, "actual compact line height");
    await operation("paper in same tone", 1, true, () => app({ theme: "paper" }));
    equal(font(), "31px", "book source rule on paper");
    await operation("dark projection", 1, true, () => app({ theme: "dark" }));
    equal(font(), "22px", "plain dark, warm selector inactive");
    equal(getComputedStyle(content.book.querySelector("p")).getPropertyValue("--scheme-proof").trim(), "dark", "projected source media");
    await operation("warm-dark in same tone", 1, false, () => app({ theme: "warm-dark" }));
    equal(font(), "32px", "book source palette selector on warm dark");
    const enabled = { ...first, enabled: true };
    const second = { ...enabled, id: "second", name: "Second", css: ".book p {font-size: 29px}" };
    await operation("active source disabled", 1, true, () => style({ sourceStyles: false }));
    equal(font(), "22px", "removing source CSS removes palette rule");
    await operation("enable live module", 1, true, () => style({ styleModules: [enabled] }));
    equal(font(), "26px", "live user stylesheet");
    await operation("same CSS renamed", 0, false,
      () => style({ styleModules: [{ ...enabled, name: "Renamed", group: "Custom" }] }));
    equal(write("book").styleModules[0].name, "Renamed", "metadata write persists");
    const beforeFailure = before(), goodSheets = live(), bookSaved = write("book");
    scopeRejected = "book";
    await operation("live CSS rollback", 2, true, () => rejects(() => style({ styleModules: [enabled, second] })));
    equal(before(), beforeFailure, "CSS rollback folio and full Locator");
    equal(live(), goodSheets, "CSS rollback live rules");
    equal(write("book"), bookSaved, "CSS rollback storage");
    equal(font(), "26px", "CSS rollback rendered type");
    scopeRejected = null;
    await operation("live CSS retry", 1, true, () => style({ styleModules: [enabled, second] }));
    equal(font(), "29px", "live CSS retry");
    await operation("active module order", 1, true, () => style({ styleModules: [second, enabled] }));
    equal(font(), "26px", "active module order affects cascade");
    visiblePoint();

    await operation("new chapter", 1, true, () => navigation.goToHref(sections[1].url));
    equal(JSON.parse(navigation.snapshot().current).start.section, "two", "new chapter's Locator");
    await operation("no authored CSS in new chapter", 0, false, () => style({ sourceStyles: true }));
    await operation("scroll mode", 1, false, () => style({ readingMode: "scroll" }));
    // A rollback must keep the scroll position even between baselines.
    reader.scrollTop = reader.clientHeight + 7;
    pagination.snapshot(true);
    const scrollBefore = [reader.scrollTop, ...before()], scrollSheets = live();
    scopeRejected = "book";
    await operation("scroll layout rollback", 2, true, () => rejects(() => style({ styleModules: [second] })));
    equal([reader.scrollTop, ...before()], scrollBefore, "scroll rollback pixel position, folio and full Locator");
    equal(live(), scrollSheets, "scroll rollback live styles");
    scopeRejected = null;
    await operation("paged mode", 1, false, () => style({ readingMode: "paged" }));
    let fontCommit;
    pagination.bindControls({
      onFontSize: value => (fontCommit = navigation.setFontSize(value)), onScroll() {},
    });
    const fontEvent = (value, type) => {
      fontSizeControl.value = String(value);
      fontSizeControl.dispatchEvent(new Event(type));
    };
    await operation("equal range input and commit", 0, false, async () => {
      fontEvent(22, "input");
      await pagination.nextFrame();
      fontEvent(22, "change");
      await fontCommit;
    });
    const beforePreview = before();
    await operation("range preview returns to stored size", 2, false, async () => {
      fontEvent(24, "input");
      await pagination.nextFrame();
      equal(pagination.snapshot().fontSize, 24, "preview size");
      fontEvent(22, "input");
      fontEvent(22, "change"); // Cancels the pending preview frame.
      await fontCommit;
    });
    equal(pagination.snapshot().fontSize, 22, "restored font size");
    equal(before(), beforePreview, "font preview rollback retains the page and Locator");
    window.resizeFixture = async (spread) => {
      const start = counts.length;
      await operation(spread ? "landscape facing pages" : "portrait single page", 1, false, () => navigation.resize());
      equal(reader.hasAttribute("data-reader-spread"), spread, "actual facing-pages mode");
      visiblePoint();
      // #38 can be composed with this branch without checking out its files.
      if (navigation.resizeFromViewport) {
        await operation("brightness keeps the #38 viewport baseline", 0, false,
          () => app({ brightness: spread ? 85 : 80 }));
        await operation("equal #38 viewport notification", 0, false, async () => {
          equal(await navigation.resizeFromViewport(), null, "deduplicated viewport result");
        });
      }
      return counts.slice(start);
    };
    return counts;
  }, prefs);
  await page.setViewportSize({ width: 1120, height: 650 });
  result.push(...await page.evaluate(() => window.resizeFixture(true)));
  await page.setViewportSize({ width: 620, height: 640 });
  result.push(...await page.evaluate(() => window.resizeFixture(false)));
  console.log(JSON.stringify({ chromium: browser.version(), counts: result }));
} finally {
  await browser.close();
}
