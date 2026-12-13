import type { createLocator } from "../../../../web/locator.mjs";
import type { ConversationView, RootIndexEntry } from "../../messages.ts";

export function indexConversations(conversations: ConversationView[], editionId: string): RootIndexEntry[] {
  return conversations.flatMap(conversation => {
    const root = conversation.messages[0];
    if (conversation.editionId !== editionId || !root?.source || root.deleted) return [];
    return [{
      id: root.id, conversationId: conversation.id, revisionId: root.revisionId,
      sourceId: root.source.id, section: root.source.section,
      canonicalLocator: root.source.canonicalLocator, selectedText: root.source.selectedText,
      note: root.kind === "text",
      updatedAt: conversation.messages.reduce((t, msg) => Math.max(t, msg.updatedAt), root.updatedAt),
    }];
  }).sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

interface Position {
  sectionIndex: number;
  start: number;
  end: number;
}

export class ReaderAnnotations {
  private readonly roots = new Map<string, RootIndexEntry>();
  private readonly sections = new Map<string, (RootIndexEntry & Position)[]>();
  private readonly positions = new Map<string, Position>();

  constructor(
    book: { contentVersion: string; sections: readonly { id: string }[] },
    locator: ReturnType<typeof createLocator>,
    index: RootIndexEntry[],
  ) {
    const order = new Map(book.sections.map(({ id }, i) => [id, i]));
    for (const root of index) {
      this.roots.set(root.id, root);
      const section = root.section;
      const sectionIndex = order.get(section);
      if (sectionIndex === undefined) continue;
      let parsed: ReturnType<typeof locator.inspect>;
      try {
        parsed = locator.inspect(root.canonicalLocator);
      } catch {
        continue;
      }
      if (parsed.contentVersion !== book.contentVersion || parsed.start.section !== section) continue;
      const position = {
        sectionIndex,
        start: parsed.start.offset,
        end: parsed.end?.offset ?? parsed.start.offset + root.selectedText.length,
      };
      this.positions.set(root.conversationId, position);
      const entries = this.sections.get(section) ?? [];
      entries.push({ ...root, ...position });
      this.sections.set(section, entries);
    }
  }

  root(id: string) {
    return this.roots.get(id);
  }

  inSection(id: string): readonly (RootIndexEntry & Position)[] {
    return this.sections.get(id) ?? [];
  }

  compare(left: string, right: string): number {
    const a = this.positions.get(left);
    const b = this.positions.get(right);
    if (!a) return b ? 1 : 0;
    if (!b) return -1;
    return a.sectionIndex - b.sectionIndex || a.start - b.start || a.end - b.end;
  }
}
