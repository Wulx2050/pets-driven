import { describe, expect, it } from "vitest";
import { Life } from "@/harness/life";
import { defaults, newPreview, providers } from "@/harness/model";
import { Day } from "@/harness/routines/day";
import { type Act, duration, type Friend, perform } from "@/harness/routines/score";

const room: Friend[] = providers.map((provider, i) => ({
  id: provider,
  provider,
  screen: 0,
  x: 200 + i * 210,
  y: 500,
  height: 210,
  top: 0,
}));
const [dragon, cat, whale] = room;
const settings = { social: true, hour: 15 };
const trio = [cat, dragon, whale];

describe("idle time together", () => {
  it("opens the three-character letter when the paper plane lands and answers after it returns", () => {
    const at = (time: number) => perform("letter", [dragon, cat], time)?.line;
    expect(at(0.7)?.actor).toBe(dragon.id);
    expect(at(3.3)).toBeUndefined();
    expect(at(3.8)).toMatchObject({ actor: cat.id, text: "「明天见。」" });
    expect(at(6.3)).toBeUndefined();
    expect(at(7.1)).toMatchObject({ actor: dragon.id, text: "嗯，明天见。" });
  });

  it("lets all three choose a pastime and discovers pair and trio activities without input", () => {
    const d = new Day(),
      solo = new Set<string>(),
      activities = new Set<string>();
    let first = "",
      rests = 0;
    let length = 0,
      maxLength = 0;
    for (let t = 0; t <= 960_000; t += 250) {
      const s = d.tick(t, room, settings);
      if (!s) {
        rests++;
        length = 0;
        continue;
      }
      length++;
      maxLength = Math.max(length, maxLength);
      first ||= s.action;
      activities.add(s.action);
      if (s.action === "hobby") solo.add([...s.directions.keys()][0]);
    }
    expect(first).toBe("hobby");
    expect(solo.size).toBe(3);
    for (const act of [
      "constellation",
      "letter",
      "littleCloud",
      "catchBubble",
      "copy",
      "nap",
      "reading",
      "snack",
      "stretch",
    ])
      expect(activities.has(act), act).toBe(true);
    expect(maxLength * 0.25).toBeLessThanOrEqual(13);
    expect(rests).toBeGreaterThan(1600);
  });
  it("prefers the whale at mealtimes, lets a companion respond to a new arrival and yields to users", () => {
    const d = new Day(),
      lunch = { social: true, hour: 12 };
    d.tick(0, room, lunch);
    expect(d.tick(3300, room, lunch)?.directions.get(whale.id)?.cue?.name).toBe("Bubbles");
    expect(d.tick(4080, room, { ...lunch, blocked: true })).toBeUndefined();
    expect(d.active).toBe(false);
    const alone = new Day();
    alone.tick(0, [dragon], settings);
    alone.tick(3400, [dragon], settings);
    alone.tick(5500, [dragon, cat], settings);
    alone.tick(9900, [dragon, cat], settings);
    const hello = alone.tick(12800, [dragon, cat], settings);
    expect(hello?.action).toBe("hello");
    expect(hello?.directions.size).toBe(2);
    expect(alone.tick(13200, [dragon], settings)).toBeUndefined();
    expect(alone.tick(13300, [dragon], { ...settings, manual: dragon.id })?.directions.size).toBe(
      1,
    );
  });
  it("separates screens and distant pets, solo mode works with several copies and no social permission", () => {
    for (const [social, people] of [
      [true, [dragon, { ...cat, screen: 1 }, { ...whale, x: 1380 }]],
      [false, [cat, { ...cat, id: "cat-2" }]],
    ] as const) {
      const d = new Day();
      let count = 0;
      for (let t = 0; t <= 180_000; t += 550) {
        const scene = d.tick(t, [...people], { social, hour: 1 });
        if (!scene) continue;
        count++;
        expect(scene.directions.size).toBe(1);
      }
      expect(count).toBeGreaterThan(45);
    }
  });
  it("has finite bounded geometry for every cue, and no delayed object after a cut", () => {
    for (const action of Object.keys(duration) as Act[]) {
      let actors = [cat];
      if (action === "constellation" || action === "round") actors = trio;
      else if (action === "tag") actors = [cat, dragon];
      else if (action === "snack") actors = [whale];
      else if (action === "catchBubble") actors = [whale, cat];
      else if (action === "echoBubble") actors = [cat, whale];
      else if (action === "shareRice") actors = [whale, dragon];
      else if (action === "littleCloud") actors = [cat, dragon];
      else if (action === "letter" || action === "hello" || action === "copy")
        actors = [dragon, cat];
      for (let t = 0; t < duration[action]; t += 0.125) {
        const s = perform(action, actors, t);
        expect(s?.title).toBeTruthy();
        for (const [id, d] of s?.directions ?? []) {
          expect(actors.map((a) => a.id)).toContain(id);
          expect(d.status).toBeTruthy();
          expect(Math.abs(d.faceX)).toBeLessThanOrEqual(1.001);
          expect(Math.abs(d.faceY)).toBeLessThanOrEqual(1.001);
          if (d.cue) expect(d.cue.progress).toBeLessThanOrEqual(1);
        }
        for (const v of s?.props ?? []) {
          expect([v.x, v.y, v.r, v.opacity, v.angle, v.time].every(Number.isFinite)).toBe(true);
          expect(v.y - v.r).toBeGreaterThan(0);
        }
      }
      expect(perform(action, actors, duration[action])).toBeUndefined();
    }
  });
  it("avoids faces both in the shallow gallery and in open desktop space", () => {
    for (const top of [0, 275]) {
      const people = trio.map((p) => ({ ...p, top }));
      for (let t = 0; t < 10.8; t += 0.033) {
        const shots = perform("constellation", people, t)?.props.filter(
          (v) => v.type === "bubble" || v.type === "star",
        );
        for (const obj of shots ?? [])
          for (const actor of people) {
            const gap = Math.hypot(obj.x - actor.x, obj.y - (actor.y - actor.height * 0.85));
            expect(gap, `${top} ${t.toFixed(2)} ${actor.id}`).toBeGreaterThan(
              actor.height * 0.069 + obj.r * 0.94,
            );
          }
      }
    }
  });
  it("lets the user interrupt the ambient phase to play and pins a pet through the following break", () => {
    const life = new Life(1440, 870, [], true);
    const residents = providers.map((p) => newPreview(p));
    life.sync(residents, defaults);
    const together = () => life.frame.pets.map((p) => p.position.x);
    const first = together();
    const tick = (n: number) => {
      for (let i = 0; i < n; i++) life.step();
    };
    tick(812);
    expect(life.frame.pets.every((p) => !p.social)).toBe(true);
    for (const [i, x] of together().entries()) expect(Math.abs(x - first[i])).toBeLessThan(22);
    const anchor = { x: 325, y: 317 };
    const id = residents[2].id;
    life.movePet(residents[2], anchor);
    life.finishMove(id, true);
    const saved = life.pinned(id);
    expect(saved?.x).toBeCloseTo(anchor.x, 0);
    expect(saved?.y).toBeCloseTo(anchor.y, 0);
    life.setPerforming(true);
    tick(650);
    expect(life.pinned(id)).toEqual(saved);
    life.setPerforming(false);
    expect(life.play("tag")).toBe(true);
    tick(150);
    expect(life.frame.pets[0].social?.kind).toBe("chase");
    tick(700);
    expect(life.pinned(id)).toEqual(saved);
    expect(life.roaming).toBe(false);
    expect(life.play("dance")).toBe(true);
    life.sync(residents, { ...life.options, quiet: true });
    tick(12);
    expect(life.frame.pets.every((p) => !p.social)).toBe(true);
  });
});
