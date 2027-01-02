import assert from "node:assert/strict";
import test from "node:test";
import {
  BOOK_OPENING,
  DURATION,
  SPRING_GESTURE,
  SPRING_INDICATOR,
  motion,
  prefersReducedMotion,
  rubberBand,
} from "../src/shared/motion.ts";
import { computeBookOpeningGeometry } from "../src/features/reader/book-opening.ts";

function withReducedMotion(reduced: boolean, run: () => void) {
  const prevWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      matchMedia: (query: string) => ({
        matches: reduced && query === "(prefers-reduced-motion: reduce)",
      }),
    },
  });
  try {
    run();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
    }
  }
}

test("motion presets return expected durations normally and zero when reduced motion is enabled", () => {
  withReducedMotion(false, () => {
    assert.equal(prefersReducedMotion(), false);
    assert.equal(motion.panelIn().duration, DURATION.panel);
    assert.equal(motion.panelOut().duration, DURATION.exitPanel);
    assert.equal(motion.subviewIn(1).x, 18);
    assert.equal(motion.subviewIn(-1).x, -18);
    assert.equal(motion.subviewIn(0).x, 0);
    assert.equal(motion.barIn().duration, DURATION.item);
    assert.equal(motion.barOut().duration, DURATION.exitBase);
    assert.equal(motion.floatingIn().duration, DURATION.floating);
    assert.equal(motion.floatingOut().duration, DURATION.exitFast);
    assert.equal(motion.contextMenuIn().duration, DURATION.medium);
    assert.equal(motion.contextMenuOut().duration, DURATION.exitMenu);
    assert.equal(motion.badgeIn().duration, DURATION.base);
    assert.equal(motion.chromeIn().duration, DURATION.base);
    assert.equal(motion.chromeOut().duration, DURATION.fast);
    assert.equal(motion.scrim().duration, DURATION.base);
    assert.equal(motion.crossfade().duration, DURATION.crossfade);
    assert.equal(motion.disclosure().duration, DURATION.disclosure);
    assert.equal(motion.contextBar().duration, DURATION.base);
    assert.equal(motion.listItemIn(true).duration, DURATION.item);
    assert.equal(motion.listItemIn(false).duration, 0);
  });

  withReducedMotion(true, () => {
    assert.equal(prefersReducedMotion(), true);
    assert.equal(motion.panelIn().duration, 0);
    assert.equal(motion.panelOut().duration, 0);
    assert.equal(motion.subviewIn(1).duration, 0);
    assert.equal(motion.barIn().duration, 0);
    assert.equal(motion.barOut().duration, 0);
    assert.equal(motion.floatingIn().duration, 0);
    assert.equal(motion.floatingOut().duration, 0);
    assert.equal(motion.contextMenuIn().duration, 0);
    assert.equal(motion.contextMenuOut().duration, 0);
    assert.equal(motion.badgeIn().duration, 0);
    assert.equal(motion.chromeIn().duration, 0);
    assert.equal(motion.chromeOut().duration, 0);
    assert.equal(motion.scrim().duration, 0);
    assert.equal(motion.crossfade().duration, 0);
    assert.equal(motion.disclosure().duration, 0);
    assert.equal(motion.contextBar().duration, 0);
    assert.equal(motion.listItemIn(true).duration, 0);
  });
});

test("rubberBand is monotonic, odd-symmetric, and bounded by maxOffset", () => {
  assert.equal(rubberBand(0), 0);
  const a = rubberBand(-20);
  const b = rubberBand(-80);
  const c = rubberBand(-1000);
  assert.ok(a < 0 && b < a && c < b);
  assert.ok(Math.abs(c) < 68);
  assert.equal(rubberBand(40), -rubberBand(-40));
  assert.ok(Math.abs(rubberBand(-500, 10, 80)) < 10);
});

test("spring constants match canonical notes motion tuning", () => {
  assert.deepEqual(SPRING_INDICATOR, { stiffness: 0.24, damping: 0.8 });
  assert.deepEqual(SPRING_GESTURE, { stiffness: 0.28, damping: 0.72 });
});

