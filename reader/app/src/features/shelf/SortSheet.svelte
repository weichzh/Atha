<script lang="ts">
  import { BlockTitle, List, ListItem, Sheet } from "framework7-svelte";
  import { recentReadingSort, shelfSorts, type ShelfBrowseOrder } from "../../shelf-browse.ts";

  let { opened, order, choose, close }: {
    opened: boolean; order: ShelfBrowseOrder; choose: (order: ShelfBrowseOrder) => void; close: () => void;
  } = $props();
  const options = [["manual", "默认排序"], recentReadingSort, ...shelfSorts] as const;
</script>

<Sheet {opened} style="height:auto" backdrop swipeToClose closeByBackdropClick onSheetClose={close}>
  <div class="handle"></div>
  <BlockTitle>藏书排序</BlockTitle>
  <List>
    {#each options as [field, label]}
      <ListItem title={label} radio name="shelf-sort" checked={field === order.field}
        onclick={() => choose({ field, reversed: false })} />
    {/each}
  </List>
</Sheet>
<style>
  .handle { width: 36px; height: 4px; border-radius: 2px; background: currentColor; opacity: .25; margin: 10px auto -14px; }
</style>
