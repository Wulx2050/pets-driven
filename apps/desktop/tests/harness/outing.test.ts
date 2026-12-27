import { describe, expect, it } from "vitest";
import { Movement } from "@/harness/body/movement";
import { palmPoint } from "@/harness/body/stride";
import { providers } from "@/harness/model";
import { Day } from "@/harness/routines/day";
import { motionsFor } from "@/harness/routines/moments";
import { arrange } from "@/harness/routines/player";
import { type Act, duration, type Friend, perform } from "@/harness/routines/score";
import { players, reserve } from "@/harness/routines/space";

function room(xs = [0.34, 1.17, 2.08], width = 6.2, height = 200): Friend[] {
  const area = { x: 1600, y: 205, width: width * height, height: 4 * height };
  return xs.map((x, i) => ({
    area,
    screen: 1,
    top: area.y,
    provider: providers[i],
    id: providers[i],
    x: area.x + x * height,
    y: area.y + (i === 0 ? 2 : 3.7) * height,
    height,
  }));
}
const idle = { social: true, hour: 15 };

describe("a free desktop without props or mouse input", () => {
  it("takes real steps, changes who is chasing, sits down, sleeps and returns to the original places", () => {
    const cast = room();
    const members = structuredClone(cast);
    const logged: Act[] = [];
    const day = new Day((action) => logged.push(action));
    const visited = cast.map(() => new Set<string>()),
      distance = cast.map(() => 0);
    let longest = 0,
      together = 0;
    for (let ms = 0; ms < 27_000; ms += 40) {
      const scene = day.tick(ms, members, idle);
      if (!scene) continue;
      if (scene.action !== "round" || scene.props.length)
        throw new Error("expected an unadorned relay");
      for (const [i, p] of members.entries()) {
        const { body, position } = scene.directions.get(p.id) ?? {};
        if (!position) throw new Error("missing mark");
        distance[i] += Math.hypot(p.x - position.x, p.y - position.y) / p.height;
        if (body) visited[i].add(`${body.clip}-${body.frame}`);
        Object.assign(p, position);
      }
      const asleep = Array.from(scene.directions.values()).every(
        (d) => d.body?.clip === "rest" && d.body.frame === 5,
      );
      together = asleep ? together + 40 : 0;
      longest = Math.max(longest, together);
    }
    expect(logged).toEqual(["round"]);
    for (const [i, p] of members.entries()) {
      expect(distance[i]).toBeGreaterThan(2.5);
      expect(p.x).toBeCloseTo(cast[i].x);
      expect(p.y).toBeCloseTo(cast[i].y);
      expect([...visited[i]]).toEqual(
        expect.arrayContaining([
          "play-1",
          "play-2",
          "run-0",
          "run-4",
          "rest-0",
          "rest-2",
          "rest-3",
          "rest-4",
          "rest-5",
        ]),
      );
    }
    expect(longest).toBeGreaterThanOrEqual(1800);
  });
  it("lets every character live alone, naturally tire after a dash and take a real nap", () => {
    for (const p of room()) {
      const actions: Act[] = [];
      const day = new Day((key) => actions.push(key));
      const poses = new Set<string>();
      for (let t = 0; t < 300000; t += 40) {
        const scene = day.tick(t, [p], idle);
        const cel = scene?.directions.get(p.id)?.body;
        if (cel) poses.add(`${cel.clip}-${cel.frame}`);
      }
      expect(actions[0]).toBe("stroll");
      expect(actions).toContain("dash");
      expect(actions[actions.indexOf("dash") + 1]).toBe("nap");
      expect([...poses]).toEqual(expect.arrayContaining(["walk-0", "run-0", "rest-2", "rest-5"]));
    }
  });
  it("walks over to keep a sleeping friend company, with no prop required for either pose", () => {
    const [dragon, cat] = room([0.5, 3.15]);
    const pair = [cat, dragon];
    const move = perform("littleCloud", pair, 1);
    expect(move?.directions.get(dragon.id)?.body?.clip).toBe("walk");
    const together = perform("littleCloud", pair, 7.6);
    expect(together?.directions.get(dragon.id)?.body).toMatchObject({ clip: "rest", frame: 2 });
    expect(together?.directions.get(cat.id)?.body).toMatchObject({ clip: "rest", frame: 5 });
    const guest = perform("tag", pair, 13.4);
    const seats = [...(guest?.directions.values() ?? [])].map((d) => d.body?.frame);
    expect(seats).toEqual([2, 2]);
  });
  it("shows a complete gait cycle in the gallery at either zoom, even on a short canvas", () => {
    for (const actor of providers) {
      for (const sample of motionsFor(actor)) {
        if (!("action" in sample) || !["stroll", "dash"].includes(sample.action)) continue;
        const key = sample.action === "dash" ? "run" : "walk";
        for (const [w, h] of [
          [400, 370],
          [610, 416],
          [1200, 620],
        ])
          for (const close of [false, true]) {
            const cast = arrange(sample, w, h, close),
              seen = new Set<number>();
            const poses = [];
            for (let ms = 0; ms < 2700; ms += 1000 / 30) {
              const d = perform(sample.action, cast, ms * 0.001)?.directions.get("0");
              if (d?.body?.clip === key && d.position) {
                seen.add(d.body.frame);
                poses.push(d.position.x);
              }
            }
            expect(seen.size).toBe(8);
            expect(Math.min(...poses)).toBeGreaterThan(0.55 * cast[0].height);
            expect(Math.max(...poses)).toBeLessThan(w - 0.55 * cast[0].height);
          }
      }
    }
  });
  it("puts the actual hands together on both sides for every tag, including the third runner", () => {
    for (const xs of [
      [1, 2],
      [4, 2],
      [1, 2, 3],
      [3, 2, 1],
      [2, 3, 1],
      [3, 1, 2],
    ]) {
      const members = room(xs);
      members[1].height *= 0.972;
      const action = xs.length === 3 ? "round" : "tag";
      for (const t of xs.length === 3 ? [3.37, 6, 6.88, 9.55] : [3.37, 6, 8.8]) {
        const scene = perform(action, members, t);
        const hands = members.flatMap((p) => {
          const d = scene?.directions.get(p.id);
          if (d?.body?.clip !== "play" || d.body.frame !== 1 || !d.position) return [];
          const local = palmPoint(p.provider, d.body.facing, p.height);
          return [{ x: d.position.x + local.x, y: d.position.y + local.y }];
        });
        expect(hands).toHaveLength(2);
        expect(hands[0].x).toBeCloseTo(hands[1].x);
        expect(hands[0].y).toBeCloseTo(hands[1].y);
      }
    }
  });
  it("leaves space for a busy window and an imported pet and never recruits across screens", () => {
    const [a, b, c] = room([0.5, 2, 4]);
    expect(reserve([a, c], [a, b, c], 2.59)).toBeUndefined();
    const cast = players(c, [b], [{ ...a, wide: true, y: b.y }, b, c], true);
    expect(cast?.[0].area?.x).toBeCloseTo(a.x + 0.48 * a.height);
    expect(reserve([c], [a, b, c, { ...c, id: "blocker", x: c.x + 90 }], 2.59)).toBeUndefined();
    const alone = [a, { ...c, screen: 0 }];
    const day = new Day();
    expect(day.tick(0, alone, { ...idle, manual: a.id, request: "tag" })).toBeUndefined();
    expect(day.tick(5, [a, c], { ...idle, manual: a.id, request: "tag" })?.action).toBe("tag");
    expect(day.tick(120, [a, c], { ...idle, social: false })).toBeUndefined();
    day.tick(130, [a, c], { ...idle, manual: a.id, request: "tag" });
    expect(day.tick(700, alone, idle)).toBeUndefined();
    expect(day.active).toBe(false);
  });
  it("interrupts immediately, lets a drag win and wakes up via the arms and knees", () => {
    const [a] = room();
    const day = new Day();
    const solo = [a];
    day.tick(0, solo, { ...idle, manual: a.id, request: "nap" });
    const pose = day.tick(5800, solo, idle)?.directions.get(a.id);
    expect(pose?.body?.frame).toBe(5);
    expect(day.tick(5810, solo, { ...idle, blocked: true })).toBeUndefined();
    const move = new Movement();
    const home = { x: 2410, y: 460 };
    const play = (t: number, held = false) =>
      move.visit(a.provider, a.height, home, t, undefined, held, held);
    if (!pose?.position) throw new Error("no bed");
    move.visit(
      a.provider,
      a.height,
      home,
      5800,
      { position: pose.position, body: pose.body },
      false,
      false,
    );
    expect(play(5840, true)?.position).toEqual(home);
    expect([5900, 6310, 6550, 6710].map((t) => play(t)?.body?.frame)).toEqual([4, 3, 1, 0]);
    expect(play(7550)).toBeUndefined();
    expect(move.resting).toBe(false);
  });
  it("keeps silhouettes ordered while entering, making room and heading home on narrow and wide displays", () => {
    const layouts = [
      [3.43, 0.35, 1.16, 2.02],
      [3.5, 1.5, 2.27, 3.1],
      [4.8, 0.6, 2.35, 4.33],
      [6.2, 0.34, 1.2, 2.05],
      [7.2, 5.11, 5.95, 6.86],
      [8, 1, 2.75, 5.47],
      [2.59, 0.43, 1.35],
      [4.8, 3.63, 4.42],
      [7.2, 1.01, 4.78],
    ];
    let closest = { gap: Infinity, time: 0, layout: "" };
    for (const [w, ...xs] of layouts)
      for (const reverse of [false, true]) {
        const members = room(reverse ? xs.slice().reverse() : xs, w);
        const action = xs.length === 3 ? "round" : "tag";
        for (let i = 0; i < duration[action] * 50; i++) {
          const scene = perform(action, members, i / 50);
          const xs = members.map((p) => scene?.directions.get(p.id)?.position?.x ?? NaN);
          if (reverse) xs.reverse();
          for (let k = 1; k < xs.length; k++) {
            const gap = (xs[k] - xs[k - 1]) / members[0].height;
            if (gap < closest.gap) closest = { gap, time: i / 50, layout: `${w} ${reverse}` };
          }
        }
      }
    expect(closest.gap, JSON.stringify(closest)).toBeGreaterThanOrEqual(0.57);
  });
});
