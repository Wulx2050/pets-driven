import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { counts, sections } from "./format.mjs";

// Run the standalone WASM build against the serialized model, independently
// of the authoring code and WebGL. No model or SDK is fetched at test time.
const publicRoot = fileURLToPath(new URL("../../public/", import.meta.url));
const scope = {
  console,
  TextDecoder,
  TextEncoder,
  performance,
  setTimeout,
  clearTimeout,
  WebAssembly,
  ArrayBuffer,
  Uint8Array,
  atob,
  location: { href: "http://127.0.0.1/" },
  document: { currentScript: null },
};
scope.self = scope;
scope.window = scope;
vm.runInNewContext(readFileSync(`${publicRoot}purism/purismcore.js`, "utf8"), scope);
const C = scope.PurismCore;

function triangleArea(a, b, c, points) {
  return (
    (points[2 * b] - points[2 * a]) * (points[2 * c + 1] - points[2 * a + 1]) -
    (points[2 * b + 1] - points[2 * a + 1]) * (points[2 * c] - points[2 * a])
  );
}
const requested = process.argv.slice(2);
for (const id of requested.length ? requested : ["codex", "antigravity", "deepseek"]) {
  const path = `${publicRoot}portraits/live2d/${id}/`;
  const bytes = readFileSync(`${path + id}.moc3`);
  // Empty mask spans must be a valid range even for strict external readers.
  const column = (name) => {
    const i = sections.findIndex(([key]) => key === name);
    assert(i >= 0);
    return bytes.readUInt32LE(64 + 4 * i);
  };
  const count = (name) => bytes.readUInt32LE(column("count_info") + counts.indexOf(name) * 4);
  const masks = count("masks");
  const first = column("art_mesh_src.mask_off");
  const length = column("art_mesh_src.mask_len");
  for (let i = 0; i < count("art_meshes"); i++) {
    const start = bytes.readInt32LE(first + i * 4);
    const size = bytes.readInt32LE(length + i * 4);
    assert(
      start >= 0 && size >= 0 && start + size <= masks,
      `Invalid mask span in ${id} mesh ${i}`,
    );
  }
  const json = (file) => JSON.parse(readFileSync(path + file, "utf8"));
  const receipt = json(`${id}.origin.json`);
  const hash = (x) => createHash("sha256").update(x).digest("hex");
  const files = json(`${id}.model3.json`).FileReferences;
  assert.equal(receipt.source, "ai-moe-persona");
  assert.equal(files.Moc, `${id}.moc3`);
  assert.equal(receipt.moc, hash(bytes));
  assert.equal(hash(readFileSync(path + files.Textures[0])), receipt.renderHash);
  const bank = json(`${id}.clips.json`);
  assert.deepEqual(Object.keys(files.Motions), Object.keys(bank));
  assert.equal(Object.keys(bank).length, 12);
  const check = C.Moc.prototype.hasMocConsistency(bytes),
    moc = C.Moc.fromArrayBuffer(bytes);
  assert.equal(check, 1);
  const m = C.Model.fromMoc(moc);
  assert.equal(moc.getError(), 0);
  assert(m.parameters.count >= 19 && m.drawables.count >= 13);
  const p = m.parameters,
    d = m.drawables;
  m.update();
  const initial = d.vertexPositions.map((x) => Array.from(x));
  const report = {};
  const flips = new Map();
  function pose(name) {
    m.update();
    let max = 0;
    for (const [j, v] of d.vertexPositions.entries()) {
      for (let k = 0; k < v.length; k++) {
        assert(Number.isFinite(v[k]));
        max = Math.max(max, Math.abs(initial[j][k] - v[k]));
      }
      if (d.opacities[j] < 0.01) continue;
      const ids = d.indices[j];
      for (let i = 0; i < ids.length; i += 3) {
        const [a, b, c] = [ids[i], ids[i + 1], ids[i + 2]];
        const rest = triangleArea(a, b, c, initial[j]),
          now = triangleArea(a, b, c, v);
        if (rest * now < 0 && Math.abs(rest) > 0.000001) {
          const key = `${name} ${d.ids[j]}`;
          flips.set(key, (flips.get(key) ?? 0) + 1);
        }
      }
    }
    return max * m.canvasinfo.PixelsPerUnit;
  }
  for (const [i, param] of p.ids.entries()) {
    let changed = 0;
    for (const edge of [p.minimumValues[i], p.maximumValues[i]]) {
      p.values.set(p.defaultValues);
      p.values[i] = edge;
      changed = Math.max(changed, pose(param));
    }
    report[param] = +changed.toFixed(2);
    assert(changed > 0.1, param);
  }
  for (const n of [-1, 1]) {
    for (const [i, def] of p.defaultValues.entries()) {
      p.values[i] = def + 0.88 * ((n > 0 ? p.maximumValues[i] : p.minimumValues[i]) - def);
    }
    pose(`ensemble${n}`);
  }
  p.values.set(p.defaultValues);
  assert(pose("neutral") < 0.001);
  assert.equal(receipt.nParameters, p.count);
  assert.equal(receipt.nMesh, d.count);
  for (const [name, [{ File }]] of Object.entries(files.Motions)) {
    const { Meta, Curves } = json(File);
    const clip = bank[name];
    assert.equal(clip.seconds, Meta.Duration);
    assert.equal(clip.loop, Meta.Loop);
    assert.equal(Meta.CurveCount, Curves.length);
    let segments = 0;
    for (const { Id, Segments: s } of Curves) {
      const keys = clip.curves[Id];
      assert(p.ids.includes(Id));
      assert.equal(s.length, 2 + 7 * (keys.length - 1));
      assert.deepEqual(s.slice(0, 2), keys[0]);
      for (let k = 1; k < keys.length; k++) {
        const i = 2 + (k - 1) * 7;
        assert.equal(s[i], 1);
        assert.deepEqual(s.slice(i + 5, i + 7), keys[k]);
        assert.equal(s[i + 2], keys[k - 1][1]);
        assert.equal(s[i + 4], keys[k][1]);
        segments++;
      }
    }
    assert.equal(segments, Meta.TotalSegmentCount);
    assert.equal(Meta.TotalPointCount, 3 * segments + Curves.length);
    // Evaluate at each distinct extremum, not just neutral and bind poses.
    const tracks = Object.entries(clip.curves).map(([key, points]) => [p.ids.indexOf(key), points]);
    const times = new Set(tracks.flatMap(([, keys]) => keys.map(([t]) => t)));
    for (const t of times) {
      p.values.set(p.defaultValues);
      for (const [index, keys] of tracks) {
        if (!t) continue;
        const i = keys.findIndex(([at]) => at >= t);
        const [s, a] = keys[i - 1],
          [e, b] = keys[i],
          f = (t - s) / (e - s);
        p.values[index] = a + (b - a) * f * f * (3 - 2 * f);
      }
      pose(name);
    }
  }
  assert.deepEqual(Object.fromEntries(flips), {});
  console.log(
    id,
    p.count,
    "parameters,",
    d.count,
    "meshes,",
    Object.keys(bank).length,
    "clips verified",
  );
  if (process.env.DETAIL) console.log(report);
  m.release();
  moc._release();
}
