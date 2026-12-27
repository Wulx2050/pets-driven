import {
  ArrowLeft,
  AudioLines,
  ChevronRight,
  Eye,
  EyeOff,
  Music2,
  Send,
  Sparkles,
  UsersRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Facing } from "../body/stride";
import { context2d } from "../canvas";
import type { MotionName } from "../live2d/motion";
import { type Options, type Provider, providers, roles, scenery, type WorkArea } from "../model";
import type { Launch } from "../relay";
import { type Rig, rig } from "../rig";
import { ensemble } from "./ensemble";
import { footlight, gleams, light, metal } from "./lights";
import {
  type Act,
  constellations,
  dancing,
  duration,
  ease,
  perform,
  releaseMs,
  releasePoint,
} from "./score";
import { conversation } from "./script";
import "./theatre.css";

export type Invitation = { role: Provider; bounds: WorkArea; pet?: string };
export type Gift = { facing: Facing; send: (star: Launch) => void };
type Props = {
  role: Provider;
  options: Pick<Options, "motion" | "fps">;
  onExit: () => void;
  gift?: Gift;
};
const song = { codex: "云端圆舞", antigravity: "失重的拍子", deepseek: "浪花与月光" };
const opening = () => ({ act: "invite" as Act, count: 0, at: performance.now() });
const stills = [1680, 2450, 3180, 4370, 5740, 7290, 8030, 9020, 10230, 12500, 14300];

