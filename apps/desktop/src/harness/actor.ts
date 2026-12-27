import type { BodySnapshot, PetSnapshot } from "@pets-driven/pet-engine/core/world-snapshot";
import {
  getAtlasFrame,
  type PetAnimationState,
} from "@pets-driven/pet-engine/pets/assets/pet-atlas";
import { Movement } from "./body/movement";
import { context2d } from "./canvas";
import { onProp, Stroke } from "./gestures";
import { Caption, type CaptionBox } from "./labels";
import { clamp, gazeCell, heightFor, type Life } from "./life";
import {
  isActive,
  isAttention,
  labelOf,
  nameOf,
  type Pack,
  type Phase,
  phases,
  type Resident,
  roles,
} from "./model";
import { type Pass, response } from "./relay";
import { type Rig, rig } from "./rig";
import type { Direction } from "./routines/score";

export interface Point {
  x: number;
  y: number;
}
type Sprite = { pack: Pack; image: HTMLImageElement };
type Ctx = CanvasRenderingContext2D;
export function element<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  cls: string,
) {
  const node = document.createElement(tag);
  node.className = cls;
  parent.append(node);
  return node;
}
export function spark(c: Ctx, x: number, y: number, r: number, color: string, rotate = 0) {
  c.save();
  c.fillStyle = color;
  c.translate(x, y);
  c.rotate(rotate);
  c.beginPath();
  c.moveTo(0, -r);
  c.quadraticCurveTo(r * 0.12, -r * 0.1, r, 0);
  c.quadraticCurveTo(r * 0.1, r * 0.11, 0, r);
  c.quadraticCurveTo(-r * 0.14, r * 0.1, -r, 0);
  c.quadraticCurveTo(-r * 0.1, -r * 0.16, 0, -r);
  c.fill();
  c.restore();
}

const phrases = {
  greet: ["早呀！", "一起走吗？"],
  chat: ["你在忙什么？", "等会儿来玩！"],
  chase: ["来追我呀！", "别跑，等我！"],
  dance: ["一起跳吧！", "跟上节拍！"],
} as const;

function nameBadge(actor: Actor, life: Life, pet: PetSnapshot, hovered: boolean) {
  const r = actor.data;
  const busy = r.phase !== "idle";
  const text = labelOf(r, life.pets);
  const status = busy
    ? r.alerts && (r.count ?? 1) > 1
      ? `${r.alerts} 待处理`
      : phases[r.phase]
    : pet.social
      ? { chase: "追逐", dance: "律动", chat: "聊天", greet: "招手" }[pet.social.kind]
      : "";
  return { text, status, visible: life.options.labels || hovered || busy };
}

// Only automatic speech competes for a single slot. A deliberate gesture
// always gets the floor, and state labels are never suppressed.
export class Dialogue {
  private active?: { bubble: HTMLDivElement; until: number; priority: number };
  claim(bubble: HTMLDivElement, now: number, ms: number, priority: number) {
    const old = this.active;
    if (old?.bubble.isConnected && !old.bubble.hidden && old.until > now) {
      if (priority < 3 && priority <= old.priority) return false;
      old.bubble.hidden = true;
    }
    this.active = { bubble, until: now + ms, priority };
    return true;
  }
}

