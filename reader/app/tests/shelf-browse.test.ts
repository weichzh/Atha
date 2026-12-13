import assert from "node:assert/strict";
import test from "node:test";
import type { LibraryBook } from "../src/library.ts";
import { arrange, itemKey, reconcile, setPinned } from "../src/shelf-arrangement.ts";
import type { ShelfReading } from "../src/shelf-reading.ts";
import {
  browseShelf, chooseShelfSort, groupShelf, indexShelf, parseOrganizationField, recentShelf, shelfInitial, shelfRangeEntries, type ShelfSort,
} from "../src/shelf-browse.ts";

const books: LibraryBook[] = [
  { title: "《海边的卡夫卡》", authors: ["村上春树"], tags: ["小说", "日本"], favorite: true, subjects: ["文学"] },
  { title: "A Room 2", authors: ["A 10"], tags: ["散文"], subjects: ["文学"] },
  { title: "百年孤独", authors: ["A 2"], tags: ["小说"], series: ["世界文学"], favorite: true },
  { title: "２４个比利", authors: ["A 2"], tags: ["传记", "心理"] },
  { title: "A Room 10", authors: [], tags: ["散文"] },
  { title: "язык", authors: [] },
  { title: "A Room 2", authors: ["A 10"] },
].map((fields, id) => ({
  id: String(id + 1), importedAt: id === 6 ? 1 : id, prepared: true, hasCover: false, hasCustomCover: false, ...fields,
}));

const reading = new Map<string, ShelfReading>([
  ["1", { status: "finished", percent: null, lastReadAt: null, lastReadDate: "2026-10-04" }],
  ["2", { status: "reading", percent: 80, lastReadAt: 1, lastReadDate: "2026-10-04" }],
  ["3", { status: "reading", percent: 10, lastReadAt: null, lastReadDate: null }],
  ["4", { status: "reading", percent: 10, lastReadAt: null, lastReadDate: null }],
  ["5", { status: "reading", percent: 0, lastReadAt: null, lastReadDate: null }],
]);
const entries = indexShelf([...books].reverse(), reading);
const ids = (result: ReturnType<typeof indexShelf>) => result.map(({ book }) => book.id);
const order = (field: ShelfSort, reversed = false, query = "") => ids(browseShelf(entries, query, { field, reversed }));

test("两向保留拼音和数字自然排序，同名、同作者及匿名项顺序稳定", () => {
  assert.deepEqual(books.map((book) => shelfInitial(book.title)), ["H", "A", "B", "0–9", "A", "#", "A"]);
  assert.deepEqual(["爱", "编", "沉", "大", "蛾", "冯", "高", "佳", "看", "鲁", "妈", "你", "欧", "评", "钱", "人", "散", "谈", "文", "新", "云", "做"].map(shelfInitial),
    ["A", "B", "C", "D", "E", "F", "G", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "W", "X", "Y", "Z"]);
  assert.deepEqual(order("title"), ["2", "7", "5", "3", "1", "4", "6"]);
  assert.deepEqual(order("title", true), ["6", "4", "1", "3", "5", "2", "7"]);
  assert.deepEqual(order("author"), ["1", "3", "4", "2", "7", "5", "6"]);
  assert.deepEqual(order("author", true), ["2", "7", "3", "4", "1", "5", "6"]);
});

test("方向只翻转当前字段；切换字段即使用默认方向", () => {
  for (const field of ["title", "author", "progress", "added"] as const) {
    const initial = { field, reversed: false };
    const reversed = chooseShelfSort(initial, field);
    assert.deepEqual(reversed, { field, reversed: true });
    assert.deepEqual(chooseShelfSort(reversed, field), initial);
    const other = field === "title" ? "author" : "title";
    assert.deepEqual(chooseShelfSort(reversed, other), { field: other, reversed: false });
  }
});

test("进度按对应百分比，零值有效；同百分比和未知项不随反向打乱", () => {
  assert.deepEqual(order("progress"), ["2", "3", "4", "5", "7", "1", "6"]);
  assert.deepEqual(order("progress", true), ["5", "3", "4", "2", "7", "1", "6"]);
  assert.deepEqual(order("added"), ["6", "5", "4", "3", "2", "7", "1"]);
  assert.deepEqual(order("added", true), ["1", "2", "7", "3", "4", "5", "6"]);
});

