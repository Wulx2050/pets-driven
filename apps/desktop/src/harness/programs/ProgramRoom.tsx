import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clapperboard,
  FilePlus2,
  FileSymlink,
  ImageIcon,
  Monitor,
  PawPrint,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { changeProgram, listPacks, native } from "../api";
import { type Action, type Pack, portrait, providers, roles, type View } from "../model";
import { MediaControls, type MediaInfo } from "./MediaView";
import { pickMedia } from "./media";
import { Picker } from "./Picker";
import { Preview } from "./Preview";
import {
  type Candidate,
  type Channel,
  type Design,
  initial,
  type MediaChannel,
  matchAll,
  type Position,
  type Program,
  setMedia,
  type ThemeMedia,
  themeOpacity,
} from "./types";
import "./room.css";

const sections = [
  ["opening", "开屏", Clapperboard],
  ["background", "背景", ImageIcon],
  ["pet", "桌宠", PawPrint],
] as const;
const positions: [Position, string][] = [
  ["auto", "自动"],
  ["left", "靠左"],
  ["center", "居中"],
  ["right", "靠右"],
];
type Props = { view: View; send: (a: Action) => Promise<void>; warn: (s: string) => void };
const hint: Record<Channel, string> = {
  opening: "应用新开窗口时播放一次。按 Esc 随时跳过。",
  background: "自动比较两侧的留白。窗口内容太满或无法捕获时暂停。",
  pet: "每个窗口独立记录。同类默认合并，双击桌宠能切回窗口。",
};
const eq = (a: Design, b: Design) => {
  // Optional media settings may have been edited in either order.
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Design)[]);
  return [...keys].every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]));
};

function createProgram(candidate: Candidate): Program {
  return {
    id: "",
    name: candidate.name,
    builtin: null,
    design: initial("codex"),
    windows: candidate.windows,
    live: candidate.windows,
    attached: 0,
    pending: false,
    guestMissing: false,
  };
}

