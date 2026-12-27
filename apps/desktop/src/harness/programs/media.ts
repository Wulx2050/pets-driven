import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import type { ThemeMedia } from "./types";

type Source = { key: string; name: string; path: string; kind: "image" | "animation" | "video" };
export type LocalMedia = {
  node: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
  name: string;
  seconds?: number;
  portrait: boolean;
  dispose(): void;
};

// A browser-only development preview has no persisted app profiles.
const local = new Map<string, File>();
async function source(key: string | null): Promise<Source | null> {
  if (isTauri()) return invoke<Source | null>("program_media", { key });
  if (key === null) {
    const file = await new Promise<File | null>((resolve) => {
      const picker = document.createElement("input");
      picker.type = "file";
      picker.accept = ".png,.jpg,.jpeg,.gif,.bmp,.webp,.mp4,.m4v,.webm";
      picker.onchange = () => resolve(picker.files?.[0] ?? null);
      picker.oncancel = () => resolve(null);
      picker.click();
    });
    if (!file) return null;
    key = crypto.randomUUID();
    local.set(key, file);
  }
  const file = local.get(key);
  if (!file) throw Error("素材已失效，请重新选择");
  return {
    key,
    name: file.name,
    path: "",
    kind: /\.(mp4|m4v|webm)$/i.test(file.name)
      ? "video"
      : /\.(gif|webp)$/i.test(file.name)
        ? "animation"
        : "image",
  };
}

async function load(file: Source, motion: boolean, signal?: AbortSignal): Promise<LocalMedia> {
  signal?.throwIfAborted();
  const blob = local.get(file.key);
  const url = blob ? URL.createObjectURL(blob) : convertFileSrc(file.path);
  const item = file.kind === "video" ? document.createElement("video") : new Image();
  const video = item instanceof HTMLVideoElement ? item : null;
  if (video) {
    video.defaultMuted = video.muted = true;
    video.volume = 0;
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.disableRemotePlayback = true;
    video.loop = true;
    video.preload = "auto";
  }
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    video?.pause();
    item.removeAttribute("src");
    video?.load();
    item.remove();
    if (blob) URL.revokeObjectURL(url);
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const ready = video ? "loadeddata" : "load";
      const clear = () => {
        clearTimeout(timeout);
        item.removeEventListener(ready, done);
        item.removeEventListener("error", error);
        signal?.removeEventListener("abort", abort);
      };
      const done = () => {
        clear();
        resolve();
      };
      const error = () => {
        clear();
        reject(Error("无法播放此文件，请检查格式或更换素材"));
      };
      const abort = () => {
        clear();
        reject(new DOMException("Cancelled", "AbortError"));
      };
      const timeout = setTimeout(error, 5500);
      item.addEventListener(ready, done);
      item.addEventListener("error", error);
      signal?.addEventListener("abort", abort, { once: true });
      item.src = url;
    });
    signal?.throwIfAborted();
    const width = video ? video.videoWidth : item.width;
    const height = video ? video.videoHeight : item.height;
    if (!width || !height) throw Error("未找到画面，请选择图片或有画面的视频");
    const seconds =
      video && Number.isFinite(video.duration)
        ? Math.min(15, Math.max(2, Math.ceil(video.duration)))
        : undefined;
    if (!motion && file.kind !== "image") {
      const still = document.createElement("canvas");
      const k = Math.min(1, 2048 / Math.max(width, height));
      still.width = Math.max(1, Math.round(width * k));
      still.height = Math.max(1, Math.round(height * k));
      still.getContext("2d")?.drawImage(item, 0, 0, still.width, still.height);
      dispose();
      return {
        node: still,
        name: file.name,
        seconds,
        portrait: width < height,
        dispose: () => still.remove(),
      };
    }
    if (video && motion) await video.play();
    signal?.throwIfAborted();
    item.draggable = false;
    return { node: item, name: file.name, seconds, portrait: width < height, dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}

export async function pickMedia() {
  const file = await source(null);
  if (!file) return null;
  // Verify that the actual WebView can decode it before replacing a good choice.
  const check = await load(file, false);
  check.dispose();
  const media: ThemeMedia = { key: file.key, fit: check.portrait ? "contain" : "cover" };
  return { media, seconds: check.seconds ?? 4, name: file.name };
}

export async function openMedia(key: string, motion: boolean, signal: AbortSignal) {
  const file = await source(key);
  if (!file) throw Error("未找到素材");
  const player = await load(file, motion, signal);
  Object.assign(player.node.style, { display: "block", width: "100%", height: "100%" });
  player.node.setAttribute("aria-hidden", "true");
  signal.addEventListener("abort", () => player.dispose(), { once: true });
  return player;
}
