import assert from "node:assert/strict";
import test from "node:test";
import type { LibraryBook } from "../src/library.ts";
import type { ShelfReading } from "../src/shelf-reading.ts";
import {
  browseShelf, chooseShelfSort, indexShelf, parseOrganizationField, recentShelf, shelfInitial, shelfRangeEntries, type ShelfSort,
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
