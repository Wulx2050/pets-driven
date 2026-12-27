import { type Act, duration, type Friend, perform } from "./score";
import { type Occupant, players, reserve } from "./space";

interface Activity {
  kind: Act;
  cast: string[];
  began: number;
  origins: Friend[];
}
interface Memory {
  last: number;
  interests: number;
  lastSolo?: Act;
  previousFriend?: string;
  joins: number;
  effort: number;
}
type Occasion = { kind: Act; cast: Friend[]; score: number };
const distance = (a: Friend, b: Friend) => Math.hypot(a.x - b.x, a.y - b.y) / a.height;
const near = (a: Friend, b: Friend) =>
  a.id !== b.id && a.screen === b.screen && distance(a, b) < 3.45;

export type Invitation = "tag" | "stroll" | "dash" | "sit" | "nap";
export interface DayOptions {
  occupied?: Occupant[];
  social: boolean;
  hour: number;
  // Focus, dragging or a manual game always has precedence.
  blocked?: boolean;
  manual?: string;
  request?: Invitation;
}
// Decide once per scene, not once per actor or per frame. Only keep memories of
// visible slots. Dormant tabs and folded sessions never enter the day planner.
export class Day {
  // A promise is between these particular companions. If either is busy or
  // goes to another screen, the other one will not chase a replacement.
  private promise?: {
    kind: "echoBubble" | "shareRice";
    first: string;
    other: string;
    expires: number;
  };
  constructor(private completed?: (action: Act, members: Friend[]) => void) {}
  private finish(now: number, scene: Activity, people: Friend[], social: boolean) {
    const cast = scene.cast
      .map((id) => people.find((p) => p.id === id))
      .filter((p): p is Friend => !!p);
    const [a, b] = cast;
    if (!a || scene.cast.length !== cast.length) return;
    this.completed?.(scene.kind, scene.origins);
    for (const p of cast) {
      const memory = this.stats(p);
      if (scene.kind === "nap" || scene.kind === "round" || scene.kind === "littleCloud")
        memory.effort = 0;
      else if (scene.kind === "sit") memory.effort = Math.max(0, memory.effort - 1.25);
      else
        memory.effort +=
          scene.kind === "tag"
            ? 1.73
            : scene.kind === "dash"
              ? 1.88
              : scene.kind === "stroll"
                ? 1.45
                : 0.37;
    }
    if (!social) return;
    const expires = now + 95000;
    if (scene.kind === "catchBubble" && b?.provider === "antigravity") {
      this.promise = { kind: "echoBubble", first: b.id, other: a.id, expires };
    }
    if (scene.kind === "snack") {
      const friend = people
        .filter((p) => p.provider !== a.provider && near(a, p))
        .sort(
          (x, y) => this.stats(x).joins - this.stats(y).joins || distance(a, x) - distance(a, y),
        )[0];
      if (friend) this.promise = { kind: "shareRice", first: a.id, other: friend.id, expires };
    }
  }
  private memory = new Map<string, Memory>();
  private lastUsed = new Map<Act, number>();
  private welcomed = new Set<string>();
  private cameIn?: string;
  private turn = 0;
  private current?: Activity;
  private next?: number;
  private lastGroup = false;
  private groupTurns = 0;
  private previousHour = -1;
  private lastSeen = 0;
  private stats(p: Friend) {
    let got = this.memory.get(p.id);
    if (!got) {
      got = { last: -10, interests: 0, joins: 0, effort: 0 };
      this.memory.set(p.id, got);
    }
    return got;
  }
  get active() {
    return this.current !== undefined;
  }
  get cast() {
    return this.current?.cast;
  }
  stop(now: number, wait = 4100) {
    this.current = undefined;
    this.next = now + wait;
  }
  private solo(a: Friend, hour: number): Occasion {
    const memory = this.stats(a);
    const dietary = a.provider === "deepseek";
    const meal = dietary && [7, 8, 11, 12, 13, 17, 18, 19].includes(hour);
    const night = hour >= 22 || hour < 6;
    const sunrise = hour >= 6 && hour < 10;
    const picks: Act[] = [
      "hobby",
      ...(dietary ? ["snack" as const] : []),
      "stretch",
      "hobby",
      "reading",
      "nap",
    ];
    let kind = picks[memory.interests % picks.length];
    if (
      memory.interests > 0 &&
      (this.previousHour !== hour || memory.interests % picks.length === 1)
    ) {
      if (meal) kind = "snack";
      else if (night && !dietary) kind = "nap";
      else if (sunrise) kind = "stretch";
    }
    if (kind === memory.lastSolo) kind = kind === "hobby" ? "reading" : "hobby";
    // Rotate through individual habits even when one friend joins each game.
    const score =
      -(memory.interests * 12) -
      memory.last * 0.2 +
      (a.provider === "antigravity" ? 0.8 : a.provider === "deepseek" ? 0.5 : 0) +
      (meal ? 0.6 : 0);
    return { kind, cast: [a], score };
  }
  private exercise(people: Friend[], a: Friend, options: DayOptions): Occasion | undefined {
    if (!a.area) return;
    const occupied = options.occupied ?? people;
    const solo = (kind: Act): Occasion | undefined => {
      const need =
        kind === "sit"
          ? 0.9
          : kind === "dash"
            ? 2.28
            : kind === "stroll" && !options.manual
              ? 1.57
              : 1.13;
      const cast = reserve([a], occupied, need);
      if (cast) return { kind, cast, score: 0 };
    };
    if (options.request && options.request !== "tag") return solo(options.request);
    const memory = this.stats(a);
    if (!options.manual && !this.promise && memory.effort >= 2.4) return solo("nap") ?? solo("sit");
    const previous = Math.max(this.lastUsed.get("round") ?? -7, this.lastUsed.get("tag") ?? -7);
    if (
      options.social &&
      (options.request === "tag" || (!options.manual && this.turn - previous >= 5))
    ) {
      // Two or three playmates, confined to one work area. Prefer a new
      // partner on the next visit, and never recruit a busy window.
      const peers = people
        .filter(
          (p) =>
            p.area &&
            p.id !== a.id &&
            p.screen === a.screen &&
            (options.request === "tag" || distance(a, p) < 5.5),
        )
        .sort(
          (p, q) => this.stats(p).joins - this.stats(q).joins || distance(a, p) - distance(a, q),
        );
      const cast = players(
        a,
        peers,
        occupied,
        (this.lastUsed.get("round") ?? -1) <= (this.lastUsed.get("tag") ?? -1),
      );
      if (cast) return { kind: cast.length === 3 ? "round" : "tag", cast, score: 0 };
    }
    if (options.manual || this.promise) return;
    const walk = this.lastUsed.get("stroll") ?? -1;
    const run = this.lastUsed.get("dash") ?? -2;
    if (this.turn === 0) return solo("stroll") ?? solo("sit");
    if (this.turn - Math.max(walk, run, previous, 0) >= 3) {
      // A sprint is followed by a quieter spell. At night, keep the
      // exercise gentle even if there is room to run.
      if (walk > run && options.hour >= 6 && options.hour < 22) {
        const sprint = solo("dash");
        if (sprint) return sprint;
      }
      return solo("stroll") ?? solo("sit");
    }
  }
  private choose(people: Friend[], options: DayOptions): Occasion | undefined {
    const { social, manual, hour } = options;
    const night = hour >= 22 || hour < 6;
    const list = manual ? people.filter((p) => p.id === manual) : people;
    const solo = list.map((p) => this.solo(p, hour)).sort((a, b) => b.score - a.score)[0];
    const physical = this.exercise(people, solo.cast[0], options);
    if (physical || options.request) return physical;
    if (solo.kind === "nap" && solo.cast[0].area) {
      const space = reserve(solo.cast, options.occupied ?? people, 1.13);
      if (space) solo.cast = space;
      else solo.kind = "stretch";
    }
    if (!social || people.length < 2) return solo;
    const arrival = people.find((p) => p.id === this.cameIn);
    if (arrival && !manual) {
      const other = people.find((p) => near(p, arrival));
      if (other) return { kind: "hello", cast: [other, arrival], score: 0 };
    }
    if (!manual && (this.turn === 0 || this.lastGroup)) return solo;
    if (!manual && this.promise) {
      const { first, other, kind } = this.promise;
      const a = people.find((p) => p.id === first);
      const b = people.find((p) => p.id === other);
      if (a && b && near(a, b)) {
        this.promise = undefined;
        return { kind, cast: [a, b], score: 0 };
      }
    }
    if (manual && this.stats(list[0]).interests === 0) return solo;
    const choices: Occasion[] = [];
    function add(kind: Act, cast: Friend[], score: number) {
      choices.push({ kind, cast, score });
    }
    const connect = (a: Friend, b: Friend) => {
      const ma = this.stats(a),
        mb = this.stats(b);
      const lastPair = ma.previousFriend === b.id || mb.previousFriend === a.id;
      const tired = Math.max(0, 2 + ma.last - this.turn) + Math.max(0, 2 + mb.last - this.turn);
      return (
        (a.provider === b.provider ? 0 : 1.5) -
        distance(a, b) * 0.56 -
        (lastPair ? 1.4 : 0) -
        tired * 0.49 -
        (ma.joins + mb.joins) * 0.12
      );
    };
    for (const a of list) {
      // Bound the number of candidates per visible pet. The default room has
      // two neighbours. In a crowded room, consider a new partner before an old one.
      const around = people
        .filter((b) => near(a, b))
        .sort((x, y) => connect(a, y) - connect(a, x))
        .slice(0, 4);
      for (const b of around) {
        const score = connect(a, b);
        const pair = [a, b];
        if (a.provider === "deepseek")
          add("catchBubble", pair, score + (b.provider === "antigravity" ? 5.9 : 4.2));
        if (a.provider === "codex") add("letter", pair, score + 4.1);
        if (b.provider === "codex") {
          const company = a.area && b.area ? reserve(pair, options.occupied ?? people, 2.21) : pair;
          if (company)
            add(
              "littleCloud",
              company,
              score + (night ? 4.3 : 3.4) + Math.min(2, this.stats(a).effort),
            );
        }
        add("copy", pair, score + (b.provider === "antigravity" ? 3.82 : 3.1));
        add("hello", pair, score + 1.97);
        if (a.provider === "antigravity" && b.provider === "codex") {
          const third = around.find((q) => q.provider === "deepseek" && near(q, b));
          if (third)
            add("constellation", [a, b, third], score + (this.groupTurns % 5 === 0 ? 8.9 : 3.73));
        }
      }
    }
    if (!choices.length) return solo;
    for (const item of choices) {
      const last = this.lastUsed.get(item.kind);
      if (last !== undefined) item.score -= Math.max(0, 12 - this.turn + last) * 0.71;
    }
    const group = choices.sort((a, b) => b.score - a.score)[0];
    return manual && this.lastGroup ? solo : group;
  }
  tick(now: number, people: Friend[], options: DayOptions) {
    if (!options.social || options.blocked || (this.promise && now > this.promise.expires))
      this.promise = undefined;
    const interrupted = now - this.lastSeen > 2000;
    if (!people.length) {
      this.promise = undefined;
      this.stop(now, 3000);
      this.welcomed.clear();
      this.memory.clear();
      this.cameIn = undefined;
      return;
    }
    const ids = new Set(people.map((p) => p.id));
    if (options.manual && !ids.has(options.manual)) return;
    // Only introduce an arrival into a room that has had time to settle.
    if (this.welcomed.size && now - this.lastSeen < 2500 && this.turn > 0) {
      const arrival = people.find((p) => !this.welcomed.has(p.id));
      if (arrival) {
        this.cameIn = arrival.id;
        this.next = Math.min(this.next ?? Infinity, now + 2800);
      }
    }
    this.lastSeen = now;
    this.welcomed = ids;
    if (this.memory.size > ids.size + 6)
      for (const k of this.memory.keys()) if (!ids.has(k)) this.memory.delete(k);
    if (options.blocked) {
      this.stop(now);
      return;
    }
    if (options.manual) this.stop(now, 0);
    this.next ??= now + 3180;
    if (this.current) {
      const { kind, cast, began } = this.current;
      if (cast.some((id) => !ids.has(id)) || (!options.social && cast.length > 1) || began > now) {
        this.stop(now);
        return;
      }
      if (now - began >= duration[kind] * 1000) {
        if (!interrupted && now - began < duration[kind] * 1000 + 1400) {
          this.finish(now, this.current, people, options.social);
        }
        // Long pauses vary independently of the motion clock. Don't fill an
        // unattended desktop with a sequence of back-to-back performances.
        const gap = this.cameIn
          ? 2400
          : this.turn === 1
            ? 3700
            : this.turn === 2
              ? 6500
              : 7700 +
                ((this.turn * 2339 + options.hour * 639) % 7800) +
                (this.lastGroup ? 2650 : 0);
        this.stop(now, gap);
        return;
      }
    }
    if (!this.current) {
      if (now < this.next) return;
      const plan = this.choose(people, options);
      if (!plan) {
        this.stop(now);
        return;
      }
      const { kind, cast } = plan;
      this.cameIn = undefined;
      this.current = {
        kind,
        began: now,
        cast: cast.map((p) => p.id),
        origins: cast.map((p) => ({ ...p })),
      };
      this.lastUsed.set(kind, this.turn);
      this.lastGroup = cast.length > 1;
      if (this.lastGroup) this.groupTurns++;
      for (const [index, p] of cast.entries()) {
        const memory = this.stats(p);
        memory.last = this.turn;
        if (cast.length > 1) {
          memory.previousFriend = cast[(index + 1) % cast.length].id;
          memory.joins++;
        } else {
          memory.interests++;
          memory.lastSolo = kind;
        }
      }
      this.turn++;
      this.previousHour = options.hour;
    }
    const { kind, origins, began } = this.current;
    // A path must not translate its own starting point on each paint.
    if (
      origins.some((p) => {
        const updated = people.find((g) => g.id === p.id);
        return !updated || updated.screen !== p.screen || updated.height !== p.height;
      })
    ) {
      this.stop(now);
      return;
    }
    return perform(kind, origins, (now - began) * 0.001);
  }
}
