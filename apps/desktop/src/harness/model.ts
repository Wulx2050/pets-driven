import { initial, type Program } from "./programs/types";
export const providers = ["codex", "antigravity", "deepseek"] as const;
export type Provider = (typeof providers)[number];
export type Phase = "idle" | "thinking" | "tool" | "waiting" | "done" | "failed" | "interrupted";
export const phases: Record<Phase, string> = {
  idle: "休息中",
  thinking: "思考中",
  tool: "使用工具",
  waiting: "等你确认",
  done: "已完成",
  failed: "出错了",
  interrupted: "已中断",
};
export const roles = {
  codex: {
    name: "白龙娘",
    full: "ChatGPT 娘",
    app: "Codex",
    theme: "云阙",
    sub: "CLOUDS",
    accent: "#85ebd6",
    light: "#e5fff6",
    deep: "#164d63",
    tint: "#148474",
    tap: [
      "我把翅膀收起来，陪你走一段。",
      "龙也有看不懂的云。",
      "再夸一句，尾巴就藏不住了。",
      "我很喜欢人说「明天见」。",
    ],
    drag: "慢些，我收一下翅膀。",
    catch: "接住了。稳稳的。",
    escape: "这回我没用翅膀。",
    dance: "来，手给我。",
    watch: "嗯，我在。你慢慢说。",
    night: "夜深了。明天还有云可看。",
    busy: "还在琢磨。你也歇歇眼睛。",
    ready: "做完了。来看看这一回。",
    wait: "走到岔路了，等你来选。",
    fail: "这一步没走通。一起回头看看？",
    // https://zh.wikisource.org/wiki/終南別業
    intro: "行到水穷处，坐看云起时。",
  },
  antigravity: {
    name: "猫猫",
    full: "Gemini 娘",
    app: "Antigravity",
    theme: "星轨",
    sub: "STARDUST",
    accent: "#e4aeff",
    light: "#fff2ff",
    deep: "#573a84",
    tint: "#8350b6",
    tap: [
      "星星那么多，你偏偏点了我。",
      "你发呆的时候，脑袋里也下流星雨吗？",
      "嘘，灵感停在你手背上了。",
      "你说，我两只耳朵都在听。",
    ],
    drag: "喵！地心引力呢？",
    catch: "抓到了！这回换你。",
    escape: "尾巴不算，重来！",
    dance: "我先踩第一颗星！",
    watch: "咦，你也在看我呀。",
    night: "月亮还没睡。我替你看着它。",
    busy: "还在想。尾巴先有主意了。",
    ready: "做好啦，快来挑挑毛病。",
    wait: "这回我收好爪子，等你选。",
    fail: "这条路没走通。换条小路试试？",
    // “E quindi uscimmo a riveder le stelle.” Our rendering of Inferno XXXIV, 139.
    intro: "我们走了出来，又看见了群星。",
  },
  deepseek: {
    name: "鲸鱼娘",
    full: "DeepSeek 娘",
    app: "DeepSeek Harness",
    theme: "潮汐",
    sub: "TIDAL",
    accent: "#79ceff",
    light: "#effbff",
    deep: "#14386f",
    tint: "#276ac4",
    tap: [
      "多煮了半碗饭。才没在等你。",
      "海底很静。你敲一下，我就听见了。",
      "我浮上来换口气。你呢？",
      "碗里那个月亮，留给你。",
    ],
    drag: "慢点，水要洒了。",
    catch: "嘿，尾巴够长吧？",
    escape: "我往深处躲一躲。",
    dance: "等这朵浪来，一起跳！",
    watch: "浮上来看一眼。果然是你。",
    night: "这么晚啦。锅里还有点粥。",
    busy: "还在深水里找，先冒个泡。",
    ready: "做完啦。这下能安心吃饭了。",
    wait: "先停在岸边，等你点头。",
    fail: "碰到暗礁了。过来一起看看吧。",
    // https://zh.wikisource.org/wiki/望月懷遠
    intro: "海上生明月，天涯共此时。",
  },
} as const;
export interface Limits {
  separate: boolean;
  uniform: number;
  byType: Record<string, number>;
}
export const MAX_PER_TYPE = 64;
export const pageSize = 24;
export interface Anchor {
  screen: number;
  x: number;
  y: number;
}
export interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Group {
  key: string;
  name: string | null;
  count: number;
  shown: number;
  live: number;
  pending: boolean;
  totals: Record<Phase, number>;
}
export type Query = {
  attention?: boolean;
  group?: string;
  phase?: Phase;
  number?: number;
  page: number;
};
export type Members = { rows: Resident[]; total: number; pages: number; page: number };
export const groupOf = (r: Resident) => r.group ?? r.provider ?? r.pack ?? "guest";
export const sourceOf = (r: Resident) => r.sourceId ?? r.id;
export const limitFor = (l: Limits, key: string) =>
  l.separate ? (l.byType[key] ?? l.uniform) : l.uniform;
