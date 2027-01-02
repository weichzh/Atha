<script lang="ts">
  import { Popover, Sheet } from "framework7-svelte";
  import { onMount, tick } from "svelte";
  import { Spring } from "svelte/motion";
  import { fade } from "svelte/transition";
  import Icon from "../../shared/components/Icon.svelte";
  import { getMessageClient } from "../../lib/data/message-adapter.ts";
  import { formatNoteTime } from "../../lib/data/note-composer.ts";
  import {
    discardDraft,
    draftKey,
    selectionDrafts,
    type NoteDraft,
    type SelectionDraft,
  } from "../../lib/data/note-drafts.ts";
  import { exportNotesMarkdown } from "../../lib/data/notes-markdown.ts";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import type { DeletedMessage, MessageSearchHit, NotesHit, RootMessageView } from "../../messages.ts";

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const haptic = () => window.AthaSystemBars?.postMessage("haptic:longPress");

  type ActionSheetPayload =
    | { kind: "note"; note: RootMessageView }
    | { kind: "search"; hit: MessageSearchHit };

  let {
    engine,
    busy = false,
    onClose,
    onOpenConversation,
    onResumeDraft,
    onJump,
  }: {
    engine: ReaderEngine;
    busy?: boolean;
    onClose: () => void;
    onOpenConversation: (conversationId: string, highlightMessageId?: string | null) => void;
    onResumeDraft: (draft: SelectionDraft) => void;
    onJump: (move: () => Promise<unknown>) => Promise<void>;
  } = $props();

  const scopes = ["全部", "笔记", "划线"] as const;
  type Scope = (typeof scopes)[number];

  let scope = $state<Scope>("全部");
  let trashView = $state(false);
  let menuOpen = $state(false);
  let menuBtnEl = $state<HTMLButtonElement | undefined>();
  let searchOpen = $state(false);
  let query = $state("");
  let searchInputEl: HTMLInputElement | undefined = $state();

  let tabEls = $state<Partial<Record<Scope, HTMLButtonElement>>>({});
  let indicatorReady = false;
  const indicatorX = new Spring(0, { stiffness: 0.24, damping: 0.8 });
  const indicatorW = new Spring(18, { stiffness: 0.24, damping: 0.8 });

  let notes = $state.raw<RootMessageView[]>([]);
  let more = $state(false);
  let loadingNotes = $state(false);
  let notesError = $state("");

  let searchResults = $state.raw<MessageSearchHit[]>([]);
  let searchStatus = $state<"idle" | "searching" | "done" | "error">("idle");
  let searchRequest = 0;

  let drafts = $state.raw<NoteDraft[]>([]);

  let trash = $state.raw<DeletedMessage[]>([]);
  let loadingTrash = $state(false);
  let trashError = $state("");
  let restoringId = $state<string | null>(null);

  let actionSheetOpen = $state(false);
  let actionSheetContent = $state.raw<ActionSheetPayload | null>(null);
  let draftSheetOpen = $state(false);
  let draftSheetContent = $state.raw<NoteDraft | null>(null);
  let trashConfirmOpen = $state(false);
  let trashConfirmContent = $state.raw<DeletedMessage | null>(null);
  let menuPopover: Popover | undefined = $state();
  let actionSheetRef: Sheet | undefined = $state();
  let draftSheetRef: Sheet | undefined = $state();
  let trashSheetRef: Sheet | undefined = $state();

  let loadNotesRequest = 0;
  let loadTrashRequest = 0;

  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let pressStart: { x: number; y: number; key: string } | null = null;
  let suppressClickKey: string | null = null;

  const trimmedQuery = $derived(query.trim());
  const filteredNotes = $derived(
    scope === "笔记"
      ? notes.filter(note => note.kind === "text" || !!note.latestText)
      : scope === "划线"
        ? notes.filter(note => note.kind === "source-only" && !note.latestText)
        : notes,
  );
  const groupedNotes = $derived.by(() => {
    const groups: { section: string; label: string; items: RootMessageView[] }[] = [];
    for (const note of filteredNotes) {
      const section = note.source.section;
      const last = groups.at(-1);
      if (last && last.section === section) last.items.push(note);
      else groups.push({ section, label: engine.getSectionLabel(section), items: [note] });
    }
    return groups;
  });

  function syncIndicator(active: Scope, instant = false) {
    const btn = tabEls[active];
    if (!btn) return;
    const width = 18;
    const x = btn.offsetLeft + (btn.offsetWidth - width) / 2;
    void indicatorX.set(x, { instant: instant || reducedMotion });
    void indicatorW.set(width, { instant: instant || reducedMotion });
  }

  $effect(() => {
    const current = scope;
    const visible = !trashView && !searchOpen;
    if (!visible) {
      indicatorReady = false;
      return;
    }
    void tick().then(() => {
      syncIndicator(current, !indicatorReady);
      indicatorReady = true;
    });
  });

  function openActionSheet(payload: ActionSheetPayload) {
    actionSheetContent = payload;
    actionSheetOpen = true;
  }

  function openDraftSheet(draft: NoteDraft) {
    draftSheetContent = draft;
    draftSheetOpen = true;
  }

  function openTrashConfirm(item: DeletedMessage) {
    trashConfirmContent = item;
    trashConfirmOpen = true;
  }

  function clearPress() {
    if (pressTimer !== null) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
    pressStart = null;
  }

  function onCardPointerDown(event: PointerEvent, key: string, onLongPress: () => void) {
    if (!event.isPrimary || event.button === 2) return;
    clearPress();
    pressStart = { x: event.clientX, y: event.clientY, key };
    pressTimer = setTimeout(() => {
      pressTimer = null;
      if (pressStart?.key === key) {
        suppressClickKey = key;
        pressStart = null;
        haptic();
        onLongPress();
      }
    }, 450);
  }

  function onCardPointerMove(event: PointerEvent) {
    if (!pressStart) return;
    if (Math.hypot(event.clientX - pressStart.x, event.clientY - pressStart.y) > 8) {
      clearPress();
    }
  }

  function onCardPointerEnd() {
    clearPress();
  }

  function handleCardClick(key: string, action: () => void) {
    if (suppressClickKey === key) {
      suppressClickKey = null;
      return;
    }
    action();
  }

  function handleCardKeydown(event: KeyboardEvent, action: () => void) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      action();
    }
  }

  function handleCardContextMenu(event: MouseEvent, onLongPress: () => void) {
    event.preventDefault();
    clearPress();
    haptic();
    onLongPress();
  }

  function loadDrafts() {
    try {
      drafts = selectionDrafts(engine.getEditionId());
    } catch {
      drafts = [];
    }
  }

  function removeDraft(draft: NoteDraft) {
    draftSheetOpen = false;
    if (!draft.source) return;
    try {
      discardDraft(draftKey(engine.getEditionId(), `source:${draft.source.anchor.canonicalLocator}`));
    } catch {
      // Ignore storage error
    }
    loadDrafts();
    engine.showToast("已丢弃草稿");
  }

  async function loadNotes(reset = false) {
    const request = ++loadNotesRequest;
    loadingNotes = true;
    notesError = "";
    const offset = reset ? 0 : notes.length;
    try {
      const items = await getMessageClient().roots(engine.getEditionId(), null, offset);
      if (request !== loadNotesRequest) return;
      notes = reset ? items : [...notes, ...items];
      more = items.length === 100;
    } catch {
      if (request !== loadNotesRequest) return;
      notesError = "无法读取笔记，请重试";
    } finally {
      if (request === loadNotesRequest) loadingNotes = false;
    }
  }

  async function loadTrash() {
    const request = ++loadTrashRequest;
    loadingTrash = true;
    trashError = "";
    try {
      const items = await getMessageClient().trash(engine.getEditionId());
      if (request !== loadTrashRequest) return;
      trash = items;
    } catch {
      if (request !== loadTrashRequest) return;
      trashError = "无法读取回收站，请重试";
    } finally {
      if (request === loadTrashRequest) loadingTrash = false;
    }
  }

  async function restore(item: DeletedMessage) {
    if (restoringId) return;
    trashConfirmOpen = false;
    restoringId = item.id;
    trashError = "";
    try {
      await getMessageClient().restoreDeleted(engine.getEditionId(), item);
      await Promise.all([loadTrash(), loadNotes(true)]);
      try {
        await engine.refreshMessages();
      } catch {
        // Non-fatal; highlight refreshes when reopening book
      }
      engine.showToast(item.root ? "已恢复对话" : "已恢复回复");
    } catch {
      trashError = item.root ? "恢复失败，请重试" : "请先恢复所属对话，再恢复这条回复";
    } finally {
      restoringId = null;
    }
  }

  async function deleteNoteFromSheet(note: RootMessageView) {
    actionSheetOpen = false;
    const removed = await engine.deleteRootNote(note.messageId);
    if (removed) await loadNotes(true);
  }

  async function copyText(text: string) {
    actionSheetOpen = false;
    try {
      const ok = await engine.copyText(text);
      engine.showToast(ok ? "已复制" : "无可复制内容");
    } catch {
      engine.showToast("复制失败，请重试");
    }
  }

  async function exportSingle(conversationId: string) {
    actionSheetOpen = false;
    try {
      const saved = await exportNotesMarkdown(
        getMessageClient(),
        engine.getEditionId(),
        conversationId,
        id => engine.getSectionLabel(id),
      );
      if (saved === true) engine.showToast("已导出 Markdown");
      else if (saved === null) engine.showToast("暂无可导出的笔记");
    } catch {
      engine.showToast("导出失败，请重试");
    }
  }

  export async function reload() {
    loadDrafts();
    await loadNotes(true);
    if (trashView) await loadTrash();
  }

  export async function exportMarkdown() {
    menuOpen = false;
    try {
      const saved = await exportNotesMarkdown(
        getMessageClient(),
        engine.getEditionId(),
        null,
        id => engine.getSectionLabel(id),
      );
      if (saved === true) engine.showToast("已导出本书笔记");
      else if (saved === null) engine.showToast("本书暂无可导出的笔记");
    } catch {
      engine.showToast("导出失败，请重试");
    }
  }

  export function back(): boolean {
    if (actionSheetOpen) { actionSheetOpen = false; return true; }
    if (draftSheetOpen) { draftSheetOpen = false; return true; }
    if (trashConfirmOpen) { trashConfirmOpen = false; return true; }
    if (menuOpen) { menuOpen = false; return true; }
    if (searchOpen) {
      searchOpen = false;
      query = "";
      return true;
    }
    if (trashView) {
      trashView = false;
      loadDrafts();
      return true;
    }
    return false;
  }

  function openSearch() {
    searchOpen = true;
    void tick().then(() => searchInputEl?.focus());
  }

  function closeSearch() {
    searchOpen = false;
    query = "";
  }

  function openTrash() {
    menuOpen = false;
    searchOpen = false;
    query = "";
    trashView = true;
    void loadTrash();
  }

  function jumpHit(hit: MessageSearchHit) {
    actionSheetOpen = false;
    actionSheetRef?.instance()?.close(false);
    if (hit.target) {
      return onJump(() => engine.jumpToNote(hit as NotesHit));
    }
    return onJump(async () => {
      const conv = await getMessageClient().conversation(hit.conversationId);
      const locator = conv.messages[0]?.source?.canonicalLocator;
      return locator ? engine.jumpToLocator(locator) : false;
    });
  }

  function jumpNote(note: RootMessageView) {
    actionSheetOpen = false;
    actionSheetRef?.instance()?.close(false);
    return onJump(() => engine.jumpToLocator(note.source.canonicalLocator));
  }

  $effect(() => {
    const text = trimmedQuery;
    if (trashView || !searchOpen || !text) {
      searchRequest++;
      searchStatus = "idle";
      searchResults = [];
      return;
    }
    const request = ++searchRequest;
    searchStatus = "searching";
    const timer = setTimeout(() => {
      void getMessageClient()
        .search(engine.getEditionId(), text, null, true)
        .then(hits => {
          if (request !== searchRequest) return;
          searchResults = hits;
          searchStatus = "done";
        })
        .catch(() => {
          if (request !== searchRequest) return;
          searchStatus = "error";
        });
    }, 250);
    return () => clearTimeout(timer);
  });

  function onSheetBackdropClick(event: MouseEvent) {
    if (!(event.target instanceof Element) || !event.target.classList.contains("sheet-backdrop")) return;
    if (trashConfirmOpen) trashConfirmOpen = false;
    else if (draftSheetOpen) draftSheetOpen = false;
    else if (actionSheetOpen) actionSheetOpen = false;
  }

  onMount(() => {
    loadDrafts();
    void loadNotes(true);
    const host = document.querySelector(".reading-view");
    host?.addEventListener("click", onSheetBackdropClick as EventListener);
    return () => {
      clearPress();
      loadNotesRequest++;
      loadTrashRequest++;
      searchRequest++;
      host?.removeEventListener("click", onSheetBackdropClick as EventListener);
    };
  });
