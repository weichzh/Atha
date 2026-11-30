<!-- Adapted from shadcn-svelte Maia Dropdown Menu Content and Radio Item (MIT); see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import { ArrowDown, ArrowDownUp, ArrowUp, Check, ChevronDown } from "@lucide/svelte";
  import { DropdownMenu as Menu } from "bits-ui";
  import { chooseShelfSort, shelfSorts, type ShelfOrder } from "../../shelf-browse.ts";

  let { order = $bindable(), open = $bindable(false) }: { order: ShelfOrder; open?: boolean } = $props();

  const option = $derived(shelfSorts.find(([field]) => field === order.field)!);
  const direction = $derived(order.reversed ? option[3] : option[2]);
  const DirectionIcon = $derived(((order.field === "added" || order.field === "progress") !== order.reversed) ? ArrowDown : ArrowUp);

  function changeField(value: string) {
    const next = shelfSorts.find(([field]) => field === value);
    if (next && next[0] !== order.field) order = chooseShelfSort(order, next[0]);
  }
</script>

{#snippet indicator(checked: boolean)}
  <span data-slot="dropdown-menu-radio-item-indicator" aria-hidden="true">
    {#if checked}<Check size={15} />{/if}
  </span>
{/snippet}

<Menu.Root bind:open>
  <Menu.Trigger data-slot="dropdown-menu-trigger" class="pill-btn sort-menu-trigger"
    aria-label={`排序：${option[1]} · ${direction}`}>
    <ArrowDownUp size={16} aria-hidden="true" />
    <span class="sort-field">{option[1]}</span>
    <span class="sort-direction"><DirectionIcon size={13} aria-hidden="true" />{direction}</span>
    <ChevronDown size={13} aria-hidden="true" />
  </Menu.Trigger>
  <Menu.Portal>
    <Menu.Content data-slot="dropdown-menu-content" class="shelf-sort-menu" aria-label="书架排序"
      align="start" sideOffset={6} collisionPadding={12}>
      <Menu.RadioGroup aria-label="排序依据" value={order.field} onValueChange={changeField}>
        <Menu.GroupHeading class="shelf-sort-label">排序依据</Menu.GroupHeading>
        {#each shelfSorts as [field, label] (field)}
          <Menu.RadioItem value={field} data-slot="dropdown-menu-radio-item" class="shelf-sort-item" closeOnSelect={true}>
            {#snippet children({ checked })}<span>{label}</span>{@render indicator(checked)}{/snippet}
          </Menu.RadioItem>
        {/each}
      </Menu.RadioGroup>
      <Menu.Separator class="shelf-sort-divider" />
      <Menu.RadioGroup aria-label="方向" value={order.reversed ? "reverse" : "forward"}
        onValueChange={(value) => { order = { field: order.field, reversed: value === "reverse" }; }}>
        <Menu.GroupHeading class="shelf-sort-label">方向</Menu.GroupHeading>
        {#each [["forward", option[2]], ["reverse", option[3]]] as [value, label] (value)}
          <Menu.RadioItem {value} data-slot="dropdown-menu-radio-item" class="shelf-sort-item" closeOnSelect={true}>
            {#snippet children({ checked })}<span>{label}</span>{@render indicator(checked)}{/snippet}
          </Menu.RadioItem>
        {/each}
      </Menu.RadioGroup>
    </Menu.Content>
  </Menu.Portal>
</Menu.Root>

<style>
  :global(.sort-menu-trigger) {
    min-height: 44px;
    gap: 5px;
    padding-inline: 9px;
    border-radius: var(--radius-sm);
    font-size: 13px;
  }

  :global(.sort-menu-trigger[aria-expanded="true"]) { background: var(--accent-soft); }
  .sort-direction { display: inline-flex; align-items: center; gap: 3px; color: var(--ink-secondary); font-weight: 450; }

  :global(.shelf-sort-menu) {
    min-width: 192px;
    max-height: var(--bits-dropdown-menu-content-available-height);
    overflow-y: auto;
    padding: 5px;
    outline: none;
    border-radius: var(--radius-sm);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-popover);
    color: var(--ink-primary);
  }

  :global(.shelf-sort-label) {
    padding: 4px 10px;
    color: var(--ink-secondary);
    font-size: 12px;
  }

  :global(.shelf-sort-item) {
    display: flex;
    min-height: 44px;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 0 10px;
    border-radius: var(--radius-xs);
    outline: none;
    font-size: 14px;
    cursor: pointer;
  }

  :global(.shelf-sort-item[aria-checked="true"]) { color: var(--accent); font-weight: 650; }
  :global(.shelf-sort-item[data-highlighted]) { background: var(--focus-fill); color: var(--ink-primary); }
  :global(.shelf-sort-divider) { height: 1px; margin: 4px; background: var(--bg-well-active); }
  [data-slot="dropdown-menu-radio-item-indicator"] { display: inline-flex; width: 15px; }

  @media (forced-colors: active) {
    :global(.shelf-sort-menu) { border: 1px solid ButtonText; }
    :global(.shelf-sort-item[data-highlighted]) {
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
    }
  }
</style>