export const setLimit = (l: Limits, key: string, n: number): Limits => ({
  separate: true,
  uniform: l.uniform,
  byType: {
    ...(l.separate ? l.byType : {}),
    [key]: Math.min(MAX_PER_TYPE, Math.max(1, Math.trunc(n))),
  },
});
export interface Options {
  limits: Limits;
  positions: Record<string, Anchor>;
  quiet: boolean;
  passthrough: boolean;
  splash: boolean;
  background: boolean;
  pets: boolean;
  monitor: boolean;
  socials: boolean;
  motion: boolean;
  labels: boolean;
  size: number;
  opacity: number;
  fps: number;
  disabled: Provider[];
}
export const defaults: Options = {
  limits: { separate: false, uniform: 1, byType: {} },
  positions: {},
  quiet: false,
  passthrough: false,
  splash: true,
  background: true,
  monitor: true,
  pets: true,
  socials: true,
  labels: true,
  motion: true,
  size: 184,
  opacity: 30,
  fps: 30,
  disabled: [],
};
export interface Resident {
  group?: string;
  count?: number;
  alerts?: number;
  sourceId?: string;
  appId?: string | null;
  id: string;
  provider: Provider | null;
  number: number;
  kind: "launch" | "window" | "session" | "guest" | "preview" | "application";
  focusable?: boolean;
  phase: Phase;
  pack: string | null;
  name: string | null;
}
export interface Pack {
  key: string;
  name: string;
  rows: number;
  width: number;
  height: number;
  source: "petdex" | "codex";
  format: "webp" | "png";
}
export interface View {
  programs: Program[];
  groups: Group[];
  total: number;
  live: number;
  trials: number;
  sessionRevision: number;
  areas: WorkArea[];
  pets: Resident[];
  options: Options;
  available: Provider[];
  opened: Provider[];
  backgrounds: Provider[];
  startupError?: string | null;
  backdropState: string;
  overlayError: boolean;
  sandbox: boolean;
  revision: number;
}
export type Play = "relay" | "tag" | "ball" | "gather" | "dance" | "treat" | "clear";
export type Action =
  | { type: "launch" | "preview" | "splash"; provider: Provider }
  | { type: "dismiss" | "focus" | "interlude"; id: string }
  | { type: "endInterlude" }
  | { type: "simulate"; id: string; phase: Phase }
  | { type: "ensemble" | "clearPreviews" | "rescan" | "show" | "quit" | "ready" }
  | { type: "play"; mode: Play }
  | { type: "place"; id: string; point: Anchor | null }
  | { type: "resetPositions" }
  | { type: "options"; options: Options }
  | { type: "guest"; key: string };
export const scenery = (provider: Provider) => `/scenes/${provider}.png`;
export const portrait = (provider: Provider) => `/portraits/${provider}.png`;
export const nameOf = (p: Resident) => (p.provider ? roles[p.provider].name : (p.name ?? "来访者"));
export const labelOf = (p: Resident, pets: Resident[]) =>
  (p.count ?? 1) > 1
    ? `${nameOf(p)} ×${p.count}`
    : nameOf(p) +
      (p.number > 1 ||
      pets.some((o) => o.id !== p.id && o.provider === p.provider && o.pack === p.pack)
        ? ` · ${p.number}`
        : "");
export const newPreview = (provider: Provider, num = 1): Resident => ({
  id: `${provider}-${num}`,
  provider,
  kind: "preview",
  phase: "idle",
  number: num,
  pack: null,
  name: null,
});
export const emptyView: View = {
  programs: providers.map((k) => ({
    name: roles[k].app,
    id: k,
    builtin: k,
    windows: 0,
    live: 0,
    attached: 0,
    pending: false,
    design: initial(k, false),
    guestMissing: false,
  })),
  groups: [],
  total: 0,
  live: 0,
  trials: 0,
  sessionRevision: 0,
  areas: [],
  revision: 0,
  pets: [],
  options: defaults,
  available: [],
  opened: [],
  backgrounds: [],
  backdropState: "off",
  sandbox: true,
  overlayError: false,
};
export const isActive = (phase: Phase) => phase === "thinking" || phase === "tool";
export const isAttention = (phase: Phase) => phase === "waiting" || phase === "failed";
