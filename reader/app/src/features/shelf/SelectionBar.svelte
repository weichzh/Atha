<script lang="ts">
  import { fly } from "svelte/transition";
  import { motion } from "../../shared/motion.ts";
  import { libraryAvailable } from "../../library.ts";
  import Icon from "../../shared/components/Icon.svelte";
  import type { ShelfState } from "./shelf-state.svelte.ts";

  let { shelf }: { shelf: ShelfState } = $props();
  const selection = $derived(shelf.selection);
  const disabled = $derived(selection.saving || !selection.ids.size);
</script>

<div class="actions-bar" role="group" aria-label="书籍操作" in:fly={motion.barIn()} out:fly={motion.barOut()}>
  {#if shelf.manual}
    <button {disabled} onclick={() => shelf.togglePin()}>
      <Icon name="pin" />{shelf.allPinned ? "取消置顶" : "置顶"}
    </button>
  {/if}
  {#if !selection.hasGroups}
    <button disabled={disabled || selection.ids.size !== 1} onclick={() => selection.show("details")}>
      <Icon name="details" />详情
    </button>
    {#if libraryAvailable}
      <button {disabled} onclick={() => selection.favorite()}>
        <Icon name="heart" />{selection.favorites ? "取消收藏" : "收藏"}
      </button>
      <button {disabled} onclick={() => selection.show("groups")}>
        <Icon name="group" />分组
      </button>
      <button class="remove" {disabled} onclick={() => selection.show("remove")}>
        <Icon name="remove" />移出书架
      </button>
    {/if}
  {/if}
</div>

<style>
  .actions-bar {
    position: absolute;
    bottom: calc(12px + var(--bottom));
    left: calc(10px + var(--app-safe-area-left, 0px));
    right: calc(10px + var(--app-safe-area-right, 0px));
    display: flex;
    padding: 6px;
    border-radius: 17px;
    background: #203832;
    box-shadow: 0 5px 18px #0002;
    z-index: 10;
  }
  button {
    position: relative; overflow: hidden; flex: 1; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 6px; min-height: 66px;
    border: 0; border-radius: 12px; padding: 0; font: inherit; font-size: 13px;
    color: white; background: transparent;
    transition: background var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .remove { color: #ffbcae; }
  button:disabled { opacity: .45; }
  button:active:enabled { background: #ffffff20; transform: scale(var(--motion-press-icon)); }
  @media (prefers-reduced-motion: reduce) {
    button { transition: background var(--motion-fast) var(--motion-ease-std); }
    button:active:enabled { transform: none; }
  }
</style>
