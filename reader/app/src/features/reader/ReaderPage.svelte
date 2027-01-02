<script lang="ts">
  import { onMount } from "svelte";
  import { fade, scale } from "svelte/transition";
  import { motion } from "../../shared/motion.ts";
  import type { ReaderOpeningPresentation } from "./book-opening.ts";
  import type { ReaderPalette } from "../../lib/types.ts";
  import ConversationPanel, { type ConversationTarget } from "./ConversationPanel.svelte";
  import ReaderPanel from "./ReaderPanel.svelte";
  import Icon from "../../shared/components/Icon.svelte";
  import SelectionMenu from "./SelectionMenu.svelte";
  import { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import { registerBackHandler } from "../../lib/data/back-stack.ts";
  import { setNativeSelectionSuppressed, syncSystemBarsMode, watchReaderBattery } from "../../lib/data/system-bars.ts";
  import { openFailureMessage } from "../../library.ts";
  import type { RootIndexEntry } from "../../messages.ts";

  let { id, title, manifest, leave, onLoad, openingPresentation = null }: {
    id: string;
    title: string;
    manifest: string;
    leave: () => void;
    onLoad?: (ok: boolean, palette?: ReaderPalette) => void;
    openingPresentation?: ReaderOpeningPresentation | null;
  } = $props();
  let frame: HTMLElement;
  let reader: HTMLElement;
  let page: HTMLElement;
  let host: HTMLElement;
  let failed = $state(false);
  let controls = $state(false);
  let panel = $state<"目录" | "进度" | "主题" | "排版" | "笔记" | "更多" | null>(null);
  let activePanel: ReaderPanel | undefined = $state();
  let storedHighlight = $state<{ root: RootIndexEntry; rect: DOMRect } | null>(null);
  let conversation = $state<ConversationTarget | null>(null);
  let activeConversation: ConversationPanel | undefined = $state();
  let exiting = false;

  function toggleControls() {
    controls = !controls;
  }

  function dismissStoredHighlight() {
    storedHighlight = null;
    if (!conversation) engine.setActiveRootHighlight(null);
  }

  function closeConversation() {
    conversation = null;
    if (!storedHighlight) engine.setActiveRootHighlight(null);
  }

  async function jumpFromConversation(locator: string, rootId: string) {
    conversation = null;
    panel = null;
    storedHighlight = null;
    const ok = await engine.jumpToLocator(locator);
    if (ok) engine.setActiveRootHighlight(rootId);
    else engine.showToast("无法跳回原文位置");
  }

  function createEngine() {
    return new ReaderEngine({
      contentVersion: id,
      bookTitle: title,
      callbacks: {
        onToggleChrome: toggleControls,
        onHighlightTap: (root, rect) => {
          controls = false;
          engine.setActiveRootHighlight(root.id);
          if (root.note) {
            storedHighlight = null;
            conversation = { kind: "conversation", conversationId: root.conversationId };
          } else {
            storedHighlight = { root, rect };
          }
        },
        onOpenLightbox: () => controls = true,
      },
    });
  }
  const engine = createEngine();
  let battery = $state<number | null>(null);
  const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  let time = $state(clock.format(new Date()));
  const error = $derived(failed || !!engine.error);
  const menu = $derived(controls && !panel && !conversation && !engine.selection && !storedHighlight);

  $effect(() => {
    if (engine.selection && !engine.selection.existingRootId) {
      storedHighlight = null;
    }
  });

  async function bookmark() {
    const result = await engine.toggleBookmark();
    engine.showToast(result.ok ? engine.isBookmarked ? "已添加书签" : "已移除书签" : "书签保存失败");
  }

  function close() {
    if (exiting) return;
    exiting = true;
    engine.flushOnExit();
    leave();
  }

  function visibility() {
    time = clock.format(new Date());
    engine.setReading(!document.hidden);
    if (document.hidden) engine.flushOnExit();
  }

  const dark = $derived(["dark", "warm-dark"].includes(engine.preferences.palette));
  const openingStyle = $derived.by(() => {
    const p = openingPresentation;
    if (!p || error) return undefined;
    if (p.phase === "hidden") return "opacity: 0; pointer-events: none; z-index: 11000;";
    if (p.phase === "framed") {
      const styles = [
        "z-index: 11000",
        "pointer-events: none",
        "transform-origin: 0 0",
        "will-change: transform, clip-path",
        `transform: translate3d(${p.tx}px, ${p.ty}px, 0) scale(${p.scale})`,
        `clip-path: inset(${p.clipTop}px ${p.clipRight}px ${p.clipBottom}px ${p.clipLeft}px round ${p.radiusSpine}px ${p.radiusOuter}px ${p.radiusOuter}px ${p.radiusSpine}px)`,
      ];
      if (p.transitionMs) {
        styles.push(`transition: clip-path ${p.transitionMs}ms cubic-bezier(0.45, 0.05, 0.35, 1)`);
      }
      return styles.join("; ");
    }
    return [
      "z-index: 11000",
      "pointer-events: none",
      "transform-origin: 0 0",
      "will-change: transform, clip-path",
      "transform: translate3d(0px, 0px, 0) scale(1)",
      "clip-path: inset(0px 0px 0px 0px round 0px 0px 0px 0px)",
      `transition: transform ${p.durationMs}ms cubic-bezier(0.32, 0.08, 0.22, 1), clip-path ${p.durationMs}ms cubic-bezier(0.32, 0.08, 0.22, 1)`,
    ].join("; ");
  });
  $effect(() => syncSystemBarsMode(!error, dark));
  $effect(() => {
    if (error || engine.ready) onLoad?.(!error, engine.preferences.palette);
  });
  onMount(() => {
    setNativeSelectionSuppressed(true);
    const stopBattery = watchReaderBattery(value => battery = value);
    let timer: ReturnType<typeof setTimeout>;
    function updateClock() {
      time = clock.format(new Date());
      timer = setTimeout(updateClock, 60000 - Date.now() % 60000);
    }
    updateClock();
    const unregister = registerBackHandler(() => {
      if (conversation) activeConversation?.handleBack();
      else if (panel) activePanel?.close();
      else if (storedHighlight) dismissStoredHighlight();
      else if (engine.selection) engine.clearSelection();
      else close();
      return true;
    });
    visibility();
    void engine.mount({
      frame, reader, page, host, manifestPath: manifest,
      isBodyVisible: () => !document.hidden && frame.isConnected,
    }).catch(() => failed = true);
    return () => {
      unregister();
      stopBattery();
      clearTimeout(timer);
      setNativeSelectionSuppressed(false);
      engine.destroy();
      syncSystemBarsMode(false, false);
    };
  });
</script>

<svelte:document onvisibilitychange={visibility} />
<svelte:window onpagehide={() => engine.flushOnExit()} />
<main class="reading-view" class:dark data-palette={engine.preferences.palette} style={openingStyle}>
  <div class="reader-frame" inert={!!panel || !!conversation} bind:this={frame}>
    <div class="reader" bind:this={reader}>
      <div class="reader-page" bind:this={page}>
        <div class="reader-content-host" bind:this={host}></div>
      </div>
    </div>
  </div>
  {#if error}
    <div class="overlay" transition:fade={motion.scrim()}>
      <p role="alert">{openFailureMessage(engine.error)}</p>
      <button onclick={close}>返回书架</button>
    </div>
  {:else}
    {#if engine.ready}
      <div class="running-head" aria-hidden={menu}>
        <span>{engine.chapterLabel}</span>
        {#if battery !== null}
          <div class="battery" aria-label="电量 {battery}%">
            <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
              <rect x=".5" y=".5" width="18" height="11" rx="2" stroke="currentColor" fill="none" />
              <path d="M20 4h2v4h-2z" fill="currentColor"/>
              <rect x="2" y="2" width={15 * battery / 100} height="8" rx="1" fill="currentColor" />
            </svg>
            {battery}%
          </div>
        {/if}
      </div>
      <div class="folio" aria-hidden={menu}>
        <time>{time}</time>
        <span aria-label="本章页码">{engine.page + 1} / {engine.pages}</span>
      </div>
      {#if conversation}
        <ConversationPanel
          bind:this={activeConversation}
          {engine}
          target={conversation}
          canJumpToSource={!!panel}
          onClose={closeConversation}
          onJumpToSource={jumpFromConversation}
          onSwitchConversation={(conversationId, highlightMessageId) => {
            conversation = { kind: "conversation", conversationId, highlightMessageId };
          }}
          onMutated={() => activePanel?.refreshNotes()}
        />
      {/if}
      {#if engine.selection && !engine.selection.existingRootId}
        <SelectionMenu
          {engine}
          rect={engine.selection.rect}
          onCompose={draft => {
            storedHighlight = null;
            conversation = { kind: "new", draft };
          }}
        />
      {:else if storedHighlight && !conversation && !panel}
        <SelectionMenu
          {engine}
          rect={storedHighlight.rect}
          stored={storedHighlight}
          onOpenConversation={(conversationId, autoFocus) => {
            storedHighlight = null;
            conversation = { kind: "conversation", conversationId, autoFocus };
          }}
          onDismissStored={dismissStoredHighlight}
        />
      {:else if panel}
        <ReaderPanel
          bind:this={activePanel}
          {engine}
          {panel}
          dismiss={() => panel = null}
          switchPanel={next => panel = next}
          onOpenConversation={(conversationId, highlightMessageId) => {
            conversation = { kind: "conversation", conversationId, highlightMessageId };
          }}
          onResumeDraft={draft => {
            conversation = { kind: "new", draft };
          }}
        />
      {:else if menu}
        <header class="reader-tools" in:fade={motion.chromeIn()} out:fade={motion.chromeOut()}>
          <button aria-label="返回书架" onclick={close}><Icon name="back" /></button>
          <b>{engine.bookTitle || engine.chapterLabel}</b>
          <button aria-label={engine.isBookmarked ? "移除书签" : "添加书签"} aria-pressed={engine.isBookmarked} onclick={bookmark}><Icon name="bookmark" /></button>
          <button aria-label="更多" onclick={() => panel = "更多"}><Icon name="more" /></button>
        </header>
        <footer class="reader-tools" in:fade={motion.chromeIn()} out:fade={motion.chromeOut()}>
          <button aria-label="目录" onclick={() => panel = "目录"}><Icon name="contents" /></button>
          <button aria-label="笔记" onclick={() => panel = "笔记"}><Icon name="notes" /></button>
          <button aria-label="进度" onclick={() => panel = "进度"}><Icon name="progress" /></button>
          <button aria-label="主题" onclick={() => panel = "主题"}><Icon name={dark ? "sun" : "moon"} /></button>
          <button aria-label="排版" onclick={() => panel = "排版"}><Icon name="type" /></button>
        </footer>
      {:else}
        <button class="reveal" onclick={toggleControls}>显示工具栏</button>
      {/if}
    {/if}
  {/if}
  {#if engine.statusToast}
    <div class="reader-toast" role="status" in:scale={motion.floatingIn()} out:fade={motion.floatingOut()}>{engine.statusToast}</div>
  {/if}
</main>

<style>
  .reading-view {
    --head: calc(48px + var(--safe-area-top, var(--top)));
    --foot: calc(48px + var(--safe-area-bottom, var(--bottom)));
    position: relative;
    height: 100%;
    box-sizing: border-box;
    padding: var(--head) var(--safe-area-right, 0px) var(--foot) var(--safe-area-left, 0px);
    background: var(--surface);
  }
  .reading-view[data-palette="paper"] { --surface: #f4efe4; }
  .reading-view[data-palette="dark"] { --surface: #141413; }
  .reading-view[data-palette="warm-dark"] { --surface: #2b221c; }
  .reading-view .reader { --reader-pad-y: 0px; }
  button.reveal {
    position: absolute;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    background: var(--surface);
    padding-inline: 16px;
  }
  .reveal:not(:focus-visible) { clip-path: inset(50%); }
  .reader-tools, .running-head, .folio {
    position: absolute;
    inset-inline: var(--safe-area-left, 0px) var(--safe-area-right, 0px);
    display: flex;
    height: 48px;
    align-items: center;
    justify-content: space-between;
    padding-inline: 8px;
    color: var(--ink);
  }
  .running-head, .folio {
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    padding-inline: 22px;
    gap: 16px;
    color: color-mix(in srgb, var(--ink) 72%, transparent);
    pointer-events: none;
  }
  .battery { display: flex; align-items: center; gap: 5px; }
  header, .running-head { top: calc(var(--head) - 48px); }
  footer, .folio { bottom: calc(var(--foot) - 48px); }
  .running-head span, b {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  b { margin-inline: 8px; font-weight: 500; }
  .reader-tools button {
    display: grid;
    place-items: center;
    min-width: 48px;
    min-height: 48px;
    color: inherit;
    border-radius: 24px;
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  .reader-tools button:active { transform: scale(var(--motion-press-icon)); }
  .reader-tools button[aria-pressed=true] :global(svg) { fill: var(--accent); stroke: var(--accent); }
  footer.reader-tools { justify-content: space-evenly; }
  footer button { flex: 1; max-width: 96px; }
  @media (prefers-reduced-motion: reduce) {
    .reader-tools button { transition: none; }
    .reader-tools button:active { transform: none; }
  }
</style>
