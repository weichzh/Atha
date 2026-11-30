import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  captureLocalDataState,
  coverGlyph,
  coverTone,
  applyBookLocalStateDeletion,
  deleteBooksSerially,
  filterLibraryBooks,
  groupLibraryBooksByProgress,
  openFailureMessage,
  readAppTheme,
  readReaderAppearance,
  readReaderApplicationPreferences,
  readRecentBooks,
  resetReaderApplicationPreferences,
  readStartedBookIds,
  replaceLocalDataState,
  removeBooksSerially,
  updateReaderApplicationTypography,
  validateLocalDataState,
  writeAppTheme,
  withoutBookLocalState,
  type BrowserState,
  type LibraryBook,
} from "../src/library.ts";

const ids = ["a".repeat(64), "b".repeat(64), "c".repeat(64)];
const books: LibraryBook[] = [
  { id: ids[1], title: "Zeta", authors: ["Beta"], hasCover: true, hasCustomCover: false, importedAt: 30, prepared: true },
  { id: ids[0], title: "Alpha", authors: ["Gamma"], hasCover: false, hasCustomCover: false, importedAt: 20, prepared: true },
  { id: ids[2], title: "Middle", authors: [], hasCover: false, hasCustomCover: false, importedAt: 10, prepared: false },
];

test("startup appearance validates reader records without writing or using app appearance", () => {
  const preferences = { theme: "paper", brightness: 80, fontSize: 19, fontFamily: "book", density: "standard" };
  const reader = JSON.stringify({ schema: 1, preferences });
  const keys: string[] = [];
  const storage = { getItem: (key: string) => { keys.push(key); return reader; } };
  assert.deepEqual(readReaderAppearance(storage), { theme: "paper", brightness: 80 });
  assert.deepEqual(readReaderAppearance(storage, true), { theme: "paper", brightness: 80 });
  assert.deepEqual(keys, ["atha.reader.application.v1", "atha.reader.probe.application.v1"]);
  for (const raw of ["{", "x".repeat(524_289), JSON.stringify({ schema: 2, preferences }),
    JSON.stringify({ schema: 1, preferences: { ...preferences, fontSize: 0 } })]) {
    assert.deepEqual(readReaderAppearance({ getItem: () => raw }), { theme: "system", brightness: 100 });
  }
  assert.deepEqual(readReaderAppearance(null), { theme: "system", brightness: 100 });
  assert.deepEqual(readReaderAppearance({ getItem: () => { throw new Error("denied"); } }), { theme: "system", brightness: 100 });
});

test("day and night themes round-trip while old appearance records stay byte-for-byte intact", () => {
  const key = "atha.reader.application.v1";
  const destination = new TestStorage([]);
  for (const theme of ["system", "light", "paper", "dark", "warm-dark"]) {
    const parsed = JSON.parse(application(theme));
    const encoded = theme === "warm-dark"
      ? JSON.stringify({ ...parsed, preferences: { ...parsed.preferences, dayTheme: "paper", nightTheme: "warm-dark" } })
      : application(theme);
    const source = new TestStorage([[key, encoded]]);
    replaceLocalDataState(captureLocalDataState(source), destination);
    assert.equal(destination.getItem(key), encoded);
    assert.deepEqual(readReaderAppearance(destination), {
      theme, brightness: 100, ...(theme === "warm-dark" ? { dayTheme: "paper", nightTheme: "warm-dark" } : {}),
    });
  }
  for (const patch of [{ dayTheme: "dark" }, { nightTheme: "paper" }, { nightTheme: null }, { other: true }]) {
    const record = JSON.parse(application());
    Object.assign(record.preferences, patch);
    const storage = new TestStorage([[key, JSON.stringify(record)]]);
    assert.throws(() => captureLocalDataState(storage), /invalid-browser-state/);
  }
});

