const SNAPSHOT_LINE_HEIGHTS = Object.freeze({ compact: 1.55, standard: 1.8, comfortable: 2.05 });
const MESSAGE_TIME_FORMAT = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const MESSAGE_DATE_TIME_FORMAT = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const SNAPSHOT_PRESENTATION_KEYS = new Set([
  "schema",
  "theme",
  "brightness",
  "fontSize",
  "fontFamily",
  "density",
]);

export function isSnapshotCssSafe(value) {
  return (
    typeof value === "string" &&
    !/@import|(?:url|src|image|image-set)\s*\(|:host|::part|::slotted/i.test(value) &&
    !value.includes("\\")
  );
}

export function parseSnapshotPresentation(value, prefersDark = false) {
  if (typeof value !== "string" || value.length > 4_096) {
    throw new Error("invalid-message-snapshot");
  }
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("invalid-message-snapshot");
  }
  if (parsed?.schema === 1 && parsed.legacy === true && Object.keys(parsed).length === 2) {
    return Object.freeze({
      theme: prefersDark ? "dark" : "light",
      brightness: 100,
      fontSize: 32,
      fontFamily: "book",
      lineHeightPx: 51.2,
    });
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.keys(parsed).some((key) => !SNAPSHOT_PRESENTATION_KEYS.has(key)) ||
    parsed.schema !== 1 ||
    !["light", "paper", "dark", "warm-dark"].includes(parsed.theme) ||
    !Number.isInteger(parsed.brightness) ||
    parsed.brightness < 70 ||
    parsed.brightness > 120 ||
    !Number.isInteger(parsed.fontSize) ||
    parsed.fontSize < 16 ||
    parsed.fontSize > 40 ||
    !["book", "serif", "sans"].includes(parsed.fontFamily) ||
    !Object.hasOwn(SNAPSHOT_LINE_HEIGHTS, parsed.density)
  ) {
    throw new Error("invalid-message-snapshot");
  }
  return Object.freeze({
    theme: parsed.theme,
    brightness: parsed.brightness,
    fontSize: parsed.fontSize,
    fontFamily: parsed.fontFamily,
    lineHeightPx: parsed.fontSize * SNAPSHOT_LINE_HEIGHTS[parsed.density],
  });
}

export async function renderSnapshotElement(capture, store, toResourceUrl = resourceDataUrl, projectCounterCss) {
  const presentation = parseSnapshotPresentation(
    capture.snapshot.presentationJson,
    globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches,
  );
  const resources = new Map();
  for (const resource of capture.snapshot.resources) {
    const data = await store.snapshotResource(capture.source.id, resource.path);
    resources.set(resource.path, await toResourceUrl(data));
  }
  const parsed = safeSnapshotFragment(capture.snapshot.fragmentHtml, new Set(resources.keys()));
  for (const image of parsed.querySelectorAll("img[src], image[href]")) {
    const attribute = image.localName === "img" ? "src" : "href";
    image.setAttribute(attribute, resources.get(image.getAttribute(attribute)));
  }
  const host = document.createElement("div");
  const warm = presentation.theme === "warm-dark";
  const theme = warm ? "dark" : presentation.theme;
  const themeTone = theme === "dark" ? "dark" : "light";
  host.dataset.theme = theme;
  host.dataset.themeTone = themeTone;
  if (warm) host.dataset.themePalette = presentation.theme;
  host.style.filter = `brightness(${presentation.brightness / 100})`;
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  const css = `${capture.snapshot.bookCss}\n${capture.snapshot.readerCss}\n${capture.snapshot.userCss}`;
  if (!isSnapshotCssSafe(css)) throw new Error("invalid-message-snapshot");
  const [bookCss, userCss] = projectCounterCss
    ? projectCounterCss(capture.snapshot.bookCss, capture.snapshot.userCss)
    : [capture.snapshot.bookCss, capture.snapshot.userCss];
  style.textContent = `${bookCss}\n${capture.snapshot.readerCss.replace(/:root\b/g, ":host")}\n${userCss}`;
  const book = document.createElement("article");
  book.className = "book";
  book.dataset.theme = theme;
  if (warm) book.dataset.themePalette = presentation.theme;
  book.dataset.themeTone = themeTone;
  if (presentation.fontFamily !== "book") book.dataset.fontFamily = presentation.fontFamily;
  book.style.fontSize = `${presentation.fontSize}px`;
  book.style.setProperty("--reader-line-height", `${presentation.lineHeightPx}px`);
  book.append(...document.importNode(parsed, true).childNodes);
  shadow.append(style, book);
  return host;
}

