import { spark } from "../actor";
import { palmPoint } from "../body/stride";
import { constellations, ease, type Mark, releasePoint, type Step, starMap } from "./score";

type Ctx = CanvasRenderingContext2D;
const circle = Math.PI * 2;

function glow(c: Ctx, x: number, y: number, w: number, h: number, ink: string, opacity: number) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, ink);
  g.addColorStop(1, `${ink}00`);
  c.fillStyle = g;
  c.globalAlpha *= opacity;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}
function ring(c: Ctx, x: number, y: number, r: number, vertical = 1, tilt = 0) {
  c.beginPath();
  c.ellipse(x, y, r, r * vertical, tilt, 0, circle);
  c.stroke();
}

export const metal = { codex: "#ffdc94", deepseek: "#79fff9", antigravity: "#ffc3f4" };

function zodiac(c: Ctx, role: Mark["role"], r: number, time: number) {
  const ink = metal[role];
  c.save();
  c.strokeStyle = ink;
  c.globalAlpha *= 0.63;
  c.lineWidth = Math.max(0.65, r / 340);
  c.rotate(time * 0.063);
  if (role === "codex") {
    ring(c, 0, 0, r);
    ring(c, 0, 0, r * 1.022);
    c.beginPath();
    for (let i = 0; i < 96; i++) {
      const major = i % 8 === 0;
      const x = (major ? 0.92 : i % 2 ? 0.991 : 0.978) * r;
      c.moveTo(0, -x);
      c.lineTo(0, -r);
      c.rotate(circle / 96);
    }
    c.stroke();
  } else if (role === "antigravity") {
    ring(c, 0, 0, r * 1.4, 0.33, -0.33 - time * 0.06);
    ring(c, 0, 0, r * 1.2, 0.53, 0.65);
    c.setLineDash([1.2, 4]);
    ring(c, 0, 0, r);
  } else {
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      for (let j = 0; j <= 120; j++) {
        const a = (circle * j) / 120;
        const d = r * (1 + 0.035 * i + 0.057 * Math.sin(a * 5 + i * 0.53 + time));
        c.lineTo(d * Math.cos(a), d * Math.sin(a));
      }
      c.stroke();
      c.globalAlpha *= 0.66;
    }
  }
  c.setLineDash([]);
  for (let i = 0; i < 12; i++) {
    spark(c, 0, -r, r * (i % 3 === 0 ? 0.067 : 0.026), ink);
    c.rotate(circle / 12);
  }
  c.restore();
}

export function light(c: Ctx, w: number, h: number, mark: Mark, step: Step, time: number) {
  const { cx, floor, size, pulse } = step;
  const { act, role, motion } = mark;
  const t = motion ? time / 1000 : 0;
  const color = metal[role];
  const dancing = act === "dance" || act === "trio";
  c.save();
  c.globalCompositeOperation = "lighter";
  if (dancing) {
    for (const side of [-1, 1]) {
      const x = w * (0.5 + 0.4 * side);
      const to = cx - side * size * (0.14 + 0.26 * Math.sin(t * 1.42 + side));
      const beam = c.createLinearGradient(x, 0, to, floor);
      beam.addColorStop(0, `${color}80`);
      beam.addColorStop(0.4, `${color}2c`);
      beam.addColorStop(1, `${color}08`);
      c.globalAlpha = 0.37 + 0.13 * pulse;
      c.beginPath();
      c.moveTo(x, -5);
      c.lineTo(to - size * 0.37, floor);
      c.lineTo(to + size * 0.37, floor);
      c.fillStyle = beam;
      c.fill();
    }
  }
  c.globalAlpha = dancing ? 0.76 : act === "stars" ? 0.13 : 0.39;
  c.save();
  c.translate(cx, floor - size * 0.57);
  zodiac(c, role, size * 0.47, t);
  c.restore();
  glow(c, cx, floor - size * 0.64, size * 0.53, size * 0.64, color, 0.26);
  c.strokeStyle = color;
  c.lineWidth = 0.9;
  const bubbles = role === "deepseek";
  for (let i = 0; i < (dancing ? 90 : 40); i++) {
    const p = (i * 0.7747 + t * (0.042 + (i % 4) * 0.012)) % 1;
    const x = ((i * 0.618033) % 1) * w + Math.sin(i + p * 6) * 18;
    const y = floor - floor * p;
    const r = Math.max(1, h * 0.002) * (1.2 + Math.sin(i * 4.3 + t * 1.9));
    c.globalAlpha = Math.sin(p * Math.PI) * 0.77;
    if (bubbles && i % 3 === 0) ring(c, x, y, r * 2.3);
    else spark(c, x, y, r * (i % 4 ? 1 : 2.7), color);
  }
  c.restore();
}

