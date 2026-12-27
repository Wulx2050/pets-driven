import { type MouseEventHandler, type ReactNode, useEffect, useRef, useState } from "react";
import { Movement } from "./body/movement";
import { context2d } from "./canvas";
import { clamp } from "./life";
import { type Options, type Provider, providers, roles } from "./model";
import { drawPass, flight, response } from "./relay";
import { type Rig, rig } from "./rig";
import { Day } from "./routines/day";
import { draw } from "./routines/paint";
import type { Friend } from "./routines/score";

const invitations = {
  codex: "接好，别让它掉进云里。",
  antigravity: "看我把星星拨过去！",
  deepseek: "给星星套个小泡泡。",
};
type Props = {
  options: Options;
  children: (k: Provider, touch: MouseEventHandler<HTMLButtonElement>) => ReactNode;
};
export function Observatory({ options, children }: Props) {
  const sky = useRef<HTMLCanvasElement>(null);
  const cue = useRef<{ first: Provider; at: number } | null>(null);
  const [line, speak] = useState("");
  const [daily, describe] = useState("");
  const [loaded, ready] = useState(false);
  const { quiet, motion, fps, socials } = options;
  const timer = useRef(0);
  const hit = useRef<(x: number, y: number) => Provider | undefined>(() => undefined);
  const waking = useRef(false);
  const interact = (first: Provider) => {
    const delay = waking.current ? 980 : 0;
    cue.current = { first, at: performance.now() + delay };
    speak(invitations[first]);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => speak(""), 2300 + delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const canvas = sky.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    const c = context2d(canvas);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let models: Rig[] = [];
    let id = 0,
      stopped = false,
      visible = true;
    let last = -Infinity,
      w = 0,
      h = 0,
      ratio = 1;
    const day = new Day();
    let lastTitle = "";
    let current: Friend[] = [];
    let painted: Friend[] = [];
    const trips = providers.map(() => new Movement());
    hit.current = (x, y) => {
      for (let i = painted.length - 1; i >= 0; i--) {
        const point = painted[i],
          model = models[i];
        const u = ((x - point.x) * model.height) / (point.height * model.width) + 0.5;
        const v = (y - point.y) / point.height + 1;
        if (model.opaque(u, v)) return point.provider;
      }
    };
    describe("");
    let mouse: { x: number; y: number } | null = null;
    const move = (e: PointerEvent) => {
      const b = canvas.getBoundingClientRect();
      mouse = e.clientY > b.bottom ? null : { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    const leave = () => {
      mouse = null;
    };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    const frame = (now: number) => {
      id = 0;
      if (stopped || !visible || document.hidden || !models.length || !w || !h) return;
      const animate = motion && !reduce.matches;
      if (animate) id = requestAnimationFrame(frame);
      const freq = cue.current || mouse || day.active ? Math.min(30, fps) : quiet ? 10 : 15;
      if (now - last < 1000 / freq - 1) return;
      last = now;
      const signal = animate ? cue.current : null;
      const begin = signal ? providers.indexOf(signal.first) : 0;
      const scene = day.tick(now, current, {
        social: socials,
        hour: new Date().getHours(),
        blocked: !!signal || quiet || !animate,
      });
      const poses = current.map((p, i) => {
        const d = scene?.directions.get(p.id);
        if (!animate || quiet) {
          trips[i].reset();
          return undefined;
        }
        return trips[i].visit(
          p.provider,
          p.height,
          p,
          now,
          d?.position ? { position: d.position, body: d.body } : undefined,
          false,
          false,
        );
      });
      waking.current = poses.some((d) => d?.body?.clip === "rest");
      painted = current.map((p, i) => ({ ...p, ...poses[i]?.position }));
      const party = socials
        ? [...painted.slice(begin), ...painted.slice(0, begin)]
        : [painted[begin]];
      const pass = signal ? flight(party, now - signal.at) : undefined;
      if (cue.current && !pass && now >= cue.current.at) cue.current = null;
      const title = scene?.title ?? "";
      if (title !== lastTitle) {
        lastTitle = title;
        canvas.dataset.activity = scene?.action ?? "";
        describe(title);
      }
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, w, h);
      if (animate && !quiet) {
        for (let j = 0; j < 28; j++) {
          const phase = (j * 0.413 + now / (8700 + j * 200)) % 1;
          c.globalAlpha = 0.74 * Math.sin(phase * Math.PI);
          c.fillStyle = j % 3 ? "#fffad4" : "#aceaff";
          c.beginPath();
          c.arc(
            w * ((0.21 + j * 0.61135) % 1) + 6 * Math.sin(j + phase * 4),
            h * (0.92 - phase * 0.78),
            0.5 + (j % 4) * 0.24,
            0,
            Math.PI * 2,
          );
          c.fill();
        }
        c.globalAlpha = 1;
      }
      for (const [i, p] of painted.entries()) {
        const look = pass && party.includes(p) ? response(p, pass) : undefined;
        const habit = scene?.directions.get(p.id);
        const over = !!mouse && Math.abs(mouse.x - p.x) < w / 6;
        const accent = roles[providers[i]].accent;
        const shimmer = look?.catchNow || 0;
        c.save();
        c.translate(p.x, p.y);
        const s = p.height;
        if (!poses[i]?.body) {
          const halo = c.createRadialGradient(0, -s * 0.46, 1, 0, -s * 0.46, s * 0.51);
          halo.addColorStop(0, accent + (over || shimmer ? "8c" : "42"));
          halo.addColorStop(1, `${accent}00`);
          c.fillStyle = halo;
          c.fillRect(-s * 0.56, -s, s * 1.12, s * 1.05);
        }
        c.save();
        c.scale(1, 0.095);
        const shadow = c.createRadialGradient(0, 0, 1, 0, 0, s * 0.31);
        shadow.addColorStop(0, "#020c2ce0");
        shadow.addColorStop(1, "#020d2700");
        c.fillStyle = shadow;
        c.fillRect(-s * 0.34, -s * 0.33, s * 0.68, s * 0.66);
        c.restore();
        if (over || shimmer > 0) {
          c.beginPath();
          c.ellipse(0, 0, s * (0.24 + shimmer * 0.05), s * 0.028, 0, 0, 2 * Math.PI);
          c.strokeStyle = `${accent}be`;
          c.lineWidth = 1.2;
          c.stroke();
        }
        const t = now + 1356 * i;
        const gx = mouse ? clamp((mouse.x - p.x) / 150, -1, 1) : 0;
        const gy = mouse ? clamp((mouse.y - (p.y - s * 0.87)) / 110, -1, 1) : 0;
        models[i].draw(c, 0, 0, s, {
          time: t,
          motion: animate,
          body: poses[i]?.body,
          cue: habit?.cue,
          faceX: look?.faceX ?? habit?.faceX ?? gx,
          faceY: look?.faceY ?? habit?.faceY ?? gy,
          lean: look?.lean ?? habit?.lean ?? (quiet ? 0 : Math.sin(t * 0.00141) * 0.01),
          action: look?.action ?? (over ? 0.32 : 0.07),
          relish: shimmer * 0.72,
          bounce: shimmer * 1.8,
          lift: (shimmer * 0.024 + (habit?.lift ?? 0)) * s,
        });
        c.restore();
      }
      if (scene) for (const item of scene.props) draw(c, item);
      if (pass) drawPass(c, pass, clamp(h / 225, 0.84, 1.28));
    };
    const request = () => {
      if (id) cancelAnimationFrame(id);
      last = -Infinity;
      if (!visible || document.hidden) {
        id = 0;
        mouse = null;
        cue.current = null;
        day.stop(performance.now(), 3200);
        return;
      }
      id = requestAnimationFrame(frame);
    };
    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      if (day.active) day.stop(performance.now(), 1500);
      for (const trip of trips) trip.reset();
      const roam =
        motion &&
        !quiet &&
        !reduce.matches &&
        models.length === 3 &&
        models.every((r) => r.cells.ready);
      current = providers.map((k, i) => ({
        id: k,
        provider: k,
        x: ((i + 0.5) * w) / 3,
        top: 13,
        area: roam ? { x: 0, y: 0, width: w, height: h } : undefined,
        y: h * 0.945,
        height: Math.min(h * 0.83, w / 3.84) * (i === 1 ? 0.968 : 1),
      }));
      request();
    };
    const bounds = new ResizeObserver(resize);
    bounds.observe(canvas);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      request();
    });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", request);
    reduce.addEventListener("change", request);
    void Promise.all(providers.map((k) => rig(k, 1, true)))
      .then((all) => {
        if (stopped) return;
        models = all;
        resize();
        ready(true);
        if (motion && !quiet)
          void Promise.all(all.map((r) => r.cells.prepare())).then(() => {
            if (!stopped) resize();
          });
      })
      .catch(() => ready(false));
    return () => {
      stopped = true;
      hit.current = () => undefined;
      waking.current = false;
      cancelAnimationFrame(id);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", request);
      reduce.removeEventListener("change", request);
      observer.disconnect();
      bounds.disconnect();
      cue.current = null;
    };
  }, [motion, fps, quiet, socials]);
  return (
    <section
      className={loaded ? "hh-observatory ready" : "hh-observatory"}
      aria-label="共居室观景台"
    >
      <canvas className="hh-sky" role="img" aria-label="白龙娘、猫猫和鲸鱼娘在观景台上" ref={sky} />
      <div className="hh-cards">
        {providers.map((k) =>
          children(k, (e) => {
            // Keyboard shortcuts belong to the labelled card. A pointer may
            // land on a visitor who has crossed into a different column.
            const box = sky.current?.getBoundingClientRect();
            const role =
              e.detail && box ? hit.current(e.clientX - box.left, e.clientY - box.top) : undefined;
            interact(role ?? k);
          }),
        )}
      </div>
      <span className={line ? "hh-invite talking" : "hh-invite"} aria-live="polite">
        {line || daily || (motion && socials ? "点击角色传星" : "点击角色打个招呼")}
      </span>
    </section>
  );
}
