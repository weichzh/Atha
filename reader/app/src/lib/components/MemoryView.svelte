<script lang="ts">
  import Overlay from "./ui/Overlay.svelte";
  import MaterialTextField from "./ui/TextField.svelte";
  import MaterialCheckbox from "./ui/Checkbox.svelte";
  import MaterialButton from "./ui/Button.svelte";
  import FluentIcon from "./ui/FluentIcon.svelte";
  import AnchoredMenu from "./ui/AnchoredMenu.svelte";
  import SelectField from "./ui/SelectField.svelte";
  import { fluentMarkup } from "../icons/catalog.ts";
  import { onMount, tick, untrack } from "svelte";
  import { openFailureMessage, type LibraryBook, type ReadingMemoryJump } from "../../library.ts";
  import { isReadingMemoryRecentQuery, type ReadingMemoryFilter, type ReadingMemoryHit,
    type ReadingMemorySort, type ReadingReview, type SourceCaptureView } from "../../messages.ts";
  import { registerBackHandler } from "../data/back-stack.ts";
  import { copyAppText } from "../data/desktop-clipboard.ts";
  import { listLibraryBooks } from "../data/library-adapter.ts";
  import { getReadingMemoryClient } from "../data/message-adapter.ts";
  import MemoryBookPicker from "./MemoryBookPicker.svelte";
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

  let review = $state.raw<ReadingReview>();
  let reviewButton = $state<HTMLButtonElement>();
  const reviewTitles = {
    revisited: "最近再讨论",
    anniversary: "去年今日",
    unanswered: "未回复的问题",
    timeline: "按时间回顾",
    related: "其他书籍的原文",
    message: "消息链接",
  };
  const reviewOptions = [
    { id: "all", text: "全部记忆" },
    { id: "revisited", text: reviewTitles.revisited },
    { id: "anniversary", text: reviewTitles.anniversary },
    { id: "unanswered", text: reviewTitles.unanswered },
    { id: "timeline", text: reviewTitles.timeline },
  ];

  function selectReview(value: string) {
    if (review?.kind === "message" || review?.kind === "related") query = "";
    filter = "all";
    if (value === "anniversary") {
      const date = new Date();
      const lastYear = date.getFullYear() - 1;
      const month = date.getMonth();
      const day = Math.min(date.getDate(), new Date(lastYear, month + 1, 0).getDate());
      review = { kind: "anniversary", start: new Date(lastYear, month, day).getTime(), end: new Date(lastYear, month, day + 1).getTime() };
    } else if (value === "timeline" || value === "unanswered" || value === "revisited") {
      review = { kind: value };
    } else {
      review = undefined;
    }
    requestSearch();
  }

  function reviewEntry(hit: ReadingMemoryHit, kind: string) {
    if (kind === "snapshot") return void openSnapshot(hit);
    closeEntry();
    if (kind === "timeline") {
      scopedBook = bookMap.get(hit.editionId) ?? null;
      query = "";
      selectReview(kind);
      return;
    }
    scopedBook = null;
    review = { kind: "related", exclude: hit.editionId };
    filter = "source";
    const excerpt = hit.selectedText.trim();
    const phrase = excerpt.split(/[，。；！？、,.!?;\n]/u).find(text => text.trim().length > 1);
    query = Array.from(phrase?.trim() || excerpt).slice(0, 24).join("");
    requestSearch();
  }

  function displayTime(hit: ReadingMemoryHit) {
    if (review?.kind === "revisited") return hit.revisedAt;
    return review?.kind === "timeline" || review?.kind === "anniversary" ? hit.createdAt : hit.updatedAt;
  }

  let query = $state("");
  let filter = $state<ReadingMemoryFilter>("all");
  let searchSort = $state<ReadingMemorySort>("relevance");
  let scopedBook = $state.raw<LibraryBook | null>(null);
  let bookPickerOpen = $state(false);
  let compact = $state(false);
  let result = $state.raw<{ key: string; hits: ReadingMemoryHit[]; more: boolean } | null>(null);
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
  let searchInput = $state<HTMLInputElement>()!;
  let searchToggle = $state<HTMLButtonElement>();
  let selectionToggle = $state<HTMLButtonElement>()!;

  let jumpError = $state("");
  let entryOpen = $state(false);
  let entryTrigger: HTMLButtonElement | undefined;
  let entryTitle = $state<HTMLElement | null>(null);
  let entryJumpError = $state("");
  let moreOpen = $state(false);
  let moreTrigger = $state<HTMLButtonElement>();
  let showingSnapshot = $state(false);
  let snapshotLoading = $state(false);
  let snapshotError = $state(false);
  let snapshotRevision = 0;
  let activeHit = $state.raw<ReadingMemoryHit | null>(null);
  let activeCaptures = $state<SourceCaptureView[]>([]);

  const recentQuery = $derived(isReadingMemoryRecentQuery(query));
  // Match MessageStore: blank queries and the short escaped-LIKE branch have no FTS rank.
  const relevanceAvailable = $derived(!review && Array.from(query.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "")).length >= 3);
  const sort = $derived(relevanceAvailable ? searchSort : "recent");
  const requestKey = $derived(JSON.stringify([query, filter, sort, scopedBook?.id, review]));
  const hits = $derived(result?.key === requestKey ? result.hits : []);
  const selectedHits = $derived(hits.filter(hit => selectedIds.has(hit.messageId)));
  const allSelected = $derived(hits.length > 0 && hits.length === selectedHits.length);
  const bookMap = $derived(new Map(books.map((b) => [b.id, b])));

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let requestRevision = 0;
  let shelfRequest: Promise<LibraryBook[]> | null = null;

  async function refresh(term: string, mode: ReadingMemoryFilter, order: ReadingMemorySort, editionId: string | undefined, key: string, revision: number) {
    const shelf = shelfRequest ??= listLibraryBooks();
    try {
      const [nextBooks, nextHits] = await Promise.all([shelf, getReadingMemoryClient().search(term, mode, order, editionId, 0, review)]);
      if (revision !== requestRevision) return;
      books = nextBooks;
      result = { key, hits: nextHits, more: nextHits.length === 200 };
      selectedIds = new Set(nextHits.filter(hit => selectedIds.has(hit.messageId)).map(hit => hit.messageId));
    } catch {
      if (revision !== requestRevision) return;
      shelfRequest = null;
      loadError = true;
    } finally {
      if (revision === requestRevision) loading = false;
    }
  }

  async function loadMore() {
    const previous = result;
    if (loading || !previous || previous.key !== requestKey) return;
    const revision = ++requestRevision;
    loading = true;
    try {
      const page = await getReadingMemoryClient().search(query, filter, sort, scopedBook?.id, previous.hits.length, review);
      if (revision !== requestRevision) return;
      result = { key: previous.key, hits: [...previous.hits, ...page], more: page.length === 200 };
    } catch {
      if (revision === requestRevision) copyStatus = "无法读取更多结果，请重试";
    } finally {
      if (revision === requestRevision) loading = false;
    }
  }

  function requestSearch(debounce = false) {
    clearTimeout(searchTimer);
    const revision = ++requestRevision;
    const term = review?.kind === "message" ? "" : query;
    const mode = filter;
    const order = sort;
    const editionId = scopedBook?.id;
    const key = requestKey;
    const run = () => void refresh(term, mode, order, editionId, key, revision);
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
      bookPickerOpen = false;
      closeEntry();
    };
  });

  onMount(() => registerBackHandler((source) => {
    if (!active || launchBlocked) return false;
    if (bookPickerOpen) {
      if (source === "escape") return false; // The dialog handles Escape.
      bookPickerOpen = false;
      return true;
    }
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

  function setBookScope(book: LibraryBook | null) {
    const changed = book?.id !== scopedBook?.id || book?.registration !== scopedBook?.registration;
    scopedBook = book;
    if (changed) {
      if (review?.kind === "message" || review?.kind === "related") {
        review = undefined;
        query = "";
      }
      reload();
    }
  }

  function handleSearchInput(value: string) {
    const link = /^atha:\/\/message\/([a-f0-9]{64})\/([a-f0-9]{32})$/iu.exec(value.trim());
    if (link) {
      scopedBook = null;
      filter = "all";
      review = { kind: "message", edition: link[1].toLowerCase(), id: link[2].toLowerCase() };
    } else if (review?.kind === "message" || (review?.kind === "related" && !value.trim())) {
      review = undefined;
    }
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
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
</script>

<main class="memory-shell" class:selecting aria-label="记忆">
  <header class="memory-header">
    <h1 class="visually-hidden">记忆</h1>
    <div class="find-bar">
      <div class="search-pill" class:search-open={searchOpen} class:has-query={!recentQuery}>
        {#if selecting}
          <MaterialButton kind="icon" variant="standard" class="search-toggle" type="button" aria-label={searchOpen ? "收起搜索" : "展开搜索"} aria-expanded={searchOpen} aria-controls={searchId} title={searchOpen ? "收起搜索" : "展开搜索"} bind:button={searchToggle} onclick={toggleSelectionSearch}>
            {#if searchOpen}<FluentIcon name="chevron-left" size={18} />{:else}<FluentIcon name="search" size={17} />{/if}
          </MaterialButton>
        {/if}
        <div class="search-field" id={searchId} inert={!searchOpen}>
          <MaterialTextField type="search" aria-label={filter === "source" ? "搜索原文" : "搜索笔记与回复"}
            placeholder={filter === "source" ? "搜索原文…" : "搜索记忆…"}
            value={query} bind:input={searchInput} oninput={(event) => handleSearchInput(event.currentTarget.value)} />
          {#if query}
            <MaterialButton kind="icon" variant="standard" class="clear-search" type="button" aria-label="清空搜索" onclick={() => { handleSearchInput(""); searchInput.focus({ preventScroll: true }); }}>
              <FluentIcon name="dismiss" size={14} />
            </MaterialButton>
          {/if}
        </div>
      </div>
      <div class="bar-controls">
        <MaterialButton kind="icon" variant="standard" class="view-toggle" type="button" data-view={compact ? "compact" : "detailed"} aria-label={compact ? "切换到详细视图" : "切换到简约视图"} title={compact ? "切换到详细视图" : "切换到简约视图"} onclick={() => (compact = !compact)}>
          {#if compact}<FluentIcon name="list" size={17} />{:else}<FluentIcon name="layout-row-two" size={17} />{/if}
        </MaterialButton>
        <MaterialButton variant={selecting ? "filled" : "tonal"} class={["select-trigger"].filter(Boolean).join(" ")} type="button" aria-label={selecting ? "退出选择" : "选择记忆"} title={selecting ? "完成选择" : "选择记忆"} bind:button={selectionToggle} onclick={() => setSelecting(!selecting)}>
          {#if selecting}完成{:else}<FluentIcon name="checkmark-square" size={18} />{/if}
        </MaterialButton>
      </div>
    </div>

    <div class="refine-bar">
      <div class="refine-filters">
        <div class="filters" role="group" aria-label="记忆筛选">
          {#each filters as [value, label] (value)}
            <MaterialButton variant={filter === value ? "tonal" : "text"} class="memory-filter" type="button" aria-pressed={filter === value}
              onclick={() => {
                if (filter === value) return;
                if (review?.kind === "message" || review?.kind === "related") {
                  if (review.kind === "message") query = "";
                  review = undefined;
                }
                filter = value;
                requestSearch();
              }}>{label}</MaterialButton>
          {/each}
        </div>
        <MemoryBookPicker bind:open={bookPickerOpen} {books} currentBook={scopedBook} onConfirm={setBookScope} />
      </div>
      <div class="sort-control">
        <SelectField label="记忆排序" value={sort} disabled={!relevanceAvailable}
          options={[{ value: "recent", label: "最近" }, { value: "relevance", label: "相关" }]}
          select={(next) => { searchSort = next; requestSearch(); }} />
      </div>
    </div>
    {#if selecting && !searchOpen}
      <div class="selection-scope">
        <MaterialButton variant="tonal" type="button" title="选择当前结果" disabled={loading || loadError || copying || !hits.length} onclick={() => {
            selectedIds = new Set(allSelected ? [] : hits.map(hit => hit.messageId));
            copyStatus = "";
          }}>{allSelected ? "取消全选" : "全选"}</MaterialButton>
        <span role="status" class="selection-count tabular">已选 {selectedHits.length} 条</span>
        <MaterialButton variant="tonal" class="copy-btn" type="button" onclick={copySelected} disabled={loading || loadError || copying || !selectedHits.length}>复制所选</MaterialButton>
      </div>
    {/if}
    {#if scopedBook}
      <p class="memory-book-scope" title={scopedBook.title}>书籍：{scopedBook.title}</p>
    {/if}
    <div role="status" class="copy-feedback" class:has-feedback={copyStatus}>{copyStatus}</div>
  </header>
  {#if jumpError}<p role="alert">{jumpError}</p>{/if}

  <section class="memory-hits" aria-label="记忆检索结果" aria-busy={loading}>
    <div class="section-head">
      <h2>{review ? reviewTitles[review.kind] : recentQuery ? "最近记忆片段" : filter === "source" ? "搜索原文" : "搜索笔记与回复"}</h2>
      <MaterialButton variant={review ? "tonal" : "text"} bind:button={reviewButton} aria-label="阅读回顾">回顾</MaterialButton>
      <AnchoredMenu anchor={reviewButton} label="阅读回顾" items={reviewOptions} select={selectReview} />
      {#if !loading && !loadError}
        <span class="section-count tabular">{hits.length} 条</span>
      {/if}
    </div>

    {#if review?.kind === "unanswered"}<p>含问号且还没有直接回复的笔记和消息。</p>
    {:else if review?.kind === "revisited"}<p>每条对话中最近一次回复或修订。</p>
    {:else if review?.kind === "related"}<p>按引文中的文字匹配，可在搜索框中修改关键词。</p>
    {/if}
    {#if loadError}
      <div class="empty-memory">
        <p role="status">暂时无法读取记忆。</p>
        <MaterialButton variant="tonal" type="button" onclick={reload}>重试</MaterialButton>
      </div>
    {:else if loading && result?.key !== requestKey}
      <div class="empty-memory">正在读取记忆…</div>
    {:else if hits.length === 0}
      <div class="empty-memory">
        <FluentIcon name="sparkle" size={24} />
        <p>{!review && recentQuery && filter === "all" && !scopedBook ? "还没有记忆。" : "没有符合条件的记忆。"}</p>
      </div>
    {:else}
      <div class="hits-stream" class:compact>
        {#each hits as hit (hit.messageId)}
          {@const snippet = hitSnippet(hit, query)}
          {#snippet summary()}
            <span class="hit-meta">
              <span class="hit-book">{hit.title}</span>
              {#if !compact}
                <time class="hit-time tabular" datetime={new Date(displayTime(hit)).toJSON() ?? undefined}>{formatTimestamp(displayTime(hit))}</time>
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
              {@const checkId = `${componentId}-hit-${hit.messageId}`}
              <div class="hit-entry hit-choice">
                <MaterialCheckbox id={checkId} checked={selectedIds.has(hit.messageId)}
                  label={`选择 ${hit.title}：${snippet}`} disabled={loading || copying}
                  change={() => toggleHit(hit.messageId)} />
                <label class="hit-copy" for={checkId}>{@render summary()}</label>
              </div>
            {:else}
              <button type="button" class="hit-entry hit-open" aria-haspopup="dialog"
                aria-label={`查看记忆：${hit.title}，${snippet}`}
                onclick={(event) => openEntry(hit, event.currentTarget)}>
                <span class="hit-copy">{@render summary()}</span>
                <FluentIcon name="chevron-right" class="hit-chevron" size={16} />
              </button>
            {/if}
          </article>
        {/each}
        {#if result?.more}
          <MaterialButton disabled={loading} onclick={loadMore}>加载更多记忆</MaterialButton>
        {/if}
      </div>
    {/if}
  </section>
</main>

<Overlay bind:open={entryOpen} label={showingSnapshot ? "原文历史快照" : activeHit?.title ?? "记忆详情"}
  size="large" initialFocus={() => entryTitle}
  canDismiss={() => { if (!showingSnapshot) return true; void returnFromSnapshot(); return false; }}
  closed={() => { closeEntry(); if (active) entryTrigger?.focus({ preventScroll: true }); }}>
      {#if activeHit}
        {@const hit = activeHit}
        <div class="entry-head">
          {#if showingSnapshot}
            <MaterialButton kind="icon" variant="standard" type="button" aria-label="返回条目详情" onclick={returnFromSnapshot}>
              <FluentIcon name="chevron-left" size={20} />
            </MaterialButton>
          {/if}
          <div class="entry-identity">
            <!-- svelte-ignore a11y_no_noninteractive_tabindex (focus the title on opening without adding a tab stop) -->
            <h2 class="entry-title" tabindex={-1} bind:this={entryTitle}>
              {showingSnapshot ? "原文历史快照" : hit.title}
            </h2>
            {#if showingSnapshot}
              <p class="entry-meta">{hit.title}</p>
            {:else}
              <p class="entry-meta">
                {#if hit.authors.length}<span>{hit.authors.join(" · ")}</span>{/if}
                <time class="tabular" datetime={new Date(displayTime(hit)).toJSON() ?? undefined}>{formatTimestamp(displayTime(hit))}</time>
              </p>
            {/if}
          </div>
          {#if !showingSnapshot}
            <MaterialButton kind="icon" aria-label="更多操作" bind:button={moreTrigger}>
              <FluentIcon name="more-horizontal" size={20} />
            </MaterialButton>
            <AnchoredMenu anchor={moreTrigger} label="更多操作" bind:open={moreOpen}
              items={[{ id: "snapshot", text: "历史快照", icon: fluentMarkup("history") },
                ...(bookMap.has(hit.editionId) ? [{ id: "timeline", text: "本书时间线" }] : []),
                { id: "related", text: "在其他书中找引文" }]}
              select={(id) => reviewEntry(hit, id)} />
            <MaterialButton kind="icon" aria-label="关闭条目详情" onclick={closeEntry}><FluentIcon name="dismiss" size={20} /></MaterialButton>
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
                      <span class="source-action">跳回原书 <FluentIcon name="arrow-up-right" size={15} /></span>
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
                <MaterialButton variant="tonal" type="button" onclick={() => void openSnapshot(hit)}>重试</MaterialButton>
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
</Overlay>

<style>
  .memory-shell {
    padding: 36px 40px 96px;
    max-width: 1480px;
    margin: 0 auto;
    min-height: 100vh;
  }

  .memory-header {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .selecting .memory-header {
    position: sticky;
    top: var(--app-safe-area-top);
    z-index: 25;
    background: var(--bg-canvas);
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

  .bar-controls, .find-bar, .selection-scope, .refine-bar, .refine-filters, .filters {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .bar-controls { margin-inline-start: auto; }
  .find-bar { min-height: 56px; }
  .refine-bar { min-height: 44px; }



  .search-pill {
    flex: 0 0 44px;
    min-width: 0;
    display: flex;
    align-items: center;
    min-height: 44px;
  }

  .search-pill.search-open { flex-grow: 1; }
  .search-field[inert] { display: none; }

  .search-field {
    flex: 1;
    display: flex;
    align-items: center;
    min-width: 0;
  }



  @media (prefers-reduced-motion: no-preference) {
    .search-pill { transition: flex-grow 180ms var(--ease-smooth), background-color 180ms var(--ease-smooth); }
  }

  .selection-scope {
    flex-wrap: wrap;
    white-space: nowrap;
  }

  .selection-count, .sort-control, .copy-feedback {
    color: var(--ink-secondary);
    font-size: 13px;
  }



  .refine-bar { flex-wrap: wrap; }
  .refine-filters, .filters { gap: 4px; }

  .memory-book-scope {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-secondary);
    font-size: 13px;
  }

  @media (max-width: 520px) {
    .sort-control > span { display: none; }
  }

  @media (max-width: 420px) {
    .bar-controls, .find-bar, .refine-bar { gap: 4px; }
    .filters { gap: 0; }
  }

  .filters :global(.memory-filter) {
    min-inline-size: 44px;
    min-block-size: 44px;
    padding-inline: 6px;
  }

  .sort-control { margin-inline-start: auto; inline-size: 76px; min-inline-size: 0; }
  .sort-control :global(.mtrl-text-field__input) { padding-inline: 8px 28px; }
  .sort-control :global(.mtrl-text-field__trailing-icon) { inset-inline-end: 4px; }

  @media (max-width: 420px) {
    .refine-bar, .refine-filters { gap: 0; }
  }

  .copy-feedback {
    margin-top: -6px;
  }
  .copy-feedback.has-feedback {
    margin-top: 0;
    padding-bottom: 6px;
  }

  .memory-hits { max-width: 900px; margin-top: 18px; }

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
  .hit-choice:has(:global(input:disabled)) { cursor: default; }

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


  .entry-head {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    padding: 18px 14px 10px 22px;
  }

  .entry-head :global(.mtrl-icon-button) {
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

    .hit-entry {
      padding: 12px 14px;
    }


    .entry-head { padding: 16px 10px 8px 16px; }
    .entry-body { padding: 10px 16px 20px; }
  }
  @media (max-width: 340px) {
    .memory-shell { padding-inline: 12px; }
  }
</style>
