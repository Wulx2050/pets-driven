import { context2d } from "../canvas";
import type { Provider } from "../model";
import { type Action, drawing, type Frame, sheets, type Track, track } from "./frames";

const reduction = 4;
type Page = { image: HTMLImageElement; alpha: Uint8ClampedArray; stride: number };
// Hold a decode while it is in flight, then let the last actor or replay
// own the decoded page. Closing a room can release the large sheets.
const pages = new Map<string, WeakRef<Page>>();
const requests = new Map<string, Promise<Page | undefined>>();

async function decode(src: string, width: number, height: number): Promise<Page> {
  const image = new Image();
  image.src = src;
  await image.decode();
  if (image.naturalWidth !== width || image.naturalHeight !== height)
    throw new Error("Invalid pose sheet");
  // One small readback, shared by every visible instance, even with a
  // thousand sessions merged. Never sample a fresh canvas on pointer move.
  const canvas = document.createElement("canvas");
  const stride = Math.ceil(width / reduction);
  canvas.width = stride;
  canvas.height = Math.ceil(height / reduction);
  const ctx = context2d(canvas, { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width / reduction, height / reduction);
  const alpha = ctx.getImageData(0, 0, stride, canvas.height).data;
  return { image, alpha, stride };
}

export class Cells {
  private loaded = new Map<Track, Page>();
  private current?: { page: Page; frame: Frame; lift: number; offset: number };
  constructor(readonly role: Provider) {}
  async prepare() {
    const assets = sheets[this.role];
    await Promise.all(
      (Object.keys(assets) as Track[]).map(async (clip) => {
        const sheet = assets[clip];
        const url = `/portraits/movement/${this.role}-${clip}.png`;
        const cached = pages.get(url)?.deref();
        if (cached) {
          this.loaded.set(clip, cached);
          return;
        }
        let pending = requests.get(url);
        if (!pending) {
          // Installations with only the original local illustration can still
          // use every standing expression, gesture, and accessible control.
          pending = decode(url, sheet.width, sheet.height)
            .then((page) => {
              pages.set(url, new WeakRef(page));
              return page;
            })
            .catch(() => undefined)
            .finally(() => requests.delete(url));
          requests.set(url, pending);
        }
        const page = await pending;
        if (page) this.loaded.set(clip, page);
      }),
    );
  }
  get ready() {
    return this.loaded.size === Object.keys(sheets[this.role]).length;
  }
  has(clip: Track) {
    return this.loaded.has(clip);
  }
  hit(x: number, y: number) {
    if (!this.current) return undefined;
    const { page, frame: f, lift, offset } = this.current;
    const px = f.x + (x - offset) * f.unit,
      py = f.y + (y + lift) * f.unit;
    if (px < 0 || px >= f.w || py < 0 || py >= f.h) return false;
    const i =
      Math.floor((px + f.sx) / reduction) + Math.floor((py + f.sy) / reduction) * page.stride;
    return page.alpha[4 * i + 3] > 55;
  }
  clear() {
    this.current = undefined;
  }
  draw(ctx: CanvasRenderingContext2D, cx: number, floor: number, height: number, a: Action) {
    const name = track(a);
    const page = this.loaded.get(name);
    const f = sheets[this.role][name].frames[drawing(this.role, a)];
    if (!page || !f) return false;
    const lift = a.lift ?? 0,
      scale = height / f.unit;
    const offset = a.offset ?? 0;
    this.current = { page, frame: f, lift, offset };
    ctx.save();
    ctx.translate(cx + offset * height, floor - height * lift);
    ctx.drawImage(
      page.image,
      f.sx,
      f.sy,
      f.w,
      f.h,
      -f.x * scale,
      -f.y * scale,
      f.w * scale,
      f.h * scale,
    );
    ctx.restore();
    return true;
  }
}
