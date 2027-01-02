import { invoke } from "@tauri-apps/api/core";
import { createBookmarks } from "../../../../web/bookmarks.mjs";
import { createContent, parseSafeXhtml } from "../../../../web/content.mjs";
import { createInteraction } from "../../../../web/interaction.mjs";
import { createLocator } from "../../../../web/locator.mjs";
import { createMessageStore } from "../../../../web/message-store.mjs";
import { createNavigation } from "../../../../web/navigation.mjs";
import { resolveReaderPalette } from "../../../../web/reader-themes.mjs";
import { createPagination } from "../../../../web/pagination.mjs";
import { createReaderState, createReadingStatistics } from "../../../../web/reader-state.mjs";
import { createReadingSession } from "../../../../web/session.mjs";
import { createSearch } from "../../../../web/search.mjs";
import { annotationTextHash, createAnnotationStore } from "../../../../web/annotation-store.mjs";
import formulaPlaceholderUrl from "../../assets/formula-placeholder.svg?no-inline";
import type { ReadingMemoryTarget } from "../../library.ts";
import type { ConversationView, RootIndexEntry, RichTextInput, SourceAnchorInput, SourceSnapshotInput } from "../../messages.ts";
import "../../styles/viewport.css";
import bookReaderCssUrl from "../../styles/book-reader.css?url";
import bookThemeCssUrl from "../../styles/book-theme.css?url";
import { ANNOTATION_HIGHLIGHT_CSS } from "./annotation-highlight-style.ts";
import {
  collectTextSegments,
  domOffsetForNode,
  offsetRangeToDomRange,
  rangeRectAt,
  markedTextRectAt,
  resolveAnchorRange,
  extractPlainTextFromMarkup,
  renderedAnchorTarget,
} from "./text-ranges.ts";
import { ReaderAnnotations } from "./reader-annotations.ts";
import { copyAppText } from "../data/desktop-clipboard.ts";
import { docHasRichFormatting } from "../data/message-doc.ts";
import { getMessageClient } from "../data/message-adapter.ts";
import { isTauriRuntime, isWebKitGtkRuntime } from "../data/runtime.ts";
import type {
  ActiveSelectionState,
  FootnotePreview,
  PreferencesSnapshot,
  ReaderBookmarkItem,
  SearchHit,
  TocEntry,
} from "../types.ts";
import { matchesTarget, type NotesHit } from "../../messages.ts";
import { DEFAULT_APPLICATION_PREFS } from "../data/reader-application-preferences.ts";
import { createReaderPreferences, DEFAULT_BOOK_PREFS } from "./preferences.ts";

export interface ReaderEngineCallbacks {
  wantsFacingPages?: () => boolean;
  beginVerticalSwipe?: () => ((phase: "move" | "end" | "cancel", deltaY: number) => void) | undefined;
  onToggleChrome: () => void;
  onHighlightTap?: (root: RootIndexEntry, rect: DOMRect) => void;
  onOpenLightbox: (target: HTMLElement) => void;
}

function rawStylesheetHref(url: string): string {
  const href = new URL(url, location.href);
  if (import.meta.env.DEV) href.searchParams.set("direct", "");
  return href.href;
}

const READER_HIGHLIGHTS = ["atha-annotations", "atha-highlights", "atha-active-annotation", "atha-search"] as const;

function clearReaderHighlights() {
  for (const name of READER_HIGHLIGHTS) CSS.highlights?.delete(name);
}

function hasActiveModalOverlay(event?: Event): boolean {
  if (typeof document === "undefined") return false;
  if (
    Array.from(document.querySelectorAll<HTMLElement>(
      'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
    )).some((element) => !element.closest("dialog:not([open]), [inert], [hidden], [aria-hidden=true]") &&
      element.getClientRects().length && getComputedStyle(element).visibility === "visible")
  ) {
    return true;
  }
  const target = event?.target;
  if (
    target instanceof Element &&
    target.closest("input, textarea, select, [contenteditable]")
  ) {
    return true;
  }
  return false;
}

const ALLOWED_TELEMETRY_ERRORS = new Set([
  "active-content",
  "active-link",
  "active-style",
  "book-load",
  "css-subresource",
  "event-handler",
  "external-resource",
  "formula-selectors",
  "image-load",
  "invalid-formula-size",
  "invalid-manifest",
  "invalid-svg",
  "invalid-xhtml",
  "layout-cut",
  "missing-book-url",
  "missing-stylesheet",
  "manifest-load",
  "network-block",
  "reader-style-load",
  "sample-boundary",
  "section-index",
  "section-load",
  "state-persistence",
  "stylesheet-load",
  "svg-event-handler",
  "svg-external-resource",
  "svg-external-style",
  "svg-load",
  "unstable-layout",
  "unsupported-resource-attribute",
  "undeclared-resource",
]);

export class ReaderEngine {
  ready = $state(false);
  firstScreenReady = $state(false);
  initialJumpLocated = $state(false);
  loading = $state(true);
  error = $state<string | null>(null);
  sessionState = $state<string>("closed");
  bookTitle = $state("");
  page = $state(0);
  pages = $state(1);
  sectionIndex = $state(0);
  sectionCount = $state(1);
  currentSectionId = $state<string>("");
  percent = $state<number | null>(0);
  chapterLabel = $state("加载中…");
  progressPosition = $state("1 / 1");
  canPrev = $state(false);
  canNext = $state(false);
  isBookmarked = $state(false);
  toc = $state<TocEntry[]>([]);
  tocIndex = $state(0);
  bookmarks = $state<ReaderBookmarkItem[]>([]);
  roots = $state.raw<RootIndexEntry[]>([]);
  conversations = $state.raw<ConversationView[]>([]);
  private sectionAnnotations?: ReaderAnnotations;
  private highlightSection = "";
  private highlightRequest = 0;
  searchStatus = $state<"idle" | "searching" | "canceled" | "complete" | "error">("idle");
  searchQuery = $state("");
  searchResults = $state.raw<SearchHit[]>([]);
  searchError = $state<string | null>(null);
  stats = $state({
    todayMs: 0,
    weekMs: 0,
    bookMs: 0,
    streakDays: 0,
  });
  preferences = $state<PreferencesSnapshot>({
    palette: resolveReaderPalette(DEFAULT_APPLICATION_PREFS),
    application: { ...DEFAULT_APPLICATION_PREFS },
    book: { ...DEFAULT_BOOK_PREFS, styleModules: [] },
    effective: { ...DEFAULT_APPLICATION_PREFS, ...DEFAULT_BOOK_PREFS, styleModules: [] },
  });
  selection = $state<ActiveSelectionState | null>(null);
  statusToast = $state<string | null>(null);
  activeFootnote = $state.raw<FootnotePreview | null>(null);
  footnotePending = $state(false);

