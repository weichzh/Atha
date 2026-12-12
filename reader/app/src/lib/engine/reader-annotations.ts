import type { createLocator } from "../../../../web/locator.mjs";
import type { ConversationView, MessageSource } from "../../messages.ts";
import type { RootNoteItem } from "../types.ts";

interface Annotation {
  id: string;
  conversationId: string;
  revisionId: string;
  updatedAt: number;
  note: boolean;
  source: MessageSource;
}

interface Position {
  sectionIndex: number;
  start: number;
  end: number;
}

export class ReaderAnnotations {
  private readonly roots = new Map<string, Annotation>();
  private readonly sections = new Map<string, (Annotation & Position)[]>();
  private readonly positions = new Map<string, Position>();

  constructor(
    book: { contentVersion: string; sections: readonly { id: string }[] },
    locator: ReturnType<typeof createLocator>,
    conversations: ConversationView[],
    recent: RootNoteItem[],
  ) {
    const order = new Map(book.sections.map(({ id }, index) => [id, index]));
    for (const conversation of conversations) {
      const root = conversation.messages[0];
      if (conversation.editionId !== book.contentVersion || !root?.source || root.deleted) continue;
      const annotation: Annotation = {
        id: root.id,
        conversationId: conversation.id,
        revisionId: root.revisionId,
        updatedAt: conversation.messages.reduce((time, message) => Math.max(time, message.updatedAt), root.updatedAt),
        note: root.kind === "text",
        source: root.source,
      };
      this.roots.set(root.id, annotation);
      const section = root.source.section;
      const sectionIndex = order.get(section);
      if (sectionIndex === undefined) continue;
      let parsed: ReturnType<typeof locator.inspect>;
      try {
        parsed = locator.inspect(root.source.canonicalLocator);
      } catch {
        continue;
      }
      if (parsed.contentVersion !== book.contentVersion || parsed.start.section !== section) continue;
      const position = {
        sectionIndex,
        start: parsed.start.offset,
        end: parsed.end?.offset ?? parsed.start.offset + root.source.selectedText.length,
      };
      this.positions.set(conversation.id, position);
      const entries = this.sections.get(section) ?? [];
      entries.push({ ...annotation, ...position });
      this.sections.set(section, entries);
    }
    const priority = new Map(recent.map(({ id }, index) => [id, index]));
    for (const entries of this.sections.values()) {
      entries.sort((a, b) => {
        const rank = (priority.get(a.id) ?? recent.length) - (priority.get(b.id) ?? recent.length);
        return rank || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id);
      });
    }
  }

  root(id: string) {
    return this.roots.get(id);
  }

  inSection(id: string): readonly (Annotation & Position)[] {
    return this.sections.get(id) ?? [];
  }

  compare(left: ConversationView, right: ConversationView): number {
    const a = this.positions.get(left.id);
    const b = this.positions.get(right.id);
    if (!a) return b ? 1 : 0;
    if (!b) return -1;
    return a.sectionIndex - b.sectionIndex || a.start - b.start || a.end - b.end;
  }
}
