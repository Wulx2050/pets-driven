import type { MotionName } from "../live2d/motion";
import { type Provider, providers, roles } from "../model";
import { type Act, duration, type Friend } from "./score";

export type Entry = {
  action: Act;
  actors: Provider[];
  // Only the order is needed to restage a handoff. No desktop coordinates,
  // window identifiers, screenshots, filenames, prompts or session state.
  seats: number[];
  at: number;
};
export type Selection = Entry | { clip: MotionName; actor: Provider };
export const bookKey = "home.moments.v1";
export const muteKey = "home.moments.disabled";
export const capacity = 12;

const labels: Record<Act, [string, number]> = {
  tag: ["碰到就换你追", 2],
  round: ["击掌接力", 3],
  stroll: ["散步歇脚", 1],
  dash: ["短跑折返", 1],
  sit: ["坐下休息", 1],
  constellation: ["借一颗星", 3],
  littleCloud: ["一朵云枕头", 2],
  hello: ["欢迎回来", 2],
  letter: ["纸飞机回信", 2],
  catchBubble: ["戳泡泡", 2],
  echoBubble: ["换我来吹", 2],
  shareRice: ["趁热分一半", 2],
  copy: ["偷偷学你", 2],
  hobby: ["小爱好", 1],
  snack: ["想到热饭了", 1],
  stretch: ["伸个懒腰", 1],
  reading: ["望远出神", 1],
  nap: ["趴下睡觉", 1],
};
const hobbies: Record<Provider, string> = {
  codex: "掌心的云圈",
  antigravity: "两颗不听话的星",
  deepseek: "数泡泡",
};
export const motions: Record<MotionName, string> = {
  Idle: "呼吸与眨眼",
  Greet: "招手",
  Nod: "点头",
  Shake: "摇头",
  Reach: "伸手",
  Think: "思考",
  Stretch: "伸懒腰",
  Nap: "站着打瞌睡",
  Delight: "开心",
  Listen: "侧耳听",
  Tiptoe: "踮脚",
  Clouds: hobbies.codex,
  Stargaze: hobbies.antigravity,
  Bubbles: hobbies.deepseek,
};
const special: Record<Provider, MotionName> = {
  codex: "Clouds",
  antigravity: "Stargaze",
  deepseek: "Bubbles",
};
export function motionsFor(actor: Provider): Selection[] {
  const standing = (Object.keys(motions) as MotionName[])
    .filter((key) => !Object.values(special).includes(key) || special[actor] === key)
    .map((clip) => ({ clip, actor }));
  return [
    sample("stroll", actor),
    sample("dash", actor),
    sample("sit", actor),
    sample("nap", actor),
    ...standing,
  ];
}
export const titleOf = (e: Selection) =>
  "clip" in e ? motions[e.clip] : e.action === "hobby" ? hobbies[e.actors[0]] : labels[e.action][0];
export const castOf = (e: Selection) => ("clip" in e ? [e.actor] : e.actors);
export const namesOf = (e: Selection) =>
  castOf(e)
    .map((p) => roles[p].name)
    .join("、");
function sample(action: Act, ...actors: Provider[]): Entry {
  const seats = actors.map((_, i) => i);
  if (action === "constellation") seats.splice(0, 3, 1, 0, 2);
  return { action, actors, seats, at: 0 };
}
const [dragon, cat, whale] = providers;
export const gallery = [
  sample("round", cat, dragon, whale),
  sample("tag", cat, dragon),
  sample("stroll", whale),
  sample("dash", cat),
  sample("sit", dragon),
  sample("constellation", cat, dragon, whale),
  sample("hobby", dragon),
  sample("hobby", cat),
  sample("hobby", whale),
  sample("catchBubble", whale, cat),
  sample("echoBubble", cat, whale),
  sample("littleCloud", cat, dragon),
  sample("letter", dragon, whale),
  sample("snack", whale),
  sample("shareRice", whale, cat),
  sample("copy", dragon, cat),
  sample("hello", whale, dragon),
  sample("stretch", cat),
  sample("reading", dragon),
  sample("nap", whale),
];
export function decode(source: unknown): Entry[] {
  if (!Array.isArray(source)) return [];
  const out: Entry[] = [];
  for (const value of source.slice(0, capacity)) {
    if (!value || typeof value !== "object") continue;
    const { action, actors, seats, at } = value as Entry;
    if (
      typeof action !== "string" ||
      !Object.hasOwn(duration, action) ||
      !Number.isSafeInteger(at) ||
      at <= 0
    )
      continue;
    if (
      !Array.isArray(actors) ||
      actors.length !== labels[action][1] ||
      !actors.every((p) => providers.includes(p))
    )
      continue;
    if (
      !Array.isArray(seats) ||
      seats.length !== actors.length ||
      new Set(seats).size !== actors.length ||
      !seats.every((n) => Number.isInteger(n) && n >= 0 && n < actors.length)
    )
      continue;
    out.push({ action, actors, seats, at });
  }
  return out;
}
export function readBook() {
  try {
    return decode(JSON.parse(localStorage.getItem(bookKey) ?? "[]"));
  } catch {
    return [];
  }
}
export function enabled() {
  try {
    return localStorage.getItem(muteKey) !== "1";
  } catch {
    return false;
  }
}
export function remember(action: Act, cast: Friend[]) {
  if (!enabled()) return;
  const members = [...cast].sort((a, b) => a.x - b.x);
  const entry: Entry = {
    action,
    actors: cast.map((p) => p.provider),
    seats: cast.map((p) => members.indexOf(p)),
    at: Date.now(),
  };
  try {
    const list = [entry, ...readBook()].slice(0, capacity);
    localStorage.setItem(bookKey, JSON.stringify(list));
  } catch {
    // A locked or full local store must never interrupt an active desktop.
  }
}
