import { type Facing, gait, type Pace, palmPoint } from "../body/stride";
import type { MotionName } from "../live2d/motion";
import { roles } from "../model";
import type { Position } from "../relay";
import type { Direction, Friend, Scene } from "./score";

const bound = (x: number, l: number, r: number) => Math.min(Math.max(x, l), Math.max(l, r));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const progress = (x: number) => bound(x, 0, 1);
const toward = (from: number, to: number): Facing => (to < from ? -1 : 1);

function standing(position: Position, status: string, faceX = 0): Direction {
  return { status, position: { x: position.x, y: position.y }, faceX, faceY: 0, lean: 0, lift: 0 };
}

function gesture(
  at: Position,
  face: Facing,
  status: string,
  frame: 0 | 1 | 2,
  lift = 0,
): Direction {
  return { ...standing(at, status, face), body: { clip: "play", frame, facing: face, lift } };
}
function look(at: Position, face: Facing, name: MotionName, t: number, status: string): Direction {
  return { ...standing(at, status, face * 0.82), cue: { name, progress: progress(t) } };
}
function rest(at: Position, frame: number, status: string): Direction {
  return { ...standing(at, status), body: { clip: "rest", frame, facing: -1 } };
}

// Give the feet time to take weight at either end without slowing the
// entire traverse to a crawl. Keep the middle 70% at constant velocity.
function coast(t: number) {
  const a = 0.15,
    u = progress(t);
  if (u < a) return (u * u) / (2 * a * (1 - a));
  if (u > 1 - a) return 1 - (1 - u) ** 2 / (2 * a * (1 - a));
  return (u - a / 2) / (1 - a);
}
function travel(
  p: Friend,
  from: Position,
  to: Position,
  t: number,
  pace: Pace,
  status: string,
): Direction {
  const dist = Math.hypot(to.x - from.x, to.y - from.y) / p.height;
  const f = toward(from.x, to.x);
  const q = coast(t);
  const x = mix(from.x, to.x, q),
    y = mix(from.y, to.y, q);
  const direction = standing({ x, y }, status, f);
  if (dist < 0.055 || t <= 0 || t >= 1) return direction;
  const movement = pace === "run" && dist > 0.47 ? "run" : "walk";
  direction.body = gait(p.provider, movement, f, dist * q + (movement === "walk" ? 0.19 : 0.23));
  return direction;
}

// A short, interruptible sequence from weight on both feet to weight on
// the palms and forearms. The resting poses never scale a standing body.
export function settle(p: Friend, at: Position, t: number, span: number, sleep = true): Direction {
  const remaining = span - t;
  const right = p.provider === "deepseek";
  if (t < 0) return look(at, -1, "Listen", 0.35, "等一等");
  if (t < 0.23) return look(at, -1, "Nod", t / 0.42, "歇一下");
  if (t < 0.42) return rest(at, 0, "蹲下");
  if (remaining < 0.68)
    return look(at, right ? 1 : -1, "Stretch", 1 - remaining / 0.68, "伸个懒腰");
  if (remaining < 0.92) return rest(at, 0, "起身");
  if (!sleep) return rest(at, right ? 1 : 2, "坐着歇一会儿");
  if (t < 1.82) return rest(at, 2, "坐着歇一会儿");
  if (t < 2.17 || remaining < 1.32) return rest(at, 1, "收起膝盖");
  if (t < 2.49 || remaining < 1.63) return rest(at, 3, "撑住地面");
  if (t < 3.34 || remaining < 2.46) return rest(at, 4, remaining < 2.46 ? "醒来啦" : "托着下巴");
  return rest(at, 5, "睡着了");
}

