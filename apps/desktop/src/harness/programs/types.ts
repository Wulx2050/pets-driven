import type { Provider, WorkArea } from "../model";

export type Channel = "opening" | "background" | "pet";
export type Position = "auto" | "left" | "center" | "right";
type Layer = { enabled: boolean; role: Provider };
export type ThemeMedia = { key: string; fit: "cover" | "contain" };
export type MediaChannel = Exclude<Channel, "pet">;
export interface Design {
  opening: Layer;
  background: Layer;
  pet: Layer;
  compact: boolean;
  chatOnly: boolean;
  position: Position;
  opacity: number | null;
  zoom: number | null;
  guest: string | null;
  openingMedia?: ThemeMedia;
  backgroundMedia?: ThemeMedia;
  openingSeconds?: number;
}
export interface Program {
  id: string;
  name: string;
  builtin: Provider | null;
  windows: number;
  live: number;
  attached: number;
  pending: boolean;
  design: Design;
  guestMissing: boolean;
  mediaFallback?: boolean;
}
export interface Candidate {
  name: string;
  ticket: number;
  path: string;
  windows: number;
  existing: string | null;
}
export interface Opening {
  id: string;
  role: Provider;
  title: string;
  compact: boolean;
  bounds?: WorkArea | null;
  media?: ThemeMedia | null;
  seconds?: number;
}
export type Change =
  | { type: "register"; ticket: number; name: string; design: Design }
  | { type: "save"; id: string; name: string; design: Design }
  | { type: "remove" | "open" | "preview" | "location" | "shortcut"; id: string };
export const themeOpacity = 78;
export function initial(role: Provider, ordinary = true): Design {
  return {
    opening: { role, enabled: true },
    background: { role, enabled: true },
    pet: { role, enabled: true },
    compact: ordinary,
    chatOnly: false,
    position: "auto",
    opacity: ordinary ? null : themeOpacity,
    zoom: null,
    guest: null,
  };
}
export function matchAll(design: Design, role: Provider): Design {
  const { opening, background, pet } = design;
  return {
    ...design,
    guest: null,
    openingMedia: undefined,
    backgroundMedia: undefined,
    openingSeconds: undefined,
    opening: { ...opening, role },
    background: { ...background, role },
    pet: { ...pet, role },
  };
}
export function setMedia(
  design: Design,
  channel: MediaChannel,
  media?: ThemeMedia,
  seconds?: number,
): Design {
  const next = { ...design, [channel]: { ...design[channel], enabled: true } };
  if (channel === "opening") {
    next.openingMedia = media;
    next.openingSeconds = media ? (seconds ?? design.openingSeconds ?? 4) : undefined;
  } else {
    next.backgroundMedia = media;
  }
  return next;
}
export const intro = (p: Program): Opening => ({
  id: p.id,
  title: p.name,
  role: p.design.opening.role,
  compact: p.design.compact,
  media: p.design.openingMedia,
  seconds: p.design.openingSeconds,
});
export function cardBounds(area: WorkArea, target?: WorkArea | null): WorkArea {
  const width = Math.min(
    638,
    Math.round(0.72 * area.width),
    Math.max(336, Math.round((target?.width ?? area.width) * 0.78)),
    Math.round(area.height * 1.26),
  );
  const height = Math.round(width * 0.544);
  const x = target ? target.x + target.width * 0.5 : area.x + area.width * 0.5;
  const y = target ? target.y + target.height * 0.5 : area.y + area.height * 0.5;
  return {
    x: Math.round(Math.min(area.x + area.width - width, Math.max(area.x, x - width / 2))),
    y: Math.round(Math.min(area.y + area.height - height, Math.max(area.y, y - height / 2))),
    width,
    height,
  };
}
