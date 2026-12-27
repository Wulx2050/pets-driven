import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  Eye,
  EyeOff,
  Footprints,
  Heart,
  Layers,
  Monitor,
  MoonStar,
  MousePointer2,
  Music2,
  Orbit,
  PanelsTopLeft,
  PawPrint,
  Play as PlayIcon,
  Plus,
  Power,
  Radio,
  RefreshCw,
  ScanFace,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volleyball,
  X,
} from "lucide-react";
import {
  type ComponentType,
  type CSSProperties,
  type MouseEventHandler,
  useEffect,
  useRef,
  useState,
} from "react";
import { control, listPacks, native, on, snapshot, sprite } from "./api";
import { context2d } from "./canvas";
import { GroupButton, LimitsPanel, Sessions } from "./DisplayControls";
import {
  type Action,
  defaults,
  emptyView,
  groupOf,
  labelOf,
  type Options,
  type Pack,
  type Phase,
  type Play,
  type Provider,
  phases,
  portrait,
  providers,
  type Resident,
  roles,
  sourceOf,
  type View,
} from "./model";
import { Observatory } from "./Observatory";
import { ProgramRoom } from "./programs/ProgramRoom";
import { intro } from "./programs/types";
import { Daily } from "./routines/Daily";
import "./home.css";

type Icon = ComponentType<{ size?: number; strokeWidth?: number }>;
type Cmd = (action: Action) => Promise<void>;
type Base = { view: View; send: Cmd };
const tabs = [
  ["home", "共居室", Orbit],
  ["programs", "应用装扮", PanelsTopLeft],
  ["daily", "她们的日常", Clapperboard],
  ["sessions", "会话", Radio],
  ["library", "宠物库", PawPrint],
  ["settings", "偏好设置", Settings2],
] as const;
type Tab = (typeof tabs)[number][0] | "about";
const css = (provider: Provider) =>
  ({ "--glow": roles[provider].accent, "--deep": roles[provider].deep }) as CSSProperties;
function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 44 44" className="hh-mark" fill="none">
      <circle cx="22" cy="22" r="15" stroke="currentColor" opacity=".54" />
      <ellipse
        cx="22"
        cy="22"
        rx="21"
        ry="8"
        transform="rotate(-33 22 22)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M22 8Q23 21 35 22Q23 23 22 36Q21 23 9 22Q21 21 22 8" fill="currentColor" />
      <circle cx="34" cy="9.5" r="2.6" fill="currentColor" />
    </svg>
  );
}

function Portrait({
  provider,
  view,
  send,
  touch,
}: Base & { provider: Provider; touch: MouseEventHandler<HTMLButtonElement> }) {
  const item = roles[provider];
  const count = view.opened.filter((p) => p === provider).length;
  const disabled = view.options.disabled.includes(provider);
  const available = view.available.includes(provider);
  const group = view.programs.find((p) => p.builtin === provider);
  const live = group?.live ?? 0;
  const pending = group?.pending ?? false;
  const title = pending ? "启动中…" : count ? "回到对话" : available ? "启动" : "预览开屏";
  return (
    <article style={css(provider)} className={`hh-portrait ${provider}`}>
      <button type="button" className="hh-touch" onClick={touch} aria-label={`和${item.name}互动`}>
        <img src={portrait(provider)} alt={item.full} draggable={false} />
      </button>
      <div className="hh-topline">
        <span className={`hh-chip${live ? " active" : ""}`}>
          <i />
          {disabled ? "已停用" : live ? `${live} 个实例` : available ? "未启动" : "未检测到"}
        </span>
        <button
          type="button"
          aria-label={`预览 ${item.app} 开屏`}
          title="预览开屏"
          className="hh-round"
          onClick={() => send({ type: "splash", provider })}
        >
          <PlayIcon size={14} fill="currentColor" />
        </button>
      </div>
      <div className="hh-caption">
        <div className="hh-role">
          <span>{item.name}</span>
          <i />
          {item.theme}
        </div>
        <h2>{item.app}</h2>
        <div className="hh-start">
          <button
            type="button"
            className="hh-main"
            disabled={disabled || pending}
            onClick={() => send({ type: available || count ? "launch" : "splash", provider })}
          >
            {title}
            {count ? <ArrowUpRight size={15} /> : <ArrowRight size={15} />}
          </button>
          <button
            type="button"
            className="hh-extra"
            title={`让${item.name}试住`}
            aria-label={`添加试住 ${item.name}`}
            onClick={() => send({ type: "preview", provider })}
          >
            <Plus size={16} />
            试住
          </button>
        </div>
      </div>
    </article>
  );
}

