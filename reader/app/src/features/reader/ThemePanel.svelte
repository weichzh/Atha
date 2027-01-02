<script lang="ts">
  import { fade } from "svelte/transition";
  import { motion } from "../../shared/motion.ts";
  import CapsuleSlider from "./CapsuleSlider.svelte";
  import { readerTypography } from "../../lib/data/reader-application-preferences.ts";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import type { ReaderPalette } from "../../lib/types.ts";

  let { engine }: { engine: ReaderEngine } = $props();

  const palettes: readonly { value: ReaderPalette; label: string; tone: "light" | "dark"; bg: string; ink: string }[] = [
    { value: "light", label: "浅色", tone: "light", bg: "#faf9f5", ink: "#1a1916" },
    { value: "paper", label: "纸张", tone: "light", bg: "#f4efe4", ink: "#26211a" },
    { value: "dark", label: "深色", tone: "dark", bg: "#141413", ink: "#e8e3d9" },
    { value: "warm-dark", label: "暖黑", tone: "dark", bg: "#2b221c", ink: "#eadbc6" },
  ];

  let saving = $state(false);
  let failed = $state(false);
  let previewBrightness = $state<number | null>(null);

  const app = $derived(engine.preferences.application);
  const activePalette = $derived(engine.preferences.palette);
  const dark = $derived(activePalette === "dark" || activePalette === "warm-dark");
  const brightness = $derived(previewBrightness ?? app.brightness);

  async function patch(next: Record<string, unknown>) {
    if (saving) return;
    saving = true;
    failed = false;
    try {
      await engine.updatePreferences("application", next);
    } catch {
      failed = true;
    } finally {
      saving = false;
      previewBrightness = null;
    }
  }

  function applyLiveBrightness(value: number) {
    previewBrightness = value;
    const frame = document.querySelector<HTMLElement>(".reading-view .reader-frame");
    frame?.style.setProperty("--reader-brightness", String(value / 100));
  }

  function selectPalette(item: (typeof palettes)[number]) {
    if (item.tone === "dark") void patch({ theme: item.value, nightTheme: item.value });
    else void patch({ theme: item.value, dayTheme: item.value });
  }

  function toggleSystem() {
    void patch({ theme: app.theme === "system" ? activePalette : "system" });
  }

  function toggleDayNight() {
    void patch({ theme: dark ? (app.dayTheme ?? "light") : (app.nightTheme ?? "dark") });
  }
</script>

<div class="theme-panel">
  {#if failed}<p role="alert" transition:fade={motion.crossfade()}>配色切换失败，请重试</p>{/if}

  <div class="top-row">
    <div class="slider-wrap">
      <CapsuleSlider
        value={app.brightness}
        min={readerTypography.brightness.min}
        max={readerTypography.brightness.max}
        step={5}
        label="亮度"
        valuetext={brightness + "%"}
        disabled={saving}
        onPreview={applyLiveBrightness}
        onCommit={next => patch({ brightness: next })}
      >
        {#snippet start()}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 3v2m0 14v2M3 12h2m14 0h2m-2.6-6.4-1.4 1.4M7 17l-1.4 1.4m0-12.8L7 7m10 10 1.4 1.4" />
          </svg>
        {/snippet}
        {#snippet end()}
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <circle cx="12" cy="12" r="4.5" />
            <path d="M12 2v2.2m0 15.6V22M2 12h2.2m15.6 0H22M4.9 4.9l1.6 1.6m11 11 1.6 1.6m0-14.2-1.6 1.6m-11 11-1.6 1.6" />
          </svg>
        {/snippet}
      </CapsuleSlider>
    </div>
    <button
      type="button"
      class="chip-btn"
      aria-pressed={app.theme === "system"}
      disabled={saving}
      onclick={toggleSystem}
    >跟随系统</button>
  </div>

  <div class="swatches" role="group" aria-label="配色方案">
    {#each palettes as item (item.value)}
      <button
        type="button"
        class="swatch"
        class:selected={activePalette === item.value && app.theme !== "system"}
        aria-pressed={activePalette === item.value}
        disabled={saving}
        onclick={() => selectPalette(item)}
      >
        <span class="paper" style:background={item.bg} style:color={item.ink}>Aa</span>
        <span class="name">{item.label}</span>
      </button>
    {/each}
  </div>

  <div class="action-row">
    <button type="button" class="mode-toggle" disabled={saving} onclick={toggleDayNight}>
      {#if dark}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4" />
        </svg>
        切换到白天
      {:else}
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />
        </svg>
        切换到夜间
      {/if}
    </button>
  </div>
</div>

<style>
  .theme-panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 18px 18px 12px;
  }
  p[role="alert"] {
    margin: 0;
    font-size: 13px;
    color: #b43c2c;
  }
  .top-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .slider-wrap { flex: 1; min-width: 0; }
  .chip-btn {
    flex: none;
    height: 42px;
    padding-inline: 14px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: var(--control-track);
    color: var(--ink);
    font-size: 12.5px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--motion-base) var(--motion-ease-std), color var(--motion-base) var(--motion-ease-std), border-color var(--motion-base) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .chip-btn[aria-pressed="true"] {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    border-color: color-mix(in srgb, var(--accent) 55%, transparent);
    color: var(--accent);
  }
  .chip-btn:active { transform: scale(var(--motion-press-control)); }
  .swatches {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }
  .swatch {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    padding: 0;
    background: transparent;
    color: var(--ink);
    cursor: pointer;
    border: 0;
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  .swatch:active { transform: scale(var(--motion-press-control)); }
  .paper {
    display: grid;
    place-items: center;
    width: 100%;
    height: 48px;
    border-radius: 14px;
    font-family: 'Noto Serif SC', 'Songti SC', Georgia, serif;
    font-size: 16px;
    font-weight: 500;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 12%, transparent);
    transition: box-shadow var(--motion-base) var(--motion-ease-std);
  }
  .swatch.selected .paper {
    box-shadow:
      0 0 0 2px var(--panel-surface),
      0 0 0 3.5px var(--accent);
  }
  .swatch[aria-pressed="true"] .name {
    color: var(--accent);
    font-weight: 500;
  }
  .name {
    font-size: 11.5px;
    color: color-mix(in srgb, var(--ink) 68%, transparent);
    line-height: 1;
  }
  .action-row {
    display: flex;
    justify-content: flex-end;
    margin-top: -2px;
  }
  .mode-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding-inline: 12px;
    border-radius: 999px;
    color: var(--accent);
    font-size: 12.5px;
    font-weight: 500;
    background: transparent;
    border: 0;
    cursor: pointer;
    transition: background var(--motion-base) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .mode-toggle:active {
    background: color-mix(in srgb, var(--accent) 10%, transparent);
    transform: scale(var(--motion-press-control));
  }
  @media (prefers-reduced-motion: reduce) {
    .chip-btn, .swatch, .paper, .mode-toggle { transition: none; }
    .chip-btn:active, .swatch:active, .mode-toggle:active { transform: none; }
  }
</style>
