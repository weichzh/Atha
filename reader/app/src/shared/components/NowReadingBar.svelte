<script lang="ts">
  import { tick } from "svelte";
  import { fly } from "svelte/transition";
  import Swiper from "swiper";
  import "swiper/css";
  import { DURATION, motion, prefersReducedMotion } from "../motion.ts";
  import { captureBookCoverOrigin, type BookOpeningOrigin } from "../../features/reader/book-opening.ts";
  import type { ShelfEntry } from "../../shelf-browse.ts";
  import { coverUrl, type LibraryBook } from "../../library.ts";
  import BookCover from "./BookCover.svelte";
  import Icon from "./Icon.svelte";

  let { entries, index = $bindable(), open }: {
    entries: ShelfEntry[]; index: number; open: (book: LibraryBook, origin?: BookOpeningOrigin | null) => void;
  } = $props();

  let slider: Swiper;
  function attach(node: HTMLElement) {
    slider = new Swiper(node, {
      initialSlide: index,
      rewind: true,
      speed: prefersReducedMotion() ? 0 : DURATION.swiper,
      on: { slideChange: instance => index = instance.activeIndex },
    });
    return { destroy: () => slider.destroy() };
  }

  async function navigate(event: KeyboardEvent) {
    if (event.key === "ArrowRight") slider.slideNext();
    else if (event.key === "ArrowLeft") slider.slidePrev();
    else return;
    event.preventDefault();
    await tick();
    slider.slides[slider.activeIndex].querySelector("button")?.focus({ preventScroll: true });
  }
</script>

{#key entries}
  <div class="swiper" use:attach aria-live="polite" in:fly={motion.barIn()}>
    <div class="swiper-wrapper">
      {#each entries as { book, fact }, i (book.id)}
        <div class="swiper-slide" inert={index !== i}>
          <button class="no-ripple" onclick={event => open(book, captureBookCoverOrigin(event.currentTarget))} onkeydown={navigate} style:--hue={parseInt(book.id.slice(0, 4), 16) % 360}>
            {#if book.hasCover || book.hasCustomCover}
              <img class="tint" src={coverUrl(book.id)} alt="" />
            {/if}
            <span class="thumb"><BookCover {book} /></span>
            <span class="details">
              <b>{book.title}</b>
              <small>继续阅读{fact?.status === "finished" ? " · 已读完" : fact?.percent != null ? " · " + fact.percent + "%" : ""}</small>
            </span>
            <span class="round"><Icon name="book" /></span>
            {#if fact?.percent != null}<span class="progress" style:width={fact.percent + "%"}></span>{/if}
          </button>
        </div>
      {/each}
    </div>
  </div>
{/key}

<style>
  .swiper {
    position: absolute; bottom: calc(12px + var(--bottom)); left: calc(10px + var(--app-safe-area-left, 0px));
    right: calc(10px + var(--app-safe-area-right, 0px)); border-radius: 17px; z-index: 10;
    overflow: hidden; box-shadow: 0 5px 18px #0002;
  }
  button {
    position: relative; display: flex; align-items: center; gap: 12px; width: 100%; border: none;
    background: hsl(var(--hue) 32% 24%); color: white; padding: 10px 13px;
    overflow: hidden; font: inherit; text-align: left; isolation: isolate;
    -webkit-tap-highlight-color: transparent;
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  button:active { transform: scale(var(--motion-press-card)); }
  .tint { position: absolute; inset: -25%; width: 150%; height: 150%; filter: blur(22px) brightness(.52) saturate(1.4); z-index: -1; }
  .thumb { flex: none; width: 39px; }
  .details { min-width: 0; flex: 1; }
  b, small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  b { font-size: 16px; margin-bottom: 4px; }
  small { font-size: 12px; opacity: .86; }
  .round {
    flex: none; display: grid; place-items: center; width: 42px; height: 42px;
    border-radius: 50%; background: #fff7e9; color: #233833;
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  button:active .round { transform: scale(var(--motion-press-icon)); }
  .progress {
    position: absolute; bottom: 0; left: 0; height: 3px; background: #ffd0a0;
    transition: width var(--motion-panel) var(--motion-ease-out);
  }
  @media (prefers-reduced-motion: reduce) {
    button, .round, .progress { transition: none; }
    button:active, button:active .round { transform: none; }
  }
</style>
