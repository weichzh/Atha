<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Popup, Sheet } from "framework7-svelte";
  import ReaderCatalog from "./ReaderCatalog.svelte";
  import Icon from "../../shared/components/Icon.svelte";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import { getMessageClient } from "../../lib/data/message-adapter.ts";
  import type { RootMessageView } from "../../messages.ts";
  import Typography from "./Typography.svelte";

  let { engine, panel, dismiss }: {
    engine: ReaderEngine;
    panel: "目录" | "进度" | "排版" | "笔记" | "更多";
    dismiss: () => void;
  } = $props();

  let opened = $state(false);
  let catalog: ReaderCatalog | undefined = $state();
  const animate = !matchMedia("(prefers-reduced-motion: reduce)").matches;

  export function close() {
    opened = false;
  }

  let preview = $state<number | null>(null);
  let busy = $state(false);
  let error = $state("");
  const percent = $derived(preview ?? engine.percent);

  let notes = $state.raw<RootMessageView[]>([]);
  let more = $state(true);

  async function loadNotes() {
    busy = true;
    error = "";
    try {
      const items = await getMessageClient().roots(engine.getEditionId(), null, notes.length);
      notes = [...notes, ...items];
      more = items.length === 100;
    } catch {
      error = "无法读取笔记，请重试";
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    if (panel === "笔记") void loadNotes();
    void tick().then(() => opened = true);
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
</script>

{#if panel === "目录" || panel === "笔记"}
  <Popup class="reader-fullscreen" containerEl=".reading-view" {opened} {animate} tabletFullscreen
    backdrop={false} onPopupOpened={() => catalog?.locate()} onPopupClosed={dismiss}>
    <div class="fullscreen" role="dialog" aria-modal="true" aria-label={panel}>
      <header>
        <button aria-label="返回阅读" onclick={close}><Icon name="back" /></button>
        <h2>{panel}</h2>
      </header>
      {#if error}<p role="alert">{error}</p>{/if}
      {#if panel === "目录"}
        <ReaderCatalog bind:this={catalog} {engine} {busy} {jump} />
      {:else}
        <div class="body notes">
          {#each notes as note (note.messageId)}
            <button class="entry" disabled={busy} onclick={() => jump(() => engine.jumpToLocator(note.source.canonicalLocator))}>
              <small>{engine.getSectionLabel(note.source.section)}</small>
              <span class:quote={!!note.text}>{note.source.selectedText}</span>
              {#if note.text}<strong>{note.text}</strong>{/if}
            </button>
          {:else}
            {#if !busy && !error}<p>本书暂无笔记和标注</p>{/if}
          {/each}
          {#if more}<button class="entry" disabled={busy} onclick={loadNotes}>{busy ? "正在读取…" : error ? "重试" : "加载更多"}</button>{/if}
        </div>
      {/if}
    </div>
  </Popup>
{:else}
  <Sheet class="reader-sheet" containerEl=".reading-view" {opened} {animate} style="height:auto"
    backdrop swipeToClose swipeHandler=".reader-handle" closeByBackdropClick onSheetClosed={dismiss}>
    <div class="drawer" role="dialog" aria-modal="true" aria-label={panel}>
      <header class="reader-handle">
        <h2>{panel === "更多" ? "阅读统计" : panel}</h2>
        <button aria-label="关闭" onclick={close}><Icon name="clear" /></button>
      </header>
      {#if error}<p role="alert">{error}</p>{/if}
      <div class="body">
        {#if panel === "更多"}
          <dl>
            <dt>本书阅读</dt><dd>{Math.floor(engine.stats.bookMs / 60000)} 分钟</dd>
            <dt>今日阅读</dt><dd>{Math.floor(engine.stats.todayMs / 60000)} 分钟</dd>
            <dt>本周阅读</dt><dd>{Math.floor(engine.stats.weekMs / 60000)} 分钟</dd>
            <dt>连续阅读</dt><dd>{engine.stats.streakDays} 天</dd>
          </dl>
        {:else if panel === "进度"}
          <div class="progress">
            <strong>{engine.chapterLabel}</strong>
            <div>{engine.progressPosition}</div>
            <label for="read-progress">全书进度 <b>{percent === null ? "—" : percent + "%"}</b></label>
            <input id="read-progress" type="range" min="0" max="100" value={percent ?? 0}
              disabled={busy || percent === null}
              oninput={event => preview = event.currentTarget.valueAsNumber}
              onpointercancel={() => preview = null}
              onchange={event => {
                const value = event.currentTarget.valueAsNumber;
                void jump(() => engine.goToProgressPercent(value));
              }} />
            <nav>
              <button disabled={busy || engine.sectionIndex === 0} onclick={() => jump(() => engine.goToAdjacentSection(-1))}>上一节</button>
              <button disabled={busy || !engine.canGoBack} onclick={() => jump(() => engine.visitHistory(-1))}>返回原位</button>
              <button disabled={busy || engine.sectionIndex + 1 >= engine.sectionCount} onclick={() => jump(() => engine.goToAdjacentSection(1))}>下一节</button>
            </nav>
          </div>
        {:else}
          <Typography {engine} />
        {/if}
      </div>
    </div>
  </Sheet>
{/if}

<style>
  .fullscreen, .drawer {
    display: flex;
    flex-direction: column;
    color: var(--ink);
    background: var(--surface);
    box-sizing: border-box;
    padding-inline: var(--safe-area-left, 0px) var(--safe-area-right, 0px);
  }
  .fullscreen { height: 100%; padding-top: var(--safe-area-top, var(--top)); }
  .drawer { max-height: min(80dvh, 640px); }
  header, label, nav { display: flex; align-items: center; justify-content: space-between; }
  header { flex: none; padding: 4px 8px; gap: 8px; }
  .fullscreen header { justify-content: start; }
  .reader-handle { position: relative; padding: 12px 8px 0 20px; }
  .reader-handle::before {
    content: "";
    position: absolute;
    top: 8px;
    left: calc(50% - 16px);
    width: 32px;
    height: 4px;
    background: var(--rule);
    border-radius: 2px;
  }
  h2 { font-size: 19px; font-weight: 500; margin: 0; }
  header button { display: grid; place-items: center; min-width: 48px; min-height: 48px; color: inherit; }
  .body { overflow-y: auto; overscroll-behavior: contain; padding-bottom: calc(10px + var(--bottom)); }
  dl { display: grid; grid-template-columns: 1fr auto; gap: 16px; margin: 12px 20px; }
  dd { text-align: right; font-variant-numeric: tabular-nums; }
  .notes .entry { border-bottom: 1px solid var(--rule); }
  .entry {
    display: block;
    width: 100%;
    text-align: start;
    padding: 12px 20px;
    color: inherit;
    overflow-wrap: anywhere;
  }
  .entry small, .entry strong, .entry span { display: block; margin-block: 4px; }
  .entry small { color: var(--accent); }
  .entry .quote { border-inline-start: 2px solid var(--rule); padding-inline-start: 10px; font-size: 14px; opacity: .78; }
  .entry strong { font-weight: 500; white-space: pre-wrap; }
  p { margin: 16px 20px; }
  .progress { padding: 18px 20px 0; font-variant-numeric: tabular-nums; }
  strong { display: block; overflow-wrap: anywhere; margin-bottom: 6px; }
  .progress div { font-size: 14px; }
  label { margin-top: 24px; }
  input { width: 100%; height: 44px; margin: 0; accent-color: var(--accent); }
  nav button { min-width: 64px; }
</style>
