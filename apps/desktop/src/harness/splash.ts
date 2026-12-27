import { spark } from "./actor";
import { context2d } from "./canvas";
import { clamp } from "./life";
import { type Provider, roles, scenery, type WorkArea } from "./model";
import { openMedia } from "./programs/media";
import { cardBounds, type Opening } from "./programs/types";
import { neutral, type Rig, rig } from "./rig";

type C = CanvasRenderingContext2D;
const TAU = 2 * Math.PI;
const smooth = (x: number) => {
  const n = clamp(x, 0, 1);
  return n * n * (3 - 2 * n);
};
const fract = (x: number) => {
  const s = Math.sin(x * 59.73 + 94.41) * 41321.963;
  return s - Math.floor(s);
};

function glow(c: C, x: number, y: number, r: number, clr: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, clr);
  g.addColorStop(1, `${clr.slice(0, 7)}00`);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}
function arc(
  c: C,
  x: number,
  y: number,
  r: number,
  from: number,
  to: number,
  line: number,
  color: string,
) {
  c.beginPath();
  c.strokeStyle = color;
  c.lineWidth = line;
  c.arc(x, y, r, from, to);
  c.stroke();
}
// Focal points in the uncropped paintings. The first light and the aperture
// track these points after cover-cropping, including in the embedded player.
const focus = {
  codex: { x: 0.611, y: 0.255, ink: "#03111c", light: "#ffda94" },
  deepseek: { x: 0.558, y: 0.16, ink: "#000e26", light: "#98faff" },
  antigravity: { x: 0.558, y: 0.28, ink: "#130a28", light: "#ffc69f" },
};

async function loadScene(role: Provider) {
  const image = new Image();
  image.src = scenery(role);
  await image.decode();
  return image;
}

function setting(c: C, w: number, h: number, role: Provider, plate: HTMLImageElement | null) {
  const f = focus[role],
    portrait = w < h * 1.04;
  const center = w * (portrait ? 0.5 : role === "codex" ? 0.765 : 0.738);
  const tall = Math.min(h * (portrait ? 0.59 : 0.799), w * (portrait ? 1.21 : 0.712));
  const feet = h * (role === "antigravity" ? 0.932 : 0.91);
  const scale = plate ? Math.max(w / plate.naturalWidth, h / plate.naturalHeight) : 1;
  const pw = plate ? plate.naturalWidth * scale : w,
    ph = plate ? plate.naturalHeight * scale : h;
  const left = (w - pw) * (portrait ? 0.59 : 0.52),
    top = (h - ph) * 0.76;
  const x = left + f.x * pw,
    y = clamp(top + f.y * ph, 0.085 * h, 0.6 * h);
  c.fillStyle = f.ink;
  c.fillRect(0, 0, w, h);
  if (plate) c.drawImage(plate, left, top, pw, ph);
  else glow(c, center, h * 0.44, h * 0.7, `${f.light}80`);
  // Reserve a quiet patch for a variable length application name.
  const veil = portrait
    ? c.createLinearGradient(0, 0, 0, h * 0.5)
    : c.createLinearGradient(0, h * 0.69, w * 0.57, h * 0.46);
  veil.addColorStop(0, `${f.ink}ec`);
  veil.addColorStop(0.46, `${f.ink}97`);
  veil.addColorStop(1, `${f.ink}00`);
  c.fillStyle = veil;
  c.fillRect(0, 0, w, h);
  const shade = c.createLinearGradient(0, h * 0.74, 0, h);
  shade.addColorStop(0, `${f.ink}00`);
  shade.addColorStop(1, `${f.ink}94`);
  c.fillStyle = shade;
  c.fillRect(0, h * 0.74, w, h * 0.26);
  // The platform belongs to the painting. Keep the contact shadow within it.
  c.save();
  c.translate(center, feet - tall * 0.017);
  c.scale(1, 0.112);
  glow(c, 0, 0, tall * 0.32, "#000616e0");
  c.restore();
  return { x, y, portrait, center, tall, feet };
}

