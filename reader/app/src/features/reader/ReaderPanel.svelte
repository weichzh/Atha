<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Spring } from "svelte/motion";
  import { fade } from "svelte/transition";
  import { Popup } from "framework7-svelte";
  import {
    DURATION,
    SPRING_GESTURE,
    motion,
    prefersReducedMotion,
    rubberBand,
  } from "../../shared/motion.ts";
  import CapsuleSlider from "./CapsuleSlider.svelte";
  import ReaderCatalog from "./ReaderCatalog.svelte";
  import ReaderNotesPanel from "./ReaderNotesPanel.svelte";
  import ThemePanel from "./ThemePanel.svelte";
  import Typography from "./Typography.svelte";
  import Icon from "../../shared/components/Icon.svelte";
  import type { SelectionDraft } from "../../lib/data/note-drafts.ts";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";

  type PanelKind = "目录" | "进度" | "主题" | "排版" | "笔记" | "更多";

  let { engine, panel, dismiss, switchPanel, onOpenConversation, onResumeDraft }: {
    engine: ReaderEngine;
    panel: PanelKind;
    dismiss: () => void;
    switchPanel: (next: PanelKind) => void;
    onOpenConversation?: (conversationId: string, highlightMessageId?: string | null) => void;
    onResumeDraft?: (draft: SelectionDraft) => void;
  } = $props();

  let opened = $state(false);
  let closing = $state(false);
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let sheetEl: HTMLDivElement | undefined = $state();
  let catalog: ReaderCatalog | undefined = $state();
  let notesPanel: ReaderNotesPanel | undefined = $state();
  let typography: Typography | undefined = $state();
  const dragSpring = new Spring(0, SPRING_GESTURE);
  let dragging = $state(false);
  let snapping = $state(false);
  let dragPointerId: number | null = null;
  let dragStartY = 0;
  let dragStartAt = 0;
  let lastRawDelta = 0;

  const isFullscreen = $derived(panel === "目录" || panel === "笔记");
  const hasFooter = $derived(panel === "进度" || panel === "主题" || panel === "排版");

  function cancelClose() {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    closing = false;
  }

  function handleSwitch(next: PanelKind) {
    cancelClose();
    opened = true;
    switchPanel(next);
  }

  export function close() {
    if (panel === "排版" && typography?.back()) return;
    if (panel === "笔记" && notesPanel?.back()) return;
    if (isFullscreen) {
      opened = false;
      return;
    }
    if (closing) return;
    closing = true;
    opened = false;
    dragging = false;
    snapping = false;
    lastRawDelta = 0;
    void dragSpring.set(0, { instant: true });
    if (prefersReducedMotion()) dismiss();
    else closeTimer = setTimeout(() => { closeTimer = null; dismiss(); }, DURATION.panel);
  }

  let preview = $state<number | null>(null);
  let busy = $state(false);
  let error = $state("");
  const percent = $derived(preview ?? engine.percent);

  export function refreshNotes() {
    void notesPanel?.reload();
  }

  $effect(() => {
    const el = sheetEl;
    if (!el) return;
    const onTouchMove = (event: TouchEvent) => {
      if (dragPointerId !== null && event.cancelable) event.preventDefault();
    };
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => el.removeEventListener("touchmove", onTouchMove);
  });

  onMount(() => {
    void tick().then(() => {
      if (isFullscreen) opened = true;
      else requestAnimationFrame(() => (opened = true));
    });
    return () => cancelClose();
  });

  async function jump(move: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      if (await move() === false) error = "无法跳转，请重试";
      else close();
    } catch {
      error = "无法跳转，请重试";
    } finally {
      busy = false;
      preview = null;
    }
  }

  function onSheetPointerDown(event: PointerEvent) {
    if (closing || !event.isPrimary) return;
    const target = event.target as Element | null;
    if (target?.closest('[role="slider"], input, textarea, button')) return;
    const scroller = target?.closest<HTMLElement>(".scrollable");
    if (scroller && scroller.scrollHeight > scroller.clientHeight + 1 && scroller.scrollTop > 0) return;
    dragPointerId = event.pointerId;
    dragStartY = event.clientY;
    dragStartAt = performance.now();
    lastRawDelta = 0;
    dragging = false;
    snapping = false;
    void dragSpring.set(0, { instant: true });
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  function onSheetPointerMove(event: PointerEvent) {
    if (dragPointerId !== event.pointerId) return;
    const delta = event.clientY - dragStartY;
    if (!dragging && Math.abs(delta) > 6) dragging = true;
    if (dragging) {
      lastRawDelta = delta;
      const offset = delta >= 0 ? delta : rubberBand(delta, 10, 80);
      void dragSpring.set(offset, { instant: true });
    }
  }

  function onSheetPointerUp(event: PointerEvent) {
    if (dragPointerId !== event.pointerId) return;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    const delta = lastRawDelta;
    const elapsed = Math.max(1, performance.now() - dragStartAt);
    const velocity = delta / elapsed;
    dragPointerId = null;
    if (dragging && (delta > 72 || (delta > 28 && velocity > 0.4))) {
      close();
    } else if (dragging) {
      dragging = false;
      snapping = true;
      void dragSpring.set(0, { instant: prefersReducedMotion() }).then(() => {
        if (!dragging) snapping = false;
      });
    } else {
      dragging = false;
      snapping = false;
      void dragSpring.set(0, { instant: true });
    }
  }

  function onSheetPointerCancel(event: PointerEvent) {
    if (dragPointerId !== event.pointerId) return;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    dragPointerId = null;
    dragging = false;
    snapping = true;
    void dragSpring.set(0, { instant: prefersReducedMotion() }).then(() => {
      if (!dragging) snapping = false;
    });
  }

  const dark = $derived(["dark", "warm-dark"].includes(engine.preferences.palette));
</script>

{#if isFullscreen}
  <Popup class="reader-fullscreen" containerEl=".reading-view" {opened} animate={!prefersReducedMotion()} tabletFullscreen
    backdrop={false} onPopupOpened={() => catalog?.locate()} onPopupClosed={dismiss}>
    <div class="fullscreen" role="dialog" aria-modal="true" aria-label={panel}>
      {#if panel === "目录"}
        <header>
          <button aria-label="返回阅读" onclick={close}><Icon name="back" /></button>
          <h2>{panel}</h2>
        </header>
        {#if error}<p role="alert">{error}</p>{/if}
        <ReaderCatalog bind:this={catalog} {engine} {busy} {jump} />
      {:else}
        {#if error}<p role="alert">{error}</p>{/if}
        <ReaderNotesPanel
          bind:this={notesPanel}
          {engine}
          {busy}
          onClose={close}
          onOpenConversation={(conversationId, highlightMessageId) => onOpenConversation?.(conversationId, highlightMessageId)}
          onResumeDraft={draft => onResumeDraft?.(draft)}
          onJump={jump}
        />
      {/if}
    </div>
  </Popup>
{:else}
  <div class="dock-root" class:closing>
    <button type="button" class="dismiss-zone" aria-label="关闭面板" tabindex="-1" onclick={close}></button>
    <div
      bind:this={sheetEl}
      class="dock-sheet"
      class:opened
      class:dragging
      class:snapping
      inert={closing}
      style:transform={dragging || snapping ? `translateY(${dragSpring.current}px)` : undefined}
      role="dialog"
      tabindex="-1"
      aria-modal="true"
      aria-label={panel}
      onpointerdown={onSheetPointerDown}
      onpointermove={onSheetPointerMove}
      onpointerup={onSheetPointerUp}
      onpointercancel={onSheetPointerCancel}
    >
      {#if error}<p class="sheet-error" role="alert">{error}</p>{/if}
      <div class="dock-body scrollable">
        {#key panel}
          <div class="dock-content" in:fade={motion.crossfade()}>
            {#if panel === "更多"}
              <header class="stats-head">
                <h2>阅读统计</h2>
              </header>
              <dl>
                <dt>本书阅读</dt><dd>{Math.floor(engine.stats.bookMs / 60000)} 分钟</dd>
                <dt>今日阅读</dt><dd>{Math.floor(engine.stats.todayMs / 60000)} 分钟</dd>
                <dt>本周阅读</dt><dd>{Math.floor(engine.stats.weekMs / 60000)} 分钟</dd>
                <dt>连续阅读</dt><dd>{engine.stats.streakDays} 天</dd>
              </dl>
            {:else if panel === "进度"}
              <div class="progress">
                <div class="progress-meta">
                  <strong>{engine.chapterLabel}</strong>
                  <span>{percent === null ? "—" : percent + "%"}</span>
                </div>
                <CapsuleSlider
                  value={percent ?? 0}
                  min={0}
                  max={100}
                  step={1}
                  label="全书进度"
                  valuetext={percent === null ? "未知" : percent + "%"}
                  thumbText={percent === null ? "—" : String(percent)}
                  disabled={busy || percent === null}
                  onPreview={next => (preview = next)}
                  onCommit={next => jump(() => engine.goToProgressPercent(next))}
                />
                <nav>
                  <button disabled={busy || engine.sectionIndex === 0} onclick={() => jump(() => engine.goToAdjacentSection(-1))}>上一节</button>
                  <button disabled={busy || !engine.canGoBack} onclick={() => jump(() => engine.visitHistory(-1))}>返回原位</button>
                  <button disabled={busy || engine.sectionIndex + 1 >= engine.sectionCount} onclick={() => jump(() => engine.goToAdjacentSection(1))}>下一节</button>
                </nav>
              </div>
            {:else if panel === "主题"}
              <ThemePanel {engine} />
            {:else}
              <Typography bind:this={typography} {engine} />
            {/if}
          </div>
        {/key}
      </div>

      {#if hasFooter}
        <nav class="dock-tabs" aria-label="阅读工具">
          <button type="button" aria-label="目录" onclick={() => handleSwitch("目录")}><Icon name="contents" /></button>
          <button type="button" aria-label="笔记" onclick={() => handleSwitch("笔记")}><Icon name="notes" /></button>
          <button type="button" aria-label="进度" aria-pressed={panel === "进度"} onclick={() => handleSwitch("进度")}><Icon name="progress" /></button>
          <button type="button" aria-label="主题" aria-pressed={panel === "主题"} onclick={() => handleSwitch("主题")}><Icon name={dark ? "sun" : "moon"} /></button>
          <button type="button" aria-label="排版" aria-pressed={panel === "排版"} onclick={() => handleSwitch("排版")}><Icon name="type" /></button>
        </nav>
      {/if}
    </div>
  </div>
{/if}

<style>
  .fullscreen {
    display: flex;
    flex-direction: column;
    height: 100%;
    color: var(--ink);
    background: var(--surface);
    box-sizing: border-box;
    padding-top: var(--safe-area-top, var(--top));
    padding-inline: var(--safe-area-left, 0px) var(--safe-area-right, 0px);
  }
  .fullscreen header {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: start;
    padding: 4px 8px;
    gap: 8px;
  }
  .fullscreen header button {
    display: grid;
    place-items: center;
    min-width: 48px;
    min-height: 48px;
    border-radius: 24px;
    color: inherit;
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  .fullscreen header button:active { transform: scale(var(--motion-press-icon)); }
  .fullscreen header h2 { flex: 1; }
  h2 { font-size: 18px; font-weight: 500; margin: 0; }
  p { margin: 16px 20px; }

  .dock-root {
    position: absolute;
    inset: 0;
    z-index: 6;
    pointer-events: none;
  }
  .dismiss-zone {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 0;
    border: 0;
    background: transparent;
    pointer-events: auto;
    cursor: default;
  }
  .dock-root.closing .dismiss-zone,
  .dock-root.closing .dock-sheet { pointer-events: none; }
  .dock-root .dismiss-zone:active { background: transparent; }
  .dock-sheet {
    position: absolute;
    inset-inline: var(--safe-area-left, 0px) var(--safe-area-right, 0px);
    bottom: 0;
    display: flex;
    flex-direction: column;
    max-height: min(74dvh, 560px);
    border-radius: 20px 20px 0 0;
    background: var(--panel-surface);
    color: var(--ink);
    box-shadow: var(--panel-shadow);
    pointer-events: auto;
    transform: translateY(100%);
    transition: transform var(--motion-panel) var(--motion-ease-out);
    will-change: transform;
    touch-action: none;
  }
  .dock-sheet.opened { transform: translateY(0); }
  .dock-sheet.dragging,
  .dock-sheet.snapping { transition: none; }
  .dock-body {
    overflow-y: auto;
    overscroll-behavior: contain;
    touch-action: none;
  }
  .sheet-error {
    margin: 12px 18px 0;
    font-size: 13px;
    color: #b43c2c;
  }
  .stats-head {
    padding: 18px 20px 4px;
  }
  dl {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 14px;
    margin: 12px 20px calc(20px + var(--bottom));
  }
  dd { text-align: right; font-variant-numeric: tabular-nums; margin: 0; }
  .progress {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 18px 18px 12px;
    font-variant-numeric: tabular-nums;
  }
  .progress-meta {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .progress-meta strong {
    font-size: 14px;
    font-weight: 500;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .progress-meta span {
    flex: none;
    font-size: 13px;
    color: color-mix(in srgb, var(--ink) 64%, transparent);
  }
  .progress nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .progress nav button {
    min-width: 68px;
    min-height: 40px;
    padding-inline: 10px;
    border-radius: 999px;
    font-size: 13.5px;
    color: var(--accent);
    transition: background var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .progress nav button:active:enabled { transform: scale(var(--motion-press-control)); }
  .progress nav button:disabled { color: color-mix(in srgb, var(--ink) 35%, transparent); opacity: 1; }
  .dock-tabs {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-evenly;
    height: 48px;
    padding-inline: 8px;
    padding-bottom: var(--safe-area-bottom, var(--bottom));
    border-top: 1px solid var(--rule);
  }
  .dock-tabs button {
    flex: 1;
    max-width: 96px;
    display: grid;
    place-items: center;
    min-width: 48px;
    min-height: 48px;
    border-radius: 24px;
    color: color-mix(in srgb, var(--ink) 78%, transparent);
    transition: color var(--motion-base) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .dock-tabs button[aria-pressed="true"] { color: var(--accent); }
  .dock-tabs button:active { transform: scale(var(--motion-press-icon)); }
  @media (prefers-reduced-motion: reduce) {
    .dock-sheet, .dock-tabs button, .fullscreen header button, .progress nav button { transition: none; }
    .dock-tabs button:active, .fullscreen header button:active, .progress nav button:active:enabled { transform: none; }
  }
</style>
