<script lang="ts">
  import { itemKey } from "../../shelf-arrangement.ts";
  import type { ShelfState } from "./shelf-state.svelte.ts";
  import BookItem from "./BookItem.svelte";

  let { shelf }: { shelf: ShelfState } = $props();
</script>

<div class="grid">
  {#each shelf.items as item (itemKey(item))}
    <BookItem {item} pinned={shelf.pinned.has(itemKey(item))} selection={shelf.selection}
      current={"book" in item && item.book.id === shelf.current?.book.id}
      open={() => "book" in item ? shelf.open(item.book) : shelf.enterGroup(item.id)} />
  {/each}
</div>

<style>
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px 15px; align-items: start; }
</style>
