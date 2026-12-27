import { type Facing, gait, palmPoint } from "../body/stride";
import { type Provider, providers } from "../model";
import { ease, type Mark, perform, type Step } from "./score";

type Spot = { cx: number; floor: number; size: number };
type Dancer = Step & { role: Provider; opacity: number };
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const between = (a: Spot, b: Spot, u: number): Spot => ({
  cx: mix(a.cx, b.cx, u),
  floor: mix(a.floor, b.floor, u),
  size: mix(a.size, b.size, u),
});
const opposite = (f: Facing): Facing => (f === 1 ? -1 : 1);

// The soloist stays in the centre. The two guests step towards her
// in turn. Depth gives a tall, split pane a second row of performers.
export function ensemble(mark: Mark, width: number, height: number, dialogue: number): Dancer[] {
  const t = mark.ms / 1000;
  const [left, right] = providers.filter((k) => k !== mark.role);
  const narrow = ease((height / width - 0.74) / 0.68);
  const solo = perform({ ...mark, act: "dance", motion: true }, width, height, dialogue);
  const mid = width / 2;
  const unit = Math.min(width / 3.42, height * 0.57);
  const level = height * 0.85;
  const pulse = solo.pulse;

  function form(role: Provider, side: -1 | 0 | 1): Dancer {
    const main = side === 0;
    const face: Facing = side === 1 ? -1 : 1;
    const rest = {
      cx: mid + side * unit * 1.015,
      floor: level - (main ? 0 : unit * (0.095 + narrow * 0.78)),
      size: unit * (main ? 1.09 + 0.44 * narrow : 0.89 + 0.09 * narrow),
    };
    const pose = {
      ...solo.pose,
      body: undefined,
      cue: undefined,
      faceX: -side * 0.7,
      action: 0.32,
      bounce: 0,
      lean: 0,
    };
    const d: Dancer = { ...rest, role, pose, pulse, opacity: 1 };
    function move(a: Spot, b: Spot, u: number) {
      const k = ease(u);
      Object.assign(d, between(a, b, k));
      const distance = Math.hypot(a.cx - b.cx, (a.floor - b.floor) * 0.66) / unit;
      const f: Facing = b.cx < a.cx ? -1 : 1;
      if (distance > 0.11 && u > 0.02 && u < 0.98) {
        d.pose.body = gait(role, "walk", f, 0.18 + k * distance);
        d.pose.faceX = f;
      }
    }
    function play(f: Facing, frame: 0 | 1 | 2, lift = 0) {
      d.pose.body = { clip: "play", facing: f, frame, lift };
    }
    function jump(u: number, f: Facing) {
      if (u < 0.23 || u > 0.8) play(f, 0);
      else {
        const rise = (u - 0.23) / 0.57;
        play(f, 2, (role === "antigravity" ? 0.155 : 0.118) * 4 * rise * (1 - rise));
      }
    }
    if (t < 2) {
      const u = ease((t - 0.14) / 1.72);
      if (main) {
        Object.assign(d, between(solo, rest, u));
        d.pose.cue = { name: "Greet", progress: t / 2 };
      } else {
        const v = (t - (side === -1 ? 0.16 : 0.46)) / 1.36;
        d.opacity = ease(v * 2.5);
        move(
          { cx: mid + side * 1.19 * unit, floor: rest.floor - unit * 0.22, size: unit * 0.72 },
          rest,
          v,
        );
      }
    } else if (t < 7) {
      const f: Facing = t < 4.5 ? -1 : 1;
      const local = t - (f === -1 ? 2 : 4.5);
      const trigger = f === -1 ? left : right;
      // On a portrait stage, the third performer watches from the raised
      // centre mark. Set the two floor heights from actual palm positions.
      const h = Math.min(height * 0.56, width * (0.304 + 0.133 * narrow));
      const x = mid + f * h * (0.095 - 0.505 * narrow);
      const a = palmPoint(mark.role, f, h);
      const b = palmPoint(trigger, opposite(f), h * 0.97);
      const place = main
        ? { cx: x, floor: level, size: h }
        : side === f
          ? { cx: x + a.x - b.x, floor: level + a.y - b.y, size: h * 0.97 }
          : {
              cx: mid + side * unit * (1.04 - 0.83 * narrow),
              floor: level - unit * (0.15 + 1.44 * narrow),
              size: (0.86 - 0.09 * narrow) * unit,
            };
      const u = Math.min(local / 0.78, (2.5 - local) / 0.74, 1);
      move(rest, place, u);
      d.pose.faceX = main ? f : face;
      if (u >= 1) {
        if (main || side === f) {
          const start = main ? 1.01 : 0.925;
          play(main ? f : opposite(f), local >= start && local < 1.54 ? 1 : 0);
        } else d.pose.cue = { name: "Delight", progress: (local - 0.78) / 0.98 };
      }
    } else if (t < 11.75) {
      // A three-part canon. The movement passes left to right, then echoes back.
      const when = t < 9.5 ? 7.55 + (side + 1) * 0.5 : 9.55 + (1 - side) * 0.5;
      const u = t - when;
      if (u >= 0 && u < 1) jump(u, main && t > 9.5 ? -1 : face);
      else {
        d.pose.faceX = main ? Math.sin((t - 7.9) * Math.PI) : face * 0.8;
        d.pose.cue = { name: "Tiptoe", progress: t % 1 };
      }
    } else if (t < 13.25) {
      jump((t - 11.75) / 1.5, face);
    } else {
      const u = (t - 13.25) / 2.75;
      d.pose.cue = { name: "Nod", progress: Math.min(1, u * 1.45) };
      d.pose.faceX = 0;
      if (main) Object.assign(d, between(rest, solo, ease((t - 14.6) / 1.4)));
      else d.opacity = 1 - ease((t - 14.5) / 1.22);
    }
    return d;
  }
  return [form(left, -1), form(right, 1), form(mark.role, 0)];
}
