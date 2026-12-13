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
