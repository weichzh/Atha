<script lang="ts">
  import { ArrowUpRight, Check, ChevronDown, ChevronLeft, History, List, Rows2, Search, Sparkles, SquareCheckBig, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { onMount, tick, untrack } from "svelte";
  import { fade, scale } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import { openFailureMessage, type LibraryBook, type ReadingMemoryJump } from "../../library.ts";
  import { isReadingMemoryRecentQuery, type ReadingMemoryFilter, type ReadingMemoryHit,
    type ReadingMemorySort, type SourceCaptureView } from "../../messages.ts";
  import { readShelfReading } from "../../shelf-reading.ts";
  import { indexShelf, recentShelf } from "../../shelf-browse.ts";
  import { registerBackHandler } from "../data/back-stack.ts";
  import { copyAppText } from "../data/desktop-clipboard.ts";
  import { listLibraryBooks } from "../data/library-adapter.ts";
  import { getReadingMemoryClient } from "../data/message-adapter.ts";
  import BookCover from "./BookCover.svelte";
  import SnapshotPreview from "./SnapshotPreview.svelte";

  interface Props {
    active: boolean;
    launchBlocked: boolean;
    onOpenReader: (book: LibraryBook, jump: ReadingMemoryJump | null) => Promise<void>;
  }

  let { active, launchBlocked, onOpenReader }: Props = $props();

  const filters = [
    ["all", "全部"],
    ["source", "原文"],
    ["annotation", "标注"],
    ["conversation", "对话"],
  ] as const;

  let query = $state("");
  let filter = $state<ReadingMemoryFilter>("all");
  let searchSort = $state<ReadingMemorySort>("relevance");
  let compact = $state(false);
  let result = $state.raw<{ key: string; hits: ReadingMemoryHit[] } | null>(null);
  let books = $state<LibraryBook[]>([]);
  let loading = $state(true);
  let loadError = $state(false);

  let selecting = $state(false);
  let selectionSearchOpen = $state(false);
  let selectedIds = $state.raw<ReadonlySet<string>>(new Set());
  let copying = $state(false);
  let copyStatus = $state("");
  const searchOpen = $derived(!selecting || selectionSearchOpen);
  const componentId = $props.id();
  const searchId = `${componentId}-search`;
  let searchInput: HTMLInputElement;
  let searchToggle = $state<HTMLButtonElement>();
  let selectionToggle: HTMLButtonElement;

  let jumpError = $state("");
  let snapshotModalOpen = $state(false);
  let snapshotLoading = $state(false);
  let snapshotError = $state(false);
  let snapshotRevision = 0;
  let snapshotTrigger: HTMLButtonElement | undefined;
  let activeHit = $state<ReadingMemoryHit | null>(null);
  let activeCaptures = $state<SourceCaptureView[]>([]);

  const recentQuery = $derived(isReadingMemoryRecentQuery(query));
  // Match MessageStore: blank queries and the short escaped-LIKE branch have no FTS rank.
  const relevanceAvailable = $derived(Array.from(query.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "")).length >= 3);
  const sort = $derived(relevanceAvailable ? searchSort : "recent");
  const requestKey = $derived(JSON.stringify([query, filter, sort]));
  const hits = $derived(result?.key === requestKey ? result.hits : []);
  const selectedHits = $derived(hits.filter(hit => selectedIds.has(hit.messageId)));
  const allSelected = $derived(hits.length > 0 && hits.length === selectedHits.length);
  const readingMap = $derived(readShelfReading(books));
  const recentBooks = $derived(recentShelf(indexShelf(books, readingMap)));
  const bookMap = $derived(new Map(books.map((b) => [b.id, b])));

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let requestRevision = 0;
  let shelfRequest: Promise<LibraryBook[]> | null = null;

  async function refresh(term: string, mode: ReadingMemoryFilter, order: ReadingMemorySort, key: string, revision: number) {
    const shelf = shelfRequest ??= listLibraryBooks();
    try {
      const [nextBooks, nextHits] = await Promise.all([shelf, getReadingMemoryClient().search(term, mode, order)]);
      if (revision !== requestRevision) return;
      books = nextBooks;
      result = { key, hits: nextHits };
      selectedIds = new Set(nextHits.filter(hit => selectedIds.has(hit.messageId)).map(hit => hit.messageId));
    } catch {
      if (revision !== requestRevision) return;
      shelfRequest = null;
      loadError = true;
    } finally {
      if (revision === requestRevision) loading = false;
    }
  }

  function requestSearch(debounce = false) {
    clearTimeout(searchTimer);
    const revision = ++requestRevision;
    const term = query;
    const mode = filter;
    const order = sort;
    const key = requestKey;
    const run = () => void refresh(term, mode, order, key, revision);
    loadError = false;
    loading = true;
    copyStatus = "";
    if (debounce) searchTimer = setTimeout(run, 150);
    else run();
  }

  function reload() {
    shelfRequest = null;
    untrack(requestSearch);
  }

  function invalidate() {
    clearTimeout(searchTimer);
    requestRevision += 1;
  }

  $effect(() => {
    if (!active) return;
    reload();
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) reload(); };
    window.addEventListener("pagehide", invalidate);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", invalidate);
      window.removeEventListener("pageshow", onPageShow);
      invalidate();
      closeSnapshot();
    };
  });

  onMount(() => registerBackHandler((source) => {
    if (!active || launchBlocked) return false;
    if (snapshotModalOpen) {
      if (source === "escape") return false; // The dialog handles Escape.
      closeSnapshot();
      return true;
    }
    if (selecting) {
      if (selectionSearchOpen && (source === "back" || document.activeElement === searchInput)) {
        closeSelectionSearch();
      } else {
        setSelecting(false);
      }
      return true;
    }
    if (source === "back" && (query || document.activeElement === searchInput)) {
      handleSearchInput("");
      searchInput.blur();
      return true;
    }
    return false;
  }));

  function handleSearchInput(value: string) {
    query = value;
    requestSearch(true);
  }

  function setSelecting(next: boolean) {
    selecting = next;
    selectionSearchOpen = false;
    selectedIds = new Set();
    copyStatus = "";
    selectionToggle.focus({ preventScroll: true });
  }

  function closeSelectionSearch() {
    selectionSearchOpen = false;
    searchToggle?.focus({ preventScroll: true });
  }

  async function toggleSelectionSearch() {
    if (selectionSearchOpen) {
      closeSelectionSearch();
    } else {
      selectionSearchOpen = true;
      await tick();
      if (selecting && selectionSearchOpen) searchInput.focus({ preventScroll: true });
    }
  }

  function toggleHit(id: string) {
    const next = new Set(selectedIds);
    if (!next.delete(id)) next.add(id);
    selectedIds = next;
    copyStatus = "";
  }

  async function copySelected() {
    if (loading || loadError || copying || !selectedHits.length) return;
    const count = selectedHits.length;
    const text = selectedHits.map(hit => [hit.title, hit.selectedText, hit.text].filter(Boolean).join("\n")).join("\n\n");
    const selection = selectedIds;
    const revision = requestRevision;
    copying = true;
    copyStatus = "";
    let feedback: string;
    try {
      await copyAppText(text);
      feedback = `已复制 ${count} 条`;
    } catch {
      feedback = "复制失败，请重试。";
    } finally {
      copying = false;
    }
    if (active && selecting && selectedIds === selection && requestRevision === revision) copyStatus = feedback;
  }

  async function openBook(book: LibraryBook, jump: ReadingMemoryJump | null = null) {
    if (launchBlocked) return;
    jumpError = "";
    try {
      await onOpenReader(book, jump);
    } catch (error) {
      jumpError = openFailureMessage(error);
    }
  }

  function handleJumpToBook(hit: ReadingMemoryHit) {
    const book = bookMap.get(hit.editionId);
    if (book) void openBook(book, {
      messageId: hit.messageId,
      rootMessageId: hit.rootMessageId,
      conversationId: hit.conversationId,
      editionId: hit.editionId,
      canonicalLocator: hit.canonicalLocator,
    });
  }

  function closeSnapshot() {
    snapshotModalOpen = false;
    snapshotRevision += 1;
  }

  async function openSnapshotModal(hit: ReadingMemoryHit, trigger = snapshotTrigger) {
    const revision = ++snapshotRevision;
    snapshotTrigger = trigger;
    activeHit = hit;
    activeCaptures = [];
    snapshotModalOpen = true;
    snapshotLoading = true;
    snapshotError = false;
    try {
      const captures = await getReadingMemoryClient().sourceCaptures(hit.rootMessageId);
      if (revision === snapshotRevision) activeCaptures = captures;
    } catch {
      if (revision === snapshotRevision) snapshotError = true;
    } finally {
      if (revision === snapshotRevision) snapshotLoading = false;
    }
  }

  function hitSnippet(hit: ReadingMemoryHit, term: string): string {
    const simplify = (text: string) => text.replace(/\s+/g, " ").trim();
    const note = simplify(hit.text);
    const quote = simplify(hit.selectedText);
    const needle = simplify(term).toLocaleLowerCase();
    const noteIndex = needle ? note.toLocaleLowerCase().indexOf(needle) : -1;
    const quoteIndex = needle ? quote.toLocaleLowerCase().indexOf(needle) : -1;
    const fromQuote = noteIndex < 0 && quoteIndex >= 0;
    const text = fromQuote ? quote : note || quote;
    const index = fromQuote ? quoteIndex : noteIndex;
    const start = Math.max(0, Array.from(text.slice(0, Math.max(0, index))).length - 12);
    const characters = Array.from(text);
    const length = 84;
    return `${start > 0 ? "…" : ""}${characters.slice(start, start + length).join("")}${start + length < characters.length ? "…" : ""}`;
  }

  function formatTimestamp(ms: number): string {
    return new Date(ms).toLocaleString("zh-CN", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
</script>

<main class="memory-shell" class:selecting aria-label="记忆">
  <header class="memory-header">
    <div class="header-titles">
      <h1>记忆</h1>
      <div class="bar-controls">
        <button type="button" class="icon-btn view-toggle" data-view={compact ? "compact" : "detailed"}
          aria-label={compact ? "切换到详细视图" : "切换到简约视图"}
          title={compact ? "切换到详细视图" : "切换到简约视图"}
          onclick={() => (compact = !compact)}>
          {#if compact}<List size={17} />{:else}<Rows2 size={17} />{/if}
        </button>
        <button type="button" class="select-trigger" class:icon-btn={!selecting} class:accent-btn={selecting}
          aria-label={selecting ? "退出选择" : "选择记忆"} title={selecting ? "完成选择" : "选择记忆"}
          bind:this={selectionToggle} onclick={() => setSelecting(!selecting)}>
          {#if selecting}完成{:else}<SquareCheckBig size={18} />{/if}
        </button>
      </div>
    </div>

    <div class="find-bar">
      <div class="well-input search-pill" class:search-open={searchOpen} class:has-query={!recentQuery}>
        {#if selecting}
          <button type="button" class="icon-btn search-toggle"
            aria-label={searchOpen ? "收起搜索" : "展开搜索"}
            aria-expanded={searchOpen} aria-controls={searchId}
            title={searchOpen ? "收起搜索" : "展开搜索"}
            bind:this={searchToggle} onclick={toggleSelectionSearch}>
            {#if searchOpen}<ChevronLeft size={18} />{:else}<Search size={17} />{/if}
          </button>
        {:else}
          <span class="search-mark" aria-hidden="true"><Search size={16} strokeWidth={1.8} /></span>
        {/if}
        <div class="search-field" id={searchId} inert={!searchOpen}>
          <input type="search" aria-label={filter === "source" ? "搜索原文" : "搜索笔记与回复"}
            placeholder={filter === "source" ? "搜索原文…" : "搜索原文、笔记与回复…"}
            value={query} bind:this={searchInput} oninput={(event) => handleSearchInput(event.currentTarget.value)} />
          {#if query}
            <button type="button" class="icon-btn clear-search" aria-label="清空搜索"
              onclick={() => { handleSearchInput(""); searchInput.focus({ preventScroll: true }); }}>
              <X size={14} />
            </button>
          {/if}
        </div>
      </div>
      {#if selecting && !searchOpen}
        <div class="selection-scope">
          <button type="button" class="pill-btn" title="选择当前结果" disabled={loading || loadError || copying || !hits.length}
            onclick={() => {
              selectedIds = new Set(allSelected ? [] : hits.map(hit => hit.messageId));
              copyStatus = "";
            }}>{allSelected ? "取消全选" : "全选"}</button>
          <span role="status" class="selection-count tabular">已选 {selectedHits.length} 条</span>
          <button type="button" class="pill-btn copy-btn" onclick={copySelected}
            disabled={loading || loadError || copying || !selectedHits.length}>复制所选</button>
        </div>
      {/if}
    </div>

    <div class="refine-bar">
      <div class="filters" role="group" aria-label="记忆筛选">
        {#each filters as [value, label] (value)}
          <button type="button" aria-pressed={filter === value}
            onclick={() => {
              if (filter === value) return;
              filter = value;
              requestSearch();
            }}>{label}</button>
        {/each}
      </div>
      <label class="sort-control" class:fixed-sort={!relevanceAvailable}>
        <span>排序</span>
        <select aria-label="记忆排序" value={sort} disabled={!relevanceAvailable}
          onchange={(event) => {
            const value = event.currentTarget.value as ReadingMemorySort;
            searchSort = value;
            requestSearch();
          }}>
          <option value="recent">最近</option>
          <option value="relevance" disabled={!relevanceAvailable}>相关</option>
        </select>
        {#if relevanceAvailable}<ChevronDown size={14} aria-hidden="true" />{/if}
      </label>
    </div>
    <div role="status" class="copy-feedback" class:has-feedback={copyStatus}>{copyStatus}</div>
  </header>
  {#if jumpError}<p role="alert">{jumpError}</p>{/if}

  {#if recentBooks.length > 0 && recentQuery}
    <section class="memory-recent" aria-label="最近阅读">
      <div class="section-head">
        <h2>最近翻阅</h2>
        <span class="section-count tabular">{recentBooks.length} 册</span>
      </div>
      <div class="recent-pills">
        {#each recentBooks.slice(0, 6) as entry, idx (entry.book.id)}
          <button type="button" class="recent-chip" title={entry.book.title} aria-label={`打开 ${entry.book.title}`}
            aria-disabled={launchBlocked} onclick={() => void openBook(entry.book)}>
            <span class="chip-cover">
              <BookCover book={entry.book} index={idx} compact />
            </span>
            <span class="chip-info">
              <span class="chip-title">{entry.book.title}</span>
              <span class="chip-meta tabular">
                {entry.fact?.percent != null ? `${entry.fact.percent}%` : "在读"}
              </span>
            </span>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  <section class="memory-hits" aria-label="记忆检索结果" aria-busy={loading}>
    <div class="section-head">
      <h2>{recentQuery ? "最近记忆片段" : filter === "source" ? "搜索原文" : "搜索笔记与回复"}</h2>
      {#if !loading && !loadError}
        <span class="section-count tabular">{hits.length} 条</span>
      {/if}
    </div>

    {#if loadError}
      <div class="empty-memory">
        <p role="status">暂时无法读取记忆。</p>
        <button type="button" class="pill-btn" onclick={reload}>重试</button>
      </div>
    {:else if loading && result?.key !== requestKey}
      <div class="empty-memory">正在读取记忆…</div>
    {:else if hits.length === 0}
      <div class="empty-memory">
        <Sparkles size={24} strokeWidth={1.6} />
        <p>{recentQuery && filter === "all" ? "还没有记忆。" : "没有符合条件的记忆。"}</p>
      </div>
    {:else}
      <div class="hits-stream" class:compact>
        {#each hits as hit (hit.messageId)}
          {@const bookInShelf = bookMap.has(hit.editionId)}
          {@const snippet = compact || selecting ? hitSnippet(hit, query) : ""}
          <article class="hit-row" class:chosen={selecting && selectedIds.has(hit.messageId)} data-message-id={hit.messageId}>
            <div class="hit-meta">
              {#if selecting}
                <label class="hit-select app-field-focus">
                  <input type="checkbox" checked={selectedIds.has(hit.messageId)}
                    aria-label={`选择 ${hit.title}：${snippet}`}
                    disabled={loading || copying} onchange={() => toggleHit(hit.messageId)} />
                  <span class="hit-check" aria-hidden="true"><Check size={14} strokeWidth={2.5} /></span>
                </label>
              {/if}
              <span class="hit-book">{hit.title}</span>
              <time class="hit-time tabular" datetime={new Date(hit.updatedAt).toJSON() ?? undefined}>{formatTimestamp(hit.updatedAt)}</time>
            </div>

            {#if compact}
              <p class="hit-snippet">{snippet}</p>
            {:else}
              <blockquote class="hit-quote"><p>{hit.selectedText}</p></blockquote>
              {#if hit.text}
                <p class="hit-note">{hit.text}</p>
              {:else if filter !== "source"}
                <p class="hit-note muted">仅原文标注</p>
              {/if}
            {/if}

            <div class="hit-actions">
              <button type="button" class="pill-btn" onclick={(event) => void openSnapshotModal(hit, event.currentTarget)}>
                <History size={14} />
                <span>历史快照</span>
              </button>
              {#if bookInShelf}
                <button type="button" class="pill-btn jump-btn" aria-disabled={launchBlocked}
                  onclick={() => handleJumpToBook(hit)}>
                  <span>跳回原书</span>
                  <ArrowUpRight size={14} />
                </button>
              {:else}
                <span class="missing-edition-note">原书不在书架</span>
              {/if}
            </div>
          </article>
        {/each}
      </div>
    {/if}
  </section>
</main>

<Dialog.Root bind:open={snapshotModalOpen} onOpenChange={(open) => { if (!open) closeSnapshot(); }}>
  <Dialog.Portal>
    <Dialog.Overlay forceMount>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div {...props} class="atha-dialog-overlay" transition:fade={{ duration: 160 }}></div>
        {/if}
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content forceMount onCloseAutoFocus={(event) => {
    event.preventDefault();
    if (!snapshotModalOpen && active) snapshotTrigger?.focus({ preventScroll: true });
  }}>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div
            {...props}
            class="atha-dialog-content wide snapshot-dialog"
            transition:scale={{ start: 0.96, duration: 200, easing: cubicOut }}
          >
            <div class="snapshot-dialog-head">
              <div>
                <Dialog.Title class="dialog-heading">原文历史快照</Dialog.Title>
                <Dialog.Description class="dialog-sub">
                  {activeHit?.title ?? ""}
                </Dialog.Description>
              </div>
              <button
                type="button"
                class="icon-btn"
                aria-label="关闭快照"
                onclick={closeSnapshot}
              >
                <X size={18} />
              </button>
            </div>

            {#if snapshotLoading}
              <div class="snapshot-empty">正在读取存档快照…</div>
            {:else if snapshotError}
              <div class="snapshot-empty">
                <p role="status">无法读取历史快照。</p>
                <button type="button" class="pill-btn" onclick={() => { if (activeHit) void openSnapshotModal(activeHit); }}>重试</button>
              </div>
            {:else if activeCaptures.length === 0}
              <div class="snapshot-empty">
                <p>当前条目尚未生成离线快照，以下展示原始引文：</p>
                <blockquote class="hit-quote">
                  <p>{activeHit?.selectedText}</p>
                </blockquote>
              </div>
            {:else}
              <div class="captures-list">
                {#each activeCaptures as capture (capture.source.id)}
                  <div class="capture-block">
                    <div class="capture-badge-row tabular">
                      <span class="capture-badge">
                        {capture.current ? "当前版本快照" : "历史捕获版本"}
                      </span>
                      <span class="capture-date">{formatTimestamp(capture.createdAt)}</span>
                    </div>
                    <SnapshotPreview {capture} resourceClient={getReadingMemoryClient()} />
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .memory-shell {
    padding: 36px 40px 96px 248px;
    max-width: 1480px;
    margin: 0 auto;
    min-height: 100vh;
  }

  .memory-header {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .selecting .memory-header {
    position: sticky;
    top: var(--safe-area-top);
    z-index: 25;
    background: var(--bg-canvas);
  }

  .header-titles, .bar-controls, .find-bar, .selection-scope, .refine-bar, .filters {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .header-titles, .refine-bar {
    justify-content: space-between;
  }

  .header-titles h1 {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 32px;
    font-weight: 700;
    letter-spacing: -0.025em;
    line-height: 1.2;
  }

  .view-toggle, .select-trigger, .selection-scope button, .hit-actions button {
    min-width: 44px;
    min-height: 44px;
  }

  .view-toggle, .select-trigger.icon-btn { background: var(--bg-well); }
  .view-toggle:hover, .select-trigger.icon-btn:hover { background: var(--bg-well-hover); }
  .select-trigger, .selection-scope button { padding-inline: 8px; }

  .search-pill {
    flex: 0 0 44px;
    min-width: 0;
    display: flex;
    align-items: center;
    height: 44px;
  }

  .search-pill.search-open { flex-grow: 1; }
  .search-pill:focus-within { background: var(--bg-well-hover); box-shadow: none; }

  .search-mark, .search-toggle, .clear-search {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 44px;
    height: 44px;
    color: var(--ink-secondary);
  }

  .search-pill.has-query:not(.search-open) .search-toggle {
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .search-field {
    flex: 1;
    display: flex;
    align-items: center;
    min-width: 0;
    overflow: hidden;
  }

  .search-field input {
    flex: 1;
    min-width: 0;
    height: 44px;
    padding: 0 8px 0 0;
    font-size: 14px;
  }

  .search-field input::placeholder { color: var(--ink-muted); }
  .search-field input::-webkit-search-cancel-button { appearance: none; }

  @media (prefers-reduced-motion: no-preference) {
    .search-pill { transition: flex-grow 180ms var(--ease-smooth), background-color 180ms var(--ease-smooth); }
  }

  .selection-scope {
    flex: none;
    white-space: nowrap;
  }

  .selection-count, .sort-control, .copy-feedback {
    color: var(--ink-secondary);
    font-size: 13px;
  }

  .copy-btn {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .copy-btn:hover:not(:disabled) { background: var(--accent-soft-hover); }

  .refine-bar {
    border-bottom: 1px solid var(--bg-well-active);
    padding: 1px 2px 2px;
  }

  .filters { gap: 4px; }

  .filters button, .sort-control select {
    min-height: 44px;
    padding-inline: 8px;
    font-size: 14px;
    font-weight: 550;
  }

  .filters button {
    position: relative;
    min-width: 44px;
    border-radius: var(--radius-xs);
    color: var(--ink-secondary);
  }

  .filters button:hover { color: var(--ink-primary); }
  .filters button[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }

  .sort-control {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  .sort-control select {
    appearance: none;
    padding-inline: 8px 24px;
    border-radius: var(--radius-xs);
    color: var(--ink-primary);
    background: var(--bg-well);
    cursor: pointer;
  }
  .sort-control select:hover:not(:disabled) { background: var(--bg-well-hover); }
  .sort-control.fixed-sort select {
    padding-inline: 8px;
    color: var(--ink-secondary);
    background: transparent;
    cursor: default;
    opacity: 1;
  }
  .sort-control :global(svg) {
    pointer-events: none;
    position: absolute;
    right: 6px;
  }

  .copy-feedback {
    margin-top: -12px;
  }
  .copy-feedback.has-feedback {
    margin-top: 0;
    padding-bottom: 6px;
  }

  .memory-recent, .memory-hits { margin-top: 22px; }
  .memory-hits { max-width: 900px; }

  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 16px;
  }

  .section-head h2 {
    margin: 0;
    font-size: 16.5px;
    font-weight: 600;
  }

  .section-count {
    font-size: 12.5px;
    color: var(--ink-muted);
  }

  .recent-pills {
    display: flex;
    gap: 14px;
    overflow-x: auto;
    padding-bottom: 6px;
    scrollbar-width: none;
  }

  .recent-pills::-webkit-scrollbar {
    display: none;
  }

  .recent-chip {
    flex: none;
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: start;
    padding: 10px 14px;
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
    box-shadow: var(--shadow-xs);
    max-width: 240px;
  }

  .recent-chip:hover:not([aria-disabled="true"]) { background: var(--bg-well-hover); }

  .chip-cover {
    width: 34px;
    flex: none;
  }

  .chip-info {
    min-width: 0;
  }

  .chip-title, .chip-meta { display: block; }

  .chip-title {
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .chip-meta {
    font-size: 11.5px;
    color: var(--accent);
    margin-top: 2px;
  }

  .hits-stream {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .hit-row {
    padding: 16px 20px;
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
    box-shadow: var(--shadow-xs);
    display: flex;
    flex-direction: column;
    gap: 10px;
    overflow-wrap: anywhere;
  }

  .hit-row.chosen { background: var(--accent-soft); }

  .compact .hit-row { gap: 4px; padding-block: 10px; }

  .hit-snippet {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    margin: 0;
    font-size: 14px;
    line-height: 1.55;
  }

  .hit-meta {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .hit-select {
    display: grid;
    place-items: center;
    flex: 0 0 44px;
    min-height: 44px;
    margin: -6px 0 -6px -10px;
    cursor: pointer;
  }
  .hit-select { position: relative; border-radius: var(--radius-sm); }
  .hit-select input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: inherit; }
  .hit-check {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--ink-secondary);
    color: var(--bg-surface);
    pointer-events: none;
  }
  .hit-check :global(svg) { visibility: hidden; }
  input:checked + .hit-check { background: var(--accent); color: var(--accent-ink); }
  input:checked + .hit-check :global(svg) { visibility: visible; }
  @media (forced-colors: active) {
    .hit-check { forced-color-adjust: none; background: GrayText; }
    input:checked + .hit-check { background: ButtonText; color: ButtonFace; }
  }

  .hit-book {
    font-size: 13px;
    font-weight: 600;
    color: var(--accent);
  }

  .hit-time {
    margin-inline-start: auto;
    color: var(--ink-muted);
    font-size: 12px;
    white-space: nowrap;
  }

  .hit-quote {
    margin: 0;
    padding: 8px 12px;
    border-inline-start: 1px solid var(--accent);
    background: var(--quote-tint);
    font-family: var(--font-serif);
    font-size: 14.5px;
    line-height: 1.72;
    color: var(--ink-primary);
  }

  .hit-quote p {
    margin: 0;
  }

  .hit-quote p, .hit-note, .hit-snippet { max-inline-size: 75ch; }

  .hit-note {
    margin: 0;
    font-size: 14.5px;
    line-height: 1.68;
    white-space: pre-wrap;
    color: var(--ink-primary);
  }

  .hit-note.muted {
    color: var(--ink-muted);
    font-size: 13.5px;
  }

  .hit-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .jump-btn {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .jump-btn:hover {
    background: var(--accent-soft-hover);
  }

  .missing-edition-note {
    font-size: 12.5px;
    color: var(--ink-muted);
  }

  .empty-memory {
    padding: 64px 24px;
    text-align: center;
    color: var(--ink-muted);
    background: var(--bg-surface);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-xs);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .snapshot-dialog {
    left: 50%;
    top: 50%;
    transform: none;
    translate: -50% -50%;
    background: var(--bg-surface);
  }

  .snapshot-dialog-head > button { min-width: 44px; min-height: 44px; }

  .snapshot-dialog-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 16px;
  }

  .captures-list {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .capture-badge-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 8px;
    font-size: 12px;
    color: var(--ink-muted);
  }

  .capture-badge {
    padding: 3px 10px;
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }

  .snapshot-empty {
    padding: 20px 0;
    color: var(--ink-secondary);
    font-size: 14px;
  }

  @media (max-width: 899px) {
    .memory-shell {
      padding: 14px 16px var(--shell-mobile-content-tail);
    }

    .header-titles h1 {
      font-size: 26px;
    }

    .hit-row {
      padding: 12px 14px;
    }
  }
</style>
