const ANNOTATION_MAX_SELECTED_LENGTH = 4096;
const ANNOTATION_CONTEXT_LENGTH = 32;

export function dispatchDictionaryLookup(selection, target = globalThis) {
  if (!selection) return false;
  target.dispatchEvent(
    new CustomEvent("atha:dictionary-lookup", {
      detail: Object.freeze({ query: selection.toString() }),
    }),
  );
  return true;
}

export function createAnnotations({ store, content, session, locator, assert }) {
  function textNodes() {
    const nodes = [];
    const walker = document.createTreeWalker(content.book, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  }

  function pointForOffset(offset) {
    if (!Number.isInteger(offset) || offset < 0) return null;
    let remaining = offset;
    const nodes = textNodes();
    for (const node of nodes) {
      if (remaining <= node.data.length) return { node, offset: remaining };
      remaining -= node.data.length;
    }
    return null;
  }

  function rangeForOffsets(start, end) {
    const first = pointForOffset(start);
    const last = pointForOffset(end);
    if (!first || !last || end <= start) return null;
    try {
      const range = document.createRange();
      range.setStart(first.node, first.offset);
      range.setEnd(last.node, last.offset);
      return range;
    } catch {
      return null;
    }
  }

  function offsetForBoundary(node, offset) {
    if (!(node === content.book || content.book.contains(node))) return null;
    try {
      const before = document.createRange();
      before.selectNodeContents(content.book);
      before.setEnd(node, offset);
      return before.toString().length;
    } catch {
      return null;
    }
  }

  async function sourceAnchorForRange(range) {
    const start = offsetForBoundary(range.startContainer, range.startOffset);
    const end = offsetForBoundary(range.endContainer, range.endOffset);
    const text = content.book.textContent || "";
    if (start === null || end === null || end <= start) throw new Error("annotation-selection");
    const selectedText = text.slice(start, end);
    if (
      !selectedText.trim() ||
      selectedText.length > ANNOTATION_MAX_SELECTED_LENGTH ||
      selectedText !== range.toString()
    ) {
      throw new Error("annotation-selection");
    }
    const description = session.describe();
    const section = session.snapshot().currentSection;
    return Object.freeze({
      schema: 1,
      canonicalLocator: locator.serialize(
        description,
        locator.range(
          description,
          { section, offset: start },
          { section, offset: end },
        ),
      ),
      selectedText,
      prefixText: text.slice(Math.max(0, start - ANNOTATION_CONTEXT_LENGTH), start),
      suffixText: text.slice(end, end + ANNOTATION_CONTEXT_LENGTH),
      contentHash: await annotationTextHash(selectedText),
    });
  }

  function reanchor(item) {
    const description = session.describe();
    const inspected = locator.inspect(item.sourceAnchor.canonicalLocator);
    if (!description.sections.some((section) => section.id === inspected.start.section)) return false;
    if (inspected.start.section !== session.snapshot().currentSection) return null;
    const direct = rangeForOffsets(inspected.start.offset, inspected.end.offset);
    if (
      inspected.contentVersion === description.contentVersion &&
      direct?.toString() === item.sourceAnchor.selectedText
    ) {
      return { range: direct, sourceAnchor: null };
    }
    const text = content.book.textContent || "";
    const start = text.indexOf(item.sourceAnchor.selectedText);
    if (start < 0 || text.indexOf(item.sourceAnchor.selectedText, start + 1) >= 0) return false;
    const range = rangeForOffsets(start, start + item.sourceAnchor.selectedText.length);
    if (!range) return false;
    return {
      range,
      sourceAnchor: Object.freeze({
        ...item.sourceAnchor,
        canonicalLocator: locator.serialize(
          description,
          locator.range(
            description,
            { section: inspected.start.section, offset: start },
            { section: inspected.start.section, offset: start + item.sourceAnchor.selectedText.length },
          ),
        ),
      }),
    };
  }

  function firstTextRange() {
    const text = content.book.textContent || "";
    const start = text.search(/\S/u);
    return rangeForOffsets(start, Math.min(text.length, start + 8));
  }

  async function verifyPersistence(mode) {
    assert(store.snapshot().durable && store.snapshot().available, "state-persistence");
    if (mode === "write") {
      assert(store.clear(), "state-persistence");
      const range = firstTextRange();
      const result = range && (await store.add(await sourceAnchorForRange(range), "host-persistence-probe"));
      assert(result?.ok, "state-persistence");
      return;
    }
    assert(mode === "read", "state-persistence");
    const probe = store.active().find((item) => item.note === "host-persistence-probe");
    const valid = probe &&
      store.sourceAnchor(probe.id)?.contentHash.length === 64 &&
      reanchor(probe)?.range?.toString() === probe.sourceAnchor.selectedText;
    assert(store.clear(), "state-persistence");
    assert(valid, "state-persistence");
  }

  async function verify() {
    const bookKey = crypto.randomUUID();
    const key = `atha.reader.probe.annotations.${bookKey}.v1`;
    const openStore = () => createAnnotationStore({
      storage: sessionStorage,
      requireDurable: true,
      keyPrefix: "atha.reader.probe",
      bookKey,
      locator,
    });
    try {
      return await verifyStore(openStore, key);
    } finally {
      sessionStorage.removeItem(key);
    }
  }

  async function verifyStore(openStore, key) {
    const testStore = openStore();
    await testStore.restore();
    const range = firstTextRange();
    assert(range, "sample-boundary");
    const sourceAnchor = await sourceAnchorForRange(range);
    assert(
      !testStore.validSourceAnchor({
        ...sourceAnchor,
        canonicalLocator: JSON.stringify(JSON.parse(sourceAnchor.canonicalLocator), null, 2),
      }),
      "sample-boundary",
    );
    assert(
      !(await testStore.add({ ...sourceAnchor, contentHash: "0".repeat(64) }, "")).ok,
      "sample-boundary",
    );
    const staleLocator = JSON.parse(sourceAnchor.canonicalLocator);
    staleLocator.contentVersion = staleLocator.contentVersion === null ? "a".repeat(64) : "b".repeat(64);
    const stale = {
      id: "stale",
      sourceAnchor: { ...sourceAnchor, canonicalLocator: JSON.stringify(staleLocator) },
    };
    const unique = reanchor(stale);
    assert(
      unique?.sourceAnchor &&
        locator.parse(session.describe(), unique.sourceAnchor.canonicalLocator).end,
      "sample-boundary",
    );
    const duplicateCharacter = [...(content.book.textContent || "")].find(
      (value) => value.trim() && content.book.textContent.indexOf(value) !== content.book.textContent.lastIndexOf(value),
    );
    assert(duplicateCharacter, "sample-boundary");
    stale.sourceAnchor = { ...stale.sourceAnchor, selectedText: duplicateCharacter };
    assert(reanchor(stale) === false, "sample-boundary");
    stale.sourceAnchor = { ...stale.sourceAnchor, selectedText: "atha-annotation-missing" };
    assert(reanchor(stale) === false, "sample-boundary");
    const missingSectionLocator = JSON.parse(sourceAnchor.canonicalLocator);
    missingSectionLocator.start.section = "missing-section";
    missingSectionLocator.end.section = "missing-section";
    stale.sourceAnchor = {
      ...sourceAnchor,
      canonicalLocator: JSON.stringify(missingSectionLocator),
    };
    assert(reanchor(stale) === false, "sample-boundary");
    const mutableSourceAnchor = { ...sourceAnchor };
    const created = await testStore.add(mutableSourceAnchor, "验证笔记");
    mutableSourceAnchor.selectedText = "绕过事务";
    assert(
      created.ok &&
        testStore.validSourceAnchor(created.sourceAnchor) &&
        testStore.item(created.id).sourceAnchor.selectedText === sourceAnchor.selectedText &&
        Object.isFrozen(testStore.item(created.id).sourceAnchor),
      "sample-boundary",
    );
    const item = testStore.item(created.id);
    const corrupt = JSON.stringify({
      schema: 1,
      items: [{ ...item, sourceAnchor: { ...created.sourceAnchor, contentHash: "0".repeat(64) } }],
    });
    sessionStorage.setItem(key, corrupt);
    const corruptStore = openStore();
    await corruptStore.restore();
    assert(
      !corruptStore.snapshot().available &&
        corruptStore.snapshot().lastError === "annotation-corrupt" &&
        sessionStorage.getItem(key) === corrupt,
      "sample-boundary",
    );
    assert(testStore.updateNote(created.id, "更新笔记").ok, "sample-boundary");
    assert(
      testStore.replaceAnchor(created.id, sourceAnchor).ok &&
        testStore.item(created.id).note === "更新笔记" &&
        testStore.item(created.id).sourceAnchor.selectedText === sourceAnchor.selectedText,
      "sample-boundary",
    );
    assert(
      testStore.remove(created.id).ok &&
        testStore.snapshot().tombstones === 1 &&
        testStore.sourceAnchor(created.id)?.selectedText === sourceAnchor.selectedText,
      "sample-boundary",
    );
    const large = { ...item, note: "\u0001".repeat(2000) };
    const count = Math.floor((MAX_RECORD_LENGTH - 64) / (JSON.stringify(large).length + 1));
    const items = Array.from({ length: count }, () => ({ ...large, id: crypto.randomUUID() }));
    const full = JSON.stringify({ schema: 1, items });
    sessionStorage.setItem(key, full);
    const failedStore = openStore();
    await failedStore.restore();
    const failedWrite = await failedStore.add(sourceAnchor, large.note);
    assert(
      !failedWrite.ok && failedWrite.error === "annotation-write" &&
        failedStore.active().length === count && sessionStorage.getItem(key) === full,
      "sample-boundary",
    );
    return Object.freeze({
      sourceAnchor: true,
      noteUpdated: true,
      rangeUpdated: true,
      reanchored: true,
      ambiguousRejected: true,
      missingRejected: true,
      missingSectionRejected: true,
      corruptHashRejected: true,
      writeFailureRejected: true,
      softDeleted: true,
    });
  }

  return Object.freeze({ snapshot: store.snapshot, verify, verifyPersistence });
}
