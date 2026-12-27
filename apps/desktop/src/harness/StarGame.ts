import { type Actor, element } from "./actor";
import { clamp, type Life } from "./life";
import { isActive, isAttention } from "./model";
import { closest } from "./placement";
import { flight, type Launch, type Partner, type Pass, starPainter } from "./relay";

function distance(a: Actor, b: Actor) {
  return Math.hypot(
    a.center - b.center,
    a.bottom - a.lastHeight * 0.5 - b.bottom + b.lastHeight * 0.5,
  );
}

// The desktop overlay spans every display. Only the moving star needs a
// drawing surface. A bounded texture follows it, leaving pointer hits alone.
export class StarGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly paint: ReturnType<typeof starPainter>;
  private team: Actor[] = [];
  private at = 0;
  private next = 36000;
  private round = 0;
  private manual = false;
  private current?: Pass;
  private launch?: Launch;
  private running?: Life;
  constructor(field: HTMLElement) {
    const canvas = element(field, "canvas", "room-star");
    this.canvas = canvas;
    this.paint = starPainter(canvas);
  }
  get active() {
    return this.team.length > 0;
  }
  stop() {
    this.running?.setPassing(false);
    this.running = undefined;
    this.team = [];
    this.current = undefined;
    this.launch = undefined;
    this.canvas.hidden = true;
  }
  start(
    life: Life,
    actors: Map<string, Actor>,
    how: "manual" | "near" | "auto",
    lead?: Actor,
    launch?: Launch,
  ) {
    if (!life.options.motion || !life.options.pets) return;
    if (how !== "manual" && (!life.options.socials || life.options.quiet)) return;
    const available = Array.from(actors.values()).filter(
      (a) =>
        a.ready &&
        a.lastHeight &&
        (how === "manual" ||
          (!isAttention(a.data.phase) &&
            !isActive(a.data.phase) &&
            (how === "near" || !life.world.getComponent(a.data.id, "SocialSessionMember")))),
    );
    const first = lead ?? available[this.round % available.length];
    if (!first || !available.includes(first)) return;
    const rest = life.options.socials
      ? available.filter((a) => a !== first).sort((a, b) => distance(a, first) - distance(b, first))
      : [];
    if (how === "near" && (!rest.length || distance(first, rest[0]) > first.lastHeight * 1.04))
      return;
    if (how === "auto" && !rest.length) return;
    const second = rest[0];
    const third =
      rest
        .slice(1)
        .find(
          (a) =>
            a.data.provider !== first.data.provider && a.data.provider !== second?.data.provider,
        ) ?? rest[1];
    this.team = [first];
    if (second) this.team.push(second);
    if (how !== "near" && third) this.team.push(third);
    this.manual = how === "manual";
    this.launch = launch;
    this.running = life;
    life.setPassing(true);
    this.at = life.now;
    this.round++;
    this.next = life.now + 45000 + (this.round % 4) * 6700;
    this.canvas.dataset.partners = this.team.map((a) => a.data.id).join(" ");
  }
  forActor(a: Actor) {
    return this.team.includes(a) ? this.current : undefined;
  }
  tick(life: Life, actors: Map<string, Actor>, interacting: boolean) {
    if (!this.team.length && life.now >= this.next) {
      this.next = life.now + 18000;
      if (!interacting) this.start(life, actors, "auto");
    }
    if (!this.team.length) return;
    if (
      !life.options.motion ||
      !life.options.pets ||
      (!life.options.socials && this.team.length > 1) ||
      this.team.some(
        (a) =>
          actors.get(a.data.id) !== a ||
          (!this.manual && (isAttention(a.data.phase) || isActive(a.data.phase))),
      )
    ) {
      this.stop();
      return;
    }
    const partners: Partner[] = this.team.map((a) => ({
      id: a.data.id,
      provider: a.data.provider,
      x: a.center,
      y: a.bottom,
      height: a.lastHeight,
      top: life.areas[closest(life.areas, { x: a.center, y: a.bottom - a.lastHeight * 0.5 })].y,
    }));
    const pass = flight(partners, life.now - this.at, this.launch);
    if (!pass) {
      this.stop();
      return;
    }
    this.current = pass;
    this.paint(pass, clamp(life.options.size / 200, 0.76, 1.26));
  }
}
