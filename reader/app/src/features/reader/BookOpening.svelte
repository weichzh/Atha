<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { BOOK_OPENING, prefersReducedMotion } from "../../shared/motion.ts";
  import type { LibraryBook } from "../../library.ts";
  import type { ReaderPalette } from "../../lib/types.ts";
  import BookCover from "../../shared/components/BookCover.svelte";
  import {
    computeBookOpeningGeometry,
    type BookOpeningOrigin,
    type ReaderOpeningPresentation,
  } from "./book-opening.ts";

  type OpeningPhase = "zooming" | "waiting" | "opening" | "entering" | "done";

  let {
    book,
    title = "",
    origin = null,
    palette = "light",
    solidBackdrop = false,
    ready,
    onPresentationChange,
  }: {
    book: LibraryBook | null;
    title?: string;
    origin?: BookOpeningOrigin | null;
    palette?: ReaderPalette;
    solidBackdrop?: boolean;
    ready: boolean;
    onPresentationChange?: (next: ReaderOpeningPresentation | null) => void;
  } = $props();

  function readViewport() {
    if (typeof window === "undefined") return { width: 360, height: 720 };
    return { width: window.innerWidth, height: window.innerHeight };
  }

  let phase = $state<OpeningPhase>("zooming");
  let unfolded = $state(false);
  let geometry = $state(untrack(() => computeBookOpeningGeometry(readViewport(), origin)));
  let zoomDone = false;
  let destroyed = false;
  let phaseTimer: ReturnType<typeof setTimeout> | null = null;
  let unfoldRaf: number | null = null;

  const pageSheetClip = $derived.by(() => {
    if (phase === "entering") {
      return "inset(0px 0px 0px 0px round 0px 0px 0px 0px)";
    }
    const left = unfolded ? geometry.openLeft : geometry.bookLeft;
    const width = unfolded ? geometry.openWidth : geometry.bookWidth;
    const right = Math.max(0, geometry.viewportWidth - left - width);
    const bottom = Math.max(0, geometry.viewportHeight - geometry.openTop - geometry.openHeight);
    return `inset(${geometry.openTop}px ${right}px ${bottom}px ${left}px round 2px 10px 10px 2px)`;
  });

  function clearPhaseTimer() {
    if (phaseTimer !== null) {
      clearTimeout(phaseTimer);
      phaseTimer = null;
    }
  }

  function clearUnfoldRaf() {
    if (unfoldRaf !== null) {
      cancelAnimationFrame(unfoldRaf);
      unfoldRaf = null;
    }
  }

  function startEntering() {
    if (destroyed || phase === "done") return;
    clearPhaseTimer();
    phase = "entering";
    onPresentationChange?.({ phase: "entering", durationMs: BOOK_OPENING.enter });
    phaseTimer = setTimeout(() => {
      if (destroyed) return;
      phaseTimer = null;
      onPresentationChange?.(null);
      phase = "done";
    }, BOOK_OPENING.enter);
  }

  function startOpening() {
    if (destroyed || phase === "opening" || phase === "entering" || phase === "done") return;
    clearPhaseTimer();
    clearUnfoldRaf();
    geometry = computeBookOpeningGeometry(readViewport(), origin);
    unfolded = false;
    phase = "opening";
    onPresentationChange?.({ phase: "framed", ...geometry.readerFrame });
    if (geometry.openWidth > geometry.bookWidth + 0.5) {
      unfoldRaf = requestAnimationFrame(() => {
        unfoldRaf = null;
        if (destroyed || phase !== "opening") return;
        unfolded = true;
        onPresentationChange?.({
          phase: "framed",
          ...geometry.openReaderFrame,
          transitionMs: BOOK_OPENING.turn,
        });
      });
    } else {
      unfolded = true;
    }
    phaseTimer = setTimeout(startEntering, BOOK_OPENING.turn + BOOK_OPENING.hold);
  }

  onMount(() => {
    if (prefersReducedMotion()) {
      if (ready) {
        phase = "done";
        onPresentationChange?.(null);
      } else {
        phase = "waiting";
        onPresentationChange?.({ phase: "hidden" });
      }
    } else {
      geometry = computeBookOpeningGeometry(readViewport(), origin);
      onPresentationChange?.({ phase: "hidden" });
      phaseTimer = setTimeout(() => {
        if (destroyed) return;
        phaseTimer = null;
        zoomDone = true;
        if (ready) startOpening();
        else phase = "waiting";
      }, BOOK_OPENING.zoom);
    }

    return () => {
      destroyed = true;
      clearPhaseTimer();
      clearUnfoldRaf();
      onPresentationChange?.(null);
    };
  });

  $effect(() => {
    if (!ready || destroyed || phase === "opening" || phase === "entering" || phase === "done") return;
    if (prefersReducedMotion()) {
      clearPhaseTimer();
      onPresentationChange?.(null);
      phase = "done";
    } else if (zoomDone) {
      startOpening();
    }
  });
