<script lang="ts">
  import {
    discardDraft, draftContextSignature, loadDraft, saveDraft, submitDraft,
    type DraftContext, type StoredDraft,
  } from "../data/note-drafts.ts";
  import Overlay from "./ui/Overlay.svelte";
  import MaterialTextField from "./ui/TextField.svelte";
  import MaterialTextArea from "./ui/TextArea.svelte";
  import InputChip from "./ui/InputChip.svelte";
  import MaterialButton from "./ui/Button.svelte";
  import { Editor, type JSONContent } from "@tiptap/core";
  import FluentIcon from "./ui/FluentIcon.svelte";

  import { onDestroy, onMount, untrack } from "svelte";
  import { isSafeMessageLink, messageExtensions } from "../../message-editor.ts";
  import { createMessageMarkdownCodec } from "../../message-markdown.ts";
  import type { RichTextInput } from "../../messages.ts";
  import { extractMessageDocJson } from "../data/message-doc.ts";
  import type { ComposerSubmitPayload } from "../types.ts";

  interface Props {
    placeholder?: string;
    draftKey: string;
    context: DraftContext;
    restoreContext: (context: DraftContext) => void;
    onDraftChange: () => void;
    sealDraftOnSubmit?: boolean;
    initialText?: string;
    initialContentJson?: string;
    replyChipLabel?: string | null;
    referenceChipLabels?: { id: string; label: string }[];
    editingLabel?: string | null;
    submitLabel?: string;
    onClearReply: () => void;
    onRemoveReference: (id: string) => void;
    onCancelEdit: () => void;
    onSubmit: (payload: ComposerSubmitPayload, acceptReply: () => boolean) => Promise<boolean> | boolean;
  }

  let {
    draftKey, context, restoreContext, onDraftChange,
    sealDraftOnSubmit = false,
    placeholder = "写下笔记或回复…",
    initialText = "",
    initialContentJson = "",
    replyChipLabel = null,
    referenceChipLabels = [],
    editingLabel = null,
    submitLabel = "发送",
    onClearReply,
    onRemoveReference,
    onCancelEdit,
    onSubmit,
  }: Props = $props();

  let editorEl = $state<HTMLDivElement | null>(null);
  let editor = $state<Editor | null>(null);
  let codec: ReturnType<typeof createMessageMarkdownCodec> | null = null;

  let mode = $state<"visual" | "markdown">("visual");
  let markdownSource = $state("");
  let markdownError = $state<string | null>(null);
  let expanded = $state(false);
  let showFormatBar = $state(false);
  const formatOptions = { heading: { level: 2 }, bold: undefined, italic: undefined,
    blockquote: undefined, bulletList: undefined, link: undefined };
  let activeFormats = $state<string[]>([]);
  let submitting = $state(false);
  let editingLocked = $state(false);
  let saved = $state(false);
  let saveError = $state("");
  let stored: StoredDraft | null = null;
  let revision = 0;
  let contextSignature: string | null = null;
  let activeKey = "";
  let hasContent = $state(false);

  // Safe link dialog; use the same URL validation as the editor.
  let linkDialogOpen = $state(false);
  let linkUrl = $state("https://");
  let linkError = $state<string | null>(null);

  function parseInitialDoc(): JSONContent | string {
    const parsed = extractMessageDocJson(initialContentJson);
    if (parsed) return parsed as JSONContent;
    return initialText
      ? {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: initialText }] }],
        }
      : "";
  }

  function pruneEmptyParagraphs(doc: JSONContent): JSONContent {
    const content = (doc.content ?? []).filter(
      (node) => !(node.type === "paragraph" && (!node.content || node.content.length === 0)),
    );
    if (content.length === 0) {
      return { type: "doc", content: [{ type: "paragraph" }] };
    }
    return { ...doc, content };
  }

  function extractPlainTextFromDoc(doc: JSONContent): string {
    const lines: string[] = [];
    for (const node of doc.content ?? []) {
      const parts: string[] = [];
      const walk = (n: JSONContent) => {
        if (n.text) parts.push(n.text);
        if (n.type === "hardBreak") parts.push("\n");
        if (Array.isArray(n.content)) n.content.forEach(walk);
      };
      walk(node);
      if (parts.length) lines.push(parts.join(""));
    }
    return lines.join("\n").trim();
  }

  function updateHasContent() {
    if (mode === "markdown") {
      hasContent = markdownSource.trim().length > 0;
    } else if (editor) {
      hasContent = editor.getText().trim().length > 0;
    } else {
      hasContent = false;
    }
  }

  function persist() {
    if (!editor || draftKey !== activeKey) return;
    revision++;
    contextSignature = draftContextSignature(context);
    const preview = mode === "markdown" ? markdownSource : editor.getText();
    const body = mode === "markdown" ? markdownSource : JSON.stringify(editor.getJSON());
    try {
      stored = saveDraft(activeKey, context, mode, body, preview);
      saved = !!stored;
      saveError = "";
      onDraftChange();
    } catch {
      stored = null;
      saveError = "草稿未保存到本机，请先复制正文或发送。";
    }
  }

  function discard() {
    try {
      discardDraft(activeKey);
      contextSignature = null;
      stored = null;
      saved = false;
      saveError = "";
      markdownSource = "";
      mode = "visual";
      editor?.commands.setContent(parseInitialDoc(), { emitUpdate: false });
      restoreContext({ reply: null, references: [], source: null });
      updateHasContent();
      onDraftChange();
    } catch {
      saveError = "未能清除本机草稿。";
    }
  }

  function handleSubmitKey(event: KeyboardEvent, composing = false) {
    if (event.key !== "Enter" || event.isComposing || composing || event.keyCode === 229) return false;
    const shortcut = event.metaKey || event.ctrlKey;
    const quickSend = mode === "visual" && !expanded && !event.shiftKey && !event.altKey &&
      window.matchMedia("(pointer: fine)").matches;
    if (!shortcut && !quickSend) return false;
    event.preventDefault();
    if (!event.repeat) void handleSend();
    return true;
  }

  function formatActive(type: keyof typeof formatOptions) {
    return mode === "visual" && activeFormats.includes(type);
  }

  onMount(() => {
    if (!editorEl) return;
    const instance = new Editor({
      element: editorEl,
      extensions: messageExtensions,
      content: parseInitialDoc(),
      editorProps: {
        attributes: {
          class: "atha-tiptap-body",
          role: "textbox",
          "aria-label": placeholder,
          "aria-multiline": "true",
        },
        handleKeyDown: (view, event) => handleSubmitKey(event, view.composing),
      },
      onTransaction: ({ editor }) => untrack(() => {
        activeFormats = Object.entries(formatOptions)
          .filter(([name, attrs]) => editor.isActive(name, attrs))
          .map(([name]) => name);
      }),
      onUpdate: () => {
        updateHasContent();
        persist();
      },
    });
    editor = instance;
    codec = createMessageMarkdownCodec(instance.schema);
    updateHasContent();
  });

  let lastPropSig = "";
  $effect(() => {
    const sig = `${draftKey}:${editingLabel ?? ""}:${initialText}:${initialContentJson}`;
    const ed = editor;
    if (!ed || sig === lastPropSig) return;
    lastPropSig = sig;
    untrack(() => {
      mode = "visual";
      markdownSource = "";
      markdownError = null;
      expanded = false;
      showFormatBar = false;
      activeKey = draftKey;
      contextSignature = null;
      stored = null;
      saveError = "";
      saved = false;
      ed.commands.setContent(parseInitialDoc(), { emitUpdate: false });
      try {
        const loaded = loadDraft(activeKey);
        if (loaded) {
          const { draft } = loaded;
          if (draft.mode === "markdown") {
            markdownSource = draft.body;
            mode = "markdown";
          } else {
            const doc = ed.schema.nodeFromJSON(JSON.parse(draft.body));
            doc.check();
            if (doc.type !== ed.schema.topNodeType) throw new Error("invalid-document");
            ed.commands.setContent(doc.toJSON(), { emitUpdate: false });
          }
          stored = loaded.stored;
          contextSignature = draftContextSignature(draft);
          restoreContext(draft);
          saved = true;
        }
      } catch {
        saveError = "无法读取本机草稿，请检查本地存储。";
      }
      updateHasContent();
    });
  });

  $effect(() => {
    const current = context;
    const key = draftKey;
    untrack(() => {
      if (contextSignature !== null && activeKey === key && contextSignature !== draftContextSignature(current)) persist();
    });
  });

  onDestroy(() => {
    editor?.destroy();
  });

  function toggleMode() {
    if (!editor || !codec) return;
    markdownError = null;
    if (mode === "visual") {
      try {
        const cleaned = pruneEmptyParagraphs(editor.getJSON());
        markdownSource = codec.serialize(cleaned);
        mode = "markdown";
      } catch {
        markdownError = "当前内容包含无法映射的段落结构，请检查后重试。";
      }
    } else {
      try {
        const parsed = codec.parse(markdownSource);
        editor.commands.setContent(parsed, { emitUpdate: false });
        mode = "visual";
        updateHasContent();
      } catch {
        markdownError = "仅支持段落、三级以内标题、列表、引用、粗体、斜体和 http(s):// 安全链接。";
      }
    }
    persist();
  }

  function openLinkModal() {
    linkError = null;
    const existingHref = editor?.getAttributes("link")?.href;
    linkUrl = typeof existingHref === "string" && existingHref ? existingHref : "https://";
    linkDialogOpen = true;
  }

  function submitLinkModal(event: SubmitEvent) {
    event.preventDefault();
    const trimmed = linkUrl.trim();
    if (!isSafeMessageLink(trimmed)) {
      linkError = "链接必须以 http:// 或 https:// 开头。";
      return;
    }
    if (mode === "markdown") {
      markdownSource = `${markdownSource}${markdownSource ? " " : ""}[${trimmed}](${trimmed})`;
      updateHasContent();
      persist();
      linkDialogOpen = false;
      return;
    }
    if (!editor) return;
    const { from, to } = editor.state.selection;
    if (from === to) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: trimmed,
          marks: [{ type: "link", attrs: { href: trimmed } }],
        })
        .run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href: trimmed }).run();
    }
    linkDialogOpen = false;
    updateHasContent();
  }

  async function handleSend() {
    if (submitting || !editor || !codec) return;
    markdownError = null;

    let documentJson: JSONContent;
    let plainText: string;

    if (mode === "markdown") {
      try {
        documentJson = codec.parse(markdownSource);
        plainText = extractPlainTextFromDoc(documentJson);
      } catch {
        markdownError = "Markdown 中包含不支持的语法或不安全链接（仅支持 http(s)://）。";
        return;
      }
    } else {
      documentJson = pruneEmptyParagraphs(editor.getJSON());
      plainText = editor.getText().trim();
    }

    if (!plainText) return;
    const sent = { editor, doc: editor.state.doc, mode, markdown: markdownSource, key: draftKey, stored, revision };
    let accepted = sealDraftOnSubmit;
    function acceptReply() {
      if (revision !== sent.revision) return false;
      contextSignature = draftContextSignature({ source: null, reply: null, references: [] });
      accepted = true;
      return true;
    }
    submitting = true;
    editingLocked = sealDraftOnSubmit;
    if (editingLocked) sent.editor.setEditable(false, false);
    try {
      const richText: RichTextInput = {
        schema: 1,
        document: documentJson as Record<string, unknown>,
      };
      const result = await submitDraft(sent.stored, () => onSubmit({ text: plainText, richText }, acceptReply));
      if (result === "cancelled") return;
      if (result === "write-failed") {
        if (draftKey === sent.key) markdownError = "发送失败，草稿已保留";
        return;
      }
      if (result === "cleared") onDraftChange();
      if (!accepted || revision !== sent.revision || editor !== sent.editor || editor.isDestroyed || draftKey !== sent.key ||
        mode !== sent.mode || markdownSource !== sent.markdown || !editor.state.doc.eq(sent.doc)) return;
      saveError = result === "cleanup-failed" ? "消息已保存，本机草稿未清除。" : "";
      stored = null;
      contextSignature = null;
      saved = result === "cleanup-failed";
      editor.commands.clearContent(false);
      markdownSource = "";
      mode = "visual";
      expanded = false;
      showFormatBar = false;
      updateHasContent();
    } finally {
      if (editingLocked && !sent.editor.isDestroyed) sent.editor.setEditable(true, false);
      editingLocked = false;
      submitting = false;
    }
  }
