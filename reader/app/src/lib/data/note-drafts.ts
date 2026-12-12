import type { SourceAnchorInput, SourceSnapshotInput } from "../../messages.ts";

export type SelectionDraft = { text: string; anchor: SourceAnchorInput; snapshot: SourceSnapshotInput };
export type DraftContext = {
  source: SelectionDraft | null;
  reply: { id: string; preview: string; rootId: string } | null;
  references: { id: string; label: string }[];
};

export interface NoteDraft extends DraftContext {
  mode: "visual" | "markdown";
  body: string;
  preview: string;
  savedAt: number;
}

export function draftKey(edition: string, target: string) {
  return `atha.draft.v1.${edition}.${target}`;
}

export function readDraft(key: string): NoteDraft | null {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  const draft: NoteDraft = JSON.parse(raw);
  if (!(draft.mode === "visual" || draft.mode === "markdown") ||
      typeof draft.body !== "string" || typeof draft.preview !== "string" || !Number.isFinite(draft.savedAt) ||
      !Array.isArray(draft.references) || draft.references.some(ref => typeof ref.id !== "string" || typeof ref.label !== "string") ||
      (draft.reply && [draft.reply.rootId, draft.reply.id, draft.reply.preview].some(field => typeof field !== "string")) ||
      (draft.source && (typeof draft.source.text !== "string" || !draft.source.snapshot ||
        !key.endsWith(`.source:${draft.source.anchor.canonicalLocator}`)))) throw new Error("invalid-note-draft");
  return draft;
}

export function selectionDrafts(edition: string) {
  const prefix = draftKey(edition, "source:");
  const drafts: NoteDraft[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const draft = readDraft(key);
      if (draft?.source) drafts.push(draft);
    } catch {
      continue;
    }
  }
  return drafts.sort((a, b) => b.savedAt - a.savedAt);
}
