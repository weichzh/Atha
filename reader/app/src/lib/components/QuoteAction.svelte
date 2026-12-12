<script lang="ts">
  import AnchoredMenu from "./ui/AnchoredMenu.svelte";
  import MaterialButton from "./ui/Button.svelte";
  import FluentIcon from "./ui/FluentIcon.svelte";
  import { fluentMarkup } from "../icons/catalog.ts";

  let { id, openSnapshot, reselect, onLinks }: { id: string; onLinks: () => void; reselect: () => void; openSnapshot: () => void } = $props();
  let anchor = $state<HTMLButtonElement>();
</script>

<MaterialButton kind="icon" {id} class="quote-more" bind:button={anchor} aria-label="更多原文操作">
  <FluentIcon name="more-horizontal" size={18} />
</MaterialButton>
<AnchoredMenu {anchor} label="更多原文操作"
  items={[{ id: "snapshot", text: "历史快照", icon: fluentMarkup("history") }, { id: "reselect", text: "重新选择原文" }, { id: "links", text: "引用与被引用" }]}
  select={(id) => id === "snapshot" ? openSnapshot() : id === "links" ? onLinks() : reselect()} />
