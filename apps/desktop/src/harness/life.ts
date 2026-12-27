import type { PersonalityComponent } from "@pets-driven/pet-engine/core/components";
import {
  createAdoptedPetsScenario,
  deriveAdoptedPetLocomotion,
} from "@pets-driven/pet-engine/core/scenario-fixtures";
import type { WorldSnapshot } from "@pets-driven/pet-engine/core/world-snapshot";
import type { PointerWorldEvent } from "@pets-driven/pet-engine/features/events/world-event";
import type { Anchor, WorkArea } from "./model";
import {
  defaults,
  isActive,
  isAttention,
  labelOf,
  type Options,
  type Phase,
  type Play,
  type Resident,
} from "./model";
import { placeAnchor, saveAnchor } from "./placement";

const traits = {
  codex: [0.73, 0.94, 0.53, 0.86, 0.23],
  antigravity: [0.95, 0.45, 0.92, 0.88, 0.33],
  deepseek: [0.82, 0.52, 0.64, 0.83, 0.55],
  guest: [0.7, 0.58, 0.76, 0.82, 0.4],
} as const;
function personality(p: Resident): PersonalityComponent {
  const [openness, conscientiousness, extraversion, agreeableness, neuroticism] =
    traits[p.provider ?? "guest"];
  return {
    type: "Personality",
    openness,
    conscientiousness,
    extraversion,
    agreeableness,
    neuroticism,
  };
}

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export const stepMs = 1000 / 60;
export const heightFor = (p: Resident, size: number) => (p.pack ? size * 0.72 : size);
export const bodySize = (p: Resident, size: number) => ({
  height: Math.round(heightFor(p, size) * 0.95),
  width: Math.round(size * (p.pack ? 0.47 : 0.566)),
});

export function gazeCell(dx: number, dy: number) {
  const index = (Math.round((Math.atan2(dx, -dy) * 8) / Math.PI) + 16) % 16;
  return { rowIndex: 9 + Math.floor(index / 8), frameIndex: index % 8 };
}

