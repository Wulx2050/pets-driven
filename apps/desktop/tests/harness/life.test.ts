import { describe, expect, it } from "vitest";
import { gazeCell, Life } from "@/harness/life";
import { defaults, newPreview } from "@/harness/model";

const tick = (life: Life, n: number) => {
  for (let i = 0; i < n; i++) life.step();
};
function pair() {
  const life = new Life(1440, 870);
  const same = [newPreview("codex", 1), newPreview("codex", 2)];
  life.sync(same, defaults);
  tick(life, 100);
  return { life, same };
}
describe("live harness host", () => {
  it("routes events by unique pet even with identical avatars", () => {
    const { life, same } = pair();
    same[0].phase = "thinking";
    same[1].phase = "waiting";
    life.sync(same, defaults);
    tick(life, 32);
    expect(life.frame.pets.map((p) => p.agentTask?.status)).toEqual(["working", "waiting"]);
    const before = life.world.getComponent(same[0].id, "AgentTaskState")?.since;
    same[0].phase = "tool";
    life.sync([...same, newPreview("deepseek")], defaults);
    tick(life, 10);
    expect(life.world.getComponent(same[0].id, "AgentTaskState")?.since).toBe(before);
    expect(life.frame.pets[1].agentTask?.status).toBe("waiting");
    life.sync(same.slice(0, 1), defaults);
    tick(life, 5);
    expect(life.frame.pets.map((p) => p.id)).toEqual(["codex-1"]);
  });
  it("chases, exchanges roles and yields to a waiting task", () => {
    const { life, same } = pair();
    expect(life.play("tag")).toBe(true);
    const chasers = new Set<boolean>();
    for (let i = 0; i < 480; i++) {
      life.step();
      const info = life.chaseInfo("codex-1");
      if (info) chasers.add(info.chaser);
    }
    expect(chasers.size).toBe(2);
    same[1].phase = "waiting";
    life.sync(same, defaults);
    tick(life, 45);
    expect(life.frame.pets[1].social).toBeFalsy();
    expect(life.play("dance")).toBe(false);
  });
  it("retains physical props and autonomous play", () => {
    const { life } = pair();
    tick(life, 242);
    expect(life.frame.pets[0].social?.kind).toBe("chase");
    expect(life.play("ball")).toBe(true);
    const before = life.frame.props?.[0].position.x;
    tick(life, 35);
    expect(life.frame.props?.[0].position.x).not.toBe(before);
    life.play("clear");
    expect(life.frame.props?.length ?? 0).toBe(0);
    life.sync(life.pets, { ...defaults, socials: false });
    tick(life, 60);
    expect(life.frame.pets[0].social).toBeFalsy();
  });
  it("can replace a whole roster during a chase without stale references", () => {
    const { life } = pair();
    expect(life.play("tag")).toBe(true);
    tick(life, 100);
    life.sync([], defaults);
    const next = [newPreview("deepseek", 3), newPreview("antigravity", 4)];
    life.sync(next, defaults);
    tick(life, 80);
    expect(life.frame.pets.map((p) => p.id)).toEqual(next.map((p) => p.id));
    expect(life.play("dance")).toBe(true);
    tick(life, 40);
    life.sync(next.slice(1), defaults);
    tick(life, 60);
    expect(life.frame.pets[0].social).toBeFalsy();
  });
  it("releases a drag when its conversation or toy disappears before pointerup", () => {
    const { life, same } = pair();
    const id = same[0].id;
    life.pointer("pointer.down", 1, 1300, 780, id);
    life.pointer("pointer.move", 1, 1280, 765, id);
    tick(life, 1);
    expect(life.world.getComponent("user-interaction", "DragInteraction")?.entityId).toBe(id);
    life.sync(same.slice(1), defaults);
    life.pointer("pointer.move", 1, 1240, 745, id);
    life.pointer("pointer.up", 1, 1080, 720, id);
    tick(life, 4);
    expect(life.world.getComponent("user-interaction", "DragInteraction")).toBeFalsy();
    expect(life.frame.pets.map((p) => p.id)).toEqual([same[1].id]);
    life.play("ball");
    const ball = life.world.propIds()[0];
    life.pointer("pointer.down", 2, 690, 369, ball);
    life.pointer("pointer.move", 2, 710, 340, ball);
    tick(life, 1);
    expect(life.world.getComponent("user-interaction", "DragInteraction")?.entityId).toBe(ball);
    life.play("clear");
    life.pointer("pointer.up", 2, 750, 340, ball);
    tick(life, 4);
    expect(life.world.getComponent("user-interaction", "DragInteraction")).toBeFalsy();
  });
  it("maps the 16 clockwise look cells from north", () => {
    expect(gazeCell(0, -1)).toEqual({ rowIndex: 9, frameIndex: 0 });
    expect(gazeCell(1, 0)).toEqual({ rowIndex: 9, frameIndex: 4 });
    expect(gazeCell(0, 1)).toEqual({ rowIndex: 10, frameIndex: 0 });
    expect(gazeCell(-1, 0)).toEqual({ rowIndex: 10, frameIndex: 4 });
  });
});
