import type { Provider } from "../model";
import type { Position } from "../relay";
import type { Action } from "./frames";
import { gait, type Pace } from "./stride";

type Visit = { position: Position; body?: Action };
type Handoff = Visit & { released?: number; wasHeld?: boolean };

// Position ownership is explicit. A scene owns a temporary excursion, while
// a drag owns the anchor. Let go of a scene without jumping to that anchor.
export class Movement {
  private pending?: Handoff;
  private step = 0;
  private before?: { x: number; time: number; facing: number; pace: Pace };
  get resting() {
    return this.pending?.body?.clip === "rest";
  }
  reset() {
    this.pending = undefined;
    this.before = undefined;
    this.step = 0;
  }
  visit(
    role: Provider,
    h: number,
    home: Position,
    now: number,
    trip: Visit | undefined,
    held: boolean,
    gripped: boolean,
  ): Visit | undefined {
    if (trip) {
      this.pending = trip;
      return trip;
    }
    const old = this.pending;
    if (!old) return;
    if (held) {
      if (gripped) old.position = home;
      old.wasHeld = true;
      old.released = undefined;
      return old;
    }
    const seated = old.body?.clip === "rest";
    const waking = seated && (old.body?.frame ?? 0) >= 3;
    old.released ??= now;
    const dt = (now - old.released) / 1000;
    const pause = (waking ? 0.97 : seated ? 0.46 : 0) + (old.wasHeld ? 0.43 : 0);
    if (waking && dt < 0.7)
      return {
        position: old.position,
        body: {
          clip: "rest" as const,
          frame: dt < 0.39 ? 4 : dt < 0.56 ? 3 : 1,
          facing: -1 as const,
        },
      };
    if (seated && dt < (waking ? 0.89 : 0.31))
      return {
        position: old.position,
        body: { clip: "rest" as const, frame: 0, facing: -1 as const },
      };
    if (dt < pause) return { position: old.position };
    const dx = home.x - old.position.x,
      dy = home.y - old.position.y;
    const distance = Math.hypot(dx, dy) / h;
    const limit = Math.min(2.6, distance * 0.92);
    if (distance < 0.06 || dt >= pause + limit) {
      this.pending = undefined;
      return;
    }
    const t = (dt - pause) / limit;
    const u = t * t * (3 - 2 * t);
    return {
      position: { x: old.position.x + u * dx, y: old.position.y + u * dy },
      body: gait(role, distance > 1.45 ? "run" : "walk", dx > 0 ? 1 : -1, distance * u + 0.2),
    };
  }

  // Props and mixed Petdex / portrait chases come from the original physics
  // world. Read actual ground travel instead of synthesising a second path.
  follow(role: Provider, x: number, h: number, now: number, running: boolean) {
    const old = this.before;
    const dx = old ? (x - old.x) / h : 0;
    const dt = old ? (now - old.time) * 0.001 : 0;
    const speed = dt > 0 ? Math.abs(dx) / dt : 0;
    const facing = dx < 0 ? -1 : 1;
    const pace = running || speed > (old?.pace === "run" ? 1 : 1.38) ? "run" : "walk";
    this.before = { x, time: now, facing, pace };
    if (dt <= 0 || dt > 0.22 || speed < 0.18 || speed > 6.4) {
      this.step = 0;
      return;
    }
    if (old?.facing !== facing || old.pace !== pace) this.step = 0.2;
    this.step += Math.abs(dx);
    return gait(role, pace, facing, this.step);
  }
  stopFollowing() {
    this.before = undefined;
  }
}
