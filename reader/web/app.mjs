const params = new URLSearchParams(location.search);
const root = document.documentElement;
const reader = document.querySelector(".reader");
const frame = document.querySelector(".reader-frame");
const sessionStages = {
  opening: "opening",
  "content-loaded": "content-loaded",
  "layout-stable": "layout-stable",
};

if (params.has("verify") || params.has("gesture-probe")) {
  const runtimeErrors = [];
  window.addEventListener("error", (event) => runtimeErrors.push(String(event.error?.message || event.message)));
  window.addEventListener("unhandledrejection", (event) =>
    runtimeErrors.push(String(event.reason instanceof Error ? event.reason.message : event.reason)),
  );
  const consoleError = console.error.bind(console);
  console.error = (...values) => {
    runtimeErrors.push(values.map(String).join(" "));
    consoleError(...values);
  };
  Object.defineProperty(globalThis, "__athaReaderRuntimeErrors", { value: runtimeErrors });
}

function emit(message) {
  const bridge = window.athaReaderIpc || window.ipc;
  if (bridge?.postMessage) bridge.postMessage(message);
}

function showReaderFailure(code, operationStage = null) {
  root.dataset.status = "fail";
  root.dataset.error = code;
  frame.setAttribute("aria-busy", "false");
  const stage = operationStage ? "layout" : sessionStages[root.dataset.sessionState] || "initialization";
  emit(`error|${code}|${stage}`);
  console.error(`Atha reader failed: ${code}`);
}

function fail(code, operationStage = null) {
  showReaderFailure(code, operationStage);
  throw new Error(code);
}

function assert(condition, code, operationStage = null) {
  if (!condition) fail(code, operationStage);
}

function durableStorage() {
  if (params.has("verify") && !params.has("persist")) return null;
  try {
    return localStorage;
  } catch {
    return null;
  }
}

let navigation;
const content = createContent({
  host: document.querySelector("#book-host"),
  reader,
  themeStyleSource: document.querySelector("#reader-theme-source"),
  readerStyleSource: document.querySelector("#reader-style-source"),
  onLateLayout: ({ offset, pageIndex, scrollTop }) => {
    if (!navigation) return;
    const sectionIndex = session.snapshot().currentIndex;
    void navigation.resize(offset, sectionIndex, pageIndex, scrollTop).catch(() => undefined);
  },
  fail,
});
const preferences = createPreferences({ root, reader, content, assert });
const pagination = createPagination({
  book: content.book,
  reader,
  page: document.querySelector("#page"),
  onLayout: content.invalidateImageGeometry,
  onPageShown: (includeNextPage, beforeLayoutChange) =>
    content.loadVisible(includeNextPage, beforeLayoutChange),
  assert,
  fail,
});

let readingStatistics;
let readingRevealed = false;
async function renderCachedSource() {
  await content.renderCached();
  for (const element of content.book.querySelectorAll('img[role="button"], table[tabindex], pre[tabindex]')) {
    if (element.localName === "img") {
      element.removeAttribute("role");
      element.removeAttribute("tabindex");
    }
    element.removeAttribute("aria-label");
  }
  for (const anchor of content.book.querySelectorAll("a[href]")) {
    if (content.describeLink(anchor.getAttribute("href")).kind === "external") {
      anchor.removeAttribute("href");
    }
  }
  await pagination.renderFromStart();
}

async function warmForVerification() {
  await content.warmRemaining();
  await pagination.resizeViewport(pagination.captureOffset());
}

const session = createReadingSession({
  localPreview: false,
  acceptsVersion: null,
  params,
  content,
  render: renderCachedSource,
  onState(state) {
    document.documentElement.dataset.sessionState = state;
    frame.setAttribute("aria-busy", String(!readingRevealed || state !== "layout-stable"));
    readingStatistics?.setStable(readingRevealed && state === "layout-stable");
  },
  assert,
  fail,
});

const locator = createLocator({ assert });
let readerState;
const keyPrefix = params.has("state-probe") ? "atha.reader.probe" : "atha.reader";
const bookKey = params.get("state");
const productReading = ![
  "verify",
  "verify-import",
  "state-probe",
  "gesture-probe",
  "style-module-probe",
  "benchmark",
].some((flag) => params.has(flag));
navigation = createNavigation({
  session,
  pagination,
  locator,
  preferences,
  onFallback(reason) {
    document.documentElement.dataset.locatorFallback = reason;
  },
  onPreferences: (scope) => readerState?.savePreferences(scope),
  onStable(advancesReading, reachedEnd, observedAt) {
    readerState?.scheduleProgress(advancesReading, reachedEnd, observedAt);
    readingStatistics?.activity();
  },
  assert,
});
readerState = createReaderState({
  storage: durableStorage(),
  keyPrefix,
  bookKey,
  session,
  navigation,
  pagination,
  preferences,
  locator,
  assert,
  recordShelfReading: productReading,
});
window.__athaFlushOnExit = () => readerState.flushOnExit();
const annotationStore = createAnnotationStore({
  storage: durableStorage(),
  requireDurable: !params.has("verify") || params.has("persist"),
  keyPrefix,
  bookKey,
  locator,
});
const annotations = createAnnotations({ store: annotationStore, content, session, locator, assert });
const interaction = createInteraction({
  reader,
  content,
  navigation,
  pagination,
  onCenter: () => reader.focus({ preventScroll: true }),
  assert,
  fail,
});

