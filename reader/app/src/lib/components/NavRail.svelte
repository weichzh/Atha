<script lang="ts">
  import { NavigationBar, NavigationBarItem, NavigationRail, NavigationRailItem } from "material/svelte";
  import { fluentMarkup } from "../icons/catalog.ts";
  import brandIcon from "../../../src-tauri/icons/app-icon.svg?no-inline";
  import { destinations, type NavigationProps } from "../primary-navigation.ts";

  let { activeTab, onSelect, bookCount }: NavigationProps = $props();

  const items = destinations.map(({ id, label, icon, activeIcon }) => ({
    value: id, label, icon: fluentMarkup(icon), selectedIcon: fluentMarkup(activeIcon),
  }));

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
    <NavigationRail expandLabel="展开主导航" collapseLabel="收起主导航" aria-label="主导航" value={activeTab} onchange={select}>
      {#each items as item (item.value)}
        <NavigationRailItem value={item.value} label={item.label}
          icon={item.icon} selectedIcon={item.selectedIcon} />
      {/each}
    </NavigationRail>
  </div>
  <div class="compact-navigation">
    <NavigationBar aria-label="主导航" value={activeTab} onchange={select}>
      {#each items as item (item.value)}
        <NavigationBarItem value={item.value} label={item.label}
          icon={item.icon} selectedIcon={item.selectedIcon} />
      {/each}
    </NavigationBar>
  </div>
</div>

<style>
  .nav-shell {
    position: sticky;
    top: 0;
    height: 100dvh;
    overflow-y: auto;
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
      position: fixed;
      inset: auto 0 0;
      height: auto;
      /* The stock bar already includes env(safe-area-inset-bottom). */
      padding: 0 var(--app-safe-area-right) max(0px, calc(var(--app-safe-area-bottom) - env(safe-area-inset-bottom, 0px))) var(--app-safe-area-left);
      background: var(--mtrl-sys-color-surface-container);
    }

    .wide-navigation { display: none; }
    .compact-navigation { display: block; }
  }
</style>
