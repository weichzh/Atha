<script lang="ts">
  import { Searchbar } from "framework7-svelte";
  import { onMount, tick } from "svelte";
  import { Spring } from "svelte/motion";
  import { fade } from "svelte/transition";
  import { SPRING_INDICATOR, motion, prefersReducedMotion } from "../../shared/motion.ts";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";

  let { engine, busy, jump }: {
    engine: ReaderEngine;
    busy: boolean;
    jump: (move: () => Promise<unknown>) => Promise<void>;
  } = $props();

  const scopes = ["章节", "书签", "正文"] as const;
  type Scope = (typeof scopes)[number];
  let scope = $state<Scope>("章节");
  let query = $state("");
  let results: HTMLDivElement;
  let tabEls = $state<Partial<Record<Scope, HTMLButtonElement>>>({});
  let indicatorReady = false;
  const indicatorX = new Spring(0, SPRING_INDICATOR);
  const indicatorW = new Spring(0, SPRING_INDICATOR);

  const word = $derived(query.trim().toLocaleLowerCase());
  const chapters = $derived(engine.toc.map((item, index) => ({ item, index }))
    .filter(({ item }) => item.label.toLocaleLowerCase().includes(word)));
  const bookmarks = $derived(engine.bookmarks.filter(mark => mark.label.toLocaleLowerCase().includes(word)));

  function syncIndicator(active: Scope, instant = false) {
    const btn = tabEls[active];
    if (!btn || btn.offsetWidth === 0) return;
    const skip = instant || !indicatorReady || prefersReducedMotion();
    void indicatorX.set(btn.offsetLeft, { instant: skip });
    void indicatorW.set(btn.offsetWidth, { instant: skip });
    indicatorReady = true;
  }

  export function locate() {
    syncIndicator(scope, !indicatorReady);
    if (!results) return;
    results.scrollTop = 0;
    if (scope === "章节" && !word) {
      results.querySelector('[aria-current="location"]')?.scrollIntoView({ block: "center" });
    }
  }

  $effect(() => {
    const current = scope;
    void tick().then(() => syncIndicator(current));
  });

  onMount(() => {
    const onResize = () => syncIndicator(scope, true);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  $effect(() => {
    const text = query.trim();
    const fullText = scope === "正文";
    void tick().then(locate);
    if (!fullText || !text) return;
    const timer = setTimeout(() => void engine.runBookSearch(text), 300);
    return () => {
      clearTimeout(timer);
      if (engine.searchStatus === "searching") engine.clearSearch();
    };
  });
</script>

<div class="filters">
  <div class="segmented-track" role="group" aria-label="目录分类">
    <span
      class="segmented-indicator"
      aria-hidden="true"
      style:transform={`translateX(${indicatorX.current}px)`}
      style:width={`${indicatorW.current}px`}
    ></span>
    {#each scopes as tab}
      <button
        bind:this={tabEls[tab]}
        type="button"
        class="segmented-btn"
        aria-pressed={scope === tab}
        onclick={() => scope = tab}
      >{tab}</button>
    {/each}
  </div>
  <Searchbar customSearch backdrop={false} disableButton={false} placeholder={"搜索" + scope}
    value={query} onInput={(event: Event) => query = (event.target as HTMLInputElement).value}
    onSearchbarClear={() => query = ""} />
</div>
<div class="results" bind:this={results}>
  {#key scope}
    <div class="results-pane" in:fade={motion.crossfade()}>
      {#if scope === "章节"}
        {#each chapters as { item, index } (index)}
          <button style:padding-inline-start={20 + ((item.level ?? 1) - 1) * 16 + "px"}
            aria-current={index === engine.tocIndex ? "location" : undefined}
            disabled={busy} onclick={() => jump(() => engine.goToToc(index))}>{item.label}</button>
        {:else}
          <p>{word ? "没有匹配的章节" : "本书没有目录"}</p>
        {/each}
      {:else if scope === "书签"}
        {#each bookmarks as mark (mark.id)}
          <button disabled={busy || !mark.currentVersion}
            onclick={() => jump(async () => (await engine.jumpToBookmark(mark.id)).ok)}>
            {mark.label}
            {#if !mark.currentVersion}<small>来自其他版本</small>{/if}
          </button>
        {:else}
          <p>{word ? "没有匹配的书签" : "本书暂无书签"}</p>
        {/each}
      {:else if !word}
        <p>输入关键词搜索正文</p>
      {:else if engine.searchQuery !== query.trim() || engine.searchStatus === "searching"}
        <p role="status">正在搜索…</p>
      {:else if engine.searchStatus === "error"}
        <p role="alert">搜索失败，请重试</p>
      {:else}
        {#each engine.searchResults as hit (hit.id)}
          <button disabled={busy} onclick={() => jump(() => engine.jumpToSearchHit(hit))}>
            <small>{hit.sectionLabel}</small>
            {hit.excerptSegments.before}<mark>{hit.excerptSegments.match}</mark>{hit.excerptSegments.after}
          </button>
        {:else}
          <p>没有匹配的正文</p>
        {/each}
      {/if}
    </div>
  {/key}
</div>

<style>
  .filters {
    flex: none;
    padding: 0 16px 8px;
    --f7-searchbar-input-text-color: var(--ink);
    --f7-searchbar-bg-color: transparent;
    --f7-searchbar-input-bg-color: color-mix(in srgb, var(--ink) 7%, var(--surface));
  }
  .segmented-track {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    padding: 3px;
    border-radius: 10px;
    background: var(--control-track, color-mix(in srgb, var(--ink) 7%, transparent));
  }
  .segmented-indicator {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 0;
    border-radius: 7px;
    background: var(--thumb-bg, var(--surface));
    box-shadow: var(--thumb-shadow, 0 1px 3px rgba(0, 0, 0, 0.12));
    pointer-events: none;
  }
  .segmented-btn {
    position: relative;
    z-index: 1;
    min-height: 34px;
    border-radius: 7px;
    font-size: 13.5px;
    font-weight: 500;
    color: color-mix(in srgb, var(--ink) 68%, transparent);
    transition: color var(--motion-base) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .segmented-btn[aria-pressed="true"] {
    color: var(--thumb-ink, var(--ink));
    font-weight: 600;
  }
  .segmented-btn:active { transform: scale(var(--motion-press-control)); }
  .filters :global(.searchbar) { position: relative; margin-top: 8px; }
  .results { overflow-y: auto; overscroll-behavior: contain; padding-bottom: var(--bottom); }
  .results button {
    display: block;
    width: 100%;
    text-align: start;
    padding: 14px 20px;
    color: inherit;
    overflow-wrap: anywhere;
    line-height: 1.5;
    transition: background var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .results button:active:enabled { transform: scale(var(--motion-press-card)); }
  .results button[aria-current], mark {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    font-weight: 600;
  }
  small { display: block; color: var(--accent); margin-bottom: 4px; }
  p { margin: 20px; }
  @media (prefers-reduced-motion: reduce) {
    .segmented-btn, .results button { transition: none; }
    .segmented-btn:active, .results button:active:enabled { transform: none; }
  }
</style>