function Editor({
  view,
  send,
  warn,
  program,
  creating,
  finish,
}: { program: Program; creating?: Candidate; finish: (id?: string) => void } & Props) {
  const [channel, show] = useState<Channel>("background");
  const [design, edit] = useState(program.design);
  const [name, rename] = useState(program.name);
  const [replay, cue] = useState(0);
  const [packs, found] = useState<Pack[]>([]);
  const [path, setPath] = useState(creating?.path);
  useEffect(() => {
    if (!native || creating || program.builtin) return;
    let active = true;
    void changeProgram({ type: "location", id: program.id })
      .then((p) => {
        if (active) setPath(p);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [program.id, creating, program.builtin]);
  const [saving, working] = useState(false);
  const [pickingMedia, reading] = useState(false);
  const [fileInfo, inspectFile] = useState<MediaInfo>();
  const [confirm, remove] = useState(false);
  const [exporting, setExporting] = useState(false);
  const options = view.options;
  const target = program.builtin;
  const inactive = !!target && options.disabled.includes(target);
  const layer = design[channel];
  const disabled =
    inactive ||
    !{
      background: options.background,
      opening: options.splash && !options.quiet,
      pet: options.pets,
    }[channel];
  const selectedPack = packs.find((p) => p.key === design.guest);
  const dirty = !!creating || name !== program.name || !eq(design, program.design);
  useEffect(() => {
    let active = true;
    void listPacks()
      .then((all) => {
        if (active) found(all);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const play = () => cue((n) => n + 1);
  const media =
    channel === "opening"
      ? design.openingMedia
      : channel === "background"
        ? design.backgroundMedia
        : undefined;
  const applyFile = (part: MediaChannel, file?: ThemeMedia, seconds?: number) => {
    edit((current) => setMedia(current, part, file, seconds));
    if (part === "opening") play();
    else cue(0);
  };
  const chooseFile = async () => {
    if (channel === "pet" || pickingMedia) return;
    reading(true);
    try {
      const result = await pickMedia();
      if (result) {
        inspectFile({ key: result.media.key, name: result.name, seconds: result.seconds });
        applyFile(channel, result.media, result.seconds);
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : String(e));
    } finally {
      reading(false);
    }
  };
  const patch = (key: Channel, partial: Partial<Design["pet"]>) => {
    const next = { ...design, [key]: { ...design[key], ...partial } };
    if (key === "pet" && partial.role) next.guest = null;
    edit(next);
    show(key);
    if (key === "opening" && next.opening.enabled) play();
    else cue(0);
  };
  const choose = (v: Channel) => {
    show(v);
    if (v === "opening" && design.opening.enabled) play();
    else cue(0);
  };
  const save = async () => {
    working(true);
    try {
      const id = await changeProgram(
        creating
          ? { type: "register", ticket: creating.ticket, name, design }
          : { type: "save", id: program.id, name, design },
      );
      finish(id);
      warn(native ? "已保存，下次打开时也会使用。" : "已应用到当前预览。");
    } catch (e) {
      warn(String(e));
    } finally {
      working(false);
    }
  };
  const forget = async () => {
    working(true);
    try {
      await changeProgram({ type: "remove", id: program.id });
      finish();
      warn("已移除装扮，应用本身没有变化。");
    } catch (e) {
      warn(String(e));
    } finally {
      working(false);
    }
  };
  const shortcut = async () => {
    setExporting(true);
    try {
      const file = await changeProgram({ type: "shortcut", id: program.id });
      if (file) warn(`已保存「${file}」，双击即可带着装扮启动。`);
    } catch (e) {
      warn(String(e));
    } finally {
      setExporting(false);
    }
  };
  const start = async () => {
    if (target) return send({ type: "launch", provider: target });
    try {
      await changeProgram({ type: "open", id: program.id });
    } catch (e) {
      warn(String(e));
    }
  };
  const all = () => {
    edit(matchAll(design, layer.role));
    cue(0);
  };
  const theme = roles[layer.role];
  const missingBackground = channel === "background" && !!media && program.mediaFallback && !dirty;
  const notes = disabled
    ? inactive
      ? "已停用这个客户端，可在偏好设置中启用。"
      : channel === "opening" && options.quiet
        ? "专注中，自动开屏已暂停。"
        : "全局开关已关闭。可在偏好设置中打开。"
    : channel === "pet" && program.guestMissing && design.guest === program.design.guest
      ? `未找到原图集，先由${theme.name}陪伴。`
      : channel === "pet" && target
        ? "每个会话独立记录，同类默认合并。"
        : channel === "background" && !dirty && layer.enabled && program.windows > program.attached
          ? view.backdropState === "missing" || view.backdropState === "unavailable"
            ? "无法载入背景组件，请检查主程序旁的 native 目录。"
            : "先切回应用。最小化、画面太满或受保护的窗口会暂停合成。"
          : media
            ? channel === "opening"
              ? "开屏静音播放，按 Esc 跳过。请将素材保留在原位置。"
              : !options.motion || options.quiet
                ? "动态背景已暂停，当前显示静帧。"
                : "动图和视频静音循环。文件移走后，会自动使用内置背景。"
            : channel === "background" && target
              ? design.chatOnly
                ? "风景铺满对话区。自动位置在空间不足时收起立绘。"
                : "风景铺满对话区，侧栏和输入框随主题换色。自动位置在分栏时优先避开正文。"
              : hint[channel];
  const canStart =
    !creating &&
    native &&
    !inactive &&
    (!target || view.available.includes(target) || program.windows > 0);
  return (
    <section className="pr-editor" style={{ "--pr-tone": theme.accent } as CSSProperties}>
      <div className="pr-heading">
        {target ? (
          <h2>{program.name}</h2>
        ) : (
          <input
            className="pr-name"
            aria-label="显示名称"
            value={name}
            maxLength={56}
            onChange={(e) => rename(e.target.value)}
          />
        )}
        <span className="pr-activity">
          {creating
            ? "待保存"
            : inactive
              ? "已停用"
              : program.pending
                ? "启动中"
                : program.windows
                  ? `${program.windows} 个窗口${program.attached ? `，已合成 ${program.attached} 个背景` : ""}`
                  : "等待打开"}
        </span>
        {canStart && (
          <button
            type="button"
            className="hh-link pr-shortcut"
            title={dirty ? "先保存装扮" : "选择文件夹，保存一个同时打开应用和装扮的快捷方式"}
            disabled={dirty || exporting}
            onClick={shortcut}
          >
            <FileSymlink size={15} />
            {exporting ? "正在保存" : "保存启动快捷方式"}
          </button>
        )}
        {canStart && (
          <button
            type="button"
            className="hh-link"
            disabled={dirty || program.pending}
            onClick={start}
          >
            <ArrowUpRight size={15} />
            {program.windows ? "切回应用" : "启动应用"}
          </button>
        )}
      </div>
      {path && (
        <div className="pr-path" title={path}>
          {path}
        </div>
      )}
      <div className="pr-work">
        <Preview
          name={name || program.name}
          conversation={!!target}
          design={design}
          pack={selectedPack}
          options={options}
          replay={replay}
          play={play}
        />
        <div className="pr-edit">
          <div className="pr-modes">
            {sections.map(([key, title, Icon]) => (
              <button
                key={key}
                type="button"
                aria-pressed={channel === key}
                onClick={() => choose(key)}
              >
                <Icon size={16} />
                {title}
                <i className={design[key].enabled ? "on" : ""} />
              </button>
            ))}
          </div>
          <div className="pr-line pr-enable">
            <strong>
              {media
                ? channel === "opening"
                  ? "播放自定义开屏"
                  : "启用自定义背景"
                : channel === "opening"
                  ? "播放开屏动画"
                  : channel === "background"
                    ? target
                      ? `启用「${theme.theme}」主题`
                      : "装扮应用背景"
                    : "显示桌宠"}
            </strong>
            <button
              type="button"
              className="pr-switch"
              role="switch"
              aria-checked={layer.enabled}
              aria-label={`${sections.find((s) => s[0] === channel)?.[1]}开关`}
              onClick={() => patch(channel, { enabled: !layer.enabled })}
            >
              <i />
            </button>
          </div>
          {media && channel !== "pet" ? (
            <MediaControls
              key={media.key}
              choice={media}
              channel={channel}
              info={fileInfo}
              onInfo={inspectFile}
              busy={pickingMedia}
              pick={chooseFile}
              reset={() => applyFile(channel)}
              update={(file) => applyFile(channel, file)}
            />
          ) : (
            <div className={`pr-portraits${channel === "pet" ? "" : " with-file"}`}>
              {providers.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={k === layer.role && (channel !== "pet" || !design.guest)}
                  title={roles[k].full}
                  onClick={() => patch(channel, { role: k, enabled: true })}
                  style={{ "--accent": roles[k].accent } as CSSProperties}
                >
                  <div>
                    <img src={portrait(k)} alt="" draggable={false} />
                    <Check size={13} strokeWidth={2.7} />
                  </div>
                  <span>{roles[k].name}</span>
                </button>
              ))}
              {channel !== "pet" && (
                <button
                  type="button"
                  className="pr-upload"
                  onClick={chooseFile}
                  disabled={pickingMedia}
                  aria-label={channel === "opening" ? "选择开屏素材" : "选择背景素材"}
                  title="从本机选择图片、GIF、WebP 或视频"
                >
                  <div>
                    <FilePlus2 size={22} strokeWidth={1.65} />
                    <small>
                      图片 · 动图
                      <br />
                      视频
                    </small>
                  </div>
                  <span>{pickingMedia ? "读取中" : "自定义"}</span>
                </button>
              )}
            </div>
          )}
          {channel === "opening" && (
            <div className="pr-details">
              <div className="pr-seg">
                {([true, false] as const).map((v) => (
                  <button
                    type="button"
                    key={String(v)}
                    aria-pressed={v === design.compact}
                    onClick={() => {
                      edit({ ...design, compact: v });
                      play();
                    }}
                  >
                    {v ? "小窗" : "全屏"}
                  </button>
                ))}
              </div>
              {media ? (
                <label className="pr-slider">
                  时长
                  <input
                    aria-label="开屏时长"
                    type="range"
                    min={2}
                    max={15}
                    value={design.openingSeconds ?? 4}
                    onChange={(e) => edit({ ...design, openingSeconds: Number(e.target.value) })}
                  />
                  <span>{design.openingSeconds ?? 4} 秒</span>
                </label>
              ) : (
                <blockquote className="pr-verse">{roles[layer.role].intro}</blockquote>
              )}
            </div>
          )}
          {channel === "background" && (
            <div className="pr-details">
              {target && (
                <fieldset className="pr-seg" aria-label="装扮范围">
                  {[false, true].map((chatOnly) => (
                    <button
                      type="button"
                      key={String(chatOnly)}
                      aria-pressed={design.chatOnly === chatOnly}
                      onClick={() => edit({ ...design, chatOnly })}
                    >
                      {chatOnly ? "仅对话" : "整窗主题"}
                    </button>
                  ))}
                </fieldset>
              )}
              {!media && (
                <fieldset className="pr-seg" aria-label="人物位置">
                  {positions.map(([value, caption]) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={value === design.position}
                      onClick={() => edit({ ...design, position: value })}
                    >
                      {caption}
                    </button>
                  ))}
                </fieldset>
              )}
              <label className="pr-slider">
                浓度
                <input
                  aria-label="背景浓度"
                  type="range"
                  min={5}
                  max={program.builtin ? 90 : 65}
                  value={design.opacity ?? options.opacity}
                  onChange={(e) => edit({ ...design, opacity: Number(e.target.value) })}
                />
                <span>{design.opacity ?? options.opacity}%</span>
              </label>
              {!media && (
                <label className="pr-slider">
                  人物
                  <input
                    aria-label="背景缩放"
                    type="range"
                    min={55}
                    max={135}
                    step={5}
                    value={design.zoom ?? 100}
                    onChange={(e) => edit({ ...design, zoom: Number(e.target.value) })}
                  />
                  <span>{design.zoom ?? 100}%</span>
                </label>
              )}
              {(design.opacity !== null || program.builtin) && (
                <button
                  type="button"
                  className="hh-link pr-inherit"
                  onClick={() =>
                    edit({ ...design, opacity: design.opacity !== null ? null : themeOpacity })
                  }
                >
                  {design.opacity !== null
                    ? `跟随全局浓度 · ${options.opacity}%`
                    : `恢复主题浓度 · ${themeOpacity}%`}
                </button>
              )}
            </div>
          )}
          {channel === "pet" && (
            <div className="pr-details">
              {!packs.length ? (
                <span>安装本地 Petdex 或 Codex 图集后可在这里选择。</span>
              ) : (
                <label className="pr-choice">
                  <PawPrint size={16} />
                  <select
                    aria-label="选择本地宠物"
                    value={design.guest ?? ""}
                    onChange={(e) => {
                      edit({
                        ...design,
                        guest: e.target.value || null,
                        pet: { ...layer, enabled: true },
                      });
                      cue(0);
                    }}
                  >
                    <option value="">使用上方角色</option>
                    {packs.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name} · {p.source}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          <p className={disabled || missingBackground ? "pr-warning" : "pr-note"}>
            {missingBackground
              ? "Windows 无法读取这份背景，暂用内置画面。请检查文件位置或尝试 H.264 视频。"
              : notes}
          </p>
        </div>
      </div>
      <div className="pr-save">
        {confirm ? (
          <>
            <span>移除这个应用的装扮？</span>
            <button type="button" className="hh-subtle" onClick={() => remove(false)}>
              保留
            </button>
            <button
              type="button"
              className="hh-subtle pr-delete"
              onClick={forget}
              disabled={saving}
            >
              确认移除
            </button>
          </>
        ) : (
          <>
            {!target && !creating && (
              <button
                type="button"
                title="移除应用"
                aria-label="移除应用"
                className="hh-icon"
                onClick={() => remove(true)}
              >
                <Trash2 size={16} />
              </button>
            )}
            {!creating && (
              <button
                type="button"
                className="hh-link"
                onClick={() => {
                  edit(initial(target ?? "codex", !target));
                  rename(program.name);
                  cue(0);
                }}
              >
                <RotateCcw size={14} />
                恢复默认
              </button>
            )}
            {media ? (
              <button
                type="button"
                className="hh-link"
                onClick={() => {
                  const part = channel === "opening" ? "background" : "opening";
                  const sameIntro = design.openingMedia?.key === media.key;
                  const seconds = fileInfo?.key === media.key ? fileInfo.seconds : undefined;
                  applyFile(part, media, sameIntro ? design.openingSeconds : (seconds ?? 4));
                  show(part);
                }}
              >
                {channel === "opening" ? "也用于背景" : "也用于开屏"}
              </button>
            ) : (
              !(channel === "pet" && design.guest) && (
                <button type="button" className="hh-link" onClick={all}>
                  三项都用{theme.name}
                </button>
              )
            )}
            <div className="pr-space" />
            {dirty && (
              <button
                type="button"
                className="hh-subtle"
                onClick={() => {
                  if (creating) finish();
                  else {
                    rename(program.name);
                    edit(program.design);
                    cue(0);
                  }
                }}
                disabled={saving}
              >
                取消
              </button>
            )}
            <button
              type="button"
              className="pr-primary"
              onClick={save}
              disabled={saving || pickingMedia || !dirty || !name.trim()}
            >
              <Check size={15} />
              {saving ? "保存中" : dirty ? "保存装扮" : "已保存"}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

export function ProgramRoom(props: Props) {
  const [active, pick] = useState("codex");
  const [picking, open] = useState(false);
  const [candidate, adding] = useState<Candidate>();
  const { programs } = props.view;
  const selected = programs.find((p) => p.id === active) ?? programs[0];
  const program = candidate ? createProgram(candidate) : selected;
  if (!program) return null;
  function switchTo(id?: string) {
    adding(undefined);
    pick(id || programs[0]?.id || "codex");
  }
  return (
    <div className="pr-room">
      <div className="pr-bar">
        <label className="pr-choice">
          <Monitor size={16} />
          <select
            aria-label="选择已添加的应用"
            value={candidate ? "" : selected.id}
            onChange={(e) => switchTo(e.target.value)}
          >
            {candidate && <option value="">新应用</option>}
            {programs.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <ChevronDown size={15} />
        </label>
        <span className="pr-scope">
          {candidate ? "保存后自动识别" : `已设置 ${programs.length} 个应用`}
        </span>
        <div className="pr-space" />
        <button type="button" className="pr-primary" onClick={() => open(true)}>
          <Plus size={16} />
          添加应用
        </button>
      </div>
      <Editor
        key={candidate ? `candidate${candidate.ticket}` : program.id}
        {...props}
        program={program}
        creating={candidate}
        finish={switchTo}
      />
      <p className="pr-help">
        {program.builtin && !candidate
          ? "「小剧场」可以在这里试玩。想在对话里演出，切回对应的应用，右键桌宠选择「窗内小剧场」。"
          : "普通应用按程序路径识别，背景仅在本机合成。受保护的窗口可能无法显示背景。"}
        {native && !candidate && " 启动快捷方式可以同时打开应用和共居室。"}
      </p>
      {picking && (
        <Picker
          done={(item) => {
            open(false);
            if (item?.existing) switchTo(item.existing);
            else if (item) adding(item);
          }}
        />
      )}
    </div>
  );
}