test("feature styles consume the shared theme palette", () => {
  const featureStyles = [
    new URL("../src/styles/app.css", import.meta.url),
    new URL("../../atha-reader.css", import.meta.url),
  ];
  const colorDeclaration = /:\s*[^;{]*(?:#[0-9a-f]{3,8}\b|rgba?\()/i;
  const hardcoded = featureStyles.flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, index) => colorDeclaration.test(line) ? [`${path.pathname}:${index + 1}`] : []),
  );
  assert.deepEqual(hardcoded, []);
  const appTokens = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
  assert.match(appTokens, /--bg-canvas:/);
  assert.match(appTokens, /--ink-primary:/);
  assert.match(appTokens, /--accent:/);
  assert.match(appTokens, /--bg-canvas:\s*var\(--mtrl-sys-color-surface\)/);
  assert.match(appTokens, /\[data-theme-mode="dark"\]\s*\{\s*color-scheme:\s*dark/);
  const adapter = readFileSync(new URL("../src/lib/data/library-adapter.ts", import.meta.url), "utf8");
  assert.match(adapter, /document\.documentElement\.dataset\.themeMode = resolved;/);
  assert.doesNotMatch(appTokens, /@media\s*\(prefers-color-scheme:/);
  const palette = readFileSync(new URL("../../theme.css", import.meta.url), "utf8");
  assert.match(palette, /--color-ink:/);
  assert.match(palette, /--library-bg:/);
  assert.match(palette, /--ui-canvas:/);
  assert.match(palette, /--ui-preview-ink:\s*#f4efe8\s*;/);
  // Light ink on paper is the default; both app and reader dark tones share one block.
  assert.match(palette, /:root\[data-app-tone="dark"\],\s*:root\[data-theme-tone="dark"\]\s*{/);
  for (const [, declarations] of palette.matchAll(/:root\[data-(?:app|theme)-tone="dark"\]\s*\{([^}]*)\}/g)) {
    assert.doesNotMatch(declarations, /--ui-preview-ink\s*:/);
  }
  assert.doesNotMatch(palette, /@media\s*\(prefers-color-scheme:/);
});

function progress(id: string) {
  return JSON.stringify({
    schema: 1,
    contentVersion: id,
    locator: JSON.stringify({
      schema: 1,
      contentVersion: id,
      start: { section: "chapter-1", offset: 12 },
    }),
  });
}

function annotation(id: string, contentVersion: string, selectedText = "x") {
  return {
    id,
    type: "highlight",
    note: "",
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    sourceAnchor: {
      schema: 1,
      canonicalLocator: JSON.stringify({
        schema: 1,
        contentVersion,
        start: { section: "chapter-1", offset: 0 },
        end: { section: "chapter-1", offset: selectedText.length },
      }),
      selectedText,
      prefixText: "",
      suffixText: "",
      contentHash: createHash("sha256").update(selectedText).digest("hex"),
    },
  };
}

function application(theme = "system") {
  return JSON.stringify({
    schema: 1,
    preferences: {
      theme,
      brightness: 100,
      fontSize: 19,
      fontFamily: "book",
      density: "standard",
    },
  });
}

function bookPreferences() {
  return {
    sourceStyles: true,
    userStylesEnabled: true,
    readingMode: "paged",
    pageMargin: "standard",
    paragraphIndent: "none",
    paragraphSpacing: "book",
    styleModules: [],
  };
}

test("library projection searches locally and keeps deterministic views", () => {
  assert.deepEqual(filterLibraryBooks(books, "  beta ", "default").map((book) => book.id), [ids[1]]);
  assert.deepEqual(filterLibraryBooks(books, "alpha", "default").map((book) => book.id), [ids[0]]);
  assert.deepEqual(filterLibraryBooks(books, "", "default").map((book) => book.id), [
    ids[1],
    ids[0],
    ids[2],
  ]);
  assert.deepEqual(filterLibraryBooks(books, "", "title").map((book) => book.title), [
    "Alpha",
    "Middle",
    "Zeta",
  ]);
  assert.deepEqual(filterLibraryBooks(books, "", "author").map((book) => book.title), [
    "Zeta",
    "Alpha",
    "Middle",
  ]);

  const tied = [
    { ...books[0], id: ids[2], title: "Same", authors: ["Same"] },
    { ...books[1], id: ids[0], title: "Same", authors: ["Same"] },
  ];
  assert.deepEqual(filterLibraryBooks(tied, "", "title").map((book) => book.id), [ids[2], ids[0]]);
  assert.deepEqual(filterLibraryBooks(tied, "", "author").map((book) => book.id), [ids[2], ids[0]]);
});

test("progress view accepts only a strict same-book progress record", () => {
  const records = new Map<string, string | null>([
    [`atha.reader.progress.${ids[0].slice(0, 16)}.v1`, progress(ids[0])],
    [
      `atha.reader.progress.${ids[1].slice(0, 16)}.v1`,
      JSON.stringify({ ...JSON.parse(progress(ids[1])), extra: true }),
    ],
    [
      `atha.reader.progress.${ids[2].slice(0, 16)}.v1`,
      JSON.stringify({ ...JSON.parse(progress(ids[2])), contentVersion: ids[0] }),
    ],
  ]);
  const started = readStartedBookIds(books, { getItem: (key) => records.get(key) ?? null });
  assert.deepEqual(started, new Set([ids[0]]));
  assert.deepEqual(groupLibraryBooksByProgress(books, started!), {
    reading: [books[1]],
    unread: [books[0], books[2]],
  });

  for (const raw of [
    "x".repeat(524_289),
    JSON.stringify({ ...JSON.parse(progress(ids[0])), schema: 2 }),
    JSON.stringify({ ...JSON.parse(progress(ids[0])), locator: "{}" }),
  ]) {
    assert.deepEqual(readStartedBookIds([books[1]], { getItem: () => raw }), new Set());
  }

  assert.equal(
    readStartedBookIds(books, {
      getItem() {
        throw new Error("storage-disabled");
      },
    }),
    null,
  );
});

test("recent reading uses strict statistics and only current library books", () => {
  const storage = new TestStorage([
    [
      "atha.reader.statistics.v1",
      JSON.stringify({
        schema: 1,
        days: [{ date: "2026-08-13", durationMs: 90_000 }],
        books: [
          { contentVersion: ids[0], durationMs: 60_000, lastReadDate: "2026-08-12" },
          { contentVersion: ids[1], durationMs: 30_000, lastReadDate: "2026-08-13" },
          { contentVersion: "d".repeat(64), durationMs: 10_000, lastReadDate: "2026-08-13" },
        ],
      }),
    ],
  ]);
  assert.deepEqual(readRecentBooks(books, storage), [
    { book: books[0], durationMs: 30_000, lastReadDate: "2026-08-13" },
    { book: books[1], durationMs: 60_000, lastReadDate: "2026-08-12" },
  ]);
  assert.deepEqual(readRecentBooks(books, new TestStorage()), []);

  storage.setItem(
    "atha.reader.statistics.v1",
    JSON.stringify({ schema: 1, days: [], books: [{ contentVersion: ids[0] }] }),
  );
  assert.equal(readRecentBooks(books, storage), null);
  assert.equal(
    readRecentBooks(books, {
      getItem() {
        throw new Error("storage-disabled");
      },
    }),
    null,
  );
});

test("application appearance stays separate from reader preferences", () => {
  const storage = new TestStorage([["atha.reader.application.v1", application("paper")]]);
  assert.equal(readAppTheme(storage), "system");

  writeAppTheme("light", storage);
  assert.equal(readAppTheme(storage), "light");
  assert.equal(JSON.parse(storage.getItem("atha.reader.application.v1")!).preferences.theme, "paper");
  assert.deepEqual(JSON.parse(storage.getItem("atha.app.appearance.v1")!), {
    schema: 1,
    theme: "light",
  });
  assert.deepEqual(captureLocalDataState(storage).records.map((record) => record.key), [
    "atha.reader.application.v1",
  ]);

  storage.setItem("atha.app.appearance.v1", JSON.stringify({ schema: 1, theme: "paper" }));
  assert.equal(readAppTheme(storage), "system");
  storage.setItem("atha.app.appearance.v1", " ".repeat(1_025));
  assert.equal(readAppTheme(storage), "system");
  assert.throws(() => writeAppTheme("paper" as never, storage), /invalid-app-theme/);
});

test("application settings reset reading defaults without touching app appearance", () => {
  const storage = new TestStorage([
    ["atha.app.appearance.v1", JSON.stringify({ schema: 1, theme: "dark" })],
    ["atha.reader.application.v1", application("paper")],
  ]);
  assert.equal(resetReaderApplicationPreferences(storage), true);
  assert.deepEqual(JSON.parse(storage.getItem("atha.reader.application.v1")!), {
    schema: 1,
    preferences: {
      theme: "system",
      brightness: 100,
      fontSize: 19,
      fontFamily: "book",
      density: "standard",
    },
  });
  assert.equal(readAppTheme(storage), "dark");

  storage.setItem("atha.reader.application.v1", "{}");
  assert.equal(resetReaderApplicationPreferences(storage), false);
  assert.equal(storage.getItem("atha.reader.application.v1"), "{}");
});

test("application typography patches one field of the current backup-compatible record", () => {
  const key = "atha.reader.application.v1";
  const storage = new TestStorage();
  assert.deepEqual(readReaderApplicationPreferences(storage), {
    theme: "system", brightness: 100, fontSize: 19, fontFamily: "book", density: "standard",
  });
  assert.equal(storage.getItem(key), null);
  const legacy = { theme: "paper", fontSize: 24, fontFamily: "book", density: "standard", marginTopPx: 80 };
  storage.setItem(key, JSON.stringify({ schema: 1, preferences: legacy }));
  const patch = { ...legacy, density: "compact" };
  const next = JSON.stringify({ schema: 1, preferences: patch });
  storage.failValue = next;
  assert.equal(updateReaderApplicationTypography("density", "compact", storage), null);
  assert.deepEqual(JSON.parse(storage.getItem(key)!).preferences, legacy);
  assert.equal(updateReaderApplicationTypography("density", "compact", storage)?.brightness, 100);
  assert.equal(storage.getItem(key), next);
  assert.deepEqual(captureLocalDataState(storage).records, [{ key, value: next }]);

  assert.equal(updateReaderApplicationTypography("brightness", 121, storage), null);
  assert.equal(storage.getItem(key), next);
  storage.setItem(key, "{}");
  assert.equal(readReaderApplicationPreferences(storage), null);
  assert.equal(updateReaderApplicationTypography("fontSize", 20, storage), null);
  assert.equal(storage.getItem(key), "{}");
});

test("application typography reads partial reader preferences without changing the backup contract", () => {
  const key = "atha.reader.application.v1";
  const partial = JSON.stringify({ schema: 1, preferences: { theme: "paper" } });
  const storage = new TestStorage([[key, partial]]);
  const loaded = { theme: "paper", brightness: 100, fontSize: 19, fontFamily: "book", density: "standard" };
  assert.deepEqual(readReaderApplicationPreferences(storage), loaded);
  assert.equal(storage.getItem(key), partial);
  assert.throws(() => captureLocalDataState(storage), /invalid-browser-state/);
  assert.equal(resetReaderApplicationPreferences(storage), false);
  assert.equal(storage.getItem(key), partial);

  const saved = { ...loaded, brightness: 93 };
  assert.deepEqual(updateReaderApplicationTypography("brightness", 93, storage), saved);
  const records = captureLocalDataState(storage).records;
  assert.equal(records.length, 1);
  assert.equal(records[0].key, key);
  assert.deepEqual(JSON.parse(records[0].value), { schema: 1, preferences: saved });
});

test("serial removal stops on failure and reports unprocessed books", async () => {
  const calls: string[] = [];
  const result = await removeBooksSerially(ids, async (id) => {
    calls.push(id);
    if (id === ids[1]) throw new Error("remove-failed");
    return books.filter((book) => book.id !== id);
  });

  assert.deepEqual(calls, [ids[0], ids[1]]);
  assert.deepEqual(result.removedIds, [ids[0]]);
  assert.deepEqual(result.remainingIds, [ids[1], ids[2]]);
  assert.deepEqual(result.books, books.filter((book) => book.id !== ids[0]));
});

test("first-open errors keep deterministic format guidance", () => {
  assert.equal(openFailureMessage("encrypted-epub"), "暂不支持受保护的 EPUB");
  assert.equal(
    openFailureMessage(new Error("invalid-epub-source")),
    "已保存的书籍内容不可读取，请重新导入",
  );
  assert.equal(openFailureMessage({ code: "encrypted-epub" }), "无法打开书籍");
});

test("local data capture is production-only, sorted, and strict", () => {
  const storage = new TestStorage([
    ["unrelated", "keep"],
    ["atha.reader.probe.application.v1", application()],
    [`atha.reader.progress.${ids[0].slice(0, 16)}.v1`, progress(ids[0])],
    ["atha.reader.application.v1", application()],
  ]);
  const state = captureLocalDataState(storage);
  assert.deepEqual(state.records.map((record) => record.key), [
    "atha.reader.application.v1",
    `atha.reader.progress.${ids[0].slice(0, 16)}.v1`,
  ]);
  assert.equal(validateLocalDataState(state), true);
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [{ key: "atha.reader.probe.application.v1", value: "{}" }],
    }),
    false,
  );
  for (const [key, value] of [
    [
      "atha.reader.statistics.v1",
      { schema: 1, days: [{ date: "2026-02-30", durationMs: 1 }], books: [] },
    ],
    [
      `atha.reader.book.${ids[0].slice(0, 16)}.v1`,
      {
        schema: 1,
        bookmarks: [],
        preferences: {
          ...bookPreferences(),
          styleModules: [{ id: "unsafe", name: "Unsafe", group: "", enabled: true, css: "@import 'x';" }],
        },
      },
    ],
    [
      `atha.reader.annotations.${ids[0].slice(0, 16)}.v1`,
      { schema: 1, items: [{ id: "partial" }] },
    ],
  ] as const) {
    assert.equal(
      validateLocalDataState({ schema: 1, records: [{ key, value: JSON.stringify(value) }] }),
      false,
    );
  }

  storage.setItem("atha.reader.application.v1", "{}");
  assert.throws(() => captureLocalDataState(storage), /invalid-browser-state/);
});

