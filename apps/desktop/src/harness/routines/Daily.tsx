import {
  BookMarked,
  Check,
  ChevronRight,
  Clapperboard,
  Eye,
  Footprints,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ScanFace,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Options, type Provider, portrait, providers, roles } from "../model";
import {
  bookKey,
  capacity,
  castOf,
  enabled,
  gallery,
  motionsFor,
  muteKey,
  namesOf,
  readBook,
  type Selection,
  titleOf,
} from "./moments";
import { Player } from "./player";
import "./daily.css";

function Faces({ entry }: { entry: Selection }) {
  return (
    <span className="dm-faces">
      {Array.from(new Set(castOf(entry))).map((who) => (
        <span key={who} style={{ backgroundColor: roles[who].deep }}>
          <img src={portrait(who)} alt="" draggable={false} />
        </span>
      ))}
    </span>
  );
}
const format = (when: number) =>
  new Date(when).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const date = (when: number) =>
  new Date(when).toLocaleDateString("zh-CN", { month: "short", day: "numeric" });
const idOf = (e: Selection) =>
  "clip" in e ? `${e.actor}-${e.clip}` : [e.action, ...e.actors, e.at].join("-");
function presentation(e: Selection) {
  if ("clip" in e)
    return e.clip === "Idle"
      ? "看看她呼吸时肩膀、发梢和衣摆的变化。"
      : "拖动进度条看细节，点「近景」看神情。";
  const [first, second] = e.actors.map((a) => roles[a].name);
  switch (e.action) {
    case "round":
      return "拍一下手就换人追。等她们跑累了，一起趴下睡会儿。";
    case "tag":
      return `${first}和${second}玩起了你追我赶，谁先伸出手？`;
    case "dash":
      return `${first}一口气跑出去，转过身，再慢慢踱回来。`;
    case "sit":
      return `${first}弯下膝盖，找个舒服的姿势坐一会儿。`;
    case "stroll":
      return `${first}走几步，找个舒服的地方坐下歇歇。`;
    case "constellation":
      return "猫猫把星星借给白龙娘，鲸鱼娘给它裹了一层泡泡再送回去。";
    case "littleCloud":
      return `${second}发现${first}困了，轻轻送来一朵云。`;
    case "catchBubble":
      return `鲸鱼娘吹出的泡泡，能飞到${second}手里吗？`;
    case "echoBubble":
      return "上次戳破了鲸鱼娘的泡泡，猫猫决定自己也试一回。";
    case "reading":
      return `${first}的目光飘到窗外，好像在想什么。`;
    case "nap":
      return `${first}慢慢合上了眼。让她睡会儿吧。`;
    case "copy":
      return `${first}先伸了个懒腰，${second}也忍不住跟着做了一遍。`;
    case "letter":
      return `白龙娘折了一架纸飞机，${second}把回信写在了背面。`;
    case "shareRice":
      return `鲸鱼娘终于等到热腾腾的白米饭。她捏了一小团，留给${second}。`;
    case "hello":
      return `${first}先招了招手。等${second}转过头，再轻轻点头。`;
    case "snack":
      return "快到饭点了，鲸鱼娘想起了刚出锅的白米饭。";
    case "stretch":
      return `刚眯了一会儿，${first}要舒展一下。`;
    case "hobby":
      return {
        codex: "白龙娘在掌心画了几个圈，一朵小云慢慢飘了起来。",
        antigravity: "猫猫的目光跟着小星星，从左边跳到右边。",
        deepseek: "鲸鱼娘吹了一串泡泡，这次能数到几颗？",
      }[e.actors[0]];
  }
}