</script>

<div class="composer-card" class:expanded aria-busy={submitting}>
  {#if saveError}<div role="alert">{saveError}</div>{/if}
  {#if editingLabel || replyChipLabel || referenceChipLabels.length > 0}
    <div class="composer-chips">
      {#if editingLabel}
        <InputChip label={`正在编辑 · ${editingLabel}`} removeLabel="取消编辑" remove={onCancelEdit} />
      {/if}
      {#if replyChipLabel}
        <InputChip label={`回复 · ${replyChipLabel}`} removeLabel="取消回复" remove={onClearReply} />
      {/if}
      {#each referenceChipLabels as ref (ref.id)}
        <InputChip label={`引用 · ${ref.label}`} removeLabel="移除引用"
          remove={() => onRemoveReference(ref.id)} />
      {/each}
    </div>
  {/if}

  {#if markdownError}
    <div class="composer-error" role="alert">{markdownError}</div>
  {/if}

  <div class="composer-line">
    <div class="composer-pill" class:markdown={mode === "markdown"}>
      <MaterialButton kind="icon" variant="standard" class="format-toggle" type="button" aria-label="排版工具" aria-controls="message-format-tools" aria-expanded={showFormatBar} disabled={editingLocked} onclick={() => (showFormatBar = !showFormatBar)}
      >
        <FluentIcon name="text-font" size={19} />
      </MaterialButton>
      <div class="editor-area">
        {#if mode === "visual" && !hasContent}
          <span class="composer-placeholder" aria-hidden="true">{placeholder}</span>
        {/if}
        <div
          bind:this={editorEl}
          class="tiptap-mount"
          hidden={mode === "markdown"}
        ></div>
        {#if mode === "markdown"}
          <MaterialTextArea class="markdown-textarea" label="Markdown 源码" rows={3}
            readonly={editingLocked} bind:value={markdownSource}
            oninput={() => { updateHasContent(); persist(); }} onkeydown={(event) => handleSubmitKey(event)}
            placeholder="支持 **粗体**、*斜体*、> 引用、## 标题、[链接](https://...)…" />
        {/if}
      </div>
    </div>
    <MaterialButton variant="filled" class="send-btn" type="button" aria-label={submitLabel} title={submitting ? "发送中…" : submitLabel} disabled={!hasContent || submitting} onclick={() => void handleSend()}
    >
      <FluentIcon name="arrow-up" size={20} />
    </MaterialButton>
  </div>

  <div id="message-format-tools" class="composer-toolbar" inert={editingLocked} hidden={!showFormatBar}>
    <div class="format-tools">
      {#if saved && !context.source}
        <MaterialButton variant="text" disabled={submitting} onclick={discard}>放弃草稿</MaterialButton>
      {/if}
      <MaterialButton kind="icon" variant={formatActive("heading") ? "tonal" : "standard"} class={["tool-btn", (formatActive("heading")) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={formatActive("heading")} disabled={mode === "markdown"} aria-label="标题" title="标题" onclick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
      >
        <FluentIcon name="text-header-2" size={15} />
      </MaterialButton>
      <MaterialButton kind="icon" variant={formatActive("bold") ? "tonal" : "standard"} class={["tool-btn", (formatActive("bold")) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={formatActive("bold")} disabled={mode === "markdown"} aria-label="粗体" title="粗体" onclick={() => editor?.chain().focus().toggleBold().run()}
      >
        <FluentIcon name="text-bold" size={15} />
      </MaterialButton>
      <MaterialButton kind="icon" variant={formatActive("italic") ? "tonal" : "standard"} class={["tool-btn", (formatActive("italic")) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={formatActive("italic")} disabled={mode === "markdown"} aria-label="斜体" title="斜体" onclick={() => editor?.chain().focus().toggleItalic().run()}
      >
        <FluentIcon name="text-italic" size={15} />
      </MaterialButton>
      <MaterialButton kind="icon" variant={formatActive("blockquote") ? "tonal" : "standard"} class={["tool-btn", (formatActive("blockquote")) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={formatActive("blockquote")} disabled={mode === "markdown"} aria-label="引用" title="引用" onclick={() => editor?.chain().focus().toggleBlockquote().run()}
      >
        <FluentIcon name="text-quote" size={15} />
      </MaterialButton>
      <MaterialButton kind="icon" variant={formatActive("bulletList") ? "tonal" : "standard"} class={["tool-btn", (formatActive("bulletList")) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={formatActive("bulletList")} disabled={mode === "markdown"} aria-label="列表" title="无序列表" onclick={() => editor?.chain().focus().toggleBulletList().run()}
      >
        <FluentIcon name="text-bullet-list" size={15} />
      </MaterialButton>
      <MaterialButton kind="icon" variant={formatActive("link") ? "tonal" : "standard"} class={["tool-btn", (formatActive("link")) ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={formatActive("link")} aria-label="插入链接" title="插入安全链接" onclick={openLinkModal}
      >
        <FluentIcon name="link" size={15} />
      </MaterialButton>
    </div>

    <div class="right-tools">
      <MaterialButton variant={mode === "markdown" ? "tonal" : "text"} class={["mode-btn", (mode === "markdown") ? "active" : ""].filter(Boolean).join(" ")} type="button" aria-pressed={mode === "markdown"} aria-label="切换 Markdown 源码模式" onclick={toggleMode}
      >
        <FluentIcon name="code" size={14} />
        <span>{mode === "markdown" ? "可视化" : "Markdown"}</span>
      </MaterialButton>
      <MaterialButton kind="icon" variant="standard" class="tool-btn" type="button" aria-label={expanded ? "收起编辑器" : "展开编辑器"} aria-expanded={expanded} onclick={() => (expanded = !expanded)}
      >
        {#if expanded}
          <FluentIcon name="arrow-minimize" size={14} />
        {:else}
          <FluentIcon name="arrow-maximize" size={14} />
        {/if}
      </MaterialButton>
    </div>
  </div>
</div>

<Overlay bind:open={linkDialogOpen} label="插入安全链接" headline="插入安全链接" size="small">
            <p class="dialog-sub">
              为防止脚本注入，仅接收以 http:// 或 https:// 开头的外部链接。
            </p>
            <form class="link-form" onsubmit={submitLinkModal}>
              <MaterialTextField
                type="text"
                aria-label="链接地址"
                bind:value={linkUrl}
                placeholder="https://example.com"
              />
              {#if linkError}
                <p class="link-err" role="alert">{linkError}</p>
              {/if}
              <div class="link-actions">
                <MaterialButton variant="tonal" type="button" onclick={() => (linkDialogOpen = false)}>
                  取消
                </MaterialButton>
                <MaterialButton variant="filled" type="submit">确定插入</MaterialButton>
              </div>
            </form>
</Overlay>

<style>
  .composer-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .composer-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    max-height: 5.5rem;
    overflow: auto;
  }

  .composer-toolbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    padding: 4px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
  }

  .composer-toolbar[hidden] {
    display: none;
  }

  .format-tools,
  .right-tools {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px;
  }

  .composer-error {
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
    font-size: 12.5px;
  }

  .composer-line,
  .composer-pill {
    display: flex;
    align-items: flex-end;
  }

  .composer-line {
    gap: 8px;
  }

  .composer-pill { flex: 1; min-inline-size: 0; }

  .composer-pill:not(.markdown) {
    border-radius: var(--radius-md);
    background: var(--bg-well);
  }

  .composer-pill:not(.markdown):focus-within { background: var(--bg-well-hover); }
  .composer-pill:not(.markdown):has(.editor-area :global(:focus-visible)) {
    background: var(--focus-fill);
  }
  @media (forced-colors: active) {
    .composer-pill:not(.markdown):has(.editor-area :global(:focus-visible)) {
      forced-color-adjust: none;
      color: HighlightText;
      --ink-muted: HighlightText;
      --ink-secondary: HighlightText;
    }
  }

  .editor-area {
    position: relative;
    flex: 1;
    min-inline-size: 0;
    max-block-size: min(8.5rem, 24dvh);
    padding-inline-end: 10px;
    overflow: auto;
    overscroll-behavior: contain;
    font-size: 14px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }

  .editor-area :global(.ProseMirror) {
    min-height: 44px;
    padding: 11px 0;
  }

  .composer-placeholder {
    position: absolute;
    inset: 11px 0 auto;
    color: var(--ink-muted);
    pointer-events: none;
  }

  .expanded .editor-area {
    max-block-size: min(17rem, 38dvh);
  }

  .expanded .editor-area :global(:is(.ProseMirror, .markdown-textarea)) {
    min-height: min(11rem, 32dvh);
  }

  .editor-area :global(.markdown-textarea) { font-family: var(--font-mono); }

  .link-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .link-err {
    margin: 0;
    font-size: 12.5px;
    color: var(--danger);
  }

  .link-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
</style>
