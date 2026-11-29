<script lang="ts">
  import { Check, Code2, RotateCcw, SlidersHorizontal, Sun } from "@lucide/svelte";
  import { Dialog, Slider, Switch, Tabs } from "bits-ui";
  import { fade, scale } from "svelte/transition";
  import { prefersReducedMotion as reducedMotion } from "svelte/motion";
  import { cubicOut } from "svelte/easing";
  import { registerBackHandler } from "../data/back-stack.ts";
  import { uiPrefs, type PageTurnStyle } from "../data/ui-prefs.svelte.ts";
  import type { ReaderEngine } from "../engine/reader-engine.svelte.ts";
  import type {
    PageMargin,
    ParagraphIndent,
    ParagraphSpacing,
    ReaderDensity,
    ReaderFontFamily,
    ReaderTheme,
  } from "../types.ts";
  import ConfirmDialog from "./ConfirmDialog.svelte";

  interface Props {
    open: boolean;
    engine: ReaderEngine;
    bookTitle: string;
    portalTarget?: HTMLElement;
    onClosed?: () => void;
  }

  let { open = $bindable(false), engine, bookTitle, portalTarget, onClosed }: Props = $props();

  let activeTab = $state("global");
  let cssVisited = $state(false);
  let confirmResetBook = $state(false);
  let changingReadingMode = $state(false);
  let pageTurnError = $state(false);

  $effect(() => {
    if (!open) cssVisited = false;
    else if (activeTab === "css") cssVisited = true;
  });

  $effect(() => {
    if (!confirmResetBook) return;
    return registerBackHandler((source) => {
      if (source !== "back") return false;
      confirmResetBook = false;
      return true;
    });
  });

  const appPrefs = $derived(engine.preferences.application);
  const bookPrefs = $derived(engine.preferences.book);

  const themes: { value: ReaderTheme; label: string; swatch: string; ring: string }[] = [
    { value: "system", label: "系统", swatch: "linear-gradient(135deg, #FAF9F5 50%, #1C1B19 50%)", ring: "rgba(128,120,108,0.35)" },
    { value: "light", label: "浅白", swatch: "#FAF9F5", ring: "rgba(26,25,22,0.18)" },
    { value: "paper", label: "暖纸", swatch: "#F4EFE4", ring: "rgba(168,68,44,0.28)" },
    { value: "dark", label: "夜间", swatch: "#181715", ring: "rgba(255,255,255,0.22)" },
  ];

  async function setGlobal(patch: Record<string, unknown>) {
    await engine.updatePreferences("application", patch);
  }

  async function setBook(patch: Record<string, unknown>) {
    await engine.updatePreferences("book", patch);
  }

  const activeTurnStyle = $derived<PageTurnStyle>(bookPrefs.readingMode === "scroll"
    ? "scroll"
    : uiPrefs.state.pageTurnStyle === "scroll" ? "slide" : uiPrefs.state.pageTurnStyle);

  async function selectPageTurn(style: PageTurnStyle) {
    pageTurnError = false;
    const readingMode = style === "scroll" ? "scroll" : "paged";
    if (bookPrefs.readingMode !== readingMode) {
      changingReadingMode = true;
      try {
        await setBook({ readingMode });
      } catch {
        pageTurnError = true;
        return;
      } finally {
        changingReadingMode = false;
      }
    }
    if (style !== "scroll") uiPrefs.update({ pageTurnStyle: style });
  }

  async function executeResetBook() {
    await engine.resetPreferences("book");
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Portal to={portalTarget}>
    <Dialog.Overlay forceMount>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div {...props} class="atha-dialog-overlay" transition:fade={{ duration: reducedMotion.current ? 0 : 150 }}></div>
        {/if}
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content forceMount onCloseAutoFocus={(event) => {
      if (!onClosed) return;
      event.preventDefault();
      onClosed();
    }}>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div
            {...props}
            class="atha-dialog-content wide reader-sheet reader-settings-dialog"
            transition:scale={{ start: 0.96, duration: reducedMotion.current ? 0 : 190, easing: cubicOut }}
            onpointerdown={(e) => e.stopPropagation()}
          >
            <Dialog.Close class="settings-handle" aria-label="收起排版设置" />
            <Dialog.Title class="dialog-heading">阅读排版设置</Dialog.Title>
            <Dialog.Description class="settings-description">调整阅读默认、本书覆盖与本书 CSS。</Dialog.Description>

            <Tabs.Root class="settings-scopes" bind:value={activeTab}>
              <Tabs.List class="scope-tabs" aria-label="设置作用域">
                <Tabs.Trigger value="global" class="scope-tab"><Sun size={15} />默认</Tabs.Trigger>
                <Tabs.Trigger value="book" class="scope-tab"><SlidersHorizontal size={15} />本书</Tabs.Trigger>
                <Tabs.Trigger value="css" class="scope-tab"><Code2 size={15} />CSS</Tabs.Trigger>
              </Tabs.List>

              <Tabs.Content value="global" class="scope-panel" tabindex={-1}>
                <div class="scope-content">
                  <p class="scope-note">所有书籍共用</p>
                  <div class="settings-grid">
                    <div class="setting-block full-row">
                      <div class="setting-label">书页色调</div>
                      <div class="theme-dots" role="radiogroup" aria-label="书页色调">
                        {#each themes as t (t.value)}
                          <button
                            type="button"
                            role="radio"
                            aria-checked={appPrefs.theme === t.value}
                            class="theme-dot-btn"
                            class:active={appPrefs.theme === t.value}
                            onclick={() => void setGlobal({ theme: t.value })}
                          >
                            <span class="dot-circle" style:background={t.swatch} style:box-shadow={`0 2px 8px ${t.ring}`}>
                              {#if appPrefs.theme === t.value}
                                <Check size={14} class={t.value === "dark" ? "dot-check-light" : "dot-check-dark"} />
                              {/if}
                            </span>
                            <span class="dot-label">{t.label}</span>
                          </button>
                        {/each}
                      </div>
                    </div>

                    <div class="setting-block">
                      <div class="setting-head">
                        <span class="setting-label">页面字号</span>
                        <span class="setting-val tabular">{appPrefs.fontSize} px</span>
                      </div>
                      <Slider.Root
                        type="single"
                        min={16}
                        max={40}
                        step={1}
                        value={appPrefs.fontSize}
                        onValueCommit={(val) => void setGlobal({ fontSize: val })}
                        class="atha-slider"
                        aria-label="页面字号"
                      >
                        <span class="atha-slider-track">
                          <Slider.Range class="atha-slider-range" />
                        </span>
                        <Slider.Thumb index={0} class="atha-slider-thumb" />
                      </Slider.Root>
                    </div>

                    <div class="setting-block">
                      <div class="setting-head">
                        <span class="setting-label">画面亮度</span>
                        <span class="setting-val tabular">{appPrefs.brightness}%</span>
                      </div>
                      <Slider.Root
                        type="single"
                        min={70}
                        max={120}
                        step={5}
                        value={appPrefs.brightness}
                        onValueCommit={(val) => void setGlobal({ brightness: val })}
                        class="atha-slider"
                        aria-label="画面亮度"
                      >
                        <span class="atha-slider-track">
                          <Slider.Range class="atha-slider-range" />
                        </span>
                        <Slider.Thumb index={0} class="atha-slider-thumb" />
                      </Slider.Root>
                    </div>

                    <div class="setting-block font-block">
                      <div class="setting-label">正文字体</div>
                      <div class="pill-group">
                        {#each [
                          { value: "book", label: "书籍原设" },
                          { value: "serif", label: "人文衬线" },
                          { value: "sans", label: "现代无衬线" },
                        ] as f (f.value)}
                          <button
                            type="button"
                            class="pill-btn"
                            class:active={appPrefs.fontFamily === f.value}
                            aria-pressed={appPrefs.fontFamily === f.value}
                            onclick={() => void setGlobal({ fontFamily: f.value as ReaderFontFamily })}
                          >
                            {f.label}
                          </button>
                        {/each}
                      </div>
                    </div>

                    <div class="setting-block">
                      <div class="setting-label">行间密度</div>
                      <div class="pill-group">
                        {#each [
                          { value: "compact", label: "紧凑" },
                          { value: "standard", label: "标准" },
                          { value: "comfortable", label: "舒展" },
                        ] as d (d.value)}
                          <button
                            type="button"
                            class="pill-btn"
                            class:active={appPrefs.density === d.value}
                            aria-pressed={appPrefs.density === d.value}
                            onclick={() => void setGlobal({ density: d.value as ReaderDensity })}
                          >
                            {d.label}
                          </button>
                        {/each}
                      </div>
                    </div>
                    <div class="setting-block">
                      <div class="setting-label">阅读控件</div>
                      <div class="pill-group" role="group" aria-label="阅读控件">
                        <button type="button" class="pill-btn chrome-choice" class:active={uiPrefs.state.readerChromeStyle === "classic"}
                          aria-pressed={uiPrefs.state.readerChromeStyle === "classic"}
                          onclick={() => uiPrefs.update({ readerChromeStyle: "classic" })}>
                          <span class="chrome-choice-mark" aria-hidden="true"><Check size={14} /></span>经典
                        </button>
                        <button type="button" class="pill-btn chrome-choice" class:active={uiPrefs.state.readerChromeStyle === "minimal"}
                          aria-pressed={uiPrefs.state.readerChromeStyle === "minimal"}
                          onclick={() => uiPrefs.update({ readerChromeStyle: "minimal" })}>
                          <span class="chrome-choice-mark" aria-hidden="true"><Check size={14} /></span>极简
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </Tabs.Content>

              <Tabs.Content value="book" class="scope-panel" tabindex={-1}>
                <div class="scope-content">
                  <p class="scope-note">《{bookTitle}》</p>
                  <div class="settings-grid">
                    <div class="setting-block full-row">
                      <div class="setting-label">阅读方式</div>
                      <div class="pill-group" role="group" aria-label="阅读方式">
                        {#each [
                          { value: "slide", label: "滑动" },
                          { value: "cover", label: "覆盖" },
                          { value: "curl", label: "卷页" },
                          { value: "scroll", label: "连续滚动" },
                        ] as const as m (m.value)}
                          <button
                            type="button"
                            class="pill-btn"
                            class:active={activeTurnStyle === m.value}
                            aria-pressed={activeTurnStyle === m.value}
                            disabled={changingReadingMode}
                            onclick={() => void selectPageTurn(m.value)}
                          >
                            {m.label}
                          </button>
                        {/each}
                      </div>
                      <p class="setting-help">连续滚动仅用于本书；分页动效由所有分页书籍共用。</p>
                      {#if pageTurnError}
                        <p class="setting-help" role="alert">未能保存阅读方式，请重试。</p>
                      {/if}
                    </div>

                    <div class="setting-block margin-block">
                      <div class="setting-label">视觉页边距</div>
                      <div class="pill-group">
                        {#each [
                          { value: "narrow", label: "窄 (24px)" },
                          { value: "standard", label: "标准 (32px)" },
                          { value: "wide", label: "宽 (48px)" },
                        ] as pm (pm.value)}
                          <button
                            type="button"
                            class="pill-btn"
                            class:active={bookPrefs.pageMargin === pm.value}
                            aria-pressed={bookPrefs.pageMargin === pm.value}
                            onclick={() => void setBook({ pageMargin: pm.value as PageMargin })}
                          >
                            {pm.label}
                          </button>
                        {/each}
                      </div>
                    </div>

                    <div class="setting-block">
                      <div class="setting-label">首行缩进</div>
                      <div class="pill-group">
                        {#each [
                          { value: "none", label: "保持原样" },
                          { value: "two", label: "缩进两字" },
                        ] as ind (ind.value)}
                          <button
                            type="button"
                            class="pill-btn"
                            class:active={bookPrefs.paragraphIndent === ind.value}
                            aria-pressed={bookPrefs.paragraphIndent === ind.value}
                            onclick={() => void setBook({ paragraphIndent: ind.value as ParagraphIndent })}
                          >
                            {ind.label}
                          </button>
                        {/each}
                      </div>
                    </div>

                    <div class="setting-block">
                      <div class="setting-label">段落间距</div>
                      <div class="pill-group">
                        {#each [
                          { value: "book", label: "原书" },
                          { value: "compact", label: "紧凑" },
                          { value: "comfortable", label: "宽松" },
                        ] as ps (ps.value)}
                          <button
                            type="button"
                            class="pill-btn"
                            class:active={bookPrefs.paragraphSpacing === ps.value}
                            aria-pressed={bookPrefs.paragraphSpacing === ps.value}
                            onclick={() => void setBook({ paragraphSpacing: ps.value as ParagraphSpacing })}
                          >
                            {ps.label}
                          </button>
                        {/each}
                      </div>
                    </div>

                    <div class="switch-row full-row">
                      <div>
                        <div class="setting-label">书源样式</div>
                        <div class="switch-sub">关闭后保留阅读器基线排版与本书 CSS。</div>
                      </div>
                      <Switch.Root
                        aria-label="书源样式"
                        checked={bookPrefs.sourceStyles}
                        onCheckedChange={(checked) => void setBook({ sourceStyles: checked })}
                        class="atha-switch"
                      >
                        <Switch.Thumb class="atha-switch-thumb" />
                      </Switch.Root>
                    </div>

                    <div class="book-reset-row full-row">
                      <button type="button" class="pill-btn" onclick={() => (confirmResetBook = true)}>
                        <RotateCcw size={14} />
                        <span>恢复本书默认覆盖</span>
                      </button>
                    </div>
                  </div>
                </div>
              </Tabs.Content>

              <Tabs.Content value="css" class="scope-panel" tabindex={-1}>
                <div class="scope-content">
                  <p class="scope-note">仅用于本书</p>
                  {#if activeTab === "css" || cssVisited}
                    {#await import("./CssModulesPanel.svelte")}
                      <div class="lazy-loading" role="status">正在加载 CSS 编辑器…</div>
                    {:then { default: CssModulesPanel }}
                      <CssModulesPanel {engine} />
                    {:catch}
                      <div class="lazy-loading" role="alert">无法加载 CSS 编辑器，请重新打开阅读页后重试。</div>
                    {/await}
                  {/if}
                </div>
              </Tabs.Content>
            </Tabs.Root>
          </div>
        {/if}
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<ConfirmDialog
  bind:open={confirmResetBook}
  title="恢复本书覆盖设置？"
  description={`将重置《${bookTitle}》的阅读模式、页边距、段落、书源样式和用户 CSS 模块，不影响阅读默认及分页动效。`}
  confirmLabel="确认恢复"
  destructive
  onConfirm={executeResetBook}
/>

<style>
  .atha-dialog-content.reader-settings-dialog {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding-block: 4px 12px;
  }

  @media (min-width: 641px) {
    .atha-dialog-content.reader-settings-dialog {
      height: 560px;
    }
  }

  .reader-settings-dialog :global(.dialog-heading) {
    margin: 0 0 12px;
    font-size: 18px;
    line-height: 1.3;
    font-weight: 650;
  }

  .reader-settings-dialog :global(.settings-description) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .reader-settings-dialog :global(.settings-handle) {
    align-self: center;
    display: grid;
    flex: none;
    place-items: center;
    width: 76px;
    height: 44px;
    border-radius: var(--radius-pill);
    color: var(--ink-muted);
  }

  .reader-settings-dialog :global(.settings-handle:hover) {
    background: var(--bg-well);
    color: var(--ink-primary);
  }

  .reader-settings-dialog :global(.settings-handle::before) {
    content: "";
    width: 38px;
    height: 4px;
    border-radius: var(--radius-pill);
    background: currentColor;
  }

  .reader-settings-dialog :global(.settings-scopes) {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .reader-settings-dialog :global(.scope-tabs) {
    display: grid;
    flex: none;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
    padding: 4px;
    border-radius: var(--radius-pill);
    background: var(--bg-well);
  }

  .reader-settings-dialog :global(.scope-tab) {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 44px;
    border-radius: var(--radius-pill);
    font-size: 14px;
    font-weight: 600;
    color: var(--ink-secondary);
  }

  .reader-settings-dialog :global(.scope-tab:hover) {
    background: var(--bg-well-hover);
  }

  .reader-settings-dialog :global(.scope-tab[aria-selected="true"]) {
    background: var(--bg-pill-active);
    color: var(--ink-primary);
    box-shadow: var(--shadow-xs);
  }

  .reader-settings-dialog :global(.scope-tab[aria-selected="true"]::after) {
    content: "";
    position: absolute;
    bottom: 5px;
    width: 16px;
    border-bottom: 2px solid var(--accent);
    border-radius: var(--radius-pill);
  }

  .reader-settings-dialog :global(.scope-panel) {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    /* Leave room for focus outlines on the edge of the scrolling region. */
    margin-inline: -4px;
    padding: 12px 4px 4px;
    scroll-padding-block: 4px;
  }

  @media (prefers-reduced-motion: no-preference) {
    :global(.scope-panel:not([hidden])) .scope-content {
      animation: reveal-scope 160ms var(--ease-smooth) both;
    }
  }

  @keyframes reveal-scope {
    from { opacity: 0.55; transform: translateY(4px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .scope-note {
    margin: 0 0 12px;
    color: var(--ink-secondary);
    font-size: 13px;
    overflow-wrap: anywhere;
  }

  .settings-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px 20px;
  }

  .full-row {
    grid-column: 1 / -1;
  }

  .setting-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  @media (max-width: 520px) {
    .settings-grid {
      gap: 14px 12px;
    }

    .font-block,
    .margin-block {
      grid-column: 1 / -1;
    }
  }

  .chrome-choice {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .chrome-choice-mark {
    display: flex;
    visibility: hidden;
  }

  .chrome-choice[aria-pressed="true"] .chrome-choice-mark {
    visibility: visible;
  }

  .settings-grid .pill-btn {
    min-height: 44px;
    padding-inline: 10px;
  }

  .settings-grid .pill-btn[aria-pressed="true"] {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .setting-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }

  .setting-label {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-primary);
  }

  .setting-help {
    margin: 0;
    font-size: 13px;
    color: var(--ink-muted);
  }

  .setting-val {
    font-size: 13px;
    color: var(--accent);
    font-weight: 600;
  }

  .theme-dots {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }

  .theme-dot-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 8px 4px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    transition: background-color 160ms var(--ease-smooth);
  }

  .theme-dot-btn.active {
    background: var(--accent-soft);
  }

  .dot-circle {
    width: 28px;
    height: 28px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .theme-dot-btn :global(.dot-check-light) {
    color: #ffffff;
  }

  .theme-dot-btn :global(.dot-check-dark) {
    color: var(--accent);
  }

  .dot-label {
    font-size: 12.5px;
    font-weight: 500;
  }

  .pill-group {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  :global(.atha-slider) {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    height: 28px;
    touch-action: none;
    user-select: none;
  }

  :global(.atha-slider-track) {
    position: relative;
    width: 100%;
    height: 6px;
    border-radius: 999px;
    background: var(--bg-well-active);
    overflow: hidden;
  }

  :global(.atha-slider-range) {
    position: absolute;
    height: 100%;
    background: var(--accent);
    border-radius: 999px;
  }

  :global(.atha-slider-thumb) {
    display: block;
    width: 20px;
    height: 20px;
    border-radius: 999px;
    background: #ffffff;
    box-shadow: var(--shadow-sm);
    cursor: grab;
  }

  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 16px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
  }

  .switch-sub {
    font-size: 13px;
    color: var(--ink-secondary);
    margin-top: 2px;
  }

  .book-reset-row {
    display: flex;
    justify-content: flex-start;
  }

  .lazy-loading {
    padding: 36px 16px;
    text-align: center;
    color: var(--ink-muted);
    font-size: 13.5px;
  }
</style>
