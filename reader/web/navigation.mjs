// Both hosts project only values that can affect the live book. Metadata and
// brightness never enter this comparison.
export function readerBodyInputs(preferences, palette, theme, dpr) {
  return {
    palette, theme, dpr,
    fontFamily: preferences.fontFamily,
    density: preferences.density,
    readingMode: preferences.readingMode,
    pageMargin: preferences.pageMargin,
    paragraphIndent: preferences.paragraphIndent,
    paragraphSpacing: preferences.paragraphSpacing,
  };
}

/** @param {object | null} previous @param {object} next */
export function sameReaderInputs(previous, next) {
  return previous !== null && Object.keys(next).every(key => previous[key] === next[key]);
}

function sameLayoutInputs(previous, next) {
  return previous.fontSize === next.fontSize &&
    sameReaderInputs(previous.body, next.body) &&
    sameReaderInputs(previous.styles, next.styles);
}

function findTocIndex(
  description,
  sectionIndex,
  preferred = -1,
  contentOffset = 0,
  offsetForFragment = () => null,
) {
  const href = description.sections[sectionIndex]?.href;
  if (description.toc[preferred]?.href.split("#", 1)[0] === href) return preferred;
  let best = { index: -1, offset: -1 };
  description.toc.forEach((item, index) => {
    const [itemHref, fragment] = item.href.split("#");
    if (itemHref !== href) return;
    const offset = fragment === undefined ? 0 : offsetForFragment(fragment);
    if (offset !== null && offset <= contentOffset && offset >= best.offset) {
      best = { index, offset };
    }
  });
  return best.index;
}

function encodeProgress(sectionIndex, sectionCount, pageIndex, pageCount) {
  return (sectionIndex + (pageIndex + 1) / pageCount) / sectionCount;
}

export function readingPercent(sectionIndex, sectionCount, pageIndex, pageCount) {
  if (
    ![sectionIndex, sectionCount, pageIndex, pageCount].every(Number.isInteger) ||
    sectionIndex < 0 || sectionIndex >= sectionCount ||
    pageIndex < 0 || pageIndex >= pageCount
  ) return null;
  if (sectionIndex + 1 === sectionCount && pageIndex + 1 === pageCount) return 100;
  const ratio = encodeProgress(sectionIndex, sectionCount, pageIndex, pageCount);
  return Math.min(99, Math.round(ratio * 100));
}

function decodeProgress(ratio, sectionCount) {
  const absolute = ratio * sectionCount;
  const epsilon = Number.EPSILON * Math.max(1, absolute) * 4;
  const sectionIndex = Math.max(
    0,
    Math.min(sectionCount - 1, Math.ceil(absolute - epsilon) - 1),
  );
  return Object.freeze({ sectionIndex, localRatio: absolute - sectionIndex });
}

function decodeProgressPage(localRatio, pageCount) {
  return Math.max(0, Math.min(pageCount - 1, Math.round(localRatio * pageCount) - 1));
}

