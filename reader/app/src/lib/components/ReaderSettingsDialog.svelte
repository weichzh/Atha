<script lang="ts">
  import Overlay from "./ui/Overlay.svelte";
  import MaterialButton from "./ui/Button.svelte";
  import FluentIcon from "./ui/FluentIcon.svelte";
  import TabStrip from "./ui/TabStrip.svelte";
  import { tabIdFor, tabPanelIdFor } from "material/components/tabs";
  import MaterialSlider from "./ui/Slider.svelte";
  import { Switch } from "material/svelte";
  import { readerTypography } from "../data/reader-application-preferences.ts";
  import { registerBackHandler } from "../data/back-stack.ts";
  import { uiPrefs, type PageTurnStyle } from "../data/ui-prefs.svelte.ts";
  import AnnotationHighlightControls from "./AnnotationHighlightControls.svelte";
  import type { ReaderEngine } from "../engine/reader-engine.svelte.ts";
  import type {
    PageMargin,
    ParagraphIndent,
    ParagraphSpacing,
  } from "../types.ts";
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import ReaderThemeSettings from "./ReaderThemeSettings.svelte";

  interface Props {
    open: boolean;
    engine: ReaderEngine;
    bookTitle: string;
    onClosed?: () => void;
  }

  let { open = $bindable(false), engine, bookTitle, onClosed }: Props = $props();

  const componentId = $props.id();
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

