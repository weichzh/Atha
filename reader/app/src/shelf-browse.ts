import { shelfRegistration, type LibraryBook, type ShelfGrouping, type ShelfGroup } from "./library.ts";
import type { ShelfReading } from "./shelf-reading";

// Each option names its default and reversed direction independently of its label.
export const bookSorts = [
  ["title", "书名", "A–Z", "Z–A"],
  ["author", "作者", "A–Z", "Z–A"],
  ["progress", "进度", "由高到低", "由低到高"],
  ["added", "最近添加", "由新到旧", "由旧到新"],
] as const;
export const shelfSorts = bookSorts;
export type ShelfSort = (typeof shelfSorts)[number][0];
export type ShelfOrder = { field: ShelfSort; reversed: boolean };
export type ShelfLayout = "grid" | "list";
export const recentReadingSort = ["lastRead", "最近阅读", "由新到旧", "由旧到新"] as const;
export type ShelfBrowseOrder = { field: "manual" | ShelfSort | typeof recentReadingSort[0]; reversed: boolean };
export const shelfRanges = [["all", "全部藏书"], ["favorites", "收藏"]] as const;
export type ShelfRange = (typeof shelfRanges)[number][0];

export function chooseShelfSort(current: ShelfOrder, field: ShelfSort): ShelfOrder {
  return { field, reversed: current.field === field && !current.reversed };
}

const collator = new Intl.Collator("zh-Hans-CN-u-co-pinyin", { numeric: true, sensitivity: "base" });
export const shelfLetters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "0–9", "#"];

const hanIndex = "ABCDEFGHJKLMNOPQRSTWXYZ";
const marker = (initial: string) => `\uFDD0${initial}`;
// UTS #35, CJK Index Markers: the pinyin collation has built-in A–Z boundaries.
// Engines without those boundaries keep Chinese collation within the "other" bucket.
const hasHanIndex = collator.compare(marker("A"), "阿") < 0 && collator.compare("阿", marker("B")) < 0;

export function shelfInitial(title: string): string {
  const [first] = title.normalize("NFKC").replace(/^[\s\p{P}\p{S}]+/u, "");
  if (!first) return "#";
  if (/\p{Nd}/u.test(first)) return "0–9";
  if (/\p{Script=Han}/u.test(first)) {
    // 咗 is the final tailored pinyin character in CLDR's zh collation;
    // unclassified Han sort after it, not among the Z titles.
    if (!hasHanIndex || collator.compare(first, "咗") > 0) return "#";
    for (let index = hanIndex.length - 1; index >= 0; index--) {
      if (collator.compare(first, marker(hanIndex[index])) >= 0) return hanIndex[index];
    }
    return "#";
  }
  const latin = first.normalize("NFD")[0].toUpperCase();
  return /^[A-Z]$/.test(latin) ? latin : "#";
}

export function indexShelf(books: LibraryBook[], reading: ReadonlyMap<string, ShelfReading>) {
  return books.map((book) => {
    const title = book.title.normalize("NFKC").replace(/^[\s\p{P}\p{S}]+/u, "") || book.title;
    return {
      book, title, fact: reading.get(book.id),
      initial: shelfInitial(book.title),
      author: book.authors.join(" / "),
      searchable: [book.title, ...book.authors, ...(book.tags ?? []), ...(book.subjects ?? []), ...(book.series ?? [])]
        .join("\n").normalize("NFKC").toLocaleLowerCase(),
    };
  });
}
export type ShelfEntry = ReturnType<typeof indexShelf>[number];

export type ShelfGroupEntry = ShelfGroup & { entries: ShelfEntry[] };

export function groupShelf(entries: ShelfEntry[], grouping: ShelfGrouping) {
  const groups = grouping.groups.map<ShelfGroupEntry>(group => ({ ...group, entries: [] }));
  const byId = new Map(groups.map(group => [group.id, group]));
  const membership = new Map(grouping.members.map(member => [member.id, member]));
  const loose: ShelfEntry[] = [];
  for (const entry of entries) {
    const member = membership.get(entry.book.id);
    const group = member && member.registration === shelfRegistration(entry.book).registration
      ? byId.get(member.groupId) : undefined;
    (group?.entries ?? loose).push(entry);
  }
  return { groups, loose };
}

export function shelfRangeEntries(entries: ShelfEntry[], range: ShelfRange): ShelfEntry[] {
  return range === "favorites" ? entries.filter(({ book }) => book.favorite) : entries;
}

function titleOrder(left: ShelfEntry, right: ShelfEntry): number {
  return shelfLetters.indexOf(left.initial) - shelfLetters.indexOf(right.initial)
    || collator.compare(left.title, right.title);
}

function stableTitleOrder(left: ShelfEntry, right: ShelfEntry): number {
  return titleOrder(left, right) || left.book.id.localeCompare(right.book.id);
}

function recentOrder(left: ShelfEntry, right: ShelfEntry): number {
  // A calendar day from history is not a timestamp. On the same date show the
  // precise records first, then use title order for entries without a time.
  return (right.fact?.lastReadDate ?? "").localeCompare(left.fact?.lastReadDate ?? "")
    || (right.fact?.lastReadAt ?? 0) - (left.fact?.lastReadAt ?? 0);
}

export function recentShelf(entries: ShelfEntry[]): ShelfEntry[] {
  return entries.filter(hasRead)
    .sort((left, right) => recentOrder(left, right) || stableTitleOrder(left, right)).slice(0, 12);
}

function hasRead({ fact }: ShelfEntry): boolean {
  return fact?.lastReadAt != null || fact?.lastReadDate != null;
}

export function browseShelf(entries: ShelfEntry[], query: string, order: ShelfBrowseOrder, titleAndAuthorOnly = false) {
  const words = query.trim().normalize("NFKC").toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  const direction = order.reversed ? -1 : 1;
  return entries.filter((entry) => {
    if (!words.length) return true;
    const searchable = titleAndAuthorOnly
      ? [entry.book.title, ...entry.book.authors].join("\n").normalize("NFKC").toLocaleLowerCase()
      : entry.searchable;
    return words.every((word) => searchable.includes(word));
  })
    .sort((left, right) => {
      let primary: number;
      switch (order.field) {
        case "manual": return 0;
        case "title": primary = titleOrder(left, right); break;
        case "author": {
          const missing = Number(!left.author) - Number(!right.author);
          if (missing) return missing;
          primary = collator.compare(left.author, right.author);
          break;
        }
        case "progress": {
          const a = left.fact?.percent ?? null;
          const b = right.fact?.percent ?? null;
          // Unknowns stay below known positions in either direction.
          if (a === null || b === null) {
            return Number(a === null) - Number(b === null) || stableTitleOrder(left, right);
          }
          primary = b - a;
          break;
        }
        case "added": primary = right.book.importedAt - left.book.importedAt; break;
        case "lastRead": {
          const missing = Number(!hasRead(left)) - Number(!hasRead(right));
          if (missing) return missing;
          primary = recentOrder(left, right);
          break;
        }
      }
      // Reversing a field never reverses its tie-breaks.
      return primary * direction || stableTitleOrder(left, right);
    });
}

export function parseOrganizationField(value: string): string[] {
  return [...new Set(value.split(/\r\n?|\n/u).map((item) => item.trim()).filter(Boolean))];
}
