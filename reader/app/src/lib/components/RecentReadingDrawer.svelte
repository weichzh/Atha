<script lang="ts">
  import { BookOpen } from "@lucide/svelte";
  import type { ShelfEntry } from "../../shelf-browse.ts";
  import BookCover from "./BookCover.svelte";

  interface Props {
    entries: ShelfEntry[];
    open: boolean;
    scrollX: number;
    coverRevision: Record<string, number>;
    pendingCoverSource?: HTMLElement;
    onRead: (entry: ShelfEntry, trigger: HTMLButtonElement) => void;
  }

  let { entries, open = $bindable(), scrollX = $bindable(), coverRevision, pendingCoverSource, onRead }: Props = $props();
  let launcher = $state<HTMLButtonElement>();
  let drawer = $state<HTMLDialogElement>();
  let strip = $state<HTMLElement>();
  let pane: HTMLElement;
  let motion: Animation | undefined;
  let reveal: Animation | undefined;
  let closing = false;
  let dragY = $state(0);
  let gesture = $state<{ id: number; x: number; y: number; axis?: "down" | "other" }>();
  let ignoreHandleClick = false;
  let backdropPointer: number | undefined;
  let backdropClick = false;

  // Selection closes the real modal, but a cold clone still needs the painted source.
  const holdingCover = $derived(Boolean(!open && pendingCoverSource && drawer?.contains(pendingCoverSource)));

  $effect(() => {
    if (!open && drawer?.open) drawer.close();
  });

  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function stopMotion() {
    motion?.cancel();
    reveal?.cancel();
    motion = reveal = undefined;
  }

  function resetDialog() {
    if (drawer?.open) return; // A previous close event may arrive after a new launch.
    stopMotion();
    closing = false;
    gesture = undefined;
    dragY = 0;
    backdropPointer = undefined;
    backdropClick = false;
    open = false;
  }

  // Clip the sheet rather than scaling its contents, so covers and text keep their proportions.
  function morphFrames(panel: HTMLDialogElement, button: HTMLButtonElement) {
    const sheet = panel.getBoundingClientRect();
    const fab = button.getBoundingClientRect();
    const style = getComputedStyle(panel);
    const frame = (inset: number[], radius: string) => `inset(${inset.map(px => px + "px").join(" ")} round ${radius})`;
    return {
      compact: {
        clipPath: frame([fab.top - sheet.top, sheet.right - fab.right, sheet.bottom - fab.bottom, fab.left - sheet.left], getComputedStyle(button).borderRadius),
        backgroundColor: style.getPropertyValue("--accent"),
      },
      expanded: {
        clipPath: frame([0, 0, 0, 0], style.borderRadius),
        backgroundColor: style.getPropertyValue("--bg-surface"),
      },
    };
  }

  function showRecent() {
    if (!drawer || !launcher || drawer.open) return;
    resetDialog();
    // Some touch/desktop WebViews do not focus a clicked button before entering a modal.
    launcher.focus({ preventScroll: true });
    drawer.showModal();
    open = true;
    if (strip) strip.scrollLeft = scrollX;
    if (reduceMotion()) return;
    const { compact, expanded } = morphFrames(drawer, launcher);
    motion = drawer.animate([compact, expanded], {
      duration: 240, easing: getComputedStyle(drawer).getPropertyValue("--ease-spring"),
    });
    reveal = pane.animate([{ opacity: 0 }, { opacity: 1 }], 180);
  }

  export function dismiss(swipe = false) {
    if (!drawer?.open || !launcher || closing) return;
    if (reduceMotion()) {
      open = false;
      return;
    }
    closing = true;
    gesture = undefined;
    const style = getComputedStyle(drawer);
    const from = { clipPath: style.clipPath, backgroundColor: style.backgroundColor };
    const opacity = getComputedStyle(pane).opacity;
    stopMotion();

    // A swipe continues away from the finger. Tap, Back, and Escape fold to the FAB.
    if (swipe) {
      motion = drawer.animate([
        { transform: `translateY(${dragY}px)` },
        { transform: "translateY(calc(100% + 32px + var(--app-safe-area-bottom)))" },
      ], { duration: 155, easing: "ease-in", fill: "forwards" });
    } else {
      const { compact, expanded } = morphFrames(drawer, launcher);
      motion = drawer.animate([from.clipPath === "none" ? expanded : from, compact],
        { duration: 180, easing: "ease-in", fill: "forwards" });
      reveal = pane.animate([{ opacity }, { opacity: 0 }], { duration: 110, fill: "forwards" });
    }
    void motion.finished.then(() => { open = false; }, () => {});
  }

  function selectBook(entry: ShelfEntry, trigger: HTMLButtonElement) {
    if (closing || gesture?.axis === "down") return;
    stopMotion();
    // Measure the cover at rest even if a short pull is still springing back.
    drawer?.getAnimations().forEach(animation => animation.finish());
    onRead(entry, trigger);
    open = false;
  }

  function startDrag(event: PointerEvent) {
    if (closing || !event.isPrimary || event.button !== 0) return;
    ignoreHandleClick = false;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    if (event.currentTarget instanceof HTMLElement) event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent) {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = Math.abs(event.clientX - gesture.x);
    const dy = event.clientY - gesture.y;
    if (!gesture.axis && Math.max(dx, Math.abs(dy)) >= 8) {
      gesture.axis = dy > dx ? "down" : "other";
      ignoreHandleClick = true;
      if (gesture.axis === "down") stopMotion();
    }
    if (gesture.axis === "down") dragY = Math.max(0, dy);
  }

  function endDrag(event: PointerEvent, released: boolean) {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dy = event.clientY - gesture.y;
    const dx = Math.abs(event.clientX - gesture.x);
    const shouldDismiss = released && gesture.axis === "down" && dy >= 64 && dy > dx;
    if (!released) ignoreHandleClick = true;
    gesture = undefined;
    if (shouldDismiss) dismiss(true);
    else dragY = 0;
  }

  function outsideDrawer(event: PointerEvent) {
    if (!drawer?.open || event.target !== drawer) return false;
    const { left, right, top, bottom } = drawer.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  }

  function startBackdropPress(event: PointerEvent) {
    // closedby is absent on older Android WebViews and WebKitGTK.
    if ("closedBy" in HTMLDialogElement.prototype || !event.isPrimary || event.button !== 0) return;
    backdropClick = false;
    backdropPointer = outsideDrawer(event) ? event.pointerId : undefined;
  }

  function endBackdropPress(event: PointerEvent) {
    if (backdropPointer !== event.pointerId) return;
    backdropPointer = undefined;
    backdropClick = event.type === "pointerup" && outsideDrawer(event);
  }