</script>

{#if phase !== "done"}
  <div
    class="opening-backdrop"
    class:solid={solidBackdrop}
    class:entering={phase === "entering"}
    data-palette={palette}
    style:--book-zoom-ms={`${BOOK_OPENING.zoom}ms`}
    style:--book-turn-ms={`${BOOK_OPENING.turn}ms`}
    style:--book-enter-ms={`${BOOK_OPENING.enter}ms`}
    aria-hidden="true"
  >
    <div class="scrim"></div>
    {#if phase === "opening" || phase === "entering"}
      <div
        class="page-shadow-shell"
        style:left={`${unfolded ? geometry.openLeft : geometry.bookLeft}px`}
        style:top={`${geometry.openTop}px`}
        style:width={`${unfolded ? geometry.openWidth : geometry.bookWidth}px`}
        style:height={`${geometry.openHeight}px`}
      ></div>
      <div
        class="page-sheet"
        style:clip-path={pageSheetClip}
      ></div>
    {/if}
  </div>

  <div
    class="opening"
    class:ready
    class:waiting={phase === "waiting"}
    class:open-cover={phase === "opening"}
    class:entering={phase === "entering"}
    data-phase={phase}
    data-palette={palette}
    style:--book-zoom-ms={`${BOOK_OPENING.zoom}ms`}
    style:--book-turn-ms={`${BOOK_OPENING.turn}ms`}
    style:--book-enter-ms={`${BOOK_OPENING.enter}ms`}
    style:--spine-shift-x={`${geometry.spineShiftX}px`}
    style:--spine-exit-x={`${-geometry.openLeft}px`}
    style:--spine-exit-sy={geometry.viewportHeight / geometry.openHeight}
    style:--start-x={`${geometry.startX}px`}
    style:--start-y={`${geometry.startY}px`}
    style:--start-scale={geometry.startScale}
    style:--start-opacity={geometry.hasOrigin ? 1 : 0.86}
    role="status"
    aria-label="正在打开书籍"
  >
    <div
      class="stage"
      class:unfolded
      aria-hidden="true"
      style:left={`${geometry.bookLeft}px`}
      style:top={`${geometry.bookTop}px`}
      style:width={`${geometry.bookWidth}px`}
      style:height={`${geometry.bookHeight}px`}
    >
      <div class="volume">
        {#if phase === "zooming" || phase === "waiting"}
          <div class="paper-backing"></div>
        {/if}
        {#if phase === "opening"}
          <div
            class="page-reveal-shadow"
            style:width={`${unfolded ? geometry.openWidth : geometry.bookWidth}px`}
          ></div>
        {/if}
        {#if phase === "opening" || phase === "entering"}
          <div class="spine-shadow"></div>
        {/if}
        <div class="lid">
          <div class="lid-front">
            {#if book}
              <BookCover {book} />
            {:else}
              <div class="plain">
                {#if title}<span>{title}</span>{/if}
              </div>
            {/if}
            <div class="lid-shade"></div>
          </div>
          <div class="lid-back">
            <div class="lid-back-shade"></div>
          </div>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .opening-backdrop {
    position: fixed;
    inset: 0;
    z-index: 10800;
    pointer-events: none;
    --backdrop-bg: rgba(15, 18, 16, 0.44);
    --page-surface: #faf9f5;
    --book-shadow: 0 32px 72px rgba(12, 16, 14, 0.36), 0 10px 24px rgba(12, 16, 14, 0.18);
  }
  .opening-backdrop[data-palette="paper"] {
    --page-surface: #f4efe4;
  }
  .opening-backdrop[data-palette="dark"] {
    --page-surface: #141413;
    --book-shadow: 0 32px 72px rgba(0, 0, 0, 0.62), 0 10px 24px rgba(0, 0, 0, 0.42);
  }
  .opening-backdrop[data-palette="warm-dark"] {
    --page-surface: #2b221c;
    --book-shadow: 0 32px 72px rgba(0, 0, 0, 0.62), 0 10px 24px rgba(0, 0, 0, 0.42);
  }
  .opening-backdrop.solid {
    --backdrop-bg: var(--page-surface);
  }
  .scrim {
    position: absolute;
    inset: 0;
    background: var(--backdrop-bg);
    animation: scrim-in var(--book-zoom-ms, 420ms) cubic-bezier(0.32, 0.08, 0.24, 1) both;
  }
  .page-shadow-shell {
    position: absolute;
    border-radius: 2px 10px 10px 2px;
    box-shadow: var(--book-shadow);
    opacity: 1;
    transition:
      left var(--book-turn-ms, 640ms) cubic-bezier(0.45, 0.05, 0.35, 1),
      width var(--book-turn-ms, 640ms) cubic-bezier(0.45, 0.05, 0.35, 1),
      opacity 180ms ease-out;
  }
  .opening-backdrop.entering .page-shadow-shell {
    opacity: 0;
  }
  .page-sheet {
    position: fixed;
    inset: 0;
    background: var(--page-surface);
    will-change: clip-path;
    transition: clip-path var(--book-turn-ms, 640ms) cubic-bezier(0.45, 0.05, 0.35, 1);
  }
  .opening-backdrop.entering .page-sheet {
    transition: clip-path var(--book-enter-ms, 420ms) cubic-bezier(0.32, 0.08, 0.22, 1);
  }

  .opening {
    position: fixed;
    inset: 0;
    z-index: 15000;
    overflow: hidden;
    --paper-front: linear-gradient(90deg, #d8d0be, #fffdf8 10%, #f7f3e8);
    --endpaper-bg: linear-gradient(90deg, #f1ebdd, #fbf9f2 84%, #ddd5c2);
    --page-shadow-bg: linear-gradient(
      90deg,
      rgba(16, 12, 8, 0.34) 0%,
      rgba(16, 12, 8, 0.16) 56%,
      rgba(16, 12, 8, 0) 100%
    );
    --spine-shadow-bg: linear-gradient(
      90deg,
      rgba(20, 15, 9, 0.22) 0%,
      rgba(20, 15, 9, 0.1) 26%,
      rgba(20, 15, 9, 0.025) 60%,
      rgba(20, 15, 9, 0) 100%
    );
    --book-shadow: 0 32px 72px rgba(12, 16, 14, 0.36), 0 10px 24px rgba(12, 16, 14, 0.18);
  }
  .opening.open-cover,
  .opening.entering {
    pointer-events: none;
  }
  .opening[data-palette="paper"] {
    --endpaper-bg: linear-gradient(90deg, #ebe3d1, #f7f2e7 84%, #d6ccb5);
  }
  .opening[data-palette="dark"] {
    --endpaper-bg: linear-gradient(90deg, #1b1c1a, #242522 84%, #141413);
    --page-shadow-bg: linear-gradient(
      90deg,
      rgba(0, 0, 0, 0.56) 0%,
      rgba(0, 0, 0, 0.28) 56%,
      rgba(0, 0, 0, 0) 100%
    );
    --spine-shadow-bg: linear-gradient(
      90deg,
      rgba(0, 0, 0, 0.44) 0%,
      rgba(0, 0, 0, 0.2) 26%,
      rgba(0, 0, 0, 0.05) 60%,
      rgba(0, 0, 0, 0) 100%
    );
    --book-shadow: 0 32px 72px rgba(0, 0, 0, 0.62), 0 10px 24px rgba(0, 0, 0, 0.42);
  }
  .opening[data-palette="warm-dark"] {
    --endpaper-bg: linear-gradient(90deg, #2d241e, #392e26 84%, #241c17);
    --page-shadow-bg: linear-gradient(
      90deg,
      rgba(0, 0, 0, 0.56) 0%,
      rgba(0, 0, 0, 0.28) 56%,
      rgba(0, 0, 0, 0) 100%
    );
    --spine-shadow-bg: linear-gradient(
      90deg,
      rgba(0, 0, 0, 0.44) 0%,
      rgba(0, 0, 0, 0.2) 26%,
      rgba(0, 0, 0, 0.05) 60%,
      rgba(0, 0, 0, 0) 100%
    );
    --book-shadow: 0 32px 72px rgba(0, 0, 0, 0.62), 0 10px 24px rgba(0, 0, 0, 0.42);
  }

  .stage {
    position: absolute;
    perspective: 1600px;
    transition: transform var(--book-turn-ms) cubic-bezier(0.45, 0.05, 0.35, 1);
  }
  .opening.open-cover .stage.unfolded,
  .opening.entering .stage.unfolded {
    transform: translate3d(var(--spine-shift-x, 0px), 0, 0);
  }
  .volume {
    position: relative;
    width: 100%;
    height: 100%;
    transform-style: preserve-3d;
  }
  .opening[data-phase="zooming"] .volume {
    animation: book-zoom-in var(--book-zoom-ms) cubic-bezier(0.32, 0.08, 0.24, 1) both;
  }
  .opening.waiting .volume {
    animation: book-lift 2s ease-in-out infinite alternate;
  }

  .paper-backing {
    position: absolute;
    inset: 0;
    border-radius: 2px 10px 10px 2px;
    background: var(--paper-front);
  }
  .paper-backing::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: var(--book-shadow);
    pointer-events: none;
    opacity: 1;
  }
  .opening[data-phase="zooming"] .paper-backing::after {
    animation: shadow-rise var(--book-zoom-ms) cubic-bezier(0.32, 0.08, 0.24, 1) both;
  }

  .page-reveal-shadow {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    border-radius: 2px 10px 10px 2px;
    background: var(--page-shadow-bg);
    transform-origin: left center;
    pointer-events: none;
    transition: width var(--book-turn-ms) cubic-bezier(0.45, 0.05, 0.35, 1);
    animation: page-shadow-sweep 440ms cubic-bezier(0.42, 0.06, 0.3, 1) both;
  }

  .spine-shadow {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 32px;
    border-radius: 2px 0 0 2px;
    background: var(--spine-shadow-bg);
    transform-origin: left center;
    opacity: 1;
  }
  .opening.entering .spine-shadow {
    transform: translate3d(var(--spine-exit-x, 0px), 0, 0) scaleY(var(--spine-exit-sy, 1));
    opacity: 0;
    transition:
      transform var(--book-enter-ms) cubic-bezier(0.32, 0.08, 0.22, 1),
      opacity 180ms ease-out;
  }

  .lid {
    position: absolute;
    inset: 0;
    transform-origin: left center;
    transform-style: preserve-3d;
  }
  .lid-front,
  .lid-back {
    position: absolute;
    inset: 0;
    border-radius: 2px 10px 10px 2px;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    overflow: hidden;
  }
  .lid-front {
    transform: translateZ(0.5px);
    background: #f3efe6;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.22),
      inset 1px 0 0 rgba(255, 255, 255, 0.18),
      inset 0 0 0 0.5px rgba(255, 255, 255, 0.14),
      0 0 0 0.5px rgba(0, 0, 0, 0.14);
  }
  .lid-front :global(.cover) {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
  }
  .lid-front :global(.cover img) {
    object-fit: cover;
    object-position: center;
  }
  .lid-shade {
    position: absolute;
    inset: 0;
    z-index: 3;
    background: linear-gradient(90deg, rgba(16, 13, 10, 0.06), rgba(16, 13, 10, 0.36));
    opacity: 0;
    pointer-events: none;
  }
  .lid-back {
    transform: rotateY(180deg) translateZ(0.5px);
    background: var(--endpaper-bg);
    box-shadow: inset -14px 0 28px rgba(0, 0, 0, 0.18);
  }
  .lid-back-shade {
    position: absolute;
    inset: 0;
    background: rgba(12, 10, 8, 0.3);
    opacity: 0;
    pointer-events: none;
  }
  .plain {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    padding: 18% 12%;
    box-sizing: border-box;
    background: linear-gradient(155deg, #1b6f59 0%, #155e4b 56%, #0f4436 100%);
    color: #fff6da;
  }
  .plain span {
    font: 600 22px/1.45 serif;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  .opening.open-cover .lid {
    animation: book-cover-open var(--book-turn-ms) cubic-bezier(0.45, 0.05, 0.35, 1) both;
  }
  .opening.open-cover .lid-shade {
    animation: book-shade-in var(--book-turn-ms) ease-out both;
  }
  .opening.open-cover .lid-back-shade {
    animation: book-back-light var(--book-turn-ms) ease-out both;
  }
  .opening.entering .lid {
    transform: translate3d(-24px, 0, 0) rotateY(-175deg);
    opacity: 0;
    transition:
      opacity 200ms ease-out,
      transform 300ms ease-out;
  }
  .opening.entering .lid-front {
    visibility: hidden;
  }

  @keyframes scrim-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  @keyframes shadow-rise {
    from { opacity: 0.2; }
    to { opacity: 1; }
  }
  @keyframes book-zoom-in {
    from {
      transform: translate3d(var(--start-x), var(--start-y), 0) scale(var(--start-scale));
      opacity: var(--start-opacity);
    }
    to {
      transform: translate3d(0, 0, 0) scale(1);
      opacity: 1;
    }
  }
  @keyframes book-lift {
    from { transform: translate3d(0, 0, 0); }
    to { transform: translate3d(0, -4px, 0); }
  }
  @keyframes book-cover-open {
    from { transform: rotateY(0deg); }
    to { transform: rotateY(-175deg); }
  }
  @keyframes book-shade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  @keyframes book-back-light {
    0%, 42% { opacity: 1; }
    100% { opacity: 0; }
  }
  @keyframes page-shadow-sweep {
    from {
      transform: scaleX(1);
      opacity: 1;
    }
    to {
      transform: scaleX(0);
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .scrim,
    .opening[data-phase="zooming"] .volume,
    .opening[data-phase="zooming"] .paper-backing::after,
    .opening.waiting .volume,
    .page-reveal-shadow,
    .opening.open-cover .lid,
    .opening.open-cover .lid-shade,
    .opening.open-cover .lid-back-shade {
      animation: none;
    }
    .page-shadow-shell,
    .page-sheet,
    .page-reveal-shadow,
    .stage,
    .spine-shadow,
    .opening.entering .lid {
      transition: none;
    }
  }
</style>
