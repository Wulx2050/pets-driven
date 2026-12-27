import { context2d } from "./canvas";
import { clamp } from "./life";
import { type Provider, roles } from "./model";

export type Partner = {
  id: string;
  provider: Provider | null;
  x: number;
  y: number;
  height: number;
  top?: number;
};
export type Position = { x: number; y: number };
export type Launch = Position & { provider: Provider; top?: number };
export const beatMs = 1120;
export const sparkleMs = 640;
const holdMs = 290;
export const arrivalMs = beatMs - holdMs;
const palms = {
  codex: [0.793, 0.249],
  antigravity: [0.94, 0.318],
  deepseek: [0.824, 0.253],
};
// Coordinates refer to the uncropped originals. Their hands do not switch
// sides when they look left. Atlas visitors greet near the top of the sprite.
export function palm(p: Partner) {
  const [x, y] = p.provider ? palms[p.provider] : [0.5, 0.1];
  return { x: p.x + (x - 0.5) * p.height * 0.56, y: p.y - (1 - y) * p.height };
}

// Leaving the stage is a one-way pass. Start at the point of release,
// then give the first resident the full catching and throwing beat.
export function flight(team: Partner[], elapsed: number, launch?: Launch) {
  if (!launch) return relay(team, elapsed);
  if (!team.length || elapsed < 0) return;
  if (elapsed < arrivalMs) {
    const source = { ...launch, id: "", height: 0 };
    return relay([source, team[0]], holdMs + elapsed);
  }
  return relay(team, elapsed - arrivalMs);
}

function relay(team: Partner[], elapsed: number) {
  if (!team.length || elapsed < 0 || elapsed >= team.length * beatMs + sparkleMs) return;
  const beat = Math.floor(elapsed / beatMs);
  const leg = Math.min(beat, team.length - 1);
  const from = team[leg],
    to = team[(leg + 1) % team.length];
  const age = elapsed - leg * beatMs;
  const a = palm(from),
    b = palm(to);
  const solo = team.length === 1;
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  const ceiling = Math.min(from.top ?? 0, to.top ?? 0) + 14;
  const apex = Math.max(
    0,
    Math.min(220, Math.min(a.y, b.y) - ceiling, Math.max(from.height * 0.23, distance * 0.36)),
  );
  const arc = (t: number) => {
    const u = clamp((t - holdMs) / (beatMs - holdMs), 0, 1);
    const parabola = 4 * u * (1 - u);
    // Return above the forehead instead of cutting across the face.
    const loop = solo ? Math.sin(Math.PI * u) : 0;
    return {
      x: a.x + (b.x - a.x) * u - loop * from.height * 0.38,
      y:
        a.y + (b.y - a.y) * u - parabola * apex + loop * Math.cos(Math.PI * u) * from.height * 0.13,
    };
  };
  const star = arc(age),
    trail = [star];
  for (let i = 1; i <= 16; i++) {
    const p = arc(age - i * 11);
    if (Math.hypot(p.x - star.x, p.y - star.y) > 102) break;
    trail.push(p);
  }
  const closing = beat === team.length;
  const owner = team[beat % team.length];
  const tint = owner.provider ? roles[owner.provider].accent : "#ffe18a";
  return {
    star,
    trail,
    tint,
    from: owner.id,
    to: to.id,
    style: owner.provider,
    closing,
    progress: (elapsed % beatMs) / beatMs,
    beat,
    alpha: clamp((team.length * beatMs + sparkleMs - elapsed) / sparkleMs, 0, 1),
  };
}
export type Pass = NonNullable<ReturnType<typeof flight>>;

export function response(p: Partner, pass: Pass) {
  const owner = p.id === pass.from;
  const catchNow = owner ? Math.sin(Math.PI * clamp(pass.progress * 3.2, 0, 1)) : 0;
  const reach =
    !owner && p.id === pass.to ? Math.sin(Math.PI * clamp((pass.progress - 0.58) * 2.38, 0, 1)) : 0;
  const faceX = clamp((pass.star.x - p.x) / (p.height * 0.3), -1, 1);
  const faceY = clamp((pass.star.y - p.y + p.height * 0.86) / (p.height * 0.45), -1, 1);
  return {
    faceX,
    faceY,
    catchNow,
    reach,
    lean: (faceX * (0.013 + 0.026 * reach) - catchNow * 0.024) * pass.alpha,
    action: 0.2 + reach * 0.43 + catchNow * 0.51,
  };
}

