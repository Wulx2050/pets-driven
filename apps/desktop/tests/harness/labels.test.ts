import { describe, expect, it } from "vitest";
import { arrange, type Label } from "@/harness/labels";

function check(items: Label[], w: number, h: number) {
  arrange(items, w, h);
  for (const [i, box] of items.entries()) {
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.top + box.height).toBeLessThanOrEqual(h);
    expect(box.x - box.width / 2).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width / 2).toBeLessThanOrEqual(w);
    for (const other of items.slice(i + 1)) {
      expect(
        Math.abs(other.x - box.x) >= (box.width + other.width) / 2 + 3 ||
          box.top >= other.top + other.height + 3 ||
          other.top >= box.top + box.height + 3,
      ).toBe(true);
    }
  }
}
describe("desktop captions", () => {
  it("shares displacement in a pair", () => {
    const items = [240, 320].map((x) => ({ x, top: 260, width: 100, height: 23 }));
    check(items, 520, 290);
    expect(items[0].x + items[1].x).toBe(560);
  });
  it("keeps all six session names visible in a corner", () => {
    const items = Array.from({ length: 6 }, (_, i) => ({
      x: 1660 - 81 * i,
      top: 993 - (i % 3),
      width: 125 - i,
      height: 24,
    }));
    check(items, 1707, 1019);
    expect(new Set(items.map((b) => b.top)).size).toBeLessThanOrEqual(3);
  });
  it("wraps speech into several lines on a narrow desktop", () => {
    const items = Array.from({ length: 9 }, (_, i) => ({
      x: 350 - 5 * i,
      top: 402,
      width: 144,
      height: 37,
    }));
    check(items, 420, 440);
  });
});
