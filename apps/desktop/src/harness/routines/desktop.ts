import { type Actor, element } from "../actor";
import { context2d } from "../canvas";
import type { Life } from "../life";
import { closest } from "../placement";
import { Day, type Invitation } from "./day";
import { remember } from "./moments";
import { draw } from "./paint";
import type { Friend, Scene } from "./score";
import type { Occupant } from "./space";

// Props never capture pointer hits. A few small layers follow the objects,
// even if the transparent desktop host spans several monitors.
class Decorations {
  private layers: CanvasRenderingContext2D[] = [];
  constructor(private field: HTMLElement) {}
  paint(scene?: Scene) {
    const list = scene?.props ?? [];
    for (const [i, o] of list.entries()) {
      let c = this.layers[i];
      if (!c) {
        const tile = element(this.field, "canvas", "room-charm");
        c = context2d(tile);
        this.layers.push(c);
      }
      const n = c.canvas;
      if (n.hidden) n.hidden = false;
      if (n.dataset.item !== o.type) n.dataset.item = o.type;
      const size = 160;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (n.width !== Math.round(dpr * size)) {
        n.width = n.height = Math.round(dpr * size);
        n.style.width = n.style.height = `${size}px`;
      }
      n.style.transform = `translate3d(${(o.x - size / 2).toFixed(2)}px,${(o.y - size / 2).toFixed(2)}px,0)`;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, size, size);
      draw(c, o, size * 0.5, size * 0.5);
    }
    for (let i = list.length; i < this.layers.length; i++) {
      if (!this.layers[i].canvas.hidden) this.layers[i].canvas.hidden = true;
    }
  }
}
export class DesktopDay {
  private painter: Decorations;
  private day = new Day(remember);
  private pending?: { id: string; request?: Invitation };
  private speech = "";
  private life?: Life;
  private speaker?: Actor;
  private action = "";
  constructor(private field: HTMLElement) {
    this.painter = new Decorations(field);
  }
  get active() {
    return this.day.active;
  }
  private show(scene?: Scene) {
    this.painter.paint(scene);
    const activity = scene?.action ?? "";
    if (this.action !== activity) {
      this.action = activity;
      this.field.dataset.activity = activity;
      this.field.dataset.cast = scene ? Array.from(scene.directions.keys()).join(" ") : "";
    }
    if (!scene?.line) {
      this.speaker?.finishAside();
      this.speech = "";
      this.speaker = undefined;
    }
  }
  cancel(life: Life, gap = 4100) {
    this.show();
    life.setPerforming(false);
    this.day.stop(life.now, gap);
    this.pending = undefined;
  }
  invite(id: string, request?: Invitation) {
    this.pending = { id, request };
  }
  tick(life: Life, actors: Map<string, Actor>, busy: boolean) {
    if (life !== this.life) {
      this.day = new Day(remember);
      this.life = life;
    }
    const manual = this.pending?.id;
    const request = this.pending?.request;
    this.pending = undefined;
    const { motion, socials, quiet, pets } = life.options;
    if (quiet || !pets || !motion || busy) {
      this.cancel(life);
      return;
    }
    const guests: Friend[] = [];
    const occupied: Occupant[] = [];
    for (const a of actors.values()) {
      const { id, provider, phase } = a.data;
      if (!a.ready || !a.lastHeight) continue;
      const x = a.center,
        y = a.bottom,
        height = a.lastHeight;
      const screen = life.areas.length === 1 ? 0 : closest(life.areas, { x, y: y - height / 2 });
      occupied.push({ id, x, y, height, screen, wide: !!a.data.pack });
      if (
        !provider ||
        !a.available(life.now, id === manual || request === "tag" || this.day.cast?.includes(id))
      )
        continue;
      if (phase !== "idle" && phase !== "done" && phase !== "interrupted") continue;
      guests.push({
        id,
        provider,
        x,
        y,
        height,
        screen,
        top: life.areas[screen].y,
        area: a.mobile ? life.areas[screen] : undefined,
      });
    }
    if (manual && !guests.some((g) => g.id === manual)) {
      actors.get(manual)?.say("等我忙完再来玩吧。", life.now);
      this.cancel(life);
      return;
    }
    if (request === "tag" && manual) {
      const start = guests.find((g) => g.id === manual);
      if (
        !start?.area ||
        start.area.width < start.height * 2.45 ||
        !guests.some((g) => g.id !== manual && g.screen === start.screen && g.area)
      ) {
        actors.get(manual)?.say("同一块屏幕上还缺一点地方，或者一位空闲伙伴。", life.now);
        this.cancel(life);
        return;
      }
    }
    const scene = this.day.tick(life.now, guests, {
      hour: new Date().getHours(),
      occupied,
      social: socials,
      request,
      manual,
    });
    if (!scene && manual && request) actors.get(manual)?.say("有点挤，挪开一点再试吧。", life.now);
    life.setPerforming(!!scene);
    this.show(scene);
    if (scene?.line && scene.line.text !== this.speech) {
      const { actor, text, duration } = scene.line;
      this.speaker = actors.get(actor);
      this.speaker?.say(text, life.now, duration * 1000, 0);
      this.speech = text;
    }
    return scene;
  }
}