test("browser state replacement rolls storage back after a write failure", () => {
  const previous = application("light");
  const next = application("dark");
  const storage = new TestStorage([
    ["atha.reader.application.v1", previous],
    ["unrelated", "keep"],
  ]);
  storage.failValue = next;
  assert.throws(
    () =>
      replaceLocalDataState(
        { schema: 1, records: [{ key: "atha.reader.application.v1", value: next }] },
        storage,
      ),
    /browser-state-write-failed/,
  );
  assert.equal(storage.getItem("atha.reader.application.v1"), previous);
  assert.equal(storage.getItem("unrelated"), "keep");
});

test("physical book deletion removes only that book's browser state", async () => {
  const statistics = {
    schema: 1,
    days: [{ date: "2026-08-13", durationMs: 60_000 }],
    books: [
      { contentVersion: ids[0], durationMs: 60_000, lastReadDate: "2026-08-13" },
      { contentVersion: ids[1], durationMs: 30_000, lastReadDate: "2026-08-12" },
    ],
  };
  const state: BrowserState = {
    schema: 1,
    records: [
      { key: "atha.reader.application.v1", value: application() },
      {
        key: `atha.reader.book.${ids[0].slice(0, 16)}.v1`,
        value: JSON.stringify({ schema: 1, bookmarks: [], preferences: bookPreferences() }),
      },
      {
        key: `atha.reader.progress.${ids[0].slice(0, 16)}.v1`,
        value: progress(ids[0]),
      },
      { key: "atha.reader.statistics.v1", value: JSON.stringify(statistics) },
    ],
  };
  const next = withoutBookLocalState(state, ids[0]);
  assert.deepEqual(next.records.map((record) => record.key), [
    "atha.reader.application.v1",
    "atha.reader.statistics.v1",
  ]);
  assert.deepEqual(JSON.parse(next.records[1].value), {
    ...statistics,
    books: [statistics.books[1]],
  });

  const storage = new TestStorage(state.records.map((record) => [record.key, record.value]));
  const calls: string[] = [];
  const result = await deleteBooksSerially(
    [ids[0]],
    storage,
    async (id) => {
      calls.push(id);
      return { id };
    },
    async (id) => {
      return books.filter((book) => book.id !== id);
    },
  );
  assert.deepEqual(calls, [ids[0]]);
  assert.deepEqual(result.removedIds, [ids[0]]);
  assert.equal(storage.getItem(`atha.reader.progress.${ids[0].slice(0, 16)}.v1`), null);
  assert.equal(storage.getItem("atha.reader.application.v1"), state.records[0].value);

  const failedStorage = new TestStorage(state.records.map((record) => [record.key, record.value]));
  const failed = await deleteBooksSerially(
    [ids[0]],
    failedStorage,
    async () => {
      throw new Error("delete-failed");
    },
  );
  assert.deepEqual(failed.removedIds, []);
  assert.deepEqual(failed.remainingIds, [ids[0]]);
  assert.equal(failed.pendingRecovery, true);
  assert.equal(
    failedStorage.getItem(`atha.reader.progress.${ids[0].slice(0, 16)}.v1`),
    state.records[2].value,
  );

  const writeFailedStorage = new TestStorage(
    state.records.map((record) => [record.key, record.value]),
  );
  writeFailedStorage.failValue = JSON.stringify({
    ...statistics,
    books: [statistics.books[1]],
  });
  let finished = false;
  const writeFailed = await deleteBooksSerially(
    [ids[0]],
    writeFailedStorage,
    async (id) => ({ id }),
    async () => {
      finished = true;
      return [];
    },
  );
  assert.deepEqual(writeFailed.remainingIds, [ids[0]]);
  assert.equal(writeFailed.pendingRecovery, true);
  assert.equal(finished, false);
  assert.equal(
    writeFailedStorage.getItem(`atha.reader.progress.${ids[0].slice(0, 16)}.v1`),
    null,
  );
});

