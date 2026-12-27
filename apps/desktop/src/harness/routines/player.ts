import { context2d } from "../canvas";
import { roles } from "../model";
import { type Rig, rig } from "../rig";
import { castOf, type Selection } from "./moments";
import { outingDistance } from "./outing";
import { draw } from "./paint";
import { type Act, duration, type Friend, perform } from "./score";

const stillTime: Partial<Record<Act, number>> = {
  dash: 1.26,
  stroll: 1.2,
  tag: 6.04,
  round: 3.4,
  sit: 3.4,
  nap: 6,
  littleCloud: 7.5,
};
const isPhysical = (act: Act) =>
  ["round", "tag", "stroll", "dash", "sit", "nap", "littleCloud"].includes(act);

export function arrange(entry: Selection, w: number, h: number, close: boolean): Friend[] {
  const cast = castOf(entry);
  const walking = "action" in entry && isPhysical(entry.action);
  const spacing = cast.length === 2 ? 0.225 : 0.288;
  const dash = "action" in entry && entry.action === "dash";
  const strideRoom = dash ? (close ? 2.89 : 3.42) : close ? 2.3 : 3.23;
  const height = walking
    ? Math.min(
        h * (close ? 0.91 : 0.76),
        w / (cast.length === 3 ? 3.95 : cast.length === 2 ? 3.51 : strideRoom),
      )
    : close && cast.length === 1
      ? Math.min(h * 1.49, w * 1.52)
      : Math.min(h * (cast.length === 1 ? 0.855 : 0.77), w * (cast.length === 3 ? 0.441 : 0.62));
  return cast.map((provider, i) => {
    const seat = "seats" in entry ? entry.seats[i] : 0;
    // Centre the whole round trip, not the starting pose. Even the zoomed
    // replay has room for a complete near-foot and far-foot stride.
    const travel =
      dash || ("action" in entry && entry.action === "stroll")
        ? Math.min(w - height * 1.14, height * outingDistance(provider, dash))
        : 0;
    return {
      provider,
      id: String(i),
      top: 5,
      area: { x: 0, y: 0, width: w, height: h },
      x:
        w * (0.5 + (seat - (cast.length - 1) * 0.5) * spacing * (cast.length === 2 ? 2 : 1)) -
        travel / 2,
      y: !walking && close && cast.length === 1 ? height + h * 0.081 : h * 0.935,
      height: height * (provider === "antigravity" && cast.length > 1 ? 0.972 : 1),
    };
  });
}
// The same rigs, time curves and interaction props as on the desktop. A replay
// is a new staging of an event and cannot send commands to the desktop actors.
export class Player {
  private models: Rig[] = [];
  private context: CanvasRenderingContext2D;
  private team: Friend[] = [];
  private entry?: Selection;
  private nextFrame = 0;
  private anchor = 0;
  private time = 0;
  private limit = 0;
  private closing = false;
  private run = false;
  private zoomed = false;
  private last = -1;
  private resize: ResizeObserver;
  private version = 0;
  private scale = 1;
  private callback?: (status: { seconds: number; playing: boolean; failed?: boolean }) => void;
  constructor(
    private canvas: HTMLCanvasElement,
    private slider: HTMLInputElement,
    private timer: HTMLElement,
    private line: HTMLElement,
    private fps: number,
  ) {
    this.context = context2d(canvas);
    this.resize = new ResizeObserver(this.layout);
    this.resize.observe(canvas);
    document.addEventListener("visibilitychange", this.visible);
  }
  private visible = () => {
    if (document.hidden) this.cancel();
    else if (this.run) this.resume();
  };
  private cancel() {
    cancelAnimationFrame(this.nextFrame);
    this.nextFrame = 0;
  }
  private layout = () => {
    const el = this.canvas;
    if (!this.entry || !el.clientWidth || !el.clientHeight) return;
    const w = el.clientWidth,
      h = el.clientHeight;
    this.scale = Math.min(devicePixelRatio || 1, 2);
    el.width = Math.round(w * this.scale);
    el.height = Math.round(h * this.scale);
    this.team = arrange(this.entry, w, h, this.zoomed);
    this.draw();
  };
  private report(failed = false) {
    this.callback?.({ seconds: this.limit, playing: this.run, failed });
  }
  async select(entry: Selection, auto: boolean, callback: NonNullable<Player["callback"]>) {
    this.cancel();
    const id = ++this.version;
    this.callback = callback;
    this.models = [];
    this.entry = entry;
    this.run = false;
    this.line.textContent = "";
    this.canvas.dataset.state = "loading";
    this.layout();
    try {
      const loaded = await Promise.all(castOf(entry).map((p) => rig(p)));
      if ("action" in entry && isPhysical(entry.action))
        await Promise.all(loaded.map((r) => r.cells.prepare()));
      if (id !== this.version || this.closing) return;
      this.models = loaded;
      this.limit =
        "action" in entry ? duration[entry.action] : loaded[0].clips()[entry.clip].seconds;
      const still = "action" in entry ? stillTime[entry.action] : undefined;
      this.time = auto ? 0 : (still ?? this.limit * 0.39);
      this.slider.max = String(this.limit);
      this.canvas.dataset.state = "ready";
      this.last = -1;
      this.draw();
      if (auto) this.resume();
      else this.report();
    } catch {
      if (id !== this.version || this.closing) return;
      this.canvas.dataset.state = "failed";
      this.report(true);
    }
  }
  zoom(on: boolean) {
    this.zoomed = on;
    this.layout();
  }
  seek(t: number) {
    this.time = Math.min(this.limit, Math.max(0, t));
    this.anchor = performance.now() - this.time * 1000;
    this.draw();
  }
  pause() {
    this.cancel();
    this.run = false;
    this.report();
  }
  resume() {
    if (this.closing || !this.models.length) return;
    this.cancel();
    this.run = true;
    if (this.time >= this.limit - 0.003) this.time = 0;
    this.anchor = performance.now() - this.time * 1000;
    this.report();
    if (!document.hidden) this.nextFrame = requestAnimationFrame(this.frame);
  }
  private frame = (now: number) => {
    if (this.closing || !this.run || document.hidden) return;
    if (this.last === -1 || now - this.last >= 1000 / this.fps - 1) {
      this.time = Math.min(this.limit, Math.max(0, (now - this.anchor) / 1000));
      this.last = now;
      this.draw();
      if (this.time >= this.limit) {
        this.pause();
        return;
      }
    }
    this.nextFrame = requestAnimationFrame(this.frame);
  };
  private draw() {
    const { canvas, entry, models, time: t, limit } = this;
    const c = this.context,
      team = this.team;
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    c.clearRect(0, 0, width, height);
    if (!entry || !team.length || models.length !== team.length || !limit) return;
    const scene =
      "action" in entry ? perform(entry.action, team, Math.min(t, limit - 0.0001)) : undefined;
    const line = scene?.line;
    const speech = line ? `${roles[team[Number(line.actor)].provider].name}　${line.text}` : "";
    if (this.line.textContent !== speech) this.line.textContent = speech;
    this.slider.value = String(t);
    const clock = (s: number) =>
      `${Math.floor(s / 60)}∶${String(Math.floor(s % 60)).padStart(2, "0")}`;
    const time = `${clock(t)} / ${clock(Math.ceil(limit))}`;
    if (this.timer.textContent !== time) this.timer.textContent = time;
    for (const [index, p] of team.entries()) {
      const actor = models[index];
      const d = scene?.directions.get(p.id);
      const s = p.height;
      c.save();
      c.translate(d?.position?.x ?? p.x, d?.position?.y ?? p.y);
      if (!d?.body) {
        const halo = c.createRadialGradient(0, -s * 0.58, 0, 0, -s * 0.58, s * 0.49);
        halo.addColorStop(0, `${roles[p.provider].accent}50`);
        halo.addColorStop(1, `${roles[p.provider].accent}00`);
        c.fillStyle = halo;
        c.fillRect(-s * 0.5, -s * 1.1, s, s * 1.1);
      }
      c.save();
      c.scale(1, 0.11);
      const shadow = c.createRadialGradient(0, 0, 0, 0, 0, s * 0.35);
      shadow.addColorStop(0, "#070c23f7");
      shadow.addColorStop(1, "#070c2300");
      c.fillStyle = shadow;
      c.fillRect(-s * 0.36, -s * 0.36, s * 0.72, s * 0.72);
      c.restore();
      actor.draw(c, 0, 0, s, {
        time: t * 1000 + index * 836,
        body: d?.body,
        motion: true,
        faceX: d?.faceX ?? 0,
        faceY: d?.faceY ?? 0,
        lean: d?.lean ?? 0,
        action: 0.025,
        bounce: 0,
        relish: 0,
        lift: s * (d?.lift ?? 0),
        cue: "clip" in entry ? { name: entry.clip, progress: t / limit } : d?.cue,
      });
      c.restore();
    }
    if (scene) for (const item of scene.props) draw(c, item);
  }
  destroy() {
    this.closing = true;
    this.cancel();
    this.resize.disconnect();
    document.removeEventListener("visibilitychange", this.visible);
    this.models = [];
  }
}
