import { resolveReaderPalette } from "../../../../web/reader-themes.mjs";
import { readReaderAppearance } from "../../library.ts";

export interface OpeningCover {
  source: HTMLElement;
  art: HTMLElement;
  rect: DOMRect;
  image: HTMLImageElement | null;
}

export interface OpeningPaperMeasure {
  left: number;
  top: number;
  width: number;
}

export function openingCoverFrame(rect: DOMRect, width: number, height: number) {
  const scale = Math.min((width * 0.72) / rect.width, (height * 0.61) / rect.height, 365 / rect.width);
  const size = { width: rect.width * scale, height: rect.height * scale };
  return {
    left: (width - size.width) / 2,
    top: height * 0.47 - size.height / 2,
    ...size,
    scale,
  };
}

/** Match the laid-out paper's measure to the closed book without reflow or stretching. */
export function openingPaperApproach(
  cover: ReturnType<typeof openingCoverFrame>,
  paper: OpeningPaperMeasure,
) {
  const scale = cover.width / paper.width;
  return {
    fromX: cover.left - paper.left * scale,
    fromY: cover.top - paper.top * scale,
    scale,
    coverToX: paper.left - cover.left,
    coverToY: paper.top - cover.top,
    coverToScale: cover.scale / scale,
  };
}

export function visibleOpeningCoverRect(source: HTMLElement): DOMRect | null {
  const rect = source.getBoundingClientRect();
  if (!rect.width || !rect.height ||
    rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return null;
  return rect;
}

export function captureOpeningCover(trigger?: HTMLElement): OpeningCover | null {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const stage = trigger?.querySelector<HTMLElement>(".cover-stage");
  const source = stage?.querySelector<HTMLElement>(".cover-art");
  const rect = source && visibleOpeningCoverRect(source);
  if (!stage || !source || !rect) return null;
  // The shelf may be showing a generated cover or a failed image, not the catalog URL.
  const art = stage.cloneNode(false) as HTMLElement;
  art.append(source.cloneNode(true));
  const image = art.querySelector("img");
  if (image?.classList.contains("loaded")) {
    image.removeAttribute("loading");
    return { source, art, rect, image };
  }
  image?.remove();
  return { source, art, rect, image: null };
}

export function readOpeningTheme() {
  const params = new URLSearchParams(location.search);
  const appearance = readReaderAppearance(
    params.has("verify") && !params.has("persist") ? null : undefined,
    params.has("state-probe"),
  );
  return resolveReaderPalette(appearance);
}