test("book deletion handles path keys without rewriting unrelated state", () => {
  const pathKey = "0123456789abcdef";
  const otherKey = ids[1].slice(0, 16);
  const pathProgress = progress(ids[0]);
  const storage = new TestStorage([
    ["atha.reader.application.v1", application()],
    [`atha.reader.book.${pathKey}.v1`, JSON.stringify({ schema: 1, bookmarks: [], preferences: bookPreferences() })],
    [`atha.reader.progress.${pathKey}.v1`, pathProgress],
    [`atha.reader.progress.${otherKey}.v1`, progress(ids[1])],
  ]);
  const before = captureLocalDataState(storage);
  applyBookLocalStateDeletion(before, ids[0], storage);
  assert.equal(storage.getItem(`atha.reader.book.${pathKey}.v1`), null);
  assert.equal(storage.getItem(`atha.reader.progress.${pathKey}.v1`), null);
  assert.equal(storage.getItem(`atha.reader.progress.${otherKey}.v1`), progress(ids[1]));
  assert.equal(storage.getItem("atha.reader.application.v1"), application());

  applyBookLocalStateDeletion(captureLocalDataState(storage), ids[0], storage);
  assert.equal(storage.getItem(`atha.reader.progress.${otherKey}.v1`), progress(ids[1]));

  const bookmark = (id: string, contentVersion: string) => ({
    id,
    label: id,
    locator: JSON.stringify({
      schema: 1,
      contentVersion,
      start: { section: "chapter-1", offset: 1 },
    }),
  });
  const currentPreferences = { ...bookPreferences(), pageMargin: "wide" };
  const oldAnnotation = annotation("old-note", ids[0]);
  const currentAnnotation = annotation("current-note", ids[1]);
  const reusedPath = new TestStorage([
    [`atha.reader.book.${pathKey}.v1`, JSON.stringify({
      schema: 1,
      bookmarks: [bookmark("old", ids[0]), bookmark("current", ids[1])],
      preferences: currentPreferences,
    })],
    [`atha.reader.annotations.${pathKey}.v1`, JSON.stringify({
      schema: 1,
      items: [oldAnnotation, currentAnnotation],
    })],
    [`atha.reader.progress.${pathKey}.v1`, progress(ids[1])],
  ]);
  applyBookLocalStateDeletion(captureLocalDataState(reusedPath), ids[1], reusedPath);
  assert.equal(reusedPath.getItem(`atha.reader.progress.${pathKey}.v1`), null);
  assert.deepEqual(JSON.parse(reusedPath.getItem(`atha.reader.book.${pathKey}.v1`)!), {
    schema: 1,
    bookmarks: [bookmark("old", ids[0])],
    preferences: bookPreferences(),
  });
  assert.deepEqual(
    JSON.parse(reusedPath.getItem(`atha.reader.annotations.${pathKey}.v1`)!).items,
    [oldAnnotation],
  );
  applyBookLocalStateDeletion(captureLocalDataState(reusedPath), ids[0], reusedPath);
  assert.equal(reusedPath.getItem(`atha.reader.book.${pathKey}.v1`), null);
  assert.equal(reusedPath.getItem(`atha.reader.annotations.${pathKey}.v1`), null);

  const staleOnly = new TestStorage([
    [`atha.reader.book.${pathKey}.v1`, JSON.stringify({
      schema: 1,
      bookmarks: [bookmark("stale", ids[0])],
      preferences: currentPreferences,
    })],
    [`atha.reader.progress.${pathKey}.v1`, progress(ids[1])],
  ]);
  applyBookLocalStateDeletion(captureLocalDataState(staleOnly), ids[0], staleOnly);
  assert.deepEqual(JSON.parse(staleOnly.getItem(`atha.reader.book.${pathKey}.v1`)!), {
    schema: 1,
    bookmarks: [],
    preferences: currentPreferences,
  });
  assert.equal(staleOnly.getItem(`atha.reader.progress.${pathKey}.v1`), progress(ids[1]));
});

