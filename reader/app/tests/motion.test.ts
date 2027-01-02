import assert from "node:assert/strict";
import test from "node:test";
import {
  DURATION,
  SPRING_GESTURE,
  SPRING_INDICATOR,
  motion,
  prefersReducedMotion,
  rubberBand,
} from "../src/shared/motion.ts";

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