export function createNavigation({
  session,
  pagination,
  locator,
  preferences,
  canResizeViewport = () => true,
  onFallback,
  onPreferences,
  onStable,
  assert,
}) {
  let tocIndex = 0;
  let chapterLabel = "";
  let lastFallback = null;
  let pending = Promise.resolve();
  let disposed = false;
  // A reflow may expose an earlier page start than its anchor. Retain the original
  // point across reflows until another reading action takes over.
  let layoutPoint = null;

  function run(action, readingAction = null, eligible = () => true) {
    const result = pending.then(async () => {
      if (disposed) return false;
      if (!eligible()) return null;
      if (readingAction === "navigate" || readingAction === "forward") layoutPoint = null;
      const wasAtEnd = (readingAction === "navigate" || readingAction === "source") && currentPercent() === 100;
      const value = await action();
      if (disposed || (readingAction === "source" && !value)) return false;
      if (readingAction === "scroll" && !eligible()) return null;
      const atEnd = readingAction !== null && currentPercent() === 100;
      // In a single-page book, opening alone is not a completion event.
      // An explicit forward turn at the end confirms it without inventing a page.
      const movedAt = readingAction === "scroll" ? value.movedAt : null;
      const active = readingAction === "scroll" ? movedAt !== null
        : readingAction !== null && (value === true || (readingAction === "forward" && atEnd));
      const reachedEnd = readingAction === "scroll" ? value.reachedEnd : atEnd && !wasAtEnd;
      onStable(active, active && reachedEnd, movedAt);
      return value;
    });
    pending = result.catch(() => undefined);
    return result;
  }

  function book() {
    return session.describe();
  }

  function current() {
    const state = session.snapshot();
    return locator.point(book(), state.currentSection, pagination.captureOffset());
  }

  function syncChapter(preferred = -1, contentOffset = pagination.captureOffset()) {
    const description = book();
    const { currentIndex } = session.snapshot();
    const index = findTocIndex(
      description,
      currentIndex,
      preferred,
      contentOffset,
      (fragment) => pagination.offsetForFragment(fragment),
    );
    if (index >= 0) tocIndex = index;
    // At a chapter opening, the first linked fragment can still be ahead.
    // Use its label without selecting the TOC entry or moving the anchor.
    const sectionHref = description.sections[currentIndex]?.href;
    chapterLabel = (description.toc[index] ??
      description.toc.find((item) => item.href.split("#", 1)[0] === sectionHref))?.label ||
      `第 ${currentIndex + 1} 节`;
  }

  function currentPercent(refreshScroll = false) {
    const state = session.snapshot();
    const page = pagination.snapshot(refreshScroll);
    return readingPercent(state.currentIndex, state.sections, page.page, page.pages);
  }

  async function openSection(index) {
    if (disposed) return false;
    const offset = pagination.captureOffset();
    if (await session.open(index)) return !disposed;
    if (disposed) return false;
    await pagination.showOffset(offset);
    syncChapter();
    return false;
  }

  async function fallback(reason, sectionIndex = 0) {
    const state = session.snapshot();
    if (state.currentIndex !== sectionIndex && !(await openSection(sectionIndex))) return false;
    await pagination.show(0);
    lastFallback = reason;
    onFallback(reason);
    syncChapter();
    return false;
  }

  async function goTo(value) {
    let target;
    try {
      target =
        typeof value === "string"
          ? locator.parse(book(), value)
          : locator.parse(book(), locator.serialize(book(), value));
    } catch (error) {
      const reason =
        error instanceof Error && /^locator-[a-z]+$/.test(error.message)
          ? error.message
          : "locator-format";
      return fallback(reason);
    }
    const sectionIndex = book().sections.findIndex(
      (section) => section.id === target.start.section,
    );
    if (session.snapshot().currentIndex !== sectionIndex && !(await openSection(sectionIndex))) {
      return false;
    }
    if (target.end && !pagination.hasOffset(target.end.offset)) {
      return fallback("locator-offset", sectionIndex);
    }
    if (!(await pagination.showOffset(target.start.offset))) {
      return fallback("locator-offset", sectionIndex);
    }
    rememberLayoutPoint(target.start);
    syncChapter(-1, target.start.offset);
    return true;
  }

  async function goToSource(sectionId, { matchesPreview, resolveLive }) {
    const previous = session.snapshot().currentIndex;
    const description = book();
    const index = description.sections.findIndex((section) => section.id === sectionId);
    if (index < 0) return false;
    const changingSection = index !== previous;
    if (changingSection) {
      // Preflight from the same validated section cache without replacing the
      // restored chapter. Only the live DOM can establish rendered geometry.
      let body;
      try {
        body = await session.previewSectionBody(description.sections[index].url);
      } catch {
        return false;
      }
      if (disposed || !body || !matchesPreview(body)) return false;
    }

    const origin = pagination.captureOffset();
    const scrollTop = pagination.isScrolled() ? pagination.scrollPosition() : null;
    let restoreOrigin = changingSection;
    try {
      if (changingSection && !(await session.open(index))) return false;
      const target = resolveLive();
      if (!target) return false;
      restoreOrigin = true;
      if (!(await pagination.showOffset(target.offset))) return false;
      // Returning to Memory can close the reader while the new page settles.
      if (session.snapshot().state !== "layout-stable" || !target.isVisible()) return false;
      rememberLayoutPoint({ section: sectionId, offset: target.offset });
      syncChapter(-1, target.offset);
      restoreOrigin = false;
      return true;
    } finally {
      const state = session.snapshot();
      if (!disposed && restoreOrigin && state.state === "layout-stable") {
        if (state.currentIndex !== previous && !(await session.open(previous))) {
          throw new Error("section-load");
        }
        if (!(await pagination.showOffset(origin, "恢复阅读位置", scrollTop))) {
          throw new Error("locator-offset");
        }
      }
    }
  }

  async function goToToc(index) {
    const item = book().toc[index];
    if (!item) return fallback("locator-section");
    const [href, fragment] = item.href.split("#");
    const sectionIndex = book().sections.findIndex((section) => section.href === href);
    if (sectionIndex < 0) return fallback("locator-section");
    if (session.snapshot().currentIndex !== sectionIndex && !(await openSection(sectionIndex))) {
      return false;
    }
    if (fragment !== undefined) {
      const offset = pagination.offsetForFragment(fragment);
      if (offset === null) return fallback("locator-fragment", sectionIndex);
      await pagination.showOffset(offset);
    } else {
      await pagination.show(0);
    }
    syncChapter(index);
    return true;
  }

  async function goToHref(value) {
    let target;
    try {
      target = new URL(value);
    } catch {
      return fallback("locator-section");
    }
    const sectionUrl = new URL(target.href);
    sectionUrl.hash = "";
    sectionUrl.search = "";
    // Custom WebView schemes can have an opaque URL.origin.
    const sectionIndex = book().sections.findIndex((section) => new URL(section.url).href === sectionUrl.href);
    if (sectionIndex < 0) return fallback("locator-section");
    if (session.snapshot().currentIndex !== sectionIndex && !(await openSection(sectionIndex))) {
      return false;
    }
    if (target.hash) {
      let fragment;
      try {
        fragment = decodeURIComponent(target.hash.slice(1));
      } catch {
        return fallback("locator-fragment", sectionIndex);
      }
      const offset = pagination.offsetForFragment(fragment);
      if (offset === null) return fallback("locator-fragment", sectionIndex);
      await pagination.showOffset(offset);
    } else {
      await pagination.show(0);
    }
    syncChapter();
    return true;
  }

  async function previousPage() {
    if (await pagination.move(-1, syncChapter)) return true;
    const index = session.snapshot().currentIndex;
    if (index === 0) return false;
    if (!(await openSection(index - 1))) return false;
    await pagination.show(pagination.snapshot().pages - 1);
    syncChapter();
    return true;
  }

  async function nextPage() {
    if (await pagination.move(1, syncChapter)) return true;
    const state = session.snapshot();
    if (state.currentIndex + 1 === state.sections) return false;
    if (!(await openSection(state.currentIndex + 1))) return false;
    syncChapter();
    return true;
  }

  async function goToProgress(ratio) {
    const state = session.snapshot();
    const { sectionIndex, localRatio } = decodeProgress(ratio, state.sections);
    if (state.currentIndex !== sectionIndex && !(await openSection(sectionIndex))) return false;
    await pagination.show(decodeProgressPage(localRatio, pagination.snapshot().pages));
    syncChapter();
    return true;
  }

  async function setFontSize(value) {
    return setPreferences("application", { fontSize: Number(value) });
  }

  async function commitPreferences(scope, change) {
    const anchor = current();
    const scrollTop = pagination.isScrolled() ? pagination.scrollPosition() : null;
    const point = retainedLayoutPoint(anchor) ?? anchor.start;
    const previous = preferences.snapshot();
    const before = preferences.layoutInputs();
    try {
      const state = change();
      if (!sameLayoutInputs(before, preferences.layoutInputs())) {
        await pagination.setFontSize(state.effective.fontSize, point.offset);
        rememberLayoutPoint(point);
        syncChapter();
      }
      if (disposed) return false;
      if (onPreferences(scope) === false) throw new Error("state-write");
      return anchor;
    } catch (error) {
      const changed = !sameLayoutInputs(before, preferences.layoutInputs());
      const restored = preferences.restore(previous);
      if (changed) {
        // The original text offset selects the page; in scroll mode keep the
        // intra-line pixel position too, which can straddle a folio boundary.
        await pagination.setFontSize(restored.effective.fontSize, anchor.start.offset, scrollTop);
        rememberLayoutPoint(point);
        syncChapter();
      }
      throw error;
    }
  }

  async function refreshSystemTheme() {
    // In a note-only workspace the theme still follows the system. The
    // existing viewport observer reflows the body when it returns.
    if (!canResizeViewport()) {
      preferences.refreshSystemTheme();
      return;
    }
    const anchor = current();
    const point = retainedLayoutPoint(anchor) ?? anchor.start;
    const before = preferences.layoutInputs();
    const state = preferences.refreshSystemTheme();
    if (!state || sameLayoutInputs(before, preferences.layoutInputs())) return;
    await pagination.setFontSize(state.effective.fontSize, point.offset);
    rememberLayoutPoint(point);
    syncChapter();
  }

  async function setPreferences(scope, patch) {
    return commitPreferences(scope, () => preferences.update(scope, patch));
  }

  async function resetPreferences(scope) {
    return commitPreferences(scope, () => preferences.reset(scope));
  }

  function rememberLayoutPoint(point) {
    layoutPoint = { point, scrollTop: pagination.isScrolled() ? pagination.scrollPosition() : null };
  }

  function retainedLayoutPoint(anchor) {
    if (layoutPoint && (layoutPoint.point.section !== anchor.start.section ||
      (layoutPoint.scrollTop !== null && Math.abs(pagination.scrollPosition() - layoutPoint.scrollTop) > 1))) {
      layoutPoint = null;
    }
    return layoutPoint?.point;
  }

  async function resizeViewport(
    offset = null,
    expectedSectionIndex = null,
    expectedPageIndex = null,
    expectedScrollTop = null,
  ) {
    const sectionIndex = session.snapshot().currentIndex;
    if (sectionIndex < 0 || (expectedSectionIndex !== null && sectionIndex !== expectedSectionIndex)) {
      return null;
    }
    const anchor = current();
    const pageChanged =
      expectedPageIndex !== null && pagination.snapshot().page !== expectedPageIndex;
    const scrollChanged =
      expectedScrollTop !== null &&
      Math.abs(pagination.scrollPosition() - expectedScrollTop) > 1;
    const point = retainedLayoutPoint(anchor) ?? {
      section: anchor.start.section,
      offset: pageChanged || scrollChanged ? anchor.start.offset : (offset ?? anchor.start.offset),
    };
    const resized = await pagination.resizeViewport(point.offset);
    if (resized === false) return null;
    rememberLayoutPoint(point);
    syncChapter();
    return anchor;
  }

  async function settleScroll() {
    const movedAt = pagination.takeReadingScroll();
    if (movedAt !== null) layoutPoint = null;
    const reachedEnd = movedAt !== null && currentPercent(true) === 100;
    await pagination.settleScrolledContent();
    if (session.snapshot().state === "layout-stable") syncChapter();
    return { movedAt, reachedEnd };
  }

  function bindControls() {
    syncChapter();
    let active = true;
    const unbind = pagination.bindControls({
      onScroll: () => run(settleScroll, "scroll", () => active),
    });
    return () => {
      if (!active) return;
      active = false;
      unbind();
    };
  }

  function snapshot() {
    const { currentIndex, sections } = session.snapshot();
    const { page, pages } = pagination.snapshot();
    const ready = currentIndex >= 0 && pages > 0;
    return Object.freeze({
      current: currentIndex >= 0 ? locator.serialize(book(), current()) : null,
      lastFallback,
      tocIndex,
      chapterLabel: ready ? chapterLabel : "",
      progressPosition: ready ? `第 ${currentIndex + 1}/${sections} 节 · 本节 ${page + 1}/${pages} 页` : "",
      canPrev: ready && (currentIndex > 0 || page > 0),
      canNext: ready && (currentIndex + 1 < sections || page + 1 < pages),
    });
  }

  assert(
    findTocIndex(
      {
        sections: [{ href: "section.xhtml" }],
        toc: [{ href: "section.xhtml#one" }, { href: "section.xhtml#two" }],
      },
      0,
      1,
    ) === 1,
    "sample-boundary",
  );
  const firstPageProgress = encodeProgress(0, 1, 0, 10);
  const firstPageTarget = decodeProgress(firstPageProgress, 1);
  assert(
    firstPageTarget.sectionIndex === 0 &&
      decodeProgressPage(firstPageTarget.localRatio, 10) === 0,
    "sample-boundary",
  );
  const sectionEndProgress = encodeProgress(0, 173, 29, 30);
  const sectionEndTarget = decodeProgress(sectionEndProgress, 173);
  assert(
    sectionEndTarget.sectionIndex === 0 &&
      decodeProgressPage(sectionEndTarget.localRatio, 30) === 29,
    "sample-boundary",
  );
  const laterSectionEndProgress = encodeProgress(24, 173, 29, 30);
  const laterSectionEndTarget = decodeProgress(laterSectionEndProgress, 173);
  assert(
    laterSectionEndTarget.sectionIndex === 24 &&
      decodeProgressPage(laterSectionEndTarget.localRatio, 30) === 29,
    "sample-boundary",
  );
  const sectionMiddleProgress = encodeProgress(0, 173, 13, 30);
  const sectionMiddleTarget = decodeProgress(sectionMiddleProgress, 173);
  assert(
    sectionMiddleTarget.sectionIndex === 0 &&
      decodeProgressPage(sectionMiddleTarget.localRatio, 30) === 13,
    "sample-boundary",
  );
  assert(
    findTocIndex(
      {
        sections: [{ href: "section.xhtml" }],
        toc: [
          { href: "section.xhtml", label: "one" },
          { href: "section.xhtml#two", label: "two" },
        ],
      },
      0,
      -1,
      75,
      (fragment) => (fragment === "two" ? 50 : null),
    ) === 1,
    "sample-boundary",
  );

  return Object.freeze({
    bindControls,
    dispose() { disposed = true; },
    current,
    currentPercent,
    goTo: (value) => run(() => goTo(value), "navigate"),
    goToSource: (sectionId, source) => run(() => goToSource(sectionId, source), "source"),
    goToProgress: (ratio) => Number.isFinite(ratio)
      ? run(() => goToProgress(Math.max(0, Math.min(1, ratio))), "navigate")
      : Promise.resolve(false),
    goToHref: (value) => run(() => goToHref(value), "navigate"),
    goToToc: (index) => run(() => goToToc(index), "navigate"),
    idle: () => pending,
    next: () => run(nextPage, "forward"),
    previous: () => run(previousPage, "navigate"),
    refreshSystemTheme: () => run(refreshSystemTheme, null, () => preferences.snapshot().application.theme === "system"),
    resetPreferences: (scope) => run(() => resetPreferences(scope)),
    resize: (offset, expectedSectionIndex, expectedPageIndex, expectedScrollTop) =>
      run(() =>
        resizeViewport(offset, expectedSectionIndex, expectedPageIndex, expectedScrollTop),
        null,
        canResizeViewport,
      ),
    resizeFromViewport: () =>
      run(() => resizeViewport(), null, () => canResizeViewport() && !pagination.isViewportLayoutCurrent()),
    setFontSize: (value) => run(() => setFontSize(value)),
    setPreferences: (scope, patch) => run(() => setPreferences(scope, patch)),
    snapshot,
  });
}
