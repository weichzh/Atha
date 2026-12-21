<script lang="ts">
  import { readerTypography } from "../../lib/data/reader-application-preferences.ts";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";

  let { engine }: { engine: ReaderEngine } = $props();
  const prefs = $derived(engine.preferences.effective);
  const groups = [
    ["application", "theme", "配色", [["system", "系统"], ["light", "浅色"], ["paper", "纸张"], ["dark", "深色"], ["warm-dark", "暖黑"]]],
    ["application", "fontFamily", "字体", [["book", "原书"], ["serif", "衬线"], ["sans", "无衬线"]]],
    ["application", "density", "行距", [["compact", "紧凑"], ["standard", "标准"], ["comfortable", "舒展"]]],
    ["book", "pageMargin", "页边距", [["narrow", "窄"], ["standard", "标准"], ["wide", "宽"]]],
    ["book", "readingMode", "阅读方式", [["paged", "翻页"], ["scroll", "滚动"]]],
  ] as const;
  let saving = $state(false);
  let failed = $state(false);

  async function change(scope: "application" | "book", key: string, value: string | number) {
    if (saving) return;
    saving = true;
    failed = false;
    try {
      await engine.updatePreferences(scope, { [key]: value });
    } catch {
      failed = true;
    } finally {
      saving = false;
    }
  }
</script>

<div class="settings">
  {#if failed}<p role="alert">排版设置未能保存，请重试</p>{/if}
  <h3>所有书籍</h3>
  <div class="row">
    字号
    <div class="options size">
      <button aria-label="减小字号" disabled={saving || prefs.fontSize <= readerTypography.fontSize.min}
        onclick={() => change("application", "fontSize", prefs.fontSize - 1)}>−</button>
      <output>{prefs.fontSize}</output>
      <button aria-label="增大字号" disabled={saving || prefs.fontSize >= readerTypography.fontSize.max}
        onclick={() => change("application", "fontSize", prefs.fontSize + 1)}>+</button>
    </div>
  </div>
  {#each groups as [scope, key, label, choices]}
    {#if key === "pageMargin"}<h3>仅本书</h3>{/if}
    <div class="row" role="group" aria-label={label}>
      {label}
      <div class="options">
        {#each choices as [value, name]}
          <button aria-pressed={prefs[key] === value} disabled={saving}
            onclick={() => change(scope, key, value)}>{name}</button>
        {/each}
      </div>
    </div>
  {/each}
</div>

<style>
  .settings { padding: 0 16px; font-size: 14px; }
  h3 { margin: 16px 0 6px; color: var(--accent); font-size: 13px; font-weight: 500; }
  .row { display: grid; grid-template-columns: 68px 1fr; align-items: center; margin-block: 6px; }
  .options { display: flex; align-items: center; border-radius: 24px; background: color-mix(in srgb, var(--ink) 6%, transparent); }
  .options button { flex: 1; border-radius: inherit; color: inherit; }
  .options button[aria-pressed=true] { background: var(--accent); color: var(--surface); }
  .size button { font-size: 21px; }
  output { min-width: 44px; text-align: center; font-size: 16px; font-variant-numeric: tabular-nums; }
</style>
