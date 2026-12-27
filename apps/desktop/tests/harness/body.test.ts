import { describe, expect, it } from "vitest";
import { drawing, sheets, track } from "@/harness/body/frames";
import { gait, palmPoint, stride } from "@/harness/body/stride";
import { providers } from "@/harness/model";

describe.each(providers)("Full-body poses for %s", (role) => {
  it("keeps every pose within its sheet, with a ground point and a consistent scale", () => {
    const atlas = sheets[role];
    expect(Object.keys(atlas)).toHaveLength(6);
    for (const [clip, s] of Object.entries(atlas)) {
      expect(s.frames).toHaveLength(["rest", "play"].includes(clip) ? 6 : 8);
      for (const f of s.frames) {
        expect(f.sx + f.w).toBeLessThanOrEqual(s.width);
        expect(f.sy + f.h).toBeLessThanOrEqual(s.height);
        expect(Math.min(f.x, f.w - f.x, f.y, f.h - f.y)).toBeGreaterThan(0);
        expect(f.unit).toBeGreaterThan(400);
      }
    }
  });
  it("advances the legs by distance, plants both walk steps and leaves the ground twice per run", () => {
    for (const pace of ["walk", "run"] as const) {
      for (const facing of [-1, 1] as const) {
        const strideFrames = Array.from({ length: 8 }, (_, i) =>
          gait(role, pace, facing, (i * stride[pace]) / 8),
        );
        expect(strideFrames.map((p) => p.frame)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        expect(strideFrames.filter((p) => p.lift)).toHaveLength(pace === "walk" ? 0 : 2);
        for (const p of strideFrames) {
          expect(sheets[role][track(p)].frames[drawing(role, p)]).toBeDefined();
          expect(Math.abs(p.offset ?? 0)).toBeLessThanOrEqual(0.045);
        }
        expect(gait(role, pace, facing, stride[pace] * 10).frame).toBe(0);
      }
    }
  });
  it("has left and right arms with a palm-height contact point", () => {
    for (const facing of [-1, 1] as const) {
      const hand = palmPoint(role, facing, 200);
      expect(hand.x * facing).toBeGreaterThan(70);
      expect(hand.y).toBeLessThan(-142);
      expect(drawing(role, { clip: "play", frame: 1, facing })).toBe(facing === -1 ? 1 : 4);
    }
  });
});