function safeSnapshotFragment(html, resourcePaths) {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const referenced = new Set();
  if (
    parsed.querySelector(
      "script,iframe,object,embed,form,input,button,select,textarea,video,audio,source,track,style,link,meta,base",
    )
  ) {
    throw new Error("invalid-message-snapshot");
  }
  for (const element of parsed.body.querySelectorAll("*")) {
    const resourceAttribute =
      element.localName === "img" ? "src" : element.localName === "image" ? "href" : null;
    const resourcePath = resourceAttribute && element.getAttribute(resourceAttribute);
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (
        name.startsWith("on") ||
        ["srcset", "style"].includes(name) ||
        (name === "href" && resourceAttribute !== "href") ||
        (name === "src" && resourceAttribute !== "src")
      ) {
        throw new Error("invalid-message-snapshot");
      }
    }
    if (resourceAttribute && (!resourcePath || !resourcePaths.has(resourcePath))) {
      throw new Error("invalid-message-snapshot");
    }
    if (resourcePath) referenced.add(resourcePath);
  }
  if (referenced.size !== resourcePaths.size) throw new Error("invalid-message-snapshot");
  return parsed.body;
}

function resourceDataUrl(data) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result), { once: true });
    reader.addEventListener("error", reject, { once: true });
    reader.readAsDataURL(new Blob([new Uint8Array(data.bytes)], { type: data.mediaType }));
  });
}
export function messagePreview(message) {
  if (message.deleted) return "这条消息已删除";
  return message.text || message.source?.selectedText || "仅标注原文";
}

export function linkedMessagePreviews(message, messages, excludedReplyId = null) {
  const byId = new Map(messages.map((candidate) => [candidate.id, candidate]));
  const seen = new Set();
  const linked = [];
  const add = (id, fallback = null, kind = "reference") => {
    if (!id || seen.has(id) || (kind === "reply" && id === excludedReplyId)) return;
    seen.add(id);
    const local = byId.get(id);
    linked.push({
      id,
      text: local ? messagePreview(local) : fallback?.deleted ? "这条消息已删除" : fallback?.text || "引用消息",
      local: Boolean(local),
      kind,
    });
  };
  add(message.replyToMessageId, null, "reply");
  for (const preview of message.referencePreviews || []) add(preview.id, preview, "reference");
  return linked;
}

export function currentConversationMessages(conversation) {
  const messages = conversation?.messages || [];
  const root = messages.find((message) => message.source && !message.deleted);
  return messages.filter(
    (message) => message.id !== root?.id || message.deleted || Boolean(message.text),
  );
}

export function conversationFeed(conversations, order, compareSources = () => 0) {
  const threads = conversations
    .map((conversation) => ({
      conversation,
      root: conversation.messages.find((message) => message.source && !message.deleted),
    }))
    .filter(({ root }) => root);
  if (order === "time") {
    return threads
      .flatMap(({ conversation, root }) =>
        conversation.messages.map((message, index) => ({
          conversation,
          root,
          message,
          index,
          showSource: true,
        })),
      )
      .sort(
        (left, right) =>
          left.message.createdAt - right.message.createdAt ||
          left.message.id.localeCompare(right.message.id),
      );
  }
  if (order !== "book") throw new Error("invalid-message-order");
  return threads
    .sort(
      (left, right) =>
        compareSources(left.root.source, right.root.source) ||
        left.conversation.id.localeCompare(right.conversation.id),
    )
    .flatMap(({ conversation, root }) =>
      conversation.messages.map((message, index) => ({
        conversation,
        root,
        message,
        index,
        showSource: index === 0,
      })),
    );
}

export function formatMessageTime(value) {
  if (!Number.isFinite(value)) return "";
  return MESSAGE_TIME_FORMAT.format(new Date(value));
}

export function formatMessageFeedTime(value) {
  if (!Number.isFinite(value)) return "";
  return MESSAGE_DATE_TIME_FORMAT.format(new Date(value));
}

export function validConversationTarget(conversation, editionId, expectedRootId = null) {
  const sourceRoot = conversation?.messages?.find(
    (message) => message.source && !message.deleted,
  );
  return Boolean(
    conversation?.editionId === editionId &&
      sourceRoot &&
      (!expectedRootId || sourceRoot.id === expectedRootId),
  );
}

export function normalizeConversationOpenOptions(
  messageIdOrOptions = null,
  edit = false,
  expectedRootId = null,
  navigationFailed = false,
) {
  if (messageIdOrOptions && typeof messageIdOrOptions === "object") {
    const options = messageIdOrOptions;
    return {
      scrollTarget: options.scrollTarget === "message" ? "message" : "source",
      targetMessageId: options.targetMessageId || null,
      replyParentId: options.replyParentId || null,
      edit: Boolean(options.edit),
      focusMode: options.focusMode ?? (options.edit ? "composer" : "dialog"),
      expectedRootId: options.expectedRootId || null,
      navigationFailed: Boolean(options.navigationFailed),
    };
  }
  const messageId = messageIdOrOptions || null;
  return {
    scrollTarget: edit || !messageId ? "source" : "message",
    targetMessageId: messageId,
    replyParentId: messageId,
    edit: Boolean(edit),
    focusMode: edit ? "composer" : "dialog",
    expectedRootId,
    navigationFailed: Boolean(navigationFailed),
  };
}

