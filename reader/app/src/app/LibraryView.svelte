<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { Button, Preloader } from "framework7-svelte";
  import { registerBackHandler } from "../lib/data/back-stack.ts";
  import ShelfPage from "../features/shelf/ShelfPage.svelte";
  import { ShelfState, type EnterReader } from "../features/shelf/shelf-state.svelte.ts";
  import SelectionBar from "../features/shelf/SelectionBar.svelte";
  import SelectionSheet from "../features/shelf/SelectionSheet.svelte";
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
<div class="library" inert={state.busy || reading || state.selection.saving}>
  <ShelfPage shelf={state} />
  {#if state.selection.active}
    <SelectionBar shelf={state} />
  {:else if state.current}
    <NowReadingBar entries={state.recent} bind:index={state.recentIndex} open={book => state.open(book)} />
  {/if}
</div>
<SelectionSheet selection={state.selection} />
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
