import assert from "node:assert/strict";
import test from "node:test";
import { readShelfSession, writeShelfSession } from "../src/shelf-session.ts";

test("升级旧会话只退役筛选及旧最近阅读排序，保留可用会话和方向", (t) => {
  const key = "atha.app.shelf.session.v1";
  const focus = { id: "fixture", area: "catalog", offset: 15, horizontalOffset: 23, control: "actions" };
  const position = { y: 5, recentX: 10, sortX: 20, focus, anchor: focus };
  const old = {
    query: "搜索值", layout: "list", sort: "title-desc",
    filters: { favorite: true, status: ["unread"], tags: ["旧"], subjects: ["旧"], series: ["旧"], authors: ["旧"] },
    position: { ...position, conditionsY: 5 },
  };
  const data = new Map([[key, JSON.stringify(old)]]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (name: string) => data.get(name) ?? null,
    setItem: (name: string, value: string) => data.set(name, value),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });
  const migrated = readShelfSession();
  assert.deepEqual(migrated, { query: "搜索值", layout: "list", sort: { field: "title", reversed: true }, position });
  for (const [sort, field] of [["recent", "title"], ["title", "title"], ["author", "author"], ["added", "added"], ["progress", "progress"]]) {
    data.set(key, JSON.stringify({ ...old, sort }));
    assert.deepEqual(readShelfSession().sort, { field, reversed: false });
  }
  const current = { ...migrated, sort: { field: "progress", reversed: true } as const };
  writeShelfSession(current);
  assert.deepEqual(JSON.parse(data.get(key)!), current);
  assert.deepEqual(readShelfSession(), current);
});