// Three different silhouettes reveal the room from the source of its light.
// The mask is only drawn on entry. The background itself is painted once.
function aperture(c: C, w: number, h: number, p: Provider, x: number, y: number, t: number) {
  if (t >= 0.91) return;
  const f = focus[p],
    r = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  const u = smooth((t - 0.12) / 0.79);
  const path = new Path2D();
  c.save();
  if (p === "codex") {
    const radius = h * 0.078 + r * u;
    path.arc(x, y, radius, 0, TAU);
    if (u < 0.45) {
      arc(c, x, y, radius * 1.05, -Math.PI * 0.6, Math.PI * 1.1, 1.3, f.light);
      spark(c, x + radius * Math.sin(t * 6), y - radius * Math.cos(t * 6), h * 0.034, f.light, t);
    }
  } else if (p === "deepseek") {
    const dy = h * (u * 1.35 - 0.11);
    path.moveTo(-2, -1);
    path.lineTo(w + 2, -1);
    path.lineTo(w + 2, dy + h * 0.13);
    path.bezierCurveTo(0.72 * w, dy + h * 0.86, 0.41 * w, dy - h * 0.09, -2, dy + h * 0.28);
    path.closePath();
  } else {
    const d = r * (0.055 + u * 2.2);
    path.moveTo(x, y - d);
    path.quadraticCurveTo(x + d * 0.11, y - d * 0.11, x + d, y);
    path.quadraticCurveTo(x + d * 0.11, y + d * 0.11, x, y + d);
    path.quadraticCurveTo(x - d * 0.11, y + d * 0.11, x - d, y);
    path.quadraticCurveTo(x - d * 0.11, y - d * 0.11, x, y - d);
  }
  const mask = new Path2D(path);
  mask.rect(0, 0, w, h);
  c.globalAlpha = 1 - smooth((t - 0.54) / 0.37);
  c.fillStyle = f.ink;
  c.fill(mask, "evenodd");
  c.lineWidth = Math.max(1, h * 0.0024);
  c.strokeStyle = f.light;
  c.shadowBlur = 14;
  c.shadowColor = f.light;
  c.stroke(path);
  c.restore();
}

function title(c: C, w: number, h: number, t: number, program: Opening, portrait: boolean) {
  const role = program.role,
    item = roles[role],
    f = focus[role];
  const deep = program.title === "DeepSeek Harness";
  const full = Array.from(program.title || item.app);
  const name = deep
    ? "DeepSeek"
    : full.length > 24
      ? `${full.slice(0, 23).join("")}…`
      : full.join("");
  const open = smooth((t - 0.31) / 0.41);
  const em = Math.min(w * (portrait ? 0.14 : 0.094), h * 0.156);
  const font = (px: number) =>
    role === "deepseek"
      ? `600 ${px}px "Segoe UI",sans-serif`
      : `${role === "antigravity" ? "italic " : ""}${px}px Georgia,serif`;
  const max = w * (portrait ? 0.84 : 0.426);
  c.save();
  c.translate(
    w * (portrait ? 0.5 : 0.078),
    h * (portrait ? 0.202 : 0.662) + em * 0.19 * (1 - open),
  );
  c.textAlign = portrait ? "center" : "left";
  c.globalAlpha = open;
  c.fillStyle = "#fffef6";
  c.shadowColor = `${f.ink}a8`;
  c.shadowBlur = h * 0.02;
  c.font = font(em);
  const size = em * Math.min(1, max / Math.max(1, c.measureText(name).width));
  c.font = font(size);
  c.fillText(name, 0, 0, max);
  const sub = Math.max(10, Math.min(h * 0.029, w * (portrait ? 0.035 : 0.0185)));
  const track = portrait ? 0 : sub * 0.16;
  const label = deep ? "H A R N E S S" : item.theme.split("").join("   ");
  c.fillStyle = f.light;
  c.font = `600 ${sub * 0.89}px Georgia, 'Microsoft YaHei UI', serif`;
  c.fillText(label, track, -size * 0.84 - sub * 0.79);
  if (w >= 280 && h >= 168) {
    // Keep the epigraph on one line even in an embedded preview.
    const line = Math.min(max / item.intro.length, sub * (portrait ? 1.02 : 1.19));
    const y = Math.max(size * 0.29, line * 0.86) + line;
    c.globalAlpha *= smooth((t - 0.38) / 0.4);
    c.fillStyle = "#fffdf4";
    c.shadowBlur = Math.min(8, h * 0.009);
    c.font =
      line < 18
        ? `500 ${line}px "Microsoft YaHei UI", sans-serif`
        : `600 ${line}px "Source Han Serif SC", SimSun, serif`;
    c.fillText(item.intro, track, y, max);
  }
  c.restore();
}

