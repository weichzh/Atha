import assert from "node:assert/strict";
import test from "node:test";
import { buildComposerPayload, formatNoteTime, messageToEditableText } from "../src/lib/data/note-composer.ts";

test("empty or whitespace input returns null", () => {
  assert.equal(buildComposerPayload(""), null);
  assert.equal(buildComposerPayload("   \n\t  "), null);
});

test("plain single-paragraph text keeps richText null", () => {
  const payload = buildComposerPayload("这是一段普通想法");
  assert.deepEqual(payload, { text: "这是一段普通想法", richText: null });
});

test("supported Markdown produces richText and round-trips through messageToEditableText", () => {
  const input = "**粗体**与*斜体*\n\n- 第一项\n- 第二项\n\n> 引用\n\n[链接](https://example.com)";
  const payload = buildComposerPayload(input);
  assert.ok(payload);
  assert.ok(payload.richText);
  assert.equal(payload.richText.schema, 1);
  assert.match(payload.text, /粗体与斜体/);
  assert.match(payload.text, /第一项/);
  assert.match(payload.text, /引用/);
  assert.match(payload.text, /链接/);

  const editable = messageToEditableText({
    text: payload.text,
    contentJson: JSON.stringify(payload.richText.document),
  });
  assert.deepEqual(buildComposerPayload(editable)?.richText, payload.richText);

  const plainEditable = messageToEditableText({
    text: "纯文本",
    contentJson: JSON.stringify({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "纯文本" }] }],
    }),
  });
  assert.equal(plainEditable, "纯文本");
});

test("unsupported Markdown gracefully falls back to plain text", () => {
  const cases = [
    "~~删除线~~",
    "#### 四级标题",
    "| 名称 | 值 |\n| --- | --- |\n| A | 1 |",
    "[危险](javascript:alert(1))",
    "```js\nconst x = 1;\n```",
  ];
  for (const raw of cases) {
    const payload = buildComposerPayload(raw);
    assert.deepEqual(payload, { text: raw, richText: null });
  }
});

test("formatNoteTime formats today, same year, and previous year", () => {
  const now = new Date(2027, 0, 2, 18, 30).getTime();
  const earlierToday = new Date(2027, 0, 2, 9, 5).getTime();
  const sameYear = new Date(2027, 0, 1, 21, 8).getTime();
  const lastYear = new Date(2026, 11, 15, 14, 0).getTime();

  assert.equal(formatNoteTime(earlierToday, now), "09:05");
  assert.equal(formatNoteTime(sameYear, now), "1月1日 21:08");
  assert.equal(formatNoteTime(lastYear, now), "2026年12月15日");
});
