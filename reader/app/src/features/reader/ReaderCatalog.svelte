<script lang="ts">
  import { Button, Searchbar, Segmented } from "framework7-svelte";
  import { tick } from "svelte";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";

  let { engine, busy, jump }: {
    engine: ReaderEngine;
    busy: boolean;
    jump: (move: () => Promise<unknown>) => Promise<void>;
  } = $props();

  const scopes = ["章节", "书签", "正文"] as const;
  let scope = $state<typeof scopes[number]>("章节");
  let query = $state("");
  let results: HTMLDivElement;
  const word = $derived(query.trim().toLocaleLowerCase());
  const chapters = $derived(engine.toc.map((item, index) => ({ item, index }))
    .filter(({ item }) => item.label.toLocaleLowerCase().includes(word)));
  const bookmarks = $derived(engine.bookmarks.filter(mark => mark.label.toLocaleLowerCase().includes(word)));

  export function locate() {
    if (!results) return;
    results.scrollTop = 0;
    if (scope === "章节" && !word) {
      results.querySelector('[aria-current="location"]')?.scrollIntoView({ block: "center" });
    }
  }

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
  <Segmented strong>
    {#each scopes as tab}
      <Button type="button" active={scope === tab} aria-pressed={scope === tab}
        onclick={() => scope = tab}>{tab}</Button>
    {/each}
  </Segmented>
  <Searchbar customSearch backdrop={false} disableButton={false} placeholder={"搜索" + scope}
    value={query} onInput={(event: Event) => query = (event.target as HTMLInputElement).value}
    onSearchbarClear={() => query = ""} />
</div>
<div class="results" bind:this={results}>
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

<style>
  .filters {
    flex: none;
    padding: 0 16px 8px;
    --f7-searchbar-input-text-color: var(--ink);
    --f7-searchbar-bg-color: transparent;
    --f7-searchbar-input-bg-color: color-mix(in srgb, var(--ink) 7%, var(--surface));
  }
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
  }
  .results button[aria-current], mark {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    font-weight: 600;
  }
  small { display: block; color: var(--accent); margin-bottom: 4px; }
  p { margin: 20px; }
</style>
