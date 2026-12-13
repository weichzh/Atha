import type { MessageClient, MessageView } from "../../messages.ts";
import type { ComposerSubmitPayload } from "../types.ts";
import { submitDraftResult, type DraftContext, type StoredDraft } from "./note-drafts.ts";

type ThreadClient = Pick<MessageClient, "revise" | "reply">;

export type ThreadTarget =
  | { kind: "edit"; message: Pick<MessageView, "id" | "revisionId"> }
  | { kind: "reply"; conversationId: string; rootId: string; reply: DraftContext["reply"]; references: DraftContext["references"] };

export async function submitThreadNote(
  client: ThreadClient,
  target: ThreadTarget,
  payload: ComposerSubmitPayload,
  refresh: () => Promise<unknown>,
): Promise<"refreshed" | "refresh-failed"> {
  if (target.kind === "edit") {
    await client.revise(target.message.id, target.message.revisionId, payload.text, payload.richText);
  } else {
    await client.reply({
      conversationId: target.conversationId,
      replyToMessageId: target.reply?.id ?? target.rootId,
      text: payload.text,
      richText: payload.richText,
      referenceIds: target.references.map(ref => ref.id),
    });
  }
  try {
    await refresh();
    return "refreshed";
  } catch {
    return "refresh-failed";
  }
}

export function submitThreadDraft(
  client: ThreadClient,
  target: ThreadTarget,
  payload: ComposerSubmitPayload,
  refresh: () => Promise<unknown>,
  sent: StoredDraft | null,
) {
  return submitDraftResult(sent, () => submitThreadNote(client, target, payload, refresh));
}
