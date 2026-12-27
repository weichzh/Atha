<script lang="ts">
  import BookOpening from "./BookOpening.svelte";
  import { onMount } from "svelte";
  import ReaderPanel from "./ReaderPanel.svelte";
  import Icon from "../../shared/components/Icon.svelte";
  import SelectionMenu from "./SelectionMenu.svelte";
  import { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import { registerBackHandler } from "../../lib/data/back-stack.ts";
  import { setNativeSelectionSuppressed, syncSystemBarsMode, watchReaderBattery } from "../../lib/data/system-bars.ts";
  import { openFailureMessage } from "../../library.ts";

  let { id, title, manifest, leave, onLoad }: {
    id: string; title: string; manifest: string; leave: () => void; onLoad?: (ok: boolean) => void;
  } = $props();
  let frame: HTMLElement;
  let reader: HTMLElement;
  let page: HTMLElement;
  let host: HTMLElement;
  let failed = $state(false);
  let controls = $state(false);
  let panel = $state<"目录" | "进度" | "主题" | "排版" | "笔记" | "更多" | null>(null);
  let activePanel: ReaderPanel | undefined = $state();
  let exiting = false;

  function toggleControls() {
    controls = !controls;
  }

  function createEngine() {
    return new ReaderEngine({
      contentVersion: id,
      bookTitle: title,
      callbacks: {
        onToggleChrome: toggleControls,
        onHighlightTap: toggleControls,
        onOpenLightbox: () => controls = true,
      },
    });
  }
  const engine = createEngine();
  let battery = $state<number | null>(null);
  const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  let time = $state(clock.format(new Date()));
  const error = $derived(failed || !!engine.error);
  const menu = $derived(controls && !panel && !engine.selection);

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
  $effect(() => syncSystemBarsMode(!error, dark));
  $effect(() => {
    if (error || engine.ready) onLoad?.(!error);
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
      if (panel) activePanel?.close();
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
<main class="reading-view" class:dark data-palette={engine.preferences.palette}>
  <div class="reader-frame" inert={!!panel} bind:this={frame}>
    <div class="reader" bind:this={reader}>
      <div class="reader-page" bind:this={page}>
        <div class="reader-content-host" bind:this={host}></div>
      </div>
    </div>
  </div>
  {#if error}
    <div class="overlay">
      <p role="alert">{openFailureMessage(engine.error)}</p>
      <button onclick={close}>返回书架</button>
    </div>
  {:else}
    {#if !onLoad}<BookOpening book={null} ready={engine.ready} cancel={close} />{/if}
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
      {#if engine.selection && !engine.selection.existingRootId}
        <SelectionMenu {engine} rect={engine.selection.rect} />
      {:else if panel}
        <ReaderPanel bind:this={activePanel} {engine} {panel} dismiss={() => panel = null} switchPanel={next => panel = next} />
      {:else if menu}
        <header class="reader-tools">
          <button aria-label="返回书架" onclick={close}><Icon name="back" /></button>
          <b>{engine.bookTitle || engine.chapterLabel}</b>
          <button aria-label={engine.isBookmarked ? "移除书签" : "添加书签"} aria-pressed={engine.isBookmarked} onclick={bookmark}><Icon name="bookmark" /></button>
          <button aria-label="更多" onclick={() => panel = "更多"}><Icon name="more" /></button>
        </header>
        <footer class="reader-tools">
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
  {#if engine.statusToast}<div class="reader-toast" role="status">{engine.statusToast}</div>{/if}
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
  .reader-tools {
    animation: chromeFade 160ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  @keyframes chromeFade {
    from { opacity: 0; }
    to { opacity: 1; }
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
    transition: transform 120ms ease;
  }
  .reader-tools button:active { transform: scale(0.92); }
  .reader-tools button[aria-pressed=true] :global(svg) { fill: var(--accent); stroke: var(--accent); }
  footer.reader-tools { justify-content: space-evenly; }
  footer button { flex: 1; max-width: 96px; }
  @media (prefers-reduced-motion: reduce) {
    .reader-tools { animation: none; }
    .reader-tools button { transition: none; }
    .reader-tools button:active { transform: none; }
  }
</style>
