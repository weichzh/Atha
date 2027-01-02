<script lang="ts">
  import { flushSync } from "svelte";
  import { fade } from "svelte/transition";
  import { f7, Navbar } from "framework7-svelte";
  import { motion } from "../../shared/motion.ts";
  import ShelfIconButton from "./ShelfIconButton.svelte";
  import ShelfToolbar from "./ShelfToolbar.svelte";
  import type { ShelfState } from "./shelf-state.svelte.ts";

  let { shelf, add }: { shelf: ShelfState; add: () => void } = $props();
  const selection = $derived(shelf.selection);
  let field = $state<HTMLInputElement>();

  function searchbar(node: HTMLElement) {
    const bar = f7.searchbar.create({
      el: node, customSearch: true, backdrop: false, disableButton: false,
    });
    $effect(() => {
      if (shelf.searching) bar.enable();
      else if (bar.enabled) bar.disable();
    });
    return { destroy: () => bar.destroy() };
  }

  function search() {
    flushSync(() => shelf.searching = true);
    field?.focus();
  }
</script>

<Navbar>
  {#if selection.active}
    <div class="row selection" in:fade={motion.crossfade()} out:fade={motion.floatingOut()}>
      <ShelfIconButton name="clear" label="退出选择" onclick={() => selection.back()} />
      <strong aria-live="polite">已选 {selection.ids.size} {selection.hasGroups ? "项" : "本"}</strong>
      <button type="button" onclick={() => selection.toggleAll()}>{selection.all ? "取消全选" : "全选"}</button>
    </div>
  {/if}
  <div class="row" inert={shelf.searching || selection.active}>
    <h1>书架</h1>
    {#if shelf.count}
      <ShelfIconButton name="search" label="搜索" onclick={search} />
      {#if shelf.canImport}<ShelfIconButton name="add" label="导入本地书籍" onclick={add} />{/if}
    {/if}
  </div>
  {#if shelf.count}
    <div class="searchbar searchbar-inline row" inert={!shelf.searching || selection.active} use:searchbar>
      <ShelfIconButton name="back" label="退出搜索" onclick={() => shelf.back()} />
      <div class="searchbar-input-wrap">
        <input type="search" bind:this={field} bind:value={shelf.query}
          aria-label="搜索书名或作者" placeholder="搜索书名或作者" />
      </div>
      {#if shelf.query}
        <span class="clear-wrap" transition:fade={motion.crossfade()}>
          <ShelfIconButton name="clear" label="清空输入" onclick={() => {
            shelf.query = "";
            field?.focus();
          }} />
        </span>
      {/if}
    </div>
  {/if}
  {#snippet afterInner()}
    {#if shelf.count}
      <ShelfToolbar group={shelf.group?.name} leave={() => shelf.leaveGroup()}
        selectable={shelf.items.length > 0} count={shelf.visibleCount} filtered={!!shelf.query.trim()} selecting={selection.active}
        select={() => { field?.blur(); selection.active = true; }} sort={() => shelf.sorting = true} />
    {/if}
  {/snippet}
</Navbar>

<style>
  .row {
    position: absolute;
    inset: auto 0 0;
    width: auto;
    height: var(--f7-navbar-link-height);
    padding-inline: var(--f7-subnavbar-inner-padding-left) var(--f7-subnavbar-inner-padding-right);
    display: flex;
    align-items: center;
    gap: 8px;
    transition: opacity var(--motion-base) var(--motion-ease-out);
  }
  .row[inert] { opacity: 0; pointer-events: none; }
  .selection { padding-left: 8px; }
  strong { margin-right: auto; font-size: 19px; white-space: nowrap; }
  .selection button {
    position: relative; overflow: hidden; flex: none; width: auto; min-height: 48px; min-width: 48px;
    border-radius: 24px; color: var(--accent); font: inherit; border: 0; background: none;
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  .selection button:active { transform: scale(var(--motion-press-control)); }
  .clear-wrap { display: contents; }
  h1 { font-size: 27px; line-height: 1.2; margin: 0 auto 0 0; }
  .row.searchbar { padding-left: 8px; gap: 0; background: var(--f7-page-bg-color); }
  .searchbar-input-wrap { flex: 1; min-width: 0; }
  .searchbar input[type=search] { background: transparent; padding: 0 6px; }
  .searchbar input::-webkit-search-cancel-button { display: none; }
  @media (prefers-reduced-motion: reduce) {
    .row, .selection button { transition: none; }
    .selection button:active { transform: none; }
  }
</style>