</script>

<div class="notes-shell">
  <header class="notes-header">
    {#if trashView}
      <button type="button" class="icon-btn" aria-label="返回笔记" onclick={() => { trashView = false; loadDrafts(); }}>
        <Icon name="back" />
      </button>
      <h2>回收站</h2>
    {:else}
      <button type="button" class="icon-btn" aria-label="返回阅读" onclick={onClose}>
        <Icon name="back" />
      </button>
      <h2>{engine.bookTitle || "笔记"}</h2>
      <button
        bind:this={menuBtnEl}
        type="button"
        class="icon-btn"
        aria-label="笔记菜单"
        aria-expanded={menuOpen}
        onclick={() => menuOpen = !menuOpen}
      >
        <Icon name="more" />
      </button>
    {/if}
  </header>

  <div class="notes-sheet">
    {#if !trashView}
      <div class="tabs-bar">
        {#if searchOpen}
          <div class="search-inline" in:fade={{ duration: reducedMotion ? 0 : 140 }}>
            <Icon name="search" />
            <input
              bind:this={searchInputEl}
              type="search"
              aria-label="搜索笔记、回复或原文"
              placeholder="搜索笔记、回复或原文"
              bind:value={query}
            />
            <button type="button" class="clear-search" aria-label="关闭搜索" onclick={closeSearch}>
              <Icon name="clear" />
            </button>
          </div>
        {:else}
          <div class="tabs" role="group" aria-label="筛选笔记" in:fade={{ duration: reducedMotion ? 0 : 140 }}>
            {#each scopes as tab}
              <button
                bind:this={tabEls[tab]}
                type="button"
                class="tab"
                class:active={scope === tab}
                aria-pressed={scope === tab}
                onclick={() => { scope = tab; loadDrafts(); }}
              >
                {tab}
              </button>
            {/each}
            <span
              class="tab-indicator"
              aria-hidden="true"
              style:transform={`translateX(${indicatorX.current}px)`}
              style:width={`${indicatorW.current}px`}
            ></span>
          </div>
          <button type="button" class="search-circle" aria-label="搜索笔记" onclick={openSearch}>
            <Icon name="search" />
          </button>
        {/if}
      </div>
    {/if}

    <div class="notes-scroll">
      {#if trashView}
        {#if trashError}<p class="error-text" role="alert">{trashError}</p>{/if}
        {#if loadingTrash && !trash.length}
          <p class="hint" role="status">正在读取回收站…</p>
        {:else}
          {#each trash as item (item.id)}
            <div class="card-group">
              <div
                class="excerpt-card"
                role="button"
                tabindex="0"
                onclick={() => openTrashConfirm(item)}
                onkeydown={e => handleCardKeydown(e, () => openTrashConfirm(item))}
              >
                <div class="badge-line">
                  <span class="pill-badge">{item.root ? "对话" : "回复"}</span>
                </div>
                <p class="excerpt-quote">{item.preview || "（无预览内容）"}</p>
              </div>
              <time class="card-time">{formatNoteTime(item.deletedAt)}</time>
            </div>
          {:else}
            <p class="hint">回收站为空</p>
          {/each}
        {/if}
      {:else if searchOpen && trimmedQuery}
        {#if searchStatus === "searching"}
          <p class="hint" role="status">正在搜索…</p>
        {:else if searchStatus === "error"}
          <p class="error-text" role="alert">搜索失败，请重试</p>
        {:else}
          {#each searchResults as hit (hit.messageId + (hit.target?.kind ?? ""))}
            {@const key = `s:${hit.messageId}:${hit.target?.kind ?? ""}`}
            <div class="card-group">
              <div
                class="excerpt-card entry"
                role="button"
                tabindex="0"
                aria-disabled={busy}
                onpointerdown={e => onCardPointerDown(e, key, () => openActionSheet({ kind: "search", hit }))}
                onpointermove={onCardPointerMove}
                onpointerup={onCardPointerEnd}
                onpointercancel={onCardPointerEnd}
                onclick={() => handleCardClick(key, () => { if (!busy) onOpenConversation(hit.conversationId, hit.messageId); })}
                oncontextmenu={e => handleCardContextMenu(e, () => openActionSheet({ kind: "search", hit }))}
                onkeydown={e => handleCardKeydown(e, () => { if (!busy) onOpenConversation(hit.conversationId, hit.messageId); })}
              >
                <small class="card-chapter">{engine.getSectionLabel(hit.section)}</small>
                <p class="excerpt-quote">{hit.selectedText}</p>
                {#if hit.text}
                  <div class="excerpt-note">{hit.text}</div>
                {/if}
              </div>
              {#if hit.target}
                <time class="card-time">{formatNoteTime(hit.target.updatedAt)}</time>
              {/if}
            </div>
          {:else}
            <p class="hint">没有匹配的笔记或原文</p>
          {/each}
        {/if}
      {:else}
        {#if drafts.length}
          <section class="draft-section" aria-label="未发送草稿">
            <h3 class="chapter-heading">未发送草稿</h3>
            {#each drafts as draft (draft.savedAt + (draft.source?.anchor.canonicalLocator ?? ""))}
              {@const key = `d:${draft.source?.anchor.canonicalLocator ?? draft.savedAt}`}
              <div class="card-group">
                <div
                  class="excerpt-card draft-card"
                  role="button"
                  tabindex="0"
                  onpointerdown={e => onCardPointerDown(e, key, () => openDraftSheet(draft))}
                  onpointermove={onCardPointerMove}
                  onpointerup={onCardPointerEnd}
                  onpointercancel={onCardPointerEnd}
                  onclick={() => handleCardClick(key, () => { if (draft.source) onResumeDraft(draft.source); })}
                  oncontextmenu={e => handleCardContextMenu(e, () => openDraftSheet(draft))}
                  onkeydown={e => handleCardKeydown(e, () => { if (draft.source) onResumeDraft(draft.source); })}
                >
                  <div class="badge-line"><span class="pill-badge accent">草稿</span></div>
                  {#if draft.source?.text}
                    <p class="excerpt-quote">{draft.source.text}</p>
                  {/if}
                  <div class="excerpt-note">{draft.preview || draft.body}</div>
                </div>
                <time class="card-time">{formatNoteTime(draft.savedAt)}</time>
              </div>
            {/each}
          </section>
        {/if}

        {#if notesError}<p class="error-text" role="alert">{notesError}</p>{/if}

        {#each groupedNotes as group (group.section + ":" + group.items[0].messageId)}
          <section class="chapter-group">
            <h3 class="chapter-heading">{group.label}</h3>
            {#each group.items as note (note.messageId)}
              {@const key = `n:${note.messageId}`}
              <div class="card-group">
                <div
                  class="excerpt-card entry"
                  role="button"
                  tabindex="0"
                  aria-disabled={busy}
                  onpointerdown={e => onCardPointerDown(e, key, () => openActionSheet({ kind: "note", note }))}
                  onpointermove={onCardPointerMove}
                  onpointerup={onCardPointerEnd}
                  onpointercancel={onCardPointerEnd}
                  onclick={() => handleCardClick(key, () => { if (!busy) onOpenConversation(note.conversationId); })}
                  oncontextmenu={e => handleCardContextMenu(e, () => openActionSheet({ kind: "note", note }))}
                  onkeydown={e => handleCardKeydown(e, () => { if (!busy) onOpenConversation(note.conversationId); })}
                >
                  <p class="excerpt-quote">{note.source.selectedText}</p>
                  {#if note.text || note.latestText}
                    <div class="excerpt-note">{note.text || note.latestText}</div>
                  {/if}
                </div>
                <time class="card-time">{formatNoteTime(note.updatedAt)}</time>
              </div>
            {/each}
          </section>
        {:else}
          {#if !loadingNotes && !notesError}
            <p class="hint">
              {scope === "笔记" ? "本书暂无笔记" : scope === "划线" ? "本书暂无纯划线" : "本书暂无笔记和标注"}
            </p>
          {/if}
        {/each}

        {#if more}
          <button type="button" class="load-more" disabled={loadingNotes} onclick={() => loadNotes(false)}>
            {loadingNotes ? "正在读取…" : "加载更多"}
          </button>
        {/if}
      {/if}
    </div>
  </div>
  {#if menuOpen && !trashView}
    <button
      type="button"
      class="menu-dismiss"
      aria-label="关闭菜单"
      tabindex="-1"
      onclick={() => menuOpen = false}
    ></button>
  {/if}
</div>

<Popover
  bind:this={menuPopover}
  class="atha-popover"
  opened={menuOpen && !trashView}
  targetEl={menuBtnEl}
  containerEl=".reading-view"
  backdrop={false}
  closeByBackdropClick={false}
  closeByOutsideClick={false}
  animate={!reducedMotion}
  onPopoverClose={() => menuOpen = false}
>
  <div class="atha-popover-menu" role="menu" aria-label="笔记操作">
    <button type="button" role="menuitem" onclick={openTrash}>
      <Icon name="trash" />
      回收站
    </button>
    <button type="button" role="menuitem" onclick={exportMarkdown}>
      <Icon name="export" />
      导出 Markdown
    </button>
  </div>
</Popover>

<Sheet
  bind:this={actionSheetRef}
  class="atha-sheet"
  opened={actionSheetOpen}
  style="height:auto"
  containerEl=".reading-view"
  backdrop
  swipeToClose
  closeByBackdropClick={false}
  closeByOutsideClick={false}
  animate={!reducedMotion}
  onSheetClose={() => actionSheetOpen = false}
  onSheetClosed={() => { if (!actionSheetOpen) actionSheetContent = null; }}
>
  <div class="atha-sheet-body" role="dialog" aria-label="书摘操作">
    <div class="atha-sheet-handle" aria-hidden="true"></div>
    {#if actionSheetContent?.kind === "note"}
      {@const active = actionSheetContent.note}
      <p class="sheet-quote">{active.source.selectedText}</p>
      <div class="sheet-list">
        <button type="button" onclick={() => jumpNote(active)}>
          <Icon name="jump" />
          跳回原文
        </button>
        <button type="button" onclick={() => copyText(active.source.selectedText)}>
          <Icon name="copy" />
          复制原文
        </button>
        <button type="button" onclick={() => exportSingle(active.conversationId)}>
          <Icon name="export" />
          导出本条 Markdown
        </button>
        <button type="button" class="danger" onclick={() => deleteNoteFromSheet(active)}>
          <Icon name="trash" />
          删除
        </button>
      </div>
    {:else if actionSheetContent?.kind === "search"}
      {@const activeHit = actionSheetContent.hit}
      <p class="sheet-quote">{activeHit.selectedText}</p>
      <div class="sheet-list">
        <button type="button" onclick={() => jumpHit(activeHit)}>
          <Icon name="jump" />
          跳回原文
        </button>
        <button type="button" onclick={() => copyText(activeHit.selectedText)}>
          <Icon name="copy" />
          复制原文
        </button>
      </div>
    {/if}
  </div>
</Sheet>

<Sheet
  bind:this={draftSheetRef}
  class="atha-sheet"
  opened={draftSheetOpen}
  style="height:auto"
  containerEl=".reading-view"
  backdrop
  swipeToClose
  closeByBackdropClick={false}
  closeByOutsideClick={false}
  animate={!reducedMotion}
  onSheetClose={() => draftSheetOpen = false}
  onSheetClosed={() => { if (!draftSheetOpen) draftSheetContent = null; }}
>
  <div class="atha-sheet-body" role="dialog" aria-label="草稿操作">
    <div class="atha-sheet-handle" aria-hidden="true"></div>
    {#if draftSheetContent}
      {@const activeDraft = draftSheetContent}
      <p class="sheet-quote">{activeDraft.preview || activeDraft.body}</p>
      <div class="sheet-list">
        <button type="button" onclick={() => { draftSheetOpen = false; if (activeDraft.source) onResumeDraft(activeDraft.source); }}>
          <Icon name="edit" />
          继续编辑
        </button>
        <button type="button" class="danger" onclick={() => removeDraft(activeDraft)}>
          <Icon name="trash" />
          丢弃草稿
        </button>
      </div>
    {/if}
  </div>
</Sheet>

<Sheet
  bind:this={trashSheetRef}
  class="atha-sheet"
  opened={trashConfirmOpen}
  style="height:auto"
  containerEl=".reading-view"
  backdrop
  swipeToClose
  closeByBackdropClick={false}
  closeByOutsideClick={false}
  animate={!reducedMotion}
  onSheetClose={() => trashConfirmOpen = false}
  onSheetClosed={() => { if (!trashConfirmOpen) trashConfirmContent = null; }}
>
  <div class="atha-sheet-body" role="alertdialog" aria-label="恢复记录">
    <div class="atha-sheet-handle" aria-hidden="true"></div>
    {#if trashConfirmContent}
      {@const activeItem = trashConfirmContent}
      <h3>{activeItem.root ? "恢复这条对话？" : "恢复这条回复？"}</h3>
      <p class="sheet-desc">{activeItem.preview || "（无预览内容）"}</p>
      <div class="sheet-actions">
        <button type="button" class="sheet-btn primary" disabled={restoringId !== null} onclick={() => restore(activeItem)}>
          {restoringId === activeItem.id ? "恢复中…" : "确认恢复"}
        </button>
        <button type="button" class="sheet-btn" onclick={() => trashConfirmOpen = false}>取消</button>
      </div>
    {/if}
  </div>
</Sheet>

<style>
  .notes-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    background: color-mix(in srgb, var(--ink) 5%, var(--surface));
    color: var(--ink);
  }
  :global(.reading-view.dark) .notes-shell {
    background: color-mix(in srgb, #000 30%, var(--surface));
  }
  .menu-dismiss {
    position: fixed;
    inset: 0;
    z-index: 13400;
    background: transparent;
    border: 0;
    cursor: default;
  }
  .menu-dismiss:active { background: transparent; }
  .notes-header {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 52px;
    padding: 2px 6px;
  }
  .notes-header h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 17px;
    font-weight: 500;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .icon-btn {
    position: relative;
    overflow: hidden;
    flex: none;
    display: grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    border-radius: 22px;
    color: inherit;
    transition: transform 120ms ease;
  }
  .icon-btn:active { transform: scale(0.92); }
  .notes-sheet {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    border-radius: 20px 20px 0 0;
    background: var(--surface);
    box-shadow: 0 -2px 14px rgba(0, 0, 0, 0.06);
    overflow: hidden;
  }
  .tabs-bar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 52px;
    padding: 6px 14px 4px 18px;
    border-bottom: 1px solid color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .tabs {
    position: relative;
    display: flex;
    align-items: center;
    gap: 20px;
  }
  .tab {
    position: relative;
    min-height: 40px;
    padding-inline: 2px;
    font-size: 14.5px;
    font-weight: 500;
    color: color-mix(in srgb, var(--ink) 56%, transparent);
    transition: color 150ms ease;
  }
  .tab.active {
    color: var(--ink);
    font-weight: 600;
  }
  .tab-indicator {
    position: absolute;
    left: 0;
    bottom: 2px;
    height: 3px;
    border-radius: 2px;
    background: var(--accent);
    pointer-events: none;
  }
  .search-circle {
    position: relative;
    overflow: hidden;
    flex: none;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    min-height: 36px;
    border-radius: 18px;
    background: color-mix(in srgb, var(--ink) 7%, transparent);
    color: var(--ink);
    transition: transform 120ms ease;
  }
  .search-circle:active { transform: scale(0.92); }
  .search-circle :global(svg) { width: 18px; height: 18px; }
  .search-inline {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 0 6px 0 12px;
    border-radius: 19px;
    background: color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .search-inline :global(svg) { width: 18px; height: 18px; opacity: 0.6; flex: none; }
  .search-inline input {
    flex: 1;
    min-width: 0;
    height: 36px;
    border: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 14.5px;
  }
  .search-inline input:focus { outline: none; }
  .search-inline input::-webkit-search-cancel-button { display: none; }
  .clear-search {
    flex: none;
    display: grid;
    place-items: center;
    min-width: 32px;
    min-height: 32px;
    border-radius: 16px;
    color: color-mix(in srgb, var(--ink) 64%, transparent);
  }
  .notes-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px 16px calc(24px + var(--bottom));
  }
  .chapter-heading {
    margin: 14px 4px 10px;
    font-size: 16px;
    font-weight: 500;
    letter-spacing: 0.01em;
    color: color-mix(in srgb, var(--ink) 88%, transparent);
  }
  .card-group {
    margin-bottom: 14px;
  }
  .excerpt-card {
    position: relative;
    overflow: hidden;
    padding: 14px 16px;
    border-radius: 14px;
    background: var(--panel-surface);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05), inset 0 0 0 1px color-mix(in srgb, var(--ink) 7%, transparent);
    cursor: pointer;
    transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background 120ms ease;
    overflow-wrap: anywhere;
  }
  :global(.reading-view.dark) .excerpt-card {
    background: color-mix(in srgb, #fff 5%, var(--surface));
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);
  }
  .excerpt-card:active {
    transform: scale(0.985);
    background: color-mix(in srgb, var(--ink) 4%, var(--panel-surface));
  }
  .badge-line { margin-bottom: 6px; }
  .pill-badge {
    display: inline-block;
    padding: 1px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 500;
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    color: color-mix(in srgb, var(--ink) 72%, transparent);
  }
  .pill-badge.accent {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--accent);
  }
  .card-chapter {
    display: block;
    margin-bottom: 6px;
    font-size: 12px;
    color: var(--accent);
  }
  .excerpt-quote {
    margin: 0;
    font-size: 15px;
    line-height: 1.65;
    color: var(--ink);
    display: -webkit-box;
    line-clamp: 4;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .excerpt-note {
    margin-top: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--ink) 5%, transparent);
    font-size: 13.5px;
    line-height: 1.55;
    color: color-mix(in srgb, var(--ink) 74%, transparent);
    white-space: pre-wrap;
    display: -webkit-box;
    line-clamp: 4;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  :global(.reading-view.dark) .excerpt-note {
    background: rgba(255, 255, 255, 0.06);
  }
  .card-time {
    display: block;
    margin: 5px 4px 0;
    text-align: end;
    font-size: 11.5px;
    color: color-mix(in srgb, var(--ink) 48%, transparent);
    font-variant-numeric: tabular-nums;
  }
  .load-more {
    display: block;
    width: 100%;
    min-height: 48px;
    color: var(--accent);
    font-size: 14px;
  }
  .hint, .error-text {
    margin: 36px 16px;
    text-align: center;
    font-size: 14px;
    color: color-mix(in srgb, var(--ink) 56%, transparent);
  }
  .error-text { color: #b43c2c; }
  :global(.reading-view.dark) .error-text { color: #f08a7b; }
  .sheet-quote {
    margin: 0 4px 12px;
    font-size: 13.5px;
    line-height: 1.45;
    color: color-mix(in srgb, var(--ink) 64%, transparent);
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .sheet-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .sheet-list button {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 48px;
    padding-inline: 10px;
    border-radius: 12px;
    font-size: 15px;
    color: var(--ink);
    text-align: start;
  }
  .sheet-list button :global(svg) { width: 20px; height: 20px; opacity: 0.82; }
  .sheet-list button.danger { color: #b43c2c; }
  :global(.reading-view.dark) .sheet-list button.danger { color: #f08a7b; }
  h3 { margin: 0 4px 8px; font-size: 16.5px; font-weight: 600; }
  .sheet-desc {
    margin: 0 4px 16px;
    font-size: 14px;
    line-height: 1.5;
    color: color-mix(in srgb, var(--ink) 72%, transparent);
    display: -webkit-box;
    line-clamp: 3;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .sheet-actions { display: flex; flex-direction: column; gap: 6px; }
  .sheet-btn {
    min-height: 46px;
    border-radius: 12px;
    font-size: 15px;
    font-weight: 500;
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }
  .sheet-btn.primary { background: var(--accent); color: var(--surface); }
  @media (prefers-reduced-motion: reduce) {
    .excerpt-card, .icon-btn, .search-circle, .tab { transition: none; }
    .excerpt-card:active { transform: none; }
  }
</style>