test("book opening timing constants are positive", () => {
  assert.ok(BOOK_OPENING.zoom > 0);
  assert.ok(BOOK_OPENING.turn > 0);
  assert.ok(BOOK_OPENING.hold > 0);
  assert.ok(BOOK_OPENING.enter > 0);
});

test("computeBookOpeningGeometry projects full-height framed reader accurately across viewports", () => {
  const cases = [
    { width: 360, height: 720, expectPortrait: true },
    { width: 360, height: 770, expectPortrait: true },
    { width: 320, height: 640, expectPortrait: true },
    { width: 768, height: 1024, expectPortrait: false },
    { width: 1280, height: 800, expectPortrait: false },
  ];

  for (const { width, height, expectPortrait } of cases) {
    for (const origin of [null, { left: 18, top: 140, width: 96, height: 144 }]) {
      const geo = computeBookOpeningGeometry({ width, height }, origin);
      assert.equal(geo.viewportWidth, width);
      assert.equal(geo.viewportHeight, height);
      assert.ok(Math.abs(geo.bookHeight / geo.bookWidth - 1.5) < 0.001);
      if (width * 0.88 <= height * 0.82 * (2 / 3)) {
        assert.ok(Math.abs(geo.bookWidth - width * 0.88) < 0.01);
      } else {
        assert.ok(Math.abs(geo.bookHeight - height * 0.82) < 0.01);
      }

      const f = geo.readerFrame;
      assert.ok(Math.abs(f.scale - geo.bookHeight / height) < 0.0001);
      assert.equal(f.clipTop, 0);
      assert.equal(f.clipBottom, 0);
      const visibleTop = f.ty + f.clipTop * f.scale;
      const visibleHeight = (height - f.clipTop - f.clipBottom) * f.scale;
      assert.ok(Math.abs(visibleTop - geo.bookTop) < 0.01, `top mismatch on ${width}x${height}`);
      assert.ok(Math.abs(visibleHeight - geo.bookHeight) < 0.01, `height mismatch on ${width}x${height}`);

      const of = geo.openReaderFrame;
      assert.equal(of.clipTop, 0);
      assert.equal(of.clipBottom, 0);
      const openVisibleTop = of.ty + of.clipTop * of.scale;
      const openVisibleHeight = (height - of.clipTop - of.clipBottom) * of.scale;
      assert.ok(Math.abs(openVisibleTop - geo.openTop) < 0.01, `openTop mismatch on ${width}x${height}`);
      assert.ok(Math.abs(openVisibleHeight - geo.openHeight) < 0.01, `openHeight mismatch on ${width}x${height}`);

      if (expectPortrait) {
        assert.equal(f.clipLeft, 0);
        assert.equal(f.clipRight, 0);
        assert.equal(geo.openWidth, geo.bookWidth);
        assert.equal(geo.spineShiftX, 0);
        assert.equal(of.clipLeft, 0);
        assert.equal(of.clipRight, 0);
        const scaledWidth = width * f.scale;
        assert.ok(f.tx >= geo.bookLeft - 0.01, `scaled left outside book on ${width}x${height}`);
        assert.ok(f.tx + scaledWidth <= geo.bookLeft + geo.bookWidth + 0.01, `scaled right outside book on ${width}x${height}`);
      } else {
        const openVisibleLeft = of.tx + of.clipLeft * of.scale;
        const openVisibleWidth = (width - of.clipLeft - of.clipRight) * of.scale;
        assert.ok(Math.abs(openVisibleLeft - geo.openLeft) < 0.01, `openLeft mismatch on ${width}x${height}`);
        assert.ok(Math.abs(openVisibleWidth - geo.openWidth) < 0.01, `openWidth mismatch on ${width}x${height}`);
        assert.ok(
          width - of.clipLeft - of.clipRight >= Math.min(width, 824) - 0.01,
          `desktop/tablet column clipped on ${width}x${height}`,
        );
      }
      if (origin) {
        assert.equal(geo.hasOrigin, true);
        assert.ok(geo.startScale >= 0.12 && geo.startScale <= 1);
      } else {
        assert.equal(geo.hasOrigin, false);
        assert.equal(geo.startScale, 0.56);
      }
    }
  }
});
