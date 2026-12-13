import { getSchema } from "@tiptap/core";
import { invoke } from "@tauri-apps/api/core";
import type { ConversationView, EditionInput, MessageClient, MessageView } from "../../messages.ts";
import { messageExtensions } from "../../message-editor.ts";
import { createMessageMarkdownCodec } from "../../message-markdown.ts";
import { extractMessageDocJson } from "./message-doc.ts";
import { isTauriRuntime } from "./runtime.ts";

function literal(text: string) {
  return text.replace(/\r\n?/g, "\n").replace(/[\\`*_[\]{}()#>!|~+<>$&-]/gu, c => "&#" + c.codePointAt(0) + ";");
}

function messageText(message: MessageView, codec: ReturnType<typeof createMessageMarkdownCodec>) {
  const document = extractMessageDocJson(message.contentJson);
  if (document) {
    try {
      return codec.serialize(document).replaceAll("<", "&lt;").replaceAll("![", "&#33;[");
    } catch {
      return literal(message.text);
    }
  }
  return literal(message.text);
}

export function messageAddress(edition: string, id: string) {
  return "atha://message/" + edition + "/" + id;
}

export function notesMarkdown(edition: EditionInput, conversations: ConversationView[], chapter: (section: string) => string) {
  const codec = createMessageMarkdownCodec(getSchema(messageExtensions));
  const title = literal(edition.title).replaceAll("\n", " ");
  const lines = ["# " + title, ""];
  if (edition.authors.length) lines.push("作者：" + literal(edition.authors.join("、")).replaceAll("\n", " "), "");
  lines.push("将消息链接复制到 Atha 的「记忆」搜索框，可定位原记录。", "");
  const address = (id: string) => messageAddress(edition.contentVersion, id);
  for (const conversation of conversations) {
    const root = conversation.messages[0];
    if (conversation.editionId !== edition.contentVersion || root?.deleted || !root?.source) continue;
    lines.push("## " + literal(chapter(root.source.section)).replaceAll("\n", " "), "",
      "> " + literal(root.source.selectedText).replaceAll("\n", "\n> "), "");
    const depths = new Map<string, number>();
    const deleted = new Set(conversation.messages.filter(m => m.deleted).map(m => m.id));
    for (const message of conversation.messages) {
      const parent = message.replyToMessageId;
      const depth = parent ? (depths.get(parent) ?? 0) + 1 : 0;
      depths.set(message.id, depth);
      if (message.deleted) continue;
      const kind = depth ? "回复 · 第 " + depth + " 层" : message.kind === "source-only" ? "标注" : "笔记";
      const time = new Date(message.createdAt).toISOString();
      const link = "[回到消息](" + address(message.id) + ")";
      lines.push("### " + kind + " · " + time, "", link, "");
      if (parent) lines.push(deleted.has(parent) ? "上级消息已删除" : "[回复的消息](" + address(parent) + ")", "");
      if (message.text) lines.push(messageText(message, codec), "");
      for (const ref of message.referencePreviews) {
        if (!ref.deleted) lines.push("[引用：" + literal(Array.from(ref.text).slice(0, 80).join("")).replaceAll("\n", " ") + "](" + address(ref.id) + ")", "");
      }
    }
  }
  return lines.join("\n");
}

export async function exportNotesMarkdown(
  client: Pick<MessageClient, "edition" | "conversation" | "conversations">,
  editionId: string,
  conversationId: string | null,
  chapter: (section: string) => string,
): Promise<boolean | null> {
  const edition = await client.edition(editionId);
  const conversations = conversationId
    ? [await client.conversation(conversationId)]
    : await client.conversations(editionId);
  if (!conversations.some(conv => conv.editionId === editionId && !conv.messages[0]?.deleted && conv.messages[0]?.source)) {
    return null;
  }
  return saveNotesMarkdown(notesMarkdown(edition, conversations, chapter));
}

async function saveNotesMarkdown(markdown: string) {
  if (isTauriRuntime()) return invoke<boolean>("message_save_markdown", { markdown });
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
  anchor.download = "Atha-笔记.md";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  return true;
}