export class Actor {
  node: HTMLDivElement;
  canvas: HTMLCanvasElement;
  badge: HTMLDivElement;
  speech: HTMLDivElement;
  private c: Ctx;
  private nameLabel: Caption;
  private speechLabel: Caption;
  private stillFrame = "";
  private lastPaint = -1000;
  private thumbnail?: Ctx;
  private movement = new Movement();
  private rig?: Rig;
  private sprite?: Sprite;
  private poseMask?: Uint8ClampedArray;
  private lastPhase: Phase;
  private lastSocial = "";
  private cheerAt = -10000;
  private pets = 0;
  private stroke = new Stroke();
  private aside = false;
  private speechUntil = 0;
  private changedAt = 0;
  private glance?: { at: number; friend: Actor };
  available(now: number, manual = false) {
    if (this.data.phase === "done" && now - this.changedAt < 4100) return false;
    return (
      manual || (now - this.cheerAt > 2950 && now - this.dragAt > 2400 && now - this.popAt > 2200)
    );
  }
  notice(friend: Actor, now: number) {
    this.glance = { at: now, friend };
  }
  finishAside() {
    if (!this.aside) return;
    this.speech.hidden = true;
    this.speechUntil = 0;
    this.aside = false;
  }
  private socialAt = -10000;
  private frameKey = "";
  private dragAt = -10000;
  private popAt = -10000;
  private introAt = 0;
  private drift = 0;
  private hoverSince = 0;
  private greeted = false;
  private lastAt = 0;
  private blinkSeed = 0;
  private lastContent = "";
  private lastX = 0;
  private lastY = 0;
  lastHeight = 0;
  center = 0;
  bottom = 0;
  ready = false;
  constructor(
    parent: HTMLElement,
    public data: Resident,
    now: number,
    guest: (key: string) => Promise<Sprite>,
    private dialogue: Dialogue,
  ) {
    this.node = element(parent, "div", "room-actor");
    this.node.dataset.id = data.id;
    this.node.style.setProperty("--actor", data.provider ? roles[data.provider].accent : "#ffd694");
    this.canvas = element(this.node, "canvas", "room-art");
    this.c = context2d(this.canvas);
    this.speech = element(parent, "div", "room-speech");
    this.speechLabel = new Caption(this.speech);
    this.speech.hidden = true;
    this.badge = element(parent, "div", "room-badge");
    this.nameLabel = new Caption(this.badge);
    this.badge.style.setProperty(
      "--actor",
      data.provider ? roles[data.provider].accent : "#ffd694",
    );
    this.speech.style.setProperty(
      "--actor",
      data.provider ? roles[data.provider].accent : "#ffd694",
    );
    this.badge.hidden = true;
    this.lastAt = now;
    this.lastPhase = "idle";
    this.blinkSeed = Array.from(data.id).reduce((s, ch) => (s * 19 + ch.charCodeAt(0)) % 4729, 0);
    this.load(guest);
  }
  get mobile() {
    return this.rig?.cells.ready ?? false;
  }
  private async load(guest: (key: string) => Promise<Sprite>) {
    try {
      if (this.data.provider) {
        this.rig = await rig(this.data.provider, 1, true);
        void this.rig.cells.prepare();
      }
      if (this.data.pack) this.sprite = await guest(this.data.pack);
      this.ready = true;
      this.introAt = this.lastAt;
    } catch {
      this.speech.hidden = false;
      this.speech.textContent = `无法载入${nameOf(this.data)}`;
      this.speechUntil = Infinity;
    }
  }
  remove() {
    this.node.remove();
    this.badge.remove();
    this.speech.remove();
  }
  captions(out: CaptionBox[]) {
    const name = this.nameLabel.get(this.center, this.bottom + 2);
    const speech = this.speechLabel.get(
      this.center,
      Math.max(46, this.bottom - this.lastHeight - 7),
      true,
    );
    if (name) out.push(name);
    if (speech) out.push(speech);
  }
  say(message: string, now: number, ms = 1950, priority = 3) {
    if (!message || !this.dialogue.claim(this.speech, now, ms, priority)) return;
    this.aside = priority === 0;
    this.speechUntil = now + ms;
    this.speech.textContent = message;
    this.speech.hidden = false;
    for (const a of this.speech.getAnimations()) a.cancel();
    this.speech.animate(
      [
        { opacity: 0, transform: "translateY(5px) scale(.95)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 180, fill: "forwards" },
    );
  }
  hush() {
    this.speechUntil = 0;
    this.speech.hidden = true;
    this.cheerAt = this.popAt = -10000;
  }
  touch(now: number, point?: Point) {
    const k = this.data.provider;
    const role = k && roles[k];
    this.popAt = this.cheerAt = now;
    if (k && this.movement.resting) {
      this.say(
        { codex: "嗯，我听见了。", antigravity: "再趴一小会儿嘛……", deepseek: "唔，睡得好香。" }[k],
        now,
      );
      return false;
    }
    const prop = !!(
      k &&
      point &&
      onProp(k, {
        x: (point.x - this.center) / this.lastHeight,
        y: (point.y - this.bottom) / this.lastHeight,
      })
    );
    const head = point && point.y < this.bottom - this.lastHeight * 0.74;
    const line =
      prop && k
        ? { codex: "帮我接住它。", antigravity: "星星，出发！", deepseek: "泡泡里藏了一颗星。" }[k]
        : head && k
          ? { codex: "龙角会痒。", antigravity: "喵……再摸一下。", deepseek: "呆毛要翘起来了。" }[k]
          : role
            ? role.tap[this.pets++ % role.tap.length]
            : "好开心！";
    this.say(line, now, Math.max(1950, 950 + line.length * 135));
    return prop;
  }
  grab(now: number) {
    this.dragAt = now;
    this.say(this.data.provider ? roles[this.data.provider].drag : "起飞啦！", now, 1150);
  }
  drop(now: number) {
    this.popAt = now;
  }
  point(p: Point) {
    const h = this.lastHeight;
    if (!h || !this.ready) return false;
    const w = this.rig
      ? (h * this.rig.width) / 745
      : h * (this.sprite ? this.sprite.pack.width / this.sprite.pack.height : 1);
    const x = (p.x - this.center) / w + 0.5,
      y = (p.y - this.bottom) / h + 1;
    if (this.rig) return this.rig.opaque(x, y);
    if (x < 0 || x >= 1 || y < 0 || y >= 1) return false;
    return (
      !!this.poseMask && this.poseMask[(Math.floor(y * 104) * 96 + Math.floor(x * 96)) * 4 + 3] > 58
    );
  }

  private drawSprite(
    animation: PetAnimationState,
    now: number,
    dx: number,
    dy: number,
    h: number,
    hovered: boolean,
  ) {
    if (!this.sprite) return;
    const { image, pack } = this.sprite;
    const { rowIndex, frameIndex } =
      pack.rows === 11 && hovered && animation === "idle"
        ? gazeCell(dx, dy)
        : getAtlasFrame(animation, now);
    const sx = frameIndex * pack.width,
      sy = rowIndex * pack.height;
    const w = (h * pack.width) / pack.height;
    this.c.drawImage(image, sx, sy, pack.width, pack.height, -w / 2, -h, w, h);
    if (this.frameKey !== `${rowIndex}-${frameIndex}`) {
      if (!this.thumbnail) {
        const thumb = document.createElement("canvas");
        thumb.width = 96;
        thumb.height = 104;
        this.thumbnail = context2d(thumb, { willReadFrequently: true });
      }
      const m = this.thumbnail;
      m.clearRect(0, 0, 96, 104);
      m.drawImage(image, sx, sy, pack.width, pack.height, 0, 0, 96, 104);
      this.poseMask = m.getImageData(0, 0, 96, 104).data;
      this.frameKey = `${rowIndex}-${frameIndex}`;
    }
  }
  private talk(life: Life, pet: PetSnapshot, hovered: boolean) {
    const r = this.data,
      now = life.now;
    const role = r.provider ? roles[r.provider] : null;
    if (r.phase !== this.lastPhase) {
      this.changedAt = now;
      this.lastPhase = r.phase;
      this.badge.dataset.phase = r.phase;
      if (r.phase === "done" && !life.options.quiet) this.cheerAt = now;
      if (
        !life.options.quiet &&
        (r.phase === "waiting" || r.phase === "failed" || r.phase === "done")
      ) {
        const text = role
          ? r.phase === "waiting"
            ? role.wait
            : r.phase === "done"
              ? role.ready
              : role.fail
          : phases[r.phase];
        this.say(text, now, 3000, isAttention(r.phase) ? 2 : 1);
      }
    }
    const social = pet.social;
    const chase = life.chaseInfo(r.id);
    const token = social?.phase === "play" ? `${social.kind}-${chase?.swaps ?? 0}` : "";
    if (token !== this.lastSocial) {
      if (
        !life.options.quiet &&
        social &&
        token &&
        !isAttention(r.phase) &&
        now - this.socialAt > 1600
      ) {
        const words = phrases[social.kind];
        const text =
          chase && role
            ? chase.chaser
              ? role.catch
              : role.escape
            : social.kind === "dance" && role
              ? role.dance
              : words[social.role === "initiator" ? 0 : 1];
        if (social.kind === "dance" || chase?.catchAt) this.popAt = now;
        if (!chase || !(chase.swaps ?? 0) || chase.chaser) this.say(text, now, 1400, 0);
        this.socialAt = now;
      }
      this.lastSocial = token;
    }
    if (hovered && !this.hoverSince) this.hoverSince = now;
    if (!hovered) this.hoverSince = 0;
    if (
      hovered &&
      !life.options.quiet &&
      !this.greeted &&
      now - this.hoverSince > 1300 &&
      this.speechUntil < now &&
      !isAttention(r.phase)
    ) {
      this.greeted = true;
      const hour = new Date().getHours();
      const line = !role
        ? "你好！"
        : hour >= 23 || hour < 5
          ? role.night
          : isActive(r.phase)
            ? role.busy
            : role.watch;
      this.say(line, now, Math.max(1900, 950 + line.length * 135), 0);
    }
    if (now > this.speechUntil && !this.speech.hidden) this.speech.hidden = true;
  }

  render(
    life: Life,
    pet: PetSnapshot,
    body: BodySnapshot | undefined,
    cursor: Point,
    hovered: boolean,
    dragging: boolean,
    pass?: Pass,
    habit?: Direction,
  ) {
    const now = life.now;
    this.lastAt = now;
    const options = life.options;
    const h = heightFor(this.data, options.size);
    const label = nameBadge(this, life, pet, hovered);
    if (pass && this.data.phase === "idle") label.status = "传星";
    else if (habit && this.data.phase === "idle") label.status = habit.status;
    const bw = h * (this.data.provider ? 1.37 : 1.18),
      bh = h * 1.45;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.lastHeight !== h || this.canvas.width !== Math.round(bw * dpr)) {
      this.lastHeight = h;
      this.node.style.width = `${bw}px`;
      this.node.style.height = `${bh}px`;
      this.canvas.width = Math.round(bw * dpr);
      this.canvas.height = Math.round(bh * dpr);
      // The renderer already samples the texture at the target scale.
      this.c.imageSmoothingQuality = "low";
      this.stillFrame = "";
      this.lastPaint = -1000;
    }
    const fixed = life.pinned(this.data.id);
    const homeX = fixed?.x ?? clamp(pet.position.x, h * 0.275, life.width - h * 0.275);
    let x = habit?.position?.x ?? homeX;
    const floor = clamp(pet.position.y + (body?.height ?? h * 0.95) / 2, h, life.height);
    const activePointer = !options.passthrough && (!options.quiet || hovered);
    const dx = cursor.x - x,
      dy = cursor.y - (floor - h * 0.88);
    const dist = Math.hypot(dx, dy);
    const social = pet.social?.phase === "play" ? pet.social.kind : null;
    const step = life.walkSpeed(this.data.id);
    const vel = fixed ? 0 : step !== 0 ? step * 2.85 : (body?.vx ?? 0);
    this.drift = this.drift * 0.7 + clamp(vel / 6, -1, 1) * 0.3;
    const moving = Math.abs(vel) > 0.45;
    const sub = options.motion ? 1 : 0;
    const dance = Number(social === "dance") * sub;
    const beat = now * 0.011;
    const glance = this.glance;
    const look =
      glance &&
      now - glance.at < 2050 &&
      glance.friend.node.isConnected &&
      !hovered &&
      !social &&
      !options.quiet &&
      options.socials
        ? Math.sin(Math.PI * clamp((now - glance.at - 180) / 1870, 0, 1)) *
          clamp((glance.friend.center - x) / h, -1, 1)
        : 0;
    if (glance && now - glance.at > 2050) this.glance = undefined;
    const reaction = pass
      ? response(
          {
            id: this.data.id,
            provider: this.data.provider,
            x: this.center,
            y: this.bottom,
            height: h,
          },
          pass,
        )
      : undefined;
    if (hovered && !dragging && !pass && cursor.y < this.bottom - h * 0.742) {
      if (this.stroke.move(dx / h, now)) this.touch(now, cursor);
    } else this.stroke.leave();
    const action =
      reaction?.action ??
      (habit ? 0.035 : dragging ? 1 : dance || social === "chase" ? 0.97 : moving ? 0.52 : 0.08);
    const tap = clamp(1 - (now - this.cheerAt) / 720, 0, 1);
    const spring = Math.sin(tap * Math.PI);
    const rise =
      (Math.abs(Math.sin(beat)) * dance * 0.075 +
        spring * 0.07 +
        Math.cos((now + this.blinkSeed) * 0.003) * 0.009 +
        (moving ? 0.017 : 0)) *
      h *
      sub;
    const homeY = fixed
      ? fixed.y + h / 2
      : clamp(
          floor - (label.visible ? 30 : 7) - rise,
          h + 3,
          life.height - (label.visible ? 28 : 5),
        );
    const role = this.data.provider;
    const active = role && this.mobile && options.motion && !options.quiet && !pass;
    if (!active) this.movement.reset();
    const visit = active
      ? this.movement.visit(
          role,
          h,
          { x: homeX, y: homeY },
          now,
          habit?.position ? { position: habit.position, body: habit.body } : undefined,
          dragging,
          life.gripped(this.data.id),
        )
      : undefined;
    x = visit?.position.x ?? x;
    const y = visit?.position.y ?? homeY;
    let physical = visit?.body;
    if (
      active &&
      !visit &&
      !habit &&
      !fixed &&
      !dragging &&
      pet.contact.grounded &&
      moving &&
      !dance
    ) {
      physical = this.movement.follow(role, x, h, now, social === "chase");
    } else this.movement.stopFollowing();
    this.center = x;
    this.bottom = y;
    const left = x - bw / 2,
      top = y - bh + 10;
    if (left !== this.lastX || top !== this.lastY) {
      this.node.style.transform = `translate3d(${left.toFixed(2)}px,${top.toFixed(2)}px,0)`;
      this.lastX = left;
      this.lastY = top;
    }
    this.node.style.zIndex = String(dragging ? 900 : hovered ? 800 : Math.round(500 - floor * 0.1));
    this.talk(life, pet, hovered);
    const labelText = label.text + (label.status ? `　${label.status}` : "");
    if (this.lastContent !== labelText) {
      this.lastContent = labelText;
      this.badge.textContent = labelText;
      this.badge.dataset.phase = this.data.phase;
    }
    const hide = !label.visible || !this.ready;
    if (this.badge.hidden !== hide) this.badge.hidden = hide;
    if (!this.ready) return;
    let state: PetAnimationState = fixed ? "idle" : (body?.animationState ?? "idle");
    if (this.data.phase === "waiting") state = "waiting";
    else if (this.data.phase === "failed") state = "failed";
    else if (this.data.phase === "done" || tap > 0) state = "waving";
    else if (dragging || (!fixed && !pet.contact.grounded)) state = "jumping";
    else if (moving) state = vel < 0 ? "running-left" : "running-right";
    else if (isActive(this.data.phase)) state = "review";
    if (reaction && !isAttention(this.data.phase))
      state = reaction.catchNow > 0.03 || reaction.reach > 0.05 ? "waving" : "idle";
    const still = !options.motion && !dragging && tap === 0 && now - this.popAt > 750;
    // DOM placement, hit routing and badges above still follow the cursor.
    // Only the pixels of a held pose can be reused between ticks.
    const hold =
      physical &&
      (physical.clip === "rest" || physical.clip === "play") &&
      !dragging &&
      !social &&
      !pet.carrying &&
      !hovered &&
      !tap &&
      !physical.offset &&
      !physical.lift &&
      !isActive(this.data.phase) &&
      now - this.introAt > 440 &&
      now - this.popAt > 750;
    if (still || hold) {
      const key =
        hold && physical
          ? `${physical.clip}:${physical.frame}:${physical.facing}`
          : [h, state, this.data.phase, hovered, pet.carrying?.kind].join(":");
      if (this.stillFrame === key) return;
      this.stillFrame = key;
    } else {
      this.stillFrame = "";
      const resting =
        !social &&
        !pass &&
        !habit &&
        !visit &&
        !look &&
        !dragging &&
        !moving &&
        !hovered &&
        tap === 0 &&
        this.data.phase === "idle" &&
        now - this.popAt > 750 &&
        now - this.introAt > 440;
      if (resting && now - this.lastPaint < 62) return;
    }
    this.lastPaint = now;
    const c = this.c;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, bw, bh);
    c.save();
    c.translate(bw / 2, bh - 10);
    const ink = this.data.provider ? roles[this.data.provider].accent : "#ffe4a5";
    if (
      hovered ||
      tap > 0 ||
      reaction?.catchNow ||
      (!options.quiet && isActive(this.data.phase)) ||
      social === "dance"
    ) {
      const aura = c.createRadialGradient(0, -h * 0.42, 0, 0, -h * 0.42, h * 0.48);
      aura.addColorStop(0, `${ink}57`);
      aura.addColorStop(1, `${ink}00`);
      c.fillStyle = aura;
      c.fillRect(-h * 0.5, -h, h, h);
    }
    c.beginPath();
    c.fillStyle = "rgba(6,12,35,.20)";
    const prone = physical?.clip === "rest" && physical.frame >= 4;
    c.ellipse(0, 2, h * (prone ? 0.437 : 0.21), 3.1, 0, 0, Math.PI * 2);
    c.fill();
    const enter = clamp((now - this.introAt) / 370, 0, 1);
    if (options.motion && enter < 1) {
      c.globalAlpha = enter;
      c.translate(0, h * (1 - enter) ** 2 * 0.13);
    }
    if (this.rig) {
      this.rig.draw(c, 0, 0, h, {
        time: now + this.blinkSeed,
        body: physical,
        cue:
          pass || dragging
            ? undefined
            : now - this.cheerAt < 2800
              ? { name: "Delight", progress: (now - this.cheerAt) / 2800 }
              : now - this.introAt < 2500 && !options.quiet
                ? { name: "Greet", progress: (now - this.introAt) / 2500 }
                : (habit?.cue ??
                  (moving
                    ? {
                        name: "Tiptoe",
                        progress: ((now + this.blinkSeed) % 1300) / 1300,
                        weight: 0.76,
                      }
                    : !options.quiet &&
                        isActive(this.data.phase) &&
                        (now + this.blinkSeed) % 17800 < 5300
                      ? {
                          name: "Think",
                          progress: ((now + this.blinkSeed) % 17800) / 5300,
                          weight: 0.74,
                        }
                      : !options.quiet &&
                          isAttention(this.data.phase) &&
                          now - this.changedAt < 3850
                        ? { name: "Listen", progress: (now - this.changedAt) / 3850 }
                        : undefined)),
        faceX:
          reaction?.faceX ??
          habit?.faceX ??
          (activePointer && dist < 2.3 * h ? clamp(dx / 180, -1, 1) : look),
        faceY:
          reaction?.faceY ??
          habit?.faceY ??
          (activePointer && dist < 2.3 * h ? clamp(dy / 180, -1, 1) : 0),
        lean:
          (reaction?.lean ?? habit?.lean ?? look * 0.026) +
          this.drift * 0.063 +
          Math.sin(beat) * dance * 0.091 +
          (dragging ? 0.096 * Math.sin((now - this.dragAt) * 0.012) : 0),
        bounce: Math.abs(this.drift) * Math.sin(now * 0.019) + tap + (reaction?.catchNow ?? 0),
        relish: Math.max(spring, (reaction?.catchNow ?? 0) * 0.5),
        action,
        lift: ((reaction?.catchNow ?? 0) * 0.022 + (habit?.lift ?? 0)) * h,
        motion: options.motion,
      });
    } else if (this.sprite) {
      this.drawSprite(
        state,
        options.motion ? now : 0,
        dx,
        dy,
        h,
        options.motion && dist < h * 1.48 && !dragging,
      );
    }

    if (pet.carrying) {
      c.fillStyle = ink;
      c.font = "bold 20px Segoe UI";
      c.fillText(pet.carrying.kind === "wings" ? "✧" : "⚡", h * 0.19, -h * 0.8);
    }
    if (
      options.motion &&
      !options.quiet &&
      !pass &&
      !physical &&
      (isActive(this.data.phase) || social || hovered)
    ) {
      for (let n = 0; n < 5; n++) {
        const f = (now / 2300 + n / 5) % 1,
          t = n * 1.32 + now * 0.002;
        const sx = h * (0.29 + Math.cos(t) * 0.04) * (n % 2 === 0 ? 1 : -1);
        c.globalAlpha = Math.sin(f * Math.PI);
        if (this.data.provider === "deepseek") {
          c.strokeStyle = ink;
          c.lineWidth = 1.2;
          c.beginPath();
          c.arc(sx, -h * f, 2 + (n % 3), 0, Math.PI * 2);
          c.stroke();
        } else spark(c, sx, -h * f, 2 + (n % 4), ink, t);
      }
    }
    const age = (now - this.popAt) / 740;
    if (age >= 0 && age < 1) {
      c.globalAlpha = 1 - age;
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4,
          r = h * (0.1 + 0.39 * age);
        spark(c, Math.cos(a) * r, -h * 0.75 + Math.sin(a) * r, 8 * (1 - age), ink, a + age);
      }
    }
    c.restore();
  }
}
