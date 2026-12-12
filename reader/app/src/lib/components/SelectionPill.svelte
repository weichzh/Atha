<script lang="ts">
  import { Toolbar } from "material/svelte";
  import MaterialButton from "./ui/Button.svelte";
  import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom";
  import FluentIcon from "./ui/FluentIcon.svelte";
  import { prefersReducedMotion as reducedMotion } from "svelte/motion";
  import { scale } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import type { ActiveSelectionState } from "../types.ts";

  interface Props {
    selection: ActiveSelectionState;
    onReassociate?: () => void;
    onHighlight: () => void;
    onDiscuss: () => void;
    onLookup: () => void;
    onTranslate: () => void;
    onCopy: () => void;
    onDelete?: () => void;
  }

  let {
    selection,
    onReassociate, onHighlight,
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
  transition:scale={{ start: 0.94, duration: reducedMotion.current ? 0 : 150, easing: cubicOut }}
>
  <Toolbar variant="floating" color="vibrant" aria-label="选区操作">
  <div class="selection-actions">
  {#if onReassociate}
    <MaterialButton variant="filled" onpointerdown={preserveSelectionOnPress} onclick={onReassociate}>关联到此处</MaterialButton>
  {:else}
  {#if !selection.existingRootId}
    <MaterialButton kind="icon" variant="standard" class="cap-btn" type="button" aria-label="标注" title="标注" onclick={onHighlight}>
      <FluentIcon name="highlight" size={18} />
    </MaterialButton>
  {/if}
  <MaterialButton kind="icon" variant="standard" class="cap-btn" type="button" aria-label="对话" title="对话" onclick={onDiscuss}>
    <FluentIcon name="comment-add" size={18} />
  </MaterialButton>
  <MaterialButton kind="icon" variant="standard" class="cap-btn" type="button" aria-label="查词" title="查词" onclick={onLookup}>
    <FluentIcon name="book-open" size={18} />
  </MaterialButton>
  {#if selection.existingRootId}
    {#if onDelete}
      <MaterialButton kind="icon" variant="standard" tone="error" class="cap-btn danger" type="button" aria-label="删除" title="删除" onclick={onDelete}>
        <FluentIcon name="delete" size={18} />
      </MaterialButton>
    {/if}
  {:else}
    <MaterialButton kind="icon" variant="standard" class="cap-btn" type="button" aria-label="翻译" title="翻译" aria-haspopup="dialog" onclick={onTranslate} onpointerdown={preserveSelectionOnPress}>
      <FluentIcon name="translate" size={18} />
    </MaterialButton>
    <MaterialButton kind="icon" variant="standard" class="cap-btn" type="button" aria-label="复制" title="复制" onclick={onCopy} onpointerdown={preserveSelectionOnPress}>
      <FluentIcon name="copy" size={18} />
    </MaterialButton>
  {/if}
  {/if}
  </div>
  </Toolbar>
</div>

<style>
  .selection-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 4px;
    max-inline-size: calc(100vw - max(14px, var(--safe-area-left)) - max(14px, var(--safe-area-right)) - 16px);
  }

  .selection-capsule {
    position: fixed;
    z-index: 65;
    max-width: calc(100vw - max(14px, var(--safe-area-left)) - max(14px, var(--safe-area-right)));
  }
</style>
