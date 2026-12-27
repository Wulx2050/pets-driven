import type { Action } from "../body/frames";
import type { Cue, MotionName } from "../live2d/motion";
import { type Provider, roles, type WorkArea } from "../model";
import { type Partner, type Position, palm } from "../relay";
import { keepCompany, outing, nap as recline } from "./outing";

export type Friend = Partner & { provider: Provider; screen?: number; area?: WorkArea };
export type Direction = {
  status: string;
  cue?: Cue;
  body?: Action;
  position?: Position;
  faceX: number;
  faceY: number;
  lean: number;
  lift: number;
};
export type Trinket = {
  type:
    | "star"
    | "burst"
    | "bubble"
    | "cloud"
    | "plane"
    | "ring"
    | "rice"
    | "onigiri"
    | "sleep"
    | "puff"
    | "heart"
    | "glow";
  x: number;
  y: number;
  r: number;
  opacity: number;
  angle: number;
  time: number;
};
export interface Scene {
  action: Act;
  title: string;
  directions: Map<string, Direction>;
  props: Trinket[];
  line?: { actor: string; text: string; duration: number };
}
export const duration = {
  stroll: 10.5,
  dash: 7.4,
  sit: 7.6,
  tag: 17.8,
  round: 23.3,
  hobby: 6.4,
  reading: 6.3,
  snack: 6.9,
  stretch: 5.6,
  nap: 11.8,
  hello: 5.6,
  copy: 8.5,
  littleCloud: 12.7,
  catchBubble: 8.3,
  echoBubble: 8.9,
  shareRice: 8.7,
  letter: 8.6,
  constellation: 10.8,
} as const;
export type Act = keyof typeof duration;
const clip = (n: number) => Math.min(1, Math.max(0, n));
const linear = (t: number, s: number, e: number) => clip((t - s) / (e - s));
function ease(t: number, s: number, e: number) {
  const u = linear(t, s, e);
  return u * u * (3 - 2 * u);
}
function span(t: number, start: number, stop: number, ramp = 0.35) {
  return ease(t, start, start + ramp) * (1 - ease(t, stop - ramp, stop));
}
const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const sine = (t: number) => Math.sin(t * Math.PI);
const bob = (t: number, s: number, d: number) => sine(linear(t, s, s + d));
const at = (p: Friend, horizontal: number, up: number) => ({
  x: p.x + p.height * horizontal,
  y: p.y - p.height * up,
});
const eyes = (p: Friend) => at(p, 0, 0.85);
function flight(a: Position, b: Position, u: number, height: number, ceiling: number) {
  const x = mix(a.x, b.x, u);
  const y = mix(a.y, b.y, u) - 4 * u * (1 - u) * height;
  return { x, y: Math.max(ceiling, y) };
}

