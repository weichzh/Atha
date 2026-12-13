import type { MessageView, SourceAnchorInput, SourceSnapshotInput } from "../../messages.ts";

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

export function composerDraftKey(
  edition: string,
  source: SelectionDraft | null,
  edit: Pick<MessageView, "id" | "revisionId"> | null,
  rootId: string | null,
) {
  if (source) return draftKey(edition, `source:${source.anchor.canonicalLocator}`);
  if (edit) return draftKey(edition, `edit:${edit.id}:${edit.revisionId}`);
  return draftKey(edition, `reply:${rootId}`);
}

export type StoredDraft = { key: string; row: string };

export function loadDraft(key: string) {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  const draft: NoteDraft = JSON.parse(raw);
  if (!(draft.mode === "visual" || draft.mode === "markdown") ||
      typeof draft.body !== "string" || typeof draft.preview !== "string" || !Number.isFinite(draft.savedAt) ||
      !Array.isArray(draft.references) || draft.references.some(ref => typeof ref.id !== "string" || typeof ref.label !== "string") ||
      (draft.reply && [draft.reply.rootId, draft.reply.id, draft.reply.preview].some(field => typeof field !== "string")) ||
      (draft.source && (typeof draft.source.text !== "string" || !draft.source.snapshot ||
        !key.endsWith(`.source:${draft.source.anchor.canonicalLocator}`)))) throw new Error("invalid-note-draft");
  return { draft, stored: { key, row: raw } };
}

export function readDraft(key: string): NoteDraft | null {
  return loadDraft(key)?.draft ?? null;
}

export function discardDraft(key: string) {
  localStorage.removeItem(key);
}

let lastSavedAt = 0;

export function saveDraft(key: string, context: DraftContext, mode: NoteDraft["mode"], body: string, preview: string): StoredDraft | null {
  if (!preview.length) {
    discardDraft(key);
    return null;
  }
  lastSavedAt = Math.max(Date.now(), lastSavedAt + 1);
  const draft: NoteDraft = { ...context, mode, body, preview: preview.slice(0, 60), savedAt: lastSavedAt };
  const row = JSON.stringify(draft);
  localStorage.setItem(key, row);
  return { key, row };
}

export function draftContextSignature(context: DraftContext) {
  return JSON.stringify([context.reply, context.references]);
}

export async function submitDraft(sent: StoredDraft | null, write: () => Promise<boolean> | boolean) {
  try {
    if (!(await write())) return "cancelled";
  } catch {
    return "write-failed";
  }
  if (!sent) return "unchanged";
  try {
    if (localStorage.getItem(sent.key) !== sent.row) return "unchanged";
    discardDraft(sent.key);
    return "cleared";
  } catch {
    return "cleanup-failed";
  }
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
