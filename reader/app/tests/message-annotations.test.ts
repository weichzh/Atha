import assert from "node:assert/strict";
import test from "node:test";
import { createLocator } from "../../web/locator.mjs";
import { buildDemoMessageSeed, DEMO_PRIMARY_BOOK_ID } from "../src/lib/data/demo-seed.ts";
import { ReaderAnnotations, indexConversations } from "../src/lib/engine/reader-annotations.ts";

const book = { contentVersion: DEMO_PRIMARY_BOOK_ID, sections: [{ id: "ch2" }, { id: "ch1" }] };
const locator = createLocator({ assert });

test("position follows the book's section order and numeric offsets", () => {
  const { conversations } = buildDemoMessageSeed();
  const [first, second, third, other] = conversations;
  const annotations = new ReaderAnnotations(book, locator, indexConversations(conversations, book.contentVersion));
  const sorted = [second, first, third].sort((a, b) => annotations.compare(a.id, b.id));
  assert.deepEqual(sorted.map(({ id }) => id), [third.id, first.id, second.id]);
  assert.equal(annotations.root(other.messages[0].id), undefined);
});

test("an invalid locator sorts last without suppressing valid marks", () => {
  const { conversations } = buildDemoMessageSeed();
  const [first, second, third] = conversations;
  first.messages[0].source!.canonicalLocator = "{";
  third.messages[0].deleted = true;
  const annotations = new ReaderAnnotations(book, locator, indexConversations(conversations, book.contentVersion));
  assert.ok(annotations.compare(first.id, second.id) > 0);
  assert.deepEqual(annotations.inSection("ch1").map(({ id }) => id), [second.messages[0].id]);
  assert.equal(annotations.root(third.messages[0].id), undefined);
});

test("hit testing outside the recent list prioritizes the latest reply, then the root ID", () => {
  const { conversations } = buildDemoMessageSeed();
  const [first, second] = conversations;
  const [root, reply, lastReply] = first.messages;
  const other = second.messages[0];
  const hitOrder = () => new ReaderAnnotations(book, locator, indexConversations([second, first], book.contentVersion))
    .inSection("ch1").map(({ id }) => id);
  assert.deepEqual(hitOrder(), [root.id, other.id]);
  other.updatedAt = lastReply.updatedAt;
  assert.deepEqual(hitOrder(), [root.id, other.id].sort());
  reply.updatedAt = other.updatedAt + 1;
  assert.deepEqual(hitOrder(), [root.id, other.id]);
});