function Screen({ entry, options }: { entry: Selection; options: Options }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const scrub = useRef<HTMLInputElement>(null);
  const timer = useRef<HTMLSpanElement>(null);
  const controller = useRef<Player | null>(null);
  const [state, update] = useState<{ seconds: number; playing: boolean; failed?: boolean }>({
    seconds: 0,
    playing: false,
  });
  const [large, expand] = useState(false);
  const [close, zoom] = useState(false);
  const closeUp = useRef(false);
  const solo = castOf(entry).length === 1;
  const resumeAfterSeek = useRef(false);
  useEffect(() => {
    if (!canvas.current || !line.current || !timer.current || !scrub.current) return;
    const p = new Player(canvas.current, scrub.current, timer.current, line.current, options.fps);
    controller.current = p;
    p.zoom(closeUp.current);
    const animate =
      options.motion && !options.quiet && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    void p.select(entry, animate, update);
    return () => {
      p.destroy();
      controller.current = null;
    };
  }, [entry, options.fps, options.quiet, options.motion]);
  useEffect(() => {
    closeUp.current = close && solo;
    controller.current?.zoom(closeUp.current);
  }, [close, solo]);
  useEffect(() => {
    if (!large) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [large]);
  function restart() {
    controller.current?.seek(0);
    controller.current?.resume();
  }
  function toggle() {
    if (state.playing) controller.current?.pause();
    else controller.current?.resume();
  }
  function release() {
    if (resumeAfterSeek.current) controller.current?.resume();
    resumeAfterSeek.current = false;
  }
  return (
    <article className={`dm-screen${large ? " dm-large" : ""}`} aria-label="片段播放器">
      <div className="dm-cinema">
        <canvas ref={canvas} aria-label={`${namesOf(entry)} · ${titleOf(entry)}`} />
        <span className="dm-subtitle" ref={line} />
        {state.failed && <span className="dm-error">角色载入失败，请重新打开日常。</span>}
        <div className="dm-corner">
          {solo && (
            <button
              type="button"
              title="切换远近"
              aria-pressed={close}
              onClick={() => zoom(!close)}
            >
              <ScanFace size={15} />
              {close ? "全身" : "近景"}
            </button>
          )}
          <button
            type="button"
            aria-label={large ? "缩小画面" : "放大画面"}
            title={large ? "缩小画面 · Esc" : "放大画面"}
            onClick={() => expand(!large)}
          >
            {large ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>
      <div className="dm-bar">
        <button
          type="button"
          aria-label={state.playing ? "暂停" : "播放"}
          disabled={!state.seconds}
          onClick={toggle}
        >
          {state.playing ? (
            <Pause size={17} fill="currentColor" />
          ) : (
            <Play size={17} fill="currentColor" />
          )}
        </button>
        <input
          type="range"
          ref={scrub}
          min={0}
          defaultValue={0}
          step={0.01}
          aria-label="片段进度"
          onPointerDown={() => {
            resumeAfterSeek.current = state.playing;
            controller.current?.pause();
          }}
          onPointerUp={release}
          onPointerCancel={release}
          onChange={(e) => controller.current?.seek(Number(e.target.value))}
        />
        <span ref={timer} />
        <button type="button" title="重新播放" aria-label="重新播放" onClick={restart}>
          <RotateCcw size={17} />
        </button>
      </div>
      <div className="dm-story">
        <div>
          <h2>{titleOf(entry)}</h2>
          <span>{namesOf(entry)}</span>
        </div>
        <p>{presentation(entry)}</p>
      </div>
    </article>
  );
}
const shelves = [
  ["scenes", "日常片段", Clapperboard],
  ["poses", "基础动作", Footprints],
  ["book", "桌面回忆", BookMarked],
] as const;
type Shelf = (typeof shelves)[number][0];

export function Daily({ options }: { options: Options }) {
  const [tab, setTab] = useState<Shelf>("scenes");
  const [actor, choose] = useState<Provider>("codex");
  const [history, read] = useState(readBook);
  const [record, setRecord] = useState(enabled);
  const [confirm, ask] = useState(false);
  const [error, failed] = useState(false);
  const [index, select] = useState("");
  const listRef = useRef<HTMLElement>(null);
  const clips = useMemo(() => motionsFor(actor), [actor]);
  const items: Selection[] = tab === "book" ? history : tab === "poses" ? clips : gallery;
  const chosen = items.find((e) => idOf(e) === index) ?? items[0];
  const [take, replay] = useState(0);
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key === bookKey) {
        read((old) => {
          const known = new Map(old.map((item) => [idOf(item), item]));
          return readBook().map((item) => known.get(idOf(item)) ?? item);
        });
      }
      if (e.key === muteKey) setRecord(enabled());
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  function go(to: Shelf) {
    setTab(to);
    ask(false);
    select(to === "book" && history[0] ? idOf(history[0]) : "");
    listRef.current?.scrollTo(0, 0);
  }
  function opt() {
    try {
      localStorage.setItem(muteKey, record ? "1" : "0");
      setRecord(!record);
    } catch {
      failed(true);
    }
  }
  function clear() {
    try {
      localStorage.removeItem(bookKey);
      read([]);
      ask(false);
    } catch {
      failed(true);
    }
  }
  return (
    <section className="dm">
      <div className="dm-tabs">
        {shelves.map(([key, label, Icon]) => (
          <button type="button" key={key} aria-pressed={key === tab} onClick={() => go(key)}>
            <Icon size={16} />
            {label}
            {key === "book" && history.length > 0 && <small>{history.length}</small>}
          </button>
        ))}
      </div>
      {tab === "poses" && (
        <div className="dm-who">
          {providers.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={actor === k}
              onClick={() => {
                choose(k);
                select("");
                listRef.current?.scrollTo(0, 0);
              }}
            >
              {roles[k].name}
            </button>
          ))}
          <span>每位 {clips.length} 组动作</span>
        </div>
      )}
      {tab === "book" && (
        <div className="dm-privacy">
          <button type="button" role="switch" aria-checked={record} onClick={opt}>
            <span className="dm-check">{record && <Check size={13} />}</span>记下桌面片段
          </button>
          <div />
          {confirm ? (
            <>
              <span>清空本机回忆？</span>
              <button type="button" onClick={() => ask(false)}>
                保留
              </button>
              <button type="button" onClick={clear}>
                确认清空
              </button>
            </>
          ) : (
            history.length > 0 && (
              <button type="button" onClick={() => ask(true)}>
                <Trash2 size={14} />
                清空
              </button>
            )
          )}
        </div>
      )}
      {error && <p role="alert">暂时无法访问本地存储。</p>}
      {chosen ? (
        <div className="dm-layout">
          <Screen entry={chosen} options={options} key={take} />
          <section className="dm-picks" ref={listRef} aria-label="选择片段">
            {items.map((entry, i) => {
              const id = idOf(entry);
              return (
                <button
                  type="button"
                  key={id}
                  aria-pressed={chosen === entry}
                  onClick={() => {
                    select(id);
                    if (chosen === entry) replay(take + 1);
                  }}
                >
                  {tab === "poses" ? (
                    <small className="dm-order">{String(i + 1).padStart(2, "0")}</small>
                  ) : (
                    <Faces entry={entry} />
                  )}
                  <span>
                    <strong>{titleOf(entry)}</strong>
                    {tab !== "poses" && "at" in entry && (
                      <small>
                        {entry.at ? `${date(entry.at)}　${format(entry.at)}` : namesOf(entry)}
                      </small>
                    )}
                  </span>
                  {chosen === entry ? (
                    <Play size={14} fill="currentColor" />
                  ) : (
                    <ChevronRight size={14} />
                  )}
                </button>
              );
            })}
          </section>
        </div>
      ) : (
        <div className="dm-blank">
          <div>
            <BookMarked size={30} />
            <h2>{record ? "等她们玩完第一场" : "回忆已暂停"}</h2>
            <p>
              {record
                ? "在共居室点「三人同屏」，让空闲的伙伴留在桌面。她们玩完后，再回这里看看。"
                : "可以继续看日常和基础动作。重新开启后，新的片段才会留下来。"}
            </p>
          </div>
        </div>
      )}
      <p className="dm-foot">
        <Eye size={15} />
        {tab === "book"
          ? "只保留本机最近 " +
            capacity +
            " 段的时间、角色顺序和动作。回看时重新演一遍，不录屏，不读取对话。"
          : tab === "poses"
            ? "前四项为全身逐帧动作，其他动作由 Live2D 模型演出。回看不会打断桌面伙伴。"
            : "在桌面上，空闲的伙伴会自己玩。把她们放近些，等一会儿就能看到互动。"}
      </p>
    </section>
  );
}
