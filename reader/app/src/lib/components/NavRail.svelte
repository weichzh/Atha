<script lang="ts">
  import { NavigationBar, NavigationBarItem, NavigationRail, NavigationRailItem } from "material/svelte";
  import { fluentMarkup } from "../icons/catalog.ts";
  import brandIcon from "../../../src-tauri/icons/app-icon.svg?no-inline";
  import type { AppRoute } from "../types.ts";

  type Destination = Exclude<AppRoute, "reader">;
  let { activeTab, onSelect, bookCount }: {
    activeTab: Destination;
    onSelect: (tab: Destination) => void;
    bookCount: number;
  } = $props();

  const items = [
    { value: "library", label: "书架", icon: fluentMarkup("library"), selectedIcon: fluentMarkup("library-filled") },
    { value: "memory", label: "记忆", icon: fluentMarkup("sparkle"), selectedIcon: fluentMarkup("sparkle-filled") },
    { value: "settings", label: "设置", icon: fluentMarkup("settings"), selectedIcon: fluentMarkup("settings-filled") },
  ] as const;

  function select(event: CustomEvent<{ value: string }>) {
    const destination = items.find((item) => item.value === event.detail.value);
    if (destination) onSelect(destination.value);
  }
</script>

<div class="nav-shell">
  <div class="wide-navigation">
    <div class="rail-brand">
      <img src={brandIcon} width="32" height="32" alt="Atha" />
      <span class="tabular">{bookCount} 册</span>
    </div>
    <NavigationRail noToggle aria-label="主导航" value={activeTab} onchange={select}>
      {#each items as item (item.value)}
        <NavigationRailItem value={item.value} label={item.label}
          icon={item.icon} selectedIcon={item.selectedIcon} />
      {/each}
    </NavigationRail>
  </div>
  <div class="compact-navigation">
    <NavigationBar aria-label="主导航" value={activeTab} itemLayout="vertical" onchange={select}>
      {#each items as item (item.value)}
        <NavigationBarItem value={item.value} label={item.label}
          icon={item.icon} selectedIcon={item.selectedIcon} />
      {/each}
    </NavigationBar>
  </div>
</div>

<style>
  .nav-shell {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 30;
    padding: var(--app-safe-area-top) 0 var(--app-safe-area-bottom) var(--app-safe-area-left);
    background: var(--mtrl-sys-color-surface);
  }

  .rail-brand {
    display: grid;
    justify-items: center;
    gap: 6px;
    padding: 16px 0;
    font-size: 12px;
    color: var(--mtrl-sys-color-on-surface-variant);
  }

  .compact-navigation { display: none; }

  @media (max-width: 899px) {
    .nav-shell {
      inset: auto 0 0;
      padding: 0 var(--app-safe-area-right) var(--app-safe-area-bottom) var(--app-safe-area-left);
      background: var(--mtrl-sys-color-surface-container);
    }

    .wide-navigation { display: none; }
    .compact-navigation { display: block; }
  }
</style>
