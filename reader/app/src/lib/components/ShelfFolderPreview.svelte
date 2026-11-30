<script lang="ts">
  import FluentIcon from "./ui/FluentIcon.svelte";
  import type { ShelfEntry } from "../../shelf-browse.ts";
  import BookCover from "./BookCover.svelte";

  let { covers, revisions }: { covers: ShelfEntry[]; revisions: Record<string, number> } = $props();
</script>

<div class="folder-preview" class:empty={!covers.length} aria-hidden="true">
  {#each covers as { book }, index (book.id)}
    <BookCover {book} {index} preview coverRevision={revisions[book.id] ?? 0} />
  {:else}
    <FluentIcon name="folder" size="34%" />
  {/each}
</div>

<style>
  .folder-preview {
    width: 100%;
    aspect-ratio: 5 / 7;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: repeat(2, minmax(0, 1fr));
    gap: 6%;
    padding: 9%;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    color: var(--ink-secondary);
  }

  .folder-preview.empty {
    display: grid;
    place-items: center;
    grid-template: 1fr / 1fr;
  }
</style>
