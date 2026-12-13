export function createBookmarks({ state, navigation, pagination, session, locator, assert }) {
  function label() {
    const description = session.describe();
    const current = session.snapshot();
    const section = description.sections[current.currentIndex];
    const heading = description.toc[navigation.snapshot().tocIndex];
    return heading?.label || section.id;
  }

  function visibleBookmark() {
    const current = navigation.current().start;
    return state.snapshot().bookmarks.find((bookmark) => {
      if (!bookmark.currentVersion) return false;
      try {
        const point = locator.parse(session.describe(), bookmark.locator).start;
        return onCurrentPage(point, current, pagination.isOffsetVisible(point.offset));
      } catch {
        return false;
      }
    });
  }

  function onCurrentPage(point, current, offsetVisible) {
    return (
      point.section === current.section && (point.offset === current.offset || offsetVisible)
    );
  }

  function toggle() {
    const visible = visibleBookmark();
    if (!visible) return state.addBookmark(label());
    const result = state.removeBookmark(visible.id);
    if (!result.ok) return result;
    return Object.freeze({ ok: true, id: visible.id, created: false, removed: true });
  }

  async function go(id) {
    const result = state.resolveBookmark(id);
    if (!result.ok) return result;
    if (!(await navigation.goTo(result.locator))) return { ok: false, error: "bookmark-location" };
    return { ok: true };
  }

  async function verify() {
    assert(
      onCurrentPage(
        { section: "image-only", offset: 2 },
        { section: "image-only", offset: 2 },
        false,
      ),
      "sample-boundary",
    );
    const before = navigation.current();
    const added = toggle();
    assert(added.ok && added.created && visibleBookmark()?.id === added.id, "sample-boundary");
    assert(state.snapshot().bookmarks.length === 1 && visibleBookmark().label === label(), "sample-boundary");
    assert(toggle().removed && !state.snapshot().bookmarks.length, "sample-boundary");
    const saved = toggle();
    await navigation.next();
    assert((await go(saved.id)).ok, "sample-boundary");
    assert(locatorEqual(navigation.current(), before) && visibleBookmark()?.id === saved.id, "sample-boundary");
    assert(toggle().removed && !state.snapshot().bookmarks.length, "sample-boundary");
    return Object.freeze({ created: true, toggled: true, jumped: true, deleted: true });
  }

  function locatorEqual(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }

  return Object.freeze({
    toggle,
    go,
    isCurrent: () => Boolean(visibleBookmark()),
    snapshot: () => state.snapshot().bookmarks,
    verify,
  });
}