function protectSelection(event) {
  if (content.selectionRange()) event.stopPropagation();
}

function protectStructuredContent(event) {
  if (event.target.closest(".atha-structured-overflow")) event.stopImmediatePropagation();
}

function followBookLink(event) {
  const anchor = event.target.closest("a[href]");
  if (!anchor) return;
  event.preventDefault();
  if (event.type !== "click") return;
  const link = content.describeLink(anchor.getAttribute("href"));
  if (link.kind === "internal") {
    void navigation.goToHref(link.href).catch(() => showReaderFailure("section-load"));
  }
}

async function start() {
  await content.initialize();
  pagination.initialize();
  const firstStableStarted = performance.now();
  await session.open();
  readingStatistics = createReadingStatistics({
    storage: durableStorage(),
    keyPrefix,
    contentVersion: session.describe().contentVersion,
  });
  const cleanups = [readingStatistics.bind()];
  window.addEventListener("pagehide", (event) => {
    if (event.persisted !== false) return;
    navigation.dispose();
    readerState.flushOnExit();
    readingStatistics.flush();
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  });
  const bookmarks = createBookmarks({
    state: readerState,
    navigation,
    pagination,
    session,
    locator,
    assert,
  });
  const search = createSearch({ session, navigation, locator, parseSafeXhtml, assert, emit });
  const diagnostics = createDiagnostics({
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
  });
  cleanups.push(navigation.bindControls());
  cleanups.push(pagination.bindResize(() => navigation.resizeFromViewport()));
  await annotationStore.restore();
  await readerState.restore();
  cleanups.push(preferences.bind({ onRefreshSystemTheme: () => navigation.refreshSystemTheme().catch(fail) }));
  cleanups.push(readerState.bind());
  content.book.addEventListener("click", followBookLink);
  content.book.addEventListener("auxclick", followBookLink);
  document.addEventListener("keydown", protectSelection, true);
  reader.addEventListener("wheel", protectSelection, { capture: true, passive: true });
  content.book.addEventListener("pointerdown", protectStructuredContent);
  content.book.addEventListener("keydown", protectStructuredContent);
  content.book.addEventListener("wheel", protectStructuredContent, { passive: true });
  cleanups.push(interaction.bind());
  root.setAttribute("data-reader-ready", "");
  frame.setAttribute("aria-busy", "false");
  readingRevealed = true;
  readingStatistics.setStable(true);
  if (productReading) {
    const activate = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", activate);
      readerState.activateShelfReading();
    };
    if (document.visibilityState === "visible") activate();
    else document.addEventListener("visibilitychange", activate);
  }
  diagnostics.recordFirstStable(firstStableStarted);

  const stateProbe = params.get("state-probe");
  const benchmarkMode = params.get("benchmark");
  let fullLayoutCheck = false;
  if (stateProbe) {
    await readerState.verifyPersistence(stateProbe);
    await annotations.verifyPersistence(stateProbe);
    await warmForVerification();
    fullLayoutCheck = true;
  }
  else if (params.has("verify-import")) {
    await diagnostics.verifyImport();
    await warmForVerification();
    fullLayoutCheck = true;
  }
  else if (params.has("verify") && !benchmarkMode) {
    await diagnostics.verify();
    await warmForVerification();
    fullLayoutCheck = true;
  }
  else if (params.has("style-module-probe")) {
    const result = preferences.benchmarkStyleModules();
    assert(result.modules === 32 && result.bytes <= 65536 && result.p95Ms < 50, "style-module-performance");
    root.dataset.styleModuleP95 = result.p95Ms.toFixed(3);
    root.dataset.styleModuleBytes = String(result.bytes);
  }
  if (benchmarkMode === "hot") {
    await diagnostics.benchmark();
    fullLayoutCheck = true;
  }

  diagnostics.complete(fullLayoutCheck);
}

start().catch((error) => {
  if (!document.documentElement.dataset.error) {
    const reason = typeof error === "string" ? error : error instanceof Error ? error.message : "";
    const code = /^[a-z-]+$/.test(reason) ? reason : "book-load";
    showReaderFailure(code);
  }
});
