<script lang="ts">
  import FluentIcon from "./ui/FluentIcon.svelte";
  import { Dialog, DropdownMenu, Popover, Select } from "bits-ui";
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { fade, fly, scale } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import type {
    ConversationView,
    MessageSearchHit,
    MessageSearchTarget,
    MessageView,
    RevisionView,
    SourceCaptureView,
  } from "../../messages.ts";
  import { renderSafeMessageHtml } from "../data/message-doc.ts";
  import { registerBackHandler } from "../data/back-stack.ts";
  import { readerWorkspaceLayout } from "../data/reader-layout.ts";
  import { getMessageClient } from "../data/message-adapter.ts";
  import type { ReaderEngine } from "../engine/reader-engine.svelte.ts";
  import type { ComposerSubmitPayload, RootNoteItem } from "../types.ts";
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import MessageActionMenu from "./MessageActionMenu.svelte";
  import MessageComposer from "./MessageComposer.svelte";
  import SnapshotPreview from "./SnapshotPreview.svelte";

  interface Props {
    engine: ReaderEngine;
    mode: "closed" | "list" | "thread" | "reading-source";
    selectedRootId: string | null;
    pendingDraft: Awaited<ReturnType<ReaderEngine["captureSelectionDraft"]>>;
    viewportWidth: number;
    viewportHeight: number;
    focusThread: boolean;
    searchThread?: boolean;
    onSelectRoot: (rootId: string) => void;
    onBackToList: () => void;
    onClose: () => void;
    onJumpToSource: (canonicalLocator: string) => void;
    onToggleFocusThread: () => void;
    onCancelDraft: () => void;
  }

  let {
    engine,
    mode,
    selectedRootId,
    pendingDraft,
    viewportWidth,
    viewportHeight,
    focusThread,
    searchThread = $bindable(false),
    onSelectRoot,
    onBackToList,
    onClose,
    onJumpToSource,
    onToggleFocusThread,
    onCancelDraft,
  }: Props = $props();

  type NotesHit = MessageSearchHit & { target: MessageSearchTarget };
  type SearchResponse = { key: string; hits: NotesHit[] | null };
  const allChapters = ":all";
  let notesInput = $state("");
  let notesQuery = $state("");
  let composing = false;
  let chapterFilter = $state(allChapters);
  const editionId = $derived(engine.firstScreenReady ? engine.getEditionId() : "");
  const searchTerm = $derived(notesQuery.trim());
  const searchKey = $derived(JSON.stringify([editionId, chapterFilter, searchTerm]));
  let response = $state<SearchResponse>();
  let retrySearch = $state(0);
  let searchNotice = $state<{ key: string; text: string }>();
  const result = $derived(response?.key === searchKey ? response : undefined);
  const invalidQuery = $derived([...searchTerm].length > 256);
  let openingHit = $state<string>();
  let openRequest = 0;
  let focusedHit = $state<NotesHit>();
  let threadScope = $state<"current" | "chapter" | "book">("current");
  let threadSort = $state<"time" | "position">("time");

  let paneBEl = $state<HTMLElement | null>(null);
  let threadScrollEl = $state<HTMLDivElement | null>(null);
  const reducedMotion = new MediaQuery("(prefers-reduced-motion: reduce)");
  let savedListScrollTop = 0;
  let searchReturn: { queryKey: string; itemKey: string } | undefined;
  let searchScroll: { queryKey: string; top: number } | undefined;
  let searchInputEl = $state<HTMLInputElement>();

  // Thread interactive state
  let replyTarget = $state<{ id: string; preview: string; rootId: string } | null>(null);
  let referenceItems = $state<{ id: string; label: string }[]>([]);
  let editingTarget = $state<{ rootId: string; message: MessageView } | null>(null);

  // Action menu state
  let activeMenu = $state<{ message: MessageView; anchor: HTMLElement; rootId: string } | null>(null);
  const quoteActionsId = $props.id();
  const quoteMenuTriggerId = (rootId: string) => `${quoteActionsId}-source-${rootId}`;
  let quoteMenuRootId = $state<string | null>(null);

  // Modals: Snapshot, Revisions, Confirm Delete
  let snapshotOpen = $state(false);
  let snapshotRootId: string;
  let snapshotRequest = 0;
  let snapshotCaptures = $state<SourceCaptureView[] | null>([]);
  let snapshotLoading = $state(false);

  let revisionsOpen = $state(false);
  let revisionsList = $state<RevisionView[]>([]);
  let revisionsLoading = $state(false);

  let confirmDelete = $state<{
    open: boolean;
    message: MessageView | null;
    isRoot: boolean;
  }>({ open: false, message: null, isRoot: false });

  // Keep the list and conversation beside each other in every layout.
  const workspaceLayout = $derived(readerWorkspaceLayout(viewportWidth, viewportHeight));
  const isCompact = $derived(workspaceLayout === "compact");
  const isMediumLandscape = $derived(workspaceLayout === "split");
  const isWideLandscape = $derived(workspaceLayout === "three");
  let workspaceEl = $state<HTMLDivElement>();
  let listEl = $state<HTMLElement>();

  const viewingSource = $derived(mode === "reading-source");
  const showPaneB = $derived(mode === "list" || (mode === "thread" && !isCompact));
  // Keep the live editor and its draft in the same thread while reading the source.
  const showPaneC = $derived(mode === "thread" || viewingSource);

  $effect(() => {
    if (!snapshotOpen && !quoteMenuRootId) return;
    return registerBackHandler((source) => {
      if (source === "escape") return false; // Bits UI handles Escape on the topmost layer.
      if (snapshotOpen) snapshotOpen = false;
      else if (quoteMenuRootId) quoteMenuRootId = null;
      else return false;
      return true;
    });
  });

  // A conversation changes the list's slot. Move it visually without resizing
  // the reading frame every animation tick, including after the thread's outro.
  $effect(() => {
    const workspace = workspaceEl;
    const list = listEl;
    if (!workspace || !list || isCompact || reducedMotion.current) return;
    let left = list.offsetLeft;
    let motion: Animation | undefined;
    const observer = new ResizeObserver(() => {
      const next = list.offsetLeft;
      if (left === next) return;
      const displacement = Number.parseFloat(getComputedStyle(list).translate) || 0;
      motion?.cancel();
      motion = list.animate([{ translate: `${left + displacement - next}px` }, { translate: "0px" }], {
        duration: 220,
        easing: "cubic-bezier(0.2, 0.65, 0.3, 1)",
      });
      left = next;
    });
    observer.observe(workspace);
    return () => {
      observer.disconnect();
      motion?.cancel();
    };
  });

  // Sync active highlight in book whenever thread root changes
  $effect(() => {
    engine.setActiveRootHighlight(mode === "thread" ? selectedRootId : null);
  });

  // Restore the result row and scroll offset when returning to the same search.
  $effect(() => {
    const list = paneBEl;
    const key = searchKey;
    const saved = searchReturn?.queryKey === key ? searchReturn : undefined;
    const top = searchTerm
      ? (searchScroll?.queryKey === key ? searchScroll.top : 0)
      : savedListScrollTop;
    if (mode !== "list" || !list) return;
    void tick().then(() => {
      if (mode !== "list" || paneBEl !== list || key !== searchKey) return;
      list.scrollTop = top;
      if (saved && searchReturn === saved) {
        searchReturn = undefined;
        list.querySelector<HTMLButtonElement>(`[data-result-key="${CSS.escape(saved.itemKey)}"]`)
          ?.focus({ preventScroll: true });
      }
    });
  });

  $effect(() => {
    const key = searchKey;
    const text = searchTerm;
    const edition = editionId;
    const section = chapterFilter === allChapters ? null : chapterFilter;
    // A local edit, delete or source reselect refreshes this projection.
    if (!edition || !text || invalidQuery) return;
    void engine.conversations;
    void retrySearch;
    let current = true;
    const timer = setTimeout(async () => {
      let hits: NotesHit[] | null = null;
      try {
        hits = (await getMessageClient().search(edition, text, section, true))
          .filter((hit): hit is NotesHit => Boolean(hit.target));
      } catch {
        // Leave the current thread alone when the search read fails.
      }
      if (current && key === searchKey) response = { key, hits };
    }, 140);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  });

  $effect(() => {
    // Navigation, including native Back and a new draft, invalidates an in-flight open.
    void mode;
    void selectedRootId;
    void pendingDraft;
    void searchKey;
    openingHit = undefined;
    return () => { openRequest += 1; };
  });

  $effect(() => {
    searchThread = mode === "thread" && focusedHit?.target.rootMessageId === selectedRootId;
    if (mode === "list" || mode === "closed" ||
        (mode === "thread" && !searchThread)) focusedHit = undefined;
  });

  const chapterOptions = $derived.by(() => {
    const items: { value: string; label: string }[] = [{ value: allChapters, label: "全部章节" }];
    const seen = new Set<string>();
    for (const root of engine.roots) {
      const sec = rootSection(root);
      if (sec && !seen.has(sec)) {
        seen.add(sec);
        items.push({ value: sec, label: engine.getSectionLabel(sec) });
      }
    }
    return items;
  });

  const selectedChapterLabel = $derived(
    chapterFilter === allChapters ? "全部章节" : chapterLabel(chapterFilter),
  );

  function chapterLabel(section: string): string {
    return chapterOptions.find((o) => o.value === section)?.label ??
      engine.getSectionLabel(section);
  }

  function rootSection(root: RootNoteItem): string {
    try {
      return JSON.parse(root.sourceAnchor.canonicalLocator).start.section as string;
    } catch {
      return "";
    }
  }

  const filteredRoots = $derived(engine.roots
    .filter((r) => chapterFilter === allChapters || rootSection(r) === chapterFilter)
    .sort((a, b) => b.updatedAt - a.updatedAt));

  // A search can find a live conversation outside the bounded root list.
  const activeRootId = $derived(selectedRootId ?? filteredRoots[0]?.id ?? null);
  const activeConversation = $derived(activeRootId ? engine.conversations.find((c) => {
    const root = c.messages[0];
    return c.editionId === editionId && root?.id === activeRootId && !root.deleted && Boolean(root.source);
  }) ?? null : null);
  const missingSelectedThread = $derived(selectedRootId !== null && !activeConversation);
  const editingMessage = $derived(
    !pendingDraft && editingTarget?.rootId === activeRootId ? editingTarget?.message ?? null : null,
  );
  const activeReply = $derived(
    !pendingDraft && replyTarget?.rootId === activeRootId ? replyTarget : null,
  );
  let refreshingThread = $state(false);

  async function reloadSelectedThread() {
    const rootId = selectedRootId;
    refreshingThread = true;
    try {
      await engine.refreshMessages();
      if (selectedRootId === rootId && activeConversation) threadScope = "current";
    } catch {
      engine.showToast("笔记暂时无法读取");
    } finally {
      refreshingThread = false;
    }
  }

  const visibleConversations = $derived.by((): ConversationView[] => {
    if (pendingDraft || missingSelectedThread) return [];
    if (threadScope === "current") return activeConversation ? [activeConversation] : [];
    const list = engine.conversations.filter((conv) => {
      const root = conv.messages[0];
      if (!root || root.deleted || !root.source) return false;
      if (threadScope === "chapter") {
        return root.source.section === (activeConversation?.messages[0]?.source?.section ?? engine.currentSectionId);
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (threadSort === "position") {
        const sa = a.messages[0]?.source?.section ?? "";
        const sb = b.messages[0]?.source?.section ?? "";
        if (sa !== sb) return sa.localeCompare(sb);
        const oa = a.messages[0]?.source?.canonicalLocator ?? "";
        const ob = b.messages[0]?.source?.canonicalLocator ?? "";
        return oa.localeCompare(ob);
      }
      const ua = a.messages.at(-1)?.updatedAt ?? 0;
      const ub = b.messages.at(-1)?.updatedAt ?? 0;
      return ub - ua;
    });
  });

  function openRootFromList(rootId: string) {
    openRequest += 1;
    openingHit = undefined;
    if (!searchTerm && paneBEl) savedListScrollTop = paneBEl.scrollTop;
    focusedHit = undefined;
    threadScope = "current";
    replyTarget = null;
    editingTarget = null;
    onSelectRoot(rootId);
  }

  function setSearchQuery(text: string) {
    if (notesQuery === text) return;
    if (searchTerm === "" && paneBEl) savedListScrollTop = paneBEl.scrollTop;
    else if (paneBEl) paneBEl.scrollTop = 0;
    notesQuery = text;
    searchNotice = undefined;
    searchReturn = undefined;
    searchScroll = undefined;
    if (!text.trim() && paneBEl) {
      const list = paneBEl;
      void tick().then(() => {
        if (list === paneBEl && !searchTerm) list.scrollTop = savedListScrollTop;
      });
    }
  }

  function clearSearch() {
    notesInput = "";
    setSearchQuery("");
    searchInputEl?.focus({ preventScroll: true });
  }

  function handleSearchKeys(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    if (composing || event.isComposing || event.keyCode === 229) {
      event.stopPropagation();
      return;
    }
    if (event.key === "Enter") event.preventDefault();
    if (event.key === "Escape" && notesInput) {
      event.preventDefault();
      clearSearch();
    }
  }

  function hitKey(hit: NotesHit) {
    return `${hit.target.kind}:${hit.messageId}`;
  }

  function matchesTarget(conv: ConversationView | undefined, hit: NotesHit, edition: string): boolean {
    const root = conv?.messages[0];
    if (conv?.id !== hit.conversationId || conv.editionId !== edition ||
        root?.id !== hit.target.rootMessageId || root.deleted || root.source?.section !== hit.section) return false;
    if (hit.target.kind === "source") {
      return hit.messageId === root.id && root.source.id === hit.target.versionId;
    }
    const message = conv.messages.find((m) => m.id === hit.messageId);
    return message?.kind === "text" && !message.deleted && message.revisionId === hit.target.versionId;
  }

  async function openSearchHit(hit: NotesHit) {
    const request = ++openRequest;
    const key = searchKey;
    const edition = editionId;
    const oldMode = mode;
    const oldRoot = selectedRootId;
    const oldDraft = pendingDraft;
    const itemKey = hitKey(hit);
    const isCurrent = () => request === openRequest && mode === oldMode && selectedRootId === oldRoot &&
      pendingDraft === oldDraft && key === searchKey;
    const projected = () =>
      matchesTarget(engine.conversations.find((c) => c.id === hit.conversationId), hit, edition);
    openingHit = itemKey;
    searchNotice = undefined;
    try {
      const live = await getMessageClient().conversation(hit.conversationId);
      if (!isCurrent()) return;
      if (!matchesTarget(live, hit, edition)) {
        // Remove this version immediately; the fresh query may find its replacement.
        if (document.activeElement?.getAttribute("data-result-key") === itemKey) {
          searchInputEl?.focus({ preventScroll: true });
        }
        response = { key, hits: result?.hits?.filter((item) => hitKey(item) !== itemKey) ?? [] };
        searchNotice = { key, text: "这条结果已变更，请查看更新后的结果。" };
        retrySearch += 1;
        return;
      }
      if (!projected()) await engine.refreshMessages();
      if (!isCurrent()) return;
      if (!projected()) {
        searchNotice = { key, text: "暂时无法定位这条结果，请重试。" };
        return;
      }
      if (paneBEl) {
        searchReturn = { queryKey: key, itemKey };
        searchScroll = { queryKey: key, top: paneBEl.scrollTop };
      }
      if (hit.target.rootMessageId !== oldRoot || oldDraft) {
        editingTarget = null;
        replyTarget = null;
      }
      threadScope = "current";
      focusedHit = hit;
      onSelectRoot(hit.target.rootMessageId);
      await tick();
      if (mode !== "thread" || !threadScrollEl || focusedHit !== hit) return;
      const target = threadScrollEl.querySelector<HTMLElement>("[data-notes-match]");
      if (!target) return;
      const frame = threadScrollEl.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      const offset = Math.max(6, (frame.height - box.height) / 2);
      threadScrollEl.scrollTop += box.top - frame.top - offset;
      target.focus({ preventScroll: true });
    } catch {
      if (isCurrent()) searchNotice = { key, text: "暂时无法读取这条结果，请重试。" };
    } finally {
      if (isCurrent()) openingHit = undefined;
    }
  }

  function isFocusedTarget(kind: MessageSearchTarget["kind"], messageId: string, versionId: string) {
    return threadScope === "current" && focusedHit?.target.kind === kind &&
      focusedHit.messageId === messageId && focusedHit.target.versionId === versionId;
  }

  function matchExcerpt(hit: NotesHit, term: string) {
    const body = hit.target.kind === "source" ? hit.selectedText : hit.text;
    const literal = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(literal, "iu").exec(body);
    const simplify = (text: string) => text.replace(/\s+/gu, " ");
    const before = [...simplify(body.slice(0, match?.index ?? 0))];
    const marked = [...simplify(match?.[0] ?? "")];
    const after = [...simplify(body.slice((match?.index ?? 0) + (match?.[0].length ?? 0)))];
    const lead = 8;
    const tail = Math.max(18, 72 - marked.length - Math.min(lead, before.length));
    return {
      before: (before.length > lead ? "…" : "") + before.slice(-lead).join(""),
      match: marked.slice(0, 48).join("") + (marked.length > 48 ? "…" : ""),
      after: marked.length > 48 ? "" : after.slice(0, tail).join("") + (after.length > tail ? "…" : ""),
    };
  }

  function handleBackToB() {
    openRequest += 1;
    editingTarget = null;
    replyTarget = null;
    onBackToList();
  }

  async function handleComposerSubmit(payload: ComposerSubmitPayload): Promise<boolean> {
    const client = getMessageClient();
    const sourceDraft = pendingDraft;
    if (sourceDraft) {
      const id = await engine.createHighlightFromSelection(payload.text, payload.richText, sourceDraft);
      if (!id) return false;
      if (pendingDraft === sourceDraft) {
        threadScope = "current";
        editingTarget = null;
        replyTarget = null;
        referenceItems = [];
        onSelectRoot(id);
      }
      return true;
    }
    const edit = editingMessage;
    const targetRootId = activeRootId;
    const conversation = activeConversation;
    const scrollAtSubmit = threadScrollEl;
    if (!targetRootId || !conversation) return false;
    if (edit) {
      await client.revise(edit.id, edit.revisionId, payload.text, payload.richText);
      if (editingMessage === edit) editingTarget = null;
    } else {
      const reply = activeReply;
      const references = referenceItems;
      await client.reply({
        conversationId: conversation.id,
        replyToMessageId: reply?.id ?? targetRootId,
        text: payload.text,
        richText: payload.richText,
        referenceIds: references.map((ref) => ref.id),
      });
      if (replyTarget === reply) replyTarget = null;
      if (referenceItems === references) referenceItems = [];
    }
    try {
      await engine.refreshMessages();
      if (!edit) {
        await tick();
        if (mode === "thread" && !pendingDraft && threadScope === "current" &&
          activeRootId === targetRootId && scrollAtSubmit && threadScrollEl === scrollAtSubmit) {
          threadScrollEl.scrollTop = threadScrollEl.scrollHeight;
        }
      }
    } catch {
      // The write committed; retrying it after a projection error would duplicate the message.
      engine.showToast("已保存，重新打开笔记可查看");
    }
    return true;
  }

  // Reset on navigation, not when a refresh replaces the same projected messages.
  const threadViewKey = $derived(JSON.stringify([
    pendingDraft?.anchor.canonicalLocator ?? activeRootId,
    threadScope,
    threadScope === "current" ? null : threadSort,
  ]));
  $effect(() => {
    if (mode === "thread" && threadScrollEl && threadViewKey) threadScrollEl.scrollTop = 0;
  });

  function activateMessageThread(rootId: string) {
    if (rootId !== activeRootId || threadScope !== "current") openRootFromList(rootId);
  }

  async function openSnapshotForRoot(rootMessageId: string) {
    const request = ++snapshotRequest;
    snapshotRootId = rootMessageId;
    snapshotOpen = true;
    snapshotLoading = true;
    try {
      const captures = await getMessageClient().sourceCaptures(rootMessageId);
      if (snapshotOpen && request === snapshotRequest) snapshotCaptures = captures;
    } catch {
      if (snapshotOpen && request === snapshotRequest) snapshotCaptures = null;
    } finally {
      if (request === snapshotRequest) snapshotLoading = false;
    }
  }

  async function openRevisionsForMessage(messageId: string) {
    revisionsOpen = true;
    revisionsLoading = true;
    try {
      revisionsList = await getMessageClient().revisions(messageId);
    } finally {
      revisionsLoading = false;
    }
  }

  async function executeDeleteMessage() {
    if (!confirmDelete.message) return;
    if (confirmDelete.isRoot) {
      await engine.deleteRootNote(confirmDelete.message.id);
      if (isCompact || !engine.roots.length) {
        onBackToList();
      } else if (engine.roots[0]) {
        onSelectRoot(engine.roots[0].id);
      }
    } else {
      await getMessageClient().remove(confirmDelete.message.id, confirmDelete.message.revisionId);
      await engine.refreshMessages();
    }
  }

  async function handleExport(conversationId: string | null = null) {
    await getMessageClient().export(engine.getEditionId(), conversationId);
  }

  function formatTime(ms: number): string {
    return new Date(ms).toLocaleString("zh-CN", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  const messageDate = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric" });
  const messageClock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

  function timelineDay(ms: number): string | null {
    return Number.isNaN(new Date(ms).getTime()) ? null : messageDate.format(ms);
  }

  function findReplyTarget(conv: ConversationView, replyToId: string | null) {
    if (!replyToId || replyToId === conv.messages[0]?.id) return undefined;
    return conv.messages.find((message) => message.id === replyToId);
  }

  function focusReplyTarget(button: HTMLButtonElement, messageId: string) {
    const timeline = button.closest(".messages-timeline");
    const target = Array.from(timeline?.querySelectorAll<HTMLElement>("[data-thread-message]") ?? [])
      .find((node) => node.dataset.threadMessage === messageId);
    if (!target || !threadScrollEl) return;
    const frame = threadScrollEl.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    threadScrollEl.scrollTop += box.top - frame.top - Math.max(8, (frame.height - box.height) / 2);
    target.focus({ preventScroll: true });
  }

</script>

{#if mode !== "closed"}
  <div
    class="workspace-overlay"
    class:compact={isCompact}
    class:medium={isMediumLandscape}
    class:wide={isWideLandscape}
    hidden={viewingSource}
    bind:this={workspaceEl}
  >
    {#if showPaneB}
      <aside
        class="pane-b"
        class:glass-popover={isCompact}
        bind:this={listEl}
        aria-label="笔记列表"
        transition:fly={{ x: isCompact ? 0 : 14, y: isCompact ? 20 : 0, duration: reducedMotion.current ? 0 : 220, easing: cubicOut }}
      >
        <div class="pane-head">
          <div class="pane-title-group">
            <h2>笔记</h2>
            {#if !searchTerm}
              <span class="pane-count tabular">{filteredRoots.length}</span>
            {/if}
          </div>
          <div class="pane-actions">
            <Popover.Root>
              <Popover.Trigger class="icon-btn" aria-label="导出笔记">
                <FluentIcon name="arrow-download" size={16} />
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content sideOffset={8} align="end" class="glass-popover export-popover">
                  <button type="button" class="menu-item" onclick={() => handleExport(null)}>
                    <FluentIcon name="arrow-download" size={14} />
                    <span>导出全书笔记</span>
                  </button>
                  {#if activeConversation}
                    <button
                      type="button"
                      class="menu-item"
                      onclick={() => handleExport(activeConversation.id)}
                    >
                      <FluentIcon name="comment" size={14} />
                      <span>导出当前对话</span>
                    </button>
                  {/if}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <button type="button" class="icon-btn" aria-label="关闭笔记工作区" onclick={onClose}>
              <FluentIcon name="dismiss" size={17} />
            </button>
          </div>
        </div>

        <div class="pane-b-controls">
          <div class="well-input pane-search">
            <FluentIcon name="search" size={14} class="search-icon" />
            <input
              type="search"
              aria-label="搜索笔记"
              placeholder="搜笔记、回复和原文"
              bind:this={searchInputEl}
              value={notesInput}
              oninput={(event) => {
                notesInput = event.currentTarget.value;
                if (!composing && !(event instanceof InputEvent && event.isComposing)) setSearchQuery(notesInput);
              }}
              oncompositionstart={() => { composing = true; }}
              oncompositionend={(event) => {
                composing = false;
                notesInput = event.currentTarget.value;
                setSearchQuery(notesInput);
              }}
              onkeydown={handleSearchKeys}
            />
            {#if notesInput}
              <button type="button" class="clear-search" aria-label="清空搜索" onclick={clearSearch}>
                <FluentIcon name="dismiss" size={15} />
              </button>
            {/if}
          </div>

          <Select.Root
            type="single"
            value={chapterFilter}
            onValueChange={(v) => {
              if (!v || v === chapterFilter) return;
              if (paneBEl) paneBEl.scrollTop = 0;
              if (!searchTerm) savedListScrollTop = 0;
              chapterFilter = v;
              searchReturn = undefined;
              searchScroll = undefined;
              searchNotice = undefined;
            }}
            items={chapterOptions}
          >
            <Select.Trigger class="pill-btn chapter-select-trigger" aria-label="按章节筛选">
              <span>{selectedChapterLabel}</span>
              <FluentIcon name="chevron-down" size={14} />
            </Select.Trigger>
            <Select.Portal>
              <Select.Content sideOffset={6} class="glass-popover notes-chapter-menu">
                <Select.Viewport>
                  {#each chapterOptions as opt (opt.value)}
                    <Select.Item value={opt.value} label={opt.label} class="select-item">
                      {#snippet children({ selected })}
                        <span>{opt.label}</span>
                        {#if selected}
                          <FluentIcon name="checkmark" size={14} />
                        {/if}
                      {/snippet}
                    </Select.Item>
                  {/each}
                </Select.Viewport>
              </Select.Content>
            </Select.Portal>
          </Select.Root>
        </div>

        <div
          class="pane-b-list"
          class:search-list={Boolean(searchTerm)}
          bind:this={paneBEl}
          onscroll={(event) => {
            if (searchTerm) searchScroll = { queryKey: searchKey, top: event.currentTarget.scrollTop };
          }}
        >
          {#if searchTerm}
            {#if searchNotice?.key === searchKey}
              <p class="search-notice" role="status">{searchNotice.text}</p>
            {/if}
            {#if invalidQuery}
              <p class="pane-empty" role="status">请输入不超过 256 个字符。</p>
            {:else if !result}
              <p class="pane-empty" role="status">正在搜索…</p>
            {:else if !result.hits}
              <div class="pane-empty">
                <p role="status">暂时无法搜索笔记。</p>
                <button class="pill-btn" type="button" onclick={() => { response = undefined; retrySearch += 1; }}>
                  重试
                </button>
              </div>
            {:else if result.hits.length === 0}
              <div class="pane-empty" role="status">
                <p>没有找到「{searchTerm}」</p>
                <span>{chapterFilter === allChapters ? "试试其他关键词。" : "试试其他关键词，或选择全部章节。"}</span>
              </div>
            {:else}
              <p class="search-summary" role="status">
                {result.hits.length === 200 ? "显示前 200 条结果" : `${result.hits.length} 条结果`}
              </p>
              {#each result.hits as hit (hitKey(hit))}
                {@const excerpt = matchExcerpt(hit, searchTerm)}
                {@const label = chapterLabel(hit.section)}
                <button
                  type="button"
                  class="search-result"
                  data-result-key={hitKey(hit)}
                  aria-current={mode === "thread" && focusedHit && hitKey(focusedHit) === hitKey(hit) &&
                    focusedHit.target.versionId === hit.target.versionId ? "true" : undefined}
                  aria-busy={openingHit === hitKey(hit)}
                  onclick={() => void openSearchHit(hit)}
                >
                  <span class="result-meta">
                    <span>{hit.target.kind === "source" ? "原文" : hit.messageId === hit.target.rootMessageId ? "笔记" : "回复"}</span>
                    <span class="result-chapter" title={label}>{label}</span>
                    {#if openingHit === hitKey(hit)}
                      <span class="result-state">正在定位…</span>
                    {:else}
                      <time class="tabular" datetime={new Date(hit.target.updatedAt).toISOString()}>
                        {formatTime(hit.target.updatedAt)}
                      </time>
                    {/if}
                  </span>
                  <span class="result-excerpt">
                    {excerpt.before}{#if excerpt.match}<mark>{excerpt.match}</mark>{/if}{excerpt.after}
                  </span>
                </button>
              {/each}
            {/if}
          {:else if filteredRoots.length === 0}
            <div class="pane-empty">
              <p>还没有笔记或标注。</p>
              <span>选中正文任意句子即可开始标注与对话。</span>
            </div>
          {:else}
            {#each filteredRoots as root (root.id)}
              {@const active = mode === "thread" && activeRootId === root.id}
              <button
                type="button"
                class="note-index-row"
                class:active
                onclick={() => openRootFromList(root.id)}
              >
                <div class="row-quote">
                  <span class="row-bar" class:note-type={root.type === "note"} aria-hidden="true"></span>
                  <p>{root.sourceAnchor.selectedText}</p>
                </div>
                {#if root.latestText || root.note}
                  <div class="row-latest">{root.latestText || root.note}</div>
                {:else}
                  <div class="row-latest empty">还没有回应</div>
                {/if}
                <div class="row-foot tabular">
                  <span>{root.type === "note" ? "对话" : "标注"}</span>
                  <span>{formatTime(root.updatedAt)}</span>
                </div>
              </button>
            {/each}
          {/if}
        </div>
      </aside>
    {/if}

    {#if showPaneC}
      <section
        id="message-conversation"
        class="pane-c"
        class:glass-popover={isCompact}
        aria-label="当前消息线程"
        transition:fly={{ x: isCompact ? 0 : 18, y: isCompact ? 20 : 0, duration: reducedMotion.current ? 0 : 240, easing: cubicOut }}
      >
        <div class="pane-head">
          <div class="pane-title-group">
            <button
              type="button"
              class="icon-btn"
              aria-label={isCompact ? "返回笔记列表" : "收起对话线程"}
              onclick={handleBackToB}
            >
              <FluentIcon name="arrow-left" size={17} />
            </button>
            <h2>对话</h2>
          </div>

          <div class="pane-actions">
            {#if isWideLandscape}
              <button
                type="button"
                class="pill-btn focus-toggle"
                class:active={focusThread}
                aria-pressed={focusThread}
                onclick={onToggleFocusThread}
              >
                <FluentIcon name="layout-column-two" size={14} />
                <span>{focusThread ? "退出专注" : "专注对话"}</span>
              </button>
            {/if}
            <button type="button" class="icon-btn" aria-label="关闭笔记工作区" onclick={onClose}>
              <FluentIcon name="dismiss" size={17} />
            </button>
          </div>
        </div>

        {#if !pendingDraft}
          <div class="scope-bar">
            <div class="scope-pills" role="tablist" aria-label="对话范围">
              {#each [
                { value: "current", label: "当前" },
                { value: "chapter", label: "本章" },
                { value: "book", label: "本书" },
              ] as opt (opt.value)}
                <button
                  type="button"
                  role="tab"
                  aria-selected={threadScope === opt.value}
                  class="scope-pill"
                  class:active={threadScope === opt.value}
                  onclick={() => (threadScope = opt.value as typeof threadScope)}
                >
                  {opt.label}
                </button>
              {/each}
            </div>

            {#if threadScope !== "current"}
              <button
                type="button"
                class="sort-pill"
                onclick={() => (threadSort = threadSort === "time" ? "position" : "time")}
              >
                排序：{threadSort === "time" ? "时间" : "位置"}
              </button>
            {/if}
          </div>
        {/if}

        <div class="thread-scroll" bind:this={threadScrollEl}>
          {#if pendingDraft}
            <div class="editorial-quote-box">
              <div class="quote-head">
                <span class="quote-badge">新建对话 · 原文</span>
                <button type="button" class="clear-draft-link" onclick={onCancelDraft}>放弃草稿</button>
              </div>
              <blockquote class="source-quote">
                <p>{pendingDraft.text}</p>
              </blockquote>
            </div>
          {:else if missingSelectedThread}
            <div class="thread-empty-hint">
              <p role="status">这条对话暂时无法读取。</p>
              <button type="button" class="pill-btn" disabled={refreshingThread} onclick={reloadSelectedThread}>
                {refreshingThread ? "正在读取…" : "重新读取"}
              </button>
            </div>
          {:else if visibleConversations.length === 0}
            <div class="thread-empty-hint">选择一条摘录，围绕原文展开对话。</div>
          {:else}
            {#each visibleConversations as conv (conv.id)}
              {@const rootMsg = conv.messages[0]}
              {@const textMessages = conv.messages.filter((m) => !m.deleted && m.kind !== "source-only")}
              {#if rootMsg?.source}
                {@const source = rootMsg.source}
                <div class="conversation-block">
                  <div
                    class="editorial-quote-box saved-quote"
                    data-notes-match={isFocusedTarget("source", rootMsg.id, source.id) || undefined}
                    tabindex="-1"
                  >
                    <span class="quote-badge">原文</span>
                    <blockquote class="source-quote">
                      <p>
                        <button
                          type="button"
                          class="quote-jump"
                          aria-label={`跳回原文：${source.selectedText}`}
                          title="跳回原文"
                          onclick={() => onJumpToSource(source.canonicalLocator)}
                        >
                          <span>{source.selectedText}</span>
                          <FluentIcon name="arrow-up-right" size={16} />
                        </button>
                      </p>
                    </blockquote>
                    <DropdownMenu.Root
                      open={quoteMenuRootId === rootMsg.id}
                      onOpenChange={(open) => {
                        if (open) quoteMenuRootId = rootMsg.id;
                        else if (quoteMenuRootId === rootMsg.id) quoteMenuRootId = null;
                      }}
                    >
                      <DropdownMenu.Trigger
                        id={quoteMenuTriggerId(rootMsg.id)}
                        class="quote-more"
                        aria-label="更多原文操作"
                      >
                        <FluentIcon name="more-horizontal" size={18} />
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content
                          aria-label="更多原文操作"
                          class="quote-menu"
                          align="end"
                          sideOffset={4}
                          onCloseAutoFocus={(event) => { if (snapshotOpen) event.preventDefault(); }}
                        >
                          <DropdownMenu.Item class="quote-menu-item" onSelect={() => void openSnapshotForRoot(rootMsg.id)}>
                            <FluentIcon name="history" size={16} />
                            历史快照
                          </DropdownMenu.Item>
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                  </div>

                  {#if textMessages.length === 0}
                    <div class="highlight-only-invite">
                      还没有回应
                    </div>
                  {:else}
                    <div class="messages-timeline">
                      {#each textMessages as msg, index (msg.id)}
                        {@const parent = findReplyTarget(conv, msg.replyToMessageId)}
                        {@const day = timelineDay(msg.createdAt)}
                        {#if day && (index === 0 || day !== timelineDay(textMessages[index - 1].createdAt))}
                          <div class="message-day">{day}</div>
                        {/if}
                        <article
                          class="message-node"
                          data-thread-message={msg.id}
                          data-notes-match={isFocusedTarget("message", msg.id, msg.revisionId) || undefined}
                          tabindex="-1"
                        >
                          <div class="message-bubble">
                            {#if parent}
                              {#if !parent.deleted && parent.kind === "text"}
                                <button
                                  type="button"
                                  class="provenance-chip reply-jump"
                                  title="跳到被回复的消息"
                                  onclick={(event) => focusReplyTarget(event.currentTarget, parent.id)}
                                >
                                  <FluentIcon name="arrow-reply" size={14} />
                                  <span>回复：{parent.text}</span>
                                </button>
                              {:else if parent.deleted}
                                <div class="provenance-chip">回复：原消息已删除</div>
                              {/if}
                            {/if}
                            {#each msg.referencePreviews as ref (ref.id)}
                              <div class="provenance-chip">
                                引用：{ref.deleted ? "已删除消息" : ref.text}
                              </div>
                            {/each}
                            <div class="msg-content atha-tiptap-body">
                              {@html renderSafeMessageHtml(msg.contentJson, msg.text)}
                            </div>
                            <div class="msg-meta tabular">
                              {#if msg.updatedAt > msg.createdAt}
                                <span title={formatTime(msg.updatedAt)}>已编辑 ·</span>
                              {/if}
                              {#if day}
                                <time datetime={new Date(msg.createdAt).toISOString()} title={formatTime(msg.createdAt)}>
                                  {messageClock.format(msg.createdAt)}
                                </time>
                              {:else}
                                时间未知
                              {/if}
                            </div>
                          </div>
                          <button
                            type="button"
                            class="msg-more-btn"
                            aria-label="消息操作"
                            aria-haspopup="menu"
                            onclick={(e) => (activeMenu = { message: msg, anchor: e.currentTarget, rootId: rootMsg.id })}
                          >
                            <FluentIcon name="more-horizontal" size={16} />
                          </button>
                        </article>
                      {/each}
                    </div>
                  {/if}
                </div>
              {/if}
            {/each}
          {/if}
        </div>

        {#if pendingDraft || activeConversation}
          <div class="composer-dock">
            <MessageComposer
              draftKey={pendingDraft?.anchor.canonicalLocator ?? editingMessage?.id ?? activeRootId ?? ""}
              sealDraftOnSubmit={Boolean(pendingDraft || editingMessage)}
              initialText={editingMessage?.text ?? ""}
              initialContentJson={editingMessage?.contentJson ?? ""}
              editingLabel={editingMessage ? editingMessage.text.slice(0, 18) : null}
              replyChipLabel={editingMessage ? null : activeReply?.preview ?? null}
              referenceChipLabels={pendingDraft || editingMessage ? [] : referenceItems}
              submitLabel={editingMessage ? "保存修订" : pendingDraft ? "创建对话" : "发送"}
              onClearReply={() => (replyTarget = null)}
              onRemoveReference={(id) => (referenceItems = referenceItems.filter((r) => r.id !== id))}
              onCancelEdit={() => (editingTarget = null)}
              onSubmit={handleComposerSubmit}
            />
          </div>
        {/if}
      </section>
    {/if}
  </div>
{/if}

{#if activeMenu}
  {@const menuState = activeMenu}
  <MessageActionMenu
    anchorEl={menuState.anchor}
    canEdit={menuState.message.kind === "text"}
    onReply={() => {
      activateMessageThread(menuState.rootId);
      editingTarget = null;
      replyTarget = {
        id: menuState.message.id,
        rootId: menuState.rootId,
        preview: menuState.message.text.slice(0, 20) || "原文",
      };
    }}
    onReference={() => {
      if (!referenceItems.some((r) => r.id === menuState.message.id)) {
        referenceItems = [
          ...referenceItems,
          { id: menuState.message.id, label: menuState.message.text.slice(0, 18) || "消息" },
        ];
      }
    }}
    onEdit={() => {
      activateMessageThread(menuState.rootId);
      editingTarget = { rootId: menuState.rootId, message: menuState.message };
    }}
    onRevisions={() => void openRevisionsForMessage(menuState.message.id)}
    onDelete={() => {
      confirmDelete = {
        open: true,
        message: menuState.message,
        isRoot: menuState.message.id === menuState.rootId,
      };
    }}
    onClose={() => (activeMenu = null)}
  />
{/if}

<ConfirmDialog
  bind:open={confirmDelete.open}
  title={confirmDelete.isRoot ? "删除这段标注与对话？" : "删除这条消息？"}
  description={confirmDelete.isRoot
    ? "将隐藏此段原文高亮及整条对话线程（数据以墓碑形式保留快照完整性）。"
    : "删除后此消息将不再显示在默认阅读对话流中。"}
  confirmLabel="确认删除"
  destructive
  onConfirm={executeDeleteMessage}
/>

<Dialog.Root bind:open={snapshotOpen}>
  <Dialog.Portal>
    <Dialog.Overlay forceMount>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div {...props} class="atha-dialog-overlay" transition:fade={{ duration: 150 }}></div>
        {/if}
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content forceMount onCloseAutoFocus={(event) => {
      event.preventDefault();
      if (!snapshotOpen) document.getElementById(quoteMenuTriggerId(snapshotRootId))?.focus({ preventScroll: true });
    }}>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div
            {...props}
            class="atha-dialog-content wide modal-centered"
            transition:scale={{ start: 0.96, duration: 180, easing: cubicOut }}
          >
            <div class="modal-head">
              <div>
                <Dialog.Title class="dialog-heading">原文历史快照</Dialog.Title>
                <Dialog.Description class="dialog-sub">
                  冻结创建时刻的 HTML、CSS 与呈现参数，在隔离 Shadow Root 中只读呈现。
                </Dialog.Description>
              </div>
              <button type="button" class="icon-btn" aria-label="关闭" onclick={() => (snapshotOpen = false)}>
                <FluentIcon name="dismiss" size={18} />
              </button>
            </div>
            {#if snapshotLoading}
              <div class="modal-empty">正在读取快照…</div>
            {:else if !snapshotCaptures}
              <p class="modal-empty" role="status">未能读取原文快照。</p>
            {:else if snapshotCaptures.length === 0}
              <div class="modal-empty">暂无已捕获快照。</div>
            {:else}
              <div class="modal-stack">
                {#each snapshotCaptures as cap (cap.source.id)}
                  <SnapshotPreview capture={cap} resourceClient={getMessageClient()} />
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<Dialog.Root bind:open={revisionsOpen}>
  <Dialog.Portal>
    <Dialog.Overlay forceMount>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div {...props} class="atha-dialog-overlay" transition:fade={{ duration: 150 }}></div>
        {/if}
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content forceMount>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div
            {...props}
            class="atha-dialog-content modal-centered"
            transition:scale={{ start: 0.96, duration: 180, easing: cubicOut }}
          >
            <div class="modal-head">
              <Dialog.Title class="dialog-heading">消息修订历史</Dialog.Title>
              <button type="button" class="icon-btn" aria-label="关闭" onclick={() => (revisionsOpen = false)}>
                <FluentIcon name="dismiss" size={18} />
              </button>
            </div>
            {#if revisionsLoading}
              <div class="modal-empty">正在读取修订历史…</div>
            {:else}
              <div class="modal-stack">
                {#each revisionsList as rev (rev.id)}
                  <div class="rev-item">
                    <div class="rev-time tabular">{formatTime(rev.createdAt)}</div>
                    <div class="rev-text">{rev.text || "（纯标注修订）"}</div>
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
  .workspace-overlay {
    display: flex;
    height: 100%;
    /* A flexible thread can contribute its longest paragraph to the preferred width. */
    max-inline-size: 100%;
    z-index: 40;
  }

  .workspace-overlay.compact {
    position: fixed;
    inset: 0;
    padding: 0;
    z-index: 50;
    background: var(--bg-scrim);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }

  .workspace-overlay.medium {
    flex: none;
  }

  .workspace-overlay[hidden] {
    display: none;
  }

  .pane-b,
  .pane-c {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

  .pane-b {
    width: clamp(244px, 18vw, 312px);
    flex: none;
    padding: 18px 16px;
  }

  .pane-c {
    width: clamp(330px, 23vw, 414px);
    flex: none;
    padding: 18px 18px 16px;
  }

  .workspace-overlay:not(.compact) .pane-b {
    background: color-mix(in srgb, var(--bg-canvas) 92%, var(--ink-muted));
    border-inline-start: 1px solid color-mix(in srgb, var(--ink-muted) 28%, transparent);
  }

  .workspace-overlay:not(.compact) .pane-c {
    background: color-mix(in srgb, var(--bg-canvas) 97%, var(--bg-elevated));
  }

  .workspace-overlay.medium .pane-b {
    width: 310px;
  }

  .workspace-overlay.medium .pane-c {
    flex: 1;
    width: auto;
    min-width: 340px;
  }

  .workspace-overlay.wide:has(.focus-toggle.active) .pane-b {
    width: 360px;
  }

  .workspace-overlay.wide:has(.focus-toggle.active) .pane-c {
    flex: 1;
    width: auto;
  }

  .workspace-overlay.compact .pane-b,
  .workspace-overlay.compact .pane-c {
    position: absolute;
    inset: auto 0 0;
    width: 100%;
    height: min(var(--reader-mobile-sheet-h, 78dvh), calc(100% - env(safe-area-inset-top, 0px)));
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
    background: var(--bg-elevated);
  }

  .workspace-overlay.compact .pane-head :global(.icon-btn) {
    width: 44px;
    min-height: 44px;
  }

  @media (max-height: 530px) {
    .workspace-overlay.compact .pane-b,
    .workspace-overlay.compact .pane-c {
      height: calc(100% - env(safe-area-inset-top, 0px));
    }
  }

  .pane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 14px;
  }

  .pane-title-group {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .pane-head h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.015em;
  }

  .pane-count {
    font-size: 12px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--bg-well);
    color: var(--ink-secondary);
  }

  .pane-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .pane-b-controls {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 14px;
  }

  .pane-search {
    min-height: 42px;
    padding: 0 8px 0 12px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .pane-search :global(.search-icon) {
    color: var(--ink-muted);
    flex: none;
  }

  .pane-search input {
    flex: 1;
    min-inline-size: 0;
    font-size: 14px;
  }

  .pane-search input::-webkit-search-cancel-button {
    display: none;
  }

  .clear-search {
    flex: none;
    display: grid;
    place-items: center;
    inline-size: 32px;
    block-size: 32px;
    border-radius: var(--radius-pill);
    color: var(--ink-secondary);
  }

  .clear-search:hover,
  .clear-search:focus-visible,
  .search-result:focus-visible {
    background: var(--focus-fill);
  }

  @media (pointer: coarse) {
    .clear-search {
      inline-size: 44px;
      block-size: 44px;
    }
  }

  :global(.chapter-select-trigger) {
    width: 100%;
    justify-content: space-between !important;
  }

  :global(.notes-chapter-menu) {
    z-index: 72;
    inline-size: var(--bits-select-anchor-width);
    max-block-size: var(--bits-select-content-available-height);
    overflow: auto;
    padding: 4px;
    border-radius: var(--radius-md);
  }

  :global(.notes-chapter-menu .select-item) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-block-size: 40px;
    padding: 6px 8px;
    border-radius: var(--radius-xs);
    font-size: 13px;
    cursor: pointer;
  }

  :global(.notes-chapter-menu .select-item[data-highlighted]) {
    background: var(--focus-fill);
  }

  .pane-b-list {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-right: 2px;
  }

  .pane-empty {
    padding: 40px 16px;
    text-align: center;
    color: var(--ink-muted);
    font-size: 13px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }

  .search-list {
    gap: 0;
    overscroll-behavior: contain;
  }

  .search-summary,
  .search-notice {
    margin: 0;
    padding: 0 10px 8px;
    font-size: 12px;
    color: var(--ink-secondary);
  }

  .search-notice {
    font-size: 13px;
  }

  .search-result {
    flex: none;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 5px;
    padding: 10px;
    border-block-end: 1px solid color-mix(in srgb, var(--ink-muted) 20%, transparent);
    border-radius: var(--radius-xs);
    text-align: start;
  }

  .search-result:hover {
    background: var(--bg-well-hover);
  }

  .search-result[aria-current="true"] {
    background: var(--accent-soft);
  }

  .result-meta {
    display: flex;
    align-items: baseline;
    gap: 6px;
    color: var(--ink-secondary);
    font-size: 12px;
  }

  .result-chapter {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .result-meta > :first-child,
  .result-meta time,
  .result-state {
    flex: none;
    white-space: nowrap;
  }

  .result-excerpt {
    color: var(--ink-primary);
    font-size: 14px;
    line-height: 1.55;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }

  .result-excerpt mark {
    background: var(--accent-soft-hover);
    color: var(--ink-primary);
    font-weight: 650;
  }

  .message-node[data-notes-match] .message-bubble,
  .editorial-quote-box[data-notes-match] {
    background: var(--accent-soft-hover);
  }

  .editorial-quote-box[data-notes-match]:focus {
    outline: none;
    background: var(--focus-fill);
  }

  .note-index-row {
    width: 100%;
    text-align: left;
    padding: 13px 14px;
    border-radius: var(--radius-md);
    background: var(--bg-surface);
    box-shadow: var(--shadow-xs);
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: background-color 160ms var(--ease-smooth), box-shadow 160ms var(--ease-smooth), transform 160ms var(--ease-spring);
  }

  .note-index-row:hover {
    background: var(--bg-elevated);
    box-shadow: var(--shadow-sm);
  }

  .note-index-row.active {
    background: var(--accent-soft);
    box-shadow: none;
  }

  .row-quote {
    position: relative;
    padding-left: 11px;
    font-family: var(--font-serif);
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-primary);
  }

  .row-quote p {
    margin: 0;
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .row-bar {
    position: absolute;
    left: 0;
    top: 2px;
    bottom: 2px;
    width: 2.5px;
    border-radius: 999px;
    background: #d99b43;
  }

  .row-bar.note-type {
    background: var(--accent);
  }

  .row-latest {
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink-secondary);
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .row-latest.empty {
    font-size: 12px;
    color: var(--ink-muted);
  }

  .row-foot {
    display: flex;
    justify-content: space-between;
    font-size: 11.5px;
    color: var(--ink-muted);
  }

  /* Pane C Thread */
  .scope-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 14px;
  }

  .scope-pills {
    display: inline-flex;
    padding: 3px;
    border-radius: var(--radius-pill);
    background: var(--bg-well);
    gap: 2px;
  }

  .scope-pill {
    height: 28px;
    padding: 0 12px;
    border-radius: var(--radius-pill);
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink-secondary);
  }

  .scope-pill.active {
    background: var(--bg-pill-active);
    color: var(--ink-primary);
    font-weight: 600;
    box-shadow: var(--shadow-xs);
  }

  .sort-pill {
    height: 28px;
    padding: 0 10px;
    border-radius: var(--radius-pill);
    background: var(--bg-well);
    font-size: 12px;
    color: var(--ink-secondary);
  }

  .thread-scroll {
    flex: 1;
    min-block-size: 0;
    overscroll-behavior: contain;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding-inline-end: 2px;
  }

  .conversation-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .editorial-quote-box {
    inline-size: fit-content;
    max-inline-size: min(100%, 36rem);
    min-inline-size: 0;
    padding: 10px 12px;
    border-radius: var(--radius-md) var(--radius-md) var(--radius-md) 4px;
    background: var(--quote-tint);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .quote-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .quote-badge {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--accent);
  }

  .saved-quote {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0;
    padding-block: 5px 9px;
  }

  .saved-quote .source-quote {
    grid-column: 1 / -1;
    grid-row: 2;
  }

  .saved-quote :global(.quote-more) {
    grid-column: 2;
    grid-row: 1;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-pill);
    color: var(--ink-secondary);
  }

  .quote-jump {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 5px 8px;
    border-radius: var(--radius-xs);
    text-align: start;
  }

  .quote-jump :global(svg) {
    flex: none;
    margin-block-start: 4px;
  }

  @media (hover: hover) {
    .quote-jump:hover,
    .saved-quote :global(.quote-more:hover) {
      background: var(--bg-well-hover);
    }
  }

  .saved-quote :global(.quote-more[data-state="open"]) {
    background: var(--bg-well-hover);
  }

  :global(.quote-menu) {
    z-index: 72;
    padding: 4px;
    border-radius: var(--radius-sm);
    background: var(--bg-surface);
    box-shadow: var(--shadow-popover);
    outline: none;
  }

  :global(.quote-menu-item) {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding-inline: 10px;
    border-radius: var(--radius-xs);
    font-size: 13px;
    outline: none;
    cursor: pointer;
  }

  :global(.quote-menu-item[data-highlighted]) {
    background: var(--focus-fill);
  }

  .clear-draft-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 9px;
    border-radius: var(--radius-pill);
    background: var(--bg-surface);
    color: var(--ink-secondary);
    font-size: 11.5px;
    font-weight: 500;
    box-shadow: var(--shadow-xs);
  }

  .source-quote {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 14px;
    line-height: 1.72;
    color: var(--ink-primary);
  }

  .source-quote p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .thread-empty-hint {
    padding: 20px 16px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-secondary);
    text-align: center;
  }

  .thread-empty-hint p {
    margin: 0 0 8px;
  }

  .highlight-only-invite,
  .message-day {
    padding-block: 6px 2px;
    color: var(--ink-secondary);
    font-size: 12px;
    text-align: center;
  }

  .message-node + .message-day {
    margin-block-start: 10px;
  }

  .messages-timeline {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .message-node {
    display: flex;
    justify-content: flex-end;
    align-items: flex-end;
    gap: 2px;
    padding-inline-start: min(4%, 20px);
    outline: none;
  }

  .message-node:focus .message-bubble {
    background: var(--focus-fill);
  }

  .message-bubble {
    max-inline-size: 36rem;
    min-inline-size: 0;
    padding: 7px 10px 5px;
    border-radius: var(--radius-md) var(--radius-md) 4px var(--radius-md);
    background: var(--accent-soft);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .msg-meta {
    align-self: flex-end;
    font-size: 11px;
    line-height: 1.4;
    color: var(--ink-secondary);
  }

  .msg-more-btn {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-pill);
    display: grid;
    place-items: center;
    color: var(--ink-secondary);
  }

  .msg-more-btn:hover {
    background: var(--bg-well-hover);
    color: var(--ink-primary);
  }

  @media (pointer: coarse) {
    .msg-more-btn,
    .saved-quote :global(.quote-more) {
      width: 44px;
      height: 44px;
    }

    .scope-pill,
    .sort-pill,
    .quote-jump,
    :global(.quote-menu-item),
    .clear-draft-link {
      min-height: 44px;
    }

    .quote-jump {
      padding-block: 10px;
    }
  }

  .provenance-chip {
    padding: 4px 8px;
    border-radius: var(--radius-xs);
    background: var(--bg-well-hover);
    font-size: 12px;
    color: var(--ink-secondary);
  }

  .provenance-chip:not(button),
  .reply-jump span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .reply-jump {
    display: flex;
    align-items: center;
    gap: 6px;
    min-block-size: 32px;
    text-align: start;
  }

  .reply-jump :global(svg) {
    flex: none;
  }

  .reply-jump:hover {
    background: var(--bg-well);
    color: var(--ink-primary);
  }

  @media (pointer: coarse) {
    .reply-jump {
      min-block-size: 44px;
    }
  }

  .msg-content {
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink-primary);
    overflow-wrap: anywhere;
  }

  .composer-dock {
    flex: none;
    margin-block-start: 10px;
  }

  :global(.export-popover) {
    z-index: 72;
    padding: 6px;
    border-radius: var(--radius-md);
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 164px;
  }

  :global(.export-popover .menu-item) {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 8px 12px;
    border-radius: var(--radius-xs);
    font-size: 13px;
  }

  :global(.export-popover .menu-item:hover) {
    background: var(--bg-well);
  }

  .modal-centered {
    left: 50%;
    top: 50%;
    transform: none;
    translate: -50% -50%;
  }

  .modal-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 14px;
  }

  .modal-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .modal-empty {
    padding: 24px 0;
    text-align: center;
    color: var(--ink-muted);
    font-size: 13.5px;
  }

  .rev-item {
    padding: 12px 14px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
  }

  .rev-time {
    font-size: 11.5px;
    color: var(--ink-muted);
    margin-bottom: 4px;
  }

  .rev-text {
    font-size: 13.5px;
    line-height: 1.6;
  }
</style>
