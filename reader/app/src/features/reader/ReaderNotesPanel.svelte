<script lang="ts">
  import { Button, Searchbar, Segmented } from "framework7-svelte";
  import { onMount } from "svelte";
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

  let {
    engine,
    busy = false,
    onOpenConversation,
    onResumeDraft,
    onJump,
  }: {
    engine: ReaderEngine;
    busy?: boolean;
    onOpenConversation: (conversationId: string, highlightMessageId?: string | null) => void;
    onResumeDraft: (draft: SelectionDraft) => void;
    onJump: (move: () => Promise<unknown>) => Promise<void>;
  } = $props();

  const scopes = ["全部", "笔记", "划线", "回收站"] as const;
  type Scope = (typeof scopes)[number];

  let scope = $state<Scope>("全部");
  let query = $state("");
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

  let loadNotesRequest = 0;
  let loadTrashRequest = 0;

  const trimmedQuery = $derived(query.trim());
  const filteredNotes = $derived(
    scope === "笔记"
      ? notes.filter(note => note.kind === "text" || !!note.latestText)
      : scope === "划线"
        ? notes.filter(note => note.kind === "source-only" && !note.latestText)
        : notes,
  );

  function loadDrafts() {
    try {
      drafts = selectionDrafts(engine.getEditionId());
    } catch {
      drafts = [];
    }
  }

  function removeDraft(draft: NoteDraft) {
    if (!draft.source) return;
    try {
      discardDraft(draftKey(engine.getEditionId(), `source:${draft.source.anchor.canonicalLocator}`));
    } catch {
      // Ignore storage error
    }
    loadDrafts();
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

  export async function reload() {
    loadDrafts();
    await loadNotes(true);
    if (scope === "回收站") await loadTrash();
  }

  export async function exportMarkdown() {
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

  function jumpHit(hit: MessageSearchHit) {
    if (hit.target) {
      return onJump(() => engine.jumpToNote(hit as NotesHit));
    }
    return onJump(async () => {
      const conv = await getMessageClient().conversation(hit.conversationId);
      const locator = conv.messages[0]?.source?.canonicalLocator;
      return locator ? engine.jumpToLocator(locator) : false;
    });
  }

  function switchScope(next: Scope) {
    scope = next;
    if (next === "回收站") void loadTrash();
    else loadDrafts();
  }

  $effect(() => {
    const text = trimmedQuery;
    const isTrash = scope === "回收站";
    if (isTrash || !text) {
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

  onMount(() => {
    loadDrafts();
    void loadNotes(true);
    return () => {
      loadNotesRequest++;
      loadTrashRequest++;
      searchRequest++;
    };
  });
</script>

<div class="filters">
  <Segmented strong>
    {#each scopes as tab}
      <Button
        type="button"
        active={scope === tab}
        aria-pressed={scope === tab}
        onclick={() => switchScope(tab)}
      >{tab}</Button>
    {/each}
  </Segmented>
  {#if scope !== "回收站"}
    <Searchbar
      customSearch
      backdrop={false}
      disableButton={false}
      placeholder="搜索笔记、回复或原文"
      value={query}
      onInput={(event: Event) => query = (event.target as HTMLInputElement).value}
      onSearchbarClear={() => query = ""}
    />
  {/if}
</div>

<div class="notes-body">
  {#if scope === "回收站"}
    {#if trashError}<p class="error-text" role="alert">{trashError}</p>{/if}
    {#if loadingTrash && !trash.length}
      <p class="hint" role="status">正在读取回收站…</p>
    {:else}
      {#each trash as item (item.id)}
        <div class="note-row">
          <div class="note-main static">
            <div class="meta-line">
              <small>{item.root ? "对话" : "回复"}</small>
              <time>{formatNoteTime(item.deletedAt)}</time>
            </div>
            <span class="quote">{item.preview || "（无预览内容）"}</span>
          </div>
          <button
            type="button"
            class="row-action"
            disabled={restoringId !== null}
            onclick={() => restore(item)}
          >{restoringId === item.id ? "恢复中…" : "恢复"}</button>
        </div>
      {:else}
        <p class="hint">回收站为空</p>
      {/each}
    {/if}
  {:else if trimmedQuery}
    {#if searchStatus === "searching"}
      <p class="hint" role="status">正在搜索…</p>
    {:else if searchStatus === "error"}
      <p class="error-text" role="alert">搜索失败，请重试</p>
    {:else}
      {#each searchResults as hit (hit.messageId + (hit.target?.kind ?? ""))}
        <div class="note-row">
          <button
            type="button"
            class="note-main entry"
            disabled={busy}
            onclick={() => onOpenConversation(hit.conversationId, hit.messageId)}
          >
            <div class="meta-line">
              <small>{engine.getSectionLabel(hit.section)}</small>
              {#if hit.target}<time>{formatNoteTime(hit.target.updatedAt)}</time>{/if}
            </div>
            <span class="quote">{hit.selectedText}</span>
            {#if hit.text}<strong>{hit.text}</strong>{/if}
          </button>
          <button
            type="button"
            class="row-action"
            disabled={busy}
            onclick={() => jumpHit(hit)}
          >回原文</button>
        </div>
      {:else}
        <p class="hint">没有匹配的笔记或原文</p>
      {/each}
    {/if}
  {:else}
    {#if drafts.length}
      <section class="drafts" aria-label="未发送草稿">
        <h3>未发送草稿</h3>
        {#each drafts as draft (draft.savedAt + (draft.source?.anchor.canonicalLocator ?? ""))}
          <div class="note-row draft-row">
            <button
              type="button"
              class="note-main"
              onclick={() => draft.source && onResumeDraft(draft.source)}
            >
              <div class="meta-line">
                <small>草稿</small>
                <time>{formatNoteTime(draft.savedAt)}</time>
              </div>
              <span class="quote">{draft.source?.text ?? ""}</span>
              <strong>{draft.preview || draft.body}</strong>
            </button>
            <button
              type="button"
              class="row-action danger"
              onclick={() => removeDraft(draft)}
            >丢弃</button>
          </div>
        {/each}
      </section>
    {/if}

    {#if notesError}<p class="error-text" role="alert">{notesError}</p>{/if}

    {#each filteredNotes as note (note.messageId)}
      <div class="note-row">
        <button
          type="button"
          class="note-main entry"
          disabled={busy}
          onclick={() => onOpenConversation(note.conversationId)}
        >
          <div class="meta-line">
            <small>{engine.getSectionLabel(note.source.section)}</small>
            <time>{formatNoteTime(note.updatedAt)}</time>
          </div>
          <span class:quote={!!(note.text || note.latestText)}>{note.source.selectedText}</span>
          {#if note.text || note.latestText}
            <strong>{note.text || note.latestText}</strong>
          {/if}
        </button>
        <button
          type="button"
          class="row-action"
          disabled={busy}
          onclick={() => onJump(() => engine.jumpToLocator(note.source.canonicalLocator))}
        >跳回原文</button>
      </div>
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

<style>
  .filters {
    flex: none;
    padding: 0 16px 8px;
    --f7-searchbar-input-text-color: var(--ink);
    --f7-searchbar-bg-color: transparent;
    --f7-searchbar-input-bg-color: color-mix(in srgb, var(--ink) 7%, var(--surface));
  }
  .filters :global(.searchbar) { position: relative; margin-top: 8px; }
  .notes-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-bottom: calc(16px + var(--bottom));
  }
  .drafts {
    border-bottom: 1px solid var(--rule);
    background: color-mix(in srgb, var(--accent) 4%, transparent);
  }
  .drafts h3 {
    margin: 0;
    padding: 10px 20px 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--accent);
  }
  .note-row {
    display: flex;
    align-items: stretch;
    border-bottom: 1px solid var(--rule);
  }
  .note-main {
    flex: 1;
    min-width: 0;
    display: block;
    text-align: start;
    padding: 12px 10px 12px 20px;
    color: inherit;
    overflow-wrap: anywhere;
  }
  .note-main.static { cursor: default; }
  .meta-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
  }
  .meta-line small { color: var(--accent); font-size: 12px; }
  .meta-line time {
    flex: none;
    font-size: 11.5px;
    color: color-mix(in srgb, var(--ink) 56%, transparent);
    font-variant-numeric: tabular-nums;
  }
  .note-main span, .note-main strong { display: block; margin-block: 3px; font-size: 14.5px; line-height: 1.5; }
  .note-main .quote {
    border-inline-start: 2px solid var(--rule);
    padding-inline-start: 10px;
    font-size: 13.5px;
    opacity: 0.78;
  }
  .note-main strong {
    font-weight: 500;
    white-space: pre-wrap;
    display: -webkit-box;
    line-clamp: 3;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .row-action {
    flex: none;
    align-self: center;
    min-width: 56px;
    min-height: 44px;
    padding-inline: 12px;
    margin-inline-end: 6px;
    border-radius: 10px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--accent);
    white-space: nowrap;
  }
  .row-action.danger { color: #b43c2c; }
  :global(.reading-view.dark) .row-action.danger { color: #f08a7b; }
  .load-more {
    display: block;
    width: 100%;
    min-height: 48px;
    color: var(--accent);
    font-size: 14px;
  }
  .hint, .error-text { margin: 20px; font-size: 14px; }
  .error-text { color: #b43c2c; }
  :global(.reading-view.dark) .error-text { color: #f08a7b; }
</style>
