import { shelfRegistration } from "./library.ts";
import type { ShelfEntry, ShelfGroupEntry } from "./shelf-browse.ts";

export type ShelfItem = ShelfEntry | ShelfGroupEntry;
export type Placement = { key: string; pinned: boolean };
export type Arrangement = Record<string, Placement[]>;
const storageKey = "atha.shelf.arrangement.v1";

export function itemId(item: ShelfItem) {
  return "book" in item ? item.book.id : "group:" + item.id;
}

export function itemKey(item: ShelfItem) {
  return "book" in item ? JSON.stringify(shelfRegistration(item.book)) : itemId(item);
}

export function readArrangement(): Arrangement {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    if (Object.values(saved).every(list => Array.isArray(list) &&
      list.every(p => typeof p?.key === "string" && typeof p.pinned === "boolean"))) return saved;
  } catch {
    return {};
  }
  return {};
}

export function writeArrangement(value: Arrangement) {
  localStorage.setItem(storageKey, JSON.stringify(value));
}

export function reconcile(items: ShelfItem[], previous: Placement[] = []) {
  const unseen = new Set(items.map(itemKey));
  const kept = previous.filter(p => unseen.delete(p.key));
  return [
    ...kept.filter(p => p.pinned),
    ...Array.from(unseen, key => ({ key, pinned: false })),
    ...kept.filter(p => !p.pinned),
  ];
}

export function arrange<T extends ShelfItem>(items: T[], placements: Placement[]) {
  const byKey = new Map(items.map(item => [itemKey(item), item]));
  return placements.map(p => byKey.get(p.key)!);
}

export function setPinned(list: Placement[], keys: Set<string>, pinned: boolean) {
  const changed = list.filter(p => keys.has(p.key) && p.pinned !== pinned);
  const rest = list.filter(p => !keys.has(p.key) || p.pinned === pinned);
  const index = pinned ? 0 : rest.filter(p => p.pinned).length;
  rest.splice(index, 0, ...changed.map(({ key }) => ({ key, pinned })));
  return rest;
}
