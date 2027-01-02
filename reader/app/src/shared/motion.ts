import { backOut, cubicOut, quintOut } from "svelte/easing";

export const SPRING_INDICATOR = { stiffness: 0.24, damping: 0.8 } as const;
export const SPRING_GESTURE = { stiffness: 0.28, damping: 0.72 } as const;

export const DURATION = {
  fast: 120,
  crossfade: 140,
  base: 160,
  floating: 170,
  medium: 180,
  item: 200,
  disclosure: 210,
  panel: 240,
  swiper: 280,
  exitFast: 100,
  exitMenu: 110,
  exitBase: 130,
  exitPanel: 180,
} as const;

export const BOOK_OPENING = {
  zoom: 420,
  turn: 640,
  hold: 180,
  enter: 420,
} as const;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function haptic(): void {
  window.AthaSystemBars?.postMessage("haptic:longPress");
}

function dur(ms: number, enabled = true): number {
  return enabled && !prefersReducedMotion() ? ms : 0;
}

export const motion = {
  panelIn: () => ({ x: 36, duration: dur(DURATION.panel), easing: quintOut }),
  panelOut: () => ({ x: 36, duration: dur(DURATION.exitPanel), easing: cubicOut }),
  subviewIn: (direction: -1 | 0 | 1 = 1) => ({
    x: direction * 18,
    duration: dur(DURATION.medium),
    easing: quintOut,
  }),
  barIn: () => ({ y: 18, duration: dur(DURATION.item), easing: quintOut }),
  barOut: () => ({ y: 14, duration: dur(DURATION.exitBase), easing: cubicOut }),
  floatingIn: () => ({ start: 0.9, duration: dur(DURATION.floating), easing: backOut }),
  floatingOut: () => ({ duration: dur(DURATION.exitFast), easing: cubicOut }),
  contextMenuIn: () => ({ start: 0.86, duration: dur(DURATION.medium), easing: backOut }),
  contextMenuOut: () => ({ start: 0.92, duration: dur(DURATION.exitMenu), easing: cubicOut }),
  badgeIn: () => ({ start: 0.72, duration: dur(DURATION.base), easing: backOut }),
  chromeIn: () => ({ duration: dur(DURATION.base), easing: cubicOut }),
  chromeOut: () => ({ duration: dur(DURATION.fast), easing: cubicOut }),
  scrim: () => ({ duration: dur(DURATION.base) }),
  crossfade: () => ({ duration: dur(DURATION.crossfade) }),
  disclosure: () => ({ duration: dur(DURATION.disclosure), easing: quintOut }),
  contextBar: () => ({ duration: dur(DURATION.base), easing: quintOut }),
  listItemIn: (enabled = true) => ({ y: 12, duration: dur(DURATION.item, enabled), easing: quintOut }),
} as const;

export function rubberBand(distance: number, maxOffset = 68, resistance = 88): number {
  return Math.sign(distance) * maxOffset * (1 - Math.exp(-Math.abs(distance) / resistance));
}

export function bindSheetBackdropDismiss(
  containerSelector: string,
  onDismiss: () => void,
): () => void {
  const host = document.querySelector(containerSelector);
  if (!host) return () => {};
  const listener = (event: Event) => {
    if (event.target instanceof Element && event.target.classList.contains("sheet-backdrop")) {
      onDismiss();
    }
  };
  host.addEventListener("click", listener);
  return () => host.removeEventListener("click", listener);
}
