<script lang="ts">
  import FluentIcon from "./ui/FluentIcon.svelte";
  import MaterialButton from "./ui/Button.svelte";
  import AnchoredMenu from "./ui/AnchoredMenu.svelte";
  import { fluentMarkup } from "../icons/catalog.ts";
  import { chooseShelfSort, shelfSorts, type ShelfOrder } from "../../shelf-browse.ts";

  let { order = $bindable(), open = $bindable(false) }: { order: ShelfOrder; open?: boolean } = $props();
  let anchor = $state<HTMLButtonElement>();
  const option = $derived(shelfSorts.find(([field]) => field === order.field)!);
  const direction = $derived(order.reversed ? option[3] : option[2]);
  const directionIcon = $derived(((order.field === "added" || order.field === "progress") !== order.reversed) ? "arrow-down" : "arrow-up");
  const checked = $derived(new Set([order.field, order.reversed ? "reverse" : "forward"]));
  const items = $derived([
    ...shelfSorts.map(([id, text]) => ({ id, text, icon: id === order.field ? fluentMarkup("checkmark") : undefined })),
    { type: "divider" as const },
    { id: "forward", text: option[2], icon: order.reversed ? undefined : fluentMarkup("checkmark") },
    { id: "reverse", text: option[3], icon: order.reversed ? fluentMarkup("checkmark") : undefined },
  ]);

  function select(value: string) {
    if (value === "forward" || value === "reverse") {
      order = { field: order.field, reversed: value === "reverse" };
      return;
    }
    const next = shelfSorts.find(([field]) => field === value);
    if (next && next[0] !== order.field) order = chooseShelfSort(order, next[0]);
  }
</script>

<MaterialButton variant="tonal" bind:button={anchor} class="sort-menu-trigger" data-slot="dropdown-menu-trigger"
  aria-haspopup="menu" aria-expanded={open} aria-label={`排序：${option[1]} · ${direction}`}>
  <span class="order-label">
    <span class="order-part"><FluentIcon name="arrow-sort" size={16} /> <span class="sort-field">{option[1]}</span></span>
    <span class="order-part"><FluentIcon name={directionIcon} size={13} /> <span class="sort-direction">{direction}</span></span>
  </span>
</MaterialButton>
<AnchoredMenu {anchor} label="书架排序" class="shelf-sort-menu" {items} {checked}
  bind:open {select} position="bottom-start" />

<style>
  /* Keep both the field and its direction readable when the toolbar column narrows. */
  :global(.sort-menu-trigger) { max-inline-size: 100%; }
  .order-label { white-space: normal; }
  .order-part { display: inline-block; white-space: nowrap; }
</style>
