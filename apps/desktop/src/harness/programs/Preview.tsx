import { Aperture, ArrowUp, Moon, Play, Sparkle, Sun, Theater, Waves } from "lucide-react";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { sprite } from "../api";
import { context2d } from "../canvas";
import { type Options, type Pack, portrait, roles, scenery } from "../model";
import { flight, type Launch, type Partner, response, starPainter } from "../relay";
import { neutral, rig } from "../rig";
import { Splash } from "../splash";
import { Theatre } from "../theatre/Theatre";
import { MediaView } from "./MediaView";
import type { Design } from "./types";

type Props = {
  name: string;
  conversation: boolean;
  design: Design;
  options: Options;
  pack?: Pack;
  replay: number;
  play: () => void;
};
type Delivery = Launch & { at: number };
function Companion({
  design,
  pack,
  options,
  launch,
}: Pick<Props, "design" | "pack" | "options"> & {
  launch?: Delivery;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const star = useRef<HTMLCanvasElement>(null);
  const [turn, act] = useState(0);
  const [failed, fail] = useState(false);
  const role = design.pet.role;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    fail(false);
    const c = context2d(canvas);
    let gone = false,
      frame = 0;
    const animate = options.motion && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = star.current;
    const paintStar = target && animate && launch ? starPainter(target) : undefined;
    const load = async () => {
      const actor = pack ? null : await rig(role);
      const guest = pack ? await sprite(pack.key) : null;
      if (gone) return;
      const measure = () => {
        canvas.width = 296;
        canvas.height = 430;
      };
      measure();
      const start = performance.now();
      let passing = !!paintStar;
      let last = -Infinity;
      const paint = (now: number) => {
        if (gone) return;
        if (animate) frame = requestAnimationFrame(paint);
        if (document.hidden || now - last < (passing ? 31 : 55)) return;
        last = now;
        const t = now - start;
        let reaction: ReturnType<typeof response> | undefined;
        if (passing && paintStar && target && launch && target.parentElement) {
          const box = target.parentElement.getBoundingClientRect();
          const pet = canvas.getBoundingClientRect();
          const unit = Math.min(pet.width / 296, pet.height / 430);
          const receiver: Partner = {
            id: "preview",
            provider: pack ? null : role,
            x: pet.left - box.left + pet.width / 2,
            y: pet.top - box.top + pet.height / 2 + 206 * unit,
            height: pack ? ((260 * pack.height) / pack.width) * unit : 380 * unit,
          };
          const pass = flight([receiver], Math.max(0, now - launch.at), launch);
          if (pass) {
            paintStar(pass, Math.max(0.62, Math.min(1, receiver.height / 215)));
            reaction = response(receiver, pass);
          } else {
            target.hidden = true;
            passing = false;
          }
        }
        c.clearRect(0, 0, 296, 430);
        if (actor)
          actor.draw(c, 148, 421, 380, {
            ...neutral,
            ...reaction,
            bounce: reaction?.catchNow ?? 0,
            motion: animate,
            time: t,
            cue:
              !reaction && t < 2500
                ? { name: turn % 2 ? "Delight" : "Greet", progress: t / 2500 }
                : undefined,
          });
        if (guest && pack) {
          const w = 260,
            h = (260 * pack.height) / pack.width;
          const i = Math.floor(t / 205) % 6;
          c.drawImage(
            guest,
            i * pack.width,
            0,
            pack.width,
            pack.height,
            148 - w * 0.5,
            420 - h,
            w,
            h,
          );
        }
      };
      paint(start);
    };
    load().catch(() => {
      if (!gone) fail(true);
    });
    return () => {
      gone = true;
      if (target) target.hidden = true;
      cancelAnimationFrame(frame);
    };
  }, [role, pack, options.motion, turn, launch]);
  return (
    <>
      <button
        className="pr-pet"
        type="button"
        aria-label={`和${pack?.name ?? roles[role].name}打招呼`}
        onClick={() => act(turn + 1)}
      >
        <canvas ref={ref} hidden={failed} />
        {failed && <span>宠物载入失败</span>}
      </button>
      {launch && <canvas ref={star} className="pr-gift" aria-label="桌宠接星星" hidden />}
    </>
  );
}

