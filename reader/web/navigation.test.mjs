import assert from "node:assert/strict";
import test from "node:test";
import { createLocator } from "./locator.mjs";
import { createNavigation } from "./navigation.mjs";

test("explicit note targets use the declared URL, including WebView custom schemes", async () => {
  for (const root of ["https://atha-book.localhost/", "atha-book://localhost/"]) {
    let index = 0;
    let shownOffset = null;
    const sections = ["one", "two"].map(id => ({
      id, href: `${id}.xhtml`, url: new URL(`${id}.xhtml`, root).href,
    }));
    const session = {
      describe: () => ({ sections, toc: [] }),
      snapshot: () => ({ currentIndex: index, currentSection: sections[index].id, sections: sections.length }),
      async open(nextIndex) { index = nextIndex; return true; },
    };
    const navigation = createNavigation({
      session,
      pagination: {
        snapshot: () => ({ page: 0, pages: 1 }),
        captureOffset: () => 0,
        offsetForFragment: (id) => id === "endnote" ? 42 : null,
        async showOffset(offset) { shownOffset = offset; return true; },
        async show() { assert.fail("Expected an exact offset, not a fallback"); },
      },
      toc: {},
      chapterLabel: {},
      progressChapter: {},
      progressBook: {},
      progressPosition: {},
      progressRange: new EventTarget(),
      previous: {},
      next: {},
      onFallback: assert.fail,
      onStable() {},
      assert: assert.ok,
      fail: assert.fail,
    });
    assert.equal(await navigation.goToHref(`${sections[1].url}#endnote`), true);
    assert.equal(index, 1);
    assert.equal(shownOffset, 42);
  }
});

test("workspace reflow keeps the exact jump until a later page, section, or scroll takes over", async () => {
  const sections = ["one", "two"].map(id => ({
    id, href: `${id}.xhtml`, url: `https://atha-book.localhost/${id}.xhtml`,
  }));
  const book = { contentVersion: "a".repeat(64), sections, toc: [] };
  let index = 0;
  let page = 0;
  let visible = true;
  let scrolling = false;
  let scrollTop = 0;
  let columnSize = 10;
  let resizeTo = 10;
  let positionBeforeCapture;
  const progressPosition = {};
  const reflows = [];
  const locator = createLocator({ assert: assert.ok });
  const navigation = createNavigation({
    session: {
      describe: () => book,
      snapshot: () => ({ currentIndex: index, currentSection: sections[index].id, sections: sections.length }),
      async open(nextIndex) { index = nextIndex; return true; },
    },
    pagination: {
      snapshot: () => ({ page, pages: 10 }),
      captureOffset: () => page * columnSize + scrollTop,
      isScrolled: () => scrolling,
      scrollPosition: () => scrollTop,
      async showOffset(offset) { page = Math.floor(offset / 10); return true; },
      async show(target) { page = target; },
      async move(delta, onShown) {
        page += delta;
        onShown();
        positionBeforeCapture = progressPosition.textContent;
        return true;
      },
      async resizeViewport(offset) {
        reflows.push(offset);
        if (resizeTo !== columnSize) {
          columnSize = resizeTo;
          page = Math.floor(offset / columnSize);
        }
      },
    },
    locator,
    canResizeViewport: () => visible,
    toc: {},
    chapterLabel: {},
    progressChapter: {},
    progressBook: {},
    progressPosition,
    progressRange: new EventTarget(),
    previous: {},
    next: {},
    onFallback: assert.fail,
    onStable() {},
    assert: assert.ok,
    fail: assert.fail,
  });

  await navigation.goTo(locator.point(book, "one", 43));
  assert.equal(navigation.current().start.offset, 40, "progress still reports the live page's start");
  const gated = navigation.resize();
  visible = false; // The body disappears after enqueue, before the resize reads its geometry.
  assert.equal(await gated, null);
  assert.deepEqual(reflows, []);

  visible = true;
  await navigation.resize();
  await navigation.next();
  assert.match(positionBeforeCapture, /本节 6\/10 页/, "the destination folio is set while the turn is in flight");
  resizeTo = 12;
  await navigation.resize();
  assert.equal(navigation.current().start.offset, 48, "the narrower workspace projects an earlier page start");
  resizeTo = 10;
  await navigation.resize();
  assert.equal(navigation.current().start.offset, 50, "opening and closing a pane must preserve the later reading point");
  await navigation.goToHref(sections[1].url);
  await navigation.resize(43, 0, 4); // A late image from the previous section cannot resize this one.
  await navigation.resize();
  scrolling = true;
  await navigation.goTo(locator.point(book, "two", 28));
  await navigation.resize();
  scrollTop = 35;
  await navigation.resize();
  assert.deepEqual(reflows, [43, 50, 50, 0, 28, 55]);
});

