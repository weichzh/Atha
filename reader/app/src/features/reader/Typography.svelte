<script lang="ts">
  import { fly } from "svelte/transition";
  import { motion } from "../../shared/motion.ts";
  import CapsuleSlider from "./CapsuleSlider.svelte";
  import Icon from "../../shared/components/Icon.svelte";
  import { readerTypography } from "../../lib/data/reader-application-preferences.ts";
  import { validateUserStylesheet } from "../../../../web/user-stylesheet.mjs";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import type { PageMargin, ReaderDensity, ReaderFontFamily, StyleModule } from "../../lib/types.ts";

  let { engine }: { engine: ReaderEngine } = $props();

  const marginSteps: readonly PageMargin[] = ["narrow", "standard", "wide"];
  const marginLabels: Record<PageMargin, string> = { narrow: "窄", standard: "标准", wide: "宽" };
  const densitySteps: readonly ReaderDensity[] = ["compact", "standard", "comfortable"];
  const densityLabels: Record<ReaderDensity, string> = { compact: "紧凑", standard: "标准", comfortable: "舒展" };
  const fontShort: Record<ReaderFontFamily, string> = { book: "原书", serif: "衬线", sans: "无衬线" };
  const fontChoices: readonly { value: ReaderFontFamily; label: string; sample: string }[] = [
    { value: "book", label: "书籍原设", sample: "inherit" },
    { value: "serif", label: "人文衬线", sample: "'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', Georgia, serif" },
    { value: "sans", label: "现代无衬线", sample: "'PingFang SC', 'Noto Sans SC', system-ui, sans-serif" },
  ];

  let subview = $state<"main" | "font" | "css">("main");
  let navDir = $state<-1 | 0 | 1>(0);
  let saving = $state(false);
  let errorMsg = $state("");
  let previewFontSize = $state<number | null>(null);
  let previewMargin = $state<number | null>(null);
  let previewDensity = $state<number | null>(null);

  let editingCss = $state(false);
  let editingId = $state<string | null>(null);
  let cssName = $state("");
  let cssDraft = $state("");
  let fileInput: HTMLInputElement | undefined = $state();

  const app = $derived(engine.preferences.application);
  const book = $derived(engine.preferences.book);
  const displayFontSize = $derived(previewFontSize ?? app.fontSize);
  const marginIndex = $derived(previewMargin ?? Math.max(0, marginSteps.indexOf(book.pageMargin)));
  const densityIndex = $derived(previewDensity ?? Math.max(0, densitySteps.indexOf(app.density)));
  const cssActive = $derived(book.userStylesEnabled && book.styleModules.some(m => m.enabled && m.css.trim().length > 0));

  export function back(): boolean {
    if (editingCss) {
      navDir = -1;
      editingCss = false;
      errorMsg = "";
      return true;
    }
    if (subview !== "main") {
      navDir = -1;
      subview = "main";
      errorMsg = "";
      return true;
    }
    return false;
  }

  async function change(scope: "application" | "book", patch: Record<string, unknown>) {
    if (saving) return;
    saving = true;
    errorMsg = "";
    try {
      await engine.updatePreferences(scope, patch);
    } catch {
      errorMsg = "设置未能保存，请重试";
    } finally {
      saving = false;
      previewFontSize = null;
      previewMargin = null;
      previewDensity = null;
    }
  }

  function stepFontSize(delta: number) {
    const next = Math.max(
      readerTypography.fontSize.min,
      Math.min(readerTypography.fontSize.max, app.fontSize + delta),
    );
    if (next !== app.fontSize) void change("application", { fontSize: next });
  }

  function makeModuleId(name: string): string {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
    const suffix = Math.random().toString(36).slice(2, 8);
    return slug ? `${slug}-${suffix}` : `style-${suffix}`;
  }

  async function importCssFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    errorMsg = "";
    try {
      const css = await file.text();
      validateUserStylesheet(css);
      const name = file.name.replace(/\.css$/i, "").trim().slice(0, 64) || "自定义样式";
      const next: StyleModule[] = [
        ...book.styleModules,
        { id: makeModuleId(name), name, group: "", enabled: true, css },
      ];
      await change("book", { userStylesEnabled: true, styleModules: next });
    } catch {
      errorMsg = "样式未能导入，请检查语法";
    }
  }

  function openNewCss() {
    navDir = 1;
    editingId = null;
    cssName = "";
    cssDraft = "";
    errorMsg = "";
    editingCss = true;
  }

  function openEditCss(mod: StyleModule) {
    navDir = 1;
    editingId = mod.id;
    cssName = mod.name;
    cssDraft = mod.css;
    errorMsg = "";
    editingCss = true;
  }

  async function saveCssDraft() {
    errorMsg = "";
    try {
      validateUserStylesheet(cssDraft);
      const trimmedName = cssName.trim().slice(0, 64) || "自定义样式";
      const next: StyleModule[] = editingId
        ? book.styleModules.map(m => (m.id === editingId ? { ...m, name: trimmedName, css: cssDraft } : m))
        : [
            ...book.styleModules,
            { id: makeModuleId(trimmedName), name: trimmedName, group: "", enabled: true, css: cssDraft },
          ];
      await change("book", { userStylesEnabled: true, styleModules: next });
      navDir = -1;
      editingCss = false;
    } catch {
      errorMsg = "样式语法无效或包含外部资源";
    }
  }

  async function toggleModule(id: string) {
    const next = book.styleModules.map(m => (m.id === id ? { ...m, enabled: !m.enabled } : m));
    await change("book", { styleModules: next });
  }

  async function removeModule(id: string) {
    const next = book.styleModules.filter(m => m.id !== id);
    await change("book", { styleModules: next });
  }