export function nap(p: Friend, t: number, seconds: number, sleep = true): Direction {
  const h = p.height,
    b = p.area;
  const half = h * (sleep ? 0.56 : 0.44);
  const x = b ? bound(p.x, b.x + half, b.x + b.width - half) : p.x;
  if (Math.abs(p.x - x) < 2) return settle(p, p, t, seconds, sleep);
  const quiet = { x, y: p.y };
  if (t < 0.6) return travel(p, p, quiet, t / 0.6, "walk", "挪个位置");
  if (t >= seconds - 0.6) return travel(p, quiet, p, (t - seconds + 0.6) / 0.6, "walk", "回来了");
  return settle(p, quiet, t - 0.6, seconds - 1.2, sleep);
}

// The dragon walks over and stays nearby while her friend lies down.
// Work in the reserved strip and leave the sleeping face unobstructed.
export function keepCompany(a: Friend, b: Friend, t: number, seconds: number) {
  const box = a.area;
  if (!box || !b.area) return;
  const h = Math.max(a.height, b.height);
  const face = toward(a.x, b.x);
  const back = face === 1 ? -1 : 1;
  const middle = bound((2 * a.x + b.x) / 3, box.x + 1.1 * h, box.x + box.width - 1.1 * h);
  const floor = bound(a.y, box.y + 1.04 * h, box.y + box.height - 8);
  const bed = { x: middle - face * 0.51 * h, y: floor };
  const seat = { x: middle + face * 0.51 * h, y: floor };
  const approach = 1.72;
  const startBack = seconds - approach;
  const sitAt = 5.88;
  const cuddle = t - approach;
  let friend: Direction;
  let guard: Direction;
  if (t < approach) {
    friend = travel(a, a, bed, t / approach, "walk", "找个地方");
    guard = travel(b, b, seat, t / approach, "walk", "过去陪她");
  } else if (t >= startBack) {
    friend = travel(a, bed, a, (t - startBack) / approach, "walk", "醒来啦");
    guard = travel(b, seat, b, (t - startBack) / approach, "walk", "一起回去");
  } else {
    friend = settle(a, bed, cuddle, startBack - approach);
    if (t < 3.43) guard = look(seat, back, "Listen", cuddle / 1.71, "小声一点");
    else if (t < sitAt) guard = look(seat, back, "Reach", (t - 3.43) / (sitAt - 3.43), "给她小云");
    else {
      guard = settle(b, seat, t - sitAt, startBack - sitAt, false);
      if (guard.body && guard.body.frame > 0) guard.status = "坐在旁边陪她";
    }
  }
  return { friend, guard, bed, seat };
}

export function outingDistance(role: Friend["provider"], dash: boolean) {
  return dash ? 2.23 : { codex: 1.31, antigravity: 1.81, deepseek: 1.46 }[role];
}