type Context = CanvasRenderingContext2D;
// Follow the star with the same small texture in a settings preview and
// across multiple monitors. Never allocate a desktop-sized canvas.
export function starPainter(canvas: HTMLCanvasElement) {
  const texture = 288;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = canvas.height = Math.round(ratio * texture);
  canvas.style.width = canvas.style.height = `${texture}px`;
  const c = context2d(canvas);
  canvas.hidden = true;
  return (pass: Pass, scale: number) => {
    const { x, y } = pass.star;
    const radius = texture / 2;
    canvas.style.transform = `translate3d(${x - radius}px,${y - radius}px,0)`;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, texture, texture);
    c.translate(radius - x, radius - y);
    drawPass(c, pass, scale);
    canvas.hidden = false;
  };
}

function gleam(c: Context, x: number, y: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x, y - r);
  c.quadraticCurveTo(x + 0.13 * r, y - 0.1 * r, x + 0.85 * r, y);
  c.quadraticCurveTo(x + 0.11 * r, y + 0.1 * r, x, y + r);
  c.quadraticCurveTo(x - 0.13 * r, y + 0.1 * r, x - 0.85 * r, y);
  c.quadraticCurveTo(x - 0.1 * r, y - 0.1 * r, x, y - r);
  c.fill();
}
export function drawPass(c: Context, frame: Pass, scale = 1) {
  const { star, trail, alpha, tint, progress, style } = frame;
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let i = trail.length - 1; i >= 1; --i) {
    const w = 1 - i / trail.length;
    c.globalAlpha = alpha * w * 0.68;
    c.beginPath();
    c.strokeStyle = tint;
    c.lineCap = "round";
    c.lineWidth = 1 + 3 * w * scale;
    c.moveTo(trail[i].x, trail[i].y);
    c.lineTo(trail[i - 1].x, trail[i - 1].y);
    c.stroke();
    if (i % 4 === 0)
      gleam(
        c,
        trail[i].x,
        trail[i].y + Math.sin(i * 2.4 + progress * 8) * 7,
        scale * 2.6,
        "#fff4be",
      );
  }
  c.translate(star.x, star.y);
  const size = scale * (1 + 0.23 * Math.cos(progress * 2 * Math.PI));
  c.scale(size, size);
  const halo = c.createRadialGradient(0, 0, 0, 0, 0, 26);
  halo.addColorStop(0, "#fff8e3");
  halo.addColorStop(0.32, `${tint}b0`);
  halo.addColorStop(1, `${tint}00`);
  c.globalAlpha = alpha;
  c.fillStyle = halo;
  c.fillRect(-26, -26, 52, 52);
  c.globalCompositeOperation = "source-over";
  c.strokeStyle = tint;
  c.lineWidth = 1.45;
  if (style === "deepseek") {
    c.beginPath();
    c.arc(0, 0, 11.8, 0, Math.PI * 2);
    c.fillStyle = "#5bbbf978";
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(0, 0, 9, 3.69, 4.76);
    c.strokeStyle = "#fff";
    c.stroke();
  } else if (style === "codex") {
    c.beginPath();
    c.ellipse(0, 0, 15, 5, -0.38, 0, Math.PI * 2);
    c.stroke();
    gleam(c, 13, -6, 3.3, "#fffef0");
  }
  if (progress < 0.34 || frame.closing) {
    for (let n = 0; n < 7; n++) {
      const r = 14 + progress * 40,
        theta = (n * Math.PI * 2) / 7;
      gleam(c, r * Math.cos(theta), r * Math.sin(theta), 4 * clamp(1 - progress * 2.9, 0, 1), tint);
    }
  }
  c.rotate((progress * Math.PI) / 2);
  gleam(c, 0, 0, 12.2, "#f5b547");
  gleam(c, 0, 0, 9.4, "#fffff2");
  c.restore();
}
