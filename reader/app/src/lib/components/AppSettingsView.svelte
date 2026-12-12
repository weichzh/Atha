<script module lang="ts">
  const backup = $state({ pending: false, error: "", missing: [] as string[] });
  const lastBackupKey = "atha.device.lastBackup";
</script>

<script lang="ts">
  import SettingsIndexGroup from "./SettingsIndexGroup.svelte";
  import { AppBar, Switch } from "material/svelte";
  import MaterialTextField from "./ui/TextField.svelte";
  import FluentIcon from "./ui/FluentIcon.svelte";
  import { fluentMarkup } from "../icons/catalog.ts";
  import type { FluentIconName } from "../icons/catalog.ts";
  import { onMount, onDestroy, tick } from "svelte";
  import type { DictionaryFontScale, LocalDictionary } from "../../dictionary.ts";
  import { backupFailureMessage, missingLibrarySources, type RestoreSummary, type AppTheme, type StorageUsage } from "../../library.ts";
  import {
    dictionaryFontScales,
    exportFullLocalDataBackup,
    getAppTheme,
    getDictionaryPreferences,
    getGlobalReaderDefaults,
    importOfflineDictionary,
    listOfflineDictionaries,
    readLocalStorageUsage,
    removeOfflineDictionary,
    resetGlobalReaderDefaults,
    restoreFullLocalDataBackup,
    saveDictionaryFontScale,
    saveGlobalReaderTypography,
    setAppTheme,
  } from "../data/library-adapter.ts";
  import { registerBackHandler } from "../data/back-stack.ts";
  import { DEFAULT_APPLICATION_PREFS, readerTypography, type ReaderTypography } from "../data/reader-application-preferences.ts";
  import { isTauriRuntime } from "../data/runtime.ts";
  import {
    uiPrefs,
    type PageTurnStyle,
    type ReaderChromeStyle,
    type ShelfDesktopDensity,
    type ShelfMobileColumns,
    type UiStyle,
  } from "../data/ui-prefs.svelte.ts";
  import MaterialButton from "./ui/Button.svelte";
  import RadioGroup from "./ui/RadioGroup.svelte";
  import Slider from "./ui/Slider.svelte";
  import ConfirmDialog from "./ConfirmDialog.svelte";

  let appTheme = $state<AppTheme>(getAppTheme());
  let dictionaries = $state<LocalDictionary[]>([]);
  let fontScale = $state<DictionaryFontScale>(getDictionaryPreferences().fontScale);
  let readerDefaults = $state(getGlobalReaderDefaults());
  let typographyError = $state("");
  let usage = $state<StorageUsage | null>(null);
  let statusMessage = $state<string | null>(null);
  let restoreInputEl = $state<HTMLInputElement | null>(null);

  let confirmResetOpen = $state(false);
  let confirmRemoveDict = $state<LocalDictionary | null>(null);
  let confirmRestoreOpen = $state(false);
  let lastBackup = $state("");
  let restoreSummary = $state<RestoreSummary>();
  let restoreTask: Promise<void> | undefined;
  let decideRestore: ((accept: boolean) => void) | undefined;
  let disposed = false;

  onMount(() => {
    try { lastBackup = localStorage.getItem(lastBackupKey) ?? ""; } catch { lastBackup = ""; }
  });

  onDestroy(() => {
    disposed = true;
    decideRestore?.(false);
  });

  function confirmPrepared(summary: RestoreSummary) {
    if (disposed) return Promise.resolve(false);
    restoreSummary = summary;
    confirmRestoreOpen = true;
    return new Promise<boolean>(resolve => { decideRestore = resolve; });
  }
  let pendingRestoreFile = $state<File | null>(null);
  let updatingLibrary = $state(false);
  const applyingChange = $derived(updatingLibrary || backup.pending);

  const themeOptions: { value: AppTheme; label: string; icon: FluentIconName }[] = [
    { value: "system", label: "跟随系统", icon: "desktop" },
    { value: "light", label: "浅色", icon: "weather-sunny" },
    { value: "dark", label: "深色", icon: "weather-moon" },
  ];

  const styleChoices = [{ value: "material", label: "Material 3" }, { value: "classic", label: "经典" }] as const;

  type Section = "appearance" | "shelf" | "reading" | "typography" | "dictionary" | "storage";
  type SettingsGroup = { title: string; items: { id: Section; label: string; keywords: string; icon: FluentIconName; detail: string }[] };

  let width = $state(window.innerWidth);
  let section = $state<Section | null>(window.innerWidth >= 900 ? "appearance" : null);
  let query = $state("");
  let searchOpen = $state(false);
  let searchToggle = $state<HTMLButtonElement>();
  let searchInput = $state<HTMLInputElement>();
  let indexEl = $state<HTMLElement>();
  let detailEl = $state<HTMLElement>();
  let lastSection: Section | null = null;
  let indexScroll = 0;
  const wide = $derived(width >= 900);
  const pageTurnStyle = $derived(uiPrefs.state.pageTurnStyle === "scroll" ? "slide" : uiPrefs.state.pageTurnStyle);
  const chromeChoices: { value: ReaderChromeStyle; label: string }[] = [
    { value: "classic", label: "经典双栏" }, { value: "minimal", label: "极简手势" },
  ];
  const turnChoices: { value: Exclude<PageTurnStyle, "scroll">; label: string }[] = [
    { value: "slide", label: "左右平移" }, { value: "cover", label: "覆盖翻页" }, { value: "curl", label: "仿真卷页" },
  ];
  const densityChoices: { value: ShelfDesktopDensity; label: string }[] = [
    { value: "comfortable", label: "宽松" }, { value: "standard", label: "标准" }, { value: "compact", label: "紧凑" },
  ];
  const mobileColumns: ShelfMobileColumns[] = [2, 3, 4];
  const groups: SettingsGroup[] = $derived([
    {
      title: "界面与书架",
      items: [
        { id: "appearance", label: "外观主题", keywords: "应用外观 主题 深色 浅色 夜间 界面风格 主导航 Material 3 MD3 经典", icon: "palette",
          detail: themeOptions.find((option) => option.value === appTheme)?.label ?? "" },
        { id: "shelf", label: "书架布局", keywords: "封面 列数 密度", icon: "grid",
          detail: `${uiPrefs.state.shelfMobileColumns} 列 · ${densityChoices.find((opt) => opt.value === uiPrefs.state.shelfDesktopDensity)?.label ?? ""}` },
      ],
    },
    {
      title: "阅读体验",
      items: [
        { id: "reading", label: "阅读与翻页", keywords: "控件 手势 经典 极简 书签 笔记 动效 滑动 覆盖 卷页", icon: "book-open",
          detail: `${chromeChoices.find((opt) => opt.value === uiPrefs.state.readerChromeStyle)?.label ?? ""} · ${turnChoices.find((opt) => opt.value === pageTurnStyle)?.label ?? ""}` },
        { id: "typography", label: "全书默认排版", keywords: "全书阅读默认 排版 字号 字体 行距 行间密度 亮度 恢复 重置", icon: "text-font",
          detail: readerDefaults ? `${readerDefaults.fontSize} px` : "" },
      ],
    },
    {
      title: "词典与数据",
      items: [
        { id: "dictionary", label: "离线词典", keywords: "离线词典管理 查词 MDX MDD MOBI 字号", icon: "book-letter",
          detail: `${dictionaries.length} 本` },
        { id: "storage", label: "本地存储与备份", keywords: "本地资料与完整备份 存储 恢复 导出 数据 空间", icon: "storage",
          detail: usage ? formatBytes(usage.totalBytes) : "" },
      ],
    },
  ]);
  const sectionTitle = $derived(groups.flatMap((group) => group.items).find((item) => item.id === section)?.label ?? "设置");
  const sectionGroups = $derived.by(() => {
    const term = query.trim().normalize("NFKC").toLocaleLowerCase();
    if (!term) return groups;
    return groups.map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        `${item.label} ${item.detail} ${item.keywords}`.normalize("NFKC").toLocaleLowerCase().includes(term)),
    })).filter((group) => group.items.length);
  });

  $effect(() => {
    if (wide && !section) section = "appearance";
  });

  async function showSection(item: Section) {
    if (!wide) indexScroll = window.scrollY;
    if (item === "typography") {
      readerDefaults = getGlobalReaderDefaults();
      typographyError = "";
    }
    if (item === "storage" && usage === null) void refreshUsage();
    section = item;
    if (wide) return;
    lastSection = item;
    await tick();
    window.scrollTo({ top: 0, behavior: "instant" });
    detailEl?.focus({ preventScroll: true });
  }

  async function showIndex() {
    section = null;
    await tick();
    window.scrollTo({ top: indexScroll, behavior: "instant" });
    const entry = indexEl?.querySelector<HTMLButtonElement>(`[data-setting="${lastSection}"]`);
    (entry ?? searchInput)?.focus({ preventScroll: true });
  }

  async function toggleSearch() {
    searchOpen = !searchOpen;
    if (!searchOpen) query = "";
    await tick();
    (searchOpen ? searchInput : searchToggle)?.focus({ preventScroll: true });
  }

  function clearSearch() {
    query = "";
    searchInput?.focus({ preventScroll: true });
  }

  let statusTimer: ReturnType<typeof setTimeout> | null = null;
  function notify(msg: string) {
    statusMessage = msg;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      statusMessage = null;
    }, 2800);
  }

  async function refreshUsage() {
    usage = await readLocalStorageUsage().catch(() => null);
  }

  async function refreshAll() {
    dictionaries = await listOfflineDictionaries();
    await refreshUsage();
  }

  onMount(() => {
    void refreshAll();
    return registerBackHandler((source) => {
      if (applyingChange) return true;
      if (confirmResetOpen || confirmRestoreOpen || confirmRemoveDict) {
        if (source === "escape") return false;
        if (confirmResetOpen) confirmResetOpen = false;
        else if (confirmRestoreOpen) {
          confirmRestoreOpen = false;
          pendingRestoreFile = null;
        } else confirmRemoveDict = null;
        return true;
      }
      if (!wide && section) {
        void showIndex();
        return true;
      }
      if (searchOpen) {
        void toggleSearch();
        return true;
      }
      return false;
    });
  });

  function selectStyle(next: UiStyle) {
    const saved = uiPrefs.setUiStyle(next);
    if (!saved) notify("未能保存主导航风格");
    return saved;
  }

  function selectTheme(next: AppTheme) {
    appTheme = next;
    setAppTheme(next);
    notify("已切换应用外观");
  }

  function selectScale(scale: DictionaryFontScale) {
    fontScale = scale;
    saveDictionaryFontScale(scale);
    notify(`词典字号缩放已设为 ${Math.round(scale * 100)}%`);
    return true;
  }

  async function handleImportDictionary() {
    const result = await importOfflineDictionary();
    if (result) {
      dictionaries = result;
      usage = await readLocalStorageUsage();
      notify("已导入离线词典索引");
    }
  }

  async function executeRemoveDictionary() {
    const target = confirmRemoveDict;
    if (!target || applyingChange) return;
    updatingLibrary = true;
    let removed = false;
    try {
      dictionaries = await removeOfflineDictionary(target.id);
      removed = true;
      usage = await readLocalStorageUsage();
      notify(`已移除词典《${target.title}》`);
    } catch {
      if (removed) {
        usage = null;
        notify(`已移除词典《${target.title}》，暂时无法刷新存储统计`);
      } else {
        notify(`未能移除词典《${target.title}》，请重试`);
      }
    } finally {
      confirmRemoveDict = null;
      updatingLibrary = false;
    }
  }

  function saveTypography<K extends keyof ReaderTypography>(field: K, value: ReaderTypography[K]): boolean {
    const saved = saveGlobalReaderTypography(field, value);
    statusMessage = null;
    if (!saved) {
      typographyError = "排版未保存，请重试。";
      return false;
    }
    readerDefaults = saved;
    typographyError = "";
    return true;
  }

  function executeResetDefaults() {
    if (resetGlobalReaderDefaults()) {
      readerDefaults = { ...DEFAULT_APPLICATION_PREFS };
      typographyError = "";
      notify("已恢复全书阅读默认排版");
    } else {
      statusMessage = null;
      typographyError = "恢复默认失败，请重试。";
    }
  }

  async function handleBackup() {
    if (applyingChange) return;
    backup.pending = true;
    statusMessage = null;
    backup.error = "";
    try {
      backup.missing = [];
      const res = await exportFullLocalDataBackup();
      if (res.ok && isTauriRuntime()) {
        lastBackup = new Date().toLocaleString("zh-CN");
        try { localStorage.setItem(lastBackupKey, lastBackup); }
        catch { backup.error = "备份已导出，本机无法记录备份时间。"; }
      }
      notify(res.label);
    } catch (error) {
      backup.error = backupFailureMessage(error);
      if ((error instanceof Error ? error.message : error) === "missing-book-source")
        backup.missing = await missingLibrarySources().catch(() => []);
    } finally {
      backup.pending = false;
    }
  }

  function handleRestoreTrigger() {
    if (isTauriRuntime()) {
      pendingRestoreFile = null;
      restoreTask = executeRestore();
    } else {
      restoreInputEl?.click();
    }
  }

  function handleFileChosen(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = "";
    if (!file) return;
    pendingRestoreFile = file;
    confirmRestoreOpen = true;
  }

  async function executeRestore() {
    if (applyingChange) return;
    updatingLibrary = true;
    backup.error = "";
    try {
      const res = await restoreFullLocalDataBackup(pendingRestoreFile, confirmPrepared);
      notify(res.label);
      if (res.ok) {
        readerDefaults = getGlobalReaderDefaults();
        await refreshAll().catch(() => { usage = null; });
      }
    } catch (error) {
      notify(error === "invalid-local-data-backup"
        ? "备份文件无效，未恢复资料库。"
        : "恢复尚未确认，请返回书架重试。");
    } finally {
      pendingRestoreFile = null;
      decideRestore = undefined;
      updatingLibrary = false;
    }
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  const usageSegments = $derived.by(() => {
    if (!usage) return [];
    const total = Math.max(1, usage.totalBytes);
    return [
      { label: "藏书文件", bytes: usage.booksBytes, pct: (usage.booksBytes / total) * 100, tone: "tone-1" },
      { label: "离线词典", bytes: usage.dictionariesBytes, pct: (usage.dictionariesBytes / total) * 100, tone: "tone-2" },
      { label: "排版缓存", bytes: usage.cacheBytes, pct: (usage.cacheBytes / total) * 100, tone: "tone-3" },
      { label: "笔记与偏好", bytes: usage.messagesBytes + usage.preferencesBytes, pct: ((usage.messagesBytes + usage.preferencesBytes) / total) * 100, tone: "tone-4" },
    ];
  });
</script>

{#snippet typographyRange(field: "fontSize" | "brightness", label: string, unit: string, value: number)}
  <Slider id={`app-typography-${field}`} {label} {unit} {value} {...readerTypography[field]}
    onCommit={(next) => saveTypography(field, next)} />
{/snippet}

<svelte:window bind:innerWidth={width} />

<section class="settings-shell" aria-label="设置" aria-busy={applyingChange}>
  {#if !wide && section}
    <AppBar type="small" noScroll noCompress aria-label="设置">
    {#snippet leading()}
      <MaterialButton kind="icon" variant="standard" class="settings-back" type="button" aria-label="返回设置" disabled={applyingChange} onclick={() => void showIndex()}>
        <FluentIcon name="arrow-left" size={17} />
      </MaterialButton>
    {/snippet}
    <h1 class="settings-subtitle">{sectionTitle}</h1>
  </AppBar>
  {:else}
    <h1 class="visually-hidden">设置</h1>
  {/if}

  {#if statusMessage}
    <div class="toast-banner toolbar-surface" role="status">{statusMessage}</div>
  {/if}

  <div class="settings-layout">
    {#if wide || !section}
      <nav class="settings-index" aria-label="设置项目" bind:this={indexEl}>
        <MaterialButton kind="icon" variant="standard" class="settings-search-toggle" type="button" aria-label="搜索设置项" aria-expanded={searchOpen} bind:button={searchToggle} onclick={() => void toggleSearch()}>
          {#if searchOpen}<FluentIcon name="dismiss" size={19} />{:else}<FluentIcon name="search" size={19} />{/if}
        </MaterialButton>
        {#if searchOpen}
          <div class="settings-search">
            <MaterialTextField type="search" leadingIcon={fluentMarkup("search")} aria-label="搜索设置" placeholder="检索主题、列数、翻页、词典或备份…" bind:value={query} bind:input={searchInput} />
            {#if query}
              <MaterialButton kind="icon" variant="standard" type="button" aria-label="清除搜索" onclick={clearSearch}><FluentIcon name="dismiss" size={16} /></MaterialButton>
            {/if}
          </div>
        {/if}
        {#each sectionGroups as group (group.title)}
          <section class="settings-index-group">
            <h2>{group.title}</h2>
            <SettingsIndexGroup label={group.title} items={group.items} current={section} select={(id) => void showSection(id)} />
          </section>
        {:else}
          <p class="settings-empty" role="status">没有匹配的设置。</p>
        {/each}
      </nav>
    {/if}

    {#if section}
      <div class="settings-detail" tabindex="-1" role="region" aria-labelledby="current-setting-heading" bind:this={detailEl}>
        {#if section === "appearance"}
          <section class="settings-block">
            <div class="block-head">
              <h2 id="current-setting-heading">应用外观</h2>
              <span class="scope-tag">作用域：书架、记忆与设置界面</span>
            </div>
            <div class="preference-rows">
              <RadioGroup label="主导航风格" value={uiPrefs.state.uiStyle} options={styleChoices} onCommit={selectStyle} />
              <RadioGroup label="应用外观模式" value={appTheme} options={themeOptions}
                direction="vertical" onCommit={(next) => { selectTheme(next); return true; }} />
            </div>
          </section>

        {:else if section === "shelf"}
          <section class="settings-block">
            <div class="block-head">
              <h2 id="current-setting-heading">书架布局</h2>
              <span class="scope-tag">仅此设备</span>
            </div>
            <div class="preference-rows">
              <RadioGroup label="手机封面列数" value={String(uiPrefs.state.shelfMobileColumns)} options={mobileColumns.map((value) => ({ value: String(value), label: `${value} 列` }))}
                onCommit={(next) => { uiPrefs.update({ shelfMobileColumns: Number(next) as typeof mobileColumns[number] }); return true; }} />
              <RadioGroup label="桌面封面密度" value={uiPrefs.state.shelfDesktopDensity} options={densityChoices}
                onCommit={(next) => { uiPrefs.update({ shelfDesktopDensity: next }); return true; }} />
              <Switch label="封面下显示书名和作者" aria-label="封面下显示书名和作者" checked={uiPrefs.state.shelfShowMeta}
                onchange={({ detail: { checked } }) => uiPrefs.update({ shelfShowMeta: checked })} />
            </div>
          </section>

        {:else if section === "reading"}
          <section class="settings-block">
            <div class="block-head">
              <h2 id="current-setting-heading">阅读与翻页</h2>
            </div>
            <div class="preference-rows">
              <RadioGroup label="阅读控件" value={uiPrefs.state.readerChromeStyle} options={chromeChoices}
                onCommit={(next) => { uiPrefs.update({ readerChromeStyle: next }); return true; }} />
              <RadioGroup label="分页动效" value={pageTurnStyle} options={turnChoices}
                onCommit={(next) => { uiPrefs.update({ pageTurnStyle: next }); return true; }} />
              <p class="preference-hint" id="app-reader-turn-hint">仅影响分页的书；连续滚动在书内设置。</p>
            </div>
            <div class="preference-rows gesture-options">
              <Switch label="下拉书签" aria-label="下拉书签" checked={uiPrefs.state.gesturePullBookmark}
                onchange={({ detail: { checked } }) => uiPrefs.update({ gesturePullBookmark: checked })} />
              <Switch label="上滑打开笔记" aria-label="上滑打开笔记" checked={uiPrefs.state.gestureSwipeUpNotes}
                onchange={({ detail: { checked } }) => uiPrefs.update({ gestureSwipeUpNotes: checked })} />
              <p class="preference-hint" id="app-reader-swipe-hint">仅在极简分页模式下生效。</p>
            </div>
          </section>

        {:else if section === "typography"}
          <section class="settings-block typography-block">
            <div class="block-head">
              <h2 id="current-setting-heading">全书默认排版</h2>
              <span class="scope-tag">全书共用</span>
            </div>
            {#if readerDefaults}
              <div class="preference-rows typography-preferences">
                {@render typographyRange("fontSize", "页面字号", " px", readerDefaults.fontSize)}
                <RadioGroup label="正文字体" value={readerDefaults.fontFamily} options={readerTypography.fontFamily}
                  onCommit={(next) => saveTypography("fontFamily", next)} />
                <RadioGroup label="行距" value={readerDefaults.density} options={readerTypography.density}
                  onCommit={(next) => saveTypography("density", next)} />
                {@render typographyRange("brightness", "画面亮度", "%", readerDefaults.brightness)}
              </div>
            {:else}
              <p class="block-desc">无法读取全书默认排版。请重新打开此项设置。</p>
            {/if}
            <div class="typography-status" role="status">{typographyError}</div>
            <div class="action-surface typography-actions">
              <div class="action-info">
                <div class="action-title">恢复全书阅读默认排版</div>
                <div class="action-sub">将阅读主题、亮度、字号（19px）、字体与行距还原至出厂基线；各书的独立覆盖不受影响。</div>
              </div>
              <MaterialButton class="typography-reset" onclick={() => (confirmResetOpen = true)}>
                <FluentIcon name="arrow-reset" size={15} />
                <span>恢复默认</span>
              </MaterialButton>
            </div>
          </section>

        {:else if section === "dictionary"}
          <section class="settings-block">
            <div class="block-head">
              <h2 id="current-setting-heading">离线词典管理</h2>
              <span class="scope-tag">支持 MDX / MDD 与经典 Kindle MOBI</span>
            </div>

            <div class="surface-panel">
              <RadioGroup label="词典字号缩放" value={String(fontScale)}
                options={dictionaryFontScales.map((scale) => ({ value: String(scale), label: `${Math.round(scale * 100)}%` }))}
                onCommit={(value) => selectScale(Number(value) as DictionaryFontScale)} />

              <div class="dict-list">
                {#if dictionaries.length === 0}
                  <div class="dict-empty">尚未导入本地离线词典。</div>
                {:else}
                  {#each dictionaries as dict (dict.id)}
                    <div class="dict-row">
                      <div class="dict-icon">
                        <FluentIcon name="book-letter" size={17} />
                      </div>
                      <div class="dict-main">
                        <div class="dict-title">{dict.title}</div>
                        <div class="dict-meta tabular">
                          {dict.format === "mdict" ? "MDict MDX" : "Kindle MOBI"} · {dict.entryCount.toLocaleString()} 词条
                        </div>
                      </div>
                      <MaterialButton kind="icon" variant="standard" tone="error" class="danger-hover" type="button" aria-label={`移除词典：${dict.title}`} disabled={applyingChange} onclick={() => (confirmRemoveDict = dict)}
                      >
                        <FluentIcon name="delete" size={16} />
                      </MaterialButton>
                    </div>
                  {/each}
                {/if}
              </div>

              <div class="panel-foot">
                <MaterialButton variant="tonal" type="button" onclick={handleImportDictionary}>
                  <FluentIcon name="add" size={15} />
                  <span>导入本地词典</span>
                </MaterialButton>
              </div>
            </div>
          </section>

        {:else if section === "storage"}
          <section class="settings-block">
            <div class="block-head">
              <h2 id="current-setting-heading">本地资料与完整备份</h2>
              <span class="scope-tag">作用域：全部本地藏书、笔记、快照与设置</span>
            </div>

            <div class="surface-panel">
              {#if usage}
                <div class="storage-summary">
                  <div class="storage-head">
                    <span class="storage-label">
                      <FluentIcon name="storage" size={15} />
                      <span>本机存储占用</span>
                    </span>
                    <span class="storage-total tabular">{formatBytes(usage.totalBytes)}</span>
                  </div>

                  <div class="storage-bar" aria-hidden="true">
                    {#each usageSegments as seg (seg.label)}
                      {#if seg.pct > 0.5}
                        <div class="bar-seg {seg.tone}" style:width={`${seg.pct}%`}></div>
                      {/if}
                    {/each}
                  </div>

                  <div class="storage-legend">
                    {#each usageSegments as seg (seg.label)}
                      <div class="legend-item">
                        <span class="legend-dot {seg.tone}"></span>
                        <span class="legend-name">{seg.label}</span>
                        <span class="legend-val tabular">{formatBytes(seg.bytes)}</span>
                      </div>
                    {/each}
                  </div>
                </div>
              {/if}

              <div class="backup-actions">
                <MaterialButton variant="filled" type="button" disabled={applyingChange} onclick={handleBackup}>
                  <FluentIcon name="arrow-download" size={15} />
                  <span>导出 .atha-data 完整备份</span>
                </MaterialButton>
                <MaterialButton variant="tonal" type="button" disabled={applyingChange} onclick={handleRestoreTrigger}>
                  <FluentIcon name="arrow-upload" size={15} />
                  <span>从备份文件恢复</span>
                </MaterialButton>
                <input
                  bind:this={restoreInputEl}
                  type="file"
                  accept=".json,.atha-data"
                  hidden
                  onchange={handleFileChosen}
                />
              </div>
              {#if lastBackup}<p>本机上次成功导出：{lastBackup}</p>{/if}
              {#if backup.pending}<p role="status">正在创建备份…</p>{/if}
              {#if backup.error}
                <div class="backup-error" role="alert">
                  {backup.error}
                  {#if backup.missing.length}
                    <ul>{#each backup.missing as title}<li>{title}</li>{/each}</ul>
                  {/if}
                </div>
              {/if}
            </div>
          </section>
        {/if}
      </div>
    {/if}
  </div>
</section>

<ConfirmDialog
  bind:open={confirmResetOpen}
  title="恢复全书阅读默认？"
  description="将把全局阅读主题、亮度、字号、字体与行距还原为默认基线，各书籍的独立设置不受影响。"
  confirmLabel="确认恢复"
  onConfirm={executeResetDefaults}
/>

<ConfirmDialog
  open={Boolean(confirmRemoveDict)}
  onCancel={() => (confirmRemoveDict = null)}
  title="移除离线词典？"
  description={`将从本地索引移除《${confirmRemoveDict?.title ?? ""}》，已产生的笔记内容不会受影响。`}
  confirmLabel="移除词典"
  destructive
  onConfirm={executeRemoveDictionary}
/>

<ConfirmDialog
  bind:open={confirmRestoreOpen}
  title="从 .atha-data 备份完整恢复？"
  description={restoreSummary
    ? `已校验 ${restoreSummary.books} 册藏书、${restoreSummary.files} 个文件，外层文件展开后共 ${formatBytes(restoreSummary.bytes)}，其中消息归档 ${formatBytes(restoreSummary.messageArchiveBytes)}。继续将替换当前藏书、笔记、阅读进度和偏好设置。`
    : "完整恢复将替换当前本地藏书、笔记、阅读进度与偏好设置。确定继续吗？"}
  confirmLabel="开始恢复"
  destructive
  onConfirm={async () => {
    if (!decideRestore) return executeRestore();
    decideRestore(true);
    await restoreTask;
  }}
  onCancel={() => decideRestore?.(false)}
/>

<style>
  .settings-shell {
    padding: 36px 40px 96px;
    max-width: 1180px;
    margin: 0 auto;
    min-height: 100vh;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .settings-header {
    display: grid;
    grid-template-columns: minmax(70px, 1fr) auto minmax(70px, 1fr);
    align-items: center;
    gap: 4px;
    min-height: 44px;
    margin-bottom: 20px;
  }

  .settings-subtitle {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.025em;
    text-align: center;
  }

  :global(.settings-search-toggle) {
    position: absolute;
    inset-block-start: 0;
    inset-inline-end: 0;
    width: 44px;
    height: 44px;
    background: var(--bg-well);
  }

  .settings-layout {
    display: grid;
    grid-template-columns: clamp(210px, 23vw, 280px) minmax(0, 1fr);
    align-items: start;
    gap: 28px;
  }

  .settings-index { position: relative; min-width: 0; }

  .settings-search {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    margin-inline-end: 52px;
  }

  .settings-index-group + .settings-index-group,
  .settings-search + .settings-index-group { margin-top: 22px; }

  .settings-index-group h2 {
    margin: 0 8px 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-secondary);
  }

  :global(.settings-search-toggle) + .settings-index-group h2 {
    display: flex;
    align-items: center;
    min-height: 44px;
    margin: 0 52px 0 8px;
  }

  .settings-group-card {
    border-radius: 20px;
    overflow: hidden;
    background: var(--bg-surface);
    box-shadow: var(--shadow-xs);
  }

  .settings-link {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) minmax(0, max-content) auto;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 54px;
    padding: 10px 14px;
    font-size: 15px;
    text-align: left;
  }

  .settings-link + .settings-link::before {
    content: "";
    position: absolute;
    inset: 0 0 auto 48px;
    border-top: 1px solid var(--bg-well);
  }

  .settings-link :global(svg) { color: var(--ink-secondary); }
  .settings-link :global(svg:last-child) { grid-column: 4; color: var(--ink-secondary); }
  .settings-link:hover { background: var(--bg-well-hover); }
  .settings-link.current { background: var(--accent-soft); color: var(--accent); }
  .settings-value { max-width: 23ch; font-size: 13px; color: var(--ink-secondary); text-align: end; }
  .settings-empty { padding: 12px; color: var(--ink-secondary); }
  .settings-detail { min-width: 0; }

  .settings-back {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    gap: 4px;
    min-height: 44px;
    padding: 0 12px 0 8px;
    border-radius: var(--radius-pill);
    background: var(--bg-well);
    font-size: 14px;
  }

  .settings-block {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .preference-rows {
    display: grid;
    gap: 12px;
    max-width: 500px;
    padding: 16px;
    border-radius: 20px;
    background: var(--bg-surface);
    box-shadow: var(--shadow-xs);
  }

  .preference-options {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .choice-row { display: flex; flex-wrap: wrap; gap: 8px; }

  .preference-choice {
    min-height: 44px;
    padding: 0 12px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    font-size: 14px;
  }

  .typography-block { max-width: 540px; }
  .typography-preferences {
    max-width: none;
    gap: 14px;
    border-radius: var(--radius-md);
  }

  .typography-status, .backup-error { color: var(--danger); font-size: 14px; }
  .typography-status:empty { position: absolute; }
  .action-surface.typography-actions {
    padding: 12px 2px 0;
    gap: 10px 16px;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }

  .preference-hint {
    margin: -4px 0 8px;
    color: var(--ink-secondary);
    font-size: 13px;
  }

  .block-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  .block-head h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
  }

  .scope-tag {
    font-size: 12px;
    color: var(--accent);
    font-weight: 500;
  }

  .block-desc {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-secondary);
  }

  .theme-row { grid-template-columns: auto minmax(0, 1fr) auto; }
  .selected-theme { font-size: 13px; color: var(--accent); }

  .action-surface,
  .surface-panel {
    padding: 20px 22px;
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
    box-shadow: var(--shadow-xs);
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .action-surface {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
  }

  .action-title {
    font-size: 14.5px;
    font-weight: 600;
  }

  .action-sub {
    font-size: 13px;
    color: var(--ink-secondary);
    margin-top: 3px;
  }

  .dict-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .dict-empty {
    padding: 18px 0;
    color: var(--ink-muted);
    font-size: 13.5px;
  }

  .dict-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
  }

  .dict-icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-surface);
    color: var(--accent);
    flex: none;
  }

  .dict-main {
    flex: 1;
    min-width: 0;
  }

  .dict-title {
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dict-meta {
    font-size: 12px;
    color: var(--ink-muted);
  }

  :global(.danger-hover:hover) {
    color: var(--danger) !important;
    background: var(--danger-soft) !important;
  }

  .panel-foot {
    display: flex;
    justify-content: flex-start;
  }

  .storage-summary {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .storage-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .storage-label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 14px;
    font-weight: 600;
  }

  .storage-total {
    font-size: 14.5px;
    font-weight: 700;
    color: var(--accent);
  }

  .storage-bar {
    height: 10px;
    border-radius: 999px;
    background: var(--bg-well);
    overflow: hidden;
    display: flex;
    gap: 2px;
  }

  .bar-seg {
    height: 100%;
    border-radius: 999px;
  }

  .tone-1 { background: var(--accent); }
  .tone-2 { background: #4B7B6B; }
  .tone-3 { background: #C29148; }
  .tone-4 { background: #7D8590; }

  .storage-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 14px 22px;
  }

  .legend-item {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12.5px;
    color: var(--ink-secondary);
  }

  .legend-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
  }

  .legend-val {
    color: var(--ink-muted);
  }

  .backup-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .toast-banner {
    position: fixed;
    top: 20px;
    left: 50%;
    translate: -50% 0;
    z-index: 60;
    padding: 10px 20px;
    border-radius: var(--radius-pill);
    font-size: 13px;
    font-weight: 500;
  }

  @media (max-width: 899px) {
    .settings-shell {
      padding: 14px 16px var(--shell-mobile-content-tail);
    }

    .settings-detail .block-head h2 {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }

    .settings-layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .action-surface {
      flex-direction: column;
      align-items: flex-start;
    }
  }
</style>
