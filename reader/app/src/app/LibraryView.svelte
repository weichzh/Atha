<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { Preloader } from "framework7-svelte";
  import { motion } from "../shared/motion.ts";
  import { registerBackHandler } from "../lib/data/back-stack.ts";
  import BookOpening from "../features/reader/BookOpening.svelte";
  import type { ReaderOpeningPresentation } from "../features/reader/book-opening.ts";
  import type { ReaderPalette } from "../lib/types.ts";
  import ShelfPage from "../features/shelf/ShelfPage.svelte";
  import { ShelfState, type EnterReader } from "../features/shelf/shelf-state.svelte.ts";
  import SelectionBar from "../features/shelf/SelectionBar.svelte";
  import SelectionSheet from "../features/shelf/SelectionSheet.svelte";
  import NowReadingBar from "../shared/components/NowReadingBar.svelte";

  let { enter, reading, ready, failed, palette = "light", openingActive = false, onOpeningPresentationChange }: {
    enter: EnterReader;
    reading: boolean;
    ready: boolean;
    failed: boolean;
    palette?: ReaderPalette;
    openingActive?: boolean;
    onOpeningPresentationChange?: (next: ReaderOpeningPresentation | null) => void;
  } = $props();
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
<div class="library" class:receding={openingActive} inert={state.busy || reading || state.selection.saving}>
  <ShelfPage shelf={state} liftedBookId={openingActive ? state.openingBook?.id ?? null : null} />
  {#if state.selection.active}
    <SelectionBar shelf={state} />
  {:else if state.current}
    <NowReadingBar entries={state.recent} bind:index={state.recentIndex} open={(book, origin) => state.open(book, origin)} />
  {/if}
</div>
<SelectionSheet selection={state.selection} />
{#if state.importing && !reading}
  <div class="overlay" transition:fade={motion.scrim()}>
    <Preloader />
    <p role="status">正在导入…</p>
  </div>
{:else if state.openingBook && (state.busy || reading) && !failed}
  <BookOpening
    book={state.openingBook}
    title={state.openingBook.title}
    origin={state.openingOrigin}
    {palette}
    {ready}
    onPresentationChange={onOpeningPresentationChange}
  />
{/if}

<style>
  .library {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--f7-page-bg-color);
    padding-inline: var(--app-safe-area-left, 0px) var(--app-safe-area-right, 0px);
    transform-origin: center center;
    transition: transform 420ms cubic-bezier(0.32, 0.08, 0.24, 1);
  }
  .library.receding {
    transform: scale(0.968);
  }
  @media (prefers-reduced-motion: reduce) {
    .library { transition: none; }
    .library.receding { transform: none; }
  }
</style>