const games: [Play, string, Icon][] = [
  ["relay", "传星", Sparkles],
  ["tag", "追逐", Footprints],
  ["dance", "律动", Music2],
  ["ball", "抛球", Volleyball],
  ["treat", "送礼", Heart],
  ["gather", "集合", ScanFace],
  ["clear", "收玩具", Trash2],
];
function PlayBar({ view, send }: Base) {
  return (
    <section className="hh-tools" aria-label="桌面互动">
      <h3>一起玩</h3>
      <div>
        {games.map(([mode, name, Icon]) => {
          const group = mode === "tag" || mode === "dance";
          const why =
            view.options.quiet && mode !== "relay" && mode !== "clear"
              ? "专注中，结束专注后再玩"
              : mode === "relay" && !view.options.motion
                ? "请先打开动态效果"
                : !view.options.pets
                  ? "请先显示桌宠"
                  : view.pets.length < (group ? 2 : 1)
                    ? group
                      ? "需要两位桌宠"
                      : "需要一位桌宠"
                    : group && !view.options.socials
                      ? "请先打开相互嬉戏"
                      : group && !view.options.motion
                        ? "请先打开动态效果"
                        : "";
          return (
            <button
              key={mode}
              type="button"
              title={why || name}
              disabled={!!why}
              onClick={() => send({ type: "play", mode })}
            >
              <Icon size={16} />
              {name}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Residents({
  view,
  send,
  compact = false,
  attention,
  rows = view.pets,
}: Base & { compact?: boolean; attention?: (key: string) => void; rows?: Resident[] }) {
  if (!rows.length)
    return (
      <div className="hh-blank">
        <MoonStar size={25} />
        <span>打开一个客户端，或点「试住」让伙伴先来玩。</span>
      </div>
    );
  return (
    <div className={`hh-residents${compact ? " compact" : ""}`}>
      {rows.map((p) => {
        const group = view.groups.find((g) => g.key === groupOf(p));
        const merged = (p.count ?? 1) > 1;
        const rawId = sourceOf(p);
        const k = p.provider;
        const app = p.appId && view.programs.find((pr) => pr.id === p.appId);
        const manual = p.kind === "preview";
        const live = p.focusable;
        const kind = {
          application: "应用",
          window: "窗口",
          session: "会话",
          preview: "试住",
          launch: "启动中",
          guest: "来访",
        }[p.kind];
        return (
          <div key={p.id} className="hh-resident" style={k ? css(k) : undefined}>
            <div className={`hh-mug ${k}`}>
              {k ? <img src={portrait(k)} alt="" /> : <PawPrint size={17} />}
            </div>
            <div className="hh-identity">
              <strong>
                {compact ? labelOf(p, view.pets) : `${k ? roles[k].name : p.name} · ${p.number}`}
              </strong>
              {!compact && (
                <span>
                  {app ? app.name : k ? roles[k].app : p.pack?.split(":")[0]} ·{" "}
                  {merged ? "已合并" : kind}
                </span>
              )}
            </div>
            {attention && (p.phase === "waiting" || p.phase === "failed") ? (
              <button
                type="button"
                className={`hh-phase hh-action ${p.phase}`}
                onClick={() => attention(groupOf(p))}
                aria-label={`查看${k ? roles[k].name : p.name}待处理会话`}
              >
                <i />
                {p.alerts && merged ? `${p.alerts} 待处理` : phases[p.phase]}
                <ChevronRight size={13} />
              </button>
            ) : (
              <div className={`hh-phase ${p.phase}`}>
                <i />
                {p.alerts && merged ? `${p.alerts} 待处理` : phases[p.phase]}
                {compact && manual && !merged ? " · 试住" : ""}
              </div>
            )}
            {!compact && manual && (
              <select
                aria-label="模拟状态"
                value={p.phase}
                onChange={(e) =>
                  send({ type: "simulate", id: p.id, phase: e.target.value as Phase })
                }
              >
                {Object.entries(phases).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            <div className="hh-end">
              {live && (
                <button
                  type="button"
                  title="回到所在窗口"
                  aria-label="回到所在窗口"
                  onClick={() => send({ type: "focus", id: rawId })}
                >
                  <ArrowUpRight size={15} />
                </button>
              )}
              {compact && group && p.id === `${group.key}#1` && (
                <GroupButton view={view} send={send} group={group} />
              )}
              {!merged && (
                <button
                  type="button"
                  aria-label={`收起 ${labelOf(p, view.pets)}`}
                  title="收起这只"
                  onClick={() => send({ type: "dismiss", id: rawId })}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const toggles = [
  ["quiet", "专注模式", "暂缓自动开屏、走动、搭话和嬉戏。保留状态标签、手动拖放和传星。"],
  ["splash", "启动开屏", "每个新窗口播放对应开屏，按 Esc 跳过。"],
  ["background", "应用背景", "只在本机合成已选应用的窗口画面。文字和输入由原应用处理。"],
  ["monitor", "会话状态", "只读本机活动日志和状态库。只向桌宠发送状态，不保存对话正文。"],
  ["pets", "显示桌宠", "隐藏后暂停桌面动画和互动。"],
  ["passthrough", "鼠标穿透", "开启后点击直接落到下层窗口，桌宠仍会汇报状态。关闭后可再次拖放。"],
  ["socials", "相互嬉戏", "空闲时会击掌、追逐、一起歇脚。关闭后各自活动。"],
  ["labels", "名字标签", "关闭后，悬停或工作时仍会显示。"],
  ["motion", "动态效果", "关闭后伙伴会停在原地，仍可拖动。"],
] as const;
const bgStatus: Record<string, string> = {
  off: "已关闭",
  ready: "等待窗口",
  starting: "准备中",
  waiting: "等待合适画面",
  gpu: "GPU 合成中",
  cpu: "CPU 合成中",
  covered: "已挂接 · 暂时遮挡",
  missing: "缺少背景组件",
  unavailable: "合成不可用",
};
function Switch({ active, act, label }: { active: boolean; act: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={label}
      className="hh-toggle"
      onClick={act}
    >
      <i />
    </button>
  );
}
function Settings({ view, send }: Base) {
  const o = view.options;
  const attached = view.programs.reduce((n, p) => n + p.attached, 0);
  const change = (patch: Partial<Options>) =>
    send({ type: "options", options: { ...o, ...patch } });
  return (
    <>
      <LimitsPanel view={view} send={send} />
      <div className="hh-section">
        <h3>
          <SlidersHorizontal size={17} />
          行为与外观
        </h3>
        <button
          type="button"
          className="hh-link"
          onClick={() => send({ type: "options", options: defaults })}
        >
          恢复默认
        </button>
      </div>
      <section className="hh-paper">
        {toggles.map(([key, name, desc]) => (
          <div className="hh-pref" key={key}>
            <div>
              <strong>
                {name}
                {key === "background" && (
                  <small>
                    {bgStatus[view.backdropState]}
                    {attached ? ` · ${attached} 个窗口` : ""}
                  </small>
                )}
              </strong>
              <p>{desc}</p>
            </div>
            <Switch label={name} active={o[key]} act={() => change({ [key]: !o[key] })} />
          </div>
        ))}
      </section>
      <div className="hh-section">
        <h3>
          <Monitor size={17} />
          显示与性能
        </h3>
      </div>
      <section className="hh-paper">
        {(["size", "opacity"] as const).map((k) => (
          <Slider key={k} setting={k} value={o[k]} commit={(n) => change({ [k]: n })} />
        ))}
        <div className="hh-pref">
          <div>
            <strong>桌宠帧率上限</strong>
            <p>物理模拟使用固定步长。拖拽时优先响应鼠标。</p>
          </div>
          <div className="hh-tabs">
            {[15, 30, 60].map((n) => (
              <button
                key={n}
                className={n === o.fps ? "chosen" : ""}
                type="button"
                onClick={() => change({ fps: n })}
              >
                {n} FPS
              </button>
            ))}
          </div>
        </div>
      </section>
      <div className="hh-section">
        <h3>
          <Layers size={17} />
          自动识别的客户端
        </h3>
      </div>
      <section className="hh-paper">
        {providers.map((k) => (
          <div className="hh-pref" key={k}>
            <div>
              <strong>{roles[k].app}</strong>
              <p>
                {roles[k].full} ·{" "}
                {view.available.includes(k) ? "已找到启动入口" : "可从开始菜单启动后自动识别"}
              </p>
            </div>
            <Switch
              active={!o.disabled.includes(k)}
              label={roles[k].app}
              act={() =>
                change({
                  disabled: o.disabled.includes(k)
                    ? o.disabled.filter((i) => i !== k)
                    : [...o.disabled, k],
                })
              }
            />
          </div>
        ))}
      </section>
    </>
  );
}

function Slider({
  setting,
  value,
  commit,
}: {
  setting: "size" | "opacity";
  value: number;
  commit: (value: number) => unknown;
}) {
  const size = setting === "size";
  const [n, set] = useState(value);
  useEffect(() => set(value), [value]);
  return (
    <label className="hh-pref">
      <strong>{size ? "角色高度" : "背景浓度"}</strong>
      <span className="hh-range">
        <input
          type="range"
          min={size ? 112 : 5}
          max={size ? 300 : 65}
          step={size ? 2 : 1}
          value={n}
          onChange={(e) => set(Number(e.target.value))}
          onPointerUp={(e) => commit(Number(e.currentTarget.value))}
          onKeyUp={() => commit(n)}
          onBlur={() => {
            if (n !== value) commit(n);
          }}
        />
        <b>
          {n}
          {size ? " px" : "%"}
        </b>
      </span>
    </label>
  );
}

function PackTile({ pack, send }: { pack: Pack; send: Cmd }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let live = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      sprite(pack.key)
        .then((img) => {
          if (live) {
            const ctx = context2d(c);
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(img, 0, 0, pack.width, pack.height, 0, 0, c.width, c.height);
          }
        })
        .catch(() => setError(true));
    });
    observer.observe(c);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [pack]);
  return (
    <button
      className="hh-pack"
      title={pack.name}
      disabled={error}
      type="button"
      onClick={() => send({ type: "guest", key: pack.key })}
    >
      <canvas width={144} height={156} ref={canvas} />
      <strong>{pack.name}</strong>
      <span>
        {error
          ? "图集损坏"
          : (pack.source === "codex" ? "Codex" : "Petdex") +
            " · " +
            pack.rows +
            " 行 · " +
            pack.format.toUpperCase()}
      </span>
      <Plus size={15} />
    </button>
  );
}
function Library({ send }: { send: Cmd }) {
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const [filter, setFilter] = useState("all"),
    [search, find] = useState("");
  useEffect(() => {
    if (packs !== null) return;
    let active = true;
    void listPacks()
      .then((values) => {
        if (active) setPacks(values);
      })
      .catch(() => {
        if (active) setPacks([]);
      });
    return () => {
      active = false;
    };
  }, [packs]);
  const shown = packs?.filter(
    (p) =>
      (filter === "all" || filter === p.source) &&
      (p.name + p.key).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <p className="hh-note">
        这里展示本机的外部宠物。点击图集邀请来访，不会替换三款客户端的角色。
      </p>
      <div className="hh-section">
        <div className="hh-tabs">
          {[
            ["all", "全部"],
            ["petdex", "Petdex"],
            ["codex", "Codex"],
          ].map(([key, label]) => (
            <button
              key={key}
              className={filter === key ? "chosen" : ""}
              type="button"
              onClick={() => setFilter(key)}
            >
              {label} {packs?.filter((p) => key === "all" || key === p.source).length ?? "…"}
            </button>
          ))}
        </div>
        <div className="hh-lookup">
          <label>
            <Search size={15} />
            <input value={search} placeholder="搜索宠物" onChange={(e) => find(e.target.value)} />
          </label>
          <button
            className="hh-link"
            type="button"
            aria-label="重新读取宠物库"
            onClick={() => setPacks(null)}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>
      <div className="hh-grid">
        {shown?.map((p) => (
          <PackTile key={p.key} pack={p} send={send} />
        ))}
      </div>
      {!shown?.length && (
        <div className="hh-blank">
          <PawPrint size={24} />
          {!packs
            ? "正在读取本机宠物库…"
            : packs.length
              ? "没有匹配的宠物"
              : "未在 .petdex/pets 或 .codex/pets 找到可用图集。"}
        </div>
      )}
    </>
  );
}

function About() {
  return (
    <section className="hh-paper hh-about">
      <h2>让伙伴住进桌面</h2>
      <p>
        打开共居室后启动客户端，或使用随附的启动快捷方式，即可自动播放开屏。按 Esc
        可以跳过。已经打开的窗口会直接入场。关闭共居室窗口后，程序仍在系统托盘运行。
      </p>
      <h3>在对话里开一场小剧场</h3>
      <p>
        Codex、Antigravity 和 DeepSeek Harness
        的风景铺满对话区。「整窗主题」还会改变导航、消息和输入框的配色。选择「仅对话」可保留原来的窗口外观。
      </p>
      <p>
        「应用装扮」里的「小剧场」可以直接试玩。在客户端里，让对话窗口保持在前台，右键对应的桌宠，选择「窗内小剧场」。
        轻触角色可以看到一句悄悄话，也可以接星星或邀请大家合舞。舞曲默认静音，点扬声器开启。按
        Esc、切换窗口或调整窗口大小都会结束窗内演出。
      </p>
      <h3>换上自己的开屏和背景</h3>
      <p>
        在「应用装扮」选中应用，进入「开屏」或「背景」点「自定义」。可选
        PNG、JPEG、BMP、GIF、WebP、MP4、M4V 或
        WebM。选择「铺满」会裁切边缘，竖图可选「完整显示」。预览后点「保存装扮」。
      </p>
      <p>
        开屏可设为 2 到 15
        秒。动态背景静音循环，开启专注模式会暂停播放。素材保留在原位置，移走后会暂用内置画面。遇到无法播放的视频，可改用
        H.264 编码的 MP4。
      </p>
      <h3>给别的应用装扮</h3>
      <p>
        进入「应用装扮」，点「添加应用」。选一个正在运行的窗口，或从本机选择
        .exe。开屏、背景和桌宠可以分别选角色或关闭。保存后，只要桌宠共居在运行，就会识别同一路径的程序。新窗口会播放开屏，已有窗口会直接接上背景和桌宠。
      </p>
      <p>
        普通应用只按窗口计数。背景根据窗口本身的纯色区域合成，自动避开文字较多的一侧。受保护的窗口、独占全屏和没有大片纯色的画面可能无法显示。移除装扮即可恢复原样。
      </p>
      <h3>和她们互动</h3>
      <p>
        点击观景台上的角色，可以直接和她传星。点「三人同屏」让三位来到桌面。移动鼠标让角色看过来，点击摸头，拖到桌面任意位置后放下，再次拖动可以换位置。右键选择“恢复自由活动”即可解除固定。双击已绑定的角色回到窗口，右键可抛球、收起角色或回到对话。拖动小球让她们抢球。她们会散步、坐下歇脚、趴着睡觉。同一块屏幕有足够空位时，空闲伙伴会互相追逐和击掌，玩完再回到原位。点她可以叫醒，右键能邀请她出去走走或跑个来回。点「专注」可暂停主动活动，仍然可以手动传星和拖动。
      </p>
      <h3>错过她们的小动作了？</h3>
      <p>
        「她们的日常」里有独处、两人和三人的片段。选「基础动作」可切换角色、看近景或拖动进度条。选「桌面回忆」可以重看她们在桌面上玩完的片段。本机只记最近
        12 段的时间、角色顺序和动作，不录屏。可在这里停止记录或清空。
      </p>
      <h3>区分会话</h3>
      <p>
        同目录会话独立跟踪，默认每类合并成一只。点“展开”可增加同类桌宠，在偏好设置中可统一或分别设置上限。优先提示待确认和出错的会话。一个窗口里有多个会话时，“回到对话”会切回对应窗口。收起伙伴不会结束任务。客户端没有报告关闭的会话，在空闲一段时间后自动退场。
      </p>
      <h3>角色与素材</h3>
      <p>
        三位主角立绘来自 ai-moe-persona（github.com/Wulx2050/ai-moe-persona），原画署名
        ZipZipPipe《大AI和小AI们》，DeepSeek
        娘的原始角色「溟月」由上善无形创作。社区拟人，非官方角色；立绘与角色权利归各原作者所有，
        仅限非商业使用、不得商用，转载须保留原作者署名（ai-chan-sheets 设定补全部分按 CC BY-NC-SA
        4.0 授权）。站姿使用按原图校正的 Live2D
        模型；在本机提供配套全身动作画时，还可演出行走、奔跑与坐卧动作。
      </p>
      <h3>开源致谢</h3>
      <p>
        基于 young1the / Pets Driven 和 okisooo / Backdrop 开发，使用 MIT 许可。兼容 Petdex 与 Codex
        的本地 PNG、WebP 宠物图集。外部宠物的版权归各自作者。
      </p>
    </section>
  );
}

export default function Home() {
  const [view, setView] = useState<View>(emptyView);
  const [needs, showNeeds] = useState<string>();
  const [tab, changeTab] = useState<Tab>("home");
  const [notice, warn] = useState("");
  const [ready, setReady] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const send: Cmd = async (action) => {
    try {
      if (!native && action.type === "splash") {
        const { Splash } = await import("./splash");
        const preview = new Splash(document.body);
        const program = view.programs.find((p) => p.builtin === action.provider);
        preview.enqueue(program ? intro(program) : action.provider, view.options.motion);
        const skip = (e: KeyboardEvent) => {
          if (e.key === "Escape") preview.skip();
        };
        window.addEventListener("keydown", skip);
        window.setTimeout(
          () => {
            preview.dispose();
            window.removeEventListener("keydown", skip);
          },
          program?.design.openingMedia ? 6000 + 1000 * (program.design.openingSeconds ?? 4) : 4300,
        );
      }
      await control(action);
      if (
        (action.type === "guest" || action.type === "preview" || action.type === "ensemble") &&
        !view.options.pets
      )
        await control({ type: "options", options: { ...view.options, pets: true } });
      if (action.type === "guest") warn("已邀请来访，可在「会话」中收起。");
    } catch (e) {
      warn(String(e));
    }
  };
  useEffect(() => {
    let active = true;
    const handler = (next: View) => {
      setView((prev) => (prev.revision <= next.revision ? next : prev));
      setReady(true);
    };
    const off = on<View>("harness-roster", handler);
    void off
      .then(() => snapshot())
      .then((s) => {
        if (active) handler(s);
      })
      .catch((e) => warn(String(e)));
    if (native) void invoke("set_tray_labels", { open: "打开共居室", quit: "退出桌宠共居" });
    return () => {
      active = false;
      void off.then((f) => f());
    };
  }, []);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => warn(""), 4000);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const go = (t: Tab, filter?: string) => {
    showNeeds(filter);
    changeTab(t);
    viewport.current?.scrollTo(0, 0);
  };
  const title = tab === "about" ? "使用与致谢" : tabs.find((t) => t[0] === tab)?.[1];
  const live = view.live;
  const count = view.pets.length;
  const alerts = view.groups.reduce((n, g) => n + g.totals.waiting + g.totals.failed, 0);
  const b = { view, send };
  return (
    <div className="hh-shell">
      <aside className="hh-side">
        <div className="hh-brand">
          <Mark />
          <div>
            桌宠共居<span>PETS DRIVEN</span>
          </div>
        </div>
        <nav>
          {tabs.map(([id, label, Icon]) => (
            <button
              type="button"
              key={id}
              className={tab === id ? "selected" : ""}
              onClick={() => go(id)}
            >
              <Icon size={18} strokeWidth={1.75} />
              {label}
              {id === "sessions" && view.total > 0 && <b>{view.total}</b>}
            </button>
          ))}
        </nav>
        <div className="hh-spacer" />
        <button
          type="button"
          className={`hh-minor${tab === "about" ? " selected" : ""}`}
          onClick={() => go("about")}
        >
          <CircleHelp size={16} />
          使用与致谢
        </button>
        <div className="hh-bottom">
          <div>
            <span>
              <i className={view.overlayError ? "bad" : ""} />
              {!ready
                ? "连接中"
                : !native
                  ? "浏览器预览"
                  : view.overlayError
                    ? "桌面层异常"
                    : view.sandbox
                      ? "本机测试"
                      : "本机运行中"}
            </span>
            <small>Windows · v1.6</small>
          </div>
          <button
            type="button"
            className="hh-icon"
            title="退出桌宠共居"
            aria-label="退出桌宠共居"
            onClick={() => send({ type: "quit" })}
          >
            <Power size={16} />
          </button>
        </div>
      </aside>
      <div className="hh-viewport" ref={viewport}>
        <main className="hh-content">
          <header className="hh-header">
            <div>
              <h1>{title}</h1>
              {tab === "home" && (
                <span>
                  <i />
                  {count} 位在场{view.total > count ? ` · ${view.total} 个实例` : ""}
                </span>
              )}
            </div>
            <div>
              {tab === "home" && (
                <button
                  type="button"
                  className="hh-subtle"
                  onClick={() => send({ type: "ensemble" })}
                >
                  <Sparkles size={16} />
                  三人同屏
                </button>
              )}
              {tab === "home" && (
                <button
                  className="hh-subtle hh-quiet"
                  type="button"
                  aria-pressed={view.options.quiet}
                  title="暂停自动开屏、走动和搭话，保留手动互动"
                  onClick={() =>
                    send({
                      type: "options",
                      options: { ...view.options, quiet: !view.options.quiet },
                    })
                  }
                >
                  <MoonStar size={16} />
                  {view.options.quiet ? "结束专注" : "专注"}
                </button>
              )}
              {tab === "sessions" && (
                <button
                  type="button"
                  className="hh-subtle"
                  onClick={() => send({ type: "rescan" })}
                >
                  <RefreshCw size={15} />
                  重新识别
                </button>
              )}
              <button
                type="button"
                title={view.options.pets ? "隐藏全部桌宠" : "显示桌宠"}
                className="hh-subtle"
                onClick={() =>
                  send({ type: "options", options: { ...view.options, pets: !view.options.pets } })
                }
              >
                {view.options.pets ? <Eye size={16} /> : <EyeOff size={16} />}
                {view.options.pets ? "隐藏桌宠" : "显示桌宠"}
              </button>
            </div>
          </header>
          {tab === "daily" && <Daily options={view.options} />}
          {tab === "programs" && <ProgramRoom {...b} warn={warn} />}
          {tab === "home" && view.options.passthrough && (
            <div className="hh-alert">
              鼠标穿透已开启，桌宠不会接收点击。
              <button
                className="hh-link"
                type="button"
                onClick={() =>
                  send({ type: "options", options: { ...view.options, passthrough: false } })
                }
              >
                恢复互动
              </button>
            </div>
          )}
          {view.startupError && (
            <p className="hh-alert">
              <AlertTriangle size={16} />
              {view.startupError}
            </p>
          )}
          {view.overlayError && (
            <p className="hh-alert">
              <AlertTriangle size={16} />
              桌面层未就绪，请退出并重新启动共居室。
            </p>
          )}
          {tab === "home" && (
            <>
              <Observatory options={view.options}>
                {(k, touch) => <Portrait key={k} provider={k} touch={touch} {...b} />}
              </Observatory>
              <PlayBar {...b} />
              <div className="hh-section">
                <h3>在场伙伴</h3>
                {alerts > 0 && (
                  <button
                    type="button"
                    className="hh-link hh-all-alerts"
                    onClick={() => go("sessions", "")}
                  >
                    {alerts} 个待处理 <ChevronRight size={13} />
                  </button>
                )}
                <button
                  type="button"
                  className="hh-link hh-limit-link"
                  onClick={() => go("settings")}
                >
                  <SlidersHorizontal size={14} />
                  {view.options.limits.separate
                    ? "分别设置数量"
                    : `每类最多 ${view.options.limits.uniform} 只`}
                </button>
                <button type="button" className="hh-link" onClick={() => go("sessions")}>
                  管理会话
                  <ChevronRight size={14} />
                </button>
              </div>
              <Residents compact {...b} attention={(key) => go("sessions", key)} />
            </>
          )}
          {tab === "sessions" && (
            <>
              <div className="hh-section">
                <h3>
                  {live} 个真实实例 · {view.total - live} 位试住或来访
                </h3>
                {view.trials > 0 && (
                  <button
                    type="button"
                    className="hh-link"
                    onClick={() => send({ type: "clearPreviews" })}
                  >
                    结束全部试住
                  </button>
                )}
              </div>
              <Sessions {...b} attention={needs}>
                {(rows) => <Residents {...b} rows={rows} />}
              </Sessions>
              <PlayBar {...b} />
              <p className="hh-note">
                <MousePointer2 size={15} />
                同类合并不影响监控。拖动后松手即可固定，收起伙伴不会结束会话。
              </p>
              <div className="hh-section">
                <h3>添加试住</h3>
              </div>
              <div className="hh-trials">
                {providers.map((k) => (
                  <button
                    type="button"
                    className="hh-subtle"
                    key={k}
                    onClick={() => send({ type: "preview", provider: k })}
                  >
                    <Plus size={14} />
                    {roles[k].name}
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === "library" && <Library send={send} />}
          {tab === "settings" && <Settings {...b} />}
          {tab === "about" && <About />}
        </main>
      </div>
      {notice && (
        <div className="hh-toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
