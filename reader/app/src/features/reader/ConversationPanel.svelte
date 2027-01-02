<script lang="ts">
  import { onMount, tick } from "svelte";
  import Icon from "../../shared/components/Icon.svelte";
  import { getMessageClient } from "../../lib/data/message-adapter.ts";
  import { renderSafeMessageHtml } from "../../lib/data/message-doc.ts";
  import { buildComposerPayload, formatNoteTime, messageToEditableText } from "../../lib/data/note-composer.ts";
  import {
    composerDraftKey,
    loadDraft,
    saveDraft,
    type DraftContext,
    type SelectionDraft,
    type StoredDraft,
  } from "../../lib/data/note-drafts.ts";
  import { submitThreadDraft, type ThreadTarget } from "../../lib/data/note-submission.ts";
  import { submitDraftResult } from "../../lib/data/note-drafts.ts";
  import { exportNotesMarkdown } from "../../lib/data/notes-markdown.ts";
  import { loadSnapshot } from "../../lib/data/snapshot.ts";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import type { ConversationView, MessageView, RevisionView, SourceCaptureView } from "../../messages.ts";

  export type ConversationTarget =
    | { kind: "new"; draft: SelectionDraft }
    | { kind: "conversation"; conversationId: string; highlightMessageId?: string | null; autoFocus?: boolean };

  let {
    engine,
    target,
    canJumpToSource = false,
    onClose,
    onJumpToSource,
    onSwitchConversation,
    onMutated,
  }: {
    engine: ReaderEngine;
    target: ConversationTarget;
    canJumpToSource?: boolean;
    onClose: () => void;
    onJumpToSource?: (locator: string, rootId: string) => Promise<void>;
    onSwitchConversation?: (conversationId: string, highlightMessageId?: string | null) => void;
    onMutated?: () => void;
  } = $props();

  let conversation = $state.raw<ConversationView | null>(null);
  let activeMode = $state<"new" | "conversation">("new");
  let activeConvId = $state<string | null>(null);
  let activeDraft = $state.raw<SelectionDraft | null>(null);
  let highlightId = $state<string | null>(null);

  let loading = $state(false);
  let sending = $state(false);
  let error = $state("");
  let refreshWarning = $state("");
  let moreOpen = $state(false);
  let confirmDeleteRoot = $state(false);

  let body = $state("");
  let composing = $state(false);
  let editTarget = $state.raw<Pick<MessageView, "id" | "revisionId"> | null>(null);
  let replyTarget = $state.raw<DraftContext["reply"]>(null);
  let activeDraftKey = $state("");
  let latestStoredDraft: StoredDraft | null = null;

  let showSnapshot = $state(false);
  let snapshotLoading = $state(false);
  let snapshotError = $state("");
  let snapshotCaptures = $state.raw<SourceCaptureView[]>([]);
  let snapshotRequest = 0;

  let openRevisions = $state<Record<string, RevisionView[] | "loading" | "error">>({});
  let textareaEl: HTMLTextAreaElement | undefined = $state();
  let threadEl: HTMLDivElement | undefined = $state();
  let loadRequest = 0;
  let lastTargetToken = "";

  let viewportHeight = $state<number | null>(null);
  let viewportTop = $state(0);

  const root = $derived(conversation?.messages[0] ?? null);
  const activeMessages = $derived(
    conversation ? conversation.messages.filter(m => !m.deleted) : [],
  );
  const textMessages = $derived(activeMessages.filter(m => m.kind === "text"));
  const hasConversationReplies = $derived(
    conversation ? conversation.messages.some(m => !m.deleted && m.id !== root?.id && m.kind === "text") : false,
  );
  const quoteSection = $derived(
    activeMode === "new" ? activeDraft?.anchor.section ?? "" : root?.source?.section ?? "",
  );
  const quoteText = $derived(
    activeMode === "new" ? activeDraft?.text ?? "" : root?.source?.selectedText ?? "",
  );
  const quoteLocator = $derived(root?.source?.canonicalLocator ?? "");
  const messageMap = $derived(new Map(conversation?.messages.map(m => [m.id, m] as const) ?? []));
  const composerPlaceholder = $derived(
    editTarget
      ? "修改内容…"
      : replyTarget
        ? "写下回复…"
        : activeMode === "new" || !textMessages.length
          ? "写下第一条想法，或向原文发问…"
          : "继续回复或追问…",
  );
  const canSend = $derived(!sending && !loading && !!body.trim());

  function currentDraftContext(): DraftContext {
    return {
      source: activeMode === "new" ? activeDraft : null,
      reply: editTarget ? null : replyTarget,
      references: [],
    };
  }

  function nextDraftKey(
    mode: "new" | "conversation",
    draft: SelectionDraft | null,
    edit: Pick<MessageView, "id" | "revisionId"> | null,
    rootId: string | null,
  ) {
    return composerDraftKey(
      engine.getEditionId(),
      mode === "new" ? draft : null,
      edit,
      rootId,
    );
  }

  function hydrateDraft(key: string, restoreReply: boolean) {
    activeDraftKey = key;
    latestStoredDraft = null;
    try {
      const loaded = loadDraft(key);
      if (loaded) {
        body = loaded.draft.body;
        latestStoredDraft = loaded.stored;
        if (restoreReply && loaded.draft.reply) {
          replyTarget = loaded.draft.reply;
        }
      }
    } catch {
      // Corrupt draft should never block opening the composer
    }
    void tick().then(autoResize);
  }

  function persistDraft() {
    if (!activeDraftKey) return;
    try {
      latestStoredDraft = saveDraft(
        activeDraftKey,
        currentDraftContext(),
        "markdown",
        body,
        body.trim(),
      );
    } catch {
      // Storage quota error should not break typing
    }
  }

  function autoResize() {
    if (!textareaEl) return;
    textareaEl.style.height = "auto";
    textareaEl.style.height = Math.min(168, Math.max(44, textareaEl.scrollHeight)) + "px";
  }

  function closeSnapshot() {
    snapshotRequest++;
    showSnapshot = false;
    snapshotLoading = false;
    snapshotError = "";
    snapshotCaptures = [];
  }

  async function toggleSnapshot() {
    moreOpen = false;
    if (showSnapshot) {
      closeSnapshot();
      return;
    }
    if (!root) return;
    showSnapshot = true;
    snapshotLoading = true;
    snapshotError = "";
    const request = ++snapshotRequest;
    try {
      const captures = await getMessageClient().sourceCaptures(root.id);
      if (request !== snapshotRequest) return;
      snapshotCaptures = captures;
    } catch {
      if (request !== snapshotRequest) return;
      snapshotError = "无法读取原文快照";
    } finally {
      if (request === snapshotRequest) snapshotLoading = false;
    }
  }

  function mountSnapshot(node: HTMLElement, capture: SourceCaptureView) {
    const controller = new AbortController();
    let mounted: HTMLElement | null = null;
    node.textContent = "正在加载快照…";
    void loadSnapshot(capture, getMessageClient(), controller.signal)
      .then(el => {
        if (controller.signal.aborted) return;
        mounted = el;
        node.replaceChildren(el);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        node.textContent = "快照无法渲染";
      });
    return {
      destroy() {
        controller.abort();
        mounted?.remove();
      },
    };
  }

  async function loadConversation(id: string, focusMessageId: string | null = null, autoFocus = false) {
    const request = ++loadRequest;
    loading = true;
    error = "";
    refreshWarning = "";
    try {
      const loaded = await getMessageClient().conversation(id);
      if (request !== loadRequest) return;
      if (loaded.editionId !== engine.getEditionId()) {
        error = "该对话不属于当前书籍版本";
        return;
      }
      conversation = loaded;
      const loadedRoot = loaded.messages[0];
      if (!loadedRoot || loadedRoot.deleted) {
        error = "这条标注已删除，可在笔记的回收站中恢复";
        return;
      }
      if (!editTarget) {
        const key = nextDraftKey("conversation", null, null, loadedRoot.id);
        hydrateDraft(key, true);
      }
      if (focusMessageId) {
        await tick();
        const el = threadEl?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(focusMessageId)}"]`);
        el?.scrollIntoView({ block: "center" });
      }
      if (autoFocus) {
        await tick();
        textareaEl?.focus();
      }
    } catch {
      if (request !== loadRequest) return;
      error = "无法读取对话，请重试";
    } finally {
      if (request === loadRequest) loading = false;
    }
  }

  async function reloadAfterSave() {
    if (!activeConvId) return;
    const loaded = await getMessageClient().conversation(activeConvId);
    conversation = loaded;
    await engine.refreshMessages();
  }

  function applyTarget(next: ConversationTarget) {
    loadRequest++;
    closeSnapshot();
    moreOpen = false;
    confirmDeleteRoot = false;
    openRevisions = {};
    error = "";
    refreshWarning = "";
    editTarget = null;
    replyTarget = null;
    body = "";

    if (next.kind === "new") {
      activeMode = "new";
      activeConvId = null;
      activeDraft = next.draft;
      conversation = null;
      highlightId = null;
      loading = false;
      const key = nextDraftKey("new", next.draft, null, null);
      hydrateDraft(key, false);
      void tick().then(() => textareaEl?.focus());
    } else {
      activeMode = "conversation";
      activeConvId = next.conversationId;
      activeDraft = null;
      highlightId = next.highlightMessageId ?? null;
      void loadConversation(next.conversationId, next.highlightMessageId ?? null, !!next.autoFocus);
    }
  }

  $effect(() => {
    const token = target.kind === "new"
      ? `new:${target.draft.anchor.canonicalLocator}`
      : `conv:${target.conversationId}:${target.highlightMessageId ?? ""}:${target.autoFocus ? "1" : "0"}`;
    if (token !== lastTargetToken) {
      lastTargetToken = token;
      applyTarget(target);
    }
  });

  function updateViewport() {
    const vv = window.visualViewport;
    if (!vv) {
      viewportHeight = null;
      viewportTop = 0;
      return;
    }
    viewportHeight = vv.height;
    viewportTop = vv.offsetTop;
  }

  onMount(() => {
    updateViewport();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", updateViewport);
    vv?.addEventListener("scroll", updateViewport);
    return () => {
      loadRequest++;
      closeSnapshot();
      vv?.removeEventListener("resize", updateViewport);
      vv?.removeEventListener("scroll", updateViewport);
    };
  });

  export function handleBack(): boolean {
    if (moreOpen) {
      moreOpen = false;
      return true;
    }
    if (confirmDeleteRoot) {
      confirmDeleteRoot = false;
      return true;
    }
    if (showSnapshot) {
      closeSnapshot();
      return true;
    }
    if (editTarget) {
      cancelEdit();
      return true;
    }
    onClose();
    return true;
  }

  export function close(): boolean {
    return handleBack();
  }

  function startReply(message: MessageView) {
    if (!root) return;
    if (editTarget) {
      editTarget = null;
      body = "";
      hydrateDraft(nextDraftKey("conversation", null, null, root.id), false);
    }
    const preview = (message.text || message.source?.selectedText || "").replace(/\s+/g, " ").slice(0, 48);
    replyTarget = { id: message.id, preview, rootId: root.id };
    persistDraft();
    void tick().then(() => textareaEl?.focus());
  }

  function cancelReply() {
    replyTarget = null;
    persistDraft();
  }

  function startEdit(message: MessageView) {
    if (!root) return;
    replyTarget = null;
    editTarget = { id: message.id, revisionId: message.revisionId };
    const key = nextDraftKey("conversation", null, editTarget, root.id);
    activeDraftKey = key;
    latestStoredDraft = null;
    let restored = false;
    try {
      const loaded = loadDraft(key);
      if (loaded) {
        body = loaded.draft.body;
        latestStoredDraft = loaded.stored;
        restored = true;
      }
    } catch {
      // Ignore corrupt draft
    }
    if (!restored) body = messageToEditableText(message);
    void tick().then(() => {
      autoResize();
      textareaEl?.focus();
    });
  }

  function cancelEdit() {
    editTarget = null;
    body = "";
    if (root) hydrateDraft(nextDraftKey("conversation", null, null, root.id), true);
    void tick().then(autoResize);
  }

  async function toggleRevisions(messageId: string) {
    if (messageId in openRevisions) {
      const next = { ...openRevisions };
      delete next[messageId];
      openRevisions = next;
      return;
    }
    openRevisions = { ...openRevisions, [messageId]: "loading" };
    try {
      const list = await getMessageClient().revisions(messageId);
      if (!(messageId in openRevisions)) return;
      openRevisions = { ...openRevisions, [messageId]: list };
    } catch {
      if (!(messageId in openRevisions)) return;
      openRevisions = { ...openRevisions, [messageId]: "error" };
    }
  }

  async function deleteReply(message: MessageView) {
    if (sending || !root || message.id === root.id) return;
    sending = true;
    error = "";
    try {
      await getMessageClient().remove(message.id, message.revisionId);
      if (editTarget?.id === message.id) cancelEdit();
      if (replyTarget?.id === message.id) cancelReply();
      onMutated?.();
      try {
        await reloadAfterSave();
        engine.showToast("已删除回复，可在回收站恢复");
      } catch {
        refreshWarning = "已删除，刷新失败，请重新加载";
      }
    } catch {
      error = "删除失败，请刷新后重试";
    } finally {
      sending = false;
    }
  }

  async function deleteConversation() {
    if (sending || !root) return;
    sending = true;
    error = "";
    confirmDeleteRoot = false;
    try {
      await getMessageClient().remove(root.id, root.revisionId);
      try {
        await engine.refreshMessages();
      } catch {
        // Non-fatal; list will still refresh on close
      }
      onMutated?.();
      engine.showToast("已删除对话，可在回收站恢复");
      onClose();
    } catch {
      error = "删除失败，请重试";
    } finally {
      sending = false;
    }
  }

  async function exportConversation() {
    moreOpen = false;
    if (!activeConvId) return;
    try {
      const saved = await exportNotesMarkdown(
        getMessageClient(),
        engine.getEditionId(),
        activeConvId,
        id => engine.getSectionLabel(id),
      );
      if (saved === true) engine.showToast("已导出 Markdown");
      else if (saved === null) engine.showToast("暂无可导出的笔记");
    } catch {
      engine.showToast("导出失败，请重试");
    }
  }

  async function openReference(refId: string) {
    if (!onSwitchConversation) return;
    try {
      const convId = await getMessageClient().conversationId(engine.getEditionId(), refId);
      onSwitchConversation(convId, refId);
    } catch {
      engine.showToast("引用的消息不可用");
    }
  }

  async function submit() {
    if (sending || loading || composing) return;
    const payload = buildComposerPayload(body);
    if (!payload) return;

    const sent = latestStoredDraft;
    const submittedBody = body;
    const currentKey = activeDraftKey;
    sending = true;
    error = "";
    refreshWarning = "";

    try {
      if (activeMode === "new" && activeDraft) {
        const draft = activeDraft;
        let createdId = "";
        const result = await submitDraftResult(sent, async () => {
          const created = await engine.createConversationFromDraft(draft, payload.text, payload.richText);
          createdId = created.conversationId;
          return created.refresh;
        });
        if (!result.saved) {
          error = "发送失败，草稿已保留，请重试";
          return;
        }
        onMutated?.();
        activeMode = "conversation";
        activeConvId = createdId;
        activeDraft = null;
        if (result.cleanup === "cleared" || (activeDraftKey === currentKey && body === submittedBody)) {
          body = "";
          latestStoredDraft = null;
        }
        await tick();
        autoResize();
        if (result.refresh === "refresh-failed") {
          refreshWarning = "已保存，刷新列表失败，请重新加载";
        }
        await loadConversation(createdId);
      } else if (activeConvId && root) {
        const isRootUpgrade = !editTarget && !replyTarget && root.kind === "source-only" && !hasConversationReplies;
        const threadTarget: ThreadTarget = editTarget
          ? { kind: "edit", message: editTarget }
          : isRootUpgrade
            ? { kind: "edit", message: { id: root.id, revisionId: root.revisionId } }
            : {
                kind: "reply",
                conversationId: activeConvId,
                rootId: root.id,
                reply: replyTarget,
                references: [],
              };
        const result = await submitThreadDraft(
          getMessageClient(),
          threadTarget,
          payload,
          reloadAfterSave,
          sent,
        );
        if (!result.saved) {
          error = "发送失败，草稿已保留，请重试";
          return;
        }
        onMutated?.();
        const stillSameInput = activeDraftKey === currentKey && body === submittedBody;
        if (result.cleanup === "cleared" || stillSameInput) {
          body = "";
          latestStoredDraft = null;
          editTarget = null;
          replyTarget = null;
          if (root) {
            const baseKey = nextDraftKey("conversation", null, null, root.id);
            activeDraftKey = baseKey;
            if (threadTarget.kind === "edit") hydrateDraft(baseKey, true);
          }
        }
        await tick();
        autoResize();
        if (result.refresh === "refresh-failed") {
          refreshWarning = "已保存，刷新失败，请重新加载";
        }
      }
    } finally {
      sending = false;
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !composing && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  function parentPreview(replyToId: string | null): string | null {
    if (!replyToId || !root || replyToId === root.id) return null;
    const parent = messageMap.get(replyToId);
    if (!parent || parent.deleted) return "原消息已删除";
    return (parent.text || parent.source?.selectedText || "").replace(/\s+/g, " ").slice(0, 48);
  }
</script>

<div
  class="conv-panel"
  role="dialog"
  aria-modal="true"
  aria-label="笔记对话"
  style:top={viewportHeight !== null ? `${viewportTop}px` : undefined}
  style:height={viewportHeight !== null ? `${viewportHeight}px` : undefined}
>
  <header class="conv-header">
    <button type="button" class="icon-btn" aria-label="返回" onclick={onClose}>
      <Icon name="back" />
    </button>
    <div class="title-group">
      <h2>{activeMode === "new" ? "新笔记" : "笔记对话"}</h2>
      {#if quoteSection}<small>{engine.getSectionLabel(quoteSection)}</small>{/if}
    </div>
    {#if canJumpToSource && root && onJumpToSource}
      <button
        type="button"
        class="text-btn"
        onclick={() => onJumpToSource(quoteLocator, root.id)}
      >回原文</button>
    {/if}
    {#if activeMode === "conversation" && root}
      <button
        type="button"
        class="icon-btn"
        aria-label="对话操作"
        aria-expanded={moreOpen}
        onclick={() => moreOpen = !moreOpen}
      >
        <Icon name="more" />
      </button>
    {/if}
  </header>

  {#if moreOpen && root}
    <button type="button" class="menu-dismiss" aria-label="关闭菜单" tabindex="-1" onclick={() => moreOpen = false}></button>
    <div class="conv-menu" role="menu">
      <button type="button" role="menuitem" onclick={toggleSnapshot}>
        <Icon name="snapshot" />
        {showSnapshot ? "收起原文快照" : "查看原文快照"}
      </button>
      <button type="button" role="menuitem" onclick={exportConversation}>
        <Icon name="export" />
        导出 Markdown
      </button>
      <button type="button" role="menuitem" class="danger" onclick={() => { moreOpen = false; confirmDeleteRoot = true; }}>
        <Icon name="trash" />
        删除对话
      </button>
    </div>
  {/if}

  {#if confirmDeleteRoot}
    <div class="confirm-strip" role="alert">
      <span>确认删除这条标注与全部对话？（可在回收站恢复）</span>
      <div>
        <button type="button" onclick={() => confirmDeleteRoot = false}>取消</button>
        <button type="button" class="danger" disabled={sending} onclick={deleteConversation}>确认删除</button>
      </div>
    </div>
  {/if}

  <div class="conv-scroll" bind:this={threadEl}>
    {#if quoteText}
      <section class="quote-card" aria-label="原文引文">
        <p>{quoteText}</p>
        {#if activeMode === "conversation" && root}
          <button type="button" class="quote-toggle" onclick={toggleSnapshot}>
            <Icon name="snapshot" />
            {showSnapshot ? "收起快照" : "查看原文快照"}
          </button>
        {/if}
        {#if showSnapshot}
          <div class="snapshot-box" aria-label="原文快照">
            {#if snapshotLoading}
              <p class="muted" role="status">正在读取快照…</p>
            {:else if snapshotError}
              <p class="error-text" role="alert">{snapshotError}</p>
            {:else}
              {#each snapshotCaptures as capture (capture.source.id)}
                <div class="snapshot-item">
                  <small>{capture.current ? "当前快照" : "历史快照"} · {formatNoteTime(capture.createdAt)}</small>
                  <div class="snapshot-host" use:mountSnapshot={capture}></div>
                </div>
              {:else}
                <p class="muted">暂无可预览的原文快照</p>
              {/each}
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    {#if error}
      <div class="banner error" role="alert">
        <span>{error}</span>
        {#if activeConvId}
          <button type="button" onclick={() => loadConversation(activeConvId!)}>重试</button>
        {/if}
      </div>
    {/if}

    {#if refreshWarning}
      <div class="banner warn" role="status">
        <span>{refreshWarning}</span>
        {#if activeConvId}
          <button type="button" onclick={() => loadConversation(activeConvId!)}>重新加载</button>
        {/if}
      </div>
    {/if}

    {#if loading && !conversation}
      <p class="muted state-hint" role="status">正在加载对话…</p>
    {:else if activeMode === "new"}
      <p class="muted state-hint">输入你的想法或向这段原文发问，发送后将自动保存锚点与快照。</p>
    {:else if conversation && root}
      {#if !textMessages.length}
        <p class="muted state-hint">已划线，写下你的第一条想法或向原文发问。</p>
      {:else}
        <ol class="thread">
          {#each textMessages as message (message.id)}
            {@const parentText = parentPreview(message.replyToMessageId)}
            {@const revs = openRevisions[message.id]}
            <li
              class="msg"
              class:root-msg={message.id === root.id}
              class:highlighted={message.id === highlightId}
              data-message-id={message.id}
            >
              {#if parentText}
                <button
                  type="button"
                  class="reply-quote"
                  onclick={() => {
                    if (!message.replyToMessageId) return;
                    const el = threadEl?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(message.replyToMessageId)}"]`);
                    el?.scrollIntoView({ block: "center" });
                  }}
                >回复：{parentText}</button>
              {/if}

              <div class="message-body">{@html renderSafeMessageHtml(message.contentJson, message.text)}</div>

              {#if message.referencePreviews.length}
                <div class="refs" aria-label="引用消息">
                  {#each message.referencePreviews as ref (ref.id)}
                    <button
                      type="button"
                      class="ref-chip"
                      disabled={ref.deleted || !onSwitchConversation}
                      onclick={() => openReference(ref.id)}
                    >{ref.deleted ? "已删除的引用" : `引用：${ref.text.slice(0, 36)}`}</button>
                  {/each}
                </div>
              {/if}

              <div class="msg-footer">
                <time>{formatNoteTime(message.updatedAt)}</time>
                <div class="msg-actions">
                  <button type="button" onclick={() => startReply(message)}>回复</button>
                  <button type="button" onclick={() => startEdit(message)}>编辑</button>
                  <button type="button" onclick={() => toggleRevisions(message.id)}>
                    {revs ? "收起修订" : "修订"}
                  </button>
                  {#if message.id !== root.id}
                    <button type="button" class="danger" disabled={sending} onclick={() => deleteReply(message)}>删除</button>
                  {/if}
                </div>
              </div>

              {#if revs}
                <div class="revisions" aria-label="修订记录">
                  {#if revs === "loading"}
                    <p class="muted">正在读取修订…</p>
                  {:else if revs === "error"}
                    <p class="error-text">无法读取修订记录</p>
                  {:else}
                    {#each revs as rev (rev.id)}
                      <div class="rev-item">
                        <small>{formatNoteTime(rev.createdAt)}{rev.id === message.revisionId ? " · 当前" : ""}</small>
                        <p>{rev.kind === "source-only" ? "（仅划线）" : rev.text}</p>
                      </div>
                    {/each}
                  {/if}
                </div>
              {/if}
            </li>
          {/each}
        </ol>
      {/if}
    {/if}
  </div>

  <footer class="composer">
    {#if editTarget}
      <div class="context-bar">
        <span>正在编辑消息</span>
        <button type="button" onclick={cancelEdit}>取消</button>
      </div>
    {:else if replyTarget}
      <div class="context-bar">
        <span>回复：{replyTarget.preview}</span>
        <button type="button" onclick={cancelReply}>取消</button>
      </div>
    {/if}
    <div class="input-row">
      <textarea
        bind:this={textareaEl}
        rows="1"
        aria-label="输入笔记或回复"
        placeholder={composerPlaceholder}
        bind:value={body}
        oninput={() => {
          autoResize();
          persistDraft();
        }}
        oncompositionstart={() => composing = true}
        oncompositionend={() => composing = false}
        onkeydown={onKeydown}
      ></textarea>
      <button
        type="button"
        class="send-btn"
        aria-label={editTarget ? "保存修改" : "发送"}
        disabled={!canSend}
        onclick={submit}
      >
        <Icon name={editTarget ? "check" : "send"} />
      </button>
    </div>
  </footer>
</div>

<style>
  .conv-panel {
    position: absolute;
    inset: 0;
    z-index: 12000;
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--surface);
    color: var(--ink);
    box-sizing: border-box;
    padding-top: var(--safe-area-top, var(--top));
    padding-inline: var(--safe-area-left, 0px) var(--safe-area-right, 0px);
  }
  .conv-header {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 52px;
    padding: 2px 8px;
    border-bottom: 1px solid var(--rule);
  }
  .icon-btn {
    flex: none;
    display: grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    border-radius: 22px;
    color: inherit;
  }
  .title-group {
    flex: 1;
    min-width: 0;
    padding-inline: 4px;
  }
  .title-group h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 500;
    line-height: 1.25;
  }
  .title-group small {
    display: block;
    font-size: 12px;
    color: color-mix(in srgb, var(--ink) 64%, transparent);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .text-btn {
    flex: none;
    min-height: 44px;
    padding-inline: 10px;
    font-size: 14px;
    font-weight: 500;
    color: var(--accent);
    white-space: nowrap;
  }
  .menu-dismiss {
    position: fixed;
    inset: 0;
    z-index: 21;
    background: transparent;
    border: 0;
  }
  .conv-menu {
    position: absolute;
    top: calc(var(--safe-area-top, var(--top)) + 52px);
    right: 12px;
    z-index: 22;
    min-width: 176px;
    padding: 6px;
    border-radius: 14px;
    background: var(--panel-surface);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2), 0 0 0 1px var(--rule);
    display: flex;
    flex-direction: column;
  }
  .conv-menu button {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding-inline: 12px;
    border-radius: 10px;
    color: var(--ink);
    font-size: 14px;
    text-align: start;
  }
  .conv-menu button :global(svg) { width: 18px; height: 18px; flex: none; }
  .conv-menu button.danger, .danger { color: #b43c2c; }
  :global(.reading-view.dark) .conv-menu button.danger,
  :global(.reading-view.dark) .danger { color: #f08a7b; }
  .confirm-strip {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 16px;
    background: color-mix(in srgb, #b43c2c 10%, var(--surface));
    border-bottom: 1px solid var(--rule);
    font-size: 13.5px;
  }
  .confirm-strip div { display: flex; gap: 12px; }
  .confirm-strip button { min-height: 36px; padding-inline: 10px; font-size: 14px; font-weight: 500; }
  .conv-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 14px 16px 20px;
  }
  .quote-card {
    padding: 12px 14px;
    border-inline-start: 3px solid var(--accent);
    background: color-mix(in srgb, var(--ink) 4%, var(--surface));
    border-radius: 0 12px 12px 0;
    margin-bottom: 16px;
  }
  .quote-card p {
    margin: 0;
    font-size: 14.5px;
    line-height: 1.65;
    color: color-mix(in srgb, var(--ink) 86%, transparent);
    overflow-wrap: anywhere;
  }
  .quote-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    margin-top: 6px;
    font-size: 12.5px;
    color: var(--accent);
  }
  .quote-toggle :global(svg) { width: 15px; height: 15px; }
  .snapshot-box {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .snapshot-item small {
    display: block;
    font-size: 11.5px;
    color: color-mix(in srgb, var(--ink) 62%, transparent);
    margin-bottom: 6px;
  }
  .snapshot-host {
    border: 1px solid var(--rule);
    border-radius: 8px;
    padding: 10px;
    background: var(--surface);
    overflow: auto;
    max-height: 240px;
    font-size: 13px;
  }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    margin-bottom: 12px;
    font-size: 13px;
  }
  .banner.error { background: color-mix(in srgb, #b43c2c 12%, var(--surface)); color: #b43c2c; }
  :global(.reading-view.dark) .banner.error { color: #f4a498; }
  .banner.warn { background: color-mix(in srgb, var(--accent) 12%, var(--surface)); color: var(--accent); }
  .banner button { flex: none; min-height: 34px; padding-inline: 8px; font-weight: 500; }
  .muted { color: color-mix(in srgb, var(--ink) 58%, transparent); font-size: 13.5px; }
  .error-text { color: #b43c2c; font-size: 13px; }
  .state-hint { margin: 20px 4px; line-height: 1.6; }
  .thread {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .msg {
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--panel-surface);
    box-shadow: inset 0 0 0 1px var(--rule);
  }
  .msg.root-msg {
    background: color-mix(in srgb, var(--accent) 5%, var(--panel-surface));
  }
  .msg.highlighted {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .reply-quote {
    display: block;
    width: 100%;
    text-align: start;
    min-height: 28px;
    margin-bottom: 6px;
    padding: 4px 8px;
    border-inline-start: 2px solid var(--rule);
    font-size: 12.5px;
    color: color-mix(in srgb, var(--ink) 66%, transparent);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .message-body {
    font-size: 15px;
    line-height: 1.65;
    overflow-wrap: anywhere;
  }
  .message-body :global(p) { margin: 0 0 8px; }
  .message-body :global(p:last-child) { margin-bottom: 0; }
  .message-body :global(h1),
  .message-body :global(h2),
  .message-body :global(h3) { margin: 10px 0 6px; font-size: 16px; font-weight: 600; }
  .message-body :global(blockquote) {
    margin: 6px 0;
    padding-inline-start: 10px;
    border-inline-start: 2px solid var(--rule);
    opacity: 0.85;
  }
  .message-body :global(ul),
  .message-body :global(ol) { margin: 6px 0; padding-inline-start: 20px; }
  .message-body :global(a) { color: var(--accent); text-decoration: underline; }
  .refs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }
  .ref-chip {
    min-height: 30px;
    padding: 2px 10px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 10%, transparent);
    color: var(--accent);
    font-size: 12px;
    text-align: start;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .msg-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: 8px;
    padding-top: 6px;
    border-top: 1px solid color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .msg-footer time {
    font-size: 11.5px;
    color: color-mix(in srgb, var(--ink) 56%, transparent);
    font-variant-numeric: tabular-nums;
  }
  .msg-actions { display: flex; flex-wrap: wrap; gap: 2px; }
  .msg-actions button {
    min-height: 32px;
    padding-inline: 8px;
    border-radius: 8px;
    font-size: 12.5px;
    color: color-mix(in srgb, var(--ink) 74%, transparent);
  }
  .msg-actions button.danger { color: #b43c2c; }
  :global(.reading-view.dark) .msg-actions button.danger { color: #f08a7b; }
  .revisions {
    margin-top: 8px;
    padding: 8px 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--ink) 4%, var(--surface));
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .rev-item small {
    display: block;
    font-size: 11.5px;
    color: var(--accent);
    font-variant-numeric: tabular-nums;
  }
  .rev-item p {
    margin: 2px 0 0;
    font-size: 13px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .composer {
    flex: none;
    border-top: 1px solid var(--rule);
    background: var(--panel-surface);
    padding: 8px 12px calc(8px + var(--safe-area-bottom, var(--bottom)));
  }
  .context-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 4px 6px;
    font-size: 12.5px;
    color: var(--accent);
  }
  .context-bar span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .context-bar button {
    flex: none;
    min-height: 28px;
    padding-inline: 8px;
    font-size: 12.5px;
  }
  .input-row {
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }
  textarea {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    max-height: 168px;
    padding: 10px 12px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 15px;
    line-height: 1.45;
    resize: none;
    box-sizing: border-box;
    -webkit-user-select: text;
    user-select: text;
  }
  textarea:focus {
    outline: 2px solid color-mix(in srgb, var(--accent) 60%, transparent);
    outline-offset: -1px;
  }
  .send-btn {
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 22px;
    background: var(--accent);
    color: var(--surface);
  }
  .send-btn :global(svg) { width: 20px; height: 20px; }
  .send-btn:disabled {
    background: var(--control-fill);
    color: color-mix(in srgb, var(--ink) 40%, transparent);
    opacity: 1;
  }
</style>
