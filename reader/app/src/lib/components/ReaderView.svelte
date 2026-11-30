<script lang="ts">
  import FluentIcon from "./ui/FluentIcon.svelte";
  import { Dialog, Popover, Slider } from "bits-ui";
  import { onDestroy, onMount, tick, untrack, type ComponentProps } from "svelte";
  import { fade, scale } from "svelte/transition";
  import { prefersReducedMotion as reducedMotion } from "svelte/motion";
  import { cubicOut } from "svelte/easing";
  import type { DictionaryFontScale, DictionaryLookup } from "../../dictionary.ts";
  import type { LibraryBook, ReadingMemoryTarget } from "../../library.ts";
  import {
    getDictionaryPreferences,
    listOfflineDictionaries,
    lookupOfflineWord,
  } from "../data/library-adapter.ts";
  import { registerBackHandler, type BackSource } from "../data/back-stack.ts";
  import type { OpeningPaperMeasure } from "../data/open-transition.ts";
  import { readerWorkspaceLayout, usesFacingPages } from "../data/reader-layout.ts";
  import { DEFAULT_DAY_THEME, DEFAULT_NIGHT_THEME, readerPaletteTone } from "../../../../web/reader-themes.mjs";
  import type { ReaderPalette } from "../types.ts";
  import { setNativeSelectionSuppressed, syncSystemBarsMode, watchReaderBattery } from "../data/system-bars.ts";
  import { uiPrefs } from "../data/ui-prefs.svelte.ts";
  import { ReaderEngine } from "../engine/reader-engine.svelte.ts";
  import type { LightboxPayload } from "../types.ts";
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import FootnotePopover from "./FootnotePopover.svelte";
  import DictionaryCard from "./DictionaryCard.svelte";
  import NotesWorkspace from "./NotesWorkspace.svelte";
  import ReaderDirectoryToc from "./ReaderDirectoryToc.svelte";
  import ReaderSettingsDialog from "./ReaderSettingsDialog.svelte";
  import PageTurnStage from "./PageTurnStage.svelte";
  import SelectionPill from "./SelectionPill.svelte";
  import StructuredLightbox from "./StructuredLightbox.svelte";

  interface Props {
    book: LibraryBook;
    manifestPath: string;
    initialJump?: ReadingMemoryTarget | null;
    onBackToShelf: () => void;
    entryBlocked: boolean;
    openingTheme: ReaderPalette;
    onScreenState: (state: "ready" | "error") => void;
    onOpeningPaper?: (measure: OpeningPaperMeasure) => void;
  }

  let { book, manifestPath, initialJump = null, onBackToShelf, entryBlocked, openingTheme, onScreenState, onOpeningPaper }: Props = $props();

  let paperEl = $state<HTMLElement | null>(null);
  let frameEl = $state<HTMLDivElement | null>(null);
  let readerEl = $state<HTMLDivElement | null>(null);
  let pageEl = $state<HTMLDivElement | null>(null);
  let hostEl = $state<HTMLDivElement | null>(null);
  let bridgeEl = $state<HTMLDivElement | null>(null);
  let pageTurnStage = $state<PageTurnStage>();

  let viewportWidth = $state(typeof window !== "undefined" ? window.innerWidth : 1440);
  let viewportHeight = $state(typeof window !== "undefined" ? window.innerHeight : 900);
  const android = typeof navigator !== "undefined" && /\bAndroid\b/.test(navigator.userAgent);

  let chromeOpen = $state(false);
  let quickActionsOpen = $state(false);
  let progressOpen = $state(false);
  let quickActionsTrigger = $state<HTMLButtonElement | null>(null);
  let classicSettingsTrigger = $state<HTMLButtonElement>();
  let chapterTrigger = $state<HTMLButtonElement>();
  let changingTheme = $state(false);
  let runningChapter = $state<HTMLButtonElement>();
  let clockText = $state("");
  let batteryPercent = $state<number | null>(null);
  let swipeY = $state(0);
  const pullThreshold = 104;
  const notesThreshold = 84;
  let copyingSelection = false;
  let lastOverlayClosedAt = 0;
  let settingsOpen = $state(false);
  let directoryOpen = $state(false);
  let directoryTab = $state<"toc" | "bookmarks" | "search">("toc");
  let bookSearchInput = $state("");

  // Notes Workspace C1 state
  let notesMode = $state<ComponentProps<typeof NotesWorkspace>["mode"]>("closed");
  const notesVisible = $derived(notesMode === "list" || notesMode === "thread");
  let selectedRootId = $state<string | null>(null);
  let focusThread = $state(false);
  let pendingDraft = $state<Awaited<ReturnType<ReaderEngine["captureSelectionDraft"]>>>(null);
  let notesSearchThread = $state(false);

  // Scrubber live preview
  let scrubbingValue = $state<number | null>(null);

  // Dictionary Card
  let dictOpen = $state(false);
  let dictQuery = $state("");
  let dictLookup = $state<DictionaryLookup | null>(null);
  let dictLoading = $state(false);
  let dictScale = $state<DictionaryFontScale>(getDictionaryPreferences().fontScale);
  let translationOpen = $state(false);

  // Lightbox
  let lightboxPayload = $state<LightboxPayload | null>(null);
  let footnoteDialog = $state<FootnotePopover>();

  // Highlight delete confirm
  let pendingDeleteRootId = $state<string | null>(null);

  const engine = new ReaderEngine({
    contentVersion: untrack(() => book.id),
    bookTitle: untrack(() => book.title),
    callbacks: {
      getPageTurnStage: () => pageTurnStage,
      allowsPageTurnEffect: () => !chromeOpen,
      wantsFacingPages: () => !android && usesFacingPages(frameEl?.clientWidth ?? 0, window.innerWidth, window.innerHeight),
      beginVerticalSwipe,
      onToggleChrome: toggleChrome,
      onOpenNoteThread: (rootId: string) => {
        selectedRootId = rootId;
        hideChrome();
        notesMode = "thread";
      },
      onOpenLightbox: (target: HTMLElement) => {
        const tag = target.localName.toLowerCase();
        if (tag === "table") {
          lightboxPayload = { kind: "table", title: "表格预览", html: target.outerHTML };
        } else if (tag === "pre") {
          lightboxPayload = { kind: "code", title: "代码块预览", html: target.outerHTML };
        } else if (tag === "svg") {
          lightboxPayload = {
            kind: "svg",
            title: target.getAttribute("aria-label") || "矢量插图",
            html: target.outerHTML,
          };
        } else if (tag === "img") {
          const safeSrc = (target as HTMLImageElement).currentSrc || target.getAttribute("src") || "";
          const alt = (target.getAttribute("alt") || "插图").replace(/[<>&"]/g, "");
          lightboxPayload = {
            kind: "image",
            title: alt,
            html: `<img src="${safeSrc.replace(/"/g, "&quot;")}" alt="${alt}" />`,
          };
        }
      },
    },
  });

  const resolvedTheme = $derived(engine.firstScreenReady ? engine.preferences.palette : openingTheme);
  const readerTone = $derived(readerPaletteTone(resolvedTheme));
  const darkReading = $derived(readerTone === "dark");

  let readerShell: HTMLElement;
  let readerRoot = $state<HTMLDivElement>();
  const minimalChrome = $derived(uiPrefs.state.readerChromeStyle === "minimal");
  const notesGestureAvailable = $derived(minimalChrome && uiPrefs.state.gestureSwipeUpNotes &&
    engine.preferences.book.readingMode === "paged");
  const readerOverlayOpen = $derived(progressOpen || settingsOpen || directoryOpen || dictOpen || translationOpen ||
    Boolean(engine.activeFootnote || engine.footnotePending || lightboxPayload || pendingDeleteRootId));
  const showRunningMatter = $derived(engine.firstScreenReady && !engine.error &&
    !chromeOpen && !readerOverlayOpen && !notesVisible);
  const quiet = $derived(!entryBlocked && showRunningMatter);
  const pullArmed = $derived(swipeY >= pullThreshold);
  const swipeUpArmed = $derived(-swipeY >= notesThreshold);
  const lampOn = $derived(engine.isBookmarked !== pullArmed);

  $effect(() => {
    if (!showRunningMatter) return;
    const format = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    let timer: number;
    const update = () => {
      const now = new Date();
      clockText = format.format(now);
      timer = window.setTimeout(update, 60_000 - now.getTime() % 60_000);
    };
    update();
    const stopBattery = watchReaderBattery((percent) => { batteryPercent = percent; });
    return () => {
      window.clearTimeout(timer);
      stopBattery();
    };
  });

  $effect(() => {
    const bodyReady = !entryBlocked && engine.firstScreenReady && !engine.error &&
      !settingsOpen && !directoryOpen && !dictOpen && !engine.activeFootnote && !lightboxPayload &&
      !pendingDeleteRootId;
    syncSystemBarsMode(bodyReady && !chromeOpen && !notesVisible, darkReading);
    // A stored highlight is an Atha affordance, not an active WebView text selection.
    setNativeSelectionSuppressed(
      bodyReady && !translationOpen && !hideReaderA && !pendingDraft &&
      Boolean(engine.selection && !engine.selection.existingRootId),
    );
  });

  const workspaceLayout = $derived(readerWorkspaceLayout(viewportWidth, viewportHeight));
  const isCompact = $derived(workspaceLayout === "compact");
  const isMediumLandscape = $derived(workspaceLayout === "split");
  const isWideLandscape = $derived(workspaceLayout === "three");

  const hideReaderA = $derived(
    (isMediumLandscape && notesMode === "thread") ||
      (isWideLandscape && notesMode === "thread" && focusThread),
  );

  const displayPercent = $derived(scrubbingValue ?? engine.percent ?? 0);

  $effect(() => {
    const screen = engine.error ? "error" : engine.firstScreenReady ? "ready" : null;
    if (screen) untrack(() => onScreenState(screen));
  });

  $effect(() => {
    const report = onOpeningPaper;
    if (!report || !paperEl || !frameEl || !readerEl || !pageEl) return;
    const paper = paperEl, frame = frameEl, reader = readerEl, page = pageEl;
    const observer = new ResizeObserver(() => {
      const bounds = frame.getBoundingClientRect();
      const column = page.getBoundingClientRect();
      const laidOut = reader.getBoundingClientRect();
      // After an IME / safe-area resize the frame can lead the paginated reader.
      if (!bounds.width || !bounds.height || !column.width || !column.height ||
        Math.abs(laidOut.width - bounds.width) > 1 || Math.abs(laidOut.height - bounds.height) > 1) return;
      const scale = laidOut.width / reader.offsetWidth;
      const padding = getComputedStyle(reader);
      // The paper includes the running head and foot, and the column's own margins.
      const left = Math.max(bounds.left, column.left - parseFloat(padding.paddingLeft) * scale);
      const right = Math.min(bounds.right, column.right + parseFloat(padding.paddingRight) * scale);
      if (right > left) report({ left, top: paper.getBoundingClientRect().top, width: right - left });
    });
    observer.observe(frame);
    observer.observe(reader);
    observer.observe(page);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (entryBlocked || (!engine.firstScreenReady && !engine.error)) return;
    // Don't steal focus if the reader already moved into an interactive control.
    if (document.activeElement === document.body) readerShell?.focus({ preventScroll: true });
  });

  // Observe the frame, including when outro panes are removed after the Svelte update.
  $effect(() => {
    if (!engine.ready || !frameEl) return;
    if (hideReaderA) {
      engine.invalidateViewportLayout();
      return;
    }
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!hideReaderA) void engine.resizeLayout();
      });
    });
    observer.observe(frameEl);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  });

  onMount(() => {
    const unregisterBack = registerBackHandler(handleBackAction);
    const onResize = () => {
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
    };
    const onPageHide = () => {
      engine.flushOnExit();
    };
    window.__athaFlushOnExit = () => engine.flushOnExit();
    window.addEventListener("resize", onResize);
    const onOutsideBody = (event: Event) => {
      if (!hostEl || !event.composedPath().includes(hostEl)) setNativeSelectionSuppressed(false);
    };
    // An input or another surface may start its native menu before selectionchange arrives.
    if (window.AthaSystemBars) {
      window.addEventListener("pointerdown", onOutsideBody, true);
      window.addEventListener("focusin", onOutsideBody, true);
    }
    const selectionFrame = !android ? frameEl : null;
    selectionFrame?.addEventListener("pointerdown", handleDesktopSelectionPress, true);
    selectionFrame?.addEventListener("contextmenu", handleReaderContextMenu);
    window.addEventListener("pagehide", onPageHide);

    void (async () => {
      if (frameEl && readerEl && pageEl && hostEl && bridgeEl) {
        await engine.mount({
          frame: frameEl,
          reader: readerEl,
          page: pageEl,
          host: hostEl,
          bridgeRoot: bridgeEl,
          isBodyVisible: () => !hideReaderA,
          manifestPath,
          initialJump,
        });

        if (initialJump && engine.initialJumpLocated) {
          selectedRootId = initialJump.rootMessageId;
          notesMode = "thread";
        }
      }
    })();

    return () => {
      unregisterBack();
      if (window.__athaFlushOnExit) {
        delete window.__athaFlushOnExit;
      }
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointerdown", onOutsideBody, true);
      window.removeEventListener("focusin", onOutsideBody, true);
      selectionFrame?.removeEventListener("pointerdown", handleDesktopSelectionPress, true);
      selectionFrame?.removeEventListener("contextmenu", handleReaderContextMenu);
      setNativeSelectionSuppressed(false);
      window.removeEventListener("pagehide", onPageHide);
    };
  });

  onDestroy(() => {
    engine.destroy();
  });

  function formatShortDuration(ms: number): string {
    if (ms <= 0) return "0分";
    const mins = Math.max(1, Math.round(ms / 60000));
    if (mins < 60) return `${mins}分`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}时${m}分` : `${h}时`;
  }

  function handleDesktopSelectionPress(event: PointerEvent) {
    if (!event.isPrimary || event.pointerType !== "mouse") return;
    if (event.button === 2) {
      // Keep the current selection; a secondary press must not make a new one.
      event.preventDefault();
    } else if (event.button === 0) {
      engine.dismissStoredHighlightOutside(event.clientX, event.clientY);
    }
  }

  function handleReaderContextMenu(event: MouseEvent) {
    if (event instanceof PointerEvent && event.pointerType && event.pointerType !== "mouse") return;
    event.preventDefault();
    engine.openSelectionActionsAt(event.clientX, event.clientY);
  }

  async function handleLookupSelection() {
    const sel = engine.selection;
    if (!sel) return;
    const text = sel.text.slice(0, 64);
    dictQuery = text;
    dictOpen = true;
    dictLoading = true;
    try {
      const dicts = await listOfflineDictionaries();
      const prefs = getDictionaryPreferences();
      const dictId = prefs.dictionaryId || dicts[0]?.id || "";
      dictLookup = await lookupOfflineWord(dictId, text);
    } finally {
      dictLoading = false;
    }
  }

  async function handleHighlightOnly() {
    await engine.createHighlightFromSelection("");
  }

  async function handleDiscussSelection() {
    const sel = engine.selection;
    if (!sel) return;
    hideChrome();
    if (sel.existingRootId) {
      pendingDraft = null;
      selectedRootId = sel.existingRootId;
      notesMode = "thread";
      engine.selection = null;
      return;
    }
    const draft = await engine.captureSelectionDraft();
    if (!draft) {
      engine.showToast("未能保留原文选区，请重试");
      return;
    }
    if (engine.selection !== sel) return;
    pendingDraft = draft;
    engine.clearSelection();
    selectedRootId = null;
    notesMode = "thread";
  }

  async function handleCopySelection() {
    if (copyingSelection) return;
    copyingSelection = true;
    try {
      if (await engine.copySelection()) engine.showToast("已复制");
    } catch {
      engine.showToast("未能复制，请重试");
    } finally {
      copyingSelection = false;
    }
  }

  function hideChrome() {
    quickActionsOpen = false;
    progressOpen = false;
    chromeOpen = false;
    scrubbingValue = null;
  }

  function toggleChrome() {
    if (readerOverlayOpen || entryBlocked) return;
    if (quickActionsOpen) quickActionsOpen = false;
    else if (chromeOpen) hideChrome();
    else {
      pageTurnStage?.stop();
      chromeOpen = true;
    }
  }

  function beginVerticalSwipe() {
    const eligible = () => quiet && !engine.selection && engine.sessionState === "layout-stable" &&
      engine.preferences.book.readingMode === "paged";
    if (!eligible() || (!uiPrefs.state.gesturePullBookmark && !notesGestureAvailable)) return;
    return (phase: "move" | "end" | "cancel", deltaY: number) => {
      if (phase === "cancel" || !eligible()) {
        swipeY = 0;
        return;
      }
      const pull = deltaY > 0 && uiPrefs.state.gesturePullBookmark;
      const notes = deltaY < 0 && notesGestureAvailable;
      if (phase === "move") {
        swipeY = pull || notes ? deltaY : 0;
      } else {
        swipeY = 0;
        if (pull && deltaY >= pullThreshold) void engine.toggleBookmark();
        if (notes && -deltaY >= notesThreshold) openNotesList();
      }
    };
  }

  function openNotesList() {
    hideChrome();
    // An explicit new opening must not inherit another panel's Back debounce.
    lastOverlayClosedAt = 0;
    if (notesMode === "reading-source") {
      notesMode = "thread";
    } else if (notesMode === "closed") {
      notesMode = "list";
    } else {
      closeNotesWorkspace();
    }
  }

  function closeNotesWorkspace() {
    pendingDraft = null;
    focusThread = false;
    notesMode = "closed";
  }

  async function jumpFromNotes(canonicalLocator: string) {
    const selected = selectedRootId;
    if (await engine.jumpToLocator(canonicalLocator) &&
      notesMode === "thread" && selectedRootId === selected && (isCompact || hideReaderA)) {
      notesMode = "reading-source";
      readerShell?.focus({ preventScroll: true });
    }
  }

  function openDirectory(tab: "toc" | "bookmarks" | "search") {
    directoryTab = tab;
    directoryOpen = true;
    hideChrome();
  }

  function openReaderSettings() {
    quickActionsOpen = false;
    settingsOpen = true;
  }

  function finishReaderSettings() {
    lastOverlayClosedAt = Date.now();
    const trigger = minimalChrome ? quickActionsTrigger : classicSettingsTrigger;
    (trigger ?? chapterTrigger ?? readerShell)?.focus({ preventScroll: true });
  }

  function finishProgress() {
    scrubbingValue = null;
    lastOverlayClosedAt = Date.now();
  }

  function useClassicChrome() {
    quickActionsOpen = false;
    uiPrefs.update({ readerChromeStyle: "classic" });
    void tick().then(() => chapterTrigger?.focus({ preventScroll: true }));
  }

  async function toggleDayNight() {
    if (changingTheme) return;
    const { dayTheme = DEFAULT_DAY_THEME, nightTheme = DEFAULT_NIGHT_THEME } = engine.preferences.application;
    const theme = darkReading ? dayTheme : nightTheme;
    changingTheme = true;
    try {
      await engine.updatePreferences("application", { theme });
    } catch {
      engine.showToast("未能切换阅读主题，请重试");
    } finally {
      changingTheme = false;
    }
  }

  function setTranslationOpen(open: boolean) {
    translationOpen = open;
    if (!open) lastOverlayClosedAt = Date.now();
  }

  function handleBackAction(source: BackSource): boolean {
    if (entryBlocked) return false;
    if (translationOpen) {
      setTranslationOpen(false);
      return true;
    }
    if (engine.activeFootnote && footnoteDialog) {
      // Escape uses the native dialog cancellation; the Android bridge calls close directly.
      if (source === "escape") return false;
      footnoteDialog.close();
      return true;
    }
    if (engine.footnotePending) {
      engine.dismissFootnote();
      return true;
    }
    if (lightboxPayload) {
      lightboxPayload = null;
    } else if (pendingDeleteRootId) {
      pendingDeleteRootId = null;
    } else if (settingsOpen) {
      settingsOpen = false;
      lastOverlayClosedAt = Date.now();
    } else if (directoryOpen) {
      directoryOpen = false;
      lastOverlayClosedAt = Date.now();
    } else if (dictOpen) {
      dictOpen = false;
    } else if (progressOpen) {
      progressOpen = false;
      finishProgress();
    } else if (quickActionsOpen) {
      quickActionsOpen = false;
    } else if (Date.now() - lastOverlayClosedAt < 120) {
      // Absorb duplicate dismissals, but never block a newly opened overlay.
      return true;
    } else if (engine.selection) {
      engine.clearSelection();
    } else if (notesVisible) {
      if (notesMode === "thread" && (isCompact || notesSearchThread)) {
        notesMode = "list";
        focusThread = false;
        pendingDraft = null;
      } else {
        closeNotesWorkspace();
      }
    } else if (chromeOpen) {
      hideChrome();
    } else if (source === "back" || (!engine.firstScreenReady && !engine.error)) {
      onBackToShelf();
    } else {
      return false;
    }
    return true;
  }

  function handleGlobalKeydown(event: KeyboardEvent) {
    if (entryBlocked || !engine.firstScreenReady || readerOverlayOpen || event.defaultPrevented) return;
    const target = event.target as Element | null;
    const isEditing = Boolean(
      target?.closest("input, textarea, select, [contenteditable], .ProseMirror, .cm-editor"),
    );

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      openDirectory("search");
      return;
    }

    if (!isEditing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key.toLowerCase() === "h") {
        event.preventDefault();
        toggleChrome();
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        openNotesList();
      }
    }
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<main
  class="reader-shell"
  bind:this={readerShell}
  tabindex="-1"
  aria-label="分页阅读器"
  aria-busy={!engine.firstScreenReady && !engine.error ? "true" : "false"}
>
<div
  class="reader-root"
  bind:this={readerRoot}
  data-reader-theme={resolvedTheme}
  data-reader-tone={readerTone}
  data-app-theme={readerTone}
  data-opening-theme={resolvedTheme}
  data-screen-ready={engine.firstScreenReady}
>
  <div class="reader-workspace-layout">
    <!-- Region A: Reading Surface -->
    <section class="region-a" bind:this={paperEl} class:hidden-a={hideReaderA} inert={hideReaderA} aria-label="正文阅读区">
      <div class="reader-frame" bind:this={frameEl}>
        <div class="reader" style:--pull-translation={`${Math.min(96, Math.max(0, swipeY) * 0.58)}px`}
          class:pulling={swipeY > 0} bind:this={readerEl}>
          <div class="page" bind:this={pageEl}>
            <div
              class="reader-content-host"
              bind:this={hostEl}
              data-annotation-highlight={`${uiPrefs.state.annotationHighlightColor}-${uiPrefs.state.annotationHighlightStrength}`}
            ></div>
          </div>
        </div>
      </div>

      <div class="kernel-bridge" bind:this={bridgeEl} hidden aria-hidden="true"></div>

      {#if engine.error}
        <div class="error-overlay" role="alert">
          <div class="error-card glass-popover">
            <h2>无法渲染本书章节</h2>
            <p>错误代码：{engine.error}</p>
            <button id="error-back" type="button" class="accent-btn" onclick={onBackToShelf}>返回书架</button>
          </div>
        </div>
      {/if}

      {#if showRunningMatter}
        <header class="running-head">
          <button bind:this={runningChapter} type="button" class="running-chapter"
            aria-label={`${engine.chapterLabel}，打开目录`} onclick={() => openDirectory("toc")}>
            <span>{engine.chapterLabel}</span>
            <FluentIcon name="text-bullet-list-tree" size={14} />
          </button>
          {#if engine.isBookmarked}
            <FluentIcon name="bookmark-filled" size={14} aria-label="当前页已加书签" />
          {/if}
        </header>
        <footer class="running-foot tabular">
          <div class="running-power">
            <time>{clockText}</time>
            {#if batteryPercent !== null}
              <span class="battery-status" aria-label={`电量 ${batteryPercent}%`}>
                <FluentIcon name="battery-0" size={15} />{batteryPercent}%
              </span>
            {/if}
          </div>
          <span>本节 {engine.page + 1}/{engine.pages} 页 <span class="dot-sep">·</span> {engine.percent ?? 0}%</span>
        </footer>
      {/if}

      <PageTurnStage paper={paperEl} bind:this={pageTurnStage} />

      {#if swipeY > 0}
        <div class="bookmark-lamp" class:lit={lampOn} aria-hidden="true">
          <span class="lamp-cord" style:height={`${Math.min(108, 10 + swipeY * 0.65)}px`}></span>
          <span class="lamp-bulb"><FluentIcon name="lightbulb" size={21} /></span>
          <span class="gesture-caption">
            {pullArmed
              ? engine.isBookmarked ? "松开取消书签" : "松开添加书签"
              : "下拉书签"}
          </span>
        </div>
      {:else if swipeY < 0}
        <div class="notes-swipe" aria-hidden="true" style:translate={`-50% ${Math.max(-30, swipeY * 0.26)}px`}>
          <FluentIcon name="comment" size={16} />
          {swipeUpArmed ? "松开打开笔记" : "上滑打开笔记"}
        </div>
      {/if}

      <div class="reader-toast" class:above-chrome={chromeOpen} role="status">
        {#if engine.statusToast && !readerOverlayOpen}
          <span>{engine.statusToast}</span>
        {/if}
      </div>

      {#snippet themeIcon(size: number)}
        {#if darkReading}<FluentIcon name="weather-sunny" {size} />{:else}<FluentIcon name="weather-moon" {size} />{/if}
      {/snippet}

      {#snippet progressControls(byChapter: boolean)}
        <div class="scrub-row">
          <button type="button" class="island-icon-btn" aria-label={byChapter ? "上一章" : "上一页"}
            disabled={byChapter ? engine.sectionIndex <= 0 : !engine.canPrev}
            onclick={() => void (byChapter ? engine.goToAdjacentSection(-1) : engine.previousPage())}>
            <FluentIcon name="chevron-left" size={20} />
          </button>
          <div class="scrubber-wrap">
            {#if scrubbingValue !== null}
              <div class="scrub-callout glass-popover tabular">{scrubbingValue}%</div>
            {/if}
            <Slider.Root type="single" min={0} max={100} step={1} value={displayPercent}
              onValueChange={(v) => (scrubbingValue = v)}
              onValueCommit={(v) => { scrubbingValue = null; void engine.goToProgressPercent(v); }}
              class="atha-slider" aria-label="全书阅读进度">
              <span class="atha-slider-track">
                <Slider.Range class="atha-slider-range" />
              </span>
              <Slider.Thumb index={0} class="atha-slider-thumb" />
            </Slider.Root>
          </div>
          <button type="button" class="island-icon-btn" aria-label={byChapter ? "下一章" : "下一页"}
            disabled={byChapter ? engine.sectionIndex + 1 >= engine.sectionCount : !engine.canNext}
            onclick={() => void (byChapter ? engine.goToAdjacentSection(1) : engine.nextPage())}>
            <FluentIcon name="chevron-right" size={20} />
          </button>
        </div>
      {/snippet}

      {#snippet progressPanel()}
        <Popover.ContentStatic class="reader-progress-panel glass-popover" aria-label="阅读进度">
          <div class="progress-heading">
            <strong>阅读进度</strong>
            <button type="button" class="island-icon-btn" aria-label="关闭阅读进度"
              onclick={() => { progressOpen = false; finishProgress(); }}><FluentIcon name="dismiss" size={18} /></button>
          </div>
          {@render progressControls(false)}
          <div class="stats-strip tabular">
            <span>{engine.progressPosition} <span class="dot-sep" aria-hidden="true">·</span> {engine.percent ?? 0}%</span>
            <span>今日 {formatShortDuration(engine.stats.todayMs)}</span>
            <span class="hide-xs">本书 {formatShortDuration(engine.stats.bookMs)}</span>
            <span class="hide-xs">连续 {engine.stats.streakDays} 天</span>
          </div>
        </Popover.ContentStatic>
      {/snippet}

      {#if chromeOpen}
        <div class="reader-controls" data-chrome={minimalChrome ? "minimal" : "classic"}>
          <header class="top-island glass-island">
            <button id="reader-back" type="button" class="island-btn" aria-label="返回书架" onclick={onBackToShelf}>
              <FluentIcon name="arrow-left" size={21} /><span class="btn-text">书架</span>
            </button>
            <button type="button" class="island-title" bind:this={chapterTrigger}
              aria-label={engine.chapterLabel + "，打开目录"} onclick={() => openDirectory("toc")}>
              <span class="island-chapter">{engine.chapterLabel}</span>
              <span class="island-book">{engine.bookTitle || book.title}</span>
            </button>
            <div class="island-right">
              {#if minimalChrome}
                {#if !notesGestureAvailable}
                  <button type="button" class="island-icon-btn" aria-label="打开笔记与对话" onclick={openNotesList}>
                    <FluentIcon name="comment" size={20} />
                  </button>
                {/if}
                <Popover.Root bind:open={quickActionsOpen} onOpenChange={(next) => {
                  if (!next) lastOverlayClosedAt = Date.now();
                }}>
                  <Popover.Trigger bind:ref={quickActionsTrigger} class="island-icon-btn" aria-label="更多阅读操作">
                    <FluentIcon name="more-horizontal" size={22} />
                  </Popover.Trigger>
                  <Popover.Content sideOffset={12} align="end" collisionPadding={12}
                    class="reader-quick-actions glass-popover" aria-label="更多阅读操作"
                    onCloseAutoFocus={(event) => {
                      if (settingsOpen || !chromeOpen || !minimalChrome) event.preventDefault();
                    }}>
                    <button type="button" onclick={openReaderSettings}><FluentIcon name="text-font" size={18} />样式设置</button>
                    <button type="button" class="quick-switch" onclick={useClassicChrome}><FluentIcon name="layout-column-two" size={18} />退出极简模式</button>
                  </Popover.Content>
                </Popover.Root>
              {:else}
                <button type="button" class="island-icon-btn" class:active-tint={engine.isBookmarked}
                  aria-label={engine.isBookmarked ? "取消当前页书签" : "添加当前页书签"}
                  aria-pressed={engine.isBookmarked} onclick={() => void engine.toggleBookmark()}>
                  <FluentIcon name={engine.isBookmarked ? "bookmark-filled" : "bookmark"} size={21} />
                </button>
              {/if}
            </div>
          </header>
          <footer class="bottom-island glass-island">
            <Popover.Root bind:open={progressOpen} onOpenChange={(next) => { if (!next) finishProgress(); }}>
              {#if minimalChrome}
                {@render progressControls(true)}
                <Popover.Trigger class="minimal-progress tabular"
                  aria-label={`进度：${engine.progressPosition}，${engine.percent ?? 0}%`}>
                  <span>{engine.progressPosition} <span class="dot-sep" aria-hidden="true">·</span> {engine.percent ?? 0}%</span>
                  <FluentIcon name="chevron-up" size={13} />
                </Popover.Trigger>
              {:else}
                <div class="classic-dock-row">
                  <button type="button" class="dock-action" aria-label="目录与全书搜索" onclick={() => openDirectory("toc")}>
                    <FluentIcon name="text-bullet-list-tree" size={21} /><span>目录</span>
                  </button>
                  <button type="button" class="dock-action" aria-label="打开笔记与对话" onclick={openNotesList}>
                    <FluentIcon name="comment" size={21} /><span>笔记</span>
                    {#if engine.roots.length > 0}<span class="notes-badge tabular">{engine.roots.length}</span>{/if}
                  </button>
                  <Popover.Trigger class="dock-action" aria-label="进度"><FluentIcon name="gauge" size={21} /><span>进度</span></Popover.Trigger>
                  <button type="button" class="dock-action" aria-label={darkReading ? "切换日间模式" : "切换夜间模式"}
                    disabled={changingTheme} onclick={() => void toggleDayNight()}>
                    {@render themeIcon(21)}<span>{darkReading ? "日间" : "夜间"}</span>
                  </button>
                  <button type="button" class="dock-action" bind:this={classicSettingsTrigger}
                    aria-label="排版与主题设置" onclick={openReaderSettings}>
                    <FluentIcon name="text-font" size={21} /><span>样式</span>
                  </button>
                </div>
              {/if}
              {@render progressPanel()}
            </Popover.Root>
          </footer>
        </div>
      {/if}
    </section>

    <!-- Regions B & C: C1 Conversation Workspace -->
    <NotesWorkspace
      {engine}
      mode={notesMode}
      {selectedRootId}
      {pendingDraft}
      {viewportWidth}
      {viewportHeight}
      {focusThread}
      bind:searchThread={notesSearchThread}
      onSelectRoot={(id) => {
        pendingDraft = null;
        selectedRootId = id;
        notesMode = "thread";
      }}
      onBackToList={() => {
        pendingDraft = null;
        focusThread = false;
        notesMode = "list";
      }}
      onClose={closeNotesWorkspace}
      onJumpToSource={(locator) => void jumpFromNotes(locator)}
      onToggleFocusThread={() => {
        focusThread = !focusThread;
      }}
      onCancelDraft={() => {
        pendingDraft = null;
        engine.clearSelection();
        if (engine.roots.length > 0 && !selectedRootId) {
          selectedRootId = engine.roots[0].id;
        } else if (engine.roots.length === 0) {
          notesMode = "list";
        }
      }}
    />
  </div>

  <!-- Floating Selection Capsule -->
  {#if engine.selection && !pendingDraft && !translationOpen}
    <SelectionPill
      selection={engine.selection}
      onHighlight={() => void handleHighlightOnly()}
      onDiscuss={() => void handleDiscussSelection()}
      onLookup={() => void handleLookupSelection()}
      onTranslate={() => (translationOpen = true)}
      onCopy={() => void handleCopySelection()}
      onDelete={engine.selection.existingRootId
        ? () => {
            pendingDeleteRootId = engine.selection?.existingRootId ?? null;
          }
        : undefined}
    />
  {/if}

  <Dialog.Root bind:open={() => translationOpen, setTranslationOpen}>
    <Dialog.Portal to={readerRoot}>
      <Dialog.Overlay class="atha-dialog-overlay" />
      <Dialog.Content class="atha-dialog-content translation-panel" onCloseAutoFocus={(event) => {
        event.preventDefault();
        readerShell?.focus({ preventScroll: true });
      }}>
        <header class="translation-heading">
          <Dialog.Title class="translation-title">翻译</Dialog.Title>
          <Dialog.Close class="icon-btn translation-close" aria-label="关闭翻译">
            <FluentIcon name="dismiss" size={18} />
          </Dialog.Close>
        </header>
        <Dialog.Description class="translation-status">暂未接入翻译</Dialog.Description>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>

  <!-- Offline Dictionary Card -->
  {#if dictOpen}
    <DictionaryCard
      query={dictQuery}
      lookup={dictLookup}
      loading={dictLoading}
      fontScale={dictScale}
      onScaleChange={(s) => (dictScale = s)}
      onClose={() => (dictOpen = false)}
    />
  {/if}

  {#if engine.activeFootnote}
    <FootnotePopover
      bind:this={footnoteDialog}
      footnote={engine.activeFootnote}
      onClose={() => engine.dismissFootnote()}
      onJump={() => void engine.jumpToActiveFootnote()}
    />
  {/if}

  <!-- Lightbox for SVG/Tables/Code/Images -->
  <StructuredLightbox
    payload={lightboxPayload}
    colorScheme={readerTone}
    onClose={() => (lightboxPayload = null)}
  />

  <!-- C2 Reader Settings Dialog -->
  <ReaderSettingsDialog
    bind:open={settingsOpen}
    onClosed={finishReaderSettings}
    {engine}
    bookTitle={book.title}
    portalTarget={readerRoot}
  />

  <!-- Directory / Bookmarks / Search Dialog -->
  <Dialog.Root bind:open={directoryOpen}>
    <Dialog.Portal to={readerRoot}>
      <Dialog.Overlay forceMount>
        {#snippet child({ props, open: isOpen })}
          {#if isOpen}
            <div {...props} class="atha-dialog-overlay" transition:fade={{ duration: reducedMotion.current ? 0 : 150 }}></div>
          {/if}
        {/snippet}
      </Dialog.Overlay>
      <Dialog.Content forceMount onCloseAutoFocus={(event) => {
        if (!quiet) return;
        event.preventDefault();
        void tick().then(() => (runningChapter ?? readerShell)?.focus({ preventScroll: true }));
      }}>
        {#snippet child({ props, open: isOpen })}
          {#if isOpen}
            <div
              {...props}
              class="atha-dialog-content wide reader-sheet directory-dialog"
              aria-label="目录、书签与全书搜索"
              transition:scale={{ start: 0.96, duration: reducedMotion.current ? 0 : 190, easing: cubicOut }}
              onpointerdown={(e) => e.stopPropagation()}
            >
              <div class="dir-head">
                <div class="dir-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={directoryTab === "toc"}
                    class="dir-tab"
                    class:active={directoryTab === "toc"}
                    onclick={() => (directoryTab = "toc")}
                  >
                    目录
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={directoryTab === "bookmarks"}
                    class="dir-tab"
                    class:active={directoryTab === "bookmarks"}
                    onclick={() => (directoryTab = "bookmarks")}
                  >
                    书签 ({engine.bookmarks.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={directoryTab === "search"}
                    class="dir-tab"
                    class:active={directoryTab === "search"}
                    onclick={() => (directoryTab = "search")}
                  >
                    全书搜索
                  </button>
                </div>
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="关闭目录"
                  onclick={() => (directoryOpen = false)}
                >
                  <FluentIcon name="dismiss" size={18} />
                </button>
              </div>

              {#if directoryTab === "toc"}
                {#if engine.toc.length === 0}
                  <div class="dir-empty">本书未提供章节目录。</div>
                {:else}
                  <ReaderDirectoryToc
                    entries={engine.toc}
                    activeIndex={engine.tocIndex}
                    onSelect={(index) => {
                      void engine.goToToc(index);
                      directoryOpen = false;
                    }}
                  />
                {/if}
              {:else if directoryTab === "bookmarks"}
                <div class="dir-list">
                  <div class="bm-toolbar">
                    <button
                      type="button"
                      class="pill-btn"
                      onclick={() => void engine.toggleBookmark()}
                    >
                      <FluentIcon name="bookmark" size={14} />
                      <span>{engine.isBookmarked ? "取消当前页书签" : "添加当前页书签"}</span>
                    </button>
                  </div>
                  {#if engine.bookmarks.length === 0}
                    <div class="dir-empty">尚未添加任何书签。</div>
                  {:else}
                    {#each engine.bookmarks as bm (bm.id)}
                      <div class="bm-row">
                        <button
                          type="button"
                          class="bm-jump"
                          onclick={() => {
                            void engine.jumpToBookmark(bm.id);
                            directoryOpen = false;
                          }}
                        >
                          <FluentIcon name="bookmark" size={14} />
                          <span>{bm.label}</span>
                        </button>
                        <button
                          type="button"
                          class="icon-btn"
                          aria-label="移除书签"
                          onclick={() => void engine.removeBookmarkById(bm.id)}
                        >
                          <FluentIcon name="delete" size={14} />
                        </button>
                      </div>
                    {/each}
                  {/if}
                </div>
              {:else}
                <div class="search-pane">
                  <form
                    class="search-form-row"
                    onsubmit={(e) => {
                      e.preventDefault();
                      void engine.runBookSearch(bookSearchInput);
                    }}
                  >
                    <div class="well-input dir-search-input">
                      <FluentIcon name="search" size={15} />
                      <input
                        type="search"
                        aria-label="搜索本书正文"
                        placeholder="输入关键词回车检索全书…"
                        bind:value={bookSearchInput}
                      />
                    </div>
                    <button type="submit" class="accent-btn">搜索</button>
                  </form>

                  <div class="dir-list">
                    {#if engine.searchStatus === "searching"}
                      <div class="dir-empty">正在检索全书章节…</div>
                    {:else if engine.searchStatus === "error"}
                      <div class="dir-empty">{engine.searchError ?? "搜索失败"}</div>
                    {:else if engine.searchStatus === "complete" && engine.searchResults.length === 0}
                      <div class="dir-empty">未找到匹配的正文内容。</div>
                    {:else}
                      {#each engine.searchResults as hit (hit.id)}
                        <button
                          type="button"
                          class="search-hit-row"
                          onclick={() => {
                            void engine.jumpToSearchHit(hit);
                            directoryOpen = false;
                          }}
                        >
                          <div class="hit-chapter">{hit.sectionLabel}</div>
                          <div class="hit-excerpt">
                            {hit.excerptSegments.before}<mark>{hit.excerptSegments.match}</mark>{hit.excerptSegments.after}
                          </div>
                        </button>
                      {/each}
                    {/if}
                  </div>
                </div>
              {/if}
            </div>
          {/if}
        {/snippet}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>

  <ConfirmDialog
    open={Boolean(pendingDeleteRootId)}
    onCancel={() => (pendingDeleteRootId = null)}
    title="删除这段原文标注与对话？"
    description="将隐藏该段高亮及关联对话消息（历史快照记录仍以墓碑形式安全保留）。"
    confirmLabel="确认删除"
    destructive
    onConfirm={async () => {
      if (pendingDeleteRootId) {
        await engine.deleteRootNote(pendingDeleteRootId);
        pendingDeleteRootId = null;
      }
    }}
  />
</div>
</main>

<style>
  .reader-shell {
    width: 100%;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
  }

  .reader-controls {
    position: absolute;
    inset: 0;
    z-index: 35;
    pointer-events: none;
  }

  .reader-controls :is(.top-island, .bottom-island) {
    pointer-events: auto;
  }

  .reader-root {
    width: 100%;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
    --reader-canvas: var(--opening-canvas);
    background: var(--opening-canvas);
    color: var(--ink-primary);
  }

  .reader-root[data-reader-tone="dark"] {
    --bg-canvas: var(--opening-canvas);
    --bg-surface: #1d1c19;
    --bg-elevated: #25231f;
    --bg-well: rgba(255, 252, 246, 0.07);
    --bg-well-hover: rgba(255, 252, 246, 0.11);
    --bg-well-active: rgba(255, 252, 246, 0.16);
    --bg-pill-active: #2e2b27;
    --bg-glass: rgba(28, 27, 24, 0.84);
    --bg-glass-strong: rgba(31, 29, 26, 0.94);
    --bg-scrim: rgba(0, 0, 0, 0.54);
    --ink-primary: #ece8df;
    --ink-secondary: #b5aea2;
    --ink-muted: #9e978b;
    --accent: #d9775f;
    --accent-hover: #e28872;
    --accent-ink: #171412;
    --accent-soft: rgba(217, 119, 95, 0.18);
    --accent-soft-hover: rgba(217, 119, 95, 0.26);
    --quote-tint: #23201b;
    --shadow-island: 0 8px 24px rgba(0, 0, 0, 0.36);
    --shadow-popover: 0 12px 36px rgba(0, 0, 0, 0.48);
  }

  .reader-root[data-reader-theme="warm-dark"] {
    --bg-surface: var(--reader-warm-surface);
    --bg-elevated: var(--reader-warm-raised);
    --bg-glass: var(--reader-warm-glass);
    --bg-glass-strong: var(--reader-warm-glass-strong);
    --ink-primary: var(--opening-ink);
    --quote-tint: var(--reader-warm-quote);
  }

  .reader-workspace-layout {
    position: relative;
    display: flex;
    width: 100%;
    height: 100%;
    overflow: hidden;
    padding: var(--safe-area-top) var(--safe-area-right) var(--safe-area-bottom) var(--safe-area-left);
  }

  .region-a {
    /* Rails stay the same height from opening through both chrome modes.
       Pagination measures the frame inside them, never the sheet or chrome. */
    --reader-head: 68px;
    --reader-foot: 88px;
    position: relative;
    padding-block: var(--reader-head) var(--reader-foot);
    flex: 1;
    min-width: 0;
    height: 100%;
  }

  .reader-frame > .reader:not([data-reading-mode="scroll"]) {
    padding-block: max(0px, calc(var(--reader-pad-y, 48px) - 36px * var(--reader-dpr, 1)));
    touch-action: pan-x pinch-zoom;
    translate: 0 var(--pull-translation);
    transition: translate 230ms var(--ease-spring);
  }

  .reader-frame > .reader[data-reader-spread] {
    padding-block: calc(24px * var(--reader-dpr, 1));
  }

  .reader-frame > .reader.pulling {
    transition: none;
  }

  .running-head,
  .running-foot {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: calc(100% - 40px);
    max-width: 760px;
    left: 50%;
    translate: -50% 0;
    color: var(--ink-muted);
    font-size: 12px;
  }

  .running-head {
    bottom: calc(100% - var(--reader-head));
  }

  .running-chapter {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    min-width: 44px;
    max-width: 100%;
    font-weight: 500;
  }

  .running-chapter span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .running-chapter :global(svg) {
    flex-shrink: 0;
  }

  .running-chapter:is(:hover, :focus-visible) {
    color: var(--ink-primary);
  }

  .running-foot {
    top: calc(100% - var(--reader-foot) + 14px);
    min-height: 22px;
  }

  .running-power,
  .battery-status {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .battery-status {
    gap: 4px;
  }

  .bookmark-lamp {
    position: absolute;
    z-index: 40;
    top: 0;
    right: 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 132px;
    pointer-events: none;
  }

  .lamp-cord {
    width: 2px;
    background: var(--ink-muted);
  }

  .lamp-bulb {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background: var(--bg-surface);
    color: var(--ink-secondary);
    box-shadow: var(--shadow-sm);
  }

  .lit .lamp-bulb {
    color: var(--warning);
    background: var(--bg-elevated);
    box-shadow: 0 3px 18px var(--warning-soft);
  }

  .gesture-caption,
  .notes-swipe {
    color: var(--ink-primary);
    background: var(--bg-surface);
    border-radius: var(--radius-pill);
    box-shadow: var(--shadow-sm);
    padding: 7px 12px;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }

  .gesture-caption {
    margin-top: 8px;
  }

  .notes-swipe {
    position: absolute;
    z-index: 40;
    bottom: 20px;
    left: 50%;
    display: flex;
    align-items: center;
    gap: 7px;
    pointer-events: none;
  }

  .region-a.hidden-a {
    /* Give B+C the whole workspace without destroying A's columns or scroll position.
       Explicit source jumps can still resolve against the last visible pagination. */
    position: absolute;
    inset: var(--safe-area-top) var(--safe-area-right) var(--safe-area-bottom) var(--safe-area-left);
    height: auto;
    visibility: hidden;
    opacity: 0;
  }

  .error-overlay {
    position: absolute;
    inset: 0;
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: var(--bg-scrim);
  }

  .error-card {
    padding: 26px;
    border-radius: var(--radius-xl);
    max-width: 380px;
    text-align: center;
  }

  .reader-toast {
    position: absolute;
    bottom: 14px;
    left: 50%;
    translate: -50% 0;
    z-index: 55;
    max-width: calc(100% - 24px);
    font-size: 13px;
    font-weight: 500;
    pointer-events: none;
  }

  .reader-toast span {
    display: block;
    padding: 7px 14px;
    border-radius: var(--radius-pill);
    background: var(--bg-selection-pill);
    color: var(--ink-selection-pill);
    box-shadow: var(--shadow-island);
  }

  .reader-toast.above-chrome {
    bottom: var(--reader-foot);
  }

  /* Floating Top & Bottom Islands */
  .top-island {
    position: absolute;
    top: 10px;
    left: 20px;
    right: 20px;
    z-index: 35;
    margin: 0 auto;
    max-width: 960px;
    min-height: 52px;
    padding: 4px 8px;
    border-radius: var(--radius-pill);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .island-right {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
    min-width: 44px;
  }

  .island-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 14px;
    border-radius: var(--radius-pill);
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-primary);
    transition: background-color 160ms var(--ease-smooth);
  }

  .island-btn:hover {
    background: var(--bg-well);
  }

  .island-icon-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    border-radius: var(--radius-pill);
    color: var(--ink-secondary);
    transition: background-color 160ms var(--ease-smooth), color 160ms var(--ease-smooth);
  }

  .island-icon-btn:hover:not(:disabled) {
    background: var(--bg-well);
    color: var(--ink-primary);
  }

  .island-icon-btn.active-tint {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .notes-badge {
    position: absolute;
    top: 4px;
    right: 3px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 10px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .island-title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    justify-content: center;
    min-height: 44px;
    border-radius: var(--radius-sm);
  }

  .island-title:hover {
    background: var(--bg-well);
  }

  .reader-controls :global(.reader-quick-actions) {
    padding: 6px;
    border-radius: var(--radius-md);
    width: min(252px, var(--bits-popover-content-available-width, 252px));
    max-height: var(--bits-popover-content-available-height, 70dvh);
    overflow: auto;
  }

  .reader-controls :global(.reader-quick-actions button) {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    min-height: 44px;
    padding: 0 10px;
    border-radius: var(--radius-xs);
    text-align: left;
  }

  .reader-controls :global(.reader-quick-actions button:not(:disabled):hover) {
    background: var(--bg-well);
  }

  .reader-controls :global(.reader-quick-actions button svg) {
    flex: none;
  }

  .quick-switch {
    color: var(--accent);
  }

  .island-chapter {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .island-book {
    font-size: 11px;
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .bottom-island {
    position: absolute;
    bottom: 6px;
    left: 20px;
    right: 20px;
    z-index: 35;
    margin: 0 auto;
    max-width: 720px;
    padding: 5px 12px 7px;
    border-radius: var(--radius-xl);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .classic-dock-row {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 4px;
  }

  .classic-dock-row :global(.dock-action) {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 52px;
    padding: 4px 0;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    color: var(--ink-secondary);
    font-size: 12px;
    font-weight: 600;
  }

  .classic-dock-row :global(.dock-action:not(:disabled):hover),
  .classic-dock-row :global(.dock-action[aria-expanded="true"]) {
    background: var(--bg-well-hover);
    color: var(--ink-primary);
  }

  .reader-controls :global(.reader-progress-panel) {
    position: absolute;
    inset-inline: 0;
    bottom: calc(100% + 8px);
    width: min(440px, 100%);
    max-height: calc(100dvh - var(--reader-head) - var(--reader-foot));
    margin-inline: auto;
    padding: 6px 12px 12px;
    overflow: auto;
    border-radius: var(--radius-md);
  }

  .progress-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-inline-start: 6px;
    font-size: 13px;
  }

  .scrub-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .scrubber-wrap {
    position: relative;
    flex: 1;
  }

  .scrubber-wrap :global(.atha-slider) {
    height: 44px;
  }

  .scrub-callout {
    position: absolute;
    bottom: calc(100% + 12px);
    left: 50%;
    translate: -50% 0;
    padding: 6px 14px;
    border-radius: var(--radius-pill);
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
  }

  .stats-strip {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 12px;
    min-height: 18px;
    font-size: 12px;
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .stats-strip :is(span, button) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .reader-controls[data-chrome="minimal"] .bottom-island {
    gap: 0;
  }

  .bottom-island :global(.minimal-progress) {
    display: inline-flex;
    align-items: center;
    align-self: center;
    gap: 5px;
    min-height: 24px;
    max-width: 100%;
    padding-inline: 12px;
    border-radius: var(--radius-pill);
    color: var(--ink-secondary);
    font-size: 12px;
  }

  .bottom-island :global(.minimal-progress > span) {
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
  }

  .bottom-island :global(.minimal-progress > svg) {
    flex: none;
  }

  .bottom-island :global(.minimal-progress:is(:hover, [aria-expanded="true"])) {
    background: var(--bg-well);
    color: var(--ink-primary);
  }

  .dot-sep {
    opacity: 0.45;
  }

  :global(.atha-dialog-content.reader-sheet) {
    inset: calc(var(--safe-area-top) + 16px) calc(var(--safe-area-right) + 16px)
      calc(var(--safe-area-bottom) + 16px) calc(var(--safe-area-left) + 16px);
    margin: auto;
    transform: none;
    width: min(640px, calc(100% - var(--safe-area-left) - var(--safe-area-right) - 32px));
    height: fit-content;
    max-height: calc(100vh - var(--safe-area-top) - var(--safe-area-bottom) - 32px);
    max-height: calc(100dvh - var(--safe-area-top) - var(--safe-area-bottom) - 32px);
    background: var(--bg-surface);
    color: var(--ink-primary);
  }

  :global(.atha-dialog-content.translation-panel) {
    inset: calc(var(--safe-area-top) + 12px) calc(var(--safe-area-right) + 12px)
      calc(var(--safe-area-bottom) + 12px) calc(var(--safe-area-left) + 12px);
    margin: auto;
    transform: none;
    width: min(280px, calc(100% - var(--safe-area-left) - var(--safe-area-right) - 24px));
    height: fit-content;
    padding: 8px 16px 18px;
    background: var(--bg-surface);
    color: var(--ink-primary);
  }

  .translation-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .translation-heading :global(.translation-title) {
    margin: 0;
    font-size: 16px;
  }

  .translation-heading :global(.translation-close) {
    flex: none;
    width: 44px;
    height: 44px;
  }

  :global(.translation-panel .translation-status) {
    margin: 0;
    font-size: 15px;
    color: var(--ink-secondary);
  }

  .dir-head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 16px;
  }

  .dir-head .icon-btn {
    min-width: 44px;
    min-height: 44px;
  }

  .dir-tabs {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    padding: 3px;
    border-radius: var(--radius-pill);
    background: var(--bg-well);
    gap: 3px;
  }

  .dir-tab {
    min-height: 44px;
    padding: 0 2px;
    border-radius: var(--radius-pill);
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-secondary);
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }

  .dir-tab.active {
    background: var(--bg-pill-active);
    color: var(--ink-primary);
    font-weight: 600;
    box-shadow: var(--shadow-xs);
  }

  .dir-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 52vh;
    overflow-y: auto;
  }

  .bm-toolbar {
    margin-bottom: 10px;
  }

  .bm-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px;
    border-radius: var(--radius-md);
  }

  .bm-row:hover {
    background: var(--bg-well);
  }

  .bm-jump {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    text-align: left;
    font-size: 14px;
  }

  .search-form-row {
    display: flex;
    gap: 10px;
    margin-bottom: 14px;
  }

  .dir-search-input {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 0 14px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .dir-search-input input {
    width: 100%;
    font-size: 14px;
  }

  .search-hit-row {
    width: 100%;
    text-align: left;
    padding: 12px 14px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    margin-bottom: 6px;
  }

  .search-hit-row:hover {
    background: var(--bg-well-hover);
  }

  .hit-chapter {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--accent);
    margin-bottom: 4px;
  }

  .hit-excerpt {
    font-size: 13.5px;
    line-height: 1.55;
  }

  .hit-excerpt :global(mark) {
    background: var(--accent-soft);
    color: var(--accent);
    border-radius: 4px;
    padding: 0 2px;
  }

  .dir-empty {
    padding: 36px 16px;
    text-align: center;
    color: var(--ink-muted);
    font-size: 13.5px;
  }

  @media (max-width: 640px) {
    :global(.atha-dialog-content.reader-sheet) {
      top: auto;
      bottom: var(--safe-area-bottom);
      left: var(--safe-area-left);
      right: var(--safe-area-right);
      margin: 0;
      transform-origin: center bottom;
      width: auto;
      height: 70vh;
      height: 70dvh;
      padding: 18px 14px;
      border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    }

    .top-island {
      left: 10px;
      right: 10px;
    }

    .bottom-island {
      left: 10px;
      right: 10px;
    }

    .btn-text,
    .hide-xs {
      display: none;
    }

    .island-btn {
      padding: 0 10px;
      min-width: 44px;
      min-height: 44px;
      justify-content: center;
    }

    .top-island {
      gap: 4px;
    }

    .island-right {
      gap: 0;
    }
  }
</style>