export function Theatre({ role, options, onExit, gift }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const speech = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLAudioElement | null>(null);
  const delivery = useRef<Gift | undefined>(undefined);
  const toward = gift?.facing ?? 1;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sound, setSound] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [page, setPage] = useState(0);
  const [trio, setTrio] = useState(false);
  const gesture = useRef<{ name: MotionName; start: number } | null>(null);
  const state = useRef(opening());
  const cast = useRef(new Map<Provider, Rig>());
  const [{ act, count }, setScene] = useState(state.current);
  const glance = useRef<[number, number]>([0, 0]);
  const motion = options.motion && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const story = conversation(role, act, trio);
  const line = story[page] ?? story[0];
  const isPlaying = dancing(act) || act === "stars" || act === "gift";
  const canGive = motion && act === "wish" && !!gift;
  const constellation = constellations[role];
  const target = constellation[Math.min(count, constellation.length - 1)];

  const reply = () => {
    setHidden(false);
    const next = (page + 1) % story.length;
    setPage(next);
    gesture.current = { name: story[next].cue, start: performance.now() };
  };

  const syncSound = useCallback((audible: boolean) => {
    track.current?.pause();
    if (!audible || !dancing(state.current.act)) return;
    track.current ??= new Audio("/scenes/gleam.mp3");
    const audio = track.current;
    const offset = (performance.now() - state.current.at) / 1000;
    audio.volume = 0.38;
    audio.currentTime = Math.max(0, Math.min(15.98, offset));
    void audio.play().catch((err: Error) => {
      if (err.name !== "AbortError") setSound(false);
    });
  }, []);

  const go = useCallback(
    (next: Act, n = 0) => {
      if (next !== "gift") delivery.current = undefined;
      const scene = { act: next, count: n, at: performance.now() };
      state.current = scene;
      setScene(scene);
      setHidden(false);
      setPage(0);
      gesture.current = null;
      syncSound(sound);
    },
    [sound, syncSound],
  );

  const dance = async (together: boolean) => {
    const needed = together ? providers : [role];
    setReady(false);
    try {
      await Promise.all(
        needed.map(async (k) => {
          const performer = cast.current.get(k) ?? (await rig(k));
          if (!performer.cells.ready) await performer.cells.prepare();
          cast.current.set(k, performer);
        }),
      );
      if (!canvas.current) return;
      setTrio(together);
      go(together ? "trio" : "dance");
    } catch {
      setFailed(true);
    } finally {
      if (canvas.current) setReady(true);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      track.current?.pause();
    };
  }, [onExit]);

  useEffect(() => {
    const node = canvas.current;
    const caption = speech.current;
    if (!node || !caption) return;
    const ctx = context2d(node);
    let closed = false,
      frame = 0,
      last = -Infinity;
    let width = 0,
      height = 0,
      dialogue = 0;
    const fps = Math.max(12, Math.min(30, options.fps || 30));
    const resize = () => {
      width = node.clientWidth;
      height = node.clientHeight;
      const label = caption.querySelector<HTMLElement>(".vn-name");
      dialogue = caption.offsetHeight + Math.max(0, -(label?.offsetTop ?? 0));
      const density = Math.min(devicePixelRatio, 2, 1800 / Math.max(width, height));
      node.width = Math.max(1, Math.round(density * width));
      node.height = Math.max(1, Math.round(density * height));
      ctx.setTransform(
        node.width / Math.max(1, width),
        0,
        0,
        node.height / Math.max(1, height),
        0,
        0,
      );
      last = -Infinity;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    observer.observe(caption);
    resize();
    const init = async () => {
      const actor = await rig(role);
      if (closed) return;
      if (motion) await actor.cells.prepare();
      if (closed) return;
      const start = performance.now();
      cast.current.set(role, actor);
      state.current.at = start;
      setReady(true);
      let previous = state.current;
      const paint = (now: number) => {
        if (closed) return;
        frame = requestAnimationFrame(paint);
        if (document.hidden || width < 2 || height < 2) return;
        const scene = state.current;
        let ms = Math.max(0, now - scene.at);
        if (dancing(scene.act)) {
          if (!motion) ms = stills[scene.count];
          const audio = track.current;
          if (audio && !audio.paused && audio.currentTime > 0 && ms < duration + 500)
            ms = audio.currentTime * 1000;
          if (ms >= duration) {
            state.current = { act: "bow", count: 0, at: now };
            setScene(state.current);
            audio?.pause();
            return;
          }
        }
        if (scene === previous && ((!motion && last >= 0) || now - last < 1000 / fps - 1)) return;
        previous = scene;
        last = now;
        const mark = {
          ...scene,
          ms,
          role,
          motion,
          glance: glance.current,
          toward: delivery.current?.facing ?? toward,
        };
        ctx.clearRect(0, 0, width, height);
        if (scene.act === "trio") {
          const company = ensemble(mark, width, height, dialogue);
          const center = company[2];
          light(
            ctx,
            width,
            height,
            mark,
            { ...center, cx: width / 2, size: Math.min(height * 0.73, width * 0.74) },
            now - start,
          );
          for (const dancer of company) {
            if (dancer.opacity <= 0) continue;
            ctx.save();
            ctx.globalAlpha = dancer.opacity;
            footlight(ctx, dancer.role, dancer);
            cast.current
              .get(dancer.role)
              ?.draw(ctx, dancer.cx, dancer.floor, dancer.size, dancer.pose);
            gleams(ctx, width, height, { ...mark, role: dancer.role }, dancer);
            ctx.restore();
          }
          return;
        }
        const step = perform(
          { ...mark, motion: motion || dancing(scene.act) },
          width,
          height,
          dialogue,
        );
        const beat = gesture.current;
        if (motion && beat && !step.pose.body && now - beat.start < 1870)
          step.pose.cue = { name: beat.name, progress: Math.max(0, (now - beat.start) / 1870) };
        const giving = scene.act === "gift" && delivery.current;
        if (giving && ms >= releaseMs) {
          delivery.current = undefined;
          giving.send(releasePoint(role, giving.facing, step));
          return;
        }
        ctx.save();
        if (giving) {
          const alpha = 1 - ease((ms - 620) / (releaseMs - 620));
          node.parentElement?.style.setProperty("--curtain", String(alpha));
          ctx.globalAlpha = alpha;
        }
        light(ctx, width, height, mark, step, now - start);
        footlight(ctx, role, step);
        if (scene.act !== "dance" && !giving) gleams(ctx, width, height, mark, step);
        actor.draw(ctx, step.cx, step.floor, step.size, step.pose);
        ctx.restore();
        if (scene.act === "dance" || giving) gleams(ctx, width, height, mark, step);
      };
      paint(start);
    };
    init().catch(() => {
      if (!closed) setFailed(true);
    });
    return () => {
      closed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [motion, options.fps, role, toward]);

  const audioLabel = sound ? "关闭舞曲声音" : "开启舞曲声音";
  const eyeLabel = hidden ? "显示对白" : "隐藏对白";
  const style = {
    "--stage-metal": metal[role],
    "--stage-back": `url("${scenery(role)}")`,
    "--stage-focus": role === "codex" ? "61%" : "55%",
  } as CSSProperties;
  return (
    <section
      className="vn-stage"
      aria-label={`${roles[role].name}的小剧场`}
      style={style}
      data-role={role}
      data-act={act}
      data-motion={motion}
      data-ready={ready}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        glance.current = [
          (2 * (e.clientX - r.left)) / r.width - 1,
          (e.clientY - r.top) / r.height - 0.4,
        ];
      }}
      onPointerLeave={() => {
        glance.current = [0, 0];
      }}
    >
      <canvas ref={canvas} className="vn-art" aria-label={roles[role].name} />
      <div className="vn-crest">
        {dancing(act) ? <AudioLines /> : <Sparkles />}
        {act === "trio"
          ? "星光三重奏"
          : act === "dance"
            ? song[role]
            : act === "stars"
              ? "接星星"
              : act === "gift"
                ? "送出星光"
                : `${roles[role].theme} · 幕间`}
      </div>
      <div className="vn-tools">
        {motion && (
          <button
            type="button"
            aria-label={audioLabel}
            title={audioLabel}
            aria-pressed={sound}
            onClick={() => {
              syncSound(!sound);
              setSound(!sound);
            }}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
        )}
        {!isPlaying && (
          <button
            type="button"
            aria-label={eyeLabel}
            title={eyeLabel}
            onClick={() => setHidden(!hidden)}
          >
            {hidden ? <Eye /> : <EyeOff />}
          </button>
        )}
        {isPlaying && (
          <button type="button" aria-label="回到选择" title="回到选择" onClick={() => go("invite")}>
            <ArrowLeft />
          </button>
        )}
        <button type="button" aria-label="退出小剧场" title="退出小剧场  Esc" onClick={onExit}>
          <X />
        </button>
      </div>
      {!ready && (
        <div className="vn-loading" role="status">
          {failed ? "角色暂时无法出场" : "幕布正在升起…"}
        </div>
      )}
      {act === "stars" && (
        <>
          <button
            className="vn-star"
            type="button"
            aria-label={`接住第${count + 1}颗星`}
            style={{ left: `${target[0] * 100}%`, top: `${target[1] * 100}%` }}
            onClick={() => go(count + 1 === constellation.length ? "wish" : "stars", count + 1)}
          >
            <svg viewBox="0 0 80 80" aria-hidden="true">
              <circle
                cx="40"
                cy="40"
                r="35"
                fill="none"
                stroke="currentColor"
                strokeDasharray="2 5"
              />
              <path fill="currentColor" d="M40 5Q43 35 70 40Q43 45 40 75Q37 45 10 40Q37 35 40 5Z" />
              <path fill="white" d="M40 22L44 36L54 40L44 44L40 58L36 44L26 40L36 36Z" />
            </svg>
          </button>
          <div className="vn-count" role="status">
            点亮星星{" "}
            <b>
              {count} / {constellation.length}
            </b>
          </div>
        </>
      )}
      {dancing(act) && motion && (
        <div className="vn-timeline" aria-hidden="true">
          <i />
        </div>
      )}
      {dancing(act) && !motion && (
        <button
          type="button"
          className="vn-step"
          onClick={() => (count + 1 < stills.length ? go(act, count + 1) : go("bow"))}
        >
          {count + 1 < stills.length ? "下一拍" : "谢幕"} · {count + 1} / {stills.length}
        </button>
      )}
      {!isPlaying && ready && (
        <button
          type="button"
          className="vn-secret"
          aria-label={`轻触${roles[role].name}`}
          onClick={reply}
        />
      )}
      <div
        ref={speech}
        className="vn-speech"
        data-away={hidden || isPlaying || !ready}
        aria-hidden={hidden || isPlaying || !ready}
      >
        <div className="vn-script">
          <div className="vn-name">
            {roles[role].name}
            <button
              className="vn-reply"
              type="button"
              onClick={reply}
              disabled={!ready || isPlaying || hidden}
            >
              {line.reply}
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          <div className="vn-words" aria-live="polite">
            {line.words}
          </div>
        </div>
        <div className="vn-choices">
          <button
            type="button"
            disabled={!ready || isPlaying || hidden}
            onClick={() => {
              if (canGive) {
                delivery.current = gift;
                go("gift", constellation.length);
              } else void dance(false);
            }}
          >
            {canGive ? <Send /> : <Music2 />}
            {canGive ? "送给桌宠" : !motion ? "舞步分解" : act === "bow" ? "再来一支" : "一起跳舞"}
          </button>
          <button
            type="button"
            disabled={!ready || isPlaying || hidden}
            onClick={() => void dance(true)}
          >
            <UsersRound />
            三人合舞
          </button>
          <button
            type="button"
            disabled={!ready || isPlaying || hidden}
            onClick={() => go("stars")}
          >
            <Sparkles />
            {act === "wish" ? "再玩一次" : "接星星"}
          </button>
        </div>
      </div>
    </section>
  );
}

export function showInterlude(
  host: HTMLElement,
  invitation: Invitation,
  options: Options,
  exit: () => void,
  gift?: Gift,
) {
  const { x, y, width, height } = invitation.bounds;
  const box = document.createElement("div");
  box.className = "vn-window";
  Object.assign(box.style, {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  host.append(box);
  const root = createRoot(box);
  root.render(<Theatre role={invitation.role} options={options} onExit={exit} gift={gift} />);
  return {
    contains: (p: { x: number; y: number }) =>
      p.x >= x && p.x < x + width && p.y >= y && p.y < y + height,
    dispose() {
      root.unmount();
      box.remove();
    },
  };
}
