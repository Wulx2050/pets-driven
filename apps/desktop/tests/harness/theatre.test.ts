import { describe, expect, it } from "vitest";
import { drawing, sheets, track } from "@/harness/body/frames";
import { palmPoint } from "@/harness/body/stride";
import { providers } from "@/harness/model";
import { ensemble } from "@/harness/theatre/ensemble";
import {
  constellations,
  duration,
  type Mark,
  perform,
  releaseMs,
  releasePoint,
  starMap,
} from "@/harness/theatre/score";
import { conversation } from "@/harness/theatre/script";

describe.each(providers)("Window interlude with %s", (role) => {
  const constellation = constellations[role];
  it.each([
    [1446, 983],
    [669, 982],
    [509, 372],
    [312, 260],
  ])("releases the five stars at the open palm in %ix%i", (w, h) => {
    expect(constellation).toHaveLength(5);
    for (const toward of [-1, 1] as const) {
      const step = perform({ ...sample, act: "gift", count: 5, ms: releaseMs, toward }, w, h, 105);
      expect(step.pose.body).toMatchObject({ clip: "play", facing: toward, frame: 1 });
      const point = releasePoint(role, toward, step);
      const hand = palmPoint(role, toward, step.size);
      expect(point.x).toBe(step.cx + hand.x);
      expect(point.y).toBe(step.floor + hand.y);
      expect(point.x).toBeGreaterThan(18);
      expect(point.y).toBeGreaterThan(18);
      expect(point.x).toBeLessThan(w - 18);
      expect(point.y).toBeLessThan(h - 18);
      const wish: Mark = { ...sample, act: "wish", ms: 1400, toward, count: 5 };
      const held = perform(wish, w, h, 105);
      const locate = starMap(wish, w, h, held);
      for (const [x, y] of constellation) {
        const [u, v] = locate(x, y);
        expect((u * w - held.cx) * toward).toBeGreaterThan(held.size * 0.31);
        expect(u).toBeGreaterThan(0.04);
        expect(u).toBeLessThan(0.96);
        expect(v * h).toBeGreaterThan(31);
        expect(v * h).toBeLessThan(held.floor);
      }
    }
  });
  it("offers a story, a solo curtain call, a shared farewell and a response to the wish", () => {
    const story = conversation(role, "invite", false);
    expect(new Set(story.map((part) => part.words)).size).toBe(4);
    expect(story.at(-1)?.reply).toBe("再听一遍");
    const solo = conversation(role, "bow", false);
    const trio = conversation(role, "bow", true);
    expect(trio[0].words).not.toBe(solo[0].words);
    expect(conversation(role, "wish", false)).not.toEqual(solo);
    for (const beat of [...story, ...solo, ...trio]) {
      expect(beat.reply.length).toBeGreaterThan(0);
      expect(beat.words).not.toMatch(/[《》]/);
    }
  });

  const sample: Mark = { role, count: 0, ms: 0, motion: true, act: "dance", glance: [0, 0] };
  it.each([
    [1446, 983],
    [669, 982],
    [312, 260],
  ])("matches hands and passes the beat at %ix%i", (w, h) => {
    const at = (ms: number) => ensemble({ ...sample, act: "trio", ms }, w, h, 90);
    for (const time of [3120, 5710]) {
      const group = at(time);
      expect(new Set(group.map((d) => d.role)).size).toBe(3);
      expect(group[2].role).toBe(role);
      const pair = group.filter((d) => d.pose.body?.clip === "play" && d.pose.body.frame === 1);
      expect(pair).toHaveLength(2);
      const [one, two] = pair.map((d) => {
        const hand = palmPoint(d.role, d.pose.body?.facing ?? 1, d.size);
        return { x: d.cx + hand.x, y: d.floor + hand.y };
      });
      expect(one.x).toBeCloseTo(two.x, 5);
      expect(one.y).toBeCloseTo(two.y, 5);
    }
    const jumping = (ms: number) => at(ms).filter((d) => (d.pose.body?.lift ?? 0) > 0.025);
    expect([8050, 8550, 9050].map((t) => jumping(t)[0].role)).toEqual([
      at(8050)[0].role,
      role,
      at(9050)[1].role,
    ]);
    expect(jumping(12500)).toHaveLength(3);
    expect(at(15800).filter((d) => d.opacity > 0)).toHaveLength(1);
  });
  it.each([
    [1446, 983],
    [669, 982],
    [509, 372],
    [312, 260],
  ])("travels in both directions in a %ix%i pane", (w, h) => {
    const poses = new Set<string>();
    let left = w,
      right = 0;
    let lowest = h;
    const drawings = new Set<string>();
    for (let ms = 0; ms < duration; ms += 20) {
      const { cx, floor, size, pose } = perform({ ...sample, ms }, w, h, 92);
      const body = pose.body;
      left = Math.min(left, cx);
      right = Math.max(right, cx);
      if (body) {
        const key = track(body);
        drawings.add(key);
        const sheet = sheets[role][key];
        const frame = sheet.frames[drawing(role, body)];
        const top = floor - size * (frame.y / frame.unit + (body.lift ?? 0));
        lowest = Math.min(lowest, top);
        if (body.clip === "play") poses.add([body.frame, body.facing].join(":"));
      }
    }
    expect(left).toBeLessThan(w * 0.4);
    expect(right).toBeGreaterThan(w * 0.6);
    expect(lowest).toBeGreaterThan(0);
    expect(poses.size).toBe(6);
    for (const name of ["walk", "walk-right", "run", "run-right"]) expect(drawings).toContain(name);
  });
  it("keeps the model above the dialogue and observes the motion preference", () => {
    for (const act of ["invite", "bow", "wish"] as const) {
      const step = perform({ ...sample, act, ms: 1800 }, 509, 372, 92);
      expect(step.floor).toBeLessThan(280);
      expect(step.floor - step.size).toBeGreaterThan(0);
      const still = perform({ ...sample, act, motion: false }, 509, 372, 92);
      expect(still.pose.motion).toBe(false);
      expect(still.pose.body).toBeUndefined();
    }
  });
  it("answers each collected star and keeps a steady floor between clicks", () => {
    const first = perform({ ...sample, act: "stars", ms: 1400 }, 669, 982, 150);
    for (let count = 1; count < constellation.length; count++) {
      const answer = perform({ ...sample, act: "stars", ms: 120, count }, 669, 982, 150);
      expect(answer.pose.body?.clip).toBe("play");
      expect(answer.floor).toBe(first.floor);
      expect(answer.pose.body?.facing).toBe(constellation[count - 1][0] > 0.5 ? 1 : -1);
    }
  });
});
