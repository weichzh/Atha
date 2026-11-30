<script lang="ts">
  import FluentIcon from "./ui/FluentIcon.svelte";
  import { RadioGroup } from "bits-ui";
  import {
    DEFAULT_DAY_THEME, DEFAULT_NIGHT_THEME, READER_DAY_THEMES, READER_NIGHT_THEMES, READER_THEMES,
  } from "../../../../web/reader-themes.mjs";
  import type { ReaderEngine } from "../engine/reader-engine.svelte.ts";
  import type { ReaderTheme } from "../types.ts";

  let { engine }: { engine: ReaderEngine } = $props();
  const prefs = $derived(engine.preferences.application);
  const labels: Record<ReaderTheme, string> = {
    system: "跟随系统", light: "浅白", paper: "暖纸", dark: "深色", "warm-dark": "暖暗",
  };
  const groups = [
    { field: "theme", title: "当前书页色调", choices: READER_THEMES, fallback: "system" },
    { field: "dayTheme", title: "日间默认", choices: READER_DAY_THEMES, fallback: DEFAULT_DAY_THEME },
    { field: "nightTheme", title: "夜间默认", choices: READER_NIGHT_THEMES, fallback: DEFAULT_NIGHT_THEME },
  ] as const;

  let saving = $state(false);
  let failed = $state(false);

  async function change(field: typeof groups[number]["field"], value: string) {
    if (saving) return;
    failed = false;
    saving = true;
    try {
      await engine.updatePreferences("application", { [field]: value });
    } catch {
      failed = true;
    } finally {
      saving = false;
    }
  }
</script>

<div class="theme-settings">
  {#each groups as group (group.field)}
    <div class="theme-field" class:current={group.field === "theme"}>
      <div class="theme-label">{group.title}</div>
      <RadioGroup.Root
        class={group.field === "theme" ? "theme-options current-options" : "theme-options"}
        orientation="horizontal"
        aria-label={group.title}
        bind:value={() => prefs[group.field] ?? group.fallback, (value) => void change(group.field, value)}
      >
        {#each group.choices as choice (choice)}
          <RadioGroup.Item class="theme-option" value={choice} aria-label={labels[choice]}>
            {#snippet children({ checked })}
              <span class="theme-swatch" data-opening-theme={choice} aria-hidden="true">
                {#if choice === "system"}<FluentIcon name="dark-theme" size={15} />{:else}Aa{/if}
                {#if checked}<FluentIcon name="checkmark" size={12} />{/if}
              </span>
              <span>{choice === "system" ? "随系统" : labels[choice]}</span>
            {/snippet}
          </RadioGroup.Item>
        {/each}
      </RadioGroup.Root>
    </div>
    {#if group.field === "theme"}
      <p class="theme-help">跟随系统和日夜切换使用下方配色。</p>
    {/if}
  {/each}
  {#if failed}
    <p class="theme-error" role="status">未能保存阅读主题，请重试。</p>
  {/if}
</div>

<style>
  .theme-settings {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 12px;
  }

  .theme-field {
    min-width: 0;
    display: grid;
    gap: 7px;
  }

  .theme-field.current,
  .theme-help,
  .theme-error {
    grid-column: 1 / -1;
  }

  .theme-label {
    color: var(--ink-primary);
    font-size: 13.5px;
    font-weight: 600;
  }

  .theme-help,
  .theme-error {
    margin: 0;
    color: var(--ink-muted);
    font-size: 13px;
  }

  .theme-error { color: var(--danger); }

  :global(.theme-options) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
  }

  :global(.theme-options.current-options) {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  :global(.theme-options .theme-option) {
    display: grid;
    justify-items: center;
    align-content: center;
    min-height: 52px;
    gap: 2px;
    padding: 3px 1px;
    border-radius: var(--radius-sm);
    font-size: 13px;
    color: var(--ink-secondary);
  }

  :global(.theme-options .theme-option:hover) { background: var(--bg-well-hover); }
  :global(.theme-options .theme-option[data-state="checked"]) {
    background: var(--accent-soft);
    color: var(--ink-primary);
    font-weight: 600;
  }

  .theme-swatch {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    width: 39px;
    height: 23px;
    border-radius: var(--radius-xs);
    background: var(--opening-canvas, var(--bg-well-active));
    color: var(--opening-ink, var(--ink-primary));
    font-family: var(--font-serif);
    font-size: 13px;
    font-weight: 600;
  }
</style>
