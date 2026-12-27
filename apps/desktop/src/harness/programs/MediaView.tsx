import { FilePlus2, FolderOpen, RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { openMedia } from "./media";
import type { MediaChannel, ThemeMedia } from "./types";

export type MediaInfo = { key: string; name: string; seconds?: number };

export function MediaView({
  choice,
  motion,
  onInfo,
  fallback,
}: {
  choice: ThemeMedia;
  motion: boolean;
  onInfo?: (file: MediaInfo) => void;
  fallback?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let controller: AbortController | undefined;
    const update = () => {
      controller?.abort();
      if (document.hidden) return;
      const next = new AbortController();
      controller = next;
      const active = motion && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      void openMedia(choice.key, active, next.signal)
        .then((media) => {
          if (next.signal.aborted) return;
          setMissing(false);
          media.node.style.objectFit = "inherit";
          el.replaceChildren(media.node);
          onInfo?.({ key: choice.key, name: media.name, seconds: media.seconds });
        })
        .catch(() => {
          if (next.signal.aborted) return;
          setMissing(true);
          onInfo?.({ key: choice.key, name: "" });
        });
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      controller?.abort();
      document.removeEventListener("visibilitychange", update);
    };
  }, [choice.key, motion, onInfo]);
  return (
    <>
      <div
        className="pr-media"
        ref={host}
        aria-hidden="true"
        hidden={missing}
        style={{ objectFit: choice.fit }}
      />
      {missing && fallback}
    </>
  );
}

type Props = {
  choice: ThemeMedia;
  channel: MediaChannel;
  busy: boolean;
  info?: MediaInfo;
  onInfo: (file: MediaInfo) => void;
  pick: () => void;
  reset: () => void;
  update: (value: ThemeMedia) => void;
};

export function MediaControls({ choice, channel, busy, info, onInfo, pick, reset, update }: Props) {
  const name = info?.key === choice.key ? info.name : undefined;
  const section = channel === "background" ? "背景" : "开屏";
  return (
    <div className="pr-source">
      <div className="pr-source-row">
        <div className="pr-thumbnail">
          <MediaView
            choice={choice}
            motion={false}
            onInfo={onInfo}
            fallback={<FilePlus2 size={19} />}
          />
        </div>
        <div className="pr-filename">
          <strong title={name}>{name ?? "正在读取…"}</strong>
          {name === "" && <span role="alert">文件不可用，已回退到内置画面</span>}
          <div className="pr-file-actions">
            <button
              type="button"
              className="hh-link"
              onClick={pick}
              disabled={busy}
              aria-label={`更换${section}素材`}
            >
              <FolderOpen size={14} />
              更换
            </button>
            <button
              type="button"
              className="hh-link"
              onClick={reset}
              disabled={busy}
              aria-label={`恢复内置${section}`}
            >
              <RotateCcw size={13} />
              恢复内置
            </button>
          </div>
        </div>
      </div>
      <fieldset className="pr-seg" aria-label={`${section}画面适配`}>
        {(["cover", "contain"] as const).map((fit) => (
          <button
            type="button"
            key={fit}
            aria-pressed={choice.fit === fit}
            onClick={() => update({ ...choice, fit })}
          >
            {fit === "cover" ? "铺满" : "完整显示"}
          </button>
        ))}
      </fieldset>
    </div>
  );
}
