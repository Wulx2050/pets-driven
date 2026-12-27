import type { Provider } from "../model";
import { type Batch, createBatch, updateBatch } from "./vertices";

interface Moc {
  _release(): void;
  getError(): number;
}
interface Model {
  parameters: {
    ids: string[];
    values: Float32Array;
    defaultValues: Float32Array;
    minimumValues: Float32Array;
    maximumValues: Float32Array;
  };
  drawables: {
    vertexPositions: Float32Array[];
    vertexUvs: Float32Array[];
    opacities: Float32Array;
    indices: Uint16Array[];
    ids: string[];
  };
  update(): void;
  release(): void;
}
interface Core {
  Logging: { csmSetLogFunction(logger: (s: string) => void): void };
  Memory: { initializeAmountOfMemory(size: number): void };
  Moc: {
    fromArrayBuffer(data: ArrayBuffer): Moc | null;
    prototype: { hasMocConsistency(data: ArrayBuffer): number };
  };
  Model: { fromMoc(moc: Moc): Model | null };
}
type Global = Window & { PurismCore?: Core };
let ready: Promise<Core> | undefined;
function core() {
  ready ??= new Promise<Core>((resolve, reject) => {
    const init = () => {
      const lib = (window as Global).PurismCore;
      if (!lib) return reject(Error("Purism Core unavailable"));
      // Do this once, before creating any views into the WASM heap.
      lib.Memory.initializeAmountOfMemory(32 * 1024 * 1024);
      lib.Logging.csmSetLogFunction((message) => console.debug("[MOC3]", message));
      resolve(lib);
    };
    if ((window as Global).PurismCore) {
      init();
      return;
    }
    const tag = document.createElement("script");
    tag.src = "/purism/purismcore.js";
    tag.onload = init;
    tag.onerror = () => reject(Error("Failed to load local model runtime"));
    document.head.append(tag);
  });
  return ready;
}

export type Parameters = Record<string, number>;
export interface Animation {
  id: Provider;
  meshes: number;
  names: readonly string[];
  vertices: (parameters: Parameters) => Batch;
}
// Only the three bundled, locally compiled MOC3 assets are eligible here.
// Neither executable paths nor guest manifests are accepted as model URLs.
export async function loadModel(id: Provider, image: HTMLImageElement): Promise<Animation> {
  const base = `/portraits/live2d/${id}/${id}`;
  const [lib, manifest, data] = await Promise.all([
    core(),
    fetch(`${base}.model3.json`).then((r) => r.json()),
    fetch(`${base}.moc3`).then((r) => r.arrayBuffer()),
  ]);
  if (
    manifest.Version !== 3 ||
    manifest.FileReferences?.Moc !== `${id}.moc3` ||
    manifest.FileReferences?.Textures?.[0] !== `${id}.png` ||
    !lib.Moc.prototype.hasMocConsistency(data)
  )
    throw Error(`Invalid built-in model ${id}`);
  const moc = lib.Moc.fromArrayBuffer(data);
  if (!moc) throw Error(`MOC3 failed to load for ${id}`);
  const m = lib.Model.fromMoc(moc);
  if (!m || moc.getError()) throw Error(`Failed to initialize ${id}`);
  const p = m.parameters,
    batch = createBatch(image, m.drawables);
  return {
    id,
    names: p.ids,
    meshes: m.drawables.ids.length,
    vertices(parameters) {
      // One stateless model per illustration, even for many expanded slots.
      // Set *every* parameter before evaluating to prevent pose leakage.
      for (let i = 0; i < p.ids.length; i++) {
        const x = parameters[p.ids[i]] ?? p.defaultValues[i];
        p.values[i] = Math.max(p.minimumValues[i], Math.min(p.maximumValues[i], x));
      }
      m.update();
      return updateBatch(batch, m.drawables);
    },
  };
}
