<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { Preloader } from "framework7-svelte";
  import { motion } from "../shared/motion.ts";
  import { dispatchBackNavigation, registerBackHandler } from "../lib/data/back-stack.ts";
  import BookOpening from "../features/reader/BookOpening.svelte";
  import ShelfPage from "../features/shelf/ShelfPage.svelte";
  import { ShelfState, type EnterReader } from "../features/shelf/shelf-state.svelte.ts";
  import SelectionBar from "../features/shelf/SelectionBar.svelte";
  import SelectionSheet from "../features/shelf/SelectionSheet.svelte";
  import NowReadingBar from "../shared/components/NowReadingBar.svelte";

  let { enter, reading, ready, failed }: { enter: EnterReader; reading: boolean; ready: boolean; failed: boolean } = $props();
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
{#if state.importing && !reading}
  <div class="overlay" transition:fade={motion.scrim()}>
    <Preloader />
    <p role="status">正在导入…</p>
  </div>
{:else if state.openingBook && (state.busy || reading) && !failed}
  <BookOpening book={state.openingBook} {ready} cancel={() => dispatchBackNavigation()} />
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
