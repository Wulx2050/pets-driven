import { type Facing, gait, palmPoint } from "../body/stride";
import type { MotionName, Pose } from "../live2d/motion";
import type { Provider } from "../model";

export type Act = "invite" | "dance" | "trio" | "stars" | "bow" | "wish" | "gift";
export const dancing = (act: Act) => act === "dance" || act === "trio";
export type Mark = {
  act: Act;
  ms: number;
  role: Provider;
  count: number;
  motion: boolean;
  glance: [number, number];
  toward?: Facing;
};
export type Step = {
  cx: number;
  floor: number;
  size: number;
  pose: Pose;
  pulse: number;
};
export const duration = 16000;
// A pointed scale, two ears, and the back of a surfacing whale.
export const constellations = {
  codex: [
    [0.25, 0.25],
    [0.49, 0.18],
    [0.75, 0.25],
    [0.68, 0.42],
    [0.5, 0.54],
  ],
  antigravity: [
    [0.18, 0.45],
    [0.31, 0.21],
    [0.5, 0.35],
    [0.69, 0.21],
    [0.82, 0.45],
  ],
  deepseek: [
    [0.17, 0.43],
    [0.33, 0.26],
    [0.54, 0.25],
    [0.71, 0.42],
    [0.83, 0.31],
  ],
} as const;
export const releaseMs = 880;
export function releasePoint(role: Provider, toward: Facing, step: Step) {
  const palm = palmPoint(role, toward, step.size);
  return { provider: role, x: step.cx + palm.x, y: step.floor + palm.y };
}
const pi = Math.PI;
export const ease = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

// After the last tap, leave all five points visible in the space the
// character has vacated. Preserve the shape even in a portrait pane.
export function starMap(mark: Mark, width: number, height: number, step: Step) {
  const toward = mark.toward ?? 1;
  const amount =
    mark.act === "stars" ? 0 : mark.act === "gift" || !mark.motion ? 1 : ease(mark.ms / 580);
  const start = step.cx + toward * step.size * 0.33;
  const end = width * (toward > 0 ? 0.95 : 0.05);
  const extent = Math.min(Math.abs(end - start) * 1.27, step.size * 0.96);
  return (x: number, y: number) => {
    const px = (start + end) / 2 + (x - 0.5) * extent;
    const py = step.floor - step.size * 0.59 + (y - 0.355) * extent;
    return [x + (px / width - x) * amount, y + (py / height - y) * amount] as const;
  };
}

