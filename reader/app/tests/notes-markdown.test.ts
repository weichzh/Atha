import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { buildDemoMessageSeed, DEMO_PRIMARY_BOOK_ID } from "../src/lib/data/demo-seed.ts";
import { notesMarkdown, messageAddress } from "../src/lib/data/notes-markdown.ts";
import { createMessageMarkdownCodec } from "../src/message-markdown.ts";
import { messageExtensions } from "../src/message-editor.ts";

test("notes export keeps the reply path, links and rich text in the requested edition", () => {
  const { conversations, editions } = buildDemoMessageSeed();
  const edition = editions[DEMO_PRIMARY_BOOK_ID];
  const [first, second, , other] = conversations;
  const [root, parent, child] = first.messages;
  const codec = createMessageMarkdownCodec(getSchema(messageExtensions));
  root.contentJson = JSON.stringify({ richText: { document: codec.parse("**论证**与*结论*") } });
  root.text = "论证与结论";
  child.referencePreviews = [{ id: second.messages[0].id, text: "文".repeat(79) + "📖", deleted: false }];
  const markdown = notesMarkdown(edition, conversations, id => "第一章 " + id);
  assert.ok(markdown.includes(edition.title) && markdown.includes(edition.authors[0]));
  assert.ok(markdown.includes("## 第一章 ch1") && markdown.includes("> " + root.source!.selectedText));
  assert.ok(markdown.includes("**论证**与*结论*"));
  assert.ok(markdown.includes("文".repeat(79) + "📖"));
  assert.equal(Buffer.from(markdown).toString(), markdown);
  assert.ok(markdown.includes("回复 · 第 2 层 · " + new Date(child.createdAt).toISOString()));
  assert.ok(markdown.includes("[回复的消息](" + messageAddress(DEMO_PRIMARY_BOOK_ID, parent.id) + ")"));
  assert.ok(markdown.includes(messageAddress(DEMO_PRIMARY_BOOK_ID, second.messages[0].id)));
  assert.ok(!markdown.includes(other.messages[0].source!.selectedText));
});

test("deleted ancestors, imported text and multi-line book quotes stay inert", () => {
  const { conversations, editions } = buildDemoMessageSeed();
  const [first, second] = conversations;
  const [root, parent, child] = first.messages;
  parent.deleted = true;
  second.messages[0].deleted = true;
  root.source!.selectedText = "首行\n![插图](https://example.org/image)\n<script>0</script>";
  const markdown = notesMarkdown(editions[DEMO_PRIMARY_BOOK_ID], [first, second], section => section);
  assert.ok(markdown.includes("> 首行\n> "));
  assert.ok(!markdown.includes("<script>") && !markdown.includes("![插图]"));
  assert.ok(!markdown.includes(parent.text) && !markdown.includes(second.messages[0].source!.selectedText));
  assert.ok(markdown.includes(child.text) && markdown.includes("上级消息已删除"));
});