test("local data accepts owner-sized CJK annotations and rejects syntactically empty CSS", () => {
  const selectedText = "中".repeat(4_096);
  const contentHash = createHash("sha256").update(selectedText).digest("hex");
  const items = Array.from({ length: 300 }, (_, index) => ({
    id: `large-${index}`,
    type: "highlight",
    note: "",
    createdAt: index + 1,
    updatedAt: index + 1,
    deletedAt: null,
    sourceAnchor: {
      schema: 1,
      canonicalLocator: JSON.stringify({
        schema: 1,
        contentVersion: ids[0],
        start: { section: "chapter-1", offset: 0 },
        end: { section: "chapter-1", offset: 4_096 },
      }),
      selectedText,
      prefixText: "",
      suffixText: "",
      contentHash,
    },
  }));
  const annotations = JSON.stringify({ schema: 1, items });
  assert.ok(annotations.length < 2 * 1024 * 1024);
  assert.ok(new TextEncoder().encode(annotations).byteLength > 2 * 1024 * 1024);
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [{ key: `atha.reader.annotations.${ids[0].slice(0, 16)}.v1`, value: annotations }],
    }),
    true,
  );
  const pathKey = "0123456789abcdef";
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [{ key: `atha.reader.progress.${pathKey}.v1`, value: progress(ids[0]) }],
    }),
    true,
  );
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [
        { key: `atha.reader.annotations.${pathKey}.v1`, value: annotations },
        { key: `atha.reader.progress.${pathKey}.v1`, value: progress(ids[1]) },
      ],
    }),
    true,
  );
  const oversizedLegacyCss = `/*${"汉".repeat(22_000)}*/`;
  assert.ok(new TextEncoder().encode(oversizedLegacyCss).byteLength > 65_536);
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [{
        key: `atha.reader.book.${pathKey}.v1`,
        value: JSON.stringify({
          schema: 1,
          bookmarks: [],
          preferences: {
            ...bookPreferences(),
            styleModules: [{
              id: "legacy-user-css",
              name: "原有自定义样式",
              group: "迁移",
              enabled: false,
              css: oversizedLegacyCss,
            }],
          },
        }),
      }],
    }),
    true,
  );
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [{
        key: `atha.reader.book.${pathKey}.v1`,
        value: JSON.stringify({
          schema: 1,
          bookmarks: [],
          preferences: {
            sourceStyles: true,
            userStylesEnabled: true,
            userStylesheet: oversizedLegacyCss,
          },
        }),
      }],
    }),
    true,
  );
  const dictionary = JSON.stringify({ schema: 1, dictionaryId: "", fontScale: 1 }).padEnd(1_025, " ");
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [{ key: "atha.reader.dictionary.preferences.v1", value: dictionary }],
    }),
    false,
  );
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [{
        key: `atha.reader.book.${ids[0].slice(0, 16)}.v1`,
        value: JSON.stringify({
          schema: 1,
          bookmarks: [],
          preferences: {
            ...bookPreferences(),
            styleModules: [{ id: "invalid", name: "Invalid", group: "", enabled: true, css: "not css" }],
          },
        }),
      }],
    }),
    false,
  );
  const oversizedBook = JSON.stringify({
    schema: 1,
    bookmarks: [],
    preferences: {
      ...bookPreferences(),
      styleModules: Array.from({ length: 17 }, (_, index) => ({
        id: `module-${index}`,
        name: `Module ${index}`,
        group: "",
        enabled: false,
        css: "x".repeat(32_768),
      })),
    },
  });
  assert.ok(oversizedBook.length > 524_288);
  assert.equal(
    validateLocalDataState({
      schema: 1,
      records: [{ key: `atha.reader.book.${ids[0].slice(0, 16)}.v1`, value: oversizedBook }],
    }),
    false,
  );
});

class TestStorage {
  readonly values = new Map<string, string>();
  failValue: string | null = null;

  constructor(entries: Iterable<readonly [string, string]> = []) {
    for (const [key, value] of entries) this.values.set(key, value);
  }

  get length() {
    return this.values.size;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    if (value === this.failValue) {
      this.failValue = null;
      throw new Error("quota");
    }
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

test("generated covers use a stable glyph and tone", () => {
  assert.equal(coverGlyph("山间来信"), "山");
  assert.equal(coverGlyph("《雨后》"), "雨");
  assert.equal(coverGlyph("  reading without spaces"), "R");
  assert.equal(coverGlyph("……"), "书");
  assert.equal(coverGlyph(""), "书");
  assert.equal(coverGlyph("E\u0301te\u0301"), "É");
  assert.equal(coverGlyph("ßtraße"), "ß");
  assert.equal(coverGlyph("हिन्दी"), "हि");
  const id = "1".padStart(64, "0");
  assert.equal(coverTone(id), coverTone(id));
  assert.ok([0, 1, 2, 3].includes(coverTone(id)));
});
