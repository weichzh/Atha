<script lang="ts">
  import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom";
  import { BookOpen, Copy, Highlighter, Languages, MessageSquarePlus, Trash2 } from "@lucide/svelte";
  import { prefersReducedMotion as reducedMotion } from "svelte/motion";
  import { scale } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import type { ActiveSelectionState } from "../types.ts";

  interface Props {
    selection: ActiveSelectionState;
    onHighlight: () => void;
    onDiscuss: () => void;
    onLookup: () => void;
    onTranslate: () => void;
    onCopy: () => void;
    onDelete?: () => void;
  }

  let {
    selection,
    onHighlight,
    onDiscuss,
    onLookup,
    onTranslate,
    onCopy,
    onDelete,
  }: Props = $props();

  let pillEl = $state<HTMLDivElement | null>(null);

  function preserveSelectionOnPress(event: PointerEvent) {
    // Focusing a button on press can collapse the selection before click.
    if (event.isPrimary && event.button === 0) event.preventDefault();
  }

  $effect(() => {
    const rect = selection.rect;
    const element = pillEl;
    if (!element) return;
    const virtualEl = { getBoundingClientRect: () => rect };
    let active = true;
    const update = () => {
      const style = getComputedStyle(document.documentElement);
      const inset = (edge: string) => Math.max(14, parseFloat(style.getPropertyValue(`--safe-area-${edge}`)) || 0);
      const padding = { top: inset("top"), right: inset("right"), bottom: inset("bottom"), left: inset("left") };
      void computePosition(virtualEl, element, {
        placement: "top",
        strategy: "fixed",
        middleware: [offset(12), flip({ padding }), shift({ padding, crossAxis: true })],
      }).then(({ x, y }) => {
        if (!active) return;
        element.style.left = `${x}px`;
        element.style.top = `${y}px`;
      });
    };
    const stop = autoUpdate(virtualEl, element, update);
    window.addEventListener("atha-safe-area-change", update);
    return () => {
      active = false;
      stop();
      window.removeEventListener("atha-safe-area-change", update);
    };
  });
</script>

<div
  bind:this={pillEl}
  class="selection-capsule"
  class:fresh-selection={!selection.existingRootId}
  role="toolbar"
  tabindex="-1"
  aria-label="选区操作"
  transition:scale={{ start: 0.94, duration: reducedMotion.current ? 0 : 150, easing: cubicOut }}
>
  {#if !selection.existingRootId}
    <button type="button" class="cap-btn" aria-label="标注" title="标注" onclick={onHighlight}>
      <Highlighter size={18} aria-hidden="true" />
    </button>
  {/if}
  <button type="button" class="cap-btn" aria-label="对话" title="对话" onclick={onDiscuss}>
    <MessageSquarePlus size={18} aria-hidden="true" />
  </button>
  <button type="button" class="cap-btn" aria-label="查词" title="查词" onclick={onLookup}>
    <BookOpen size={18} aria-hidden="true" />
  </button>
  {#if selection.existingRootId}
    {#if onDelete}
      <button type="button" class="cap-btn danger" aria-label="删除" title="删除" onclick={onDelete}>
        <Trash2 size={18} aria-hidden="true" />
      </button>
    {/if}
  {:else}
    <button type="button" class="cap-btn" aria-label="翻译" title="翻译" aria-haspopup="dialog"
      onclick={onTranslate} onpointerdown={preserveSelectionOnPress}>
      <Languages size={18} aria-hidden="true" />
    </button>
    <button type="button" class="cap-btn" aria-label="复制" title="复制" onclick={onCopy}
      onpointerdown={preserveSelectionOnPress}>
      <Copy size={18} aria-hidden="true" />
    </button>
  {/if}
</div>

<style>
  .selection-capsule {
    --control-focus-fill: rgba(255, 255, 255, 0.37);
    --control-press-fill: rgba(255, 255, 255, 0.23);
    --ink-primary: var(--ink-selection-pill);
    position: fixed;
    z-index: 65;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: var(--radius-pill);
    background: var(--bg-selection-pill);
    color: var(--ink-selection-pill);
    backdrop-filter: blur(22px) saturate(160%);
    -webkit-backdrop-filter: blur(22px) saturate(160%);
    box-shadow: var(--shadow-popover);
    max-width: calc(100vw - max(14px, var(--safe-area-left)) - max(14px, var(--safe-area-right)));
    overflow-x: auto;
  }

  .fresh-selection {
    flex-wrap: wrap;
    justify-content: center;
    overflow: visible;
  }

  .cap-btn {
    display: grid;
    place-items: center;
    flex: none;
    inline-size: 36px;
    block-size: 36px;
    padding: 0;
    border-radius: var(--radius-pill);
    color: inherit;
  }

  .cap-btn.danger {
    color: #f48c84;
  }

  @media (hover: hover) {
    .cap-btn:hover {
      background-color: rgba(255, 255, 255, 0.12);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .cap-btn {
      transition: background-color 140ms var(--ease-smooth);
    }
  }

  @media (forced-colors: active) {
    .selection-capsule {
      --control-focus-fill: Highlight;
      --control-press-fill: ButtonText;
    }
  }

  @media (pointer: coarse) {
    .fresh-selection {
      /* Five 44px targets and 8px of padding fit the 228px safe width. */
      column-gap: 0;
      border-radius: var(--radius-xl);
    }

    .cap-btn {
      inline-size: 44px;
      block-size: 44px;
    }
  }
</style>
