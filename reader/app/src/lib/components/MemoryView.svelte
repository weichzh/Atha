<script lang="ts">
  import { ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, History, List, Rows2, Search, Sparkles, SquareCheckBig, X } from "@lucide/svelte";
  import { Dialog, DropdownMenu } from "bits-ui";
  import { onMount, tick, untrack } from "svelte";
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
  let entryOpen = $state(false);
  let entryTrigger: HTMLButtonElement | undefined;
  let entryTitle = $state<HTMLElement | null>(null);
  let entryJumpError = $state("");
  let moreOpen = $state(false);
  let moreTrigger = $state<HTMLButtonElement | null>(null);
  let showingSnapshot = $state(false);
  let snapshotLoading = $state(false);
  let snapshotError = $state(false);
  let snapshotRevision = 0;
  let activeHit = $state.raw<ReadingMemoryHit | null>(null);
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
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      closeEntry();
      reload();
    };
    window.addEventListener("pagehide", invalidate);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", invalidate);
      window.removeEventListener("pageshow", onPageShow);
      invalidate();
      closeEntry();
    };
  });

  onMount(() => registerBackHandler((source) => {
    if (!active || launchBlocked) return false;
    if (entryOpen) {
      if (source === "escape") return false; // Bits UI dismisses the topmost layer.
      if (moreOpen) moreOpen = false;
      else if (showingSnapshot) void returnFromSnapshot();
      else closeEntry();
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

  async function openBook(book: LibraryBook) {
    if (launchBlocked) return;
    jumpError = "";
    try {
      await onOpenReader(book, null);
    } catch (error) {
      jumpError = openFailureMessage(error);
    }
  }

  async function handleJumpToBook(hit: ReadingMemoryHit) {
    const book = bookMap.get(hit.editionId);
    if (!book || launchBlocked) return;
    entryJumpError = "";
    try {
      await onOpenReader(book, {
        messageId: hit.messageId,
        rootMessageId: hit.rootMessageId,
        conversationId: hit.conversationId,
        editionId: hit.editionId,
        canonicalLocator: hit.canonicalLocator,
      });
      if (activeHit === hit) closeEntry();
    } catch {
      if (activeHit === hit) entryJumpError = "无法跳回原文。可在更多操作中查看历史快照。";
    }
  }

  function openEntry(hit: ReadingMemoryHit, trigger: HTMLButtonElement) {
    entryTrigger = trigger;
    activeHit = hit;
    entryJumpError = "";
    entryOpen = true;
  }

  function resetSnapshot() {
    snapshotRevision += 1;
    showingSnapshot = false;
    activeCaptures = [];
  }

  function closeEntry() {
    resetSnapshot();
    entryOpen = false;
    moreOpen = false;
    activeHit = null;
  }

  function dismissEntryLayer(event: Event) {
    if (!showingSnapshot) return;
    event.preventDefault();
    void returnFromSnapshot();
  }

  async function returnFromSnapshot() {
    resetSnapshot();
    await tick();
    if (entryOpen && !showingSnapshot) moreTrigger?.focus({ preventScroll: true });
  }

  async function openSnapshot(hit: ReadingMemoryHit) {
    const revision = ++snapshotRevision;
    activeCaptures = [];
    showingSnapshot = true;
    snapshotLoading = true;
    snapshotError = false;
    await tick();
    if (revision !== snapshotRevision) return;
    entryTitle?.focus({ preventScroll: true });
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
          <input type="search" aria-label="搜索笔记与回复" placeholder="搜索原文、笔记与回复…"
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
      <h2>{recentQuery ? "最近记忆片段" : "搜索笔记与回复"}</h2>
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
          {@const snippet = hitSnippet(hit, query)}
          {#snippet summary()}
            <span class="hit-meta">
              <span class="hit-book">{hit.title}</span>
              {#if !compact}
                <time class="hit-time tabular" datetime={new Date(hit.updatedAt).toJSON() ?? undefined}>{formatTimestamp(hit.updatedAt)}</time>
              {/if}
            </span>
            {#if compact}
              <span class="hit-snippet">{snippet}</span>
            {:else}
              {#if hit.authors.length}
                <span class="hit-authors">{hit.authors.join(" · ")}</span>
              {/if}
              <span class="hit-quote">{hit.selectedText}</span>
              {#if hit.text.trim()}
                <span class="hit-note">{hit.text}</span>
              {/if}
            {/if}
          {/snippet}
          <article class="hit-row" class:chosen={selecting && selectedIds.has(hit.messageId)} data-message-id={hit.messageId}>
            {#if selecting}
              <label class="hit-entry hit-choice">
                <span class="hit-select app-field-focus">
                  <input type="checkbox" checked={selectedIds.has(hit.messageId)}
                    aria-label={`选择 ${hit.title}：${snippet}`}
                    disabled={loading || copying} onchange={() => toggleHit(hit.messageId)} />
                  <span class="hit-check" aria-hidden="true"><Check size={14} strokeWidth={2.5} /></span>
                </span>
                <span class="hit-copy">{@render summary()}</span>
              </label>
            {:else}
              <button type="button" class="hit-entry hit-open" aria-haspopup="dialog"
                aria-label={`查看记忆：${hit.title}，${snippet}`}
                onclick={(event) => openEntry(hit, event.currentTarget)}>
                <span class="hit-copy">{@render summary()}</span>
                <ChevronRight class="hit-chevron" size={16} aria-hidden="true" />
              </button>
            {/if}
          </article>
        {/each}
      </div>
    {/if}
  </section>
</main>

<Dialog.Root bind:open={entryOpen} onOpenChange={(open) => { if (!open) closeEntry(); }}>
  <Dialog.Portal>
    <Dialog.Overlay class="atha-dialog-overlay" />
    <Dialog.Content class={`atha-dialog-content entry-dialog${showingSnapshot ? " snapshot-dialog" : ""}`}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        entryTitle?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (!entryOpen && active) entryTrigger?.focus({ preventScroll: true });
      }}
      onEscapeKeydown={dismissEntryLayer}
      onInteractOutside={dismissEntryLayer}>
      {#if activeHit}
        {@const hit = activeHit}
        <div class="entry-head">
          {#if showingSnapshot}
            <button type="button" class="icon-btn" aria-label="返回条目详情" onclick={returnFromSnapshot}>
              <ChevronLeft size={20} />
            </button>
          {/if}
          <div class="entry-identity">
            <Dialog.Title class="entry-title" tabindex={-1} bind:ref={entryTitle}>
              {showingSnapshot ? "原文历史快照" : hit.title}
            </Dialog.Title>
            {#if showingSnapshot}
              <Dialog.Description class="entry-meta">{hit.title}</Dialog.Description>
            {:else}
              <Dialog.Description class="entry-meta">
                {#if hit.authors.length}<span>{hit.authors.join(" · ")}</span>{/if}
                <time class="tabular" datetime={new Date(hit.updatedAt).toJSON() ?? undefined}>{formatTimestamp(hit.updatedAt)}</time>
              </Dialog.Description>
            {/if}
          </div>
          {#if !showingSnapshot}
            <DropdownMenu.Root bind:open={moreOpen}>
              <DropdownMenu.Trigger class="icon-btn" aria-label="更多操作" bind:ref={moreTrigger}>
                <Ellipsis size={20} />
              </DropdownMenu.Trigger>
              <DropdownMenu.Content class="entry-menu" align="end" sideOffset={6} collisionPadding={8}
                onCloseAutoFocus={(event) => { if (showingSnapshot) event.preventDefault(); }}>
                <DropdownMenu.Item class="entry-menu-item" onSelect={() => void openSnapshot(hit)}>
                  <History size={16} aria-hidden="true" />
                  历史快照
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
            <Dialog.Close class="icon-btn" aria-label="关闭条目详情"><X size={20} /></Dialog.Close>
          {/if}
        </div>

        {#key showingSnapshot}
          <div class="entry-body">
            {#if !showingSnapshot}
              <section aria-labelledby={`${componentId}-excerpt`}>
                <h3 class="entry-label" id={`${componentId}-excerpt`}>原文</h3>
                {#if bookMap.has(hit.editionId)}
                  <blockquote class="entry-source">
                    <button type="button" class="hit-quote source-link" aria-disabled={launchBlocked}
                      onclick={() => void handleJumpToBook(hit)}>
                      <span>{hit.selectedText}</span>
                      <span class="source-action">跳回原书 <ArrowUpRight size={15} aria-hidden="true" /></span>
                    </button>
                  </blockquote>
                  {#if entryJumpError}<p class="source-status" role="alert">{entryJumpError}</p>{/if}
                {:else}
                  <blockquote class="hit-quote">{hit.selectedText}</blockquote>
                  <p class="source-status">原书不在书架</p>
                {/if}
              </section>
              {#if hit.text.trim()}
                <section aria-labelledby={`${componentId}-body`}>
                  <h3 class="entry-label" id={`${componentId}-body`}>{hit.messageId === hit.rootMessageId ? "笔记" : "回复"}</h3>
                  <p class="hit-note">{hit.text}</p>
                </section>
              {/if}
            {:else if snapshotLoading}
              <p class="snapshot-empty" role="status">正在读取存档快照…</p>
            {:else if snapshotError}
              <div class="snapshot-empty">
                <p role="status">无法读取历史快照。</p>
                <button type="button" class="pill-btn" onclick={() => void openSnapshot(hit)}>重试</button>
              </div>
            {:else if activeCaptures.length === 0}
              <div class="snapshot-empty">
                <p>没有已保存的快照，以下是原始引文：</p>
                <blockquote class="hit-quote">{hit.selectedText}</blockquote>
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
        {/key}
      {/if}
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

  .view-toggle, .select-trigger, .selection-scope button {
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
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
    box-shadow: var(--shadow-xs);
  }

  .hit-row.chosen { background: var(--accent-soft); }

  .hit-entry {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    width: 100%;
    padding: 14px 18px;
    border-radius: inherit;
    text-align: start;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .hit-entry:hover { background-color: var(--bg-well-hover); }
  .hit-row.chosen .hit-entry:hover { background-color: var(--accent-soft-hover); }
  .hit-choice:has(input:disabled) { cursor: default; }

  .hit-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .compact .hit-entry { padding-block: 10px; }
  .compact .hit-copy { gap: 3px; }

  .hit-open :global(.hit-chevron) {
    align-self: center;
    flex: none;
    color: var(--ink-secondary);
  }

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
    margin: -4px -4px -4px -8px;
    cursor: inherit;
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

  .hit-time, .hit-authors {
    color: var(--ink-secondary);
    font-size: 12px;
  }

  .hit-time {
    margin-inline-start: auto;
    white-space: nowrap;
  }

  .hit-authors { margin-top: -5px; }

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

  .hit-note, .hit-snippet { max-inline-size: 75ch; }

  .hit-note {
    margin: 0;
    font-size: 14.5px;
    line-height: 1.68;
    white-space: pre-wrap;
    color: var(--ink-primary);
  }

  .entry-source {
    margin: 0;
  }

  .source-link {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    text-align: start;
  }

  .source-link:hover:not([aria-disabled="true"]) {
    background: var(--accent-soft-hover);
  }

  .source-action {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--accent);
    font: 600 13px var(--font-sans);
  }

  .source-status {
    margin: 8px 0 0;
    color: var(--ink-secondary);
    font-size: 13px;
  }

  .source-status[role="alert"] {
    font-weight: 550;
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

  :global(.atha-dialog-content.entry-dialog) {
    display: flex;
    flex-direction: column;
    inset: 0;
    margin: auto;
    width: min(calc(100% - 48px), 640px);
    height: fit-content;
    max-height: calc(100% - var(--safe-area-top) - var(--safe-area-bottom) - 48px);
    transform: none;
    overflow: visible;
    padding: 0;
    background: var(--bg-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  .entry-head {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    padding: 18px 14px 10px 22px;
  }

  .entry-head :global(.icon-btn) {
    flex: 0 0 44px;
    min-height: 44px;
  }

  .entry-identity {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .entry-head :global(.entry-title) {
    margin: 0;
    outline: none;
    color: var(--ink-primary);
    font: 700 21px/1.25 var(--font-serif);
  }

  .entry-head :global(.entry-meta) {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    margin: 4px 0 0;
    color: var(--ink-secondary);
    font-size: 13px;
  }

  .entry-head :global(.entry-menu) {
    z-index: 1;
    padding: 4px;
    background: var(--bg-surface);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-popover);
  }

  .entry-head :global(.entry-menu-item) {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding-inline: 12px;
    border-radius: var(--radius-xs);
    outline: none;
    cursor: pointer;
  }

  .entry-head :global(.entry-menu-item[data-highlighted]) { background-color: var(--focus-fill); }

  .entry-body {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-block-size: 0;
    padding: 12px 22px 22px;
    overflow: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
  }

  .entry-label {
    margin: 0 0 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-secondary);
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
    margin: 0;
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

    .hit-entry {
      padding: 12px 14px;
    }

    :global(.atha-dialog-content.entry-dialog) {
      inset: auto 0 0;
      margin: 0;
      width: 100%;
      max-height: calc(100% - var(--safe-area-top) - 24px);
      padding-bottom: var(--safe-area-bottom);
      border-end-start-radius: 0;
      border-end-end-radius: 0;
    }

    .entry-head { padding: 16px 10px 8px 16px; }
    .entry-body { padding: 10px 16px 20px; }
  }
</style>
