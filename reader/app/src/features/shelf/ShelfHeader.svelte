<script lang="ts">
  import { flushSync } from "svelte";
  import { f7, Navbar } from "framework7-svelte";
  import ShelfIconButton from "./ShelfIconButton.svelte";
  import ShelfToolbar from "./ShelfToolbar.svelte";
  import type { ShelfState } from "./shelf-state.svelte.ts";

  let { shelf, add }: { shelf: ShelfState; add: () => void } = $props();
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
  <div class="row" inert={shelf.searching}>
    <h1>书架</h1>
    {#if shelf.count}
      <ShelfIconButton name="search" label="搜索" onclick={search} />
      {#if shelf.canImport}<ShelfIconButton name="add" label="导入本地书籍" onclick={add} />{/if}
    {/if}
  </div>
  {#if shelf.count}
    <div class="searchbar searchbar-inline row" inert={!shelf.searching} use:searchbar>
      <ShelfIconButton name="back" label="退出搜索" onclick={() => shelf.back()} />
      <div class="searchbar-input-wrap">
        <input type="search" bind:this={field} bind:value={shelf.query}
          aria-label="搜索书名或作者" placeholder="搜索书名或作者" />
      </div>
      {#if shelf.query}
        <ShelfIconButton name="clear" label="清空输入" onclick={() => {
          shelf.query = "";
          field?.focus();
        }} />
      {/if}
    </div>
  {/if}
  {#snippet afterInner()}
    {#if shelf.count}
      <ShelfToolbar count={shelf.items.length} filtered={!!shelf.query.trim()} sort={() => shelf.sorting = true} />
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
    transition: opacity 150ms ease-out;
  }
  .row[inert] { opacity: 0; pointer-events: none; }
  h1 { font-size: 27px; line-height: 1.2; margin: 0 auto 0 0; }
  .row.searchbar { padding-left: 8px; gap: 0; background: var(--f7-page-bg-color); }
  .searchbar-input-wrap { flex: 1; min-width: 0; }
  .searchbar input[type=search] { background: transparent; padding: 0 6px; }
  .searchbar input::-webkit-search-cancel-button { display: none; }
  @media (prefers-reduced-motion: reduce) {
    .row { transition: none; }
  }
</style>
