import { afterEach, describe, expect, it } from "vitest";
import { providers } from "@/harness/model";
import { Day } from "@/harness/routines/day";
import {
  bookKey,
  capacity,
  decode,
  gallery,
  motionsFor,
  muteKey,
  readBook,
  remember,
} from "@/harness/routines/moments";
import { type Act, duration, type Friend, perform } from "@/harness/routines/score";

const room: Friend[] = providers.map((provider, i) => ({
  id: `private-id-${i}`,
  provider,
  screen: 0,
  x: 700 - i * 160,
  y: 450,
  height: 197,
  top: 0,
}));
const options = { social: true, hour: 12 };
afterEach(() => {
  localStorage.removeItem(bookKey);
  localStorage.removeItem(muteKey);
});

describe("what happens after a moment", () => {
  it("lets the cat learn from the same whale and lets her share lunch", () => {
    const acts: [Act, string[]][] = [];
    const day = new Day((a, cast) => acts.push([a, cast.map((p) => p.id)]));
    for (let ms = 0; ms < 1200000; ms += 200) day.tick(ms, room, options);
    const echo = acts.findIndex(([a]) => a === "echoBubble");
    expect(echo).toBeGreaterThan(0);
    expect(acts[echo][1]).toEqual([room[1].id, room[2].id]);
    expect(acts.slice(Math.max(0, echo - 4), echo)).toContainEqual([
      "catchBubble",
      [room[2].id, room[1].id],
    ]);
    const rice = acts.findIndex(([a]) => a === "shareRice");
    expect(rice).toBeGreaterThan(0);
    expect(acts[rice - 1]).toEqual(["snack", [room[2].id]]);
    expect(acts[rice][1][0]).toBe(room[2].id);
  });
  it("records completed scenes only, never a dragged, replaced or interrupted cast", () => {
    const day = new Day(remember);
    for (let ms = 0; ms < 5600; ms += 100) day.tick(ms, room, options);
    day.stop(5600);
    expect(readBook()).toHaveLength(0);
    for (let ms = 5600; ms < 85000; ms += 100) day.tick(ms, room, options);
    const list = readBook();
    expect(list.length).toBeGreaterThan(0);
    expect(localStorage.getItem(bookKey)).not.toContain("private-id");
    expect(Object.keys(list[0]).sort()).toEqual(["action", "actors", "at", "seats"]);
    expect(list.every((e) => e.at > 0)).toBe(true);
  });
  it("bounds the local history, remembers left/right order only and respects opt-out", () => {
    for (let i = 0; i < 60; i++) remember("letter", [room[0], room[2]]);
    expect(readBook()).toHaveLength(capacity);
    expect(readBook()[0].seats).toEqual([1, 0]);
    localStorage.setItem(muteKey, "1");
    remember("hobby", [room[1]]);
    expect(readBook()[0].action).toBe("letter");
    expect(
      decode([{}, { action: "toString" }, null, { ...readBook()[0], seats: [-1, 2] }]),
    ).toHaveLength(0);
  });
  it("includes a playable cast for every daily scene and twelve clips per portrait", () => {
    for (const actor of providers) {
      const list = motionsFor(actor);
      expect(list.filter((e) => "clip" in e)).toHaveLength(12);
      expect(list.filter((e) => "action" in e).map((e) => [e.action, e.actors])).toEqual(
        ["stroll", "dash", "sit", "nap"].map((key) => [key, [actor]]),
      );
    }
    expect(new Set(gallery.map((e) => e.action))).toEqual(new Set(Object.keys(duration)));
    for (const e of gallery) {
      const cast = e.actors.map((a, i) => ({ ...room[e.seats[i]], provider: a }));
      expect(perform(e.action, cast, duration[e.action] * 0.5)?.directions.size).toBe(cast.length);
    }
  });
});
