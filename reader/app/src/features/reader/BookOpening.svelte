<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { motion } from "../../shared/motion.ts";
  import type { LibraryBook } from "../../library.ts";
  import BookCover from "../../shared/components/BookCover.svelte";

  let { book, ready, cancel }: { book: LibraryBook | null; ready: boolean; cancel: () => void } = $props();
  let finished = $state(false);
  let delayed = $state(false);

  onMount(() => {
    const timer = setTimeout(() => delayed = true, 900);
    return () => clearTimeout(timer);
  });
</script>

{#if !finished}
  <div class="opening" class:ready role="status" aria-label="正在打开书籍"
    onanimationend={event => { if (event.target === event.currentTarget && ready) finished = true; }}>
    <div class="scene" aria-hidden="true">
      <div class="volume">
        <div class="paper"></div>
        <div class="leaf"></div>
        <div class="lid">
          {#if book}<BookCover {book} />{:else}<div class="plain"></div>{/if}
        </div>
      </div>
    </div>
    {#if delayed && !ready}<button transition:fade={motion.crossfade()} onclick={cancel}>取消</button>{/if}
  </div>
{/if}

<style>
  .opening {
    position: fixed;
    inset: 0;
    z-index: 15000;
    display: grid;
    place-items: center;
    background: #faf9f5;
    overflow: hidden;
  }
  .scene { width: min(36vw, 26vh, 172px); perspective: 900px; }
  .volume {
    position: relative;
    aspect-ratio: 2/3;
    transform-style: preserve-3d;
    animation: lift 1.8s ease-in-out infinite alternate;
  }
  .paper, .lid, .leaf, .lid::after, .plain {
    position: absolute;
    inset: 0;
    transform-origin: left center;
    background: linear-gradient(90deg, #d6cfbe, #fffefa 14%, #f8f4e9);
  }
  .paper { box-shadow: 2px 2px #d6cfbe, 4px 4px #eee9da, 5px 5px #cdc4b0, 6px 14px 26px #33271130; }
  .plain { background: #155e4b; }
  .lid { transform-style: preserve-3d; }
  .lid::after { content: ""; transform: rotateY(180deg); transform-origin: center; backface-visibility: hidden; background: linear-gradient(90deg, #f8f4e9, #fffefa 85%, #d6cfbe); }
  .lid :global(.cover) { backface-visibility: hidden; }
  .ready { animation: reveal 560ms both; }
  .ready .volume { animation: unfold 470ms cubic-bezier(.3,0,.2,1) both; }
  .ready .lid { animation: turn 420ms cubic-bezier(.3,0,.2,1) both; }
  .ready .leaf { animation: turn 380ms 85ms ease-in-out both; }
  button {
    position: absolute;
    bottom: 12%;
    min-height: 48px;
    padding: 0 24px;
    border-radius: 24px;
    color: var(--accent);
    font-size: 16px;
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  button:active { transform: scale(var(--motion-press-control)); }
  @keyframes lift { from { transform: translateY(0); } to { transform: translateY(-6px); } }
  @keyframes turn { from { transform: rotateY(0deg); } to { transform: rotateY(-179deg); } }
  @keyframes unfold { to { transform: translateX(50%) scale(1.1); } }
  @keyframes reveal { 0%, 70% { opacity: 1; } 100% { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) {
    .volume, .ready .volume, .ready .lid, .ready .leaf { animation: none; }
    .ready { animation-duration: 1ms; }
    button { transition: none; }
    button:active { transform: none; }
  }
</style>
