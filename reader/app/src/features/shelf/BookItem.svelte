<script lang="ts">
  import { fade, scale } from "svelte/transition";
  import { haptic, motion } from "../../shared/motion.ts";
  import { captureBookCoverOrigin, type BookOpeningOrigin } from "../reader/book-opening.ts";
  import type { ShelfSelection } from "./shelf-selection.svelte.ts";
  import { itemId, type ShelfItem } from "../../shelf-arrangement.ts";
  import GroupCover from "./GroupCover.svelte";
  import BookCover from "../../shared/components/BookCover.svelte";
  import Icon from "../../shared/components/Icon.svelte";
  let { item, current, selection, open, pinned, lifted = false }: {
    item: ShelfItem; current: boolean; selection: ShelfSelection; open: (origin?: BookOpeningOrigin | null) => void; pinned: boolean; lifted?: boolean;
  } = $props();
  const id = $derived(itemId(item));
  const checked = $derived(selection.ids.has(id));
  let timer: ReturnType<typeof setTimeout>;
  let startX = 0, startY = 0;
  let pressed = false;

  function start(event: PointerEvent) {
    clearTimeout(timer);
    pressed = false;
    if (event.button || !event.isPrimary || selection.active) return;
    const node = event.currentTarget as HTMLButtonElement;
    startX = event.clientX;
    startY = event.clientY;
    timer = setTimeout(() => {
      if (!node.isConnected || !node.contains(document.elementFromPoint(startX, startY))) return;
      pressed = true;
      haptic();
      selection.toggle(id);
    }, 500);
  }

  function move(event: PointerEvent) {
    if (Math.hypot(event.clientX - startX, event.clientY - startY) > 8) clearTimeout(timer);
  }

  function activate(event: MouseEvent) {
    if (pressed && event.detail) {
      pressed = false;
      return;
    }
    if (selection.active) selection.toggle(id);
    else open(captureBookCoverOrigin(event.currentTarget as Element));
  }
</script>

<button class="no-ripple" aria-current={current && !selection.active ? "true" : undefined}
  aria-pressed={selection.active ? checked : undefined} onclick={activate}
  onpointerdown={start} onpointermove={move}
  onpointerup={() => clearTimeout(timer)} onpointercancel={() => clearTimeout(timer)}
  onpointerleave={() => clearTimeout(timer)}>
  <span class="art" class:lifted>
    {#if "book" in item}
      <BookCover book={item.book} />
    {:else}
      <GroupCover group={item} />
    {/if}
    {#if pinned}<span class="pin" aria-label="已置顶" in:scale={motion.badgeIn()} out:fade={motion.floatingOut()}><Icon name="pin" /></span>{/if}
    {#if selection.active}
      <span class="choice" class:checked in:scale={motion.badgeIn()} out:fade={motion.floatingOut()}>{#if checked}<Icon name="check" />{/if}</span>
    {:else if current}
      <span class="mark" in:scale={motion.badgeIn()} out:fade={motion.floatingOut()}><Icon name="bars" /></span>
    {/if}
  </span>
  {#if "book" in item}
    <b>{item.book.title}</b>
    <small>
      <span class="author">{item.author}</span>
      {#if item.fact?.percent != null}<span class="percent">{item.fact.percent}%</span>{/if}
    </small>
  {:else}
    <b>{item.name}</b>
    <small class="group"><Icon name="group" />分组 · {item.entries.length} 本</small>
  {/if}
</button>

<style>
  button { position: relative; overflow: hidden; width: 100%; min-width: 0; text-align: left; font: inherit; background: none; padding: 0; border: 0; color: inherit; -webkit-tap-highlight-color: transparent; transition: opacity var(--motion-fast) var(--motion-ease-std); }
  button:active { opacity: .82; }
  .art :global(img) { -webkit-user-drag: none; }
  .art { position: relative; display: block; transition: transform var(--motion-fast) var(--motion-ease-out); }
  .art.lifted { opacity: 0; transition: none; }
  button:active .art { transform: scale(var(--motion-press-card)); }
  .group { align-items: center; }
  .group :global(svg) { width: 14px; height: 14px; }
  .pin { position: absolute; right: 4px; top: 4px; background: #192824ed; color: white; padding: 4px; display: grid; border-radius: 50%; }
  .pin :global(svg) { width: 16px; height: 16px; transform: rotate(35deg); }
  .choice {
    position: absolute; bottom: 6px; right: 6px; display: grid; place-items: center;
    width: 24px; height: 24px; box-sizing: border-box; border: 2px solid white;
    border-radius: 50%; color: white; background: #0004; box-shadow: 0 1px 4px #0005;
    transition: background var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .choice.checked { background: var(--accent); transform: scale(1.06); }
  .choice :global(svg) { width: 18px; height: 18px; stroke-width: 3; }
  .mark { position: absolute; right: 5px; bottom: 5px; display: grid; border-radius: 50%; background: #192824e8; color: white; }
  b, .author { display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  b { margin: 8px 0 3px; font-size: 15px; font-weight: 600; }
  small { display: flex; align-items: baseline; gap: 4px; font-size: 12px; opacity: .72; }
  .author { min-width: 0; flex: 1; }
  .percent { flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
  @media (prefers-reduced-motion: reduce) {
    button, .art, .choice { transition: none; }
    button:active .art, .choice.checked { transform: none; }
  }
</style>
