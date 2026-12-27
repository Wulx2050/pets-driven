import { Actor, Dialogue, element, type Point } from "./actor";
import { control, hit, listPacks, native, on, snapshot, sprite } from "./api";
import { arrange, type CaptionBox } from "./labels";
import { clamp, Life, stepMs } from "./life";
import {
  emptyView,
  groupOf,
  labelOf,
  type Pack,
  type Play,
  type Provider,
  setLimit,
  sourceOf,
  type View,
} from "./model";
import { closest } from "./placement";
import type { Opening } from "./programs/types";
import type { Invitation } from "./routines/day";
import { DesktopDay } from "./routines/desktop";
import { StarGame } from "./StarGame";
import { Splash } from "./splash";
import type { Gift, Invitation as SceneInvitation, showInterlude } from "./theatre/Theatre";
import "./stage.css";

type Drag = Point & { id: string; pointer: number; offset: Point; moved: boolean };
type Guest = { pack: Pack; image: HTMLImageElement };

export class Stage {
  private view: View = { ...emptyView, revision: -1 };
  private life = new Life(innerWidth, innerHeight, [], true);
  private actors = new Map<string, Actor>();
  private dialogue = new Dialogue();
  private guests = new Map<string, Promise<Guest>>();
  private catalog: Promise<Pack[]> | null = null;
  private field: HTMLDivElement;
  private panel: HTMLDivElement;
  private splash: Splash;
  private interlude?: ReturnType<typeof showInterlude>;
  private inviting?: SceneInvitation;
  private stars: StarGame;
  private day: DesktopDay;
  private pointer: Point = { x: -2000, y: -2000 };
  private focus: string | null = null;
  private drag: Drag | null = null;
  private armed = false;
  private menuId = "";
  private menuTime = 0;
  private hold = 0;
  private disposed = false;
  private frameId = 0;
  private last = 0;
  private debt = 0;
  private lastDraw = 0;
  private props = new Map<string, HTMLDivElement>();
  private unsub: (() => void)[] = [];
  private listeners = new AbortController();
  private blink = false;
  private lastTap = { id: "", time: 0 };
  constructor(private host: HTMLElement) {
    host.classList.add("room-stage");
    this.field = element(host, "div", "room-field");
    this.panel = element(host, "div", "room-menu");
    this.panel.hidden = true;
    this.splash = new Splash(host);
    this.stars = new StarGame(this.field);
    this.day = new DesktopDay(this.field);
    const signal = this.listeners.signal;
    window.addEventListener("resize", this.resize, { signal });
    window.addEventListener("pointerdown", this.down, { signal });
    window.addEventListener("pointermove", this.move, { signal });
    window.addEventListener("pointerup", this.up, { signal });
    window.addEventListener("pointercancel", this.up, { signal });
    this.host.addEventListener("lostpointercapture", this.lostCapture, { signal });
    window.addEventListener("blur", this.blur, { signal });
    window.addEventListener("keydown", this.key, { signal });
    window.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    void this.connect();
  }
  private async connect() {
    const listeners = await Promise.all([
      on<View>("harness-roster", this.sync),
      on<Provider | Opening>("harness-splash", (p) => {
        this.leaveScene();
        this.splash.enqueue(p, this.view.options.motion);
      }),
      on<SceneInvitation | null>("harness-interlude", this.invite),
      on<Play>("harness-play", (mode) => this.play(mode)),
      on<[number, number, boolean]>("harness-pointer", ([x, y, esc]) => {
        if (esc && !this.blink) this.escape();
        this.blink = esc;
        this.track({ x, y });
      }),
    ]);
    if (this.disposed) {
      for (const f of listeners) f();
      return;
    }
    this.unsub = listeners;
    const state = await snapshot();
    if (this.disposed) return;
    this.sync(state);
    await control({ type: "ready" });
    if (!native) {
      const p = new URLSearchParams(location.search).get("splash") as Provider;
      if (["codex", "antigravity", "deepseek"].includes(p)) this.splash.enqueue(p, true);
    }
  }

