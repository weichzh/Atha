<script lang="ts">
  import { Subnavbar } from "framework7-svelte";
  import ShelfIconButton from "./ShelfIconButton.svelte";
  let { group, leave, count, filtered, selecting, selectable, select, sort }: {
    group: string | undefined; leave: () => void; count: number; filtered: boolean;
    selecting: boolean; selectable: boolean; select: () => void; sort: () => void;
  } = $props();
</script>

<Subnavbar>
  <div class="sub">
    {#if group && !selecting}
      <div class="back"><ShelfIconButton name="back" label="返回全部藏书" onclick={leave} /></div>
    {/if}
    <h2><span>{group ?? (filtered ? "搜索结果" : "全部藏书")}</span> <small>{count} 本</small></h2>
    {#if selectable && !selecting}
      <ShelfIconButton name="select" label="选择书籍" onclick={select} />
    {/if}
    {#if !selecting}<ShelfIconButton name="sort" label="排序" onclick={sort} />{/if}
  </div>
</Subnavbar>

<style>
  .sub { display: flex; gap: 8px; align-items: center; width: 100%; }
  .back { margin-inline: -10px -8px; }
  h2 { display: flex; align-items: baseline; gap: 8px; min-width: 0; font-size: 16px; margin: 0 auto 0 0; }
  span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { flex: none; font-weight: 400; opacity: .7; }
</style>