export function Preview({ name, conversation, design, options, pack, replay, play }: Props) {
  const frame = useRef<HTMLElement>(null);
  const [light, illuminate] = useState(false);
  const [invited, invite] = useState(false);
  const [delivery, setDelivery] = useState<Delivery>();
  const exit = useCallback(() => {
    setDelivery(undefined);
    invite(false);
  }, []);
  const { role, enabled } = design.background;
  const { compact, opening, openingMedia, openingSeconds, backgroundMedia } = design;
  // Dragging the time slider must not start a new decoder on every step.
  const duration = useEffectEvent(() => openingSeconds);
  const skin = enabled && conversation && !design.chatOnly;
  const Mark = role === "codex" ? Aperture : role === "deepseek" ? Waves : Sparkle;
  const placement =
    design.position === "auto" ? (conversation ? "left" : "right") : design.position;
  useEffect(() => {
    exit();
    const el = frame.current;
    if (!el || !replay || !opening.enabled) return;
    const player = new Splash(el, true);
    player.area = { x: 0, y: 0, width: el.clientWidth, height: el.clientHeight };
    player.enqueue(
      {
        role: opening.role,
        title: name,
        id: "preview",
        compact,
        media: openingMedia,
        seconds: duration(),
      },
      options.motion,
    );
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") player.skip();
    };
    window.addEventListener("keydown", key);
    return () => {
      player.dispose();
      window.removeEventListener("keydown", key);
    };
  }, [replay, opening.role, opening.enabled, openingMedia, compact, options.motion, name, exit]);
  useEffect(() => {
    if (!delivery) return;
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape") exit();
    };
    window.addEventListener("keydown", cancel);
    window.addEventListener("blur", exit);
    return () => {
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("blur", exit);
    };
  }, [delivery, exit]);
  const style = {
    "--wallOpacity": (design.opacity ?? options.opacity) / 100,
    "--wallScale": (design.zoom ?? 100) / 100,
    "--wallTint": roles[role].accent,
    "--wallScene": `url("${scenery(role)}")`,
    "--skyFocus": role === "codex" ? "61%" : "55%",
    "--letter": role === "codex" ? "#ffcf78" : role === "deepseek" ? "#54e1da" : "#f8a5d2",
    "--letter-dark": role === "codex" ? "#976133" : role === "deepseek" ? "#0b778a" : "#8b426c",
    "--plate": light
      ? role === "codex"
        ? "#b4ccd0"
        : role === "deepseek"
          ? "#9acfe8"
          : "#d1bbe6"
      : role === "codex"
        ? "#10455a"
        : role === "deepseek"
          ? "#123762"
          : "#432c61",
  } as CSSProperties;
  const original = (
    <div className={`pr-wall at-${placement}`}>
      <img src={portrait(role)} alt={`${roles[role].name}背景`} draggable={false} />
    </div>
  );
  return (
    <div className="pr-show">
      <section
        className={`pr-scene${light ? " sun" : ""}`}
        style={style}
        ref={frame}
        aria-label="应用装扮效果预览"
      >
        <div
          className={`pr-paper${conversation ? " pr-client" : ""}${skin ? " pr-themed" : ""}`}
          data-theme-role={role}
        >
          <div className="pr-frame">
            <i />
            <i />
            <i />
            <span>{name}</span>
          </div>
          {conversation && (
            <aside className="pr-rail" aria-hidden="true">
              <span>＋ 新聊天</span>
              <span>观星手记</span>
              <i />
              <i />
              {skin && <Mark strokeWidth={0.55} />}
            </aside>
          )}
          <div className={`pr-mock${conversation ? " pr-chat" : ""}`}>
            {enabled &&
              (backgroundMedia ? (
                <MediaView
                  choice={backgroundMedia}
                  motion={options.motion && !options.quiet && !invited}
                  fallback={original}
                />
              ) : (
                original
              ))}
            {conversation ? (
              <div className="pr-example" aria-hidden="true">
                <span>今晚能看见星星吗？</span>
                <p>看窗外，云散了。</p>
                <code>sky.clear()</code>
                <div>
                  一起工作 <ArrowUp size={12} />
                </div>
              </div>
            ) : (
              <div className="pr-letter" aria-hidden="true">
                <h3>观星手记</h3>
                <p>
                  今夜云层很薄。
                  <br />
                  一颗星从窗外飞来，
                  <br />
                  在掌心停了一会儿。
                </p>
                <i />
                <i />
                <i />
              </div>
            )}
          </div>
        </div>
        {design.pet.enabled && !invited && (
          <Companion options={options} design={design} pack={pack} launch={delivery} />
        )}
        {invited && conversation && (
          <Theatre
            key={role}
            role={role}
            options={options}
            onExit={exit}
            gift={
              design.pet.enabled && !options.quiet
                ? {
                    facing: 1,
                    send: (point) => {
                      setDelivery({ ...point, at: performance.now() });
                      invite(false);
                    },
                  }
                : undefined
            }
          />
        )}
      </section>
      <div className="pr-viewbar">
        <button
          type="button"
          className="hh-link"
          onClick={() => {
            exit();
            illuminate(!light);
          }}
        >
          {light ? <Moon size={15} /> : <Sun size={15} />}
          {light ? "深色示例" : "浅色示例"}
        </button>
        {conversation && (
          <button
            type="button"
            className="hh-subtle pr-invite"
            aria-pressed={invited}
            onClick={() => {
              setDelivery(undefined);
              invite(!invited);
            }}
          >
            <Theater size={16} />
            {invited ? "收起剧场" : "小剧场"}
          </button>
        )}
        <button type="button" className="hh-subtle" disabled={!opening.enabled} onClick={play}>
          <Play size={14} fill="currentColor" />
          预览开屏
        </button>
      </div>
    </div>
  );
}
