import { describe, expect, it } from "vitest";
import { type Bank, channel, Driver, sample } from "@/harness/live2d/motion";
import { neutral } from "@/harness/rig";

const bank: Bank = {
  Idle: {
    seconds: 5,
    loop: true,
    curves: {
      ParamEyeLOpen: [
        [0, 1],
        [2, 0],
        [3, 1],
        [5, 1],
      ],
      ParamEyeROpen: [
        [0, 1],
        [2, 0],
        [3, 1],
        [5, 1],
      ],
    },
  },
  Reach: {
    seconds: 2,
    loop: false,
    curves: {
      ParamArmR: [
        [0, 0],
        [1, 1],
        [2, 0],
      ],
      ParamBodyAngleZ: [
        [0, 0],
        [1, 9],
        [2, 0],
      ],
    },
  },
};
describe("Layered motion", () => {
  it("uses the same smoothstep as the exported restricted Bezier", () => {
    expect(
      channel(
        [
          [0, 0],
          [1, 1],
        ],
        0.25,
      ),
    ).toBeCloseTo(0.15625);
    const out = { ParamArmR: 0.1 };
    sample(bank, { name: "Reach", progress: 0.5 }, out);
    expect(out.ParamArmR).toBe(1);
    for (const progress of [-0.2, 0, 1, 1.2]) {
      const rest = { ParamArmR: 0.1 };
      sample(bank, { name: "Reach", progress }, rest);
      expect(rest.ParamArmR).toBe(0.1);
    }
  });
  it("does not mix gestures across expanded copies and stops cleanly after a pause", () => {
    const a = new Driver(),
      b = new Driver();
    a.evaluate("codex", neutral, bank);
    const gesture = a.evaluate(
      "codex",
      { ...neutral, time: 40, cue: { name: "Reach", progress: 0.5 } },
      bank,
    );
    expect(gesture.ParamArmR).toBe(1);
    expect(gesture.ParamHairSide).not.toBe(0);
    expect(b.evaluate("codex", { ...neutral, time: 40 }, bank).ParamArmR).toBeCloseTo(0);
    expect(a.evaluate("codex", { ...neutral, time: 41, motion: false }, bank)).toEqual({});
    const after = a.evaluate("codex", { ...neutral, time: 2000 }, bank);
    expect(after.ParamArmR).toBeCloseTo(0);
    expect(after.ParamHairSide).toBeCloseTo(0);
    expect(after.ParamEyeLOpen).toBe(0);
    expect(after.ParamEyeROpen).toBe(0);
  });
});
