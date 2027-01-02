import { getSchema } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { messageExtensions } from "../../message-editor.ts";
import { createMessageMarkdownCodec } from "../../message-markdown.ts";
import type { MessageView } from "../../messages.ts";
import type { ComposerSubmitPayload } from "../types.ts";
import { docHasRichFormatting, extractMessageDocJson, extractMessageFallbackText } from "./message-doc.ts";

let cachedSchema: Schema | null = null;
let cachedCodec: ReturnType<typeof createMessageMarkdownCodec> | null = null;

function getCodec() {
  if (!cachedSchema || !cachedCodec) {
    cachedSchema = getSchema(messageExtensions);
    cachedCodec = createMessageMarkdownCodec(cachedSchema);
  }
  return { schema: cachedSchema, codec: cachedCodec };
}

export function buildComposerPayload(raw: string): ComposerSubmitPayload | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const { schema, codec } = getCodec();
    const doc = codec.parse(trimmed);
    const node = schema.nodeFromJSON(doc);
    const plainText = node.textBetween(0, node.content.size, "\n\n", "\n").trim() || trimmed;
    const richText = docHasRichFormatting(doc)
      ? { schema: 1 as const, document: doc as Record<string, unknown> }
      : null;
    return { text: plainText, richText };
  } catch {
    return { text: trimmed, richText: null };
  }
}

export function messageToEditableText(message: Pick<MessageView, "text" | "contentJson">): string {
  const doc = extractMessageDocJson(message.contentJson);
  if (doc && docHasRichFormatting(doc)) {
    try {
      return getCodec().codec.serialize(doc);
    } catch {
      // Fall back to plain text when serialization fails
    }
  }
  return extractMessageFallbackText(message.contentJson, message.text);
}

export function formatNoteTime(timestampMs: number, nowMs = Date.now()): string {
  const date = new Date(timestampMs);
  const now = new Date(nowMs);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const sameYear = date.getFullYear() === now.getFullYear();
  const sameDay = sameYear && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  if (sameYear) return `${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}
