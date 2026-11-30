import assert from "node:assert/strict";
import test from "node:test";
import { createLocator } from "./locator.mjs";
import { createNavigation, readerBodyInputs, sameReaderInputs } from "./navigation.mjs";
import { createReaderPreferences } from "../app/src/lib/engine/preferences.ts";
import * as themes from "./reader-themes.mjs";
import * as packages from "./style-module-package.mjs";
import { validateUserStylesheet } from "./user-stylesheet.mjs";

// The standalone host concatenates these modules, so supply the same globals
// when loading its real controller as a module in Node.
Object.assign(globalThis, themes, packages, { devicePixelRatio: 1, readerBodyInputs, sameReaderInputs });
const { createPreferences } = await import("./preferences.mjs");
globalThis.CSSStyleSheet = class {
  replaceSync(css) { this.cssRules = css ? [{ cssText: css }] : []; }
};
class ElementStub extends EventTarget {
  dataset = {};
  value = "";
  style = Object.assign(new Map(), {
    setProperty(name, value) { this.set(name, value); },
    getPropertyValue(name) { return this.get(name) ?? ""; },
  });
  closest() { return null; }
  append() {}
  setAttribute() {}
  querySelectorAll() { return []; }
  replaceChildren() {}
}
globalThis.document = Object.assign(new EventTarget(), { createElement: () => new ElementStub() });

