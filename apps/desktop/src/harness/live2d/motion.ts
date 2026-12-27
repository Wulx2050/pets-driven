import type { Action } from "../body/frames";
import type { Provider } from "../model";
import type { Parameters } from "./core";

export type MotionName =
  | "Idle"
  | "Greet"
  | "Nod"
  | "Shake"
  | "Reach"
  | "Think"
  | "Stretch"
  | "Nap"
  | "Delight"
  | "Listen"
  | "Tiptoe"
  | "Stargaze"
  | "Clouds"
  | "Bubbles";
export type Cue = { name: MotionName; progress: number; weight?: number };
export interface Pose {
  time: number;
  faceX: number;
  faceY: number;
  bounce: number;
  relish: number;
  lean: number;
  action: number;
  lift: number;
  motion: boolean;
  cue?: Cue;
  body?: Action;
}
type Track = [number, number][];
export type Bank = Record<
  string,
  { seconds: number; loop: boolean; curves: Record<string, Track> }
>;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function channel(points: Track, at: number) {
  for (let i = 1; i < points.length; i++) {
    if (at > points[i][0]) continue;
    const [s, l] = points[i - 1],
      [t, r] = points[i];
    const u = clamp((at - s) / (t - s));
    return mix(l, r, u * u * (3 - 2 * u));
  }
  return points[points.length - 1][1];
}
export function sample(bank: Bank, cue: Cue, out: Parameters) {
  const track = bank[cue.name];
  if (!track) return;
  const p = clamp(cue.progress);
  const w = cue.weight ?? 1;
  const weight = w * (track.loop ? 1 : Math.min(clamp(p * 10), clamp((1 - p) * 10)));
  for (const name in track.curves) {
    const points = track.curves[name];
    out[name] = mix(out[name] ?? points[0][1], channel(points, p * track.seconds), weight);
  }
}

// Two damped oscillators for the inertia of long hair and secondary props.
// State belongs to each actor, never to a shared MOC3 instance.
export class Driver {
  private before = -1;
  private lastLean = 0;
  private hair = 0;
  private speed = 0;
  private tip = 0;
  private tipSpeed = 0;
  private glanceX = 0;
  private glanceY = 0;
  private dt = 0;
  private advance(time: number, angle: number) {
    this.dt = (time - this.before) / 1000;
    if (this.before === -1 || this.dt <= 0 || this.dt > 0.25) {
      if (this.dt !== 0) {
        this.hair = this.speed = this.tip = this.tipSpeed = 0;
        this.lastLean = angle;
      }
      this.dt = 0;
    }
    this.before = time;
    this.speed += Math.max(-4, Math.min(4, (this.lastLean - angle) * 10));
    this.lastLean = angle;
    for (let left = this.dt; left > 0; left -= 0.008) {
      const h = Math.min(left, 0.008);
      this.speed += h * (-94 * this.hair - 10.7 * this.speed);
      this.hair += this.speed * h;
      this.tipSpeed += h * (58 * (this.hair - this.tip) - 8 * this.tipSpeed);
      this.tip += this.tipSpeed * h;
    }
  }
  evaluate(role: Provider, pose: Pose, bank: Bank) {
    const out: Parameters = {};
    if (!pose.motion) {
      this.before = -1;
      return out;
    }
    const t = pose.time * 0.001,
      phase = (t / bank.Idle.seconds) % 1;
    sample(bank, { name: "Idle", progress: phase }, out);
    const a = pose.action;
    const wag = Math.sin(t * 4.2) * a;
    out.ParamBodyAngleZ = pose.lean * 87;
    out.ParamBodyAngleY = -pose.bounce * 4.7;
    out.ParamArmR = wag * 0.56;
    out.ParamArmL = Math.sin(t * 4.2 - 0.6) * a * 0.34;
    out.ParamTail = (out.ParamTail ?? 0) + Math.sin(4.2 * t - 1.37) * a * 0.65;
    out.ParamHem = pose.bounce * 0.36 + 0.5 * wag;
    out.ParamWingR = (out.ParamWingR ?? 0) + 0.56 * wag;
    out.ParamWingL = (out.ParamWingL ?? 0) + Math.sin(t * 4.2 - 0.21) * a * 0.48;
    out.ParamStep = pose.bounce * 0.32;
    if (pose.cue) sample(bank, pose.cue, out);
    this.advance(pose.time, (out.ParamBodyAngleZ ?? 0) * 0.075 + (out.ParamAngleZ ?? 0) * 0.022);
    const damp = this.dt ? 1 - Math.exp(-12 * this.dt) : 1;
    this.glanceX = mix(this.glanceX, pose.faceX, damp);
    this.glanceY = mix(this.glanceY, pose.faceY, damp);
    const fx = this.glanceX,
      fy = this.glanceY;
    out.ParamAngleX = (out.ParamAngleX ?? 0) + fx * 19;
    out.ParamAngleY = (out.ParamAngleY ?? 0) - fy * 14;
    out.ParamEyeBallX = (out.ParamEyeBallX ?? 0) + fx;
    out.ParamEyeBallY = (out.ParamEyeBallY ?? 0) + fy;
    out.ParamAngleZ =
      (out.ParamAngleZ ?? 0) + fx * 4.1 + pose.relish * (role === "antigravity" ? 10 : -6);
    out.ParamEyeLOpen = Math.min(out.ParamEyeLOpen ?? 1, 1 - pose.relish);
    out.ParamEyeROpen = Math.min(out.ParamEyeROpen ?? 1, 1 - pose.relish);
    out.ParamHairSide = (out.ParamHairSide ?? 0) + this.hair + 0.2 * wag;
    out.ParamHairBack = (out.ParamHairBack ?? 0) + this.tip * 0.98;
    out.ParamRibbon = (out.ParamRibbon ?? 0) - this.tip * 0.7 + 0.15 * wag;
    out.ParamTuft = (out.ParamTuft ?? 0) + this.hair * 0.8 + wag * 0.38;
    return out;
  }
}
