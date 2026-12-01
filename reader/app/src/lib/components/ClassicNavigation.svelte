<script lang="ts">
  import FluentIcon from "./ui/FluentIcon.svelte";
  import brandIcon from "../../../src-tauri/icons/app-icon.svg?no-inline";
  import { destinations, type NavigationProps } from "../primary-navigation.ts";

  let { activeTab, onSelect, bookCount }: NavigationProps = $props();
</script>

<nav class="nav-shell classic-navigation" aria-label="主导航">
  <div class="nav-brand">
    <img class="brand-seal" src={brandIcon} width="34" height="34" alt="" />
    <div class="brand-text">
      <span class="brand-name">Atha</span>
      <span class="brand-sub tabular">{bookCount} 册藏书</span>
    </div>
  </div>

  <div class="nav-items">
    {#each destinations as item (item.id)}
      {@const active = activeTab === item.id}
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        title={item.label}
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
  /* Three shapes share one markup: a floating tab bar on phones, a rail on tablets and in
     landscape, and a full sidebar on roomy desktop windows. The shell reserves its actual width. */
  .nav-shell {
    position: fixed;
    z-index: 30;
    inset: auto calc(12px + var(--app-safe-area-right)) calc(var(--shell-mobile-nav-gap) + var(--app-safe-area-bottom)) calc(12px + var(--app-safe-area-left));
    max-width: 440px;
    margin-inline: auto;
    padding: 5px 6px;
    border-radius: var(--radius-pill);
    background: var(--bg-glass-strong);
    box-shadow: var(--shell-nav-shadow, var(--shadow-island));
  }

  .nav-brand {
    display: none;
  }

  .brand-seal {
    width: 34px;
    height: 34px;
    display: block;
    flex: none;
    border-radius: 9px;
  }

  .brand-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .brand-name {
    font-family: var(--font-serif);
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.15;
    color: var(--ink-primary);
  }

  .brand-sub {
    font-size: 12px;
    color: var(--ink-muted);
    margin-top: 2px;
  }

  .nav-items {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }

  .nav-item {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: calc(var(--shell-mobile-nav-height) - 10px);
    padding: 4px 3px;
    border-radius: var(--radius-pill);
    color: var(--ink-secondary);
    font-size: 12px;
    font-weight: 500;
    line-height: 1.2;
    text-align: center;
    touch-action: manipulation;
    transition: color 180ms var(--ease-smooth), background-color 180ms var(--ease-smooth);
  }

  .nav-item.active {
    color: var(--ink-primary);
    font-weight: 600;
  }

  .active-indicator {
    position: absolute;
    inset: 0;
    z-index: 0;
    border-radius: inherit;
    background: var(--accent-soft);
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

  @media (hover: hover) {
    .nav-item:hover:not(.active) {
      background: var(--bg-well);
      color: var(--ink-primary);
    }
  }

  /* Rail: tablets, narrow desktop windows and phones turned sideways keep the full height. */
  @media (min-width: 600px) {
    .nav-shell {
      position: sticky;
      inset: 0 auto auto 0;
      height: 100dvh;
      overflow-y: auto;
      width: calc(var(--classic-rail-width) + var(--app-safe-area-left));
      max-width: none;
      margin: 0;
      padding: calc(14px + var(--app-safe-area-top)) 8px calc(14px + var(--app-safe-area-bottom)) calc(8px + var(--app-safe-area-left));
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 18px;
      border-radius: 0;
      background: var(--bg-sidebar);
      box-shadow: inset -1px 0 0 var(--line-soft);
    }

    .nav-brand {
      display: flex;
      justify-content: center;
    }

    .brand-text {
      display: none;
    }

    .nav-items {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .nav-item {
      min-height: 56px;
      gap: 4px;
      padding: 0;
      border-radius: var(--radius-md);
      font-size: 12px;
    }

    .nav-icon {
      justify-content: center;
      width: 52px;
      height: 30px;
      border-radius: var(--radius-pill);
      transition: background-color 180ms var(--ease-smooth);
    }

    .active-indicator {
      display: none;
    }

    .nav-item.active .nav-icon {
      background: var(--accent-soft);
    }

    @media (hover: hover) {
      .nav-item:hover:not(.active) {
        background: transparent;
      }

      .nav-item:hover:not(.active) .nav-icon {
        background: var(--bg-well-hover);
      }
    }
  }

  @media (min-width: 600px) and (max-height: 430px) {
    .nav-shell {
      gap: 10px;
      padding-block: calc(8px + var(--app-safe-area-top)) calc(8px + var(--app-safe-area-bottom));
    }

    .brand-seal {
      width: 30px;
      height: 30px;
    }

    .nav-item {
      min-height: 50px;
    }
  }

  /* Sidebar: a quiet, full-height column that names the library. */
  @media (min-width: 1100px) and (min-height: 560px) {
    .nav-shell {
      width: calc(232px + var(--app-safe-area-left));
      padding: calc(22px + var(--app-safe-area-top)) 14px calc(18px + var(--app-safe-area-bottom)) calc(14px + var(--app-safe-area-left));
      gap: 26px;
    }

    .nav-brand {
      justify-content: flex-start;
      gap: 11px;
      padding: 0 8px;
    }

    .brand-text {
      display: flex;
    }

    .nav-items {
      gap: 3px;
    }

    .nav-item {
      flex-direction: row;
      justify-content: flex-start;
      gap: 12px;
      min-height: 42px;
      padding: 0 12px;
      border-radius: var(--radius-sm);
      font-size: 14px;
      text-align: start;
    }

    .nav-icon {
      width: auto;
      height: auto;
      background: none !important;
    }

    .active-indicator {
      display: block;
      border-radius: inherit;
      background: var(--bg-surface);
      box-shadow: var(--shadow-xs);
    }

    @media (hover: hover) {
      .nav-item:hover:not(.active) {
        background: var(--bg-well);
      }
    }
  }

  @media (forced-colors: active) {
    /* The active item already draws a Highlight border, so focus needs its own outline. */
    .nav-item:focus-visible {
      outline: 2px solid Highlight;
      outline-offset: 1px;
    }

    .nav-shell {
      border-inline-end: 1px solid CanvasText;
    }

    .nav-item.active {
      color: Highlight;
    }

    .active-indicator,
    .nav-item.active .nav-icon {
      border: 1px solid Highlight;
    }
  }
</style>