// All travel is in units of the standing model. Do not stretch the steps
// when the editor opens an extra panel or the viewport gets very wide.
export function perform(mark: Mark, width: number, height: number, dialogue: number): Step {
  const { act, ms, role, motion, glance, count } = mark;
  const dance = act === "dance";
  const game = act === "stars";
  const beats = ms / 500;
  const transition = motion && (!game || !count) ? ease(ms / 590) : 1;
  const open = dance || game ? transition : act === "invite" || act === "gift" ? 0 : 1 - transition;
  const floor = Math.min(height * 0.84, height - dialogue - 5) * (1 - open) + height * 0.87 * open;
  const size = Math.min(floor * (0.866 - open * 0.064), width * 0.705, height * 0.73);
  // The run curves upstage on narrow displays. Size and ground contact
  // share one perspective projection, with a fixed horizon above the floor.
  const depth = game ? 0 : 0.225 * ease((1.61 - width / height) / 0.61);
  const margin = role === "codex" ? 0.635 : 0.575;
  const lane = Math.max(0, Math.min(size * 0.69, width * 0.488 - size * (1 - depth) * margin));
  const pose: Pose = {
    time: ms,
    faceX: glance[0],
    faceY: glance[1],
    bounce: 0,
    relish: 0,
    lean: 0,
    action: 0,
    lift: 0,
    motion,
  };
  const step: Step = { cx: width / 2, floor, size, pose, pulse: 0 };
  if (act === "wish" || act === "gift") {
    const toward = mark.toward ?? 1;
    const shift = Math.max(0, Math.min(width * 0.185, width * 0.48 - size * margin, size * 0.58));
    const start = (constellations[role][4][0] - 0.5) * 1.14 * lane;
    const travel = -toward * shift - start;
    const progress = act === "gift" ? 1 : transition;
    step.cx += start + travel * progress;
    pose.faceX = toward * 0.63;
    if (progress < 1 && Math.abs(travel) > size * 0.12) {
      pose.body = gait(
        role,
        "walk",
        travel > 0 ? 1 : -1,
        0.16 + (progress * Math.abs(travel)) / size,
      );
      return step;
    }
  }
  if (!motion) return step;
  const cue = (name: MotionName, progress: number) => {
    pose.cue = { name, progress };
  };
  const lead: Facing = role === "antigravity" ? -1 : 1;
  function place(at: number) {
    const far = at * at * depth;
    step.cx = width / 2 + at * lane;
    step.size = size * (1 - far);
    step.floor = floor - size * far * 0.38;
  }
  function cross(start: number, end: number, progress: number, run = false) {
    const d = lane * (end - start);
    const f: Facing = d >= 0 ? 1 : -1;
    const phase = 0.54 * progress + 0.46 * ease(progress);
    const span = Math.hypot(d / size, depth * (end - start) * 1.62);
    place(start + (end - start) * phase);
    pose.faceX = f;
    pose.body = gait(role, run && span > 0.68 ? "run" : "walk", f, 0.18 + phase * span);
  }
  function accent(facing: Facing, frame: 0 | 1 | 2, u: number) {
    // Full, independently drawn wind-up, outstretched palm and high knee.
    // A ballistic flight has zero lift on departure and landing.
    const rise = frame === 2 ? (role === "antigravity" ? 0.147 : 0.1) : 0;
    pose.body = { clip: "play", facing, frame, lift: rise * 4 * u * (1 - u) };
  }
  if (act === "invite") {
    if (ms < 1020) cross(-lead, 0, ms / 1020);
    else if (ms < 2980) cue("Greet", (ms - 1020) / 1960);
    else cue("Listen", ((ms - 2980) / 5300) % 1);
    return step;
  }
  if (act === "wish" || act === "bow") {
    if (ms < 2080) cue(act === "wish" ? "Delight" : "Nod", ms / 2080);
    else cue("Listen", ((ms - 2080) / 5300) % 1);
    return step;
  }
  if (act === "gift") {
    const facing = mark.toward ?? 1;
    pose.faceX = facing;
    accent(facing, ms < 195 ? 0 : 1, 0);
    return step;
  }
  if (game) {
    const constellation = constellations[role];
    const star = constellation[Math.min(count, constellation.length - 1)];
    const prev = constellation[Math.max(0, count - 1)];
    const to = star[0] > 0.5 ? 1 : -1;
    pose.faceX = to * 0.9;
    pose.faceY = (star[1] - 0.34) * 2;
    const dest = (star[0] - 0.5) * 1.14;
    const start = count === 0 ? 0 : (prev[0] - 0.5) * 1.14;
    if (ms < 425 && count > 0) {
      step.cx += lane * start;
      accent(prev[0] > 0.5 ? 1 : -1, ms < 310 ? 1 : 0, ms / 425);
    } else if (ms < 935 && Math.abs(dest - start) > 0.17) {
      cross(start, dest, (ms - (count ? 425 : 0)) / (count ? 510 : 935));
    } else {
      step.cx += lane * dest;
      cue("Stargaze", (ms / 2200) % 1);
    }
    return step;
  }

  // Eight bars at 120 BPM. Two mirrored phrases, a quicker exchange
  // on the plucked eighth notes, then a landing and bow on the cadence.
  step.pulse = Math.max(0, Math.cos(beats * 2 * pi)) ** 3 * (1 - ease((beats - 25) / 4));
  pose.faceX = 0;
  pose.faceY = 0;
  pose.action = 0.85;
  pose.bounce = 0.6 * Math.sin(beats * 2 * pi);
  pose.lean = 0.07 * Math.sin(beats * pi);
  if (beats < 2) {
    cue("Tiptoe", beats / 2);
  } else if (beats < 4) {
    cross(0, -lead, (beats - 2) / 2);
  } else if (beats < 16) {
    const u = (beats - 4) % 6;
    const f: Facing = beats < 10 ? lead : lead === 1 ? -1 : 1;
    if (u < 2) {
      place(-f);
      accent(f, u < 0.42 || u > 1.57 ? 0 : 1, u / 2);
    } else if (u < 4) {
      cross(-f, f, (u - 2) / 2, true);
    } else {
      place(f);
      if (u < 4.24 || u > 5.24) accent(-f as Facing, 0, 0);
      else accent(-f as Facing, 2, u - 4.24);
    }
  } else if (beats < 18) {
    cross(-lead, 0, (beats - 16) / 2);
  } else if (beats < 22) {
    const u = (beats - 18) % 2;
    const f: Facing = beats < 20 ? lead : lead === 1 ? -1 : 1;
    step.cx += f * 0.13 * lane * Math.sin((u * pi) / 2);
    if (u < 0.42 || u > 1.79) accent(f, 0, 0);
    else if (u < 1.08) accent(f, 1, 0);
    else accent(f, 2, (u - 1.08) / 0.71);
  } else if (beats < 24) {
    cue(role === "deepseek" ? "Bubbles" : "Stretch", (beats - 22) / 2);
  } else if (beats < 26) {
    const u = beats - 24;
    if (u < 0.28 || u > 1.62) accent(lead, 0, 0);
    else accent(lead, 2, (u - 0.28) / 1.34);
  } else {
    pose.action = 0;
    pose.lean = 0;
    pose.bounce = 0;
    cue(beats < 29 ? "Nod" : "Delight", (beats - (beats < 29 ? 26 : 29)) / 3);
  }
  return step;
}
