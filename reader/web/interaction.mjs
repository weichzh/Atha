const WHEEL_THRESHOLD = 60;
const WHEEL_IDLE_MS = 240;
const SWIPE_DISTANCE = 48;
const CLICK_DRIFT = 8;
const AXIS_ADVANTAGE = 1.5;
const CLICK_SUPPRESSION_MS = 500;
const TOUCH_HOLD_MS = 500;

function createWheelDetector() {
  let total = 0;
  let last = -Infinity;
  let flipped = false;

  return ({ deltaX, deltaY, deltaMode, timeStamp, pageHeight }) => {
    if (timeStamp - last > WHEEL_IDLE_MS) {
      total = 0;
      flipped = false;
    }
    last = timeStamp;
    const scale = deltaMode === 1 ? 40 : deltaMode === 2 ? pageHeight : 1;
    const dominant = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
    const amount = dominant * scale;
    if (Math.abs(amount) >= WHEEL_THRESHOLD) {
      total = 0;
      flipped = true;
      return Math.sign(amount);
    }
    if (flipped) return 0;
    total += amount;
    if (Math.abs(total) < WHEEL_THRESHOLD) return 0;
    flipped = true;
    return Math.sign(total);
  };
}

function wordAtPoint(element, x, y) {
  const range = document.createRange();
  const containsPoint = () => Array.from(range.getClientRects()).some(
    rect => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom,
  );
  for (const node of element.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE || !node.length) continue;
    range.selectNodeContents(node);
    if (!containsPoint()) continue;
    let start = 0;
    let end = node.length;
    while (end - start > 1) {
      const middle = Math.floor((start + end) / 2);
      range.setStart(node, start);
      range.setEnd(node, middle);
      if (containsPoint()) end = middle;
      else start = middle;
    }
    const word = new Intl.Segmenter(undefined, { granularity: "word" }).segment(node.data).containing(start);
    if (!word?.isWordLike) return null;
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word.segment.length);
    return containsPoint() ? range : null;
  }
  return null;
}

function swipeDirection(start, event) {
  const deltaX = event.clientX - start.x;
  const deltaY = event.clientY - start.y;
  if (Math.abs(deltaX) < SWIPE_DISTANCE || Math.abs(deltaX) <= Math.abs(deltaY)) return 0;
  return deltaX < 0 ? 1 : -1;
}

function scrollSwipeDirection(startY, endY, atStart, atEnd) {
  const deltaY = endY - startY;
  if (deltaY > SWIPE_DISTANCE && atStart) return -1;
  if (deltaY < -SWIPE_DISTANCE && atEnd) return 1;
  return 0;
}

/**
 * @typedef {(phase: "move" | "end" | "cancel", deltaY: number) => void} VerticalSwipe
 * @param {{reader: any, content: any, navigation: any, pagination: any,
 *   onCenter: (point: {clientX: number, clientY: number}, contentAction: boolean) => void,
 *   onTextTap?: (point: {clientX: number, clientY: number}) => boolean,
 *   beginVerticalSwipe?: () => VerticalSwipe | undefined,
 *   assert: (condition: boolean, code: string) => void, fail: (code: string) => void}} options
 */