function motes(c: C, w: number, h: number, t: number, provider: Provider) {
  const { light: gold } = focus[provider];
  const bright = "#99ebff",
    pearl = "#f8fbff";
  for (let i = 0; i < 65; i++) {
    const u = (t * (0.027 + fract(i + 5) * 0.09) + fract(i + 110)) % 1;
    const x = fract(i + 9) * w + Math.sin(u * 8 + i) * h * 0.05;
    const y = (1 - u) * h;
    const radius = ((fract(i + 623) ** 3 * 6 + 1.2) * h) / 925;
    c.globalAlpha = Math.sin(u * Math.PI) * (0.52 + 0.32 * Math.cos(t * 4 + i));
    if (provider === "deepseek") {
      arc(c, x, y, radius * 1.6, 0, TAU, 0.9, `${bright}cc`);
      arc(c, x, y, radius * 1.22, 3.75, 5.1, 1.3, pearl);
    } else if (provider === "codex" && i % 2 === 0) {
      c.fillStyle = i % 3 === 0 ? gold : pearl;
      c.beginPath();
      c.ellipse(x, y, radius * 1.5, radius * 0.42, t * 0.88 + i, 0, TAU);
      c.fill();
    } else spark(c, x, y, radius * 1.34, i % 3 ? pearl : gold, t * 0.35 + i);
  }
  c.globalAlpha = 1;
}