test("only an application brightness patch commits and rolls back without pagination", async () => {
  const book = {
    contentVersion: "a".repeat(64),
    sections: [{ id: "one", href: "one.xhtml" }],
    toc: [],
  };
  const defaults = { brightness: 100, fontSize: 19, density: "standard" };
  let application = defaults;
  let savedBrightness = application.brightness;
  const state = () => ({ application, effective: application });
  const events = [];
  const navigation = createNavigation({
    session: {
      describe: () => book,
      snapshot: () => ({ currentIndex: 0, currentSection: "one", sections: 1 }),
    },
    pagination: {
      captureOffset: () => 42,
      snapshot: () => ({ page: 2, pages: 5 }),
      async setFontSize(size, offset) { events.push(["layout", size, offset]); },
    },
    preferences: {
      snapshot: state,
      setBrightness(brightness) {
        application = { ...application, brightness };
        events.push(["visual", brightness]);
      },
      update(scope, patch) {
        if (scope === "application") application = { ...application, ...patch };
        return state();
      },
      restore(previous) { application = previous.application; return state(); },
      reset() { application = defaults; return state(); },
    },
    locator: createLocator({ assert: assert.ok }),
    toc: {},
    chapterLabel: {},
    progressChapter: {},
    progressBook: {},
    progressPosition: {},
    progressRange: new EventTarget(),
    previous: {},
    next: {},
    onFallback: assert.fail,
    onPreferences(scope) {
      events.push(["save", scope, application.brightness]);
      if (application.brightness === 97) return false;
      if (scope === "application") savedBrightness = application.brightness;
      return true;
    },
    onStable(active, reachedEnd) {
      assert.equal(active, false);
      assert.equal(reachedEnd, false);
      events.push(["stable", application.brightness]);
    },
    assert: assert.ok,
    fail: assert.fail,
  });
  const anchor = navigation.current();
  const actions = [
    navigation.setPreferences("application", { brightness: 99 }),
    navigation.setPreferences("application", { brightness: 97 }),
    navigation.setPreferences("application", { brightness: 98 }),
  ];
  const [first, rejected, last] = await Promise.allSettled(actions);
  assert.deepEqual(first, { status: "fulfilled", value: anchor });
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.reason.message, "state-write");
  assert.deepEqual(last, { status: "fulfilled", value: anchor });
  assert.deepEqual(events, [
    ["visual", 99], ["save", "application", 99], ["stable", 99],
    ["visual", 97], ["save", "application", 97], ["visual", 99],
    ["visual", 98], ["save", "application", 98], ["stable", 98],
  ]);
  assert.equal(savedBrightness, 98);
  assert.deepEqual(navigation.current(), anchor);
  assert.equal(navigation.currentPercent(), 60);

  for (const [scope, patch, expectedSize] of [
    ["application", { fontSize: 22 }, 22],
    ["application", { density: "comfortable" }, 22],
    ["application", { brightness: 99, fontSize: 22 }, 22],
    ["application", { brightness: 98, [Symbol("other")]: true }, 22],
    ["book", { pageMargin: "wide" }, 22],
  ]) {
    events.length = 0;
    await navigation.setPreferences(scope, patch);
    assert.deepEqual(events[0], ["layout", expectedSize, 42]);
  }
  events.length = 0;
  await navigation.resetPreferences("application");
  assert.deepEqual(events[0], ["layout", 19, 42]);
});
