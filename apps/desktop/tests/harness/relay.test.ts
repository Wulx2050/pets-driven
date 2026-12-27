import { describe, expect, it } from "vitest";
import { onProp, Stroke } from "@/harness/gestures";
import { Life } from "@/harness/life";
import { defaults, newPreview, providers } from "@/harness/model";
import { arrivalMs, beatMs, flight, type Partner, palm, sparkleMs } from "@/harness/relay";

const team: Partner[] = providers.map((k, i) => ({
  id: k,
  provider: k,
  x: 100 + 350 * i,
  y: i === 1 ? 274 : 501,
  height: 182,
}));
describe("shared star", () => {
  it("joins the existing round at the invited hand including same-role slots and sprites", () => {
    const guest = { ...team[1], id: "petdex", provider: null };
    const twin = { ...team[0], id: "codex#2", x: 704 };
    for (const actors of [[twin, team[0], team[2]], [team[2]], [guest, team[2]]]) {
      const start = { x: 428.75, y: 312.5, provider: team[0].provider!, top: 70 };
      expect(flight(actors, 0, start)?.star).toEqual({ x: start.x, y: start.y });
      expect(flight(actors, 0, start)?.to).toBe(actors[0].id);
      const finish = flight(actors, arrivalMs - 0.001, start);
      const hand = palm(actors[0]);
      expect(finish?.star.x).toBeCloseTo(hand.x, 2);
      expect(finish?.star.y).toBeCloseTo(hand.y, 2);
      expect(flight(actors, arrivalMs, start)).toEqual(flight(actors, 0));
      expect(flight(actors, arrivalMs + beatMs, start)).toEqual(flight(actors, beatMs));
      expect(flight(actors, arrivalMs + actors.length * beatMs + sparkleMs, start)).toBeUndefined();
    }
  });
  it("lets a user finish a pass when the automatic meeting comes due", () => {
    const life = new Life(1120, 740);
    const party = providers.map((k) => newPreview(k));
    life.sync(party, defaults);
    for (let i = 0; i < 275; i++) life.step();
    life.setPassing(true);
    for (let i = 0; i < 235; i++) {
      if (i === 68) life.sync(party, defaults);
      life.step();
    }
    expect(life.frame.pets.some((p) => p.social)).toBe(false);
    life.setPassing(false);
    expect(life.play("tag")).toBe(true);
  });
  it("returns to the original hand when sides or height change", () => {
    for (const actors of [team, [...team].reverse(), [team[2], team[0]]]) {
      for (const [i, a] of actors.entries()) {
        const now = i * beatMs;
        const start = flight(actors, now);
        expect(start?.from).toBe(a.id);
        expect(start?.star).toEqual(palm(a));
        expect(start?.star.x).toBeGreaterThan(a.x);
        const arrival = flight(actors, now + beatMs - 0.001);
        const next = flight(actors, now + beatMs);
        expect(arrival?.star.x).toBeCloseTo(next?.star.x ?? 0, 1);
        expect(arrival?.star.y).toBeCloseTo(next?.star.y ?? 0, 1);
      }
      expect(flight(actors, actors.length * beatMs)?.closing).toBe(true);
      expect(flight(actors, actors.length * beatMs + sparkleMs)).toBeUndefined();
    }
  });
  it("loops back alone and lets a sprite join without assuming its hand position", () => {
    expect(flight([], 100)).toBeUndefined();
    expect(flight([team[1]], 700)?.star.x).not.toEqual(palm(team[1]).x);
    const guest = { ...team[0], provider: null, id: "visitor" };
    expect(flight([team[1], guest], beatMs)?.star.x).toEqual(guest.x);
    expect(onProp("codex", { x: 0.215, y: -0.836 })).toBe(true);
    expect(onProp("antigravity", { x: 0, y: -0.72 })).toBe(false);
  });
  it("responds to a deliberate stroke, not a single pass or a tiny shake", () => {
    const stroke = new Stroke();
    const moves = [-0.05, 0.045, 0.046, 0.038, -0.05, 0.05, -0.04, 0.05];
    expect(moves.map((x, i) => stroke.move(x, 100 * i))).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
  });
  it("keeps a task and hand placement while calming social play", () => {
    const life = new Life(1120, 740);
    const party = providers.map((k) => newPreview(k));
    life.sync(party, defaults);
    life.play("ball");
    const positions = { [party[1].id]: { screen: 0, x: 2500, y: 3600 } };
    const opts = { ...defaults, positions, quiet: true };
    party[2].phase = "waiting";
    life.sync(party, opts);
    const point = life.pinned(party[1].id);
    for (let i = 0; i < 440; i++) life.step();
    expect(life.frame.props?.length ?? 0).toBe(0);
    expect(life.frame.pets.some((p) => p.social)).toBe(false);
    expect(life.frame.pets[2].agentTask?.status).toBe("waiting");
    life.sync(party, { ...opts, quiet: false });
    expect(life.pinned(party[1].id)).toEqual(point);
    expect(life.options.socials).toBe(true);
  });
});
