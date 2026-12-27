import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  type Action,
  emptyView,
  type Group,
  groupOf,
  limitFor,
  type Members,
  newPreview,
  type Pack,
  type Phase,
  pageSize,
  providers,
  type Query,
  type Resident,
  type View,
} from "./model";

import type { Candidate, Change, Program } from "./programs/types";
export const native = isTauri();

export const catalog = (file = false) =>
  native ? invoke<Candidate[]>("program_catalog", { file }) : Promise.resolve([]);
export async function changeProgram(change: Change): Promise<string> {
  if (native) return invoke<string>("program_change", { change });
  if (change.type === "open" || change.type === "preview" || change.type === "shortcut")
    throw Error("请在 Windows 客户端中打开应用。");
  if (change.type === "location") return "";
  const programs = mock.programs.slice();
  const id = change.type === "register" ? `preview-${change.ticket}` : change.id;
  if (change.type === "register") {
    const p: Program = {
      id,
      name: change.name,
      design: change.design,
      builtin: null,
      windows: 0,
      live: 0,
      attached: 0,
      pending: false,
      guestMissing: false,
    };
    programs.push(p);
  } else {
    const i = programs.findIndex((p) => p.id === id);
    if (i < 0) throw Error("没有找到这个应用");
    if (change.type === "remove") programs.splice(i, 1);
    else if (change.type === "save")
      programs[i] = { ...programs[i], design: change.design, name: change.name };
  }
  mock = { ...mock, programs, revision: mock.revision + 1 };
  post("harness-roster", mock);
  return id;
}

// Browser development uses the same renderer and actual simulation. No native
// actions (launch, monitor, focus, packs) are claimed in this preview.
const bus = new EventTarget();
let raw = providers.map((k) => newPreview(k));
let mock: View = project(emptyView, raw);
function project(base: View, all: Resident[]): View {
  const pets: Resident[] = [];
  const groups: Group[] = [];
  const ranks: Phase[] = ["idle", "interrupted", "done", "thinking", "tool", "failed", "waiting"];
  for (const key of new Set(all.map(groupOf))) {
    const list = all.filter((p) => groupOf(p) === key);
    const shown = Math.min(limitFor(base.options.limits, key), list.length);
    const totals: Group["totals"] = {
      idle: 0,
      thinking: 0,
      tool: 0,
      waiting: 0,
      failed: 0,
      interrupted: 0,
      done: 0,
    };
    for (const p of list) totals[p.phase]++;
    const overflow = [list[0], ...list.slice(shown)];
    const lead = overflow.reduce((a, b) =>
      ranks.indexOf(b.phase) > ranks.indexOf(a.phase) ? b : a,
    );
    groups.push({
      key,
      name: list[0].name,
      count: list.length,
      shown,
      live: 0,
      pending: false,
      totals,
    });
    for (let i = 0; i < shown; i++) {
      const p = i === 0 ? lead : list[i];
      const count = i === 0 ? overflow.length : 1;
      pets.push({
        ...p,
        group: key,
        number: count > 1 ? 1 : p.number,
        id: `${key}#${i + 1}`,
        sourceId: p.id,
        count,
        alerts:
          i === 0
            ? overflow.filter((q) => q.phase === "failed" || q.phase === "waiting").length
            : 0,
      });
    }
  }
  return {
    ...base,
    total: all.length,
    trials: all.length,
    pets,
    groups,
    sessionRevision: base.sessionRevision + 1,
  };
}

export async function sessionPage(query: Query): Promise<Members> {
  if (native) return invoke<Members>("harness_sessions", { query });
  const filtered = raw.filter(
    (p) =>
      (!query.group || groupOf(p) === query.group) &&
      (!query.phase || p.phase === query.phase) &&
      (!query.attention || p.phase === "waiting" || p.phase === "failed") &&
      (!query.number || p.number === query.number),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(pages - 1, query.page);
  return {
    page,
    pages,
    total: filtered.length,
    rows: filtered.slice(page * pageSize, (page + 1) * pageSize),
  };
}
function post(name: string, data: unknown) {
  bus.dispatchEvent(new CustomEvent(name, { detail: data }));
}
export async function on<T>(name: string, fn: (payload: T) => void) {
  if (native) return listen<T>(name, (e) => fn(e.payload));
  const handle = (e: Event) => fn((e as CustomEvent<T>).detail);
  bus.addEventListener(name, handle);
  return () => bus.removeEventListener(name, handle);
}
export const snapshot = () => (native ? invoke<View>("harness_snapshot") : Promise.resolve(mock));
export const listPacks = () =>
  native ? invoke<Pack[]>("harness_packs") : Promise.resolve<Pack[]>([]);
export const sprite = async (key: string) => {
  const bytes = await invoke<ArrayBuffer>("harness_sheet", { key });
  const url = URL.createObjectURL(new Blob([bytes]));
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
};
export async function control(action: Action) {
  if (native) return invoke<void>("harness_control", { action });
  const pets = [...raw];
  switch (action.type) {
    case "preview": {
      const number =
        1 + Math.max(0, ...pets.filter((p) => p.provider === action.provider).map((p) => p.number));
      pets.push(newPreview(action.provider, number));
      break;
    }
    case "ensemble":
      for (const k of providers) if (!pets.some((p) => p.provider === k)) pets.push(newPreview(k));
      break;
    case "play":
      post("harness-play", action.mode);
      return;
    case "splash":
      post("harness-splash", action.provider);
      return;
    case "clearPreviews":
      pets.length = 0;
      break;
    case "dismiss": {
      const index = pets.findIndex((p) => p.id === action.id);
      if (index >= 0) pets.splice(index, 1);
      break;
    }
    case "simulate": {
      const p = pets.find((p) => p.id === action.id);
      if (p) p.phase = action.phase;
      break;
    }
    case "place": {
      const positions = { ...mock.options.positions };
      if (action.point) positions[action.id] = action.point;
      else delete positions[action.id];
      mock = { ...mock, options: { ...mock.options, positions } };
      break;
    }
    case "resetPositions":
      mock = { ...mock, options: { ...mock.options, positions: {} } };
      break;
    case "options":
      mock = { ...mock, options: action.options };
      break;
    case "ready":
      return;
    default:
      throw new Error("请在 Windows 客户端中使用这项功能。");
  }
  raw = pets;
  mock = project({ ...mock, revision: mock.revision + 1 }, raw);
  post("harness-roster", mock);
}

export const hit = (active: boolean) =>
  native ? invoke<void>("harness_hit", { active }) : Promise.resolve();
