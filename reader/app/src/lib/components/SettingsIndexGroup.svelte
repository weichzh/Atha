<script lang="ts" generics="Section extends string">
  import { onMount } from "svelte";
  import createList, { type ListComponent, type ListItem } from "material/components/list";
  import "material/styles/list";
  import { fluentMarkup, type FluentIconName } from "../icons/catalog.ts";

  let { label, items, current, select }: {
    label: string;
    items: readonly { id: Section; label: string; icon: FluentIconName; detail?: string }[];
    current: Section | null;
    select: (id: Section) => void;
  } = $props();

  let host: HTMLDivElement;
  let list = $state<ListComponent<ListItem>>();
  const rows = $derived(items.map(({ id, label, icon, detail }): ListItem => ({
    id, headline: label, supportingText: detail, lines: detail ? 2 : 1,
    leading: { type: "icon", content: fluentMarkup(icon) },
    trailing: { type: "icon", content: fluentMarkup("chevron-right") },
  })));

  function updateCurrent(component: ListComponent<ListItem>) {
    component.setSelection(current ? [current] : []);
    for (const action of component.element.querySelectorAll<HTMLButtonElement>("button.mtrl-list__action")) {
      const id = action.parentElement?.dataset.id;
      if (!id) continue;
      action.dataset.setting = id;
      action.removeAttribute("aria-pressed");
      if (id === current) action.setAttribute("aria-current", "true");
      else action.removeAttribute("aria-current");
    }
  }

  onMount(() => {
    const component = createList({ ariaLabel: label, variant: "segmented", items: rows });
    component.on("select", ({ item }) => {
      const next = items.find(({ id }) => id === item.id);
      if (next) select(next.id);
    });
    host.append(component.element);
    updateCurrent(component);
    list = component;
    return () => component.destroy();
  });

  $effect(() => {
    if (!list) return;
    const component = list;
    const options = component.getAllItems();
    if (options !== rows) {
      options.splice(0, options.length, ...rows);
      void component.refresh().then(() => updateCurrent(component));
    }
  });
  $effect(() => { if (list) updateCurrent(list); });
</script>

<div bind:this={host}></div>
