import { describe, expect, it } from "vitest";
import { Life } from "@/harness/life";
import { defaults, limitFor, newPreview, setLimit } from "@/harness/model";
import { closest, placeAnchor, saveAnchor } from "@/harness/placement";

const tick = (life: Life, n: number) => {
  for (let i = 0; i < n; i++) life.step();
};
const areas = [
  { x: 960, y: 0, width: 1440, height: 900 },
  { x: 0, y: 200, width: 960, height: 600 },
];
const pet = { ...newPreview("codex"), id: "codex#1", sourceId: "session-1" };

describe("desktop positions and grouping", () => {
  it("keeps a pet high on a second display across gravity, updated roles, removal and reload", () => {
    const life = new Life(2400, 900, areas);
    life.sync([pet], defaults);
    tick(life, 60);
    expect(life.frame.pets[0].position.x).toBeGreaterThan(960);
    const to = { x: 240, y: 350 };
    life.movePet(pet, to);
    expect(life.finishMove(pet.id, true)).toEqual({ screen: 1, x: 2500, y: 2500 });
    life.sync([{ ...pet, sourceId: "session-42", phase: "waiting", count: 10000 }], life.options);
    tick(life, 500);
    expect(life.pinned(pet.id)).toEqual(to);
    expect(life.frame.pets[0].position).toEqual(to);
    expect(life.frame.pets[0].agentTask?.status).toBe("waiting");
    const saved = JSON.parse(JSON.stringify(life.options));
    life.sync([], saved);
    expect(life.pinned(pet.id)).toBeUndefined();
    const again = new Life(2400, 900, areas);
    again.sync([pet], saved);
    tick(again, 120);
    expect(again.frame.pets[0].position).toEqual(to);
    again.sync([pet], defaults);
    tick(again, 160);
    expect(again.pinned(pet.id)).toBeUndefined();
    expect(again.frame.pets[0].position.y).toBeGreaterThan(500);
  });
  it("handles cancelled grabs, roster events during capture and removal before release", () => {
    const life = new Life(1440, 900);
    life.sync([pet], defaults);
    const old = { x: 360, y: 225 },
      next = { x: 720, y: 450 };
    life.movePet(pet, old);
    life.finishMove(pet.id, true);
    life.movePet(pet, next);
    life.sync([pet], { ...life.options, size: 250 });
    expect(life.pinned(pet.id)).toEqual(next);
    life.finishMove(pet.id, false);
    expect(life.pinned(pet.id)).toEqual(old);
    life.movePet(pet, next);
    life.sync([], life.options);
    expect(life.finishMove(pet.id, true)).toBeUndefined();
    life.sync([pet], life.options);
    expect(life.pinned(pet.id)).toEqual(old);
  });
  it("keeps the art reachable in gaps and on the primary after a display removal", () => {
    expect(closest(areas, { x: 195, y: 92 })).toBe(1);
    expect(closest(areas, { x: 940, y: 4 })).toBe(0);
    for (const guest of [true, false]) {
      const pin = saveAnchor(areas, { x: -600, y: 970 }, 160, guest);
      expect(pin.screen).toBe(1);
      const p = placeAnchor([areas[0]], pin, 300, guest);
      expect(p.x).toBeGreaterThan(960 + (guest ? 130 : 80));
      expect(p.y).toBeLessThanOrEqual(720);
    }
    expect(placeAnchor([areas[0]], { screen: 9, x: 5000, y: 5000 }, 180, false)).toEqual({
      x: 1680,
      y: 450,
    });
  });
  it("expands only the specified type on top of a uniform default, with bounded slot counts", () => {
    const l = defaults.limits;
    expect(limitFor(l, "codex")).toBe(1);
    const next = setLimit(setLimit(l, "codex", 3), "petdex:abc", 128);
    expect(limitFor(next, "codex")).toBe(3);
    expect(limitFor(next, "petdex:abc")).toBe(64);
    expect(limitFor(next, "antigravity")).toBe(1);
    const uniform = { ...next, separate: false, uniform: 7 };
    expect(limitFor(uniform, "petdex:abc")).toBe(7);
    expect(limitFor(setLimit(uniform, "codex", 0), "petdex:abc")).toBe(7);
  });
});