  private loadGuest = (key: string): Promise<Guest> => {
    let asset = this.guests.get(key);
    if (!asset) {
      this.catalog ??= listPacks();
      asset = Promise.all([this.catalog, sprite(key)]).then(async ([packs, image]) => {
        let pack = packs.find((p) => p.key === key);
        if (!pack) {
          this.catalog = listPacks();
          pack = (await this.catalog).find((p) => p.key === key);
        }
        if (
          !pack ||
          image.naturalHeight !== pack.rows * pack.height ||
          image.naturalWidth !== pack.width * 8
        )
          throw new Error("Invalid pet atlas");
        return { image, pack };
      });
      this.guests.set(key, asset);
    }
    return asset;
  };
  private sync = (v: View) => {
    if (this.disposed || v.revision < this.view.revision) return;
    if (JSON.stringify(v.areas) !== JSON.stringify(this.view.areas)) this.rebuild(v);
    this.splash.area = v.areas[0];
    this.splash.areas = v.areas;
    if ((!this.view.options.quiet && v.options.quiet) || !v.options.pets) {
      this.stars.stop();
      this.day.cancel(this.life);
      for (const a of this.actors.values()) a.hush();
      if (v.options.quiet) this.splash.skip();
    }
    this.view = v;
    if (
      !v.options.pets ||
      !v.options.background ||
      !v.pets.length ||
      v.options.quiet ||
      v.options.passthrough
    ) {
      this.leaveScene();
    }
    this.field.hidden = !v.options.pets || !!this.interlude;
    this.life.sync(v.pets, v.options);
    const keys = new Set(v.pets.map((p) => p.id));
    for (const [id, actor] of this.actors)
      if (!keys.has(id)) {
        actor.remove();
        this.actors.delete(id);
      }
    for (const k of this.guests.keys())
      if (!v.pets.some((p) => p.pack === k)) this.guests.delete(k);
    for (const p of v.pets) {
      const a = this.actors.get(p.id);
      if (a) a.data = p;
      else
        this.actors.set(
          p.id,
          new Actor(this.field, p, this.life.now, this.loadGuest, this.dialogue),
        );
    }
    if (this.drag && !this.life.world.getEntity(this.drag.id)) this.releaseDrag();
    if (v.options.passthrough) this.blur();
    if (!v.options.pets || !v.pets.length) {
      this.day.cancel(this.life);
      this.stars.stop();
      this.blur();
      cancelAnimationFrame(this.frameId);
      this.frameId = 0;
      this.last = 0;
    } else if (!this.frameId) this.frameId = requestAnimationFrame(this.frame);
    if (this.menuId && !keys.has(this.menuId)) this.closeMenu();
  };
  private resize = () => {
    if (this.disposed || !innerWidth || !innerHeight) return;
    this.rebuild(this.view);
    this.sync(this.view);
  };
  private rebuild(view: View) {
    this.stars.stop();
    this.blur();
    this.day.cancel(this.life);
    this.life = new Life(innerWidth, innerHeight, view.areas, true);
    for (const a of this.actors.values()) a.remove();
    this.actors.clear();
    for (const p of this.props.values()) p.remove();
    this.props.clear();
    this.debt = 0;
    this.last = 0;
  }
  private play(mode: Play, picked?: Actor) {
    this.day.cancel(this.life, 9200);
    if (mode === "relay") {
      this.stars.start(this.life, this.actors, "manual");
      return;
    }
    this.stars.stop();
    if (this.view.options.quiet && mode !== "clear") return;
    if (mode === "tag" && this.view.options.motion && this.view.options.socials) {
      const ready = Array.from(this.actors.values()).filter(
        (a) => a.ready && ["idle", "done", "interrupted"].includes(a.data.phase),
      );
      const speaker = picked ?? ready[0];
      if (speaker?.mobile && ready.length >= 2 && ready.every((a) => a.mobile)) {
        this.life.stopRoaming();
        this.day.invite(speaker.data.id, "tag");
        return;
      }
    }
    const ok = this.life.play(mode);
    if (!ok) {
      const a = this.actors.values().next().value as Actor | undefined;
      a?.say(
        !this.view.options.motion
          ? "先开启动态效果吧。"
          : !this.view.options.socials
            ? "先开启相互嬉戏吧。"
            : (mode === "tag" || mode === "gather") &&
                this.life.pets.some((p) => this.life.pinned(p.id))
              ? "右键恢复自由活动，再来一起玩吧。"
              : "需要两位空闲伙伴哦。",
        this.life.now,
      );
    }
  }
  private frame = (stamp: number) => {
    if (this.disposed) return;
    this.frameId = requestAnimationFrame(this.frame);
    const hz = this.drag ? 60 : this.view.options.motion ? this.view.options.fps : 15;
    const interval = 1000 / hz;
    if (stamp - this.lastDraw < interval - 1) return;
    this.lastDraw =
      stamp -
      (((stamp - this.lastDraw) % interval) + 0.01 < interval - 1
        ? (stamp - this.lastDraw) % interval
        : 0);
    const elapsed = this.last ? Math.min(100, stamp - this.last) : stepMs;
    this.last = stamp;
    if (this.interlude) {
      this.arm(stamp);
      return;
    }
    this.debt += elapsed;
    const life = this.life;
    while (this.debt >= stepMs - 0.001) {
      life.step();
      this.debt -= stepMs;
    }
    const scene = life.frame;
    const busy = life.roaming || !!this.drag || !!this.menuId || scene.pets.some((p) => !!p.social);
    this.stars.tick(life, this.actors, this.day.active || busy || !!this.focus);
    const daily = this.day.tick(life, this.actors, busy || this.stars.active);
    const bodies = new Map(scene.bodies.map((b) => [b.id, b]));
    for (const p of scene.pets) {
      const a = this.actors.get(p.id);
      if (a)
        a.render(
          life,
          p,
          bodies.get(p.id),
          this.pointer,
          p.id === this.focus,
          this.drag?.id === p.id || this.menuId === p.id,
          this.stars.forActor(a),
          daily?.directions.get(p.id),
        );
    }
    const labels: CaptionBox[][] = life.areas.map(() => []);
    for (const actor of this.actors.values()) {
      const screen =
        life.areas.length === 1
          ? 0
          : closest(life.areas, { x: actor.center, y: actor.bottom - actor.lastHeight / 2 });
      actor.captions(labels[screen]);
    }
    for (const [i, boxes] of labels.entries()) {
      if (!boxes.length) continue;
      const area = life.areas[i];
      for (const box of boxes) {
        box.x -= area.x;
        box.top -= area.y;
      }
      arrange(boxes, area.width, area.height);
      for (const box of boxes) {
        box.x += area.x;
        box.top += area.y;
        box.caption.place(box);
      }
    }
    const seen = new Set<string>();
    for (const prop of scene.props ?? []) {
      const node = this.prop(prop.id, "ball");
      node.style.transform =
        "translate3d(" +
        (prop.position.x - prop.radius) +
        "px," +
        (prop.position.y - prop.radius) +
        "px,0) rotate(" +
        prop.angle +
        "rad)";
      seen.add(prop.id);
    }
    for (const item of scene.items ?? []) {
      const node = this.prop(item.id, item.kind);
      node.style.transform = `translate3d(${item.position.x - 16}px,${item.position.y - 28}px,0)`;
      seen.add(item.id);
    }
    for (const [id, node] of this.props)
      if (!seen.has(id)) {
        node.remove();
        this.props.delete(id);
      }
    if (this.drag && !this.life.world.getEntity(this.drag.id)) this.releaseDrag();
    if (this.menuId && stamp - this.menuTime > 6000) this.closeMenu();
    this.arm(stamp);
  };
  private prop(id: string, kind: string) {
    let el = this.props.get(id);
    if (!el) {
      el = element(this.field, "div", `room-prop ${kind}`);
      this.props.set(id, el);
      el.textContent = kind === "ball" ? "✦" : kind === "claws" ? "⚡" : "❧";
    }
    return el;
  }
  private target(p: Point): string | null {
    if (!this.view.options.pets || this.view.options.passthrough) return null;
    for (const [id, n] of this.props) {
      if (!n.classList.contains("ball")) continue;
      const rect = n.getBoundingClientRect();
      if (Math.hypot(rect.x + 14 - p.x, rect.y + 14 - p.y) < 15) return id;
    }
    for (const a of Array.from(this.actors.values()).reverse()) if (a.point(p)) return a.data.id;
    return null;
  }
  private arm(now: number) {
    this.focus = this.interlude ? null : this.target(this.pointer);
    let inside = this.interlude?.contains(this.pointer) ?? false;
    if (this.menuId) {
      const r = this.panel.getBoundingClientRect(),
        p = this.pointer;
      inside = p.x > r.left - 4 && p.x < r.right + 4 && p.y > r.top - 4 && p.y < r.bottom + 4;
      if (inside || this.focus === this.menuId) this.menuTime = now;
      else if (now - this.menuTime > 850) this.closeMenu();
    }
    const active = Boolean(this.drag || inside || this.focus);
    if (active !== this.armed || (active && now - this.hold > 450)) {
      this.armed = active;
      this.hold = now;
      void hit(active).catch(() => {
        this.armed = false;
      });
    }
    const cursor = this.drag ? "grabbing" : this.focus ? "grab" : "default";
    if (this.host.style.cursor !== cursor) this.host.style.cursor = cursor;
  }
  private track(p: Point) {
    this.pointer = p;
    if (!this.view.options.pets || !this.actors.size) return;
    if (
      !this.interlude &&
      this.view.options.motion &&
      !this.view.options.quiet &&
      !this.view.options.passthrough &&
      !this.drag
    )
      this.life.cursor(p);
    this.arm(performance.now());
  }
  private move = (e: PointerEvent) => {
    const p = { x: e.clientX, y: e.clientY };
    this.track(p);
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointer) return;
    if (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) > 5) {
      drag.moved = true;
      this.stars.stop();
      this.actors.get(drag.id)?.grab(this.life.now);
    }
    if (!drag.moved) return;
    const actor = this.actors.get(drag.id);
    if (actor) this.life.movePet(actor.data, { x: p.x + drag.offset.x, y: p.y + drag.offset.y });
    else this.life.pointer("pointer.move", e.pointerId, p.x, p.y, drag.id);
  };
  private down = (e: PointerEvent) => {
    if (this.interlude || this.panel.contains(e.target as Node)) return;
    const p = { x: e.clientX, y: e.clientY };
    this.closeMenu();
    this.track(p);
    const id = this.target(p);
    if (!id || this.drag) return;
    this.day.cancel(this.life);
    e.preventDefault();
    if (e.button === 2) {
      this.showMenu(id, p);
      return;
    }
    if (e.button !== 0) return;
    const actor = this.actors.get(id);
    const offset = actor
      ? { x: actor.center - p.x, y: actor.bottom - actor.lastHeight / 2 - p.y }
      : { x: 0, y: 0 };
    this.drag = { id, pointer: e.pointerId, ...p, offset, moved: false };
    this.host.setPointerCapture?.(e.pointerId);
    // Keep the grab point under the pointer. Only props use the engine's
    // throw gesture, so gravity cannot pull a dropped pet to the taskbar.
    if (!actor) this.life.pointer("pointer.down", e.pointerId, p.x, p.y, id);
    this.arm(performance.now());
  };
  private up = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    if (e.type === "pointercancel") {
      this.cancelDrag();
      this.arm(performance.now());
      return;
    }
    const a = this.actors.get(d.id);
    if (!a) this.life.pointer("pointer.up", e.pointerId, e.clientX, e.clientY, d.id);
    if (d.moved) {
      if (a) this.place(a, { x: e.clientX + d.offset.x, y: e.clientY + d.offset.y });
    } else {
      if (a) {
        const time = performance.now();
        if (a.data.focusable && this.lastTap.id === d.id && time - this.lastTap.time < 450) {
          void control({ type: "focus", id: sourceOf(a.data) }).catch(() =>
            a.say("暂时找不到窗口。", this.life.now),
          );
          this.lastTap = { id: "", time: 0 };
        } else this.lastTap = { id: d.id, time };
        this.life.world.acknowledgeAttentionHold(d.id);
        const nearby = Array.from(this.actors.values()).filter(
          (q) =>
            q !== a &&
            q.data.phase === "idle" &&
            Math.hypot(q.center - a.center, q.bottom - a.bottom) < a.lastHeight * 2.7,
        );
        nearby.sort((x, y) => Math.abs(x.center - a.center) - Math.abs(y.center - a.center));
        nearby[0]?.notice(a, this.life.now);
        if (a.touch(this.life.now, { x: e.clientX, y: e.clientY }) && this.view.options.motion)
          this.stars.start(this.life, this.actors, "manual", a);
      } else
        this.life.world.setPhysicsVelocity(d.id, {
          x: e.clientX > this.life.width / 2 ? -7 : 7,
          y: -12,
        });
    }
    this.releaseDrag();
    this.arm(performance.now());
  };
  private place(actor: Actor, center: Point | null) {
    const id = actor.data.id;
    if (center) this.life.movePet(actor.data, center);
    const point = center ? this.life.finishMove(id, true) : null;
    if (point === undefined) return;
    actor.drop(this.life.now);
    if (center) this.stars.start(this.life, this.actors, "near", actor);
    void control({ type: "place", id, point }).catch(() => {
      this.life.sync(this.view.pets, this.view.options);
      actor.say("位置保存失败，请再试一次。", this.life.now);
    });
  }
  private releaseDrag() {
    const d = this.drag;
    this.drag = null;
    if (d && this.host.hasPointerCapture?.(d.pointer)) this.host.releasePointerCapture(d.pointer);
  }
  private lostCapture = (e: PointerEvent) => {
    if (this.drag?.pointer === e.pointerId) this.cancelDrag();
  };
  private closeMenu() {
    this.panel.hidden = true;
    this.menuId = "";
  }
  private showMenu(id: string, p: Point) {
    const a = this.actors.get(id);
    if (!a) {
      this.play("clear");
      return;
    }
    this.menuId = id;
    this.menuTime = performance.now();
    this.panel.replaceChildren();
    element(this.panel, "strong", "room-menu-title").textContent = labelOf(a.data, this.view.pets);
    const add = (title: string, fn: () => void, warning = false) => {
      const button = element(this.panel, "button", "room-menu-button");
      button.textContent = title;
      if (warning) button.classList.add("dismiss");
      button.onclick = () => {
        this.closeMenu();
        fn();
        this.arm(performance.now());
      };
    };
    if (a.data.focusable)
      add(
        a.data.kind === "application" ? "切回应用" : "回到对话",
        () =>
          void control({ type: "focus", id: sourceOf(a.data) }).catch(() =>
            a.say("暂时找不到窗口。", this.life.now),
          ),
      );
    if (a.data.appId && a.data.kind !== "application" && !this.view.options.quiet)
      add(
        "窗内小剧场",
        () =>
          void control({ type: "interlude", id }).catch((error) =>
            a.say(typeof error === "string" ? error : "先打开对应的对话吧。", this.life.now),
          ),
      );
    if (this.life.pinned(id)) add("恢复自由活动", () => this.place(a, null));
    else add("固定在这里", () => this.place(a, { x: a.center, y: a.bottom - a.lastHeight / 2 }));
    add("摸摸头", () => a.touch(this.life.now));
    if (this.view.options.motion)
      add("传星", () => this.stars.start(this.life, this.actors, "manual", a));
    if (a.data.provider && this.view.options.motion && !this.view.options.quiet) {
      const invite = (request?: Invitation) => {
        this.stars.stop();
        this.life.stopRoaming();
        this.day.invite(id, request);
      };
      add("自由发挥", () => invite());
      if (a.mobile) {
        add("出去走走", () => invite("stroll"));
        add("跑个来回", () => invite("dash"));
        add("坐下歇歇", () => invite("sit"));
        add("趴下小睡", () => invite("nap"));
      }
    }
    if (!this.view.options.quiet) add("扔一颗球", () => this.play("ball"));
    if (!this.view.options.quiet && this.actors.size > 1) {
      add("追逐打闹", () => this.play("tag", a));
      add("一起律动", () => this.play("dance"));
    }
    add("打开共居室", () => void control({ type: "show" }));
    const group = this.view.groups.find((g) => g.key === groupOf(a.data));
    if (group && group.count > 1) {
      const show = group.shown === 1 ? Math.min(6, group.count) : 1;
      add(
        show === 1 ? "合并同类" : `展开同类 · ${show} 只`,
        () =>
          void control({
            type: "options",
            options: {
              ...this.view.options,
              limits: setLimit(this.view.options.limits, group.key, show),
            },
          }),
      );
    }
    if ((a.data.count ?? 1) === 1)
      add("收起这只", () => void control({ type: "dismiss", id: sourceOf(a.data) }), true);
    const r = this.life.areas[closest(this.life.areas, p)];
    this.panel.style.maxHeight = `${r.height - 16}px`;
    this.panel.hidden = false;
    const rightEdge = r.x + r.width - this.panel.offsetWidth - 8;
    const gap = a.lastHeight * (a.data.pack ? 0.46 : 0.275) + 12;
    const side =
      a.center + gap <= rightEdge ? a.center + gap : a.center - gap - this.panel.offsetWidth;
    this.panel.style.left = `${clamp(side, r.x + 8, rightEdge)}px`;
    this.panel.style.top = `${clamp(p.y - 50, r.y + 8, r.y + r.height - this.panel.offsetHeight - 8)}px`;
  }
  private key = (e: KeyboardEvent) => {
    if (e.key === "Escape") this.escape();
  };
  private invite = async (scene: SceneInvitation | null) => {
    this.leaveScene(false);
    if (!scene || this.disposed) return;
    this.escape();
    this.inviting = scene;
    // Do not load React, the music player or the stage on the idle pet path.
    try {
      const theatre = await import("./theatre/Theatre");
      if (this.inviting !== scene || this.disposed) return;
      const actor = scene.pet ? this.actors.get(scene.pet) : undefined;
      const { x, y, width } = scene.bounds;
      const gift: Gift | undefined =
        actor?.ready && actor.lastHeight
          ? {
              facing: actor.center < x + width / 2 ? -1 : 1,
              send: (point) => {
                this.leaveScene();
                const { pets, motion, quiet, passthrough } = this.view.options;
                if (
                  !pets ||
                  !motion ||
                  quiet ||
                  passthrough ||
                  this.actors.get(actor.data.id) !== actor
                )
                  return;
                this.stars.start(this.life, this.actors, "manual", actor, {
                  provider: point.provider,
                  x: x + point.x,
                  y: y + point.y,
                  top: y,
                });
                this.stars.tick(this.life, this.actors, true);
                this.arm(performance.now());
              },
            }
          : undefined;
      this.interlude = theatre.showInterlude(
        this.host,
        scene,
        this.view.options,
        () => this.leaveScene(),
        gift,
      );
      this.inviting = undefined;
      this.field.hidden = true;
      this.arm(performance.now());
    } catch {
      if (this.inviting === scene) this.leaveScene();
    }
  };
  private leaveScene = (notify = true) => {
    if (!this.interlude && !this.inviting) return;
    this.inviting = undefined;
    this.interlude?.dispose();
    this.interlude = undefined;
    this.field.hidden = !this.view.options.pets;
    if (notify) void control({ type: "endInterlude" }).catch(() => {});
    if (!this.disposed) this.arm(performance.now());
  };
  private escape() {
    this.leaveScene();
    this.day.cancel(this.life);
    this.stars.stop();
    this.closeMenu();
    this.cancelDrag();
    this.splash.skip();
    // The cursor can still be on the pet when a menu closes. Preserve the
    // native hit lease so an immediate second click reaches that pet.
    this.arm(performance.now());
  }
  private cancelDrag() {
    const d = this.drag;
    if (d) {
      if (this.actors.has(d.id)) this.life.finishMove(d.id, false);
      else this.life.pointer("pointer.up", d.pointer, this.pointer.x, this.pointer.y, d.id);
      this.releaseDrag();
    }
  }
  private blur = () => {
    this.leaveScene();
    this.closeMenu();
    this.cancelDrag();
    if (this.armed) void hit(false);
    this.armed = false;
  };
  dispose() {
    this.disposed = true;
    this.listeners.abort();
    this.blur();
    cancelAnimationFrame(this.frameId);
    for (const f of this.unsub) f();
    this.splash.dispose();
    this.host.replaceChildren();
    this.host.classList.remove("room-stage");
  }
}