export class Splash {
  area?: WorkArea;
  areas: WorkArea[] = [];
  private queue: Opening[] = [];
  private view: HTMLCanvasElement;
  private frame = 0;
  private current: Provider | null = null;
  private token = 0;
  private disposed = false;
  private motion = true;
  private custom?: AbortController;
  constructor(
    parent: HTMLElement,
    private embedded = false,
  ) {
    this.view = document.createElement("canvas");
    this.view.className = "room-splash";
    this.view.hidden = true;
    parent.append(this.view);
  }
  enqueue(p: Provider | Opening, motion: boolean) {
    if (this.disposed || this.queue.length > 4) return;
    this.motion = motion && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.queue.push(
      typeof p === "string" ? { role: p, id: p, title: roles[p].app, compact: false } : p,
    );
    if (!this.current) void this.next();
  }
  skip() {
    this.queue.length = 0;
    this.stop();
  }
  dispose() {
    this.disposed = true;
    this.skip();
    this.view.remove();
  }
  private stop() {
    this.token++;
    this.custom?.abort();
    this.custom = undefined;
    cancelAnimationFrame(this.frame);
    this.current = null;
    this.view.hidden = true;
    this.view.width = 1;
    this.view.height = 1;
  }
  private async next() {
    const opening = this.queue.shift();
    if (!opening || this.disposed) return;
    const provider = opening.role;
    this.current = provider;
    const token = ++this.token;
    let area = this.area ?? { x: 0, y: 0, width: innerWidth, height: innerHeight };
    const target = opening.bounds;
    if (target && !this.embedded) {
      const centerX = target.x + target.width / 2,
        centerY = target.y + target.height / 2;
      area =
        this.areas.find(
          (r) =>
            centerX >= r.x && centerX < r.x + r.width && centerY >= r.y && centerY < r.y + r.height,
        ) ?? area;
    }
    const rect = opening.compact ? cardBounds(area, target) : area;
    const w = rect.width,
      h = rect.height;
    const place = (node: HTMLElement) => {
      node.dataset.compact = String(opening.compact);
      node.dataset.application = opening.id;
      node.setAttribute("aria-label", `${opening.title} 开屏`);
      Object.assign(node.style, {
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${w}px`,
        height: `${h}px`,
      });
    };
    if (opening.media) {
      const controller = new AbortController();
      this.custom = controller;
      try {
        const asset = await openMedia(opening.media.key, this.motion, controller.signal);
        if (controller.signal.aborted) return;
        const shell = document.createElement("div");
        place(shell);
        shell.className = "room-splash room-custom";
        shell.dataset.scene = "custom";
        asset.node.style.objectFit = opening.media.fit;
        shell.append(asset.node);
        if (!this.embedded) {
          const hint = document.createElement("span");
          hint.textContent = "Esc  跳过";
          shell.append(hint);
        }
        this.view.after(shell);
        const duration = 1000 * clamp(opening.seconds ?? 4, 2, 15);
        shell.animate(
          [
            { opacity: 0 },
            { opacity: 1, offset: (0.15 * 1000) / duration },
            { opacity: 1, offset: 1 - 360 / duration },
            { opacity: 0 },
          ],
          { duration, fill: "both" },
        );
        const finish = () => {
          if (this.disposed || token !== this.token) return;
          this.stop();
          void this.next();
        };
        const timer = window.setTimeout(finish, duration);
        asset.node.addEventListener("error", finish, { once: true });
        controller.signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            asset.node.removeEventListener("error", finish);
            shell.remove();
          },
          { once: true },
        );
        return;
      } catch {
        if (controller.signal.aborted) return;
        controller.abort();
        this.custom = undefined;
        // Moved or undecodable local files fall back to the original opening.
      }
    }
    let character: Rig;
    let plate: HTMLImageElement | null;
    try {
      [character, plate] = await Promise.all([
        rig(provider, 1.65),
        loadScene(provider).catch(() => null),
      ]);
    } catch {
      if (this.disposed || token !== this.token) return;
      this.stop();
      void this.next();
      return;
    }
    if (this.disposed || token !== this.token) return;
    place(this.view);
    this.view.setAttribute("aria-description", roles[provider].intro);
    const dpr = Math.min(window.devicePixelRatio, 1.55, Math.sqrt(2800000 / (w * h)));
    const view = this.view;
    const bg = document.createElement("canvas");
    view.width = bg.width = Math.round(w * dpr);
    view.height = bg.height = Math.round(h * dpr);
    const skyLayer = context2d(bg);
    skyLayer.scale(dpr, dpr);
    const scene = setting(skyLayer, w, h, provider, plate);
    const c = context2d(view);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.imageSmoothingQuality = "high";
    view.dataset.scene = plate ? provider : "fallback";
    view.hidden = false;
    view.dataset.provider = provider;
    const startTime = performance.now();
    const duration = this.motion ? 3.28 : 2.58;
    let last = -100;
    const draw = (now: number) => {
      if (this.disposed || token !== this.token) return;
      const elapsed = (now - startTime) / 1000;
      if (elapsed >= duration) {
        this.stop();
        void this.next();
        return;
      }
      this.frame = requestAnimationFrame(draw);
      if (now - last < 1000 / 45 - 1) return;
      last = now;
      const t = this.motion ? elapsed : 1.35;
      const leave = smooth((elapsed - duration + 0.44) / 0.44);
      view.style.opacity = String(smooth(elapsed / 0.11) * (1 - leave));
      c.drawImage(bg, 0, 0, w, h);
      const { x, y, portrait, center, tall: bodyH, feet: anchor } = scene;
      c.save();
      c.globalAlpha = smooth((t - 0.4) / 0.33);
      character.draw(c, center, anchor, bodyH, {
        ...neutral,
        motion: this.motion,
        time: t * 1000,
        cue: { name: "Greet", progress: Math.min(1, t / 2.5) },
        action: 0.48,
        faceX: -0.5,
        lean: -0.005,
        lift: 0,
      });
      c.restore();
      motes(c, w, h, t, provider);
      title(c, w, h, t, opening, portrait);
      aperture(c, w, h, provider, x, y, t);
      if (this.motion && leave > 0) {
        // Let the actual application show through the opening. No page
        // capture or imitation of the user's interface is needed here.
        c.save();
        const r = Math.max(1, Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) * leave * 1.18);
        const reveal = c.createRadialGradient(x, y, 0, x, y, r);
        reveal.addColorStop(0, "#000");
        reveal.addColorStop(0.65, "#000");
        reveal.addColorStop(0.935, "#0004");
        reveal.addColorStop(1, "#0000");
        c.globalCompositeOperation = "destination-out";
        c.fillStyle = reveal;
        c.fillRect(0, 0, w, h);
        c.restore();
      }
      if (!this.embedded && w >= 375) {
        c.save();
        c.globalAlpha = 0.78 * smooth((t - 0.68) / 0.4) * (1 - leave);
        c.fillStyle = "#fff";
        c.textAlign = "right";
        c.font = `${Math.max(10, Math.min(14, h * 0.023))}px Microsoft YaHei UI, sans-serif`;
        c.fillText("Esc   跳过", w - w * 0.026, h - h * 0.04);
        c.restore();
      }
    };
    this.frame = requestAnimationFrame(draw);
  }
}
