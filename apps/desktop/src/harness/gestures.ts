import type { Provider } from "./model";
import type { Position } from "./relay";

const parts = {
  codex: [
    [0.215, -0.836],
    [0.165, -0.751],
  ],
  antigravity: [
    [-0.16, -0.77],
    [0.168, -0.83],
    [0.238, -0.682],
  ],
  deepseek: [
    [0.181, -0.747],
    [0.22, -0.4],
  ],
};
// These are accessory positions normalized to the original character height.
export function onProp(k: Provider, p: Position) {
  return parts[k].some(([x, y]) => Math.hypot(p.x - x, p.y - y) < 0.064);
}
export class Stroke {
  private origin = 0;
  private direction = 0;
  private reversals = 0;
  private last = -1000;
  private next = 0;
  move(x: number, t: number) {
    if (t < this.next) return false;
    if (t - this.last > 590) {
      this.reversals = 0;
      this.direction = 0;
      this.origin = x;
      this.last = t;
    }
    const dist = x - this.origin;
    if (Math.abs(dist) < 0.03) return false;
    const dir = Math.sign(dist);
    if (dir !== this.direction && this.direction !== 0) this.reversals++;
    this.direction = dir;
    this.last = t;
    this.origin = x;
    if (this.reversals < 2) return false;
    this.next = t + 2150;
    this.reversals = 0;
    return true;
  }
  leave() {
    this.last = -1000;
  }
}
