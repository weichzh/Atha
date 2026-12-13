<script lang="ts">
  import type { LibraryBook } from "../../library.ts";
  import type { ShelfEntry } from "../../shelf-browse.ts";
  import BookCover from "../../shared/components/BookCover.svelte";
  import Icon from "../../shared/components/Icon.svelte";
  let { entry, current, open }: {
    entry: ShelfEntry; current: boolean; open: (book: LibraryBook) => void;
  } = $props();
  const percent = $derived(entry.fact?.percent);
</script>

<button aria-current={current ? "true" : undefined} onclick={() => open(entry.book)}>
  <span class="art">
    <BookCover book={entry.book} />
    {#if current}<span class="mark"><Icon name="bars" /></span>{/if}
  </span>
  <b>{entry.book.title}</b>
  <small>
    <span class="author">{entry.author}</span>
    {#if percent != null}<span class="percent">{percent}%</span>{/if}
  </small>
</button>

<style>
  button { position: relative; overflow: hidden; width: 100%; min-width: 0; text-align: left; font: inherit; background: none; padding: 0; border: 0; color: inherit; }
  button:active { opacity: .72; }
  .art { position: relative; display: block; }
  .mark { position: absolute; right: 5px; bottom: 5px; display: grid; border-radius: 50%; background: #192824e8; color: white; }
  b, .author { display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  b { margin: 8px 0 3px; font-size: 15px; font-weight: 600; }
  small { display: flex; align-items: baseline; gap: 4px; font-size: 12px; opacity: .72; }
  .author { min-width: 0; flex: 1; }
  .percent { flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
</style>