test("挑书的最近阅读不限册数，两向未读在后，检索只匹配书名和作者", () => {
  const lastRead = (reversed: boolean, query = "") =>
    ids(browseShelf(entries, query, { field: "lastRead", reversed }, true));
  assert.deepEqual(lastRead(false), ["2", "1", "7", "5", "3", "4", "6"]);
  assert.deepEqual(lastRead(true), ["1", "2", "7", "5", "3", "4", "6"]);
  assert.deepEqual(lastRead(false, "卡夫卡 村上"), ["1"]);
  assert.deepEqual(lastRead(false, "小说"), []);
});

test("收藏与查询取交集，沿用当前排序；续读仍保留日期精度", () => {
  const favoriteOrder = (field: ShelfSort, reversed = false, query = "") =>
    ids(browseShelf(shelfRangeEntries(entries, "favorites"), query, { field, reversed }));
  assert.deepEqual(favoriteOrder("title"), ["3", "1"]);
  assert.deepEqual(favoriteOrder("title", true), ["1", "3"]);
  assert.deepEqual(favoriteOrder("title", false, "卡夫卡 日本 文学"), ["1"]);
  assert.deepEqual(favoriteOrder("title", false, "传记"), []);
  assert.deepEqual(order("title", false, "传记"), ["4"]);
  assert.deepEqual(order("title", false, "卡夫卡 日本 文学"), ["1"]);
  assert.deepEqual(order("progress", false, "a 2 世界文学"), ["3"]);
  assert.deepEqual(ids(recentShelf(entries)), ["2", "1"]);
  assert.deepEqual(parseOrganizationField(" 小说 \n小说\r\n  \n文学、语言\n"), ["小说", "文学、语言"]);
});

test("手动分组保留排序，同一登记只显示在组内，失效归属不隐藏书籍", () => {
  const entries = indexShelf(books, new Map());
  const ordered = browseShelf(entries, "", { field: "title", reversed: true });
  const groups = [{ id: "fiction", name: "小说" }, { id: "empty", name: "空分组" }];
  const members = [
    { id: "1", registration: "legacy:0", groupId: "fiction" },
    { id: "3", registration: "legacy:2", groupId: "fiction" },
    { id: "2", registration: "previous", groupId: "fiction" },
    { id: "4", registration: "legacy:3", groupId: "missing" },
  ];
  const { groups: groupedEntries, loose } = groupShelf(ordered, { groups, members });
  const grouped = new Set(["1", "3"]);
  assert.deepEqual(groupedEntries[0].entries, ordered.filter(entry => grouped.has(entry.book.id)));
  assert.deepEqual(groupedEntries[1].entries, []);
  assert.deepEqual(loose, ordered.filter(entry => !grouped.has(entry.book.id)));
  assert.equal(browseShelf(entries, "村上", { field: "title", reversed: false }, true).length, 1);
});

test("分组和书混排，置顶和取消置顶移至各自首位，重新登记不沿用旧位置", () => {
  const [a, b, c, d] = entries;
  const group = { id: "math", name: "数学", entries: [d] };
  const items = [a, group, b];
  const moved = reconcile(items, reconcile([b, a, group]));
  assert.deepEqual(arrange(items, moved), [b, a, group]);
  const first = setPinned(moved, new Set([itemKey(group)]), true);
  const both = setPinned(first, new Set([itemKey(a)]), true);
  assert.deepEqual(arrange(items, both), [a, group, b]);
  const added = reconcile([c, ...items], both);
  assert.deepEqual(arrange([c, ...items], added), [a, group, c, b]);
  assert.deepEqual(arrange([c, ...items], setPinned(added, new Set([itemKey(a)]), false)), [group, a, c, b]);
  const unpinned = setPinned(added, new Set([itemKey(group)]), false);
  assert.deepEqual(arrange([c, ...items], unpinned), [a, group, c, b]);
  const replacement = { ...a, book: { ...a.book, registration: "new" } };
  const updated = reconcile([group, replacement, b], unpinned);
  assert.deepEqual(arrange([group, replacement, b], updated), [replacement, group, b]);
  assert.ok(updated.every(p => !p.pinned));
});