export class Life {
  readonly scenario: ReturnType<typeof createAdoptedPetsScenario>;
  pets: Resident[] = [];
  options: Options = defaults;
  readonly lastPhases = new Map<string, Phase>();
  private nextMeet = 5200;
  private passing = false;
  private performing = false;
  private roamUntil = 0;
  private places = new Map<string, { x: number; offset: number; speed: number }>();
  get roaming() {
    return this.daily && this.roamUntil > this.now;
  }
  walkSpeed(id: string) {
    return this.places.get(id)?.speed ?? 0;
  }
  private roam(ms: number) {
    if (!this.daily) return;
    this.roamUntil = this.now + ms;
    for (const pet of this.pets) this.socialPermit(pet.id);
    this.movement();
  }
  stopRoaming() {
    if (!this.daily) return;
    this.roamUntil = 0;
    this.world.cancelSocial();
    for (const pet of this.pets) this.socialPermit(pet.id);
    this.movement();
  }
  private socialPermit(id: string) {
    if (this.options.socials && !this.options.quiet && (!this.daily || this.roaming))
      this.world.setComponent(id, { type: "CanSocialize" });
    else this.world.removeComponent(id, "CanSocialize");
  }
  private settle() {
    const size = this.options.size;
    const pause =
      this.options.quiet || !this.options.motion || this.passing || this.performing || this.roaming;
    for (const [id, place] of this.places) {
      place.speed = 0;
      if (pause || this.anchors.has(id)) continue;
      const pos = this.world.getComponent(id, "Transform")?.position;
      if (!pos) continue;
      // A couple of slow, short steps, then a rest. Explicit play is the only
      // reason to cross the whole work area. A drag always outranks the spot.
      const age = (this.now + place.offset) % 36000;
      const cycle = Math.floor((this.now + place.offset) / 36000);
      const swing =
        age < 7500 || age > 20500
          ? 0
          : age < 9660
            ? (age - 7500) / 2160
            : age > 17700
              ? (20500 - age) / 2800
              : 1;
      const drift =
        size * 0.088 * (cycle % 2 === 0 ? 1 : -1) * (0.5 - 0.5 * Math.cos(Math.PI * swing));
      const x = clamp(
        place.x + drift,
        this.primary.x + size * 0.29,
        this.primary.x + this.primary.width - size * 0.29,
      );
      const dist = x - pos.x;
      const speed = clamp(dist * 0.1, -size * 0.011, size * 0.011);
      if (Math.abs(dist) < 0.04) continue;
      this.world.setPhysicsPosition(id, { x: pos.x + speed });
      this.world.setPhysicsVelocity(id, { x: 0 });
      place.speed = speed;
    }
  }
  // The ambient planner also works for fixed positions. Leave room for
  // walking encounters between its scenes instead of moving during a cue.
  setPerforming(active: boolean) {
    if (this.performing === active) return;
    this.performing = active;
    if (!active && this.nextMeet <= this.now) this.nextMeet = this.now + 3100;
    this.movement();
  }
  // A handoff occupies one round. The world keeps processing sessions and
  // props but does not initiate another activity until the turn has ended.
  setPassing(active: boolean) {
    if (active && this.roaming) this.stopRoaming();
    if (active) this.world.cancelSocial();
    this.passing = active;
    this.nextMeet = this.now + (this.daily ? 19300 : 12000);
    this.movement();
  }
  private movement() {
    this.world.setQuietMode(
      this.options.motion &&
        !this.options.quiet &&
        !this.passing &&
        !this.performing &&
        (!this.daily || this.roaming)
        ? "off"
        : "still",
    );
  }
  private cycle = 0;
  private propAge = 0;
  private anchors = new Map<string, { x: number; y: number }>();
  private grip?: { id: string; anchor: Anchor };
  readonly areas: WorkArea[];
  constructor(
    readonly width: number,
    readonly height: number,
    areas: WorkArea[] = [],
    private daily = false,
  ) {
    if (this.daily) this.nextMeet = 48000;
    this.areas = areas.length ? areas : [{ x: 0, y: 0, width, height }];
    this.scenario = createAdoptedPetsScenario([], {
      monitors: this.areas.map((area, i) => ({ ...area, id: String(i) })),
    });
  }
  get primary() {
    return this.areas[0];
  }
  gripped(id: string) {
    return this.grip?.id === id;
  }
  pinned(id: string) {
    return this.anchors.get(id);
  }
  private updatePosition(p: Resident, anchor?: Anchor) {
    if (!anchor) {
      this.anchors.delete(p.id);
      return;
    }
    const point = placeAnchor(this.areas, anchor, heightFor(p, this.options.size), !!p.pack);
    this.anchors.set(p.id, point);
    this.world.setPhysicsPosition(p.id, point);
    this.world.setPhysicsVelocity(p.id, { x: 0, y: 0 });
  }
  movePet(p: Resident, center: { x: number; y: number }) {
    const anchor = saveAnchor(this.areas, center, heightFor(p, this.options.size), !!p.pack);
    this.grip = { id: p.id, anchor };
    this.updatePosition(p, anchor);
    return anchor;
  }
  finishMove(id: string, commit: boolean) {
    if (this.grip?.id !== id) return;
    const anchor = this.grip.anchor;
    this.grip = undefined;
    const pet = this.pets.find((p) => p.id === id);
    if (!pet) return;
    if (!commit) {
      this.updatePosition(pet, this.options.positions[id]);
      return;
    }
    this.options = { ...this.options, positions: { ...this.options.positions, [id]: anchor } };
    return anchor;
  }

  get world() {
    return this.scenario.world;
  }
  get now() {
    return this.scenario.clock.now();
  }
  get frame(): WorldSnapshot {
    return this.world.snapshot();
  }

