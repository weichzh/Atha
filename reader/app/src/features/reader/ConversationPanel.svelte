<script lang="ts">
  import { Popover, Sheet } from "framework7-svelte";
  import { onMount, tick } from "svelte";
  import { backOut, cubicOut, quintOut } from "svelte/easing";
  import { Spring } from "svelte/motion";
  import { fade, fly, scale, slide } from "svelte/transition";
  import Icon from "../../shared/components/Icon.svelte";
  import { getMessageClient } from "../../lib/data/message-adapter.ts";
  import { renderSafeMessageHtml } from "../../lib/data/message-doc.ts";
  import { buildComposerPayload, formatNoteTime, messageToEditableText } from "../../lib/data/note-composer.ts";
  import {
    composerDraftKey,
    loadDraft,
    saveDraft,
    submitDraftResult,
    type DraftContext,
    type SelectionDraft,
    type StoredDraft,
  } from "../../lib/data/note-drafts.ts";
  import { submitThreadDraft, type ThreadTarget } from "../../lib/data/note-submission.ts";
  import { exportNotesMarkdown } from "../../lib/data/notes-markdown.ts";
  import { loadSnapshot } from "../../lib/data/snapshot.ts";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import type { ConversationView, MessageView, RevisionView, SourceCaptureView } from "../../messages.ts";

  export type ConversationTarget =
    | { kind: "new"; draft: SelectionDraft }
    | { kind: "conversation"; conversationId: string; highlightMessageId?: string | null; autoFocus?: boolean };

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const haptic = () => window.AthaSystemBars?.postMessage("haptic:longPress");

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
  let threadSettled = $state(false);

  let loading = $state(false);
  let sending = $state(false);
  let error = $state("");
  let refreshWarning = $state("");
  let moreOpen = $state(false);
  let moreBtnEl = $state<HTMLButtonElement | undefined>();
  let morePopover: Popover | undefined = $state();
  let revSheetRef: Sheet | undefined = $state();
  let delSheetRef: Sheet | undefined = $state();
  let confirmDeleteRoot = $state(false);

  let body = $state("");
  let composing = $state(false);
  let editTarget = $state.raw<Pick<MessageView, "id" | "revisionId"> | null>(null);
  let editPreview = $state("");
  let replyTarget = $state.raw<DraftContext["reply"]>(null);
  let activeDraftKey = $state("");
  let latestStoredDraft: StoredDraft | null = null;
  let flashedId = $state<string | null>(null);
  let flashTimer: ReturnType<typeof setTimeout> | null = null;

  let quoteExpanded = $state(false);
  let snapshotLoading = $state(false);
  let snapshotError = $state("");
  let snapshotCaptures = $state.raw<SourceCaptureView[]>([]);
  let snapshotRequest = 0;

  let menuState = $state<{
    message: MessageView;
    x: number;
    y: number;
    originX: string;
    originY: string;
  } | null>(null);

  let revisionOpen = $state(false);
  let revisionContent = $state<{
    message: MessageView;
    items: RevisionView[] | "loading" | "error";
  } | null>(null);
  let revisionRequest = 0;

  const swipeSpring = new Spring(0, { stiffness: 0.28, damping: 0.72 });
  let swipingId = $state<string | null>(null);
  let swipeDragging = $state(false);
  let swipeTriggered = $state(false);
  let swipeGesture: {
    id: string;
    message: MessageView;
    pointerId: number;
    startX: number;
    startY: number;
    locked: "horizontal" | "vertical" | null;
    moved: boolean;
  } | null = null;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let suppressNextClickId: string | null = null;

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
  const replyCounts = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const msg of textMessages) {
      if (msg.replyToMessageId) {
        counts.set(msg.replyToMessageId, (counts.get(msg.replyToMessageId) ?? 0) + 1);
      }
    }
    return counts;
  });
  const quoteSection = $derived(
    activeMode === "new" ? activeDraft?.anchor.section ?? "" : root?.source?.section ?? "",
  );
  const quoteText = $derived(
    activeMode === "new" ? activeDraft?.text ?? "" : root?.source?.selectedText ?? "",
  );
  const quoteLocator = $derived(root?.source?.canonicalLocator ?? "");
  const messageMap = $derived(new Map(conversation?.messages.map(m => [m.id, m] as const) ?? []));
  const replyContextTitle = $derived.by(() => {
    if (!replyTarget) return "";
    const parent = messageMap.get(replyTarget.id);
    if (!parent || parent.deleted) return "回复消息";
    if (root && parent.id === root.id) return `回复 原笔记 · ${formatNoteTime(parent.createdAt)}`;
    return `回复 · ${formatNoteTime(parent.createdAt)}`;
  });
  const composerPlaceholder = $derived(
    editTarget
      ? "修改内容…"
      : replyTarget
        ? "输入回复…"
        : activeMode === "new" || !textMessages.length
          ? "写下第一条想法…"
          : "输入消息…",
  );
  const canSend = $derived(!sending && !loading && !!body.trim());

  function clearLongPress() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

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
    textareaEl.style.height = Math.min(152, Math.max(40, textareaEl.scrollHeight)) + "px";
  }

  function clearSnapshots() {
    snapshotRequest++;
    snapshotLoading = false;
    snapshotError = "";
    snapshotCaptures = [];
  }

  async function loadSnapshots() {
    if (!root) return;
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

  function toggleQuoteExpanded() {
    if (activeMode === "new") {
      quoteExpanded = !quoteExpanded;
      return;
    }
    if (quoteExpanded) {
      quoteExpanded = false;
      clearSnapshots();
    } else {
      quoteExpanded = true;
      void loadSnapshots();
    }
  }

  function openSnapshotFromMenu() {
    moreOpen = false;
    if (!quoteExpanded) {
      quoteExpanded = true;
      void loadSnapshots();
    } else {
      quoteExpanded = false;
      clearSnapshots();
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
      await tick();
      threadSettled = true;
      if (focusMessageId) {
        const el = threadEl?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(focusMessageId)}"]`);
        el?.scrollIntoView({ block: "center" });
      }
      if (autoFocus) {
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
    clearSnapshots();
    clearLongPress();
    menuState = null;
    revisionOpen = false;
    revisionContent = null;
    moreOpen = false;
    confirmDeleteRoot = false;
    swipingId = null;
    swipeDragging = false;
    swipeTriggered = false;
    swipeGesture = null;
    void swipeSpring.set(0, { instant: true });
    threadSettled = false;
    error = "";
    refreshWarning = "";
    editTarget = null;
    editPreview = "";
    replyTarget = null;
    body = "";
    flashedId = null;
    if (flashTimer !== null) {
      clearTimeout(flashTimer);
      flashTimer = null;
    }

    if (next.kind === "new") {
      activeMode = "new";
      activeConvId = null;
      activeDraft = next.draft;
      conversation = null;
      highlightId = null;
      loading = false;
      quoteExpanded = true;
      threadSettled = true;
      const key = nextDraftKey("new", next.draft, null, null);
      hydrateDraft(key, false);
      void tick().then(() => textareaEl?.focus());
    } else {
      activeMode = "conversation";
      activeConvId = next.conversationId;
      activeDraft = null;
      highlightId = next.highlightMessageId ?? null;
      quoteExpanded = false;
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

  function onSheetBackdropClick(event: MouseEvent) {
    if (!(event.target instanceof Element) || !event.target.classList.contains("sheet-backdrop")) return;
    if (confirmDeleteRoot) {
      confirmDeleteRoot = false;
    } else if (revisionOpen) {
      revisionRequest++;
      revisionOpen = false;
    }
  }

  onMount(() => {
    updateViewport();
    const vv = window.visualViewport;
    const host = document.querySelector(".reading-view");
    vv?.addEventListener("resize", updateViewport);
    vv?.addEventListener("scroll", updateViewport);
    host?.addEventListener("click", onSheetBackdropClick as EventListener);
    return () => {
      loadRequest++;
      revisionRequest++;
      clearSnapshots();
      clearLongPress();
      if (flashTimer !== null) clearTimeout(flashTimer);
      vv?.removeEventListener("resize", updateViewport);
      vv?.removeEventListener("scroll", updateViewport);
      host?.removeEventListener("click", onSheetBackdropClick as EventListener);
    };
  });

  export function handleBack(): boolean {
    if (menuState) {
      menuState = null;
      return true;
    }
    if (moreOpen) {
      moreOpen = false;
      return true;
    }
    if (revisionOpen) {
      revisionRequest++;
      revisionOpen = false;
      return true;
    }
    if (confirmDeleteRoot) {
      confirmDeleteRoot = false;
      return true;
    }
    if (activeMode === "conversation" && quoteExpanded) {
      quoteExpanded = false;
      clearSnapshots();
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
    menuState = null;
    if (editTarget) {
      editTarget = null;
      editPreview = "";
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
    menuState = null;
    replyTarget = null;
    editTarget = { id: message.id, revisionId: message.revisionId };
    editPreview = (message.text || message.source?.selectedText || "").replace(/\s+/g, " ").trim().slice(0, 64);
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
    editPreview = "";
    body = "";
    if (root) hydrateDraft(nextDraftKey("conversation", null, null, root.id), true);
    void tick().then(autoResize);
  }

  async function copyMessage(message: MessageView) {
    menuState = null;
    try {
      const ok = await engine.copyText(message.text || message.source?.selectedText || "");
      engine.showToast(ok ? "已复制" : "无可复制内容");
    } catch {
      engine.showToast("复制失败，请重试");
    }
  }

  async function openRevisions(message: MessageView) {
    menuState = null;
    const request = ++revisionRequest;
    revisionContent = { message, items: "loading" };
    revisionOpen = true;
    try {
      const items = await getMessageClient().revisions(message.id);
      if (request !== revisionRequest) return;
      revisionContent = { message, items };
    } catch {
      if (request !== revisionRequest) return;
      revisionContent = { message, items: "error" };
    }
  }

  async function deleteFromMenu(message: MessageView) {
    menuState = null;
    if (!root) return;
    if (message.id === root.id) {
      confirmDeleteRoot = true;
      return;
    }
    await deleteReply(message);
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
    delSheetRef?.instance()?.close(false);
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

  async function jumpBackFromMenu() {
    moreOpen = false;
    morePopover?.instance()?.close(false);
    if (root && onJumpToSource) await onJumpToSource(quoteLocator, root.id);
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

  function isInnerInteractive(target: EventTarget | null): boolean {
    return target instanceof Element && !!target.closest("a, .reply-quote, .ref-quote");
  }

  function openMessageMenuAt(message: MessageView, anchorRect: DOMRect, clickX?: number, clickY?: number) {
    const menuW = 192;
    const menuH = 236;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pivotX = clickX ?? anchorRect.left + anchorRect.width / 2;
    const pivotY = clickY ?? anchorRect.top + 12;
    const x = Math.max(12, Math.min(vw - menuW - 12, pivotX - menuW / 2));
    const placeAbove = pivotY + menuH + 16 > vh;
    const y = Math.max(60, Math.min(vh - menuH - 16, placeAbove ? anchorRect.top - menuH - 6 : pivotY));
    const originX = `${Math.max(0, Math.min(menuW, Math.round(pivotX - x)))}px`;
    const originY = placeAbove ? "100%" : "0%";
    menuState = { message, x, y, originX, originY };
  }

  function onBubblePointerDown(event: PointerEvent, message: MessageView) {
    if (!event.isPrimary || event.button === 2 || isInnerInteractive(event.target)) return;
    clearLongPress();
    const el = event.currentTarget as HTMLElement;
    swipeGesture = {
      id: message.id,
      message,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      locked: null,
      moved: false,
    };
    const startX = event.clientX;
    const startY = event.clientY;
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      if (swipeGesture?.pointerId === event.pointerId && !swipeGesture.moved) {
        suppressNextClickId = message.id;
        haptic();
        openMessageMenuAt(message, el.getBoundingClientRect(), startX, startY);
        swipeGesture = null;
      }
    }, 450);
  }

  function onBubblePointerMove(event: PointerEvent) {
    const g = swipeGesture;
    if (!g || g.pointerId !== event.pointerId) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (Math.hypot(dx, dy) > 8) {
      g.moved = true;
      clearLongPress();
    }
    if (!g.locked) {
      if (dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        g.locked = "horizontal";
        swipingId = g.id;
        swipeDragging = true;
        swipeTriggered = false;
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      } else if (Math.abs(dy) > 10) {
        g.locked = "vertical";
      }
    }
    if (g.locked === "horizontal") {
      // Nonlinear rubber-band curve approaching -68px max
      const elastic = -68 * (1 - Math.exp(-Math.abs(Math.min(0, dx)) / 88));
      void swipeSpring.set(elastic, { instant: true });
      if (elastic <= -42 && !swipeTriggered) {
        swipeTriggered = true;
        haptic();
      } else if (elastic > -42 && swipeTriggered) {
        swipeTriggered = false;
      }
    }
  }

  function onBubblePointerEnd(event: PointerEvent) {
    clearLongPress();
    const g = swipeGesture;
    if (!g || g.pointerId !== event.pointerId) return;
    swipeGesture = null;
    if (g.locked === "horizontal") {
      (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
      suppressNextClickId = g.id;
      const shouldReply = swipeTriggered;
      swipeDragging = false;
      swipeTriggered = false;
      void swipeSpring.set(0, { instant: reducedMotion }).then(() => {
        if (!swipeDragging && swipingId === g.id) swipingId = null;
      });
      if (shouldReply) startReply(g.message);
    }
  }

  function onBubblePointerCancel() {
    clearLongPress();
    swipeGesture = null;
    swipeDragging = false;
    swipeTriggered = false;
    void swipeSpring.set(0, { instant: reducedMotion });
  }

  function onBubbleClick(event: MouseEvent, message: MessageView) {
    if (isInnerInteractive(event.target)) return;
    if (suppressNextClickId === message.id) {
      suppressNextClickId = null;
      return;
    }
    const el = event.currentTarget as HTMLElement;
    openMessageMenuAt(message, el.getBoundingClientRect(), event.clientX, event.clientY);
  }

  function onBubbleContextMenu(event: MouseEvent, message: MessageView) {
    if (isInnerInteractive(event.target)) return;
    event.preventDefault();
    clearLongPress();
    haptic();
    const el = event.currentTarget as HTMLElement;
    openMessageMenuAt(message, el.getBoundingClientRect(), event.clientX, event.clientY);
  }

  function onBubbleKeydown(event: KeyboardEvent, message: MessageView) {
    if (isInnerInteractive(event.target)) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const el = event.currentTarget as HTMLElement;
      openMessageMenuAt(message, el.getBoundingClientRect());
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
        quoteExpanded = false;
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
          editPreview = "";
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

  function onComposerKeydown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !composing && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  function parentInfo(replyToId: string | null): { id: string; label: string; preview: string; deleted: boolean } | null {
    if (!replyToId || !root) return null;
    const parent = messageMap.get(replyToId);
    if (!parent || parent.deleted) {
      return { id: replyToId, label: "原消息", preview: "原消息已删除", deleted: true };
    }
    if (parent.id === root.id && parent.kind === "source-only") return null;
    return {
      id: parent.id,
      label: parent.id === root.id
        ? `原笔记 · ${formatNoteTime(parent.createdAt)}`
        : `回复 · ${formatNoteTime(parent.createdAt)}`,
      preview: (parent.text || "").replace(/\s+/g, " ").trim(),
      deleted: false,
    };
  }

  function jumpToParent(messageId: string) {
    const el = threadEl?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    flashedId = messageId;
    if (flashTimer !== null) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      if (flashedId === messageId) flashedId = null;
      flashTimer = null;
    }, 1400);
  }
</script>

<div
  class="conv-panel"
  role="dialog"
  aria-modal="true"
  aria-label="笔记对话"
  style:top={viewportHeight !== null ? `${viewportTop}px` : undefined}
  style:height={viewportHeight !== null ? `${viewportHeight}px` : undefined}
  in:fly={{ x: 36, duration: reducedMotion ? 0 : 240, easing: quintOut }}
  out:fly={{ x: 36, duration: reducedMotion ? 0 : 180, easing: cubicOut }}
>
  <header class="conv-header">
    <button type="button" class="icon-btn" aria-label="返回" onclick={onClose}>
      <Icon name="back" />
    </button>
    <div class="title-group">
      <h2>{activeMode === "new" ? "新笔记" : "对话"}</h2>
      {#if quoteSection}<small>{engine.getSectionLabel(quoteSection)}</small>{/if}
    </div>
    {#if activeMode === "conversation" && root}
      <button
        bind:this={moreBtnEl}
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

  {#if quoteText}
    <section class="pinned-wrap" aria-label="原文引文">
      <button
        type="button"
        class="pinned-quote"
        aria-expanded={quoteExpanded}
        onclick={toggleQuoteExpanded}
      >
        <span class="pin-bar" aria-hidden="true"></span>
        <span class="pin-copy">
          <small>原文引文</small>
          <span class="pin-text" class:expanded={quoteExpanded}>{quoteText}</span>
        </span>
        <span class="pin-chevron" class:expanded={quoteExpanded} aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>
      {#if activeMode === "conversation" && root && quoteExpanded}
        <div
          class="snapshot-box"
          aria-label="原文快照"
          transition:slide={{ duration: reducedMotion ? 0 : 210, easing: quintOut }}
        >
          {#if snapshotLoading}
            <p class="muted" role="status">正在读取原文快照…</p>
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

  <div class="conv-scroll" bind:this={threadEl}>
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
      <p class="muted state-hint">写下想法或向原文发问，发送后自动保留锚点与快照。</p>
    {:else if conversation && root}
      {#if !textMessages.length}
        <p class="muted state-hint">已划线，写下你的第一条想法或向原文发问。</p>
      {:else}
        <ol class="thread">
          {#each textMessages as message (message.id)}
            {@const replyParent = parentInfo(message.replyToMessageId)}
            {@const replyCount = replyCounts.get(message.id) ?? 0}
            {@const isSwiping = swipingId === message.id}
            {@const offset = isSwiping ? swipeSpring.current : 0}
            {@const isFocused = menuState?.message.id === message.id}
            <li
              class="msg"
              class:highlighted={message.id === highlightId}
              class:flashed={message.id === flashedId}
              class:focused-msg={isFocused}
              data-message-id={message.id}
              in:fly={{ y: 12, duration: threadSettled && !reducedMotion ? 200 : 0, easing: quintOut }}
            >
              <span
                class="swipe-reply-badge"
                class:ready={isSwiping && swipeTriggered}
                style:opacity={Math.min(1, Math.abs(offset) / 38)}
                style:transform={`scale(${isSwiping && swipeTriggered ? 1.08 : 0.72 + Math.min(0.3, Math.abs(offset) / 140)})`}
                aria-hidden="true"
              >
                <Icon name="reply" />
              </span>
              <div
                class="msg-bubble"
                class:root-bubble={message.id === root.id}
                style:transform={offset ? `translateX(${offset}px)` : undefined}
                role="button"
                tabindex="0"
                onpointerdown={e => onBubblePointerDown(e, message)}
                onpointermove={onBubblePointerMove}
                onpointerup={onBubblePointerEnd}
                onpointercancel={onBubblePointerCancel}
                onclick={e => onBubbleClick(e, message)}
                oncontextmenu={e => onBubbleContextMenu(e, message)}
                onkeydown={e => onBubbleKeydown(e, message)}
              >
                {#if replyParent}
                  <button
                    type="button"
                    class="reply-quote"
                    class:deleted={replyParent.deleted}
                    onclick={e => {
                      e.stopPropagation();
                      if (!replyParent.deleted) jumpToParent(replyParent.id);
                    }}
                  >
                    <span class="reply-quote-head">{replyParent.label}</span>
                    <span class="reply-quote-body">{replyParent.preview}</span>
                  </button>
                {/if}

                <div class="message-body">{@html renderSafeMessageHtml(message.contentJson, message.text)}</div>

                {#if message.referencePreviews.length}
                  <div class="refs" aria-label="引用消息">
                    {#each message.referencePreviews as ref (ref.id)}
                      <button
                        type="button"
                        class="ref-quote"
                        class:deleted={ref.deleted}
                        disabled={ref.deleted || !onSwitchConversation}
                        onclick={e => {
                          e.stopPropagation();
                          void openReference(ref.id);
                        }}
                      >
                        <span class="ref-quote-head">引用笔记</span>
                        <span class="ref-quote-body">{ref.deleted ? "已删除的引用" : ref.text}</span>
                      </button>
                    {/each}
                  </div>
                {/if}

                <div class="msg-meta">
                  {#if replyCount > 0}
                    <span class="reply-count" aria-label="{replyCount} 条回复">↩ {replyCount}</span>
                  {/if}
                  <time>{formatNoteTime(message.updatedAt)}</time>
                </div>
              </div>
            </li>
          {/each}
        </ol>
      {/if}
    {/if}
  </div>

  <footer class="composer-wrap">
    <div class="composer-pill">
      {#if editTarget}
        <div
          class="context-bar"
          transition:slide={{ duration: reducedMotion ? 0 : 160, easing: quintOut }}
        >
          <span class="context-icon"><Icon name="edit" /></span>
          <span class="context-copy">
            <span class="context-title">编辑消息</span>
            {#if editPreview}<span class="context-preview">{editPreview}</span>{/if}
          </span>
          <button type="button" class="context-cancel" aria-label="取消编辑" onclick={cancelEdit}>
            <Icon name="clear" />
          </button>
        </div>
      {:else if replyTarget}
        <div
          class="context-bar"
          transition:slide={{ duration: reducedMotion ? 0 : 160, easing: quintOut }}
        >
          <span class="context-icon"><Icon name="reply" /></span>
          <span class="context-copy">
            <span class="context-title">{replyContextTitle}</span>
            <span class="context-preview">{replyTarget.preview}</span>
          </span>
          <button type="button" class="context-cancel" aria-label="取消回复" onclick={cancelReply}>
            <Icon name="clear" />
          </button>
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
          onkeydown={onComposerKeydown}
        ></textarea>
      </div>
    </div>
    <button
      type="button"
      class="send-btn"
      aria-label={editTarget ? "保存修改" : "发送"}
      disabled={!canSend}
      onclick={submit}
    >
      <Icon name={editTarget ? "check" : "send"} />
    </button>
  </footer>

  {#if menuState}
    {@const activeMsg = menuState.message}
    <button
      type="button"
      class="scrim-dismiss"
      aria-label="关闭消息菜单"
      tabindex="-1"
      onclick={() => menuState = null}
      transition:fade={{ duration: reducedMotion ? 0 : 160 }}
    ></button>
    <div
      class="floating-menu msg-menu"
      role="menu"
      aria-label="消息操作"
      style:left={`${menuState.x}px`}
      style:top={`${menuState.y}px`}
      style:transform-origin={`${menuState.originX} ${menuState.originY}`}
      in:scale={{ start: 0.86, duration: reducedMotion ? 0 : 180, easing: backOut }}
      out:scale={{ start: 0.92, duration: reducedMotion ? 0 : 110, easing: cubicOut }}
    >
      <button type="button" role="menuitem" onclick={() => startReply(activeMsg)}>
        <Icon name="reply" />
        回复
      </button>
      <button type="button" role="menuitem" onclick={() => copyMessage(activeMsg)}>
        <Icon name="copy" />
        复制
      </button>
      <button type="button" role="menuitem" onclick={() => startEdit(activeMsg)}>
        <Icon name="edit" />
        编辑
      </button>
      <button type="button" role="menuitem" onclick={() => openRevisions(activeMsg)}>
        <Icon name="history" />
        修订记录
      </button>
      <button type="button" role="menuitem" class="danger" disabled={sending} onclick={() => deleteFromMenu(activeMsg)}>
        <Icon name="trash" />
        删除
      </button>
    </div>
  {/if}
  {#if moreOpen && activeMode === "conversation" && !!root}
    <button
      type="button"
      class="menu-dismiss"
      aria-label="关闭菜单"
      tabindex="-1"
      onclick={() => moreOpen = false}
    ></button>
  {/if}
</div>

<Popover
  bind:this={morePopover}
  class="atha-popover"
  opened={moreOpen && activeMode === "conversation" && !!root}
  targetEl={moreBtnEl}
  containerEl=".reading-view"
  backdrop={false}
  closeByBackdropClick={false}
  closeByOutsideClick={false}
  animate={!reducedMotion}
  onPopoverClose={() => moreOpen = false}
>
  <div class="atha-popover-menu" role="menu" aria-label="对话菜单">
    {#if canJumpToSource && onJumpToSource}
      <button type="button" role="menuitem" onclick={jumpBackFromMenu}>
        <Icon name="jump" />
        跳回原文
      </button>
    {/if}
    <button type="button" role="menuitem" onclick={openSnapshotFromMenu}>
      <Icon name="snapshot" />
      {quoteExpanded ? "收起原文快照" : "查看原文快照"}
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
</Popover>

<Sheet
  bind:this={revSheetRef}
  class="atha-sheet"
  opened={revisionOpen}
  style="height:auto"
  containerEl=".reading-view"
  backdrop
  swipeToClose
  closeByBackdropClick={false}
  closeByOutsideClick={false}
  animate={!reducedMotion}
  onSheetOpen={instance => { if (!revisionOpen) instance?.close(false); }}
  onSheetClose={() => { revisionRequest++; revisionOpen = false; }}
  onSheetClosed={() => { if (!revisionOpen) revisionContent = null; }}
>
  <div class="atha-sheet-body" role="dialog" aria-label="修订记录">
    <div class="atha-sheet-handle" aria-hidden="true"></div>
    <h3>修订记录</h3>
    <div class="sheet-scroll">
      {#if !revisionContent || revisionContent.items === "loading"}
        <p class="muted" role="status">正在读取修订…</p>
      {:else if revisionContent.items === "error"}
        <p class="error-text" role="alert">无法读取修订记录</p>
      {:else}
        {#each revisionContent.items as rev (rev.id)}
          <div class="rev-item">
            <small>{formatNoteTime(rev.createdAt)}{rev.id === revisionContent.message.revisionId ? " · 当前" : ""}</small>
            <p>{rev.kind === "source-only" ? "（仅划线）" : rev.text}</p>
          </div>
        {/each}
      {/if}
    </div>
  </div>
</Sheet>

<Sheet
  bind:this={delSheetRef}
  class="atha-sheet"
  opened={confirmDeleteRoot}
  style="height:auto"
  containerEl=".reading-view"
  backdrop
  swipeToClose
  closeByBackdropClick={false}
  closeByOutsideClick={false}
  animate={!reducedMotion}
  onSheetOpen={instance => { if (!confirmDeleteRoot) instance?.close(false); }}
  onSheetClose={() => confirmDeleteRoot = false}
>
  <div class="atha-sheet-body" role="alertdialog" aria-label="删除对话">
    <div class="atha-sheet-handle" aria-hidden="true"></div>
    <h3>删除这条对话？</h3>
    <p class="sheet-desc">标注与全部回复将移入回收站，随时可以恢复。</p>
    <div class="sheet-actions">
      <button type="button" class="sheet-btn danger" disabled={sending} onclick={deleteConversation}>确认删除</button>
      <button type="button" class="sheet-btn" onclick={() => confirmDeleteRoot = false}>取消</button>
    </div>
  </div>
</Sheet>

<style>
  .conv-panel {
    position: absolute;
    inset: 0;
    z-index: 12000;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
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
    padding: 2px 6px;
    background: var(--panel-surface);
    border-bottom: 1px solid color-mix(in srgb, var(--ink) 8%, transparent);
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
    transition: transform 120ms ease, background 120ms ease;
  }
  .icon-btn:active { transform: scale(0.92); }
  .title-group {
    flex: 1;
    min-width: 0;
    padding-inline: 4px;
  }
  .title-group h2 {
    margin: 0;
    font-size: 16.5px;
    font-weight: 600;
    line-height: 1.25;
  }
  .title-group small {
    display: block;
    font-size: 12px;
    color: color-mix(in srgb, var(--ink) 62%, transparent);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .pinned-wrap {
    flex: none;
    background: var(--panel-surface);
    border-bottom: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
  }
  .pinned-quote {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 52px;
    padding: 8px 14px;
    text-align: start;
    color: inherit;
  }
  .pin-bar {
    flex: none;
    align-self: stretch;
    width: 3px;
    border-radius: 2px;
    background: var(--accent);
  }
  .pin-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .pin-copy small {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--accent);
    line-height: 1.2;
  }
  .pin-text {
    font-size: 13.5px;
    line-height: 1.45;
    color: color-mix(in srgb, var(--ink) 84%, transparent);
    overflow-wrap: anywhere;
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .pin-text.expanded {
    display: block;
    line-clamp: unset;
    -webkit-line-clamp: unset;
  }
  .pin-chevron {
    flex: none;
    display: grid;
    place-items: center;
    color: color-mix(in srgb, var(--ink) 48%, transparent);
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .pin-chevron.expanded { transform: rotate(180deg); }
  .snapshot-box {
    max-height: 220px;
    overflow-y: auto;
    padding: 8px 14px 12px;
    border-top: 1px solid color-mix(in srgb, var(--ink) 8%, transparent);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .snapshot-item small {
    display: block;
    font-size: 11.5px;
    color: color-mix(in srgb, var(--ink) 58%, transparent);
    margin-bottom: 6px;
  }
  .snapshot-host {
    border: 1px solid var(--rule);
    border-radius: 10px;
    padding: 10px;
    background: var(--surface);
    overflow: auto;
    max-height: 160px;
    font-size: 13px;
  }
  .conv-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    padding: 12px 12px 16px;
    background: color-mix(in srgb, var(--ink) 3.5%, var(--surface));
  }
  :global(.reading-view.dark) .conv-scroll {
    background: color-mix(in srgb, #000 22%, var(--surface));
  }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 12px;
    margin-bottom: 12px;
    font-size: 13px;
  }
  .banner.error { background: color-mix(in srgb, #b43c2c 12%, var(--surface)); color: #b43c2c; }
  :global(.reading-view.dark) .banner.error { color: #f4a498; }
  .banner.warn { background: color-mix(in srgb, var(--accent) 12%, var(--surface)); color: var(--accent); }
  .banner button { flex: none; min-height: 34px; padding-inline: 8px; font-weight: 500; }
  .muted { color: color-mix(in srgb, var(--ink) 56%, transparent); font-size: 13.5px; }
  .error-text { color: #b43c2c; font-size: 13px; }
  .state-hint { margin: 28px 12px; text-align: center; line-height: 1.6; }
  .thread {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .msg {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .msg.focused-msg {
    z-index: 26;
    transform: scale(1.015);
  }
  .swipe-reply-badge {
    position: absolute;
    right: 10px;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 17px;
    background: color-mix(in srgb, var(--ink) 12%, transparent);
    color: var(--ink);
    pointer-events: none;
    transition: background 140ms ease, color 140ms ease;
  }
  .swipe-reply-badge :global(svg) { width: 18px; height: 18px; }
  .swipe-reply-badge.ready {
    background: var(--accent);
    color: var(--surface);
  }
  .msg-bubble {
    position: relative;
    overflow: hidden;
    width: fit-content;
    min-width: 120px;
    max-width: min(92%, 520px);
    padding: 9px 12px 7px;
    border-radius: 16px 16px 16px 6px;
    background: var(--panel-surface);
    color: var(--ink);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), inset 0 0 0 1px color-mix(in srgb, var(--ink) 6%, transparent);
    touch-action: pan-y;
    cursor: pointer;
    will-change: transform;
  }
  .msg-bubble.root-bubble {
    background: color-mix(in srgb, var(--accent) 6%, var(--panel-surface));
  }
  .msg.highlighted .msg-bubble {
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12), inset 0 0 0 2px var(--accent);
  }
  .msg.flashed .msg-bubble {
    animation: bubbleFlash 1400ms ease-out;
  }
  @keyframes bubbleFlash {
    0%, 20% { background: color-mix(in srgb, var(--accent) 24%, var(--panel-surface)); }
    100% { background: var(--panel-surface); }
  }
  .msg-bubble:active {
    background: color-mix(in srgb, var(--ink) 4%, var(--panel-surface));
  }
  .reply-quote,
  .ref-quote {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    text-align: start;
    min-height: 0;
    padding: 5px 10px 6px 12px;
    border-radius: 8px;
    overflow: hidden;
    background: color-mix(in srgb, var(--accent) 11%, transparent);
  }
  .reply-quote { margin-bottom: 7px; }
  .reply-quote::before,
  .ref-quote::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 3px;
    background: var(--accent);
  }
  :global(.reading-view.dark) .reply-quote {
    background: color-mix(in srgb, var(--accent) 17%, transparent);
  }
  .reply-quote.deleted,
  .ref-quote.deleted {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }
  .reply-quote.deleted::before,
  .ref-quote.deleted::before {
    background: color-mix(in srgb, var(--ink) 32%, transparent);
  }
  .ref-quote {
    --ref-accent: #a67c52;
    background: color-mix(in srgb, var(--ref-accent) 12%, transparent);
  }
  .ref-quote::before { background: var(--ref-accent); }
  :global(.reading-view.dark) .ref-quote {
    --ref-accent: #d4aa7d;
    background: color-mix(in srgb, var(--ref-accent) 16%, transparent);
  }
  .reply-quote-head,
  .ref-quote-head {
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1.25;
    color: var(--accent);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .ref-quote-head { color: var(--ref-accent); }
  .reply-quote.deleted .reply-quote-head,
  .ref-quote.deleted .ref-quote-head {
    color: color-mix(in srgb, var(--ink) 56%, transparent);
  }
  .reply-quote-body,
  .ref-quote-body {
    font-size: 13px;
    line-height: 1.35;
    color: color-mix(in srgb, var(--ink) 86%, transparent);
    overflow-wrap: anywhere;
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .reply-quote.deleted .reply-quote-body,
  .ref-quote.deleted .ref-quote-body {
    color: color-mix(in srgb, var(--ink) 54%, transparent);
    font-style: italic;
  }
  .message-body {
    font-size: 15px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  .message-body :global(p) { margin: 0 0 6px; }
  .message-body :global(p:last-child) { margin-bottom: 0; }
  .message-body :global(h1),
  .message-body :global(h2),
  .message-body :global(h3) { margin: 8px 0 4px; font-size: 16px; font-weight: 600; }
  .message-body :global(blockquote) {
    margin: 6px 0;
    padding-inline-start: 10px;
    border-inline-start: 2px solid var(--rule);
    opacity: 0.85;
  }
  .message-body :global(ul),
  .message-body :global(ol) { margin: 4px 0; padding-inline-start: 20px; }
  .message-body :global(a) { color: var(--accent); text-decoration: underline; }
  .refs {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
  }
  .msg-meta {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
    font-size: 11px;
    color: color-mix(in srgb, var(--ink) 52%, transparent);
    font-variant-numeric: tabular-nums;
  }
  .reply-count {
    font-weight: 500;
    color: var(--accent);
  }
  .composer-wrap {
    flex: none;
    display: flex;
    align-items: flex-end;
    gap: 8px;
    padding: 8px 10px calc(8px + var(--safe-area-bottom, var(--bottom)));
    background: color-mix(in srgb, var(--ink) 3.5%, var(--surface));
  }
  :global(.reading-view.dark) .composer-wrap {
    background: color-mix(in srgb, #000 22%, var(--surface));
  }
  .composer-pill {
    flex: 1;
    min-width: 0;
    background: var(--panel-surface);
    border-radius: 22px;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08), inset 0 0 0 1px color-mix(in srgb, var(--ink) 8%, transparent);
    overflow: hidden;
  }
  .context-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 8px 6px 14px;
    border-bottom: 1px solid color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .context-icon { display: grid; place-items: center; flex: none; color: var(--accent); }
  .context-icon :global(svg) { width: 20px; height: 20px; }
  .context-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .context-title {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.25;
    color: var(--accent);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .context-preview {
    font-size: 13px;
    line-height: 1.3;
    color: color-mix(in srgb, var(--ink) 74%, transparent);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .context-cancel {
    flex: none;
    display: grid;
    place-items: center;
    min-width: 30px;
    min-height: 30px;
    border-radius: 15px;
    color: color-mix(in srgb, var(--ink) 56%, transparent);
  }
  .context-cancel :global(svg) { width: 16px; height: 16px; }
  .input-row { display: flex; }
  textarea {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    max-height: 152px;
    padding: 9px 14px;
    border: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 15px;
    line-height: 1.45;
    resize: none;
    box-sizing: border-box;
    -webkit-user-select: text;
    user-select: text;
  }
  textarea:focus { outline: none; }
  .send-btn {
    position: relative;
    overflow: hidden;
    flex: none;
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 21px;
    background: var(--accent);
    color: var(--surface);
    transition: transform 120ms ease, background 150ms ease;
  }
  .send-btn:active { transform: scale(0.92); }
  .send-btn :global(svg) { width: 19px; height: 19px; }
  .send-btn:disabled {
    background: var(--control-fill);
    color: color-mix(in srgb, var(--ink) 40%, transparent);
    opacity: 1;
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
  .scrim-dismiss {
    position: fixed;
    inset: 0;
    z-index: 25;
    background: rgba(0, 0, 0, 0.36);
    border: 0;
    cursor: default;
  }
  .scrim-dismiss:active { background: rgba(0, 0, 0, 0.36); }
  .floating-menu {
    position: fixed;
    z-index: 27;
    min-width: 184px;
    padding: 6px;
    border-radius: 16px;
    background: var(--panel-surface);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.24), 0 0 0 1px color-mix(in srgb, var(--ink) 8%, transparent);
    display: flex;
    flex-direction: column;
  }
  .floating-menu button {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding-inline: 14px;
    border-radius: 10px;
    color: var(--ink);
    font-size: 14.5px;
    text-align: start;
  }
  .floating-menu button :global(svg) { width: 18px; height: 18px; flex: none; opacity: 0.82; }
  .floating-menu button.danger { color: #b43c2c; }
  :global(.reading-view.dark) .floating-menu button.danger { color: #f08a7b; }
  h3 {
    margin: 0 0 10px;
    font-size: 16.5px;
    font-weight: 600;
  }
  .sheet-desc {
    margin: 0 0 14px;
    font-size: 14px;
    line-height: 1.5;
    color: color-mix(in srgb, var(--ink) 72%, transparent);
  }
  .sheet-scroll {
    max-height: 55dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .rev-item {
    padding: 10px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--ink) 4%, var(--surface));
  }
  .rev-item small {
    display: block;
    font-size: 11.5px;
    color: var(--accent);
    font-variant-numeric: tabular-nums;
  }
  .rev-item p {
    margin: 4px 0 0;
    font-size: 14px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .sheet-actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .sheet-btn {
    min-height: 46px;
    border-radius: 12px;
    font-size: 15px;
    font-weight: 500;
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .sheet-btn.danger {
    color: #fff;
    background: #b43c2c;
  }
  @media (prefers-reduced-motion: reduce) {
    .msg, .pin-chevron, .swipe-reply-badge, .icon-btn, .send-btn { transition: none; }
    .msg.flashed .msg-bubble { animation: none; }
  }
</style>
