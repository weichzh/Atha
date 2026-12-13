<script lang="ts">
  import type { LibraryBook } from "../../library.ts";
  import type { ShelfEntry } from "../../shelf-browse.ts";
  import BookItem from "./BookItem.svelte";
  let { items, current, open }: {
    items: ShelfEntry[]; current: string | undefined; open: (book: LibraryBook) => void;
  } = $props();
</script>

<div class="grid">
  {#each items as entry (entry.book.id)}
    <BookItem {entry} current={entry.book.id === current} {open} />
  {/each}
</div>

<style>
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px 15px; align-items: start; }
</style>
