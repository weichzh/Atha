import assert from "node:assert/strict";
import test from "node:test";

import {
  conversationFeed,
  currentConversationMessages,
  formatMessageTime,
  isSnapshotCssSafe,
  linkedMessagePreviews,
  normalizeConversationOpenOptions,
  parseSnapshotPresentation,
  resolveConversationScrollPlan,
  validConversationTarget,
} from "./conversations.mjs";

test("conversation open options separate scroll and focus from the reply parent", () => {
  const options = {
    scrollTarget: "message",
    targetMessageId: "target",
    replyParentId: "parent",
    edit: false,
    focusMode: "dialog",
    expectedRootId: "root",
    navigationFailed: true,
  };
  assert.deepEqual(normalizeConversationOpenOptions(options), options);
  assert.equal(normalizeConversationOpenOptions({ scrollTarget: "source", replyParentId: "child" }).replyParentId, "child");
  assert.deepEqual(normalizeConversationOpenOptions("child", false, "root", true), {
    ...options,
    targetMessageId: "child",
    replyParentId: "child",
  });
  assert.deepEqual(normalizeConversationOpenOptions("child", true, "root", false), {
    scrollTarget: "source",
    targetMessageId: "child",
    replyParentId: "child",
    edit: true,
    focusMode: "composer",
    expectedRootId: "root",
    navigationFailed: false,
  });
  assert.deepEqual(normalizeConversationOpenOptions(), {
    scrollTarget: "source",
    targetMessageId: null,
    replyParentId: null,
    edit: false,
    focusMode: "dialog",
    expectedRootId: null,
    navigationFailed: false,
  });
});

test("conversation scroll preserves the source turn and locates only live replies", () => {
  const root = { id: "root", source: { selectedText: "原文" }, text: "" };
  const conversation = {
    messages: [root, { id: "child", text: "回复" }, { id: "deleted", deleted: true }],
  };
  const top = { mode: "top", flashMessageId: null };
  const directed = (targetMessageId) => ({ scrollTarget: "message", targetMessageId });
  assert.deepEqual(
    resolveConversationScrollPlan(conversation, { scrollTarget: "source", targetMessageId: "child" }),
    top,
  );
  assert.deepEqual(resolveConversationScrollPlan(conversation, directed(root.id)), top);
  const withRootText = { messages: [{ ...root, text: "笔记" }, ...conversation.messages.slice(1)] };
  assert.deepEqual(resolveConversationScrollPlan(withRootText, directed(root.id)), {
    mode: "top",
    flashMessageId: root.id,
  });
  assert.deepEqual(resolveConversationScrollPlan(conversation, directed("child")), {
    mode: "card",
    messageId: "child",
  });
  for (const target of ["absent", "deleted", null]) {
    assert.deepEqual(resolveConversationScrollPlan(conversation, directed(target)), top);
  }
});

const captured = parseSnapshotPresentation(
  '{"schema":1,"theme":"paper","brightness":90,"fontSize":40,"fontFamily":"serif","density":"comfortable"}',
);
assert.deepEqual(captured, {
  theme: "paper",
  brightness: 90,
  fontSize: 40,
  fontFamily: "serif",
  lineHeightPx: 82,
});
for (const fontSize of [16, 19, 40]) {
  assert.equal(
    parseSnapshotPresentation(
      `{"schema":1,"theme":"paper","brightness":100,"fontSize":${fontSize},"fontFamily":"book","density":"standard"}`,
    ).fontSize,
    fontSize,
  );
}
for (const fontSize of [15, 19.5, 41]) {
  assert.throws(() =>
    parseSnapshotPresentation(
      `{"schema":1,"theme":"paper","brightness":100,"fontSize":${fontSize},"fontFamily":"book","density":"standard"}`,
    ),
  );
}
assert.throws(() =>
  parseSnapshotPresentation(
    '{"schema":1,"theme":"system","brightness":100,"fontSize":32,"fontFamily":"book","density":"standard"}',
  ),
);
assert.throws(() => parseSnapshotPresentation('{"schema":1,"theme":"dark"}'));
assert.throws(() =>
  parseSnapshotPresentation(
    '{"schema":1,"theme":"dark","brightness":100,"fontSize":32,"fontFamily":"book","density":"standard","sourceStyles":true}',
  ),
);
assert.throws(() => parseSnapshotPresentation(" ".repeat(4_097)));
assert.equal(isSnapshotCssSafe("p { color: #222; }"), true);
for (const css of [
  "p { background: url(a.png); }",
  "p { background: src('a.png'); }",
  "p { background: image('a.png'); }",
  "p { background: image-set('a.png' 1x); }",
  String.raw`p { background: u\72l('a.png'); }`,
]) {
  assert.equal(isSnapshotCssSafe(css), false);
}