export function resolveConversationScrollPlan(conversation, { scrollTarget, targetMessageId }) {
  const top = { mode: "top", flashMessageId: null };
  if (scrollTarget === "source" || !targetMessageId) return top;
  const target = conversation?.messages.find(
    (message) => message.id === targetMessageId && !message.deleted,
  );
  if (!target) return top;
  const root = conversation.messages.find((message) => message.source && !message.deleted);
  if (target.id === root?.id) return { mode: "top", flashMessageId: root.text ? root.id : null };
  return { mode: "card", messageId: target.id };
}

export function createConversations({
  store,
  annotations,
  controls,
  closeTools,
  editionId,
  readingSurface,
  returnFocus,
  onConversationChange = () => {},
  onLayoutChange = () => {},
}) {
  let conversation = null;
  let parentId = null;
  let editing = null;
  let reportTimer = null;
  let closeTimer = 0;
  let sheetDrag = null;
  let feedConversations = [];
  let scope = "mark";
  let order = "time";
  let anchorSection = null;
  let scopeGeneration = 0;
  let pendingOpenGeneration = null;
  let threadGeneration = 0;
  let threadReadOrder = 0;
  let appliedThreadRead = 0;
  let latestThreadRefresh = 0;
  let feedGeneration = 0;
  let messageMenuSeq = 0;
  const submittingDrafts = new Set();

  const composer = () => window.athaMessageComposer;

  const action = (label, name, message) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.messageAction = name;
    button.dataset.messageId = message.id;
    return button;
  };

  function report(message, error = false) {
    clearTimeout(reportTimer);
    controls.status.textContent = message;
    controls.status.dataset.error = String(error);
    if (message) {
      globalThis.athaToast?.(message, error ? "error" : "default");
    }
    if (!error && message) {
      reportTimer = setTimeout(() => {
        if (controls.status.textContent === message) controls.status.textContent = "";
      }, 1800);
    }
  }

  function invalidatePendingOpen() {
    scopeGeneration += 1;
  }

  function cancelPendingOpen() {
    if (pendingOpenGeneration === scopeGeneration) invalidatePendingOpen();
  }

  function isActiveConversation(generation, conversationId) {
    return generation === threadGeneration &&
      conversation?.id === conversationId &&
      !controls.overlay.hidden &&
      controls.overlay.dataset.closing !== "true";
  }

  function invalidateThread() {
    invalidatePendingOpen();
    threadGeneration += 1;
  }

  function cancelCloseAnimation() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = 0;
    }
    delete controls.overlay.dataset.closing;
  }

  function hideOverlayWithMotion(immediate = false) {
    if (controls.overlay.hidden) {
      cancelCloseAnimation();
      return;
    }
    const reduced =
      immediate || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced) {
      cancelCloseAnimation();
      controls.overlay.hidden = true;
      onLayoutChange();
      return;
    }
    if (controls.overlay.dataset.closing === "true") return;
    controls.overlay.dataset.closing = "true";
    closeTimer = setTimeout(() => {
      closeTimer = 0;
      delete controls.overlay.dataset.closing;
      controls.overlay.hidden = true;
      onLayoutChange();
    }, 185);
  }

  function close() {
    invalidateThread();
    composer()?.collapse();
    hideOverlayWithMotion();
    returnFocus(controls.close.getAttribute("aria-label") === "返回笔记").focus({
      preventScroll: true,
    });
  }

  function setFullscreen(fullscreen) {
    controls.overlay.dataset.fullscreen = String(fullscreen);
    controls.fullscreen.setAttribute("aria-pressed", String(fullscreen));
    controls.fullscreen.setAttribute("aria-label", fullscreen ? "退出全屏对话" : "全屏对话");
    controls.fullscreen.title = fullscreen ? "退出全屏对话" : "全屏对话";
  }

  function messageLabel(message, index) {
    if (message.deleted) return `第 ${index + 1} 条消息（已删除）`;
    return messagePreview(message) || `第 ${index + 1} 条消息`;
  }

  function setComposerContext(message = null, mode = "reply") {
    const root = conversation?.messages.find((candidate) => !candidate.deleted);
    const syncSelectedMessage = () => {
      for (const card of controls.list.querySelectorAll(".message-card")) {
        card.dataset.selected = String(message?.id === card.dataset.messageId && message.id !== root?.id);
      }
    };
    if (mode === "edit") {
      controls.composerContext.hidden = false;
      controls.composerContext.dataset.mode = "edit";
      controls.composerContextText.textContent = message.text ? "编辑消息" : "为这段原文添加笔记";
      syncSelectedMessage();
      return;
    }
    controls.composerContext.dataset.mode = "reply";
    controls.composerContext.hidden = !message || message.id === root?.id;
    controls.composerContextText.textContent = message ? messagePreview(message) : "";
    syncSelectedMessage();
  }

  function resetComposer() {
    editing = null;
    composer()?.clear();
    parentId = conversation?.messages.find((message) => !message.deleted)?.id || null;
    syncComposerContext();
  }

  function syncComposerContext() {
    if (editing) setComposerContext(editing, "edit");
    else setComposerContext(conversation?.messages.find((message) => message.id === parentId));
  }

  function openConversationButton(label, conversationId, messageId, className = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.dataset.conversationOpen = conversationId;
    button.dataset.messageId = messageId;
    return button;
  }

  function renderSourceTurn(root) {
    const source = document.createElement("button");
    const label = document.createElement("span");
    const text = document.createElement("span");
    const time = document.createElement("time");
    source.type = "button";
    source.className = "message-source-turn";
    source.dataset.messageSourceJump = "";
    source.setAttribute("aria-label", `返回原文：${root.source.selectedText}`);
    label.className = "message-source-turn-label";
    label.textContent = "原文";
    text.className = "message-source-turn-text";
    text.textContent = root.source.selectedText;
    time.dateTime = new Date(root.createdAt).toISOString();
    time.textContent = formatMessageTime(root.createdAt);
    source.append(label, text, time);
    return source;
  }

  function renderMessageCard(entry) {
    const { conversation: entryConversation, root, message, index, showSource } = entry;
    const messages = entryConversation.messages;
    const aggregate = scope !== "mark";
    const card = document.createElement("article");
    const body = document.createElement("div");
    const footer = document.createElement("footer");
    const time = document.createElement("time");
    const actions = document.createElement("div");
    card.className = "message-card";
    card.dataset.aggregate = String(aggregate);
    card.dataset.root = String(message.id === root.id);
    card.dataset.deleted = String(message.deleted);
    card.dataset.selected = String(!aggregate && message.id === parentId && index > 0);
    card.dataset.messageId = message.id;
    if (showSource) {
      const source = openConversationButton(
        root.source.selectedText || "原文已删除",
        entryConversation.id,
        message.id,
        "message-feed-source",
      );
      source.setAttribute("aria-label", `打开对话：${root.source.selectedText || "原文已删除"}`);
      card.append(source);
    }
    for (const preview of linkedMessagePreviews(message, messages, aggregate ? null : root.id)) {
      const quote = document.createElement(preview.local ? "button" : "div");
      const label = document.createElement("span");
      const text = document.createElement("span");
      quote.className = "message-reference-preview";
      if (preview.local) {
        quote.type = "button";
        quote.dataset.messageTarget = preview.id;
        quote.title = "跳到被引用消息";
      }
      label.className = "message-reference-label";
      label.textContent = preview.kind === "reply" ? "回复" : "引用";
      text.textContent = preview.text;
      quote.append(label, text);
      card.append(quote);
    }
    body.className = "message-card-body";
    if (message.deleted) body.textContent = messagePreview(message);
    else composer()?.render(body, message.contentJson, messagePreview(message));
    const createdAt = new Date(message.createdAt);
    time.dateTime = Number.isFinite(createdAt.valueOf()) ? createdAt.toISOString() : "";
    time.textContent = `${aggregate ? formatMessageFeedTime(message.createdAt) : formatMessageTime(message.createdAt)}${message.updatedAt > message.createdAt ? " · 已编辑" : ""}`;
    actions.className = "message-card-actions";
    if (aggregate) {
      actions.append(openConversationButton("打开", entryConversation.id, message.id));
      footer.append(time, actions);
      card.append(body, footer);
      return card;
    }
    if (!message.deleted) actions.append(action("回复", "reply", message));
    const more = document.createElement("button");
    const menu = document.createElement("div");
    const addMenuItem = (item) => {
      item.setAttribute("role", "menuitem");
      item.tabIndex = -1;
      menu.append(item);
    };
    more.type = "button";
    more.className = "message-more-button";
    more.textContent = "更多";
    more.dataset.messageMenu = message.id;
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", "false");
    menu.id = `message-menu-${message.id}`;
    more.setAttribute("aria-controls", menu.id);
    menu.className = "message-menu message-card-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "消息操作");
    menu.setAttribute("popover", "auto");
    menu.addEventListener("toggle", () => {
      more.setAttribute("aria-expanded", String(menu.matches(":popover-open")));
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        menu.hidePopover();
        more.focus({ preventScroll: true });
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        menu.hidePopover();
        more.focus({ preventScroll: true });
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const items = [...menu.querySelectorAll('button[role="menuitem"]:not(:disabled)')];
      if (!items.length) return;
      event.preventDefault();
      const index = items.indexOf(document.activeElement);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : index === -1
              ? 0
              : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus({ preventScroll: true });
    });
    if (!message.deleted) {
      addMenuItem(action(message.text ? "编辑" : "添加笔记", "edit", message));
      if (message.source) {
        addMenuItem(action("历史引用", "snapshot", message));
        addMenuItem(action("跳回原文", "jump", message));
      }
    }
    addMenuItem(action("修订历史", "history", message));
    addMenuItem(action("引用关系", "relations", message));
    if (!message.deleted) {
      const separator = document.createElement("div");
      separator.className = "message-menu-separator";
      separator.setAttribute("role", "separator");
      menu.append(separator);
      const remove = action("删除", "delete", message);
      remove.dataset.tone = "danger";
      addMenuItem(remove);
    }
    actions.append(more);
    footer.append(time, actions);
    card.append(body, footer, menu);
    return card;
  }

  function renderConversation() {
    const currentRoot = conversation?.messages.find(
      (message) => message.source && !message.deleted,
    );
    const entries =
      scope === "mark"
        ? currentConversationMessages(conversation).map((message) => ({
            conversation,
            root: currentRoot,
            message,
            index: conversation.messages.indexOf(message),
            showSource: false,
          }))
        : conversationFeed(feedConversations, order, store.compareSources);
    const conversationCount = scope === "mark" ? 1 : feedConversations.length;
    controls.sourceLabel.textContent =
      scope === "mark" ? "原文引用" : scope === "chapter" ? "本章对话" : "本书对话";
    controls.source.textContent =
      scope === "mark"
        ? currentRoot?.source?.selectedText || "原文已删除"
        : `${conversationCount} 个对话 · ${entries.length} 条消息`;
    controls.sourceJump.hidden = scope !== "mark";
    controls.sourceContext.hidden = scope === "mark";
    controls.form.hidden = scope !== "mark";
    controls.orderControls.hidden = scope === "mark";
    for (const button of controls.scopeButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.messageScope === scope));
    }
    for (const button of controls.orderButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.messageOrder === order));
    }
    if (!entries.length && scope !== "mark") {
      const empty = document.createElement("p");
      empty.className = "message-feed-empty";
      empty.textContent = scope === "chapter" ? "本章还没有对话" : "本书还没有对话";
      controls.list.replaceChildren(empty);
      return;
    }
    const children = entries.map(renderMessageCard);
    if (scope === "mark" && currentRoot) {
      children.unshift(renderSourceTurn(currentRoot));
      if (!entries.length) {
        const empty = document.createElement("p");
        empty.className = "message-thread-empty";
        empty.textContent = "围绕这段原文写下想法，或随时回来继续补充";
        children.push(empty);
      }
    }
    controls.list.replaceChildren(...children);
  }

  async function reloadThread(conversationId, read, isCurrentRead) {
    const loaded = await store.conversation(conversationId);
    if (!isCurrentRead()) return;
    conversation = loaded;
    appliedThreadRead = read;
    const activeMessage = (id) => loaded.messages.some((message) => message.id === id && !message.deleted);
    if (!activeMessage(parentId)) {
      parentId = conversation.messages.find((message) => !message.deleted)?.id || null;
    }
    if (editing && !activeMessage(editing.id)) editing = null;
    if (scope === "mark") renderConversation();
    syncComposerContext();
  }

  async function refreshAfterWrite(generation, conversationId) {
    const active = isActiveConversation(generation, conversationId);
    const read = active ? ++threadReadOrder : null;
    if (read !== null) latestThreadRefresh = read;
    const isCurrentRead = () => read !== null && read === latestThreadRefresh && read >= appliedThreadRead &&
      isActiveConversation(generation, conversationId);
    const refreshed = await Promise.allSettled([
      active ? reloadThread(conversationId, read, isCurrentRead) : undefined,
      active && scope !== "mark" ? loadFeed(scope) : undefined,
      annotations.redraw(),
    ]);
    if (!isCurrentRead()) return null;
    return refreshed.every((result) => result.status === "fulfilled" && result.value !== false);
  }

  async function commitConversationWrite(write) {
    try {
      return { value: await write(), rootsRefreshed: true };
    } catch (error) {
      if (error?.code !== "message-roots-refresh") throw error;
      return { value: error.committedResult, rootsRefreshed: false };
    }
  }

  async function setScope(nextScope) {
    if (!["mark", "chapter", "book"].includes(nextScope)) return;
    scope = nextScope;
    invalidatePendingOpen();
    if (scope === "mark") {
      renderConversation();
      syncComposerContext();
      return;
    }
    feedConversations = null;
    controls.form.hidden = true;
    controls.orderControls.hidden = false;
    controls.list.textContent = "正在加载对话…";
    await loadFeed(nextScope);
  }

  async function loadFeed(requestedScope) {
    const generation = ++feedGeneration;
    const thread = threadGeneration;
    const conversationId = conversation?.id;
    const isCurrentFeed = () => generation === feedGeneration && scope === requestedScope &&
      isActiveConversation(thread, conversationId);
    try {
      const section = requestedScope === "chapter" ? anchorSection : null;
      const loaded = await store.conversations(editionId, section);
      if (!isCurrentFeed()) return;
      feedConversations = loaded;
      renderConversation();
    } catch {
      if (!isCurrentFeed()) return;
      if (feedConversations === null) {
        feedConversations = [];
        controls.list.textContent = "无法加载对话";
        report("无法加载对话", true);
      }
      return false;
    }
  }

  function highlightMessage(messageId, block = null) {
    if (!messageId) return;
    const card = controls.list.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`);
    if (!card) return;
    if (block) {
      const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
      card.scrollIntoView({ block, behavior: reducedMotion ? "auto" : "smooth" });
    }
    card.dataset.flash = "true";
    setTimeout(() => delete card.dataset.flash, 1200);
  }

  async function open(conversationId, ...openArgs) {
    const options = normalizeConversationOpenOptions(...openArgs);
    const openGeneration = ++scopeGeneration;
    pendingOpenGeneration = openGeneration;
    try {
      await window.athaEnsureMessageComposer?.();
      const read = ++threadReadOrder;
      const fetched = await store.conversation(conversationId);
      if (openGeneration !== scopeGeneration) return;
      const sameThread = isActiveConversation(threadGeneration, conversationId);
      const keepCurrent = sameThread && appliedThreadRead > read;
      const loaded = keepCurrent ? conversation : fetched;
      if (!validConversationTarget(loaded, editionId, options.expectedRootId)) {
        throw new Error("invalid-message-conversation");
      }
      pendingOpenGeneration = null;
      if (!sameThread) threadGeneration += 1;
      if (!keepCurrent) appliedThreadRead = read;
      scope = "mark";
      feedConversations = [];
      conversation = loaded;
      anchorSection = conversation.messages.find((message) => message.source)?.source?.section || null;
      parentId =
        conversation.messages.find((message) => message.id === options.replyParentId && !message.deleted)?.id ||
        conversation.messages.find((message) => !message.deleted)?.id ||
        null;
      const parent = conversation.messages.find((message) => message.id === parentId);
      const returnLabel = controls.overlay.hidden
        ? options.expectedRootId
          ? "返回阅读"
          : "返回笔记"
        : controls.close.getAttribute("aria-label") || "返回阅读";
      onConversationChange(conversation.id);
      controls.close.setAttribute("aria-label", returnLabel);
      controls.close.title = returnLabel;
      editing = options.edit
        ? conversation.messages.find(
            (message) => message.id === options.targetMessageId && !message.deleted,
          ) ?? parent
        : null;
      cancelCloseAnimation();
      controls.overlay.hidden = false;
      setFullscreen(false);
      renderConversation();
      controls.list.scrollTop = 0;
      if (editing) {
        composer()?.setValue(editing.contentJson, editing.text);
        setComposerContext(editing, "edit");
      } else {
        composer()?.clear();
        setComposerContext(parent);
      }
      closeTools();
      onLayoutChange();
      report(options.navigationFailed ? "当前原文位置已失效，可查看历史引用" : "", options.navigationFailed);
      requestAnimationFrame(() => {
        if (openGeneration !== scopeGeneration || controls.overlay.hidden) return;
        const plan = resolveConversationScrollPlan(loaded, options);
        if (plan.mode === "card") highlightMessage(plan.messageId, "center");
        else highlightMessage(plan.flashMessageId);
        if (options.focusMode === "composer") composer()?.focus();
        else controls.overlay.focus({ preventScroll: true });
      });
    } catch {
      if (openGeneration !== scopeGeneration) return;
      report("无法打开对话", true);
    } finally {
      if (pendingOpenGeneration === openGeneration) pendingOpenGeneration = null;
    }
  }

  async function showHistory(message) {
    const revisions = await store.revisions(message.id);
    controls.historyTitle.textContent = "修订历史";
    controls.historyContent.replaceChildren(
      ...revisions.map((revision) => {
        const article = document.createElement("article");
        const time = document.createElement("time");
        const body = document.createElement("div");
        time.dateTime = new Date(revision.createdAt).toISOString();
        time.textContent = new Date(revision.createdAt).toLocaleString();
        composer()?.render(body, revision.contentJson, revision.text || "仅标注原文");
        article.append(time, body);
        return article;
      }),
    );
    controls.historyDialog.showModal();
  }

  async function showRelations(message) {
    const relations = await store.relationships(message.id);
    controls.historyTitle.textContent = "引用关系";
    const section = (title, ids) => {
      const container = document.createElement("section");
      const heading = document.createElement("h3");
      const list = document.createElement("ul");
      heading.textContent = `${title}（${ids.length}）`;
      for (const id of ids) {
        const item = document.createElement("li");
        const related = conversation.messages.find((candidate) => candidate.id === id);
        if (related) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = messageLabel(related, conversation.messages.indexOf(related));
          button.addEventListener("click", () => {
            controls.historyDialog.close();
            controls.list
              .querySelector(`[data-message-id="${CSS.escape(id)}"]`)
              ?.scrollIntoView({ block: "center" });
          });
          item.append(button);
        } else item.textContent = "其他对话中的消息";
        list.append(item);
      }
      if (!ids.length) {
        const empty = document.createElement("li");
        empty.textContent = "无";
        list.append(empty);
      }
      container.append(heading, list);
      return container;
    };
    controls.historyContent.replaceChildren(
      section("引用了", relations.references),
      section("被引用", relations.referencedBy),
    );
    controls.historyDialog.showModal();
  }

  async function renderSnapshot(capture) {
    controls.snapshotContent.replaceChildren(await renderSnapshotElement(capture, store));
  }

  async function showSnapshots(message) {
    const captures = await store.sourceCaptures(message.id);
    const select = async (capture) => {
      await renderSnapshot(capture);
      for (const button of controls.snapshotVersions.querySelectorAll("button")) {
        button.setAttribute("aria-current", String(button.dataset.sourceId === capture.source.id));
      }
    };
    controls.snapshotVersions.replaceChildren(
      ...captures.map((capture, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.sourceId = capture.source.id;
        button.textContent = capture.current ? "当前引用" : `历史引用 ${index + 1}`;
        button.addEventListener("click", () => select(capture).catch(() => report("历史引用已损坏", true)));
        return button;
      }),
    );
    controls.snapshotDialog.showModal();
    await select(captures.find((capture) => capture.current) || captures.at(-1));
  }

  async function handleAction(button) {
    const message = conversation.messages.find((candidate) => candidate.id === button.dataset.messageId);
    if (!message) return;
    switch (button.dataset.messageAction) {
      case "reply":
        editing = null;
        parentId = message.id;
        composer()?.clear();
        setComposerContext(message);
        composer()?.focus();
        break;
      case "edit":
        editing = message;
        composer()?.setValue(message.contentJson, message.text);
        setComposerContext(message, "edit");
        composer()?.focus();
        break;
      case "delete": {
        const description = message.source
          ? "删除这段笔记后，对话将不再出现在笔记列表中。继续吗？"
          : "删除这条消息？";
        const confirmed = globalThis.athaConfirm
          ? await globalThis.athaConfirm({
              title: message.source ? "删除笔记" : "删除消息",
              description,
              confirmLabel: "删除",
              tone: "danger",
            })
          : globalThis.confirm(description);
        if (!confirmed) {
          break;
        }
        const deleteGeneration = threadGeneration;
        const targetConversationId = conversation.id;
        const { rootsRefreshed } = await commitConversationWrite(() => store.deleteMessage(message.id, message.revisionId));
        const refreshed = await refreshAfterWrite(deleteGeneration, targetConversationId);
        if (refreshed !== null && isActiveConversation(deleteGeneration, targetConversationId)) {
          const failure = !refreshed || !rootsRefreshed;
          report(failure ? "已删除，部分内容未刷新" : "已删除", failure);
        }
        break;
      }
      case "history":
        await showHistory(message);
        break;
      case "relations":
        await showRelations(message);
        break;
      case "snapshot":
        await showSnapshots(message);
        break;
      case "jump":
        if ((await annotations.go(message.id)).ok) close();
        break;
    }
  }

  function toggleMessageMenu(button) {
    const menu = document.getElementById(button.getAttribute("aria-controls"));
    if (!menu) return;
    if (menu.matches(":popover-open")) {
      menu.hidePopover();
      return;
    }
    menu.showPopover();
    const anchor = button.getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    menu.style.top = `${Math.max(8, Math.min(anchor.bottom + 4, innerHeight - bounds.height - 8))}px`;
    menu.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, innerWidth - bounds.width - 8))}px`;
    if (typeof globalThis.athaPositionFloating === "function") {
      const seq = ++messageMenuSeq;
      void globalThis.athaPositionFloating(anchor, menu, {
        placement: "bottom-end",
        offsetPx: 6,
        padding: 8,
        shouldApply: () => seq === messageMenuSeq && menu.matches(":popover-open"),
      });
    }
    menu.querySelector('button[role="menuitem"]')?.focus({ preventScroll: true });
  }

  function bind() {
    const setExportLabel = (label) => {
      controls.exportAllButton.querySelector("[data-export-label]").textContent = label;
    };
    controls.close.addEventListener("click", close);
    controls.fullscreen.addEventListener("click", () => {
      setFullscreen(controls.overlay.dataset.fullscreen !== "true");
    });
    controls.handle.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      controls.handle.setPointerCapture(event.pointerId);
      sheetDrag = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startHeight: controls.overlay.getBoundingClientRect().height,
        moved: false,
      };
    });
    controls.handle.addEventListener("pointermove", (event) => {
      if (!sheetDrag || event.pointerId !== sheetDrag.pointerId) return;
      const distance = sheetDrag.startY - event.clientY;
      if (Math.abs(distance) < 4 && !sheetDrag.moved) return;
      sheetDrag.moved = true;
      setFullscreen(false);
      const height = Math.max(280, Math.min(innerHeight, sheetDrag.startHeight + distance));
      controls.overlay.style.setProperty("--message-sheet-height", `${height}px`);
    });
    const finishSheetDrag = (event) => {
      if (!sheetDrag || event.pointerId !== sheetDrag.pointerId) return;
      if (!sheetDrag.moved) setFullscreen(true);
      sheetDrag = null;
    };
    controls.handle.addEventListener("pointerup", finishSheetDrag);
    controls.handle.addEventListener("pointercancel", () => (sheetDrag = null));
    controls.handle.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      setFullscreen(true);
    });
    for (const button of controls.scopeButtons) {
      button.addEventListener("click", () => setScope(button.dataset.messageScope));
    }
    for (const button of controls.orderButtons) {
      button.addEventListener("click", () => {
        order = button.dataset.messageOrder;
        if (scope !== "mark" && feedConversations !== null) renderConversation();
      });
    }
    const jumpToSource = async () => {
      const sourceMessage = conversation?.messages.find(
        (message) => message.source && !message.deleted,
      );
      if (!sourceMessage) return;
      try {
        if ((await annotations.go(sourceMessage.id)).ok) close();
        else report("无法返回原文", true);
      } catch {
        report("无法返回原文", true);
      }
    };
    controls.sourceJump.addEventListener("click", jumpToSource);
    controls.overlay.addEventListener("keydown", (event) => {
      if (
        (event.target instanceof Element && event.target.closest("dialog, [role='alertdialog']")) ||
        document.querySelector('[role="alertdialog"], [data-select-content], [data-atha-dialog], .message-card-menu:popover-open')
      ) {
        return;
      }
      if (event.key === "Escape") close();
    });
    for (const dialog of [controls.historyDialog, controls.snapshotDialog]) {
      let backdropDown = false;
      dialog?.addEventListener("pointerdown", (event) => {
        backdropDown = event.target === dialog;
      });
      dialog?.addEventListener("click", (event) => {
        const shouldClose = backdropDown && event.target === dialog;
        backdropDown = false;
        if (shouldClose) dialog.close();
      });
    }
    readingSurface.addEventListener("pointerdown", () => {
      if (controls.overlay.hidden) {
        cancelPendingOpen();
        return;
      }
      invalidateThread();
      hideOverlayWithMotion();
    });
    controls.exportAllButton.addEventListener("click", async () => {
      try {
        if (!(await store.export(editionId, null))) return;
        setExportLabel("已导出");
        setTimeout(() => setExportLabel("导出笔记"), 1600);
      } catch {
        setExportLabel("导出失败");
        setTimeout(() => setExportLabel("导出笔记"), 1600);
      }
    });
    controls.list.addEventListener("click", (event) => {
      if (event.target.closest(".message-card-body a")) {
        event.preventDefault();
        return;
      }
      if (event.target.closest("button[data-message-source-jump]")) {
        jumpToSource();
        return;
      }
      const conversationButton = event.target.closest("button[data-conversation-open]");
      if (conversationButton) {
        const messageId = conversationButton.dataset.messageId || null;
        const source = conversationButton.classList.contains("message-feed-source");
        open(conversationButton.dataset.conversationOpen, {
          scrollTarget: source ? "source" : "message",
          targetMessageId: source ? null : messageId,
          replyParentId: messageId,
          focusMode: "dialog",
        });
        return;
      }
      const menuButton = event.target.closest("button[data-message-menu]");
      if (menuButton) {
        toggleMessageMenu(menuButton);
        return;
      }
      const target = event.target.closest("button[data-message-target]");
      if (target) {
        highlightMessage(target.dataset.messageTarget, "center");
        return;
      }
      const button = event.target.closest("button[data-message-action]");
      if (button) {
        button.closest("[popover]")?.hidePopover();
        const actionGeneration = threadGeneration;
        const targetConversationId = conversation?.id;
        handleAction(button).catch(() => {
          if (isActiveConversation(actionGeneration, targetConversationId)) report("操作失败，请重试", true);
        });
      }
    });
    controls.cancelEdit.addEventListener("click", resetComposer);
    controls.form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (scope !== "mark" || controls.overlay.hidden) return;
      const editor = composer();
      if (!editor) return;
      const submittedDraft = editor.draftVersion();
      if (submittingDrafts.has(submittedDraft)) return;
      const value = editor.value();
      const targetConversationId = conversation?.id;
      if (!value?.text || !targetConversationId) return;
      const submitGeneration = threadGeneration;
      const targetEditing = editing;
      const targetParentId = parentId;
      const sameContext = () =>
        isActiveConversation(submitGeneration, targetConversationId) &&
        composer() === editor &&
        editing === targetEditing &&
        parentId === targetParentId;
      const sameDraft = () => sameContext() && editor.draftVersion() === submittedDraft;
      submittingDrafts.add(submittedDraft);
      let committed;
      try {
        if (targetEditing) {
          committed = await commitConversationWrite(() =>
            store.revise(targetEditing.id, targetEditing.revisionId, value.text, value.richText),
          );
        } else {
          if (!targetParentId) throw new Error("missing-message-parent");
          committed = await commitConversationWrite(() =>
            store.reply({
              conversationId: targetConversationId,
              replyToMessageId: targetParentId,
              text: value.text,
              richText: value.richText,
              referenceIds: [],
            }),
          );
        }
      } catch {
        if (sameDraft()) report("保存失败，请重试", true);
        return;
      } finally {
        submittingDrafts.delete(submittedDraft);
      }
      if (sameDraft()) {
        resetComposer();
        report("已保存");
      } else if (targetEditing && sameContext()) {
        // The next draft still edits this message, but its base is our own committed revision.
        editing = { ...targetEditing, revisionId: committed.value.revisionId };
      }
      const refreshed = await refreshAfterWrite(submitGeneration, targetConversationId);
      if (refreshed !== null && isActiveConversation(submitGeneration, targetConversationId)) {
        if (!refreshed) report("消息已保存，未能刷新对话", true);
        else if (!committed.rootsRefreshed) report("消息已保存，未能刷新笔记列表", true);
      }
    });
  }

  return Object.freeze({ bind, open, cancelPendingOpen });
}