  private footnoteRevision = 0;
  private selectionRevision = 0;

  private disposed = false;
  private cleanups: (() => void)[] = [];
  private annotations?: ReaderAnnotations;
  private messageRequest = 0;
  private threadRequest = 0;
  private cacheRevision = 0;
  private activeSectionRanges: { rootId: string; range: Range }[] = [];
  private searchHighlightRange: Range | null = null;
  private activeRootHighlightId: string | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private telemetryChain = Promise.resolve();
  private telemetryStage: "initialization" | "opening" | "content-loaded" | "layout-stable" | "layout" =
    "initialization";

  private content!: ReturnType<typeof createContent>;
  private locator!: ReturnType<typeof createLocator>;
  private session!: ReturnType<typeof createReadingSession>;
  private pagination!: ReturnType<typeof createPagination>;
  private navigation!: ReturnType<typeof createNavigation>;
  private interaction!: ReturnType<typeof createInteraction>;
  private searchEngine!: ReturnType<typeof createSearch>;
  private readerState!: ReturnType<typeof createReaderState>;
  private reading = false;
  private previousLocations = $state.raw<string[]>([]);
  private nextLocations = $state.raw<string[]>([]);
  private historyBusy = $state(false);
  canGoBack = $derived(!this.historyBusy && !!this.previousLocations.length);
  canGoForward = $derived(!this.historyBusy && !!this.nextLocations.length);

  setReading(reading: boolean) {
    this.reading = reading;
    this.statistics?.setReading(reading);
    if (!reading) this.syncStatistics();
  }

  private position() {
    return this.locator.serialize(this.session.describe(), this.navigation.current());
  }

  private async jump<T>(navigate: () => Promise<T>) {
    const origin = this.position();
    const result = await navigate();
    if (!this.disposed && this.position() !== origin) {
      if (this.previousLocations.at(-1) !== origin) this.previousLocations = [...this.previousLocations.slice(-99), origin];
      this.nextLocations = [];
    }
    this.syncSnapshots();
    return result;
  }

  async visitHistory(direction: -1 | 1) {
    const stack = direction < 0 ? this.previousLocations : this.nextLocations;
    const target = stack.at(-1);
    if (!target || this.historyBusy) return;
    const current = this.position();
    this.historyBusy = true;
    try {
      if (!await this.navigation.goTo(target) || this.disposed) return;
      if (direction < 0) {
        this.previousLocations = stack.slice(0, -1);
        this.nextLocations = [...this.nextLocations, current];
      } else {
        this.nextLocations = stack.slice(0, -1);
        this.previousLocations = [...this.previousLocations, current];
      }
      this.searchHighlightRange = null;
      this.syncHighlights();
      this.syncSnapshots();
    } finally {
      this.historyBusy = false;
    }
  }

  private statistics?: ReturnType<typeof createReadingStatistics>;
  private bookmarksEngine!: ReturnType<typeof createBookmarks>;
  private messageStore!: ReturnType<typeof createMessageStore>;
  private prefController!: ReturnType<typeof createReaderPreferences>;
  private viewport!: HTMLElement;
  private searchRequest = 0;
  private sourceRequest = 0;
  private callbacks: ReaderEngineCallbacks;
  private contentVersion: string;

  constructor(options: {
    contentVersion: string;
    bookTitle: string;
    callbacks: ReaderEngineCallbacks;
  }) {
    this.contentVersion = options.contentVersion;
    this.bookTitle = options.bookTitle;
    this.callbacks = options.callbacks;
  }

  private emitTelemetry(message: string) {
    if (!isTauriRuntime()) return;
    this.telemetryChain = this.telemetryChain
      .then(() => invoke<void>("reader_event", { message }))
      .catch(() => {
        // Non-fatal in standalone/preview or if window navigated mid-flight
      });
  }

