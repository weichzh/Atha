<script lang="ts">
  import { coverUrl, type LibraryBook } from "../../library.ts";
  let { book }: { book: LibraryBook } = $props();
  let missing = $state("");
</script>

<span class="cover" aria-hidden="true">
  {#if (book.hasCover || book.hasCustomCover) && missing !== book.id}
    <img loading="lazy" src={coverUrl(book.id)} alt="" onerror={() => missing = book.id} />
  {:else}
    <span class="binding" style:--hue={parseInt(book.id.slice(0, 4), 16) % 360}>
      <span>{book.title}</span>
      <svg viewBox="0 0 120 54" fill="none" stroke="currentColor" stroke-width=".7">
        {#each Array(15) as _, i}
          <path d={`M-2 ${16+i*3} Q32 ${-12+i*5} 60 ${18+i*2} T122 ${12+i*3}`}/>
        {/each}
      </svg>
    </span>
  {/if}
</span>

<style>
  .cover { display: flex; width: 100%; aspect-ratio: 2/3; align-items: end; justify-content: center; container-type: inline-size; }
  .cover img { display:block; width: 100%; height: 100%; min-height: 0; object-fit: contain; object-position: center bottom; }
  .binding {
    width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: space-between;
    background: hsl(var(--hue) 28% 28%); color: #fff6da; box-shadow: 0 2px 4px #202d2926;
  }
  .binding span { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; line-clamp: 4; font: 600 14cqw/1.5 serif; margin: 15% 10% 0; -webkit-line-clamp: 4; }
  .binding svg { width: 100%; opacity: .7; }
</style>
