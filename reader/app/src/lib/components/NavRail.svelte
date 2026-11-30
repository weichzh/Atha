<script lang="ts">
  import FluentIcon from "./ui/FluentIcon.svelte";
  import type { FluentIconName } from "../icons/catalog.ts";
  import brandIcon from "../../../src-tauri/icons/app-icon.svg?no-inline";
  import type { AppRoute } from "../types.ts";

  interface Props {
    activeTab: Exclude<AppRoute, "reader">;
    onSelect: (tab: Exclude<AppRoute, "reader">) => void;
    bookCount?: number;
  }

  let { activeTab, onSelect, bookCount = 0 }: Props = $props();

  const items: { id: Exclude<AppRoute, "reader">; label: string; icon: FluentIconName; activeIcon: FluentIconName }[] = [
    { id: "library", label: "书架", icon: "library", activeIcon: "library-filled" },
    { id: "memory", label: "记忆", icon: "sparkle", activeIcon: "sparkle-filled" },
    { id: "settings", label: "设置", icon: "settings", activeIcon: "settings-filled" },
  ];
</script>

<nav class="nav-shell" aria-label="主导航">
  <div class="nav-brand">
    <img class="brand-seal" src={brandIcon} width="34" height="34" alt="" />
    <div class="brand-text">
      <span class="brand-name">Atha</span>
      <span class="brand-sub tabular">{bookCount} 册藏书</span>
    </div>
  </div>

  <div class="nav-items">
    {#each items as item (item.id)}
      {@const active = activeTab === item.id}
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        class="nav-item"
        class:active
        onclick={() => onSelect(item.id)}
      >
        {#if active}
          <span class="active-indicator" aria-hidden="true"></span>
        {/if}
        <span class="nav-icon">
          <FluentIcon name={active ? item.activeIcon : item.icon} size={20} />
        </span>
        <span class="nav-label">{item.label}</span>
      </button>
    {/each}
  </div>
</nav>

<style>
  .nav-shell {
    position: fixed;
    left: calc(20px + var(--app-safe-area-left));
    top: calc(24px + var(--app-safe-area-top));
    bottom: calc(24px + var(--app-safe-area-bottom));
    width: 196px;
    z-index: 30;
    display: flex;
    flex-direction: column;
    padding: 20px 14px;
    border-radius: var(--radius-xl);
    background: var(--bg-glass);
    backdrop-filter: var(--shell-nav-backdrop, blur(24px) saturate(160%));
    -webkit-backdrop-filter: var(--shell-nav-backdrop, blur(24px) saturate(160%));
    box-shadow: var(--shell-nav-shadow, var(--shadow-island));
  }

  .nav-brand {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 4px 10px 24px;
  }

  .brand-seal {
    width: 34px;
    height: 34px;
    display: block;
    flex: none;
  }

  .brand-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .brand-name {
    font-family: var(--font-serif);
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.2;
    color: var(--ink-primary);
  }

  .brand-sub {
    font-size: 11.5px;
    color: var(--ink-muted);
    margin-top: 2px;
  }

  .nav-items {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .nav-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 11px;
    min-height: 44px;
    padding: 0 14px;
    border-radius: var(--radius-md);
    color: var(--ink-secondary);
    font-size: 14px;
    font-weight: 500;
    transition: color 180ms var(--ease-smooth), background-color 180ms var(--ease-smooth);
    text-align: left;
  }

  .nav-item:hover:not(.active) {
    background: var(--bg-well);
    color: var(--ink-primary);
  }

  .nav-item.active {
    color: var(--ink-primary);
    font-weight: 600;
  }

  .active-indicator {
    position: absolute;
    inset: 0;
    border-radius: var(--radius-md);
    background: var(--bg-pill-active);
    box-shadow: var(--shadow-xs);
    z-index: 0;
  }

  .nav-item:is(:focus-visible, :active) .active-indicator {
    background: transparent;
    box-shadow: none;
  }

  .nav-icon,
  .nav-label {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
  }

  .nav-item.active .nav-icon {
    color: var(--accent);
  }

  @media (max-width: 899px) {
    .nav-shell {
      inset: auto calc(12px + var(--app-safe-area-right)) calc(var(--shell-mobile-nav-gap) + var(--app-safe-area-bottom)) calc(12px + var(--app-safe-area-left));
      width: auto;
      max-width: 440px;
      margin-inline: auto;
      padding: 5px 6px;
      border-radius: var(--radius-pill);
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.09), transparent 65%), var(--bg-glass-strong);
      box-shadow: var(--shell-nav-shadow, var(--shadow-island));
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
    }

    .nav-brand {
      display: none;
    }

    .nav-items {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4px;
    }

    .nav-item {
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      padding: 4px 3px;
      min-height: calc(var(--shell-mobile-nav-height) - 10px);
      border-radius: var(--radius-pill);
      font-size: 12px;
      line-height: 1.2;
      text-align: center;
      touch-action: manipulation;
    }


    .active-indicator {
      border-radius: inherit;
      background: var(--accent-soft);
      box-shadow: none;
    }
  }

  @media (forced-colors: active) {
    .nav-item.active {
      color: Highlight;
    }

    .active-indicator {
      border: 1px solid Highlight;
    }
  }
</style>
