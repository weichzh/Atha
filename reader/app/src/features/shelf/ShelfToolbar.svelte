<script lang="ts">
  import { Subnavbar } from "framework7-svelte";
  import ShelfIconButton from "./ShelfIconButton.svelte";
  let { count, filtered, sort }: { count: number; filtered: boolean; sort: () => void } = $props();
</script>

<Subnavbar><div class="sub">
  <h2>{filtered ? "搜索结果" : "全部藏书"} <small>{count} 本</small></h2>
  <ShelfIconButton name="sort" label="排序" onclick={sort} />
</div></Subnavbar>

<style>
  .sub { display: flex; justify-content: space-between; align-items: center; width: 100%; }
  h2 { font-size: 16px; margin: 0; }
  small { font-weight: 400; opacity: .7; margin-left: 6px; }
</style>