</script>

<div class="typo-root">
  {#if errorMsg}<p class="error" role="alert">{errorMsg}</p>{/if}

  {#if subview === "main"}
    <div class="view main-view" in:fly={motion.subviewIn(navDir)}>
      <CapsuleSlider
        value={app.fontSize}
        min={readerTypography.fontSize.min}
        max={readerTypography.fontSize.max}
        step={1}
        label="字号"
        valuetext={String(displayFontSize)}
        thumbText={String(displayFontSize)}
        startText="A"
        endText="A"
        startAriaLabel="减小字号"
        endAriaLabel="增大字号"
        onStartTap={() => stepFontSize(-1)}
        onEndTap={() => stepFontSize(1)}
        disabled={saving}
        onPreview={next => (previewFontSize = next)}
        onCommit={next => change("application", { fontSize: next })}
      />

      <div class="pair">
        <CapsuleSlider
          value={Math.max(0, marginSteps.indexOf(book.pageMargin))}
          min={0}
          max={2}
          step={1}
          label="页边距"
          valuetext={marginLabels[marginSteps[marginIndex]]}
          thumbText="边距"
          startText="小"
          endText="大"
          detents={3}
          disabled={saving}
          onPreview={next => (previewMargin = next)}
          onCommit={next => change("book", { pageMargin: marginSteps[next] })}
        />
        <CapsuleSlider
          value={Math.max(0, densitySteps.indexOf(app.density))}
          min={0}
          max={2}
          step={1}
          label="行距"
          valuetext={densityLabels[densitySteps[densityIndex]]}
          thumbText="行距"
          startText="紧"
          endText="松"
          detents={3}
          disabled={saving}
          onPreview={next => (previewDensity = next)}
          onCommit={next => change("application", { density: densitySteps[next] })}
        />
      </div>

      <div class="chips">
        <button type="button" class="chip" disabled={saving} onclick={() => { errorMsg = ""; navDir = 1; subview = "font"; }}>
          <span>{fontShort[app.fontFamily]}</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        <button
          type="button"
          class="chip"
          aria-pressed={book.readingMode === "scroll"}
          disabled={saving}
          onclick={() => change("book", { readingMode: book.readingMode === "paged" ? "scroll" : "paged" })}
        >
          <span>{book.readingMode === "paged" ? "翻页" : "滚动"}</span>
        </button>
        <button
          type="button"
          class="chip"
          class:active-accent={cssActive}
          disabled={saving}
          onclick={() => { errorMsg = ""; navDir = 1; subview = "css"; }}
        >
          <span>{cssActive ? "CSS · 已启" : "样式 CSS"}</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
      </div>
    </div>
  {:else if subview === "font"}
    <div class="view sub-view" in:fly={motion.subviewIn(navDir)}>
      <div class="sub-head">
        <button type="button" class="back-btn" aria-label="返回排版" onclick={() => { errorMsg = ""; navDir = -1; subview = "main"; }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <h3>字体</h3>
      </div>
      <div class="list" role="group" aria-label="字体">
        {#each fontChoices as item (item.value)}
          <button
            type="button"
            class="list-row"
            aria-pressed={app.fontFamily === item.value}
            disabled={saving}
            onclick={() => change("application", { fontFamily: item.value })}
          >
            <span style:font-family={item.sample}>{item.label}</span>
            {#if app.fontFamily === item.value}
              <span class="check"><Icon name="check" /></span>
            {/if}
          </button>
        {/each}
      </div>
    </div>
  {:else}
    <div class="view sub-view" in:fly={motion.subviewIn(navDir)}>
      <div class="sub-head">
        <button type="button" class="back-btn" aria-label={editingCss ? "取消编辑" : "返回排版"} onclick={back}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <h3>自定义样式</h3>
        {#if editingCss}
          <button type="button" class="save-link" disabled={saving} onclick={saveCssDraft}>保存</button>
        {:else}
          <button
            type="button"
            class="switch"
            role="switch"
            aria-label="启用自定义样式"
            aria-checked={book.userStylesEnabled}
            disabled={saving}
            onclick={() => change("book", { userStylesEnabled: !book.userStylesEnabled })}
          ><i></i></button>
        {/if}
      </div>

      {#if editingCss}
        <div class="editor" in:fly={motion.subviewIn(navDir)}>
          <input type="text" placeholder="名称" bind:value={cssName} />
          <textarea rows="5" spellcheck="false" placeholder="CSS" bind:value={cssDraft}></textarea>
        </div>
      {:else}
        <div class="css-list" in:fly={motion.subviewIn(navDir)}>
          {#each book.styleModules as mod (mod.id)}
            <div class="css-row">
              <button type="button" class="css-name" onclick={() => openEditCss(mod)}>{mod.name}</button>
              <button
                type="button"
                class="switch small"
                role="switch"
                aria-label={mod.name}
                aria-checked={mod.enabled}
                disabled={saving || !book.userStylesEnabled}
                onclick={() => toggleModule(mod.id)}
              ><i></i></button>
              <button type="button" class="icon-del" aria-label={`移除 ${mod.name}`} disabled={saving} onclick={() => removeModule(mod.id)}>
                <Icon name="clear" />
              </button>
            </div>
          {/each}
          <div class="css-actions">
            <input bind:this={fileInput} type="file" accept=".css,text/css" hidden onchange={importCssFile} />
            <button type="button" class="chip" disabled={saving} onclick={() => fileInput?.click()}>导入 .css</button>
            <button type="button" class="chip" disabled={saving} onclick={openNewCss}>新建</button>
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .typo-root {
    padding: 18px 18px 14px;
  }
  .error {
    margin: 0 0 12px;
    font-size: 13px;
    color: #b43c2c;
  }
  .main-view {
    display: flex;
    flex-direction: column;
    gap: 15px;
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .chips {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-width: 0;
    height: 40px;
    min-height: 40px;
    padding-inline: 8px;
    border-radius: 999px;
    border: 0;
    background: var(--control-track);
    color: var(--ink);
    font-size: 12.5px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--motion-base) var(--motion-ease-std), color var(--motion-base) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .chip span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chip:active {
    transform: scale(var(--motion-press-control));
    background: var(--control-fill);
  }
  .chip.active-accent {
    color: var(--accent);
  }
  .sub-head {
    display: grid;
    grid-template-columns: 44px 1fr auto;
    align-items: center;
    margin: -8px -6px 6px;
    min-height: 40px;
  }
  .sub-head h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 500;
    color: var(--ink);
    text-align: center;
  }
  .back-btn {
    display: grid;
    place-items: center;
    width: 40px;
    min-height: 40px;
    border-radius: 20px;
    color: var(--ink);
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  .back-btn:active { transform: scale(var(--motion-press-icon)); }
  .save-link {
    min-height: 40px;
    padding-inline: 12px;
    font-size: 14px;
    font-weight: 500;
    color: var(--accent);
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  .save-link:active:enabled { transform: scale(var(--motion-press-control)); }
  .list {
    display: flex;
    flex-direction: column;
  }
  .list-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: 48px;
    padding-inline: 4px;
    border-bottom: 1px solid var(--rule);
    color: var(--ink);
    font-size: 15px;
    text-align: start;
    transition: background var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .list-row:active:enabled { transform: scale(var(--motion-press-card)); }
  .list-row:last-child { border-bottom: 0; }
  .list-row[aria-pressed="true"] { color: var(--accent); font-weight: 500; }
  .check :global(svg) { width: 18px; height: 18px; }
  .switch {
    position: relative;
    width: 40px;
    height: 24px;
    min-height: 24px;
    border-radius: 999px;
    background: var(--control-fill);
    padding: 0;
    margin-inline-end: 6px;
    transition: background var(--motion-base) var(--motion-ease-std);
  }
  .switch.small { width: 34px; height: 20px; min-height: 20px; margin: 0; }
  .switch i {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--thumb-bg);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
    transition: transform var(--motion-base) var(--motion-ease-out);
  }
  .switch.small i { width: 14px; height: 14px; }
  .switch[aria-checked="true"] { background: var(--accent); }
  .switch[aria-checked="true"] i { transform: translateX(16px); }
  .switch.small[aria-checked="true"] i { transform: translateX(14px); }
  .css-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .css-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    border-bottom: 1px solid var(--rule);
  }
  .css-name {
    flex: 1;
    text-align: start;
    color: var(--ink);
    font-size: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .icon-del {
    display: grid;
    place-items: center;
    width: 36px;
    min-height: 36px;
    border-radius: 18px;
    color: color-mix(in srgb, var(--ink) 55%, transparent);
    transition: transform var(--motion-fast) var(--motion-ease-out);
  }
  .icon-del:active:enabled { transform: scale(var(--motion-press-icon)); }
  .icon-del :global(svg) { width: 16px; height: 16px; }
  .css-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    padding-top: 6px;
  }
  .editor {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .editor input,
  .editor textarea {
    width: 100%;
    box-sizing: border-box;
    border: 0;
    border-radius: 12px;
    background: var(--control-track);
    color: var(--ink);
    padding: 10px 12px;
    font: 14px system-ui, sans-serif;
  }
  .editor textarea {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    line-height: 1.5;
    resize: none;
  }
  .editor input:focus,
  .editor textarea:focus {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  @media (prefers-reduced-motion: reduce) {
    .chip, .switch, .switch i, .back-btn, .save-link, .list-row, .icon-del { transition: none; }
    .chip:active, .back-btn:active, .save-link:active:enabled, .list-row:active:enabled, .icon-del:active:enabled { transform: none; }
  }
</style>
