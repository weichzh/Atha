<script lang="ts">
  import type { ShelfGroupEntry } from "../../shelf-browse.ts";
  import BookCover from "../../shared/components/BookCover.svelte";
  import Icon from "../../shared/components/Icon.svelte";
  let { group }: { group: ShelfGroupEntry } = $props();
  const covers = $derived(group.entries.slice(0, 3));
</script>

<span class="stack" aria-hidden="true" style:--layers={covers.length}>
  {#each covers as entry, index (entry.book.id)}
    <span class="layer" style:--index={index}>
      <BookCover book={entry.book} />
    </span>
  {:else}
    <Icon name="group" />
  {/each}
</span>

<style>
  .stack { display: grid; place-items: center; position: relative; isolation: isolate; aspect-ratio: 2/3; width: 100%; color: var(--accent); }
  .layer {
    position: absolute; width: calc(100% - (var(--layers) - 1) * 9%); aspect-ratio: 2/3;
    bottom: calc(var(--index) * 9%); left: calc(var(--index) * 9%);
    z-index: calc(3 - var(--index)); filter: drop-shadow(1px 1px 2px #182d2440);
  }
</style>
