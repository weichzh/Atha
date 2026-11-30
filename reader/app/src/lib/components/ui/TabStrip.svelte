<script lang="ts" generics="Value extends string">
  import { onMount, untrack } from "svelte";
  import createTabs, { type TabsComponent } from "material/components/tabs";
  import "material/styles/tabs";

  let { label, groupId, options, value, disabled = false, select }: {
    label: string;
    groupId: string;
    options: readonly { value: Value; label: string; icon?: string; iconOnly?: boolean }[];
    value: Value;
    disabled?: boolean;
    select: (value: Value) => void;
  } = $props();

  let host: HTMLDivElement;
  let tabs = $state<TabsComponent>();

  onMount(() => {
    const component = createTabs({
      groupId, ariaLabel: label, variant: "secondary", showDivider: true, autoActivate: true, scrollable: false,
      tabs: options.map((option) => ({
        value: option.value, text: option.iconOnly ? undefined : option.label, ariaLabel: option.label,
        icon: option.icon, disabled, state: value === option.value ? "active" : "inactive",
      })),
      on: { change: ({ value }) => {
        const next = options.find((option) => option.value === value);
        if (next && next.value !== untrack(() => valueOfStrip())) select(next.value);
      } },
    });
    host.append(component.element);
    tabs = component;
    return () => component.destroy();
  });

  function valueOfStrip() { return value; }

  $effect(() => {
    if (!tabs) return;
    const next = value;
    let availabilityChanged = false;
    for (const tab of tabs.getTabs()) {
      const config = options.find((option) => option.value === tab.getValue());
      if (!config) continue;
      const text = config.iconOnly ? "" : config.label;
      if (text !== tab.getText()) tab.setText(text);
      tab.setAriaLabel(config.label);
      tab.element.title = config.label;
      if (config.icon && config.icon !== tab.getIcon()) tab.setIcon(config.icon);
      if (tab.isDisabled() !== disabled) {
        availabilityChanged = true;
        if (disabled) tab.disable();
        else tab.enable();
      }
    }
    // The library syncs the roving tab stop on activation, not on enable/disable.
    if (availabilityChanged || tabs.getActiveTab()?.getValue() !== next) tabs.setActiveTab(next);
  });
</script>

<div class="tabs-mount" bind:this={host}></div>

<style>
  .tabs-mount { min-inline-size: 0; }

  @media (forced-colors: active) {
    .tabs-mount :global(.mtrl-tabs__indicator) {
      forced-color-adjust: none;
      background-color: Highlight;
    }

    .tabs-mount :global(.mtrl-tab:focus-visible) {
      /* The app's forced-color focus text uses HighlightText. */
      background-color: Highlight;
      outline-color: HighlightText;
    }
  }
</style>