const targetConversation = {
  editionId: "11".repeat(32),
  messages: [{ id: "aa".repeat(16), source: { selectedText: "原文" }, deleted: false }],
};
assert.equal(
  validConversationTarget(targetConversation, "11".repeat(32), "aa".repeat(16)),
  true,
);
assert.equal(validConversationTarget(targetConversation, "22".repeat(32)), false);
assert.equal(validConversationTarget(targetConversation, "11".repeat(32), "bb".repeat(16)), false);
assert.equal(
  validConversationTarget(
    { ...targetConversation, messages: [{ ...targetConversation.messages[0], deleted: true }] },
    "11".repeat(32),
  ),
  false,
);

const rootMessage = {
  id: "root",
  text: "根消息",
  source: null,
  deleted: false,
  referencePreviews: [{ id: "nested", text: "不应展开的间接引用", deleted: false }],
};
const replyMessage = {
  id: "reply",
  text: "回复正文",
  source: null,
  deleted: false,
  replyToMessageId: "root",
  referencePreviews: [{ id: "external", text: "外部引用", deleted: false }],
};
assert.deepEqual(linkedMessagePreviews(replyMessage, [rootMessage, replyMessage]), [
  { id: "root", text: "根消息", local: true, kind: "reply" },
  { id: "external", text: "外部引用", local: false, kind: "reference" },
]);
assert.deepEqual(linkedMessagePreviews(replyMessage, [rootMessage, replyMessage], "root"), [
  { id: "external", text: "外部引用", local: false, kind: "reference" },
]);
assert.deepEqual(
  currentConversationMessages({
    messages: [
      { id: "source-only", source: { selectedText: "原文" }, text: "", deleted: false },
      { id: "response", source: null, text: "回应", deleted: false },
    ],
  }).map((message) => message.id),
  ["response"],
);
assert.equal(formatMessageTime(new Date(2026, 0, 1, 14, 5).valueOf()), "14:05");

const firstConversation = {
  id: "first",
  messages: [
    { id: "first-root", createdAt: 20, source: { canonicalLocator: "later" }, deleted: false },
    { id: "first-reply", createdAt: 40, source: null, deleted: false },
  ],
};
const secondConversation = {
  id: "second",
  messages: [
    { id: "second-root", createdAt: 10, source: { canonicalLocator: "earlier" }, deleted: false },
    { id: "second-reply", createdAt: 30, source: null, deleted: false },
  ],
};
const conversations = [firstConversation, secondConversation];
assert.deepEqual(
  conversationFeed(conversations, "time").map(({ message }) => message.id),
  ["second-root", "first-root", "second-reply", "first-reply"],
);
const bookFeed = conversationFeed(
  conversations,
  "book",
  (left, right) => left.canonicalLocator.localeCompare(right.canonicalLocator),
);
assert.deepEqual(
  bookFeed.map(({ message }) => message.id),
  ["second-root", "second-reply", "first-root", "first-reply"],
);
assert.deepEqual(
  bookFeed.filter(({ showSource }) => showSource).map(({ message }) => message.id),
  ["second-root", "first-root"],
);
