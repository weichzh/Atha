export interface BookOpeningOrigin {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ReaderOpeningFrame {
  tx: number;
  ty: number;
  scale: number;
  clipTop: number;
  clipRight: number;
  clipBottom: number;
  clipLeft: number;
  radiusSpine: number;
  radiusOuter: number;
}

export type ReaderOpeningPresentation =
  | { phase: "hidden" }
  | ({ phase: "framed"; transitionMs?: number } & ReaderOpeningFrame)
  | { phase: "entering"; durationMs: number };

export interface BookOpeningGeometry {
  viewportWidth: number;
  viewportHeight: number;
  bookLeft: number;
  bookTop: number;
  bookWidth: number;
  bookHeight: number;
  openLeft: number;
  openTop: number;
  openWidth: number;
  openHeight: number;
  spineShiftX: number;
  startX: number;
  startY: number;
  startScale: number;
  hasOrigin: boolean;
  readerFrame: ReaderOpeningFrame;
  openReaderFrame: ReaderOpeningFrame;
}

export function captureBookCoverOrigin(element: Element | null): BookOpeningOrigin | null {
  if (!element) return null;
  const target = element.querySelector(".cover") ?? element;
  const rect = target.getBoundingClientRect();
  if (!(rect.width > 8 && rect.height > 8)) return null;
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };
}

export function computeBookOpeningGeometry(
  viewport: { width: number; height: number },
  origin: BookOpeningOrigin | null,
): BookOpeningGeometry {
  const w = viewport.width > 0 ? viewport.width : 360;
  const h = viewport.height > 0 ? viewport.height : 720;

  const bookWidth = Math.min(w * 0.88, h * 0.82 * (2 / 3));
  const bookHeight = bookWidth * 1.5;
  const bookLeft = (w - bookWidth) / 2;
  const bookTop = (h - bookHeight) / 2;

  let startX = 0;
  let startY = 24;
  let startScale = 0.56;
  let hasOrigin = false;

  if (origin && origin.width > 8 && origin.height > 8) {
    startX = (origin.left + origin.width / 2) - (bookLeft + bookWidth / 2);
    startY = (origin.top + origin.height / 2) - (bookTop + bookHeight / 2);
    startScale = Math.max(0.12, Math.min(1, origin.width / bookWidth));
    hasOrigin = true;
  }

  const scale = bookHeight / h;
  const contentWidth = Math.min(w, 824);
  const openWidth = Math.min(w * 0.88, Math.max(bookWidth, contentWidth * scale));
  const openHeight = bookHeight;
  const openLeft = (w - openWidth) / 2;
  const openTop = bookTop;
  const spineShiftX = openLeft - bookLeft;

  const radiusSpine = 2 / scale;
  const radiusOuter = 10 / scale;

  function buildFrame(_frameLeft: number, frameTop: number, frameWidth: number, _frameHeight: number): ReaderOpeningFrame {
    const clipX = Math.max(0, (w - frameWidth / scale) / 2);
    return {
      tx: (w - w * scale) / 2,
      ty: frameTop,
      scale,
      clipTop: 0,
      clipRight: clipX,
      clipBottom: 0,
      clipLeft: clipX,
      radiusSpine,
      radiusOuter,
    };
  }

  const readerFrame = buildFrame(bookLeft, bookTop, bookWidth, bookHeight);
  const openReaderFrame = buildFrame(openLeft, openTop, openWidth, openHeight);

  return {
    viewportWidth: w,
    viewportHeight: h,
    bookLeft,
    bookTop,
    bookWidth,
    bookHeight,
    openLeft,
    openTop,
    openWidth,
    openHeight,
    spineShiftX,
    startX,
    startY,
    startScale,
    hasOrigin,
    readerFrame,
    openReaderFrame,
  };
}
