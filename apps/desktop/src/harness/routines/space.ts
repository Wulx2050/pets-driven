import type { WorkArea } from "../model";
import type { Friend } from "./score";

export type Occupant = Pick<Friend, "id" | "screen" | "x" | "y" | "height"> & { wide?: boolean };

// A walk may use the empty floor on either side of its cast, but cannot
// pass through a seated friend, a busy session, or an imported pet.
export function reserve(cast: Friend[], occupied: Occupant[], need: number): Friend[] | undefined {
  const p = cast[0];
  if (!p?.area) return;
  const area = p.area;
  let left = area.x,
    right = area.x + area.width;
  const min = Math.min(...cast.map((a) => a.x));
  const max = Math.max(...cast.map((a) => a.x));
  const top = Math.min(...cast.map((a) => a.y - a.height));
  const bottom = Math.max(...cast.map((a) => a.y));
  for (const q of occupied) {
    if (
      q.screen !== p.screen ||
      q.y < top ||
      q.y - q.height > bottom ||
      cast.some((a) => a.id === q.id)
    )
      continue;
    const radius = q.height * (q.wide ? 0.48 : 0.29);
    if (q.x <= min) left = Math.max(left, q.x + radius);
    else if (q.x >= max) right = Math.min(right, q.x - radius);
    else return;
  }
  if (right - left < p.height * need) return;
  const free: WorkArea = { ...area, x: left, width: right - left };
  return cast.map((a) => ({ ...a, area: free }));
}

export function players(
  first: Friend,
  peers: Friend[],
  occupied: Occupant[],
  preferThree: boolean,
) {
  const pairs = () => {
    for (const b of peers.slice(0, 4)) {
      const cast = reserve([first, b], occupied, 2.59);
      if (cast) return cast;
    }
  };
  const trio = () => (peers[1] ? reserve([first, peers[0], peers[1]], occupied, 3.43) : undefined);
  return preferThree ? (trio() ?? pairs()) : (pairs() ?? trio());
}