  sync(pets: Resident[], options: Options) {
    const before = this.options;
    this.options = options;
    const names = new Set(pets.map((p) => p.id));
    for (const old of this.pets) {
      if (!names.has(old.id)) {
        this.scenario.removePet(old.id);
        this.lastPhases.delete(old.id);
        this.places.delete(old.id);
        if (this.grip?.id === old.id) this.grip = undefined;
        this.anchors.delete(old.id);
      }
    }
    this.pets = pets;
    if (options.quiet || (before.socials && !options.socials) || (before.motion && !options.motion))
      this.world.cancelSocial();
    if (options.quiet && !before.quiet) this.clearProps();
    if (options.quiet || !options.motion) this.roamUntil = 0;
    if (!options.quiet && before.quiet) this.nextMeet = this.now + 18000;
    this.movement();
    for (const [i, p] of pets.entries()) {
      const body = bodySize(p, options.size);
      if (!this.world.getEntity(p.id)) {
        const { width, height, x: left, y: top } = this.primary;
        const step = Math.min(width / Math.max(1, pets.length), options.size * 0.86);
        const ideal = left + width - Math.min(width * 0.18, 135) - step * i;
        const occupied = this.frame.pets.map((q) => q.position.x);
        let x = clamp(ideal, left + body.width, left + width - body.width);
        if (occupied.some((k) => Math.abs(k - x) < body.width)) {
          const grid = Array.from(
            { length: Math.max(2, Math.floor(width / step)) },
            (_, j) => left + (j + 0.5) * step,
          );
          const free = grid.filter((slot) =>
            occupied.every((k) => Math.abs(slot - k) > body.width * 1.15),
          );
          if (free.length) x = free[free.length - 1];
        }
        if (this.daily) this.places.set(p.id, { x, offset: (i * 5531) % 36000, speed: 0 });
        this.scenario.addPet(
          { id: p.id, name: labelOf(p, pets), sourceId: p.id, personality: personality(p) },
          {
            position: { x, y: top + height - body.height / 2 - (options.motion ? 54 : 2) },
            bodySize: body,
          },
        );
      } else if (before.size !== options.size) {
        this.world.setBodySize(p.id, body);
        const { canWalk, canJump } = deriveAdoptedPetLocomotion(body, personality(p));
        this.world.setComponent(p.id, canWalk);
        this.world.setComponent(p.id, canJump);
      }
      if (this.daily && before.size !== options.size) {
        const spot = this.places.get(p.id);
        const area = this.primary;
        if (spot)
          spot.x =
            area.x +
            area.width -
            Math.min(area.width * 0.18, 135) -
            Math.min(area.width / Math.max(1, pets.length), options.size * 0.86) * i;
      }
      this.updatePosition(p, this.grip?.id === p.id ? this.grip.anchor : options.positions[p.id]);
      this.socialPermit(p.id);
      if (this.lastPhases.get(p.id) !== p.phase) {
        this.agent(p, this.lastPhases.get(p.id));
        this.lastPhases.set(p.id, p.phase);
      }
    }
    if (!pets.length) this.clearProps();
  }

  private agent(p: Resident, previous?: Phase) {
    const meta = { kind: "agent" as const, at: this.now, sourceId: p.id };
    switch (p.phase) {
      case "thinking":
      case "tool":
        if (!previous || !isActive(previous))
          this.world.pushEvent({ ...meta, type: "task.started" });
        if (p.phase === "tool")
          this.world.pushEvent({ ...meta, type: "tool.used", activity: "run" });
        break;
      case "waiting":
        this.world.pushEvent({ ...meta, type: "task.waiting" });
        break;
      case "failed":
        this.world.pushEvent({ ...meta, type: "task.failed" });
        break;
      case "done":
        this.world.pushEvent({ ...meta, type: "task.completed" });
        break;
      default:
        this.world.acknowledgeAttentionHold(p.id);
        this.world.removeComponent(p.id, "AgentTaskState");
        this.world.removeComponent(p.id, "TaskMovementHold");
        this.world.removeComponent(p.id, "AgentChannelState");
    }
  }

  chaseInfo(id: string) {
    const m = this.world.getComponent(id, "SocialSessionMember");
    if (!m) return;
    const s = this.world.getComponent(m.sessionId, "SocialSession");
    if (s?.kind === "chase" && s.phase === "play") {
      return { chaser: s.chaserId === id, swaps: s.chaseSwaps, catchAt: s.lastCatchAt };
    }
  }

  private free() {
    return this.pets.filter(
      (p) =>
        !isAttention(p.phase) &&
        p.phase !== "done" &&
        !this.world.getComponent(p.id, "TaskMovementHold"),
    );
  }

  private clearProps() {
    for (const id of this.world.propIds()) this.world.removeEntity(id);
    for (const item of this.frame.items ?? []) this.world.removeEntity(item.id);
  }