export function createInteraction({ reader, content, navigation, pagination, onCenter, onTextTap, beginVerticalSwipe, assert, fail }) {
  let wheel = createWheelDetector();
  const counts = {
    keyboard: 0,
    wheel: 0,
    mouse: 0,
    touch: 0,
    selectionProtected: 0,
    controlProtected: 0,
    contentProtected: 0,
    multiTouchProtected: 0,
  };
  let pointer = null;
  let touch = null;
  let cancelledTouch = null;
  let suppressedClick = null;
  let inputSequence = 0;
  let cleanup = null;

  function matchingPath(event, selector) {
    return (
      event.composedPath().find((node) => node instanceof Element && node.matches(selector)) ||
      null
    );
  }

  function protectedTarget(event) {
    return event
      .composedPath()
      .some(
        (node) =>
          node instanceof Element &&
          node.matches(
            "a, button, input, select, textarea, label, summary, details, dialog, table, pre, [contenteditable], [role='button']",
          ),
      );
  }

  function hardProtectedTarget(event) {
    return Boolean(
      matchingPath(
        event,
        "a, button, input, select, textarea, label, summary, details, dialog, [contenteditable], [role='button']:not(img)",
      ),
    );
  }

  function hasSelection() {
    return Boolean(content.selectionRange());
  }

  function wheelProtectedTarget(event) {
    const path = event.composedPath();
    const media = path.some((node) => node instanceof Element && node.matches("img"));
    if (!path.includes(content.book) || !media) return protectedTarget(event);
    return path.some(
      (node) =>
        node instanceof Element &&
        node.matches("input, select, textarea, dialog, table, pre, [contenteditable]"),
    );
  }

  function run(direction, kind) {
    const binding = cleanup;
    const sequence = ++inputSequence;
    counts[kind] += 1;
    Promise.resolve(direction < 0 ? navigation.previous() : navigation.next())
      .catch((error) => {
        if (binding === cleanup && !document.documentElement.dataset.error) {
          try {
            fail(error instanceof Error ? error.message : "section-load");
          } catch {
            // fail already recorded the terminal reader state.
          }
        }
      })
      .finally(() => {
        if (sequence === inputSequence) pagination.cancelSwipe();
      });
  }

  function scrollMode() {
    return reader.dataset.readingMode === "scroll";
  }

  function canScrollOverflow(overflow, deltaX) {
    return (
      (deltaX < 0 && overflow.start < overflow.maximum - 1) ||
      (deltaX > 0 && overflow.start > 1)
    );
  }

  function applyOverflow(pointerState) {
    pointerState.scrollFrame = 0;
    pointerState.overflow.element.scrollLeft = Math.max(
      0,
      Math.min(
        pointerState.overflow.maximum,
        pointerState.overflow.start - pointerState.deltaX * pointerState.layoutScale,
      ),
    );
  }

  function previewOverflow(pointerState, deltaX) {
    pointerState.deltaX = deltaX;
    if (pointerState.scrollFrame) return;
    pointerState.scrollFrame = requestAnimationFrame(() => applyOverflow(pointerState));
  }

  function finishOverflow(pointerState) {
    if (!pointerState.scrollFrame) return;
    cancelAnimationFrame(pointerState.scrollFrame);
    applyOverflow(pointerState);
  }

  function clearPointerTimers(pointerState) {
    if (pointerState?.holdTimer) clearTimeout(pointerState.holdTimer);
    if (pointerState?.endTimer) clearTimeout(pointerState.endTimer);
    if (pointerState?.cancelTimer) clearTimeout(pointerState.cancelTimer);
  }

  function cancelPointer(pointerState = pointer) {
    pointer = null;
    clearPointerTimers(pointerState);
    if (pointerState?.scrollFrame) cancelAnimationFrame(pointerState.scrollFrame);
    cancelVerticalSwipe(pointerState);
    pagination.cancelSwipe();
  }

  function cancelVerticalSwipe(start) {
    if (start?.owner === "vertical") start.verticalSwipe?.("cancel", 0);
    if (start) start.verticalSwipe = null;
  }

  function suppressCompatibilityClick(event, anywhere = false) {
    suppressedClick = {
      until: performance.now() + CLICK_SUPPRESSION_MS,
      x: event.clientX,
      y: event.clientY,
      anywhere,
    };
  }

  function protectSelection() {
    if ((!pointer && !touch) || !hasSelection()) return;
    if (touch) touch.selection = true;
    if (!pointer || pointer.owner === "selection") return;
    cancelVerticalSwipe(pointer);
    pointer.owner = "selection";
    if (pointer.holdTimer) clearTimeout(pointer.holdTimer);
    if (pointer.scrollFrame) {
      cancelAnimationFrame(pointer.scrollFrame);
      pointer.scrollFrame = 0;
    }
    pagination.cancelSwipe();
    counts.selectionProtected += 1;
  }

  function protectHold() {
    if (
      pointer?.type === "touch" &&
      !scrollMode() &&
      !pointer.owner &&
      pointer.maxDistance <= CLICK_DRIFT &&
      performance.now() - pointer.startedAt >= TOUCH_HOLD_MS
    ) {
      pointer.owner = "hold";
      pagination.cancelSwipe();
      const target = pointer.textTarget;
      if (!target || !content.book.contains(target) || hasSelection() || !Intl.Segmenter) return;
      const range = wordAtPoint(target, pointer.x, pointer.y);
      if (range && content.setSelectionRange(range)) protectSelection();
    }
  }

  function conversationOverlayTarget(event) {
    return event.composedPath().some(
      (node) =>
        node instanceof Element &&
        node.id === "message-conversation" &&
        !content.book.contains(node),
    );
  }

  function onKeydown(event) {
    const control = protectedTarget(event) || conversationOverlayTarget(event);
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || control) {
      if (control) counts.controlProtected += 1;
      return;
    }
    if (scrollMode()) {
      const backward = ["ArrowUp", "PageUp"].includes(event.key);
      const forward = ["ArrowDown", "PageDown", " "].includes(event.key);
      if (backward && reader.scrollTop <= 0) {
        event.preventDefault();
        run(-1, "keyboard");
      } else if (forward && reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 1) {
        event.preventDefault();
        run(1, "keyboard");
      } else if (backward || forward) {
        event.preventDefault();
        if (event.isTrusted) pagination.noteReadingScroll();
        const distance = ["ArrowUp", "ArrowDown"].includes(event.key)
          ? 64 * (backward ? -1 : 1)
          : reader.clientHeight * 0.9 * (backward ? -1 : 1);
        reader.scrollTop += distance;
      }
      return;
    }
    const direction =
      event.key === "ArrowLeft" || event.key === "ArrowUp" || event.key === "PageUp"
        ? -1
        : event.key === "ArrowRight" ||
            event.key === "ArrowDown" ||
            event.key === "PageDown" ||
            event.key === " "
          ? 1
          : 0;
    if (!direction) return;
    event.preventDefault();
    run(direction, "keyboard");
  }

  function onWheel(event) {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || wheelProtectedTarget(event)) {
      return;
    }
    if (scrollMode()) {
      if (event.deltaY < 0 && reader.scrollTop <= 0) {
        event.preventDefault();
        run(-1, "wheel");
      } else if (event.deltaY > 0 && reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 1) {
        event.preventDefault();
        run(1, "wheel");
      } else if (event.isTrusted && event.deltaY) {
        pagination.noteReadingScroll();
      }
      return;
    }
    event.preventDefault();
    const direction = wheel({
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      timeStamp: event.timeStamp,
      pageHeight: reader.clientHeight,
    });
    if (direction) run(direction, "wheel");
  }

  function onPointerDown(event) {
    inputSequence += 1;
    if (!event.isPrimary) {
      cancelPointer();
      suppressCompatibilityClick(event, true);
      counts.multiTouchProtected += 1;
      return;
    }
    cancelPointer();
    cancelledTouch = null;
    suppressedClick = null;
    const control = scrollMode() ? protectedTarget(event) : hardProtectedTarget(event);
    if (control) counts.contentProtected += 1;
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      control
    ) {
      return;
    }
    const selected = hasSelection();
    if (selected) {
      counts.selectionProtected += 1;
    }
    const media = matchingPath(event, "img[role='button']");
    const structured = matchingPath(event, "table, pre");
    const table = matchingPath(event, "table");
    const overflowElement = matchingPath(event, ".atha-structured-overflow");
    const rect = reader.getBoundingClientRect();
    const overflow = overflowElement
      ? {
          element: overflowElement,
          start: overflowElement.scrollLeft,
          maximum: Math.max(0, overflowElement.scrollWidth - overflowElement.clientWidth),
        }
      : null;
    pointer = {
      id: event.pointerId,
      type: event.pointerType || "touch",
      x: event.clientX,
      y: event.clientY,
      startedAt: performance.now(),
      maxDistance: 0,
      owner: selected ? "selection" : null,
      verticalSwipe:
        event.pointerType === "touch" && !selected && !scrollMode() && !protectedTarget(event) &&
        !overflowElement && !matchingPath(event, "img, svg")
          ? beginVerticalSwipe?.()
          : null,
      textTarget: !media && !structured && content.book.contains(event.target) ? event.target : null,
      media,
      table,
      contentAction: Boolean(media || structured || matchingPath(event, "svg")),
      overflow,
      dragEnabled: (event.pointerType || "touch") === "touch" || Boolean(media || structured),
      rect,
      layoutScale: rect.width > 0 ? reader.clientWidth / rect.width : 1,
      deltaX: 0,
      scrollFrame: 0,
      cancelTimer: 0,
      endTimer: 0,
      holdTimer: 0,
      wasCancelled: false,
      touchFallback: false,
    };
    if (pointer.type === "touch" && !selected && !scrollMode()) {
      const current = pointer;
      pointer.holdTimer = setTimeout(() => {
        if (pointer === current) protectHold();
      }, TOUCH_HOLD_MS);
    }
  }

  function onPointerMove(event) {
    if (!pointer || pointer.id !== event.pointerId || scrollMode()) return;
    protectSelection();
    protectHold();
    if (pointer.owner === "selection") return;
    const deltaX = event.clientX - pointer.x;
    const deltaY = event.clientY - pointer.y;
    pointer.maxDistance = Math.max(pointer.maxDistance, Math.hypot(deltaX, deltaY));
    pointer.deltaX = deltaX;
    const horizontal = Math.abs(deltaX);
    const vertical = Math.abs(deltaY);
    if (pointer.owner === "hold") {
      // Reserving a hold prevents page turns, not scrolling inside a code block.
      if (
        !pointer.overflow ||
        horizontal <= CLICK_DRIFT ||
        horizontal <= vertical * AXIS_ADVANTAGE ||
        !canScrollOverflow(pointer.overflow, deltaX)
      ) return;
      pointer.owner = "overflow";
    }
    if (!pointer.owner && Math.max(horizontal, vertical) > CLICK_DRIFT) {
      if (vertical > horizontal * AXIS_ADVANTAGE) pointer.owner = "vertical";
      else if (horizontal > vertical * AXIS_ADVANTAGE && pointer.dragEnabled) {
        pointer.owner =
          pointer.overflow && canScrollOverflow(pointer.overflow, deltaX) ? "overflow" : "page";
      }
    }
    if (pointer.owner === "overflow") {
      event.preventDefault();
      previewOverflow(pointer, deltaX);
      return;
    }
    if (pointer.owner === "vertical" && pointer.verticalSwipe) {
      event.preventDefault();
      pointer.verticalSwipe("move", deltaY);
      return;
    }
    if (pointer.owner !== "page") return;
    event.preventDefault();
    pagination.previewSwipe(deltaX, pointer.y);
  }

  function onPointerUp(event) {
    if (cancelledTouch?.id === event.pointerId) {
      suppressCompatibilityClick(event, true);
      cancelledTouch = null;
    }
    if (!pointer || pointer.id !== event.pointerId) return;
    protectSelection();
    protectHold();
    const start = pointer;
    pointer = null;
    clearPointerTimers(start);
    if (
      start.owner === "selection" ||
      start.owner === "hold" ||
      (start.wasCancelled && start.owner !== "page" && start.owner !== "overflow")
    ) {
      pagination.cancelSwipe();
      suppressCompatibilityClick(event, true);
      return;
    }
    if (hardProtectedTarget(event)) {
      cancelPointer(start);
      return;
    }
    if (start.owner === "overflow") finishOverflow(start);
    if (hasSelection()) {
      pagination.cancelSwipe();
      counts.selectionProtected += 1;
      return;
    }
    if (scrollMode()) {
      cancelVerticalSwipe(start);
      const deltaY = event.clientY - start.y;
      if (start.type !== "touch" && Math.hypot(event.clientX - start.x, deltaY) <= CLICK_DRIFT) {
        handleCenterTap(event, event, start.contentAction);
      }
      return;
    }
    if (start.owner === "page") {
      pagination.finishSwipe(event.clientX - start.x, start.y);
      const direction = swipeDirection(start, event);
      suppressCompatibilityClick(event);
      if (direction) {
        run(direction, start.type === "mouse" ? "mouse" : "touch");
        return;
      }
      pagination.cancelSwipe();
      return;
    }
    if (start.owner === "overflow") {
      suppressCompatibilityClick(event);
      return;
    }
    if (start.owner === "vertical") {
      start.verticalSwipe?.("end", event.clientY - start.y);
      suppressCompatibilityClick(event);
      return;
    }
    if (
      start.maxDistance > CLICK_DRIFT ||
      Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_DRIFT
    ) {
      suppressCompatibilityClick(event);
      return;
    }
    // A short tap directly on an annotation wins over the page-edge shortcut.
    // Links, media, native selection and drags were handled above.
    if (claimTextTap(event, event, start.contentAction)) return;
    const ratio = (event.clientX - start.rect.left) / start.rect.width;
    const kind = start.type === "mouse" ? "mouse" : "touch";
    if (ratio < 0.35) {
      suppressCompatibilityClick(event);
      run(-1, kind);
    } else if (ratio > 0.65) {
      suppressCompatibilityClick(event);
      run(1, kind);
    } else if (!start.media && !start.table) onCenter(event, start.contentAction);
  }

  function claimTextTap(event, point, contentAction) {
    return !contentAction && onTextTap && event.composedPath().includes(content.book) && onTextTap(point);
  }

  function handleCenterTap(event, point, contentAction) {
    if (!claimTextTap(event, point, contentAction)) onCenter(point, contentAction);
  }

  function onCompatibilityEventCapture(event) {
    if (cancelledTouch && !pointer) {
      // Some WebViews omit the final touchend. Consume the trailing click once.
      suppressCompatibilityClick(event, true);
      cancelledTouch = null;
    }
    protectSelection();
    protectHold();
    if (pointer?.owner === "selection" || pointer?.owner === "hold") {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (
      !suppressedClick ||
      performance.now() > suppressedClick.until ||
      (!suppressedClick.anywhere &&
        Math.hypot(event.clientX - suppressedClick.x, event.clientY - suppressedClick.y) >
          CLICK_DRIFT * 2)
    ) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onTouchStart(event) {
    if (!scrollMode() || event.touches.length !== 1 || protectedTarget(event)) {
      touch = null;
      return;
    }
    const point = event.touches[0];
    touch = {
      id: point.identifier,
      x: point.clientX,
      y: point.clientY,
      startedAt: performance.now(),
      selection: hasSelection(),
    };
  }

  function onTouchEnd(event) {
    protectSelection();
    if (cancelledTouch && event.touches.length === 0) {
      const point = event.changedTouches[0];
      suppressCompatibilityClick(point || { clientX: cancelledTouch.x, clientY: cancelledTouch.y }, true);
      cancelledTouch = null;
    }
    const orphan = pointer;
    if (orphan?.type === "touch" && event.touches.length === 0 && event.changedTouches.length === 1) {
      const point = [...event.changedTouches][0];
      const path = event.composedPath();
      const clientX = point?.clientX ?? orphan.x + orphan.deltaX;
      const clientY = point?.clientY ?? orphan.y;
      if (orphan.endTimer) clearTimeout(orphan.endTimer);
      orphan.endTimer = setTimeout(() => {
        if (pointer !== orphan) return;
        onPointerUp({ pointerId: orphan.id, clientX, clientY, composedPath: () => path });
      }, 0);
    }
    const start = touch;
    touch = null;
    if (!start || protectedTarget(event) || start.selection || hasSelection()) return;
    const point = [...event.changedTouches].find((item) => item.identifier === start.id);
    if (!point) return;
    const direction = scrollSwipeDirection(
      start.y,
      point.clientY,
      reader.scrollTop <= 0,
      reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 1,
    );
    if (direction) run(direction, "touch");
    else if (
      performance.now() - start.startedAt < TOUCH_HOLD_MS &&
      Math.hypot(point.clientX - start.x, point.clientY - start.y) <= CLICK_DRIFT
    ) handleCenterTap(event, point, Boolean(matchingPath(event, "img[role='button'], table, pre, svg")));
  }

  function onTouchMove(event) {
    if (event.isTrusted && touch && event.touches.length === 1 && !touch.selection && !hasSelection()) {
      const point = event.touches[0];
      if (point.identifier === touch.id && Math.abs(point.clientY - touch.y) > CLICK_DRIFT) {
        pagination.noteReadingScroll();
      }
    }
    if (!pointer?.touchFallback || event.touches.length !== 1) return;
    if (pointer.cancelTimer) {
      clearTimeout(pointer.cancelTimer);
      pointer.cancelTimer = 0;
    }
    const point = event.touches[0];
    onPointerMove({
      pointerId: pointer.id,
      clientX: point.clientX,
      clientY: point.clientY,
      preventDefault: () => event.preventDefault(),
    });
  }

  function onPointerCancel(event) {
    const start = pointer;
    if (!start || start.id !== event.pointerId) return;
    // The horizontal touch fallback may still finish a page drag. A cancelled
    // vertical gesture must never save a bookmark or open the notes workspace.
    cancelVerticalSwipe(start);
    if (start.type !== "touch") {
      cancelPointer(start);
      return;
    }
    protectSelection();
    protectHold();
    start.wasCancelled = true;
    // The 250ms drag cleanup below is not proof that the finger was released.
    cancelledTouch = start;
    suppressCompatibilityClick(event, true);
    start.touchFallback = true;
    if (start.cancelTimer) clearTimeout(start.cancelTimer);
    start.cancelTimer = setTimeout(() => {
      if (pointer === start && start.touchFallback) cancelPointer(start);
    }, 250);
  }

  function bind(allowKeyboard = (_event) => true) {
    if (cleanup) return cleanup;
    const controller = new AbortController();
    const { signal } = controller;
    const insideEvents = new WeakSet();
    const keydown = (event) => {
      if (allowKeyboard(event) && !signal.aborted) onKeydown(event);
    };
    const inside = (handler) => (event) => {
      insideEvents.add(event);
      handler(event);
    };
    const outside = (handler) => (event) => {
      if (!insideEvents.has(event)) handler(event);
    };
    const cancelTouch = () => {
      touch = null;
      if (cancelledTouch) {
        suppressCompatibilityClick({ clientX: cancelledTouch.x, clientY: cancelledTouch.y }, true);
        cancelledTouch = null;
      }
      if (pointer?.type === "touch") cancelPointer();
    };
    const paired = (type, target, handler, options) => {
      content.book.addEventListener(type, inside(handler), options);
      target.addEventListener(type, outside(handler), options);
    };
    paired("keydown", document, keydown, { signal });
    document.addEventListener("selectionchange", protectSelection, { signal });
    paired("wheel", reader, onWheel, { signal, passive: false });
    paired("pointerdown", reader, onPointerDown, { signal });
    content.book.addEventListener("click", onCompatibilityEventCapture, { signal, capture: true });
    content.book.addEventListener("dblclick", onCompatibilityEventCapture, { signal, capture: true });
    paired("touchstart", reader, onTouchStart, { signal, passive: true });
    paired("touchmove", reader, onTouchMove, { signal, passive: false });
    paired("touchend", reader, onTouchEnd, { signal, passive: true });
    paired("touchcancel", reader, cancelTouch, { signal, passive: true });
    window.addEventListener("pointermove", onPointerMove, { signal, passive: false });
    paired("pointerup", window, onPointerUp, { signal });
    window.addEventListener("pointercancel", onPointerCancel, { signal });

    cleanup = () => {
      if (signal.aborted) return;
      controller.abort();
      cleanup = null;
      inputSequence += 1;
      touch = null;
      cancelledTouch = null;
      suppressedClick = null;
      wheel = createWheelDetector();
      cancelPointer();
    };
    return cleanup;
  }

  const testWheel = createWheelDetector();
  assert(
    testWheel({ deltaX: 0, deltaY: 20, deltaMode: 0, timeStamp: 0, pageHeight: 100 }) === 0 &&
      testWheel({ deltaX: 0, deltaY: 20, deltaMode: 0, timeStamp: 10, pageHeight: 100 }) === 0 &&
      testWheel({ deltaX: 0, deltaY: 20, deltaMode: 0, timeStamp: 20, pageHeight: 100 }) === 1 &&
      testWheel({ deltaX: 0, deltaY: 20, deltaMode: 0, timeStamp: 30, pageHeight: 100 }) === 0 &&
      testWheel({ deltaX: 0, deltaY: -60, deltaMode: 0, timeStamp: 300, pageHeight: 100 }) === -1,
    "sample-boundary",
  );
  assert(
    scrollSwipeDirection(100, 160, true, false) === -1 &&
      scrollSwipeDirection(160, 100, false, true) === 1 &&
      scrollSwipeDirection(160, 100, false, false) === 0,
    "sample-boundary",
  );
  const discreteWheel = createWheelDetector();
  assert(
    [0, 100, 200, 300].every(
      (timeStamp) =>
        discreteWheel({ deltaX: 0, deltaY: 100, deltaMode: 0, timeStamp, pageHeight: 100 }) === 1,
    ),
    "sample-boundary",
  );
  assert(
    swipeDirection({ x: 100, y: 100 }, { clientX: 40, clientY: 105 }) === 1 &&
      swipeDirection({ x: 100, y: 100 }, { clientX: 160, clientY: 95 }) === -1 &&
      swipeDirection({ x: 100, y: 100 }, { clientX: 90, clientY: 40 }) === 0,
    "sample-boundary",
  );

  return Object.freeze({ bind, snapshot: () => Object.freeze({ ...counts }) });
}