</script>

<button
  class="recent-fab"
  type="button"
  bind:this={launcher}
  data-shelf-recent-return
  aria-label="展开最近在读"
  aria-haspopup="dialog"
  aria-expanded={open}
  title="最近在读"
  onclick={showRecent}
>
  <BookOpen size={24} strokeWidth={1.8} aria-hidden="true" />
</button>

{#if holdingCover}
  <div class="held-cover-scrim" aria-hidden="true"></div>
{/if}
<dialog
  class="recent-drawer"
  class:holding-cover={holdingCover}
  class:dragging={gesture?.axis === "down"}
  style:--drag-y={`${dragY}px`}
  inert={holdingCover}
  aria-labelledby="recent-drawer-title"
  closedby="any"
  bind:this={drawer}
  onclose={resetDialog}
  oncancel={(event) => { event.preventDefault(); dismiss(); }}
  onpointerdown={startBackdropPress}
  onpointerup={endBackdropPress}
  onpointercancel={endBackdropPress}
  onclick={(event) => { if (backdropClick && event.target === drawer) dismiss(); }}
>
  <div class="drawer-pane" bind:this={pane}>
    <button
      type="button"
      class="drawer-handle"
      aria-label="收起最近在读"
      onclick={(event) => { if (!ignoreHandleClick || event.detail === 0) dismiss(); }}
      onpointerdown={startDrag}
      onpointermove={moveDrag}
      onpointerup={(event) => endDrag(event, true)}
      onpointercancel={(event) => endDrag(event, false)}
      onlostpointercapture={(event) => endDrag(event, false)}
    >
      <span aria-hidden="true"></span>
    </button>
    <div class="drawer-head">
      <h2 id="recent-drawer-title">最近在读</h2>
    </div>
    <div class="recent-strip" bind:this={strip} onscroll={(event) => {
      if (open) scrollX = event.currentTarget.scrollLeft;
    }}>
      {#each entries as entry, index (entry.book.id)}
        <button
          type="button"
          class="recent-book"
          data-shelf-area="recent"
          data-book-id={entry.book.id}
          title={entry.book.title}
          onclick={(event) => selectBook(entry, event.currentTarget)}
        >
          <BookCover book={entry.book} {index} percent={entry.fact?.percent ?? null} coverRevision={coverRevision[entry.book.id] ?? 0} />
          <span class="recent-title">{entry.book.title}</span>
        </button>
      {/each}
    </div>
  </div>
</dialog>

<style>
  .recent-fab {
    position: fixed;
    z-index: 38;
    right: calc(24px + var(--app-safe-area-right));
    bottom: calc(24px + var(--app-safe-area-bottom));
    width: var(--shelf-recent-fab-size);
    height: var(--shelf-recent-fab-size);
    display: grid;
    place-items: center;
    border-radius: var(--radius-md);
    background: var(--accent);
    color: var(--accent-ink);
    box-shadow: var(--shadow-island);
    touch-action: manipulation;
  }

  .recent-fab :global(svg) { pointer-events: none; }

  @media (hover: hover) {
    .recent-fab:hover { background: var(--accent-hover); }
    .drawer-handle:hover { background: var(--bg-well); }
  }

  .recent-fab[aria-expanded="true"] { opacity: 0; }

  .recent-drawer {
    position: fixed;
    inset: auto calc(24px + var(--app-safe-area-right)) calc(24px + var(--app-safe-area-bottom)) auto;
    width: min(640px, calc(100% - 48px - var(--app-safe-area-left) - var(--app-safe-area-right)));
    max-width: none;
    max-height: calc(100vh - 48px - var(--app-safe-area-top) - var(--app-safe-area-bottom));
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
    color: var(--ink-primary);
    box-shadow: var(--shadow-popover);
    overscroll-behavior: contain;
    transform: translateY(var(--drag-y));
  }

  @media (prefers-reduced-motion: no-preference) {
    .recent-drawer[open]:not(.dragging) { transition: transform 160ms var(--ease-spring); }
  }

  .recent-drawer::backdrop {
    background: var(--bg-scrim);
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
    overflow: hidden;
    overscroll-behavior: contain;
  }

  /* Visible solely for the opening cover handoff, inert and outside the top layer. */
  .recent-drawer.holding-cover:not([open]) { display: block; z-index: 97; }
  .held-cover-scrim {
    position: fixed;
    inset: 0;
    z-index: 96;
    background: var(--bg-scrim);
    pointer-events: none;
  }

  .drawer-pane { padding: 0 16px 16px; }

  .drawer-handle {
    display: grid;
    place-items: center;
    width: 64px;
    height: 44px;
    margin: 2px auto 0;
    border-radius: var(--radius-md);
    cursor: grab;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
  }

  .drawer-handle:active { cursor: grabbing; background: var(--bg-well-active); }
  .drawer-handle span {
    width: 34px;
    height: 4px;
    border-radius: var(--radius-pill);
    background: var(--ink-muted);
  }

  .drawer-head { padding: 0 4px 12px; }
  .drawer-head h2 { font-size: 18px; margin: 0; }

  .recent-strip { display: flex; gap: 14px; overflow-x: auto; overscroll-behavior-inline: contain; padding: 4px; }
  .recent-book { width: 106px; flex: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; align-content: start; text-align: left; }
  .recent-title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
    line-height: 1.4;
    font-weight: 600;
  }

  @media (max-width: 899px) {
    .recent-fab {
      right: calc(16px + var(--app-safe-area-right));
      bottom: calc(var(--shell-mobile-nav-offset) + var(--shelf-recent-fab-gap) + var(--app-safe-area-bottom));
    }

    .recent-drawer {
      inset: auto 0 0;
      width: 100%;
      max-height: calc(100vh - var(--app-safe-area-top) - 12px);
      border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    }

    .drawer-pane {
      padding: 0 calc(16px + var(--app-safe-area-right)) calc(16px + var(--app-safe-area-bottom)) calc(16px + var(--app-safe-area-left));
    }
  }
</style>
