<script lang="ts">
  import { BlockTitle, List, ListItem, Sheet } from "framework7-svelte";
  import { prefersReducedMotion } from "../../shared/motion.ts";
  import { recentReadingSort, shelfSorts, type ShelfBrowseOrder } from "../../shelf-browse.ts";

  let { opened, order, choose, close }: {
    opened: boolean; order: ShelfBrowseOrder; choose: (order: ShelfBrowseOrder) => void; close: () => void;
  } = $props();
  const options = [["manual", "默认排序"], recentReadingSort, ...shelfSorts] as const;
</script>

<Sheet class="atha-sheet" {opened} style="height:auto" backdrop swipeToClose closeByBackdropClick
  animate={!prefersReducedMotion()} onSheetClose={close}>
  <div class="atha-sheet-body sort-body">
    <div class="atha-sheet-handle" aria-hidden="true"></div>
    <BlockTitle>藏书排序</BlockTitle>
    <List>
      {#each options as [field, label]}
        <ListItem title={label} radio name="shelf-sort" checked={field === order.field}
          onclick={() => choose({ field, reversed: false })} />
      {/each}
    </List>
  </div>
</Sheet>
<style>
  .sort-body { padding-inline: 0; padding-bottom: var(--safe-area-bottom, var(--bottom)); }
  .sort-body :global(.block-title) { margin-top: 4px; }
  .sort-body :global(.list) { margin-bottom: 0; }
</style>
