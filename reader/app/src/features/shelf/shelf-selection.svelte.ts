import { SvelteSet } from "svelte/reactivity";
import {
  changeShelfGroups, removeBooksSerially, shelfRegistration, updateFavorites,
  type LibraryBook, type ShelfGrouping,
} from "../../library.ts";
import { itemId, type ShelfItem } from "../../shelf-arrangement.ts";

type Panel = "details" | "groups" | "create" | "remove";
type Result = {
  books?: LibraryBook[];
  remaining?: string[];
  message: string;
  favorites?: { ids: Set<string>; value: boolean };
};

export class ShelfSelection {
  active = $state(false);
  ids = new SvelteSet<string>();
  panel = $state<Panel | null>(null);
  saving = $state(false);
  error = $state("");
  grouping = $state.raw<ShelfGrouping>({ groups: [], members: [] });
  chosen = $derived.by(() => this.items().filter(item => this.ids.has(itemId(item))));
  selected = $derived(this.chosen.filter(item => "book" in item));
  hasGroups = $derived(this.chosen.length !== this.selected.length);
  all = $derived.by(() => this.ids.size > 0 && this.ids.size === this.items().length);
  favorites = $derived(this.selected.length > 0 && this.selected.every(entry => entry.book.favorite));
  private targets = $derived(this.selected.map(entry => shelfRegistration(entry.book)));

  constructor(private items: () => ShelfItem[], private apply: (result: Result) => void) {}

  toggle(id: string) {
    if (this.saving) return;
    this.active = true;
    if (!this.ids.delete(id)) this.ids.add(id);
  }

  toggleAll() {
    if (this.saving) return;
    if (this.all) this.ids.clear();
    else for (const item of this.items()) this.ids.add(itemId(item));
  }

  show(panel: Panel | null) {
    if (this.saving) return;
    this.error = "";
    this.panel = panel;
  }

  back() {
    if (this.saving) return;
    if (this.panel) {
      this.show(this.panel === "create" ? "groups" : null);
      return;
    }
    this.ids.clear();
    this.active = false;
  }

  private async save(action: () => Promise<Result>) {
    if (this.saving || this.hasGroups || !this.ids.size) return;
    this.saving = true;
    this.error = "";
    try {
      const result = await action();
      this.panel = null;
      this.ids.clear();
      this.apply(result);
      if (result.remaining?.length) {
        const remaining = new Set(result.remaining);
        for (const item of this.items()) if (remaining.has(itemId(item))) this.ids.add(itemId(item));
      }
      this.active = this.ids.size > 0;
    } catch (error) {
      const message = String(error).includes("invalid-shelf-group")
        ? "请检查分组名称是否重复或过长" : "操作失败，请重试";
      if (this.panel) this.error = message;
      else this.apply({ message });
    } finally {
      this.saving = false;
    }
  }

  favorite() {
    return this.save(async () => {
      const favorite = !this.favorites;
      const { books, completed } = await updateFavorites(this.targets, favorite);
      const remaining = this.targets.slice(completed).map(target => target.id);
      const changed = new Set(this.targets.slice(0, completed).map(target => target.id));
      return {
        books: books ?? undefined, remaining,
        message: remaining.length ? `还有 ${remaining.length} 本未更新` : favorite ? "已收藏" : "已取消收藏",
        favorites: { ids: changed, value: favorite },
      };
    });
  }

  move(target: { name: string } | { groupId: string | null }) {
    return this.save(async () => {
      const books = this.targets;
      this.grouping = await changeShelfGroups("name" in target
        ? { kind: "createAndMove", books, name: target.name.trim() }
        : { kind: "move", books, groupId: target.groupId });
      return { message: "已更新分组" };
    });
  }

  remove() {
    return this.save(async () => {
      const { books, removedIds, remainingIds } = await removeBooksSerially([...this.ids]);
      const removed = new Set(removedIds);
      this.grouping = { ...this.grouping, members: this.grouping.members.filter(item => !removed.has(item.id)) };
      return {
        books: books ?? undefined, remaining: remainingIds,
        message: remainingIds.length ? `还有 ${remainingIds.length} 本未移出` : `已移出 ${removedIds.length} 本书`,
      };
    });
  }
}
