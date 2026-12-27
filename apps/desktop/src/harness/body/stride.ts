import type { Provider } from "../model";
import type { Action } from "./frames";

export type Facing = 1 | -1;
export type Pace = "walk" | "run";

// Coordinates are measured at the sole on the contact drawings. Units are
// thousandths of standing height, positive toward the rear of the stride.
// Each row is one two-step cycle and begins with the near foot leading.
const soles = {
  codex: {
    walk: [-187, -101, -3, 174, -213, -84, -1, 142],
    run: [-275, -81, 94, 395, -275, -81, 103, 277],
    walkRight: [-237, -77, -26, 142, -203, -61, -23, 144],
    runRight: [-275, -63, 144, 460, -251, -52, 127, 285],
  },
  antigravity: {
    walk: [-180, -79, 16, 157, -183, -71, 5, 135],
    run: [-226, -71, 105, 330, -216, -85, 105, 290],
    walkRight: [-175, -35, 32, 176, -240, -6, 40, 190],
    runRight: [-232, -38, 184, 352, -236, -104, 193, 326],
  },
  deepseek: {
    walk: [-217, -146, -14, 171, -201, -125, -55, 164],
    run: [-257, -87, 83, 354, -270, -108, 92, 343],
    walkRight: [-215, -161, -4, 203, -196, -68, 2, 209],
    runRight: [-277, -50, 98, 325, -282, -103, 113, 335],
  },
};
export const stride = { walk: 0.8, run: 1.52 };

// Use travelled distance instead of a wall-clock loop. On each planted
// frame the support foot stays at (step origin + foot reach). A little
// roll is allowed as the weight passes from the heel to the toe.
export function gait(role: Provider, clip: Pace, facing: Facing, distance: number): Action {
  const run = clip === "run";
  const phase = (Math.max(0, distance) / stride[clip]) * 8;
  const index = Math.round(phase);
  const frame = index % 8;
  const beat = frame % 4;
  const track = soles[role];
  const x = facing === 1 ? (run ? track.runRight : track.walkRight) : track[clip];
  const airborne = run && beat === 0;
  const planted = (run ? -0.08 : -0.19) + ((beat - (run ? 1 : 0)) * stride[clip]) / 8;
  const roll = ((phase - index) * stride[clip]) / 8;
  const align = planted - x[frame] / 1000;
  // Do not yank the pelvis sideways to compensate for a costume hem or
  // the very last tip of a pointed toe. The trailing foot is unloading.
  const offset = airborne
    ? 0
    : -facing * (Math.max(-0.044, Math.min(0.044, align)) + roll * (beat === 3 ? 0.32 : 0.68));
  const lift = airborne ? 0.062 * (1 - (phase - index) ** 2 * 2.32) : 0;
  return { clip, frame, facing, lift, offset };
}

// The small pet, high heels, and long sleeves have different reach even
// with equal standing height. These are the two actual palm centres in
// the high-five drawings. Keep the original asymmetric character designs.
const reach = {
  codex: [
    [0.43, 0.79],
    [0.436, 0.794],
  ],
  antigravity: [
    [0.466, 0.752],
    [0.387, 0.786],
  ],
  deepseek: [
    [0.432, 0.756],
    [0.454, 0.78],
  ],
};
export function palmPoint(role: Provider, facing: Facing, height: number) {
  const [x, y] = reach[role][facing === 1 ? 1 : 0];
  return { x: x * height * facing, y: -y * height };
}