  showToast(msg: string) {
    this.statusToast = msg;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.statusToast = null;
    }, 2600);
  }

  private syncSnapshots() {
    if (this.disposed) return;
    const sess = this.session.snapshot();
    const pag = this.pagination.snapshot();
    const nav = this.navigation.snapshot();
    this.sessionState = sess.state;
    this.page = pag.page;
    this.pages = Math.max(1, pag.pages);
    this.sectionIndex = Math.max(0, sess.currentIndex);
    this.sectionCount = Math.max(1, sess.sections);
    this.currentSectionId = sess.currentSection ?? "";
    this.percent = this.navigation.currentPercent();
    this.chapterLabel = nav.chapterLabel || this.bookTitle;
    this.progressPosition = nav.progressPosition;
    this.canPrev = nav.canPrev;
    this.canNext = nav.canNext;
    this.tocIndex = nav.tocIndex;
    this.isBookmarked = this.bookmarksEngine.isCurrent();
    this.bookmarks = [...(this.readerState?.snapshot().bookmarks ?? [])];
    this.syncStatistics();
  }

  private syncStatistics() {
    if (!this.statistics) return;
    const { todayMs, weekMs, bookMs, streakDays } = this.statistics.snapshot();
    this.stats = { todayMs, weekMs, bookMs, streakDays };
  }

  async mount(elements: {
    frame: HTMLElement;
    reader: HTMLElement;
    page: HTMLElement;
    host: HTMLElement;
    isBodyVisible: () => boolean;
    manifestPath: string;
    initialJump?: ReadingMemoryTarget | null;
  }) {
    if (this.disposed || this.content) throw new Error("reader-session-used");

    const fail = (code: string) => {
      this.error = code;
      throw new Error(code);
    };
    const assert = (cond: unknown, code: string) => {
      if (!cond) fail(code);
    };

    const { frame, reader, page, host, isBodyVisible, manifestPath, initialJump } = elements;
    // After a failed memory jump, merely opening/resizing the fallback reader
    // must not record a new position. Normal saves resume when the user reads.
    let preserveProgress = Boolean(initialJump);

    this.viewport = reader;
    const surface = document.createElement("div");
    surface.style.display = "contents";
    host.append(surface);
    this.cleanups.push(() => {
      surface.remove();
      const root = document.documentElement;
      root.removeAttribute("data-reader-ready");
      delete root.dataset.status;
      delete root.dataset.error;
    });

    const params = new URLSearchParams(typeof location !== "undefined" ? location.search : "");
    if (!params.has("manifest") && !params.has("book") && !params.has("entry")) {
      params.set("manifest", manifestPath);
      params.set("version", this.contentVersion);
    }
    const selectedEdition = this.contentVersion;
    const routeVersion = params.get("version");
    const stateKey = params.get("state");
    const bookKey = stateKey || selectedEdition.slice(0, 16);

    this.locator = createLocator({ assert });
    const webKitGtk = isWebKitGtkRuntime();
    this.content = createContent({
      host: surface,
      reader,
      // WebKitGTK ignores the img's color scheme for an embedded SVG.
      // Retire this override when the native Linux mismatch case passes.
      projectSvgColorScheme: webKitGtk,
      // WebKitGTK does not resolve @counter-style defined in the reading shadow.
      projectShadowCounters: webKitGtk,
      themeStyleSource: { href: rawStylesheetHref(bookThemeCssUrl) },
      readerStyleSource: { href: rawStylesheetHref(bookReaderCssUrl) },
      formulaPlaceholderUrl: new URL(formulaPlaceholderUrl, location.href).href,
      onLateLayout: (anchor: { offset: number; pageIndex: number | null; scrollTop: number | null }) => {
        if (this.disposed) return;
        void this.navigation.resize(anchor.offset, this.session.snapshot().currentIndex, anchor.pageIndex, anchor.scrollTop);
      },
    });

    // Presentation only: this style stays out of the captured reader stylesheet.
    const highlightStyle = document.createElement("style");
    highlightStyle.textContent = ANNOTATION_HIGHLIGHT_CSS;
    this.content.book.before(highlightStyle);

    this.prefController = createReaderPreferences({
      content: this.content,
      reader,
      host,
      frame,
      onSync: (snap) => {
        this.preferences = snap;
      },
    });

    this.pagination = createPagination({
      book: this.content.book,
      measureViewportHeight: () => frame.clientHeight,
      wantsFacingPages: this.callbacks.wantsFacingPages,
      reader,
      page,
      onLayout: this.content.invalidateImageGeometry,
      onPageShown: async (includeNext: boolean, beforeLayoutChange: () => unknown) => {
        return this.content.loadVisible(includeNext, beforeLayoutChange);
      },
      assert,
      fail,
    });

    this.session = createReadingSession({
      localPreview: !isTauriRuntime(),
      acceptsVersion: (id: string) => {
        const prefix = id.slice(0, 16);
        if (routeVersion !== null && routeVersion !== id) return false;
        if (stateKey && /^[a-f0-9]{16}$/.test(stateKey) && stateKey !== prefix) return false;
        return selectedEdition === id || (selectedEdition === prefix && stateKey === prefix);
      },
      params,
      content: this.content,
      render: async () => {
        await this.content.renderCached();
        await this.pagination.renderFromStart();
      },
      onState: (nextState: string) => {
        this.sessionState = nextState;
        if (nextState === "opening" && this.footnotePending) this.dismissFootnote();
        if (nextState === "content-loaded") {
          this.telemetryStage = "content-loaded";
          this.activeSectionRanges = [];
          this.searchHighlightRange = null;
          clearReaderHighlights();
        } else if (nextState === "layout-stable") {
          this.telemetryStage = "layout-stable";
          this.content.warmRemaining();
          this.statistics?.setStable(true);
          this.syncHighlights();
        } else {
          this.statistics?.setStable(false);
        }
      },
      assert,
      fail,
    });

    this.navigation = createNavigation({
      session: this.session,
      pagination: this.pagination,
      locator: this.locator,
      preferences: this.prefController,
      canResizeViewport: () => !this.disposed && isBodyVisible(),
      onFallback: (reason: string) => {
        if (reason) this.showToast("已定位至最接近的阅读位置");
      },
      onPreferences: (scope: "application" | "book") => {
        return this.readerState.savePreferences(scope);
      },
      onStable: (active: boolean, reachedEnd: boolean, movedAt: number | null) => {
        if (this.firstScreenReady && (!preserveProgress || active)) {
          if (preserveProgress) {
            preserveProgress = false;
            this.readerState.activateShelfReading();
          }
          (this.readerState?.scheduleProgress as
            | ((a: boolean, b: boolean, c: number | null) => void)
            | undefined)?.(active, reachedEnd, movedAt);
        }
        this.syncSnapshots();
      },
      assert,
    });

    this.interaction = createInteraction({
      reader,
      content: this.content,
      navigation: this.navigation,
      pagination: this.pagination,
      onCenter: (_point: { clientX: number; clientY: number }, contentAction: boolean) => {
        if (!contentAction) this.callbacks.onToggleChrome();
      },
      onTextTap: (point: { clientX: number; clientY: number }) =>
        this.showStoredHighlightAt(point.clientX, point.clientY, this.callbacks.onHighlightTap),
      beginVerticalSwipe: this.callbacks.beginVerticalSwipe,
      assert,
      fail,
    });

    this.searchEngine = createSearch({
      session: this.session,
      navigation: this.navigation,
      locator: this.locator,
      parseSafeXhtml,
      assert,
      emit: () => {},
    });

    this.readerState = createReaderState({
      storage: typeof window !== "undefined" ? window.localStorage : null,
      keyPrefix: "atha.reader",
      bookKey,
      session: this.session,
      navigation: this.navigation,
      pagination: this.pagination,
      preferences: this.prefController,
      locator: this.locator,
      assert,
      canSampleProgress: () => this.firstScreenReady && isBodyVisible() &&
        reader.clientWidth > 0 && reader.clientHeight > 0 && this.content.book.getClientRects().length > 0,
      recordShelfReading: true,
    });

    this.bookmarksEngine = createBookmarks({
      state: this.readerState,
      navigation: this.navigation,
      pagination: this.pagination,
      session: this.session,
      locator: this.locator,
      assert,
    });

    const legacyAnnotations = createAnnotationStore({
      storage: typeof window !== "undefined" ? window.localStorage : null,
      requireDurable: false,
      keyPrefix: "atha.reader",
      bookKey,
      locator: this.locator,
    });

    this.messageStore = createMessageStore({
      client: getMessageClient(),
      legacy: legacyAnnotations,
      keyPrefix: "atha.reader",
      bookKey,
      session: this.session,
      content: this.content,
      preferences: this.prefController,
      locator: this.locator,
    });

    // Selection + Lightbox tracking inside book content
    const onSelectionChange = () => {
      if (this.disposed) return;
      this.selectionRevision += 1;
      requestAnimationFrame(() => this.refreshSelectionState());
    };
    const onBookClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]") as HTMLAnchorElement | null;
      if (anchor) {
        event.preventDefault();
        const info = this.content.describeLink(anchor.getAttribute("href") || "");
        if (info.kind === "internal" && this.isFootnoteReference(anchor, new URL(info.href).hash)) {
          void this.previewFootnote(anchor, info.href, info.sameSection);
          return;
        }
        if (this.footnotePending) this.dismissFootnote();
        if (info.kind === "internal") {
          void this.jump(() => this.navigation.goToHref(info.href));
        } else {
          this.showToast(`外部链接已安全拦截：${info.href}`);
        }
        return;
      }
      const interactive = target.closest("img[role='button'], table, pre, svg");
      if (interactive instanceof HTMLElement || interactive instanceof SVGElement) {
        if (!this.content.selectionRange()) {
          this.callbacks.onOpenLightbox(interactive as unknown as HTMLElement);
        }
      }
    };
    this.content.book.addEventListener("pointerup", onSelectionChange);
    this.content.book.addEventListener("click", onBookClick);
    document.addEventListener("selectionchange", onSelectionChange);
    this.cleanups.push(() => {
      this.content.book.removeEventListener("pointerup", onSelectionChange);
      this.content.book.removeEventListener("click", onBookClick);
      document.removeEventListener("selectionchange", onSelectionChange);
    });

    try {
      await this.content.initialize();
      if (this.disposed) return;
      this.pagination.initialize();
      this.prefController.reset("application");
      this.prefController.reset("book");
      this.telemetryStage = "opening";
      const opened = await this.session.open(0);
      if (!opened || this.disposed) return;

      const description = this.session.describe();
      this.contentVersion = description.contentVersion;
      this.bookTitle = description.title || this.bookTitle;
      this.toc = [...description.toc];

      this.statistics = createReadingStatistics({
        storage: typeof window !== "undefined" ? window.localStorage : null,
        keyPrefix: "atha.reader",
        contentVersion: this.contentVersion,
      });

      this.cleanups.push(this.navigation.bindControls());
      this.cleanups.push(this.pagination.bindResize(() => this.navigation.resizeFromViewport()));
      this.cleanups.push(this.interaction.bind((event: KeyboardEvent) => !this.disposed && !hasActiveModalOverlay(event)));
      this.cleanups.push(this.readerState.bind());
      this.cleanups.push(this.statistics.bind());
      this.statistics.setReading(this.reading);

      await this.readerState.restore(() => this.disposed);
      if (this.disposed) return;
      const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
      const refreshSystemTheme = () => {
        void this.navigation.refreshSystemTheme().catch(() => {
          if (!this.disposed) this.showToast("未能随系统调整阅读主题");
        });
      };
      systemTheme.addEventListener("change", refreshSystemTheme);
      this.cleanups.push(() => systemTheme.removeEventListener("change", refreshSystemTheme));
      if (this.preferences.palette !== resolveReaderPalette(this.preferences.application)) refreshSystemTheme();
      if (!initialJump) {
        this.readerState.activateShelfReading();
        this.statistics.setStable(true);
        this.syncSnapshots();
        this.firstScreenReady = true;
      }
      try {
        await this.messageStore.migrateLegacy();
      } catch {
        this.showToast("旧标注导入失败，可重新打开书籍重试");
      }
      if (this.disposed) return;
      await this.refreshMessages();
      if (this.disposed) return;

      if (initialJump) {
        this.initialJumpLocated = await this.locateMessage(initialJump);
        if (this.disposed) return;
        if (this.initialJumpLocated) {
          preserveProgress = false;
          this.readerState.activateShelfReading();
        } else {
          this.showToast("未找到原文位置，可返回记忆查看历史快照");
        }
        this.statistics.setStable(true);
      }

      if (!preserveProgress) {
        this.readerState.scheduleProgress(false, false, null);
        this.readerState.flushProgress();
      }

      this.syncHighlights();
      this.syncSnapshots();
      this.firstScreenReady = true;
      this.ready = true;
      this.loading = false;
      document.documentElement.dataset.status = "pass";
      delete document.documentElement.dataset.error;
      document.documentElement.setAttribute("data-reader-ready", "");
      this.emitTelemetry(`ready|${Math.min(10_000, Math.max(1, this.pages))}|0|0|0`);
    } catch (err) {
      if (this.disposed) return;
      const rawCode = err instanceof Error ? err.message : "book-load";
      const safeCode = ALLOWED_TELEMETRY_ERRORS.has(rawCode) ? rawCode : "book-load";
      this.error = rawCode;
      this.loading = false;
      document.documentElement.dataset.status = "fail";
      document.documentElement.dataset.error = rawCode;
      document.documentElement.setAttribute("data-reader-ready", "");
      this.emitTelemetry(`error|${safeCode}|${this.telemetryStage}`);
    }
  }

  private showStoredHighlightAt(x: number, y: number, onTap?: (root: RootIndexEntry, rect: DOMRect) => void): boolean {
    for (const { rootId, range } of this.activeSectionRanges) {
      const rect = markedTextRectAt(range, x, y);
      if (!rect) continue;
      const root = this.sectionAnnotations?.root(rootId);
      if (!root) continue;
      if (onTap) {
        onTap(root, rect);
        return true;
      }
      this.selection = { text: root.selectedText, rect, range, existingRootId: root.id };
      return true;
    }
    return false;
  }

  getRootById(rootId: string): RootIndexEntry | undefined {
    return this.annotations?.root(rootId) ?? this.sectionAnnotations?.root(rootId);
  }

  dismissStoredHighlightOutside(x: number, y: number) {
    const selection = this.selection;
    if (selection?.existingRootId && !markedTextRectAt(selection.range, x, y)) this.selection = null;
  }

  openSelectionActionsAt(x: number, y: number) {
    const range = this.content?.selectionRange();
    if (range && rangeRectAt(range, x, y)) {
      this.refreshSelectionState();
      return;
    }
    this.clearSelection();
    this.showStoredHighlightAt(x, y);
  }

  refreshSelectionState() {
    if (this.disposed || !this.content) return;
    const range = this.content.selectionRange();
    if (!range) {
      if (this.selection && !this.selection.existingRootId) {
        this.selection = null;
      }
      return;
    }
    const text = range.toString().trim();
    if (!text) {
      this.selection = null;
      return;
    }
    const rect = range.getBoundingClientRect();
    const fallbackRect = range.getClientRects()[0] ?? rect;
    const finalRect = rect.width > 0 && rect.height > 0 ? rect : fallbackRect;
    this.selection = {
      text,
      rect: finalRect,
      range,
      existingRootId: null,
    };
  }

  clearSelection() {
    this.selectionRevision += 1;
    this.selection = null;
    this.content?.clearSelection();
  }

  async copyText(text: string): Promise<boolean> {
    if (this.disposed || !text.trim()) return false;
    await copyAppText(text);
    return true;
  }

  async copySelection(): Promise<boolean> {
    if (this.disposed || !this.selection || this.selection.existingRootId) return false;
    const selected = this.content.selectionTextSnapshot();
    if (!selected?.text) return false;
    const { range, text } = selected;
    const revision = this.selectionRevision;
    await copyAppText(text);
    if (this.disposed) return false;
    // A new selection can revisit the same endpoints; events track its lifetime.
    // Still compare live boundaries in case the change event is queued.
    const current = this.content.selectionRange();
    if (revision === this.selectionRevision && current &&
        current.startContainer === range.startContainer && current.startOffset === range.startOffset &&
        current.endContainer === range.endContainer && current.endOffset === range.endOffset) {
      this.clearSelection();
    }
    return true;
  }

  async refreshMessages() {
    if (this.disposed) return;
    const request = ++this.messageRequest;
    const book = this.session.describe();
    const active = this.conversations[0]?.id;
    this.cacheRevision = 0;
    try {
      const roots = await getMessageClient().rootIndex(book.contentVersion, null);
      if (this.disposed || request !== this.messageRequest) return;
      const live = active && roots.some(r => r.conversationId === active)
        ? await getMessageClient().conversation(active) : null;
      if (this.disposed || request !== this.messageRequest) return;
      this.annotations = new ReaderAnnotations(book, this.locator, roots);
      this.conversations = live ? [live] : [];
      this.cacheRevision = request;
      this.roots = roots;
    } catch (error) {
      if (request === this.messageRequest) this.conversations = [];
      throw error;
    }
    this.highlightSection = "";
    this.sectionAnnotations = undefined;
    await this.syncHighlights();
  }

  async loadConversations(ids: string[]) {
    const request = ++this.threadRequest;
    const revision = this.messageRequest;
    const cached = new Map(this.cacheRevision === revision ? this.conversations.map(c => [c.id, c] as const) : []);
    const loaded = await Promise.all(ids.map(id => cached.get(id) ?? getMessageClient().conversation(id)));
    if (this.disposed || revision !== this.messageRequest || request !== this.threadRequest) return;
    this.cacheRevision = revision;
    this.conversations = loaded.filter(c => c.editionId === this.contentVersion && !c.messages[0]?.deleted);
  }

  acceptConversation(live: ConversationView) {
    this.threadRequest++;
    if (!this.disposed && live.editionId === this.contentVersion)
      this.conversations = [live];
  }

  compareConversationPositions(left: string, right: string) {
    return this.annotations?.compare(left, right) ?? 0;
  }

  private async locateMessage(target: ReadingMemoryTarget, hit?: NotesHit): Promise<boolean> {
    if (this.disposed || target.editionId !== this.contentVersion) return false;
    const request = ++this.sourceRequest;
    const origin = this.position();
    let conversation: ConversationView;
    try {
      conversation = await getMessageClient().conversation(target.conversationId);
    } catch {
      return false;
    }
    const root = conversation?.messages[0];
    if (!root?.source || root.deleted || root.id !== target.rootMessageId ||
        conversation.id !== target.conversationId || conversation.editionId !== this.contentVersion ||
        !conversation.messages.some(message => message.id === target.messageId && !message.deleted) ||
        (hit && !matchesTarget(conversation, hit, this.contentVersion))) return false;
    const current = () => !this.disposed && request === this.sourceRequest;
    if (!current() || this.session.snapshot().state !== "layout-stable" || this.position() !== origin) return false;
    const source = root.source;
    const locate = () => this.locateText(source, current, true);
    const located = await (hit ? this.jump(locate) : locate());
    if (located && current()) this.setActiveRootHighlight(root.id);
    return located && current();
  }

  async jumpToNote(hit: NotesHit) {
    return this.locateMessage({
      editionId: this.contentVersion,
      messageId: hit.messageId,
      rootMessageId: hit.target.rootMessageId,
      conversationId: hit.conversationId,
    }, hit);
  }

  private async locateText(
    source: Pick<SourceAnchorInput, "canonicalLocator" | "selectedText" | "section">,
    current: () => boolean,
    allowReanchor: boolean,
  ): Promise<boolean> {
    const { canonicalLocator, selectedText } = source;
    let parsed: { start: { section: string; offset: number }; end?: { offset: number } };
    try {
      parsed = this.locator.parse(this.session.describe(), canonicalLocator);
    } catch {
      return false;
    }
    if (!parsed.end || parsed.end.offset <= parsed.start.offset) return false;
    const { start, end } = parsed;
    if (source.section !== start.section) return false;
    let highlight: Range | null = null;
    const resolve = (body: HTMLElement) => {
      const text = collectTextSegments(body);
      const range = allowReanchor
        ? resolveAnchorRange(text, selectedText, start.offset, end.offset)
        : text.fullText.slice(start.offset, end.offset) === selectedText
          ? offsetRangeToDomRange(text.segments, start.offset, end.offset)
          : null;
      return { segments: text.segments, range };
    };
    const located = await this.navigation.goToSource(start.section, {
      matchesPreview: (body: HTMLElement) => current() && Boolean(resolve(body).range),
      resolveLive: () => {
        if (!current()) return null;
        const book = this.content.book;
        const { segments, range } = resolve(book);
        if (!range) return null;
        const target = renderedAnchorTarget(book, segments, range, this.viewport);
        if (!target) return null;
        highlight = range;
        return { offset: target.offset, isVisible: () => current() && target.isVisible() };
      },
    });
    if (!located || !current()) return false;
    this.searchHighlightRange = allowReanchor ? null : highlight;
    await this.syncHighlights();
    return true;
  }

  async syncHighlights() {
    if (this.disposed || !this.content || !this.session) return;
    let currentSection = "";
    try {
      currentSection = this.session.snapshot().currentSection ?? "";
    } catch {
      return;
    }
    if (!currentSection) return;
    if (this.annotations && this.highlightSection !== currentSection) {
      const request = ++this.highlightRequest;
      this.highlightSection = currentSection;
      this.activeSectionRanges = [];
      this.sectionAnnotations = undefined;
      try {
        const index = await getMessageClient().rootIndex(this.contentVersion, currentSection);
        if (this.disposed || request !== this.highlightRequest) return;
        this.sectionAnnotations = new ReaderAnnotations(this.session.describe(), this.locator, index);
      } catch {
        if (this.disposed || request !== this.highlightRequest) return;
        this.highlightSection = "";
        this.showToast("标注暂时无法读取");
      }
    }

    const noteRanges: Range[] = [];
    const highlightRanges: Range[] = [];
    const activeRanges: Range[] = [];
    const nextSectionRanges: { rootId: string; range: Range }[] = [];
    let sectionText: ReturnType<typeof collectTextSegments> | undefined;

    for (const root of this.sectionAnnotations?.inSection(currentSection) ?? []) {
      const range = resolveAnchorRange(
        sectionText ??= collectTextSegments(this.content.book),
        root.selectedText,
        root.start,
        root.end,
      );
      if (!range) continue;
      nextSectionRanges.push({ rootId: root.id, range });
      if (root.id === this.activeRootHighlightId) {
        activeRanges.push(range);
      } else if (root.note) {
        noteRanges.push(range);
      } else {
        highlightRanges.push(range);
      }
    }

    this.activeSectionRanges = nextSectionRanges;
    if (!CSS.highlights || typeof Highlight !== "function") return;
    CSS.highlights.set("atha-annotations", new Highlight(...noteRanges));
    CSS.highlights.set("atha-highlights", new Highlight(...highlightRanges));
    CSS.highlights.set("atha-active-annotation", new Highlight(...activeRanges));
    if (this.searchHighlightRange) {
      CSS.highlights.set("atha-search", new Highlight(this.searchHighlightRange));
    } else {
      CSS.highlights.delete("atha-search");
    }
  }

  setActiveRootHighlight(rootId: string | null) {
    this.activeRootHighlightId = rootId;
    this.syncHighlights();
  }

  private async buildAnchorFromRange(range: Range, fragmentHtml?: string): Promise<SourceAnchorInput> {
    const description = this.session.describe();
    const sectionId = this.session.snapshot().currentSection || description.sections[0].id;
    const { segments, fullText } = collectTextSegments(this.content.book);
    let startOffset = domOffsetForNode(segments, this.content.book, range.startContainer, range.startOffset);
    let endOffset = domOffsetForNode(segments, this.content.book, range.endContainer, range.endOffset);
    if (endOffset <= startOffset) {
      const rawText = range.toString().trim();
      const idx = fullText.indexOf(rawText);
      if (idx >= 0) {
        startOffset = idx;
        endOffset = idx + rawText.length;
      }
    }
    const domSelectedText = fullText.slice(startOffset, endOffset);
    const markupText = fragmentHtml ? extractPlainTextFromMarkup(fragmentHtml) : "";
    const selectedText = markupText.length > 0 ? markupText : domSelectedText;
    const prefixText = fullText.slice(Math.max(0, startOffset - 32), startOffset);
    const suffixText = fullText.slice(endOffset, Math.min(fullText.length, endOffset + 32));
    const canonicalLocator = this.locator.serialize(
      description,
      this.locator.range(
        description,
        { section: sectionId, offset: startOffset },
        { section: sectionId, offset: endOffset },
      ),
    );
    const contentHash = await annotationTextHash(selectedText);
    return {
      canonicalLocator,
      section: sectionId,
      selectedText,
      prefixText,
      suffixText,
      contentHash,
    };
  }

  async captureSelectionDraft(): Promise<{
    text: string;
    anchor: SourceAnchorInput;
    snapshot: SourceSnapshotInput;
  } | null> {
    const sel = this.selection;
    if (!sel) return null;
    try {
      const snapshot = (await this.content.captureRange(
        sel.range,
        this.prefController.snapshot().effective,
      )) as SourceSnapshotInput;
      const anchor = await this.buildAnchorFromRange(sel.range, snapshot?.fragmentHtml);
      if (!anchor.selectedText.trim()) return null;
      return { text: anchor.selectedText, anchor, snapshot };
    } catch {
      return null;
    }
  }

  async createConversationFromDraft(
    draft: { anchor: SourceAnchorInput; snapshot: SourceSnapshotInput },
    text: string,
    richText: RichTextInput | null,
  ): Promise<{ conversationId: string; messageId: string; refresh: "refreshed" | "refresh-failed" }> {
    if (!draft.anchor.selectedText.trim()) throw new Error("invalid-selection");
    const result = await this.messageStore.add(
      draft.anchor,
      text.trim(),
      null,
      draft.snapshot,
      richText && docHasRichFormatting(richText.document) ? richText : null,
      false,
    );
    if (!result.ok || !("id" in result) || !result.id || !("conversationId" in result) || !result.conversationId) {
      throw new Error("annotation-write");
    }
    let refresh: "refreshed" | "refresh-failed" = "refreshed";
    try {
      await this.refreshMessages();
    } catch {
      refresh = "refresh-failed";
    }
    this.clearSelection();
    return { conversationId: result.conversationId, messageId: result.id, refresh };
  }

  async createHighlightFromSelection(
    noteText = "",
    richText: RichTextInput | null = null,
    draft?: { anchor: SourceAnchorInput; snapshot: SourceSnapshotInput } | null,
  ): Promise<string | null> {
    try {
      let anchor: SourceAnchorInput;
      let snapshot: SourceSnapshotInput;
      let range: Range | null = null;
      if (draft) {
        anchor = draft.anchor;
        snapshot = draft.snapshot;
      } else {
        const sel = this.selection;
        if (!sel) return null;
        range = sel.range;
        snapshot = (await this.content.captureRange(
          sel.range,
          this.prefController.snapshot().effective,
        )) as SourceSnapshotInput;
        anchor = await this.buildAnchorFromRange(sel.range, snapshot?.fragmentHtml);
      }
      if (!anchor.selectedText.trim()) {
        this.showToast("请先选择有效正文文字");
        return null;
      }
      const normalizedNote = noteText.trim();
      const result = await this.messageStore.add(
        anchor, normalizedNote, range, snapshot,
        richText && docHasRichFormatting(richText.document) ? richText : null, false,
      );
      if (result.ok && "id" in result && result.id) {
        try {
          await this.refreshMessages();
        } catch {
          this.clearSelection();
          this.showToast("已保存，重新打开笔记可查看");
          return result.id;
        }
        this.clearSelection();
        this.showToast(normalizedNote || richText ? "已创建对话标注" : "已高亮原文");
        return result.id;
      }
    } catch {
      // Fall through to error toast
    }
    this.showToast("标注保存失败");
    return null;
  }

  dismissFootnote() {
    this.footnoteRevision += 1;
    this.footnotePending = false;
    this.activeFootnote = null;
  }

  async jumpToActiveFootnote() {
    const current = this.activeFootnote;
    this.dismissFootnote();
    if (this.disposed || !current) return;
    await this.jump(() => this.navigation.goToHref(current.href));
  }

  private isFootnoteReference(anchor: HTMLAnchorElement, hash: string): boolean {
    const semanticType = anchor.getAttributeNS("http://www.idpf.org/2007/ops", "type")
      ?? anchor.getAttribute("epub:type") ?? anchor.getAttribute("type") ?? "";
    if (semanticType.split(/\s+/).includes("noteref") ||
      (anchor.getAttribute("role") ?? "").split(/\s+/).includes("doc-noteref") ||
      anchor.matches(".noteref, .footnote-ref, .fnref")) return true;

    // Recognize conventional note fragments without treating ordinary numeric links as notes.
    return /^#(?:fn|footnote|endnote|rearnote)(?:[-_.]|\d|$)/i.test(hash)
      && /^(?:\[\d+\]|\(\d+\)|注\s*\d+|[*※]+|\d{1,3})$/.test(anchor.textContent.trim());
  }

  private async previewFootnote(anchor: HTMLAnchorElement, href: string, sameSection: boolean) {
    const ticket = ++this.footnoteRevision;
    this.footnotePending = true;
    const sourcePage = this.pagination.snapshot().page;
    let body: ParentNode | null = null;
    let fragment = "";
    try {
      const target = new URL(href);
      fragment = decodeURIComponent(target.hash.slice(1));
      target.hash = "";
      if (fragment) {
        body = sameSection ? this.content.book : await this.session.previewSectionBody(target.href);
      }
    } catch {
      // Unavailable/invalid note targets never turn a page or activate a section.
    }
    if (this.disposed || ticket !== this.footnoteRevision) return;
    this.footnotePending = false;
    if (!anchor.isConnected || this.pagination.snapshot().page !== sourcePage || hasActiveModalOverlay()) return;
    const target = fragment ? body?.querySelector(`#${CSS.escape(fragment)}`) : null;
    if (!target) {
      this.showToast("未找到可预览的脚注");
      return;
    }
    this.activeFootnote = {
      label: anchor.textContent.trim(),
      text: this.footnoteText(target),
      href,
      anchorRect: anchor.getBoundingClientRect(),
    };
  }

  private footnoteText(target: Element): string {
    const content = target.cloneNode(true) as Element;
    for (const node of content.querySelectorAll("script, style, svg, img, [role~='doc-backlink']")) node.remove();
    for (const link of content.querySelectorAll("a")) {
      if (/^[↩↑^↖回返\s]*$/u.test(link.textContent) ||
        (link.getAttribute("epub:type") ?? "").split(/\s+/).includes("backlink")) link.remove();
    }
    for (const block of content.querySelectorAll("p, li, br")) block.after("\n");
    return content.textContent.trim();
  }

  async reselectHighlight(rootId: string, sourceId: string): Promise<boolean> {
    const root = this.annotations?.root(rootId);
    if (!root || root.sourceId !== sourceId) return false;
    const draft = await this.captureSelectionDraft();
    if (!draft) return false;
    try {
      await getMessageClient().reselect({
        messageId: rootId,
        expectedSourceId: root.sourceId,
        anchor: draft.anchor,
        snapshot: draft.snapshot,
      });
    } catch {
      return false;
    }
    this.clearSelection();
    try {
      await this.refreshMessages();
      this.showToast("已更新原文选区与快照");
    } catch {
      this.showToast("已更新，重新打开书籍可查看");
    }
    return true;
  }

  async deleteRootNote(rootId: string): Promise<boolean> {
    const root = this.annotations?.root(rootId);
    if (!root) return false;
    try {
      await getMessageClient().remove(rootId, root.revisionId);
    } catch {
      this.showToast("删除失败，请刷新笔记后重试");
      return false;
    }
    if (this.selection?.existingRootId === rootId) this.selection = null;
    try {
      await this.refreshMessages();
      this.showToast("已删除标注与对话");
    } catch {
      this.showToast("已删除，请重新打开书籍以刷新标注");
    }
    return true;
  }

  async jumpToLocator(canonicalLocator: string): Promise<boolean> {
    const ok = await this.jump(() => this.navigation.goTo(canonicalLocator));
    if (ok) {
      try {
        const parsed = this.locator.inspect(canonicalLocator);
        const { segments } = collectTextSegments(this.content.book);
        const endOffset = parsed.end?.offset ?? parsed.start.offset + 1;
        this.searchHighlightRange = offsetRangeToDomRange(segments, parsed.start.offset, endOffset);
        this.syncHighlights();
      } catch {
        this.searchHighlightRange = null;
      }
    }
    return ok;
  }

  async previousPage() {
    await this.navigation.previous();
    this.syncSnapshots();
  }

  async nextPage() {
    await this.navigation.next();
    this.syncSnapshots();
  }

  async goToToc(index: number) {
    return this.jump(() => this.navigation.goToToc(index));
  }

  async goToAdjacentSection(direction: -1 | 1) {
    const index = this.session.snapshot().currentIndex + direction;
    const target = this.session.describe().sections[index];
    if (!target) return;
    await this.jump(() => this.navigation.goToHref(target.url));
  }

  async goToProgressPercent(pct: number) {
    if (!Number.isFinite(pct)) return false;
    return this.jump(() => this.navigation.goToProgress(Math.max(0, Math.min(100, pct)) / 100));
  }

  async setFontSize(value: number) {
    return this.updatePreferences("application", { fontSize: value });
  }

  async toggleBookmark() {
    const result = this.bookmarksEngine.toggle();
    this.syncSnapshots();
    return result;
  }

  async jumpToBookmark(id: string) {
    return this.jump(() => this.bookmarksEngine.go(id));
  }

  async removeBookmarkById(id: string) {
    const result = this.readerState.removeBookmark(id);
    this.syncSnapshots();
    return result;
  }

  async runBookSearch(query: string) {
    const request = ++this.searchRequest;
    this.searchQuery = query;
    this.searchStatus = "searching";
    this.searchResults = [];
    this.searchError = null;
    this.searchHighlightRange = null;
    void this.syncHighlights();
    const snap = await this.searchEngine.search(query);
    if (this.disposed || request !== this.searchRequest) return { status: "canceled" } as const;
    this.searchStatus = snap.status as typeof this.searchStatus;
    if ("results" in snap) {
      this.searchResults = [...snap.results];
      this.searchError = snap.lastError ?? null;
    } else {
      this.searchResults = [];
      this.searchError = null;
    }
    return snap;
  }

  async jumpToSearchHit(hit: SearchHit) {
    const request = this.searchRequest;
    const current = () => !this.disposed && request === this.searchRequest;
    if (!current() || !this.searchResults.includes(hit)) return false;
    this.sourceRequest++;
    return this.jump(() => this.locateText({
      canonicalLocator: hit.locator, selectedText: hit.matchedText, section: hit.section,
    }, current, false));
  }

  clearSearch() {
    this.searchRequest++;
    this.searchEngine.cancel();
    this.searchStatus = "idle";
    this.searchQuery = "";
    this.searchResults = [];
    this.searchError = null;
    this.searchHighlightRange = null;
    this.syncHighlights();
  }

  async updatePreferences(scope: "application" | "book", patch: Record<string, unknown>) {
    await this.navigation.setPreferences(scope, patch);
    this.syncSnapshots();
  }

  async resetPreferences(scope: "application" | "book") {
    await this.navigation.resetPreferences(scope);
    this.syncSnapshots();
  }

  async resizeLayout() {
    if (this.disposed || !this.ready) return;
    await this.navigation.resizeFromViewport();
  }

  invalidateViewportLayout() {
    this.pagination.invalidateViewportLayout();
  }

  validateCss(css: string): { valid: boolean; error: string | null } {
    try {
      this.content.validateStylesheet(css);
      return { valid: true, error: null };
    } catch (err) {
      const code = err instanceof Error ? err.message : "invalid-user-style";
      const map: Record<string, string> = {
        "css-subresource": "禁止在用户样式中使用 @import、url() 或反斜杠转义。",
        "active-style": "禁止使用 :host、::part 或 ::slotted 等穿透选择器。",
        "invalid-user-style": "CSS 语法有误或超出 64KB 大小限制。",
      };
      return { valid: false, error: map[code] ?? "样式校验失败" };
    }
  }

  getEditionId(): string {
    return this.contentVersion;
  }

  getSectionLabel(sectionId: string): string {
    const sections = this.session.describe().sections as readonly { id: string; href: string }[];
    const index = sections.findIndex((section) => section.id === sectionId);
    if (index < 0) return sectionId;
    const href = sections[index].href;
    return this.toc.find((entry) => entry.href.split("#", 1)[0] === href)?.label ?? `第 ${index + 1} 节`;
  }

  flushOnExit() {
    if (this.disposed) return;
    try {
      this.readerState?.flushOnExit();
      this.statistics?.flush();
    } catch {
      // Storage failure must not block exiting
    }
  }

  destroy() {
    if (this.disposed) return;
    this.flushOnExit();
    this.disposed = true;
    this.ready = false;
    this.firstScreenReady = false;
    this.navigation?.dispose();
    this.searchEngine?.cancel();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    try {
      this.session?.close();
    } catch {
      // Ignore cleanup errors
    }
    clearReaderHighlights();
    for (const cleanup of this.cleanups.reverse()) cleanup();
    this.cleanups = [];
  }
}
