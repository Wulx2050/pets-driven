import type { Anchor, WorkArea } from "./model";

type Point = { x: number; y: number };
const bound = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export function closest(areas: WorkArea[], point: Point): number {
  let pick = 0,
    distance = Infinity;
  for (const [i, r] of areas.entries()) {
    const dx = point.x - bound(point.x, r.x, r.x + r.width),
      dy = point.y - bound(point.y, r.y, r.y + r.height);
    const d = dx * dx + dy * dy;
    if (d < distance) {
      distance = d;
      pick = i;
    }
  }
  return pick;
}

// Store the center in basis points of one work area. This keeps the body
// reachable across DPI changes and unplugged or rearranged displays.
function safe(r: WorkArea, p: Point, height: number, guest: boolean): Point {
  const half = Math.min(r.width / 2, height * (guest ? 0.46 : 0.275) + 4);
  const top = Math.min(r.height / 2, height * 0.5 + 4);
  const bottom = Math.min(r.height - top, height * 0.5 + 30);
  return {
    x: bound(p.x, r.x + half, r.x + r.width - half),
    y: bound(p.y, r.y + top, r.y + r.height - bottom),
  };
}
export function saveAnchor(areas: WorkArea[], point: Point, h: number, guest: boolean): Anchor {
  const screen = closest(areas, point);
  const r = areas[screen];
  const center = safe(r, point, h, guest);
  return {
    screen,
    x: Math.round(((center.x - r.x) * 10000) / r.width),
    y: Math.round(((center.y - r.y) * 10000) / r.height),
  };
}
export function placeAnchor(areas: WorkArea[], value: Anchor, h: number, guest: boolean): Point {
  const r = areas[value.screen] ?? areas[0];
  return safe(
    r,
    { x: r.x + (r.width * value.x) / 10000, y: r.y + (r.height * value.y) / 10000 },
    h,
    guest,
  );
}
