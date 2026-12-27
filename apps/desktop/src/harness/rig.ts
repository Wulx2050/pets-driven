import { Cells } from "./body/cel";
import { context2d } from "./canvas";
import { type Animation, loadModel } from "./live2d/core";
import { type Bank, Driver, type Pose } from "./live2d/motion";
import { paint } from "./live2d/surface";
import type { Batch } from "./live2d/vertices";
import { type Provider, portrait } from "./model";

export type { Pose } from "./live2d/motion";
export const neutral: Pose = {
  time: 0,
  faceX: 0,
  faceY: 0,
  bounce: 0,
  relish: 0,
  lean: 0,
  action: 0,
  lift: 0,
  motion: true,
};
type Asset = { image: HTMLImageElement; model: Animation; bank: Bank; alpha: Uint8ClampedArray };
const assets = new Map<Provider, Promise<Asset>>();
const mw = 192,
  mh = 344;
async function load(provider: Provider): Promise<Asset> {
  const image = new Image();
  image.src = portrait(provider);
  const clips = fetch(`/portraits/live2d/${provider}/${provider}.clips.json`).then(
    (r) => r.json() as Promise<Bank>,
  );
  await image.decode();
  const [model, bank] = await Promise.all([loadModel(provider, image), clips]);
  const mask = document.createElement("canvas");
  mask.width = mw;
  mask.height = mh;
  const ctx = context2d(mask, { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, mw, mh);
  return { image, model, bank, alpha: ctx.getImageData(0, 0, mw, mh).data };
}

export class Rig {
  readonly cells: Cells;
  readonly width: number;
  readonly height = 745;
  readonly driver = new Driver();
  private points?: Float32Array;
  private indices?: Uint16Array;
  private lift = 0;
  private backend = "";
  constructor(
    readonly provider: Provider,
    private asset: Asset,
    private interactive: boolean,
  ) {
    this.cells = new Cells(provider);
    this.width = (this.height * asset.image.naturalWidth) / asset.image.naturalHeight;
  }
  clips() {
    return this.asset.bank;
  }
  private remember(b: Batch) {
    // Keep only the transformed surface for this particular slot. The WASM
    // model and texture are reused by the next instance of the same role.
    this.points ??= new Float32Array(b.points.length);
    this.points.set(b.points);
    this.indices = b.indices;
  }
  opaque(u: number, v: number) {
    const hit = this.cells.hit(((u - 0.5) * this.width) / this.height, v - 1);
    if (hit !== undefined) return hit;
    const xx = ((u - 0.5) * 2 * this.width) / this.height,
      yy = 1 - 2 * (v + this.lift);
    if (Math.abs(xx) > 0.76 || Math.abs(yy) > 1.11) return false;
    const a = this.points,
      ids = this.indices;
    if (!a || !ids) return false;
    for (let i = ids.length - 3; i >= 0; i -= 3) {
      const p = ids[i] * 5,
        q = ids[i + 1] * 5,
        r = ids[i + 2] * 5;
      if (
        a[p + 4] < 0.24 ||
        xx < Math.min(a[p], a[q], a[r]) ||
        xx > Math.max(a[p], a[q], a[r]) ||
        yy < Math.min(a[p + 1], a[q + 1], a[r + 1]) ||
        yy > Math.max(a[p + 1], a[q + 1], a[r + 1])
      )
        continue;
      const ex = a[q] - a[p],
        ey = a[q + 1] - a[p + 1],
        fx = a[r] - a[p],
        fy = a[r + 1] - a[p + 1];
      const det = ex * fy - ey * fx;
      if (Math.abs(det) < 1e-12) continue;
      const tx = xx - a[p],
        ty = yy - a[p + 1];
      const k = (tx * fy - ty * fx) / det,
        l = (ty * ex - tx * ey) / det;
      if (k < 0 || l < 0 || k + l > 1) continue;
      const x = (a[p + 2] * (1 - k - l) + a[q + 2] * k + a[r + 2] * l) * mw;
      const y = (a[p + 3] * (1 - k - l) + a[q + 3] * k + a[r + 3] * l) * mh;
      if (this.asset.alpha[(Math.floor(y) * mw + Math.floor(x)) * 4 + 3] > 55) return true;
    }
    return false;
  }
  draw(ctx: CanvasRenderingContext2D, center: number, feet: number, height: number, pose: Pose) {
    if (pose.motion && pose.body && this.cells.draw(ctx, center, feet, height, pose.body)) {
      if (this.backend !== pose.body.clip) {
        this.backend = pose.body.clip;
        ctx.canvas.dataset.render = `cel-${this.backend}`;
      }
      return;
    }
    this.cells.clear();
    const params = this.driver.evaluate(this.provider, pose, this.asset.bank);
    const batch = this.asset.model.vertices(params);
    this.lift = pose.motion ? pose.lift / height : 0;
    const method = paint(ctx, batch, center, feet - this.lift * height, height);
    if (this.interactive) this.remember(batch);
    if (this.backend !== method) {
      this.backend = method;
      ctx.canvas.dataset.render = `moc3-${method}`;
    }
  }
}

export async function rig(provider: Provider, quality = 1, interactive = false) {
  let data = assets.get(provider);
  if (!data) {
    data = load(provider);
    assets.set(provider, data);
    data.catch(() => assets.delete(provider));
  }
  return new Rig(provider, await data, interactive && quality > 0);
}