for (const host of ["production", "legacy"]) {
  function fixture() {
    const root = new ElementStub(), reader = new ElementStub(), frame = new ElementStub();
    const styles = [], reflows = [];
    let live = { sourceStyles: true, userStylesheet: "", colorScheme: null };
    const content = { book: new ElementStub(), validateStylesheet: validateUserStylesheet,
      setStyles: (next) => {
        validateUserStylesheet(next.userStylesheet);
        styles.push(next);
        live = { sourceStyles: next.sourceStyles, userStylesheet: next.userStylesheet,
          colorScheme: next.colorScheme ?? null };
      },
      styleInputs: () => live,
    };
    const controls = new Proxy({}, { get(target, key) { return target[key] ??= new ElementStub(); } });
    const preferences = host === "production"
      ? createReaderPreferences({ content, reader, host: root, frame })
      : createPreferences({ root, reader, content, controls, assert: assert.ok });
    preferences.restore(preferences.snapshot());
    styles.length = 0;
    const book = { contentVersion: "a".repeat(64), sections: [{ id: "one", href: "one.xhtml" }], toc: [] };
    const locator = createLocator({ assert: assert.ok });
    let saved = true, rejectLayout = false, page = 4, pageLength = 10, writes = 0;
    const navigation = createNavigation({
      session: { describe: () => book, snapshot: () => ({ currentIndex: 0, currentSection: "one", sections: 1 }) },
      pagination: {
        captureOffset: () => page * pageLength,
        snapshot: () => ({ page, pages: 100 }), isScrolled: () => false,
        showOffset: async offset => { page = Math.floor(offset / pageLength); return true; },
        async setFontSize(value, offset) {
          reflows.push([value, offset]);
          pageLength = value === 19 ? 10 : 12;
          page = Math.floor(offset / pageLength);
          if (rejectLayout) {
            rejectLayout = false;
            throw new Error("layout-cut");
          }
        },
      },
      locator, preferences,
      toc: {}, chapterLabel: {}, progressChapter: {}, progressBook: {}, progressPosition: {},
      progressRange: Object.assign(new EventTarget(), { max: 100 }), previous: {}, next: {},
      onPreferences() { writes++; return saved; }, onStable() {},
      onFallback: assert.fail, assert: assert.ok, fail: assert.fail,
    });
    return {
      navigation, preferences, styles, reflows, controls, point: offset => locator.point(book, "one", offset),
      brightness: () => (host === "production" ? frame : root).style.get("--reader-brightness"),
      rejectWrites: () => { saved = false; }, allowWrites: () => { saved = true; },
      writes: () => writes, rejectNextLayout: () => { rejectLayout = true; },
    };
  }

  test(`${host}: validated effective inputs preserve queue results and ignore equivalent writes`, async () => {
    const { navigation, point, styles, writes, reflows, brightness } = fixture();
    await navigation.goTo(point(43));
    const locator = navigation.snapshot().current;
    const [same, reset, brighter] = await Promise.all([
      navigation.setFontSize("19"), navigation.resetPreferences("application"),
      navigation.setPreferences("application", { brightness: 95, fontSize: 19 }),
    ]);
    for (const anchor of [same, reset, brighter]) assert.deepEqual(anchor, point(40));
    assert.equal(navigation.snapshot().current, locator);
    assert.deepEqual(reflows, []);
    assert.deepEqual(styles, []);
    assert.equal(brightness(), "0.95");
    assert.equal(writes(), 3);

    await Promise.all([navigation.setFontSize(24), navigation.setFontSize(24)]);
    assert.deepEqual(reflows, [[24, 43]], "second queued write compares against the first's committed view");
    await navigation.setPreferences("application", { density: "comfortable" });
    assert.deepEqual(reflows, [[24, 43], [24, 43]]);
    assert.deepEqual(styles, []);
  });

  test(`${host}: inactive inputs, ordered CSS, and failure/retry keep the previous live view`, async () => {
    const f = fixture(), { navigation: nav, point, styles, reflows, preferences } = f;
    const a = { id: "first", name: "First", group: "", enabled: true, css: ".book p {font-size: 27px}" };
    const b = { id: "last", name: "Last", group: "", enabled: false, css: ".book p {font-size: 35px}" };
    await nav.goTo(point(49));
    const original = nav.snapshot().current;
    await nav.setPreferences("application", { nightTheme: "warm-dark" });
    await nav.setPreferences("book", { styleModules: [a, b] });
    assert.equal(reflows.length, 1);
    assert.equal(styles.length, 1);
    const css = styles.at(-1).userStylesheet;
    const enabled = { ...b, enabled: true };
    await nav.setPreferences("book", { styleModules: [{ ...a, group: "x", name: "Renamed" }, { ...b, css: ".book p {margin:2px}" }] });
    assert.equal(reflows.length, 1);
    assert.equal(styles.length, 1);

    f.rejectWrites();
    const before = preferences.snapshot();
    f.controls.userStylesheet.value = "unsaved CSS draft";
    await assert.rejects(nav.setPreferences("application", { brightness: 75 }), { message: "state-write" });
    assert.equal(f.brightness(), "1");
    assert.deepEqual(preferences.snapshot(), before);
    assert.equal(reflows.length, 1);
    assert.equal(styles.length, 1);
    if (host === "legacy") assert.equal(f.controls.userStylesheet.value, "unsaved CSS draft");
    await assert.rejects(nav.setPreferences("book", { styleModules: [a, enabled] }), { message: "state-write" });
    assert.equal(styles.at(-1).userStylesheet, css);
    assert.deepEqual(preferences.snapshot(), before);
    assert.equal(nav.snapshot().current, original);
    assert.equal(reflows.length, 3);

    f.allowWrites();
    await nav.setPreferences("book", { styleModules: [a, enabled] });
    await nav.setPreferences("book", { styleModules: [enabled, a] });
    assert.equal(reflows.length, 5);
    assert.ok(styles.at(-1).userStylesheet.indexOf(enabled.css) < styles.at(-1).userStylesheet.indexOf(a.css));

    const n = reflows.length, calls = styles.length, writes = f.writes();
    await assert.rejects(nav.setPreferences("application", { brightness: 69 }), /invalid/);
    await assert.rejects(nav.setPreferences("application", { dayTheme: "dark" }), /invalid/);
    await assert.rejects(nav.setPreferences("book", { styleModules: [{ ...a, css: "@import 'x';" }] }), /css-subresource/);
    if (host === "legacy") {
      await assert.rejects(nav.setPreferences("application", { brightness: 90, unknown: true }), /invalid/);
      await assert.rejects(nav.setPreferences("application", [90]), /invalid/);
      await assert.rejects(nav.setPreferences("other", {}), /invalid/);
    }
    assert.equal(reflows.length, n);
    assert.equal(styles.length, calls);
    assert.equal(f.writes(), writes);
    assert.equal(nav.snapshot().current, original);
    f.rejectNextLayout();
    const [failedLayout, retry] = await Promise.allSettled([nav.setFontSize(24), nav.setFontSize(24)]);
    assert.equal(failedLayout.reason.message, "layout-cut");
    assert.deepEqual(retry, { status: "fulfilled", value: point(40) });
    assert.deepEqual(reflows.slice(-3), [[24, 49], [19, 40], [24, 49]]);
  });
}