function stroll(p: Friend, t: number, dash = false) {
  const h = p.height,
    b = p.area;
  const left = b ? b.x + h * 0.57 : p.x - h * 1.36,
    right = b ? b.x + b.width - h * 0.57 : p.x + h * 1.36;
  const f: Facing = p.x - left > right - p.x ? -1 : 1;
  const reach = outingDistance(p.provider, dash) * h;
  const end = { x: bound(p.x + reach * f, left, right), y: p.y };
  const time = bound((Math.abs(end.x - p.x) / h) * 1.11, 0.44, 2.18);
  if (dash) {
    const back = f === 1 ? -1 : 1;
    const sprint = bound((Math.abs(end.x - p.x) / h) * 0.51, 0.45, 1.2);
    if (t < 0.42) return look(p, f, "Tiptoe", t / 0.54, "准备好啦");
    if (t < 0.73) return gesture(p, f, "预备", 0);
    if (t < 0.73 + sprint) return travel(p, p, end, (t - 0.73) / sprint, "run", "冲呀");
    if (t < 1.22 + sprint)
      return gesture(
        end,
        back,
        "转身",
        2,
        0.061 * Math.sin((Math.PI * (t - 0.73 - sprint)) / 0.49),
      );
    if (t < 3.57)
      return look(end, back, "Delight", (t - 1.22 - sprint) / (2.35 - sprint), "追得上我吗");
    if (t < 3.57 + time) return travel(p, end, p, (t - 3.57) / time, "walk", "走回去");
    return look(p, f, "Stretch", (t - 3.57 - time) / (3.83 - time), "舒展一下");
  }
  if (t < 0.45) return look(p, f, "Listen", t / 0.45, "那边有什么");
  if (t < 0.45 + time) return travel(p, p, end, (t - 0.45) / time, "walk", "散散步");
  if (t < 2.84) return look(end, f === 1 ? -1 : 1, "Greet", (t - 0.45 - time) / 1.8, "回头看");
  if (t < 6.5) return settle(p, end, t - 2.84, 3.66, false);
  if (t < 7.55) return look(end, f === 1 ? -1 : 1, "Greet", t - 6.5, "准备回去");
  if (t < 7.55 + time) return travel(p, end, p, (t - 7.55) / time, "walk", "回去啦");
  return look(p, f, "Nod", (t - 7.55 - time) / 0.75, "到家了");
}
// Everyone shares the same set of starting positions. A handoff
// is positioned using the actual extended palms, not sprite bounding boxes.
function chase(scene: Scene, team: Friend[], t: number, seconds: number) {
  const trio = team.length === 3;
  const ordered = team.slice().sort((p, q) => p.x - q.x);
  // Alternate the first receiver and the onlooker with the invitation.
  if (team[0] === ordered[0] || (trio && team[1] === ordered[2] && team[0] === ordered[1]))
    ordered.reverse();
  const [a, b, c] = ordered;
  const f: Facing = a.x <= b.x ? 1 : -1,
    back: Facing = f === 1 ? -1 : 1;
  const h = Math.max(...ordered.map((p) => p.height));
  const bounds = a.area;
  const cx = ordered.reduce((n, p) => n + p.x, 0) / team.length;
  const cy = ordered.reduce((n, p) => n + p.y, 0) / team.length;
  const margin = 0.59 * h;
  const span = Math.min(
    trio ? 4.25 * h : 3.23 * h,
    bounds ? Math.max(0, bounds.width - 2 * margin) : 4.25 * h,
  );
  const mid = bounds
    ? bound(cx, bounds.x + margin + span / 2, bounds.x + bounds.width - margin - span / 2)
    : cx;
  const baseline = bounds
    ? bound(cy, bounds.y + 1.062 * h, bounds.y + bounds.height - 0.068 * h - 4)
    : cy;
  const spot = (d: number, y = baseline) => ({ x: mid + (d - 0.5 * span) * f, y });
  const start = spot(0),
    end = spot(span);
  const sideline = 0.755 * h;
  const lane = span - (trio ? sideline : 0);
  const tick = (p: Friend, d: Direction) => scene.directions.set(p.id, d);

  function touch(anchor: Position, player: Friend, friend: Friend, face: Facing) {
    const one = palmPoint(player.provider, face, player.height);
    const two = palmPoint(friend.provider, face === 1 ? -1 : 1, friend.height);
    return { x: anchor.x + one.x - two.x, y: anchor.y + one.y - two.y };
  }
  const opening = spot(lane);
  const first = touch(start, a, b, f);
  const catchup = touch(opening, b, a, back);
  const finish = c ? touch(end, c, b, back) : first;
  const last = c ? touch(spot(sideline), b, c, f) : start;
  const leg = bound((Math.abs(opening.x - first.x) / h) * 0.52, 0.61, 1.42);
  // Interpolate both endpoints of each gap with the same clock. This keeps
  // neighbours in order even if several people start by the same edge.
  const longest = (points: Position[]) =>
    Math.max(...ordered.map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y) / h));
  const entryLength = bound(longest([start, opening, end]) * 1.07, 0.38, 1.38);
  const entry = (p: Friend, to: Position, side: Facing) => {
    const dist = Math.hypot(p.x - to.x, p.y - to.y) / h;
    const length = entryLength;
    const local = t - 0.21;
    if (local < 0) return look(p, side, "Listen", t / 0.8, "看过来");
    if (local < length)
      return travel(p, p, to, local / length, dist > 1.5 ? "run" : "walk", "走过去");
    return look(to, side, "Greet", (local - length) / 1.3, "来玩呀");
  };
  const dodge = (p: Position, dir: Facing, u: number) =>
    gesture(p, dir, "躲开啦", 2, 0.059 * Math.sin(Math.PI * progress(u)));
  const hands = (p: Position, dir: Facing) => gesture(p, dir, "击掌", 1);
  const ready = (p: Position, dir: Facing) => gesture(p, dir, "准备接招", 0);

  // Walk out, look at each other, then break into a run. The receiver
  // holds out her hand just before the runner does.
  if (t < 3.62) {
    scene.title = `${roles[b.provider].name}跑来找${roles[a.provider].name}玩`;
    tick(a, t < 2.53 ? entry(a, start, f) : t < 3.1 ? ready(start, f) : hands(start, f));
    tick(
      b,
      t < 3.26 - leg
        ? entry(b, opening, back)
        : t < 3.26
          ? travel(b, opening, first, 1 + (t - 3.26) / leg, "run", "跑过去")
          : hands(first, back),
    );
    if (c)
      tick(
        c,
        t < 2.42 ? entry(c, end, back) : look(end, back, "Listen", (t - 2.42) / 1.2, "看热闹"),
      );
    return;
  }
  // The first runner bolts away before her friend gives chase.
  if (t < 6.29) {
    scene.title = "抓到啦，换你来追";
    const lead = 4.04;
    const pursuit = lead + 0.26;
    tick(
      b,
      t < lead
        ? dodge(first, back, (t - 3.62) / 0.42)
        : t < lead + leg
          ? travel(b, first, opening, (t - lead) / leg, "run", "快溜")
          : t < 5.59 && leg < 1.07
            ? look(opening, back, "Nod", (t - lead - leg) / (5.59 - lead - leg), "回头看")
            : t < 5.82
              ? ready(opening, back)
              : hands(opening, back),
    );
    tick(
      a,
      t < pursuit
        ? ready(start, f)
        : t < pursuit + leg
          ? travel(a, start, catchup, (t - pursuit) / leg, "run", "去追她")
          : t < 5.9
            ? ready(catchup, f)
            : hands(catchup, f),
    );
    if (c)
      tick(
        c,
        t < 5.6
          ? look(end, back, "Delight", (t - 3.62) / 2, "等我一起")
          : dodge(end, back, (t - 5.6) / 0.69),
      );
    return;
  }
  const lastB = spot(sideline);
  if (t < 9.9) {
    if (c) {
      scene.title = `${roles[c.provider].name}也跑来接力了`;
      const giveWay = bound((Math.abs(start.x - catchup.x) / h) * 0.85, 0.55, 1.71);
      tick(
        a,
        t < 6.49
          ? dodge(catchup, f, (t - 6.29) / 0.2)
          : t < 6.49 + giveWay
            ? travel(
                a,
                catchup,
                start,
                (t - 6.49) / giveWay,
                giveWay > 1.6 ? "run" : "walk",
                "给她让路",
              )
            : look(start, f, "Delight", (t - 6.49 - giveWay) / (3.41 - giveWay), "给她们加油"),
      );
      tick(
        b,
        t < 6.79
          ? travel(b, opening, finish, (t - 6.29) / 0.5, "walk", "换个人")
          : t < 7.1
            ? hands(finish, f)
            : t < 7.52
              ? dodge(finish, f, (t - 7.1) / 0.42)
              : t < 7.52 + leg
                ? travel(b, finish, lastB, (t - 7.52) / leg, "run", "再来一次")
                : t < 9.0 && leg < 1.04
                  ? look(lastB, f, "Listen", (t - 7.52 - leg) / (9 - 7.52 - leg), "听脚步声")
                  : t < 9.38
                    ? ready(lastB, f)
                    : hands(lastB, f),
      );
      tick(
        c,
        t < 6.66
          ? ready(end, back)
          : t < 7.15
            ? hands(end, back)
            : t < 7.86
              ? ready(end, back)
              : t < 7.86 + leg
                ? travel(c, end, last, (t - 7.86) / leg, "run", "追上了")
                : t < 9.45
                  ? ready(last, back)
                  : hands(last, back),
      );
    } else {
      scene.title = "转身，再追一次";
      // Reverse along the same lane without crossing the two silhouettes.
      tick(
        a,
        t < 6.78
          ? dodge(catchup, f, (t - 6.29) / 0.49)
          : t < 6.78 + leg
            ? travel(a, catchup, start, (t - 6.78) / leg, "run", "快逃")
            : t < 8.58
              ? ready(start, f)
              : t < 9.15
                ? hands(start, f)
                : dodge(start, f, (t - 9.15) / 0.75),
      );
      tick(
        b,
        t < 7.12
          ? ready(opening, back)
          : t < 7.12 + leg
            ? travel(b, opening, first, (t - 7.12) / leg, "run", "抓住你")
            : t < 8.64
              ? ready(first, back)
              : t < 9.15
                ? hands(first, back)
                : dodge(first, back, (t - 9.15) / 0.75),
      );
    }
    return;
  }
  const origins = c ? [start, lastB, last] : [start, first];
  const spread = Math.min(span, (trio ? 2.32 : 1.3) * h);
  const low = 0.5 * (span - spread);
  const doze = trio && span >= (team.length - 1) * 1.11 * h;
  scene.title =
    t < 12.42
      ? "慢下来，坐一会儿"
      : t < seconds - 3
        ? doze
          ? "挨着睡个午觉"
          : "坐在一起歇一歇"
        : "慢慢走回去";
  const seats = ordered.map((_, i) => spot(low + (spread * i) / (team.length - 1)));
  const journey = bound(longest(seats) * 0.93, 0.32, 1.85);
  const outward = bound(
    Math.max(...origins.map((p, i) => Math.hypot(p.x - seats[i].x, p.y - seats[i].y) / h)) * 0.9,
    0.31,
    1.56,
  );
  for (const [i, p] of ordered.entries()) {
    const seat = seats[i];
    const at = origins[i];
    const limit = seconds - 2.15;
    const delay = p.provider === "antigravity" ? 0.05 : p.provider === "deepseek" ? 0.43 : 0.78;
    const arrive = 11.62 + delay;
    const awake = limit - 0.3 * i;
    const hurry = Math.hypot(p.x - seat.x, p.y - seat.y) / h > journey * 1.3;
    let d: Direction;
    if (t < 9.9 + outward) d = travel(p, at, seat, (t - 9.9) / outward, "walk", "找个位置");
    else if (t < arrive) d = look(seat, i ? back : f, "Nod", (t - 9.9 - outward) / 1.3, "喘口气");
    else if (t < awake) d = settle(p, seat, t - arrive, awake - arrive, doze);
    else if (t < limit) d = look(seat, i ? back : f, "Listen", (t - awake) / 0.7, "等你一起");
    else if (t < limit + journey)
      d = travel(p, seat, p, (t - limit) / journey, hurry ? "run" : "walk", "走回去");
    else
      d = look(p, i ? back : f, "Stretch", (t - limit - journey) / 2, doze ? "睡饱啦" : "歇好啦");
    tick(p, d);
  }
}

export function outing(scene: Scene, cast: Friend[], t: number, seconds: number) {
  const p = cast[0];
  if (scene.action === "stroll" || scene.action === "dash") {
    const sprint = scene.action === "dash";
    scene.title = sprint
      ? `${roles[p.provider].name}跑出去兜个圈`
      : `${roles[p.provider].name}出门散步，顺便歇一会儿`;
    scene.directions.set(p.id, stroll(p, t, sprint));
  } else if (scene.action === "sit") {
    scene.title = `${roles[p.provider].name}坐下来歇脚`;
    scene.directions.set(p.id, nap(p, t, seconds, false));
  } else chase(scene, cast, t, seconds);
  return scene;
}