  play(mode: Play) {
    if (mode === "clear") {
      this.stopRoaming();
      this.clearProps();
      return true;
    }
    if (mode === "gather") this.stopRoaming();
    if (mode !== "gather") this.roam(mode === "ball" || mode === "treat" ? 17000 : 11300);
    if (mode === "ball") {
      const id = this.world.propIds()[0] ?? this.world.spawnProp("ball");
      if (!id) return false;
      this.world.setPhysicsPosition(id, {
        x: this.primary.x + this.primary.width * 0.48,
        y: this.primary.y + this.primary.height * 0.42,
      });
      this.world.setPhysicsVelocity(id, { x: this.cycle++ % 2 ? -5 : 5, y: -2 });
      this.propAge = this.now;
      return true;
    }
    if (mode === "treat") return this.world.dropRandomItem() !== null;
    const free = this.free().filter((p) => mode === "dance" || !this.pinned(p.id));
    if (mode === "gather") {
      const step = Math.min(this.primary.width / (free.length + 1), this.options.size * 0.74);
      for (const [i, pet] of free.entries()) {
        const body = bodySize(pet, this.options.size);
        const x = this.primary.x + this.primary.width / 2 + step * (i - (free.length - 1) * 0.5);
        const spot = this.places.get(pet.id);
        if (spot) spot.x = x;
        this.world.setPhysicsPosition(pet.id, {
          x,
          y: this.primary.y + this.primary.height - body.height * 0.5 - 25,
        });
        this.world.setPhysicsVelocity(pet.id, { x: 0, y: -3 });
      }
      return !!free.length;
    }
    this.nextMeet = this.now + 24_000;
    this.world.feedCursorPosition({ x: -2000, y: -2000 }, this.now);
    return this.world.requestSocial(
      free.slice(0, 6).map((p) => p.id),
      mode === "tag" ? "chase" : "dance",
    );
  }

  cursor(point: { x: number; y: number }) {
    // A passing pointer must not break up a group dance or a chase. Gaze
    // and explicit clicks still work while the shared activity owns motion.
    const nearPlay = this.pets.some((p) => {
      if (!this.world.getComponent(p.id, "SocialSessionMember")) return false;
      const pos = this.world.getComponent(p.id, "Transform")?.position;
      return (
        pos &&
        Math.abs(pos.x - point.x) < this.options.size &&
        Math.abs(pos.y - point.y) < this.options.size
      );
    });
    this.world.feedCursorPosition(nearPlay ? { x: -2000, y: -2000 } : point, this.now);
  }

  pointer(
    type: PointerWorldEvent["type"],
    pointerId: number,
    x: number,
    y: number,
    entityId?: string,
  ) {
    this.world.pushEvent({
      kind: "pointer",
      type,
      pointerId,
      button: 0,
      at: this.now,
      position: { x, y },
      entityId,
    });
  }

  step() {
    this.scenario.clock.advanceBy(stepMs);
    if (this.daily && this.roamUntil && this.now >= this.roamUntil) this.stopRoaming();
    this.world.step(stepMs);
    if (this.daily) this.settle();
    // Keep the physics target in sync with the visible body. Props and
    // other pets can still find the pinned pet, even high above the floor.
    for (const [id, point] of this.anchors) {
      this.world.setPhysicsPosition(id, point);
      this.world.setPhysicsVelocity(id, { x: 0, y: 0 });
    }
    if (this.now - this.propAge > 90_000 && this.world.propIds().length) this.clearProps();
    if (
      this.options.motion &&
      !this.passing &&
      !this.performing &&
      !this.options.quiet &&
      this.options.socials &&
      this.pets.length >= 2 &&
      this.now > this.nextMeet
    ) {
      const free = this.free().filter(
        (p) => !this.pinned(p.id) && !this.world.getComponent(p.id, "SocialSessionMember"),
      );
      if (free.length >= 2) {
        const a = free[this.cycle % free.length],
          b = free[(this.cycle + 1) % free.length];
        const kind = (["chase", "dance", "chat", "greet"] as const)[this.cycle % 4];
        this.roam(11800);
        if (this.world.requestSocial([a.id, b.id], kind)) this.cycle++;
      }
      this.nextMeet = this.now + (this.daily ? 56000 : 22_000) + (this.cycle % 4) * 4300;
    }
  }
}