// All cues and objects are sampled from a single timeline in seconds. These
// functions have no callbacks: interrupting a scene cannot leak its next beat.
export function perform(action: Act, cast: Friend[], t: number): Scene | undefined {
  if (t < 0 || t >= duration[action] || !cast[0]) return;
  if (action === "constellation" && !cast[2]) return;
  if (
    ["hello", "copy", "littleCloud", "catchBubble", "letter", "echoBubble", "shareRice"].includes(
      action,
    ) &&
    !cast[1]
  )
    return;
  const [a, b, c] = cast;
  const scene: Scene = { action, title: "", directions: new Map(), props: [] };
  if (
    action === "round" ||
    action === "tag" ||
    action === "stroll" ||
    action === "dash" ||
    action === "sit"
  ) {
    const count = action === "round" ? 3 : action === "tag" ? 2 : 1;
    if (cast.length !== count) return;
    return outing(scene, cast, t, duration[action]);
  }
  const h = a.height;
  const tail = span(t, 0, duration[action], 0.42);
  const top = (a.top ?? 0) + h * 0.065;
  // The palms are always on the viewer's right. Give the object a short
  // vertical approach at either end, then cross either above all heads or
  // beneath the chins when there is a toolbar or monitor edge overhead.
  function pass(from: Position, to: Position, u: number, arc: number) {
    const heads = Math.min(...cast.map((p) => p.y - p.height));
    const above = heads - top > h * 0.127;
    const mid = above
      ? heads - h * (0.081 + arc * 0.13)
      : Math.max(...cast.map((p) => p.y - p.height * 0.628)) + h * (arc - 0.212) * 0.36;
    const x = mix(from.x, to.x, ease(u, 0.108, 0.892));
    const t = ease(u, 0, 0.279) * (1 - ease(u, 0.721, 1));
    return { x, y: mix(mix(from.y, to.y, u), mid, t) + (above ? -0.052 : 0.049) * h * sine(u) };
  }
  const place = (p: Friend, label: string) => {
    const d: Direction = { status: label, faceX: 0, faceY: 0, lean: 0, lift: 0 };
    scene.directions.set(p.id, d);
    return d;
  };
  const A = place(a, "");
  const B = b ? place(b, "") : undefined;
  const C = c ? place(c, "") : undefined;
  function cue(d: Direction, name: MotionName, s: number, e: number, weight = 1) {
    if (t >= s && t < e) d.cue = { name, progress: (t - s) / (e - s), weight };
  }
  function look(p: Friend, d: Direction, target: Position, w = 1) {
    const x = Math.max(-1, Math.min(1, (target.x - p.x) / (p.height * 0.34)));
    const y = Math.max(-1, Math.min(1, (target.y - eyes(p).y) / (p.height * 0.26)));
    d.faceX = x * w * tail;
    d.faceY = y * w * tail;
    d.lean = x * 0.038 * w * tail;
  }
  function prop(
    type: Trinket["type"],
    p: Position,
    r: number,
    opacity: number,
    time = 0,
    angle = 0,
  ) {
    if (opacity < 0.004 || r <= 0) return;
    scene.props.push({
      type,
      x: p.x,
      y: Math.max(top, p.y),
      r: h * r,
      opacity: opacity * tail,
      time,
      angle,
    });
  }
  function line(p: Friend, start: number, text: string, duration = 1.8) {
    if (t >= start && t < start + duration)
      scene.line = { actor: p.id, text, duration: start + duration - t };
  }
  function ring(p: Position, s: number, length: number) {
    const u = linear(t, s, s + length);
    prop("ring", p, 0.025 + u * 0.164, sine(u) * 0.88, u, -0.28);
  }
  function burst(p: Position, s: number) {
    const u = linear(t, s, s + 0.83);
    prop(
      "burst",
      p,
      0.025 + 0.18 * (1 - (1 - u) ** 3),
      (1 - u) ** 0.9 * ease(t, s - 0.03, s + 0.05),
      u,
    );
  }
  function nap() {
    cue(A, "Nap", 0, 11.8);
    A.status = "打盹";
    const u = (t / 2.9) % 1;
    prop(
      "sleep",
      at(a, -0.19 - 0.058 * u, 0.87 + 0.13 * u),
      0.085,
      sine(u) * span(t, 2, 9.78),
      u,
      -0.22,
    );
    A.lift = 0.008 * Math.sin(t * 3.1) * span(t, 2, 10);
  }
  if (action === "hobby") {
    if (a.provider === "codex") {
      A.status = "逗光球";
      scene.title = "白龙娘正用掌心的小球画云圈";
      cue(A, "Clouds", 0, 6.4);
      const orb = at(a, 0.217, 0.834 + 0.032 * (bob(t, 1.03, 2.08) + bob(t, 3.55, 2.2)));
      for (const s of [1.18, 1.64, 3.83, 4.22]) ring(orb, s, 1.45);
      prop("glow", orb, 0.093, 0.9 * (bob(t, 0.8, 2.34) + bob(t, 3.4, 2.4)), t);
      for (const s of [1.84, 4.35]) {
        const u = linear(t, s, s + 1.84);
        prop(
          "cloud",
          at(a, 0.208 + u * 0.16, 0.83 + 0.125 * u),
          0.04 + u * 0.063,
          sine(u) * 0.85,
          u,
        );
      }
    } else if (a.provider === "antigravity") {
      A.status = "追星星";
      scene.title = "猫猫的两颗星星又不肯老实待着了";
      cue(A, "Stargaze", 0, 6.4);
      const left = at(a, -0.16, 0.775),
        right = at(a, 0.18, 0.837);
      const f = t < 3.5 ? ease(t, 1.08, 2.73) : 1 - ease(t, 3.61, 4.96);
      const small = flight(left, right, f, 0.245, top);
      prop("glow", left, 0.105, (1 - f) * 0.7, t);
      prop("glow", right, 0.095, f * 0.8, t);
      prop("star", small, 0.065, span(t, 0.27, 5.99), t, t * 1.6);
      burst(right, 2.7);
      burst(left, 4.98);
      A.lift = 0.033 * bob(t, 2.52, 0.57) + 0.02 * bob(t, 4.77, 0.55);
    } else {
      scene.title = "鲸鱼娘在数自己吹的泡泡";
      A.status = "吹泡泡";
      cue(A, "Bubbles", 0, 6.4);
      for (let i = 0; i < 6; i++) {
        const u = linear(t, 1.1 + 0.39 * i, 3.46 + 0.46 * i);
        const p = at(a, 0.194 + 0.13 * u + 0.043 * Math.sin(i * 2.2 + u * 5), 0.746 + 0.318 * u);
        prop(
          "bubble",
          p,
          (0.033 + 0.014 * (i % 3)) * (0.59 + 0.54 * u),
          Math.min(1, sine(u) * 3),
          u,
        );
      }
      for (const s of [1.25, 1.97, 2.78, 3.65]) ring(at(a, 0.2, 0.35), s, 1.8);
    }
  }
  if (action === "reading") {
    scene.title = `${roles[a.provider].name}望着远处出了会儿神`;
    A.status = "发呆";
    cue(A, "Think", 0, 5.3);
    cue(A, "Nod", 5.2, 6.3, 0.67);
    for (let i = 0; i < 3; i++) {
      const u = linear(t, 0.97 + 0.52 * i, 3.65 + 0.5 * i);
      prop(
        "puff",
        at(a, -0.172 - 0.081 * i, 0.78 - 0.048 * i - 0.055 * u),
        0.012 + i * 0.003,
        sine(u),
        u,
      );
    }
  }
  if (action === "snack") {
    scene.title = "鲸鱼娘想起了刚出锅的白米饭";
    A.status = "想吃饭";
    const dish = at(a, 0.218 + 0.021 * Math.sin(t * 1.7), 0.831 + 0.043 * bob(t, 0.84, 4.77));
    cue(A, "Think", 0, 1.93, 0.48);
    cue(A, "Reach", 1.93, 4.1, 0.6);
    cue(A, "Delight", 4.1, 6.9);
    look(a, A, dish, span(t, 0, 4.6) * 0.68);
    prop("rice", dish, 0.102, span(t, 0.9, 5.1), t);
    prop(
      "heart",
      at(a, 0.21, 0.93 + 0.07 * linear(t, 4.64, 6.43)),
      0.054,
      bob(t, 4.64, 1.88),
      t,
      -0.22,
    );
    A.lift = 0.032 * bob(t, 4.33, 0.65);
  }
  if (action === "stretch") {
    scene.title = `${roles[a.provider].name}伸了个懒腰`;
    A.status = "伸懒腰";
    cue(A, "Stretch", 0, 5.6);
    A.lift = 0.021 * bob(t, 1.12, 2.68);
  }
  if (action === "nap") {
    scene.title = `${roles[a.provider].name}悄悄打了个盹`;
    if (a.area) scene.directions.set(a.id, recline(a, t, duration.nap));
    else nap();
  }
  if (action === "hello" && B) {
    const who = roles[a.provider].name,
      other = roles[b.provider].name;
    scene.title = `${who}向${other}招了招手`;
    A.status = "招手";
    B.status = "回礼";
    look(a, A, eyes(b), 0.71);
    look(b, B, eyes(a), 0.8 * ease(t, 0.42, 1.2));
    cue(A, "Greet", 0.33, 2.84);
    cue(B, "Listen", 0.52, 2.17, 0.72);
    cue(B, "Greet", 2.17, 4.67);
    cue(A, "Nod", 3.7, 5.23);
    B.lift = 0.03 * bob(t, 2.34, 0.61);
    line(a, 0.61, "嗨，在这里。");
    line(b, 2.74, "看到你啦。");
  }
  if (action === "copy" && B) {
    scene.title = `${roles[b.provider].name}偷偷学${roles[a.provider].name}伸懒腰`;
    A.status = "伸懒腰";
    B.status = "学样子";
    look(b, B, eyes(a), 0.93 * (1 - ease(t, 1.83, 2.41) + ease(t, 7.1, 7.62)));
    cue(A, "Stretch", 0.2, 5.8);
    cue(B, "Listen", 0, 1.6, 0.65);
    cue(B, "Stretch", 1.83, 7.43);
    A.lift = 0.028 * bob(t, 1.25, 2.65);
    B.lift = 0.023 * bob(t, 2.87, 2.66);
    look(a, A, eyes(b), ease(t, 5.3, 5.98) * 0.85);
    cue(A, "Delight", 5.78, 8.5);
    cue(B, "Nod", 7.43, 8.48);
    line(a, 5.67, "你也困了吗？", 1.47);
    line(b, 7.22, b.provider === "antigravity" ? "才没有喵。" : "一点点。", 1.26);
  }
  if (action === "littleCloud" && B) {
    scene.title = `${roles[b.provider].name}给打盹的${roles[a.provider].name}送了一朵小云`;
    const pair = keepCompany(a, b, t, duration.littleCloud);
    if (pair) {
      scene.directions.set(a.id, pair.friend);
      scene.directions.set(b.id, pair.guard);
    } else {
      nap();
      B.status = "守着她";
      look(b, B, eyes(a), 0.86);
      cue(B, "Listen", 0.44, 3.39, 0.75);
      cue(B, "Reach", 3.45, 5.75, 0.59);
      cue(B, "Nod", 9.58, 11.31, 0.74);
      cue(A, "Nod", 11.33, 12.7);
    }
    const u = ease(t, 4.27, pair ? 6.18 : 7.24);
    const pillow = pair
      ? at({ ...a, ...pair.bed }, -0.38, 0.025)
      : at(a, 0.117, 0.704 + 0.009 * Math.sin(t * 3.1));
    const p = pass(palm(pair ? { ...b, ...pair.seat } : b), pillow, u, 0.27);
    prop("cloud", p, pair ? 0.067 : 0.128, span(t, 3.85, pair ? 8.7 : 10.76, 0.71), t);
    for (let i = 0; i < 2; i++)
      prop(
        "puff",
        { x: p.x - h * (0.125 + i * 0.033), y: p.y + 0.04 * h },
        0.014 - 0.005 * i,
        span(t, 4.75, pair ? 8.7 : 10.75, 0.81),
        t,
      );
    prop(
      "heart",
      at(pair ? { ...a, ...pair.bed } : a, 0.19, 0.92),
      0.048,
      bob(t, 10.38, 2.14),
      t,
      -0.12,
    );
    line(b, 2.64, "嘘，让她睡一会儿。", 1.97);
  }
  if (action === "catchBubble" && B) {
    const target = roles[b.provider].name;
    scene.title = t < 5.3 ? `鲸鱼娘的泡泡飘向了${target}` : `啪，被${target}碰破了`;
    A.status = "吹泡泡";
    B.status = "戳泡泡";
    const origin = palm(a),
      end = palm(b),
      age = ease(t, 2.37, 5.19);
    const p = pass(origin, end, age, 0.29);
    p.y = Math.max(top, p.y + h * 0.038 * Math.sin(age * Math.PI * 4));
    const q = span(t, 1.25, 5.9);
    look(a, A, t < 1.5 || t > 5.67 ? eyes(b) : p, 0.77);
    look(b, B, t < 1.83 || t > 5.97 ? eyes(a) : p, ease(t, 0.52, 1.05) * 0.79);
    cue(A, "Bubbles", 0, 4.45, 0.85);
    cue(B, "Listen", 0.7, 3.44, 0.58);
    cue(B, "Reach", 3.91, 5.7);
    cue(B, "Shake", 5.73, 7.48, 0.87);
    cue(A, "Delight", 5.45, 8.27);
    prop(
      "bubble",
      p,
      0.087 * (0.21 + 0.79 * ease(t, 1.25, 2.52) + 0.12 * bob(t, 4.99, 0.27)),
      q * (1 - ease(t, 5.12, 5.27)),
      t,
    );
    for (let i = 0; i < 2; i++) {
      const u = linear(t, 1.8 + i * 0.44, 3.81 + i * 0.45);
      prop(
        "bubble",
        at(a, 0.16 + 0.077 * i + u * 0.04, 0.74 + 0.26 * u),
        0.023 + 0.01 * i,
        sine(u),
        t,
      );
    }
    burst(end, 5.19);
    B.lift = 0.057 * bob(t, 5.17, 0.53);
    A.lift = 0.032 * bob(t, 5.96, 0.64);
    line(a, 0.62, "这颗能飞多远？");
    line(b, 5.68, b.provider === "antigravity" ? "我只碰了一下喵！" : "哎呀，没接稳。", 1.98);
  }

  if (action === "echoBubble" && B) {
    scene.title = t < 4.94 ? "猫猫学鲸鱼娘吹泡泡" : "泡泡里藏着猫猫的星星";
    A.status = "学吹泡泡";
    B.status = "接住啦";
    const from = palm(a),
      to = palm(b);
    // The first try deflates. The second carries the little star all the
    // way back to the whale who taught her the trick.
    const retry = ease(t, 2.17, 3.46);
    const u = ease(t, 3.51, 6.13);
    const p = pass(from, to, u, 0.32);
    const wobble = Math.sin(6 * Math.PI * u) * 0.025 * h;
    p.y += wobble;
    prop("bubble", from, 0.064 * bob(t, 0.58, 1.31), span(t, 0.57, 1.98), t);
    ring(from, 1.61, 0.76);
    prop("bubble", p, 0.108 * retry, span(t, 2, 6.68, 0.23), t);
    prop("star", p, 0.062, span(t, 2.84, 7.62), t, t * 1.17);
    burst(to, 6.48);
    ring(to, 6.54, 1.43);
    look(a, A, t < 0.4 || t > 6.82 ? eyes(b) : p, 0.83);
    look(b, B, t < 2.02 ? eyes(a) : p, ease(t, 0.48, 1.19) * 0.82);
    cue(A, "Think", 0, 1.72, 0.74);
    cue(A, "Shake", 1.69, 2.35, 0.66);
    cue(A, "Reach", 2.34, 4.31);
    cue(A, "Listen", 4.32, 6.33);
    cue(A, "Delight", 6.38, 8.81);
    cue(B, "Nod", 1.56, 2.7);
    cue(B, "Reach", 5.09, 6.69);
    cue(B, "Delight", 6.56, 8.79);
    A.lift = 0.036 * bob(t, 3.34, 0.55) + 0.026 * bob(t, 6.88, 0.53);
    B.lift = 0.033 * bob(t, 6.33, 0.57);
    line(a, 0.31, "这次换我吹！", 1.63);
    line(b, 6.67, "里面还有星星呀。", 1.9);
  }
  if (action === "shareRice" && B) {
    scene.title = `鲸鱼娘分给${roles[b.provider].name}一半热饭`;
    A.status = "分一半";
    B.status = "接过饭团";
    const from = palm(a),
      to = palm(b);
    const u = ease(t, 2.88, 5.21);
    const food = pass(from, to, u, 0.3);
    const rise = ease(t, 1.58, 2.51);
    food.y -= 0.105 * h * rise * (1 - u);
    prop("rice", from, 0.109 - 0.032 * rise, span(t, 0.34, 7.25, 0.45), t);
    prop("onigiri", food, 0.062 * rise, span(t, 1.63, 7.26), t, 0.23 * Math.sin(u * 7.4));
    prop(
      "heart",
      at(b, 0.17, 0.87 + 0.083 * ease(t, 5.72, 8.2)),
      0.058,
      bob(t, 5.84, 2.35),
      t,
      -0.18,
    );
    cue(A, "Think", 0.04, 1.52, 0.53);
    cue(A, "Reach", 1.51, 3.83);
    cue(A, "Listen", 3.83, 5.91);
    cue(A, "Delight", 5.88, 8.55, 0.8);
    cue(B, "Listen", 0.44, 3.89);
    cue(B, "Reach", 4.03, 5.72);
    cue(B, "Nod", 5.78, 7.21);
    cue(B, "Delight", 7.18, 8.61, 0.85);
    look(a, A, t < 1.2 || t > 5.55 ? eyes(b) : food, 0.78);
    look(b, B, t < 1.11 || t > 5.7 ? eyes(a) : food, ease(t, 0.42, 1.2) * 0.81);
    B.lift = 0.034 * bob(t, 5.07, 0.55);
    line(a, 0.8, "趁热，分你一半。", 1.82);
    line(b, 5.67, b.provider === "antigravity" ? "下次我带小鱼干！" : "那我来泡茶。", 2.04);
  }
  if (action === "letter" && B) {
    scene.title = `白龙娘给${roles[b.provider].name}飞了一封信`;
    A.status = "送纸飞机";
    B.status = "回信";
    const from = palm(a),
      to = palm(b);
    const f = ease(t, 1.44, 3.53),
      g = ease(t, 4.87, 6.94);
    const plane = pass(from, to, f - g, g > 0 ? 0.198 : 0.311);
    const direction = Math.sign(to.x - from.x || 1) * (t < 4.42 ? 1 : -1);
    const u = g > 0 ? g : f;
    prop(
      "plane",
      plane,
      0.094,
      span(t, 0.46, 7.39),
      u,
      (direction === -1 ? Math.PI : 0) + direction * (u - 0.5) * 0.94,
    );
    for (let j = 1; j <= 3; j++) {
      const delay = f > 0 && f < 1 ? f - 0.049 * j : g > 0 && g < 1 ? 1 - g + 0.049 * j : -1;
      if (delay <= 0 || delay >= 1) continue;
      const point = pass(from, to, delay, g > 0 ? 0.198 : 0.311);
      prop("puff", point, 0.011 - j * 0.002, 1 - j * 0.18, u);
    }
    look(a, A, t < 0.74 || t > 7.19 ? eyes(b) : plane, 0.77);
    look(b, B, t < 1.13 || t > 7.2 ? eyes(a) : plane, ease(t, 0.28, 0.78) * 0.77);
    cue(A, "Reach", 0.13, 2.31);
    cue(A, "Listen", 2.51, 5.8, 0.54);
    cue(A, "Reach", 5.89, 7.56, 0.84);
    cue(A, "Nod", 7.55, 8.6);
    cue(B, "Listen", 0.61, 2.33, 0.8);
    cue(B, "Reach", 2.35, 4.16, 0.91);
    cue(B, "Greet", 4.16, 6.29);
    cue(B, "Delight", 6.1, 8.6, 0.83);
    B.lift = 0.035 * bob(t, 3.31, 0.54);
    A.lift = 0.021 * bob(t, 6.78, 0.55);
    prop(
      "heart",
      at(a, 0.22, 0.92 + 0.06 * linear(t, 6.94, 8.37)),
      0.049,
      bob(t, 6.94, 1.43),
      t,
      0.2,
    );
    line(a, 0.47, "信很短，只有三个字。", 2.12);
    line(b, 3.69, "「明天见。」", 1.69);
    line(a, 6.99, "嗯，明天见。", 1.55);
  }
  if (action === "constellation" && B && C) {
    scene.title =
      t < 3.1
        ? "猫猫想把星星借出去"
        : t < 6
          ? "白龙娘接住了星星"
          : t < 9
            ? "鲸鱼娘给星星裹了层泡泡"
            : "星星又回到猫猫手里了";
    A.status = "借颗星";
    B.status = "托星星";
    C.status = "裹泡泡";
    const steps = [palm(a), palm(b), palm(c), palm(a)];
    const leg = t < 3.13 ? 0 : t < 6.03 ? 1 : 2;
    const start = [1.32, 4.08, 7.08][leg],
      stop = [3.13, 6.03, 9.16][leg];
    const u = ease(t, start, stop),
      p = pass(steps[leg], steps[leg + 1], u, 0.29);
    const sparkle = span(t, 0.52, 9.56);
    prop("glow", p, 0.125, sparkle * 0.74, t);
    prop("star", p, 0.072, sparkle, t, t * 1.35);
    prop("bubble", p, 0.106 * ease(t, 6.06, 6.97), span(t, 6.1, 9.27, 0.14), t);
    ring(steps[1], 3.07, 1.28);
    burst(steps[0], 9.18);
    look(a, A, t < 0.72 ? eyes(b) : p, 0.78);
    look(b, B, t < 1.16 ? eyes(a) : p, ease(t, 0.3, 0.96) * 0.82);
    look(c, C, t < 3.49 ? eyes(b) : p, ease(t, 1.71, 2.62) * 0.86);
    cue(A, "Greet", 0, 2.05);
    cue(A, "Listen", 2.61, 5.95, 0.61);
    cue(A, "Reach", 7.89, 9.45);
    cue(A, "Delight", 9.4, 10.8);
    cue(B, "Listen", 0.23, 1.9, 0.65);
    cue(B, "Reach", 2.05, 4.46);
    cue(B, "Clouds", 4.47, 7.88, 0.6);
    cue(B, "Nod", 9.24, 10.77);
    cue(C, "Reach", 4.79, 6.39);
    cue(C, "Bubbles", 6.38, 9.61, 0.83);
    B.lift = 0.027 * bob(t, 3.12, 0.52);
    C.lift = 0.024 * bob(t, 5.98, 0.64);
    A.lift = 0.053 * bob(t, 9.13, 0.57);
    line(a, 0.44, "这颗星，借你们玩！", 1.78);
    line(c, 6.21, "给它穿件泡泡衣。", 1.67);
  }
  return scene;
}