export function footlight(c: Ctx, role: Mark["role"], step: Step) {
  const { cx, floor, size, pulse } = step;
  const color = metal[role];
  c.save();
  c.globalCompositeOperation = "lighter";
  c.strokeStyle = color;
  c.globalAlpha *= 0.53;
  c.lineWidth = 0.9;
  for (let i = 0; i < 2; i++) {
    ring(c, cx, floor, size * (0.39 + i * 0.026 + pulse * 0.037), 0.108);
  }
  glow(c, cx, floor, size * 0.49, size * 0.072, color, 0.86);
  c.restore();
  const airborne = step.pose.body?.lift ?? 0;
  glow(c, cx, floor, size * 0.24, size * 0.028, "#130d26", 0.84 - 3 * airborne);
}

export function gleams(c: Ctx, w: number, h: number, mark: Mark, step: Step) {
  const { act, role, count, ms } = mark;
  const { cx, floor, size, pose } = step;
  const ink = metal[role];
  const body = pose.body;
  const constellation: readonly (readonly [number, number])[] = constellations[role];
  c.save();
  c.globalCompositeOperation = "lighter";
  if ((act === "dance" || act === "trio") && body?.clip === "play" && body.frame === 1) {
    const pt = palmPoint(role, body.facing, size);
    const x = cx + pt.x,
      y = floor + pt.y;
    glow(c, x, y, size * 0.14, size * 0.14, ink, 0.72);
    spark(c, x, y, size * 0.064, "#fffcea", ms / 460);
  }
  if (act === "stars" || act === "wish") {
    const point = starMap(mark, w, h, step);
    c.strokeStyle = ink;
    c.lineWidth = 1.25;
    for (let i = 0; i < count; i++) {
      const [x, y] = point(...constellation[i]);
      const u = mark.motion && i === count - 1 ? Math.min(1, ms / 400) : 1;
      if (i) {
        const [a, b] = point(...constellation[i - 1]);
        c.beginPath();
        c.moveTo(a * w, b * h);
        c.lineTo((a + (x - a) * u) * w, (b + (y - b) * u) * h);
        c.stroke();
      }
      const r = Math.max(5, size * 0.016) * (1 + 2 * (1 - u));
      glow(c, x * w, y * h, r * 4, r * 4, ink, 0.74);
      spark(c, x * w, y * h, r, "#fffcea");
      if (u < 1) {
        c.save();
        c.globalAlpha = 1 - u;
        ring(c, x * w, y * h, size * 0.22 * u);
        c.restore();
      }
    }
    if (role === "codex" && count === constellation.length) {
      const [a, b] = point(0.5, 0.54);
      const [x, y] = point(0.285, 0.42);
      const [u, v] = point(0.25, 0.25);
      c.beginPath();
      c.moveTo(a * w, b * h);
      c.quadraticCurveTo(x * w, y * h, u * w, v * h);
      c.stroke();
    }
  }
  if (act === "gift") {
    const palm = releasePoint(role, mark.toward ?? 1, step);
    const point = starMap(mark, w, h, step);
    for (const [index, coord] of constellation.entries()) {
      const [x, y] = point(...coord);
      const u = ease((ms - index * 38) / 505);
      const px = x * w + (palm.x - x * w) * u;
      const py = y * h + (palm.y - y * h) * u - Math.sin(u * Math.PI) * h * 0.061;
      const r = Math.max(4, size * 0.016) * (1 - u);
      if (r < 0.25) continue;
      glow(c, px, py, 5 * r, 5 * r, ink, 0.76);
      spark(c, px, py, r, "#fffcea", (u * Math.PI) / 2);
    }
    const s = ease((ms - 245) / 415);
    if (s > 0) {
      glow(c, palm.x, palm.y, 45 * s, 45 * s, ink, 0.88);
      spark(c, palm.x, palm.y, s * 12, "#fffcea", s * 0.4);
    }
  }
  c.restore();
}