<Overlay bind:open label="阅读排版设置" size="large" mobileSheet closed={onClosed}>
  <div class="reader-settings-dialog">
    <div class="settings-heading">
      <h2>阅读排版设置</h2>
      <MaterialButton kind="icon" aria-label="收起排版设置" onclick={() => (open = false)}>
        <FluentIcon name="dismiss" size={20} />
      </MaterialButton>
    </div>
            <div class="settings-scopes">
              <TabStrip label="设置作用域" groupId={componentId} value={activeTab}
                options={[{ value: "global", label: "默认" }, { value: "book", label: "本书" }, { value: "css", label: "CSS" }]}
                select={(value) => (activeTab = value)} />

              <div role="tabpanel" class="scope-panel" tabindex={-1} hidden={activeTab !== "global"}
                id={tabPanelIdFor(componentId, "global")} aria-labelledby={tabIdFor(componentId, "global")}>
                <div class="scope-content">
                  <p class="scope-note">所有书籍共用</p>
                  <div class="settings-grid">
                    <div class="setting-block reading-slider">
                      <MaterialSlider id={`${componentId}-fontSize`} label="页面字号" unit=" px"
                        {...readerTypography.fontSize} value={appPrefs.fontSize}
                        onCommit={(val) => void setGlobal({ fontSize: val })} />
                    </div>

                    <div class="setting-block reading-slider">
                      <MaterialSlider id={`${componentId}-brightness`} label="画面亮度" unit="%"
                        {...readerTypography.brightness} value={appPrefs.brightness}
                        onCommit={(val) => void setGlobal({ brightness: val })} />
                    </div>

                    <div class="setting-block full-row">
                      <ReaderThemeSettings {engine} />
                    </div>

                    <div class="setting-block font-block">
                      <div class="setting-label">正文字体</div>
                      <div class="pill-group">
                        {#each readerTypography.fontFamily as f (f.value)}
                          <MaterialButton variant={appPrefs.fontFamily === f.value ? "tonal" : "text"} class={[(appPrefs.fontFamily === f.value) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={appPrefs.fontFamily === f.value} onclick={() => void setGlobal({ fontFamily: f.value })}
                          >
                            {f.label}
                          </MaterialButton>
                        {/each}
                      </div>
                    </div>

                    <div class="setting-block">
                      <div class="setting-label">行间密度</div>
                      <div class="pill-group">
                        {#each readerTypography.density as d (d.value)}
                          <MaterialButton variant={appPrefs.density === d.value ? "tonal" : "text"} class={[(appPrefs.density === d.value) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={appPrefs.density === d.value} onclick={() => void setGlobal({ density: d.value })}
                          >
                            {d.label}
                          </MaterialButton>
                        {/each}
                      </div>
                    </div>
                    <AnnotationHighlightControls />
                    <div class="setting-block">
                      <div class="setting-label">阅读控件</div>
                      <div class="pill-group" role="group" aria-label="阅读控件">
                        <MaterialButton variant={uiPrefs.state.readerChromeStyle === "classic" ? "tonal" : "text"} class={["chrome-choice", (uiPrefs.state.readerChromeStyle === "classic") ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={uiPrefs.state.readerChromeStyle === "classic"} onclick={() => uiPrefs.update({ readerChromeStyle: "classic" })}>
                          <span class="chrome-choice-mark" aria-hidden="true"><FluentIcon name="checkmark" size={14} /></span>经典
                        </MaterialButton>
                        <MaterialButton variant={uiPrefs.state.readerChromeStyle === "minimal" ? "tonal" : "text"} class={["chrome-choice", (uiPrefs.state.readerChromeStyle === "minimal") ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={uiPrefs.state.readerChromeStyle === "minimal"} onclick={() => uiPrefs.update({ readerChromeStyle: "minimal" })}>
                          <span class="chrome-choice-mark" aria-hidden="true"><FluentIcon name="checkmark" size={14} /></span>极简
                        </MaterialButton>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div role="tabpanel" class="scope-panel" tabindex={-1} hidden={activeTab !== "book"}
                id={tabPanelIdFor(componentId, "book")} aria-labelledby={tabIdFor(componentId, "book")}>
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
                          <MaterialButton variant={activeTurnStyle === m.value ? "tonal" : "text"} class={[(activeTurnStyle === m.value) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={activeTurnStyle === m.value} disabled={changingReadingMode} onclick={() => void selectPageTurn(m.value)}
                          >
                            {m.label}
                          </MaterialButton>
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
                          <MaterialButton variant={bookPrefs.pageMargin === pm.value ? "tonal" : "text"} class={[(bookPrefs.pageMargin === pm.value) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={bookPrefs.pageMargin === pm.value} onclick={() => void setBook({ pageMargin: pm.value as PageMargin })}
                          >
                            {pm.label}
                          </MaterialButton>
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
                          <MaterialButton variant={bookPrefs.paragraphIndent === ind.value ? "tonal" : "text"} class={[(bookPrefs.paragraphIndent === ind.value) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={bookPrefs.paragraphIndent === ind.value} onclick={() => void setBook({ paragraphIndent: ind.value as ParagraphIndent })}
                          >
                            {ind.label}
                          </MaterialButton>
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
                          <MaterialButton variant={bookPrefs.paragraphSpacing === ps.value ? "tonal" : "text"} class={[(bookPrefs.paragraphSpacing === ps.value) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={bookPrefs.paragraphSpacing === ps.value} onclick={() => void setBook({ paragraphSpacing: ps.value as ParagraphSpacing })}
                          >
                            {ps.label}
                          </MaterialButton>
                        {/each}
                      </div>
                    </div>

                    <div class="switch-row full-row">
                      <div>
                        <div class="setting-label">书源样式</div>
                        <div class="switch-sub">关闭后保留阅读器基线排版与本书 CSS。</div>
                      </div>
                      <Switch
                        aria-label="书源样式"
                        checked={bookPrefs.sourceStyles}
                        onchange={({ detail: { checked } }) => void setBook({ sourceStyles: checked })}

                       />
                    </div>

                    <div class="book-reset-row full-row">
                      <MaterialButton variant="tonal" type="button" onclick={() => (confirmResetBook = true)}>
                        <FluentIcon name="arrow-reset" size={14} />
                        <span>恢复本书默认覆盖</span>
                      </MaterialButton>
                    </div>
                  </div>
                </div>
              </div>

              <div role="tabpanel" class="scope-panel" tabindex={-1} hidden={activeTab !== "css"}
                id={tabPanelIdFor(componentId, "css")} aria-labelledby={tabIdFor(componentId, "css")}>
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
              </div>
            </div>
  </div>
</Overlay>

<ConfirmDialog
  bind:open={confirmResetBook}
  title="恢复本书覆盖设置？"
  description={`将重置《${bookTitle}》的阅读模式、页边距、段落、书源样式和用户 CSS 模块，不影响阅读默认及分页动效。`}
  confirmLabel="确认恢复"
  destructive
  onConfirm={executeResetBook}
/>

<style>
  .settings-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .settings-heading h2 {
    margin: 0;
    font-size: var(--mtrl-sys-typescale-title-large-font-size, 22px);
    font-weight: var(--mtrl-sys-typescale-title-large-font-weight, 400);
    line-height: var(--mtrl-sys-typescale-title-large-line-height, 28px);
  }

  .reader-settings-dialog {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    height: min(440px, 58dvh);
  }

  .reader-settings-dialog :global(.settings-scopes) {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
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

    .reading-slider,
    .font-block,
    .margin-block {
      grid-column: 1 / -1;
    }
  }

  .chrome-choice-mark {
    display: flex;
    visibility: hidden;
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
