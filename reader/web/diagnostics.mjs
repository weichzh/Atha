const BENCHMARK_SAMPLES = 10;
const IMAGE_LOAD_COUNT_MAX = 10_000;

function imageLoadCount(value) {
  return Math.min(Math.max(Math.trunc(value) || 0, 0), IMAGE_LOAD_COUNT_MAX);
}

function imageLoadTerminalMessage(resources) {
  const visible = resources.visibleLoad;
  const passes = Math.min(visible.passes, 4);
  const fields = [
    "image-load",
    passes,
    imageLoadCount(resources.currentPending),
    imageLoadCount(resources.currentOrNextPending),
    visible.generationChanged ? 1 : 0,
  ];
  for (let index = 0; index < 4; index += 1) {
    const batch = index < passes ? visible.batches[index] : null;
    const selected = imageLoadCount(batch?.selected);
    const success = Math.min(imageLoadCount(batch?.success), selected);
    const failure = Math.min(imageLoadCount(batch?.failure), selected - success);
    fields.push(selected, success, failure, batch?.layoutChanged ? 1 : 0);
  }
  return fields.join("|");
}

export function createDiagnostics({
  params,
  content,
  pagination,
  session,
  locator,
  navigation,
  preferences,
  interaction,
  readerState,
  readingStatistics,
  bookmarks,
  search,
  annotations,
  reader,
  renderCachedSource,
  emit,
  assert,
}) {
  let verifiedSections = [];
  let verifiedHeadings = [];
  let releasedSections = 0;
  let navigationEvidence = {};
  let preferencesEvidence = {};
  let stateEvidence = {};
  let bookmarkEvidence = {};
  let searchEvidence = {};
  let annotationEvidence = {};
  assert(
    imageLoadTerminalMessage({
      currentPending: 2,
      currentOrNextPending: 3,
      visibleLoad: {
        passes: 2,
        generationChanged: true,
        batches: [
          { selected: 4, success: 3, failure: 1, layoutChanged: true },
          { selected: 2, success: 1, failure: 0, layoutChanged: false },
        ],
      },
    }) === "image-load|2|2|3|1|4|3|1|1|2|1|0|0|0|0|0|0|0|0|0|0",
    "image-load",
  );

  function heading() {
    return content.book.querySelector("h1, h2, h3")?.textContent.trim() || null;
  }

  async function securityProbe() {
    const probeUrl = params.get("probe");
    assert(probeUrl, "network-block");
    let violations = 0;
    const onViolation = () => {
      violations += 1;
    };
    document.addEventListener("securitypolicyviolation", onViolation);
    const probe = new Image();
    probe.src = probeUrl;
    document.body.append(probe);
    await new Promise((resolve) => setTimeout(resolve, 150));
    probe.remove();
    document.removeEventListener("securitypolicyviolation", onViolation);
    assert(violations > 0, "network-block");
  }

  function recordFirstStable(started) {
    if (params.get("benchmark") === "hot") return;
    const state = pagination.snapshot();
    emit(
      `metric|first_stable|1|${(performance.now() - started).toFixed(3)}|${state.fontSize}|${state.pages}|${reader.clientWidth}|${reader.clientHeight}`,
    );
  }

  function independentLastContentPage() {
    const savedTransform = content.book.style.transform;
    content.book.style.transform = "none";
    const style = getComputedStyle(content.book);
    const viewport = reader.getBoundingClientRect();
    const scale = viewport.width / reader.clientWidth;
    const step = (parseFloat(style.width) + parseFloat(style.columnGap)) * scale;
    const left = content.book.getBoundingClientRect().left;
    let right = left;
    const walker = document.createTreeWalker(content.book, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      for (const rect of range.getClientRects()) {
        if (rect.width && rect.height) right = Math.max(right, rect.right);
      }
    }
    for (const element of content.book.querySelectorAll("img, table, figure")) {
      const rect = element.getBoundingClientRect();
      if (rect.width && rect.height) right = Math.max(right, rect.right);
    }
    content.book.style.transform = savedTransform;
    return Math.max(0, Math.floor((right - left - 0.5) / step));
  }

  async function verifyEmptyTailColumns() {
    if (reader.dataset.readingMode === "scroll") return;
    const anchor = pagination.captureOffset();
    const probes = [document.createElement("div"), document.createElement("div")];
    for (const probe of probes) {
      probe.dataset.emptyColumnProbe = "true";
      probe.style.setProperty("height", "1px", "important");
      probe.style.setProperty("break-before", "column", "important");
      probe.style.setProperty("break-after", "column", "important");
      probe.style.setProperty("visibility", "hidden", "important");
    }
    content.book.append(...probes);
    let evidence;
    try {
      await pagination.resizeViewport(anchor);
      const style = getComputedStyle(content.book);
      const step = parseFloat(style.width) + parseFloat(style.columnGap);
      const scrollPages = Math.max(
        1,
        Math.round((content.book.scrollWidth + parseFloat(style.columnGap)) / step),
      );
      const expectedPage = independentLastContentPage();
      evidence = Object.freeze({
        scrollPages,
        expectedPages: expectedPage + 1,
        pages: pagination.snapshot().pages,
      });
      assert(scrollPages > evidence.expectedPages, "sample-boundary");
      assert(evidence.pages === evidence.expectedPages, "sample-boundary");
    } finally {
      for (const probe of probes) probe.remove();
      await pagination.resizeViewport(anchor);
    }
    return evidence;
  }

  function verifyPendingFormulaPlaceholder() {
    const probe = document.createElement("img");
    probe.className = "math-display atha-resource-pending";
    probe.alt = "x".repeat(512);
    probe.width = 24;
    probe.height = 12;
    content.book.append(probe);
    try {
      const style = getComputedStyle(probe);
      assert(
        style.fontSize === "0px" &&
          style.lineHeight === "0px" &&
          parseFloat(style.marginTop) > 0,
        "formula-selectors",
      );
    } finally {
      probe.remove();
    }
  }

  function verifyStableRevealAndListInset() {
    const root = document.documentElement;
    const previousState = root.dataset.sessionState;
    root.dataset.sessionState = "content-loaded";
    try {
      assert(
        getComputedStyle(reader.querySelector(".page")).visibility === "hidden",
        "unstable-layout",
      );
    } finally {
      root.dataset.sessionState = previousState;
    }

    const list = document.createElement("ol");
    list.style.fontSize = "40px";
    list.append(document.createElement("li"));
    content.book.append(list);
    try {
      assert(parseFloat(getComputedStyle(list).paddingInlineStart) >= 62, "layout-cut");
    } finally {
      list.remove();
    }
  }

  async function verifyNavigation() {
    const description = session.describe();
    const first = navigation.current();
    const serialized = locator.serialize(description, first);
    const parsed = locator.parse(description, serialized);
    assert(locator.compare(description, first, parsed) === 0, "sample-boundary");
    const ranged = locator.range(description, first.start, {
      section: first.start.section,
      offset: first.start.offset + 1,
    });
    assert(locator.compare(description, first, ranged) < 0, "sample-boundary");

    if (pagination.snapshot().pages > 1) await navigation.next();
    const reflowAnchor = navigation.current();
    const anchorAt40 = await navigation.setFontSize(40);
    assert(anchorAt40.start.offset === reflowAnchor.start.offset, "sample-boundary");
    assert(pagination.isOffsetVisible(anchorAt40.start.offset), "sample-boundary");
    await navigation.setFontSize(16);
    assert(pagination.isOffsetVisible(reflowAnchor.start.offset), "sample-boundary");
    await navigation.setFontSize(19);
    assert(pagination.isOffsetVisible(reflowAnchor.start.offset), "sample-boundary");

    let tocSection = null;
    let previousSection = null;
    let nextSection = null;
    if (description.toc.length > 1) {
      await navigation.goToToc(1);
      assert(navigation.snapshot().tocIndex === 1, "sample-boundary");
      tocSection = session.snapshot().currentSection;
      await pagination.show(0);
      await navigation.previous();
      previousSection = session.snapshot().currentSection;
      const previousPage = pagination.snapshot();
      assert(
        previousPage.page === previousPage.pages - 1 &&
          previousPage.page === pagination.contentPageCount() - 1,
        "sample-boundary",
      );
      await navigation.next();
      nextSection = session.snapshot().currentSection;
      const queued = await Promise.all([navigation.goToToc(1), navigation.goToToc(0)]);
      assert(queued.every(Boolean), "sample-boundary");
      assert(session.snapshot().currentSection === description.sections[0].id, "sample-boundary");
    }

    const invalidEnd = { ...ranged, end: { ...ranged.end, offset: 2147483647 } };
    assert(!(await navigation.goTo(invalidEnd)), "sample-boundary");
    assert(navigation.snapshot().lastFallback === "locator-offset", "sample-boundary");

    const invalid = JSON.parse(serialized);
    invalid.contentVersion = description.contentVersion === null ? "b".repeat(64) : null;
    assert(!(await navigation.goTo(JSON.stringify(invalid))), "sample-boundary");
    assert(navigation.snapshot().lastFallback === "locator-version", "sample-boundary");
    await navigation.goTo(serialized);
    await pagination.show(0);

    navigationEvidence = {
      locatorRoundTrip: true,
      rangeCompared: true,
      rangeBoundsChecked: true,
      reflowRestored: true,
      navigationSerialized: true,
      tocSection,
      previousSection,
      nextSection,
      fallback: "locator-version",
    };
  }

  async function verifyPreferences() {
    const initial = preferences.snapshot();
    const migrated = preferences.restore({
      application: {
        ...initial.application,
        marginTopPx: 80,
        marginRightPx: 24,
        marginBottomPx: 96,
        marginLeftPx: 40,
      },
      book: initial.book,
    });
    assert(
      ["marginTopPx", "marginRightPx", "marginBottomPx", "marginLeftPx"].every(
        (key) => !Object.hasOwn(migrated.application, key),
      ),
      "sample-boundary",
    );
    const legacyCss = ".book { --atha-legacy-style-probe: applied; }";
    const migratedBook = preferences.restore({
      application: initial.application,
      book: {
        sourceStyles: true,
        userStylesEnabled: true,
        userStylesheet: legacyCss,
      },
    });
    assert(
      migratedBook.book.styleModules.length === 1 &&
        migratedBook.book.styleModules[0].id === "legacy-user-css" &&
        migratedBook.book.styleModules[0].css === legacyCss,
      "sample-boundary",
    );
    const legacyUnicodeCss = `/*${"汉".repeat(12000)}*/`;
    const migratedUnicodeBook = preferences.restore({
      application: initial.application,
      book: {
        sourceStyles: true,
        userStylesEnabled: true,
        userStylesheet: legacyUnicodeCss,
      },
    });
    assert(
      migratedUnicodeBook.book.styleModules[0].enabled &&
        migratedUnicodeBook.book.styleModules[0].css === legacyUnicodeCss,
      "sample-boundary",
    );
    const oversizedLegacyCss = `/*${"汉".repeat(22000)}*/`;
    const migratedOversizedBook = preferences.restore({
      application: initial.application,
      book: {
        sourceStyles: true,
        userStylesEnabled: true,
        userStylesheet: oversizedLegacyCss,
      },
    });
    assert(
      !migratedOversizedBook.book.styleModules[0].enabled &&
        migratedOversizedBook.book.styleModules[0].css === oversizedLegacyCss,
      "sample-boundary",
    );
    preferences.restore(initial);
    if (pagination.snapshot().pages > 1) await navigation.next();
    const initialStyles = content.styleInputs();
    const compactAnchor = await navigation.setPreferences("application", {
      theme: "dark",
      brightness: 80,
      fontSize: 16,
      fontFamily: "serif",
      density: "compact",
    });
    assert(pagination.isOffsetVisible(compactAnchor.start.offset), "sample-boundary");
    assert(document.documentElement.dataset.theme === "dark", "sample-boundary");
    assert(
      document.documentElement.style.getPropertyValue("--reader-brightness") === "0.8",
      "sample-boundary",
    );
    assert(content.book.dataset.fontFamily === "serif", "sample-boundary");
    const compactStyle = getComputedStyle(content.book);
    assert(compactStyle.fontFamily.includes("Georgia"), "sample-boundary");
    assert(
      Math.abs(
        parseFloat(compactStyle.lineHeight) -
          Number(reader.dataset.fontPixels) * LINE_HEIGHT_RATIOS.compact,
      ) < 0.1,
      "sample-boundary",
    );
    const formula = content.book.querySelector("img.math-inline, img.math-display");
    const ordinary = content.book.querySelector("img:not(.math-inline):not(.math-display)");
    if (formula) assert(getComputedStyle(formula).filter !== "none", "sample-boundary");
    if (ordinary) assert(getComputedStyle(ordinary).filter === "none", "sample-boundary");
    assert(pagination.countCutRects(true) === 0, "layout-cut");

    await navigation.setPreferences("application", {
      theme: "light",
      fontSize: 40,
      fontFamily: "sans",
      density: "comfortable",
    });
    assert(pagination.isOffsetVisible(compactAnchor.start.offset), "sample-boundary");
    assert(document.documentElement.dataset.theme === "light", "sample-boundary");
    assert(content.book.dataset.fontFamily === "sans", "sample-boundary");
    const comfortableStyle = getComputedStyle(content.book);
    assert(comfortableStyle.fontFamily.includes("Microsoft YaHei"), "sample-boundary");
    assert(
      Math.abs(
        parseFloat(comfortableStyle.lineHeight) -
          Number(reader.dataset.fontPixels) * LINE_HEIGHT_RATIOS.comfortable,
      ) < 0.1,
      "sample-boundary",
    );
    if (formula) assert(getComputedStyle(formula).filter === "none", "sample-boundary");
    if (ordinary) assert(getComputedStyle(ordinary).filter === "none", "sample-boundary");
    assert(pagination.countCutRects(true) === 0, "layout-cut");

    await navigation.setPreferences("book", { sourceStyles: false });
    assert(pagination.isOffsetVisible(compactAnchor.start.offset), "sample-boundary");
    assert(!content.styleSnapshot().bookStyleApplied, "sample-boundary");
    const userCss = ".book { --atha-user-style-probe: applied; }";
    const module = {
      id: "diagnostic-module",
      name: "Diagnostic",
      group: "Gate",
      enabled: true,
      css: userCss,
    };
    await navigation.setPreferences("book", {
      pageMargin: "wide",
      paragraphIndent: "two",
      paragraphSpacing: "comfortable",
      styleModules: [module],
    });
    assert(content.styleSnapshot().userStyleApplied, "sample-boundary");
    assert(
      getComputedStyle(content.book).getPropertyValue("--atha-user-style-probe").trim() === "applied" &&
        reader.style.getPropertyValue("--page-left-margin") === `${readerPixels(48)}px`,
      "sample-boundary",
    );
    await navigation.setPreferences("book", { userStylesEnabled: false });
    assert(!content.styleInputs().userStylesheet.includes(userCss), "sample-boundary");
    assert(
      !getComputedStyle(content.book).getPropertyValue("--atha-user-style-probe"),
      "sample-boundary",
    );
    await navigation.setPreferences("book", { userStylesEnabled: true });
    assert(content.styleSnapshot().userStyleApplied, "sample-boundary");
    assert(
      getComputedStyle(content.book).getPropertyValue("--atha-user-style-probe").trim() === "applied",
      "sample-boundary",
    );

    let unsafeRejected = false;
    try {
      await navigation.setPreferences("book", {
        styleModules: [
          { ...module, css: ".book { background: url(https://example.com/x); }" },
        ],
      });
    } catch (error) {
      unsafeRejected = error instanceof Error && error.message === "css-subresource";
    }
    assert(unsafeRejected, "sample-boundary");
    assert(preferences.snapshot().book.styleModules[0].css === userCss, "sample-boundary");

    const styleBenchmark = preferences.benchmarkStyleModules();
    assert(
      styleBenchmark.modules === 32 &&
        styleBenchmark.bytes <= 65536 &&
        styleBenchmark.p95Ms < 50,
      "style-module-performance",
    );

    await navigation.resetPreferences("book");
    assert(sameReaderInputs(content.styleInputs(), initialStyles), "sample-boundary");
    await navigation.resetPreferences("application");
    const restored = preferences.snapshot();
    assert(
      restored.application.theme === "system" &&
        restored.application.brightness === 100 &&
        restored.application.fontSize === 19 &&
        restored.application.fontFamily === "book" &&
        restored.application.density === "standard" &&
        restored.book.readingMode === "paged" &&
        restored.book.paragraphIndent === "none" &&
        !document.documentElement.dataset.theme &&
        document.documentElement.style.getPropertyValue("--reader-brightness") === "1" &&
        !content.book.dataset.fontFamily,
      "sample-boundary",
    );
    preferencesEvidence = {
      scopesSeparated: true,
      locatorRestored: true,
      sourceStylesToggled: true,
      userStylesApplied: true,
      userStylesToggled: true,
      unsafeStylesRejected: true,
      legacyMarginsDropped: true,
      legacyCssMigrated: true,
      moduleRollback: true,
      styleBenchmark,
    };
  }

  async function verifySections() {
    const initial = session.snapshot();
    assert(initial.state === "layout-stable" && initial.sections > 0, "sample-boundary");
    verifiedSections = [initial.currentSection];
    verifiedHeadings = [heading()];
    releasedSections = 0;
    for (let index = 1; index < Math.min(initial.sections, 3); index += 1) {
      const previousNodes = [...content.book.childNodes];
      await session.open(index);
      const current = session.snapshot();
      assert(current.state === "layout-stable" && current.currentIndex === index, "sample-boundary");
      assert(
        previousNodes.length > 0 && previousNodes.every((node) => !node.isConnected),
        "sample-boundary",
      );
      verifiedSections.push(current.currentSection);
      verifiedHeadings.push(heading());
      releasedSections += 1;
    }
    session.close();
    assert(
      session.snapshot().state === "closed" && content.book.childNodes.length === 0,
      "sample-boundary",
    );
    await session.open(0);
  }

  async function verifyImport() {
    await verifySections();
    const description = session.describe();
    const controlledCbzSection = () => {
      const current = session.snapshot();
      return (
        content.book.classList.contains("atha-cbz-section") &&
        /^\.atha-cbz\/page-\d{4}\.xhtml$/u.test(
          description.sections[current.currentIndex]?.href || "",
        )
      );
    };
    const verifyCbzImage = async () => {
      const image = content.book.querySelector("main.atha-cbz-page > img");
      assert(image, "image-load");
      const response = await fetch(image.src);
      const contentType = response.headers.get("content-type");
      await response.arrayBuffer();
      assert(response.ok && contentType === "image/png", "image-load");
    };
    if (controlledCbzSection()) {
      assert(description.sections.length === 4, "sample-boundary");
      await verifyCbzImage();
      for (let index = 1; index < description.sections.length; index += 1) {
        assert(await navigation.next(), "sample-boundary");
        assert(session.snapshot().currentIndex === index && controlledCbzSection(), "sample-boundary");
        if (index === 2) {
          assert(
            content.book.querySelector(
              ".atha-cbz-page-error[role='img'][aria-label='图片无法显示']",
            ),
            "image-load",
          );
        } else {
          await verifyCbzImage();
        }
      }
    }
    await securityProbe();
  }

  async function verify() {
    verifyPendingFormulaPlaceholder();
    verifyStableRevealAndListInset();
    await verifySections();
    await verifyNavigation();
    await verifyPreferences();
    stateEvidence = await readerState.verify();
    bookmarkEvidence = await bookmarks.verify();
    searchEvidence = await search.verify();
    annotationEvidence = await annotations.verify();
    await pagination.verifySizes();
    pagination.verifyFormulaLayout();
    const bounds = reader.getBoundingClientRect();
    const viewport = reader.closest(".reader-frame").getBoundingClientRect();
    for (const edge of ["top", "left", "right", "bottom"]) {
      assert(Math.abs(bounds[edge] - viewport[edge]) <= 1, "layout-cut");
    }
    assert(
      Math.abs(reader.clientWidth - Math.round(viewport.width * devicePixelRatio)) <= 1 &&
        Math.abs(reader.clientHeight - Math.round(innerHeight * devicePixelRatio)) <= 1,
      "layout-cut",
    );
    assert(independentLastContentPage() + 1 === pagination.snapshot().pages, "sample-boundary");
    await securityProbe();
  }

  async function benchmark() {
    await content.warmRemaining();
    await pagination.resizeViewport(pagination.captureOffset());
    for (let sample = 1; sample <= BENCHMARK_SAMPLES; sample += 1) {
      const started = performance.now();
      await renderCachedSource();
      const state = pagination.snapshot();
      emit(
        `metric|hot_open|${sample}|${(performance.now() - started).toFixed(3)}|${state.fontSize}|${state.pages}|${reader.clientWidth}|${reader.clientHeight}`,
      );
    }

    assert(pagination.snapshot().pages > 1, "layout-cut");
    for (let sample = 1; sample <= BENCHMARK_SAMPLES; sample += 1) {
      const started = performance.now();
      await pagination.show(sample % 2);
      const state = pagination.snapshot();
      emit(
        `metric|page_turn|${sample}|${(performance.now() - started).toFixed(3)}|${state.fontSize}|${state.pages}|${reader.clientWidth}|${reader.clientHeight}`,
      );
      assert(pagination.countCutRects() === 0, "layout-cut");
    }

    for (let sample = 1; sample <= BENCHMARK_SAMPLES; sample += 1) {
      const started = performance.now();
      await pagination.setFontSize(sample % 2 ? 40 : 16);
      const state = pagination.snapshot();
      emit(
        `metric|font_reflow|${sample}|${(performance.now() - started).toFixed(3)}|${state.fontSize}|${state.pages}|${reader.clientWidth}|${reader.clientHeight}`,
      );
    }
    await pagination.setFontSize(19);
  }

  function visualSnapshot() {
    const book = content.book;
    const formulas = [...book.querySelectorAll("img.math-inline, img.math-display")];
    const ordinary = [...book.querySelectorAll("img:not(.math-inline):not(.math-display)")];
    const standaloneFormulas = formulas.filter((image) => !image.closest("a[href]"));
    const standaloneOrdinary = ordinary.filter((image) => !image.closest("a[href]"));
    const ordinaryPngCount = ordinary.filter((image) =>
      new URL(image.src).pathname.toLowerCase().endsWith(".png"),
    ).length;
    return {
      status: document.documentElement.dataset.status || null,
      error: document.documentElement.dataset.error || null,
      dark: matchMedia("(prefers-color-scheme: dark)").matches,
      pages: pagination.snapshot().pages,
      fontSize: pagination.snapshot().fontSize,
      fontPixels: getComputedStyle(book).fontSize,
      readingMode: reader.dataset.readingMode,
      columnCount: getComputedStyle(book).columnCount,
      scrollable: reader.scrollHeight > reader.clientHeight,
      formulaCount: formulas.length,
      ordinaryCount: ordinary.length,
      standaloneFormulaCount: standaloneFormulas.length,
      standaloneOrdinaryCount: standaloneOrdinary.length,
      ordinaryPngCount,
      tableCount: book.querySelectorAll("table").length,
      codeBlockCount: book.querySelectorAll("pre").length,
      structuredLinkCount: book.querySelectorAll("table a[href], pre a[href]").length,
      foreground: getComputedStyle(book).color,
      background: getComputedStyle(reader).backgroundColor,
      formulaFilters: [...new Set(formulas.map((image) => getComputedStyle(image).filter))],
      ordinaryFilters: [...new Set(ordinary.map((image) => getComputedStyle(image).filter))],
      session: {
        ...session.snapshot(),
        verifiedSections: [...verifiedSections],
        verifiedHeadings: [...verifiedHeadings],
        releasedSections,
      },
      navigation: { ...navigation.snapshot(), ...navigationEvidence },
      interaction: interaction.snapshot(),
      preferences: {
        ...preferences.snapshot(),
        ...preferencesEvidence,
        styles: content.styleSnapshot(),
      },
      resources: content.resourceSnapshot(),
      readerState: { ...readerState.snapshot(), ...stateEvidence },
      readingStatistics: readingStatistics.snapshot(),
      bookmarks: { items: bookmarks.snapshot(), ...bookmarkEvidence },
      search: { ...search.snapshot(), ...searchEvidence },
      annotations: { ...annotations.snapshot(), ...annotationEvidence },
    };
  }

  function gesturePageState() {
    const page = pagination.snapshot();
    return Object.freeze({
      section: session.snapshot().currentIndex,
      page: page.page,
      pages: page.pages,
    });
  }

  async function openGestureSection(href, warm = true) {
    const description = session.describe();
    const sectionIndex = description.sections.findIndex((section) => section.href === href);
    assert(sectionIndex >= 0, "sample-boundary");
    await navigation.goTo(locator.point(description, description.sections[sectionIndex].id, 0));
    let formulas = [...content.book.querySelectorAll("img.math-inline, img.math-display")];
    if (warm) {
      await content.warmRemaining();
      const deadline = performance.now() + 10_000;
      while (
        formulas.some((image) => !image.complete || image.naturalWidth <= 0) &&
        performance.now() < deadline
      ) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await navigation.resize();
    }
    await pagination.nextFrame();
    formulas = [...content.book.querySelectorAll("img.math-inline, img.math-display")];
    const style = getComputedStyle(content.book);
    const step = parseFloat(style.width) + parseFloat(style.columnGap);
    return Object.freeze({
      section: sectionIndex,
      formulas: formulas.length,
      settledFormulas: formulas.filter((image) => image.complete && image.naturalWidth > 0).length,
      pages: pagination.snapshot().pages,
      nativePagedScroll: pagination.snapshot().nativePagedScroll,
      contentPages: independentLastContentPage() + 1,
      scrollPages: Math.max(
        1,
        Math.round((content.book.scrollWidth + parseFloat(style.columnGap)) / step),
      ),
    });
  }

  async function previousBoundaryProbe() {
    const emptyTail = await verifyEmptyTailColumns();
    const before = gesturePageState();
    await pagination.show(0);
    const moved = await navigation.previous();
    const after = gesturePageState();
    return Object.freeze({
      moved,
      sectionDelta: after.section - before.section,
      page: after.page,
      pages: after.pages,
      lastContentPage: independentLastContentPage(),
      emptyTail,
    });
  }

  async function scrollResourceProbe() {
    const origin = navigation.current();
    let evidence = Object.freeze({ candidate: false });
    try {
      await navigation.setPreferences("book", { readingMode: "scroll" });
      const viewport = reader.getBoundingClientRect();
      const target = [...content.book.querySelectorAll("img.atha-resource-pending")].find(
        (image) => image.getBoundingClientRect().top > viewport.bottom + 1,
      );
      if (!target) return evidence;
      const pendingBefore = content.resourceSnapshot().pending;
      const targetRect = target.getBoundingClientRect();
      reader.scrollTop += targetRect.top - viewport.top - 8;
      reader.dispatchEvent(new Event("scroll"));
      const offsetBefore = navigation.current().start.offset;
      const deadline = performance.now() + 10_000;
      while (
        (target.classList.contains("atha-resource-pending") ||
          !target.complete ||
          target.naturalWidth <= 0) &&
        performance.now() < deadline
      ) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
      await navigation.idle();
      await pagination.nextFrame();
      const settledOffset = navigation.current().start.offset;
      await navigation.resize();
      evidence = Object.freeze({
        candidate: true,
        loaded:
          !target.classList.contains("atha-resource-pending") &&
          target.complete &&
          target.naturalWidth > 0,
        pendingBefore,
        pendingAfter: content.resourceSnapshot().pending,
        offsetPreserved: settledOffset === offsetBefore,
        relayoutPreserved:
          navigation.current().start.offset === settledOffset &&
          pagination.isOffsetVisible(settledOffset),
      });
      return evidence;
    } finally {
      await navigation.setPreferences("book", { readingMode: "paged" });
      await navigation.goTo(origin);
    }
  }

  function verifyHostPolicy() {
    if (!window.__TAURI_INTERNALS__) return;
    const policy = document.permissionsPolicy?.allowsFeature
      ? document.permissionsPolicy
      : document.featurePolicy;
    if (!policy?.allowsFeature) return;
    assert(
      ["camera", "display-capture", "geolocation", "microphone"].every(
        (feature) => !policy.allowsFeature(feature),
      ),
      "permission-policy",
    );
  }

  function complete(fullLayout = false) {
    verifyHostPolicy();
    const book = content.book;
    const state = pagination.snapshot();
    const resources = content.resourceSnapshot();
    if (resources.currentOrNextPending !== 0) emit(imageLoadTerminalMessage(resources));
    assert(resources.currentOrNextPending === 0, "image-load");
    const inline = book.querySelectorAll("img.math-inline").length;
    const display = book.querySelectorAll("img.math-display").length;
    const cuts = pagination.countCutRects(!fullLayout);
    document.documentElement.dataset.status = "pass";
    document.documentElement.dataset.pages = String(state.pages);
    document.documentElement.dataset.inlineFormulas = String(inline);
    document.documentElement.dataset.displayFormulas = String(display);
    document.documentElement.dataset.cuts = String(cuts);
    document.documentElement.dataset.pendingResources = String(resources.pending);
    emit(`ready|${state.pages}|${inline}|${display}|${cuts}`);
  }

  if (
    params.has("verify") ||
    params.has("gesture-probe") ||
    params.has("search-probe") ||
    params.has("statistics-probe")
  ) {
    Object.defineProperty(globalThis, "__athaReaderDiagnostics", {
      value: Object.freeze({
        next: navigation.next,
        previous: navigation.previous,
        goTo: navigation.goTo,
        search: search.search,
        openGestureSection,
        previousBoundaryProbe,
        scrollResourceProbe,
        readingStatisticsBenchmark: readingStatistics.benchmark,
        snapshot: visualSnapshot,
      }),
      configurable: false,
      writable: false,
    });
  }

  return Object.freeze({ benchmark, complete, recordFirstStable, verify, verifyImport });
}
