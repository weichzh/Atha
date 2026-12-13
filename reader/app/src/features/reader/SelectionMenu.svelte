<script lang="ts">
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";

  let { engine, rect }: { engine: ReaderEngine; rect: DOMRect } = $props();
  let copying = $state(false);

  async function copy() {
    if (copying) return;
    copying = true;
    try {
      const copied = await engine.copySelection();
      engine.showToast(copied ? "已复制" : "请重新选择正文");
    } catch {
      engine.showToast("复制失败，请重试");
    } finally {
      copying = false;
    }
  }
</script>

<div role="group" aria-label="正文选区" class="selection-menu"
  style:--center={rect.left + rect.width / 2 + "px"}
  style:--above={rect.top - 60 + "px"} style:--below={rect.bottom + 28 + "px"}
  class:below={rect.top < 110}>
  <button type="button" onmousedown={event => event.preventDefault()} disabled={copying} onclick={copy}>复制</button>
  <button type="button" onmousedown={event => event.preventDefault()} onclick={() => engine.clearSelection()}>取消</button>
</div>

<style>
  .selection-menu {
    position: fixed;
    z-index: 5;
    left: clamp(8px, calc(var(--center) - 72px), calc(100% - 152px));
    top: clamp(calc(var(--top) + 4px), var(--above), calc(100% - var(--bottom) - 52px));
    display: flex;
    background: #203832;
    color: white;
    border-radius: 14px;
    box-shadow: 0 3px 12px #0003;
    overflow: hidden;
  }
  .below { top: clamp(calc(var(--top) + 4px), var(--below), calc(100% - var(--bottom) - 52px)); }
  .selection-menu button { width: 72px; color: inherit; font-size: 15px; }
  .selection-menu button:active { background: #ffffff25; }
</style>
