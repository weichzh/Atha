<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { Button, Preloader } from "framework7-svelte";
  import { registerBackHandler } from "../lib/data/back-stack.ts";
  import ShelfPage from "../features/shelf/ShelfPage.svelte";
  import { ShelfState, type EnterReader } from "../features/shelf/shelf-state.svelte.ts";
  import NowReadingBar from "../shared/components/NowReadingBar.svelte";

  let { enter, reading }: { enter: EnterReader; reading: boolean } = $props();
  const state = new ShelfState((book, manifest) => enter(book, manifest));

  $effect(() => {
    if (!reading) untrack(() => state.refreshReading());
  });

  onMount(() => {
    state.start();
    const unregister = registerBackHandler(() => reading || state.back());
    return () => {
      unregister();
      state.dispose();
    };
  });
</script>

<svelte:window onpageshow={event => { if (event.persisted) location.reload(); }} />
<div class="library" inert={state.busy || reading}>
  <ShelfPage shelf={state} />
  {#if state.current}
    <NowReadingBar entries={state.recent} bind:index={state.recentIndex} open={book => state.open(book)} />
  {/if}
</div>
{#if state.busy && !reading}
  <div class="overlay">
    <Preloader />
    <p role="status">{state.importing ? "正在导入…" : "正在打开书籍…"}</p>
    {#if !state.importing}<Button type="button" onclick={() => state.back()}>取消</Button>{/if}
  </div>
{/if}

<style>
  .library {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--f7-page-bg-color);
    padding-inline: var(--app-safe-area-left, 0px) var(--app-safe-area-right, 0px);
  }
</style>
