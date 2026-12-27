import { context2d } from "../canvas";
import { halfHeight, halfWidth, renderer, type Surface } from "./gpu";
import type { Batch } from "./vertices";

// Remote desktops and machines with disabled WebGL still run the MOC3 model.
// The fallback rasterises the same vertices and samples a cached mip level.
let gpu: ReturnType<typeof renderer>;
let tried = false;
const atlasCache = new WeakMap<Batch, Map<number, { px: Uint32Array; w: number; h: number }>>();
function atlas(b: Batch, level: number) {
  const levels = atlasCache.get(b) ?? new Map();
  atlasCache.set(b, levels);
  let img = levels.get(level);
  if (!img) {
    const c = document.createElement("canvas"),
      w = Math.round((level * b.image.naturalWidth) / b.image.naturalHeight);
    c.width = w;
    c.height = level;
    const ctx = context2d(c, { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(b.image, 0, 0, w, level);
    img = { px: new Uint32Array(ctx.getImageData(0, 0, w, level).data.buffer), w, h: level };
    levels.set(level, img);
  }
  return img;
}
let cpu:
  | { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; frame: ImageData; px: Uint32Array }
  | undefined;
function software(b: Batch, pixels: number): Surface {
  const level = pixels < 520 ? 448 : 960;
  const tex = atlas(b, level);
  const w = Math.ceil(level * halfWidth),
    h = Math.ceil(level * halfHeight);
  if (!cpu || cpu.canvas.width !== w || cpu.canvas.height !== h) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = context2d(canvas),
      frame = ctx.createImageData(w, h);
    cpu = { canvas, ctx, frame, px: new Uint32Array(frame.data.buffer) };
  }
  const target = cpu.px,
    v = b.points,
    ids = b.indices,
    scale = level / 2;
  const originX = w * 0.5,
    originY = h * 0.5;
  target.fill(0);
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i] * 5,
      bx = ids[i + 1] * 5,
      c = ids[i + 2] * 5,
      opacity = v[a + 4];
    if (opacity < 0.005) continue;
    const x = originX + v[a] * scale,
      y = originY - v[a + 1] * scale;
    const u = v[a + 2] * tex.w,
      r = v[a + 3] * tex.h;
    const ex = (v[bx] - v[a]) * scale,
      ey = (v[a + 1] - v[bx + 1]) * scale;
    const fx = (v[c] - v[a]) * scale,
      fy = (v[a + 1] - v[c + 1]) * scale;
    const determinant = ex * fy - fx * ey;
    if (Math.abs(determinant) < 0.00001) continue;
    const left = Math.max(0, Math.ceil(x + Math.min(0, ex, fx) - 0.5)),
      right = Math.min(w - 1, Math.floor(x + Math.max(0, ex, fx) - 0.5));
    const top = Math.max(0, Math.ceil(y + Math.min(0, ey, fy) - 0.5)),
      bottom = Math.min(h - 1, Math.floor(y + Math.max(0, ey, fy) - 0.5));
    const du = (v[bx + 2] - v[a + 2]) * tex.w,
      dr = (v[bx + 3] - v[a + 3]) * tex.h;
    const eu = (v[c + 2] - v[a + 2]) * tex.w,
      er = (v[c + 3] - v[a + 3]) * tex.h;
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++) {
        const x0 = col + 0.5 - x,
          y0 = row + 0.5 - y;
        const k = (x0 * fy - y0 * fx) / determinant,
          l = (y0 * ex - x0 * ey) / determinant;
        if (k < -0.0001 || l < -0.0001 || k + l > 1.0001) continue;
        const ix = ((u + k * du + l * eu) | 0) + ((r + k * dr + l * er) | 0) * tex.w;
        const texel = tex.px[ix];
        if (!(texel >>> 24)) continue;
        const dest = row * w + col;
        if (opacity >= 0.995) target[dest] = texel;
        else {
          const old = target[dest],
            t = 1 - opacity;
          const rg = ((texel & 0xff00ff) * opacity + (old & 0xff00ff) * t) & 0xff00ff;
          const green = ((texel & 0xff00) * opacity + (old & 0xff00) * t) & 0xff00;
          target[dest] = 0xff000000 | rg | green;
        }
      }
  }
  cpu.ctx.putImageData(cpu.frame, 0, 0);
  return { canvas: cpu.canvas, w, h, top: 0 };
}
export function paint(ctx: CanvasRenderingContext2D, b: Batch, x: number, feet: number, h: number) {
  const pixels = Math.ceil(Math.min(1800, Math.max(224, h * ctx.getTransform().a * 1.24)));
  if (!tried) {
    tried = true;
    try {
      gpu = renderer();
    } catch {
      gpu = undefined;
    }
  }
  let result = gpu?.(b, pixels);
  if (!result) result = software(b, pixels);
  const width = h * halfWidth,
    height = h * halfHeight;
  ctx.drawImage(
    result.canvas,
    0,
    result.top,
    result.w,
    result.h,
    x - width * 0.5,
    feet - h * 0.5 - height * 0.5,
    width,
    height,
  );
  return gpu && result.canvas !== cpu?.canvas ? "gpu" : "cpu";
}
