// A small authoring backend for Cubism 4 models. For binary layout and grid
// ordering see format.mjs and LICENSE. Only our own mesh plans are inputs.
import assert from "node:assert/strict";
import { counts, sections } from "./format.mjs";

const sizes = { F32: 4, I32: 4, U16: 2, U8: 1, STR64: 64, RUNTIME_PTR: 8 };
const align = (x) => Math.ceil(x / 64) * 64;
const firstOffset = 0x7c0;
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

function encode(data, width, height, ppu) {
  const header = Buffer.alloc(firstOffset);
  header.write("MOC3");
  header[4] = 3;
  const chunks = [header],
    totals = {};
  for (const [key, kind, len] of sections) {
    if (kind === "RUNTIME_PTR" || !data[key]) continue;
    totals[len] ??= data[key].length;
    assert.equal(data[key].length, totals[len], key);
  }
  const canvas = new Float32Array([
    ppu,
    width / 2 / ppu,
    height / 2 / ppu,
    width / ppu,
    height / ppu,
  ]);
  let offset = firstOffset;
  for (const [i, [key, kind, len]] of sections.entries()) {
    if (sections[i - 1]?.[1] !== "RUNTIME_PTR" || kind === "RUNTIME_PTR") {
      chunks.push(Buffer.alloc(align(offset) - offset));
      offset = align(offset);
    }
    header.writeUInt32LE(offset, 64 + i * 4);
    const n = totals[len] ?? 0,
      line = data[key];
    let chunk;
    if (key === "count_info")
      chunk = bytes(new Int32Array(counts.map((name) => totals[name] ?? 0)));
    else if (key === "canvas_info") chunk = Buffer.concat([bytes(canvas), Buffer.from([1])]);
    else if (!line) {
      assert(kind === "RUNTIME_PTR" || n === 0, `Missing channel ${key}`);
      chunk = Buffer.alloc(n * sizes[kind]);
    } else if (kind === "STR64") {
      chunk = Buffer.alloc(n * 64);
      for (const [j, id] of line.entries()) {
        assert.match(id, /^[A-Za-z][A-Za-z0-9_]{0,62}$/);
        chunk.write(id, j * 64);
      }
    } else {
      assert(line.every(Number.isFinite), key);
      const Type = { F32: Float32Array, I32: Int32Array, U16: Uint16Array, U8: Uint8Array }[kind];
      chunk = bytes(new Type(line));
    }
    chunks.push(chunk);
    offset += chunk.length;
  }
  return Buffer.concat(chunks, align(offset));
}

function cells(axes) {
  // The first bound parameter is the fastest varying axis.
  let out = [{}];
  for (const { id, keys } of axes) {
    out = keys.flatMap((v) => out.map((cell) => ({ ...cell, [id]: v })));
  }
  return out;
}

export function compile({ width, height, params, warps, meshes }) {
  const ppu = height / 2;
  const t = Object.create(null);
  const col = (key) => (t[key] ??= []);
  const put = (key, ...vs) => col(key).push(...vs);
  const row = (prefix, obj) => {
    for (const [k, v] of Object.entries(obj)) put(`${prefix}.${k}`, v);
  };
  const table = (prefix, id, index) =>
    row(prefix, { id, binding_idx: index, visible: 1, enable: 1 });
  const paramIndex = new Map();
  const bindings = new Map();
  function binding(ids) {
    const key = ids.join(",");
    if (bindings.has(key)) return bindings.get(key);
    const index = bindings.size;
    bindings.set(key, index);
    row("binding_src", {
      key_table_idx_off: col("key_table_idx_src.idx").length,
      key_table_idx_len: ids.length,
    });
    for (const id of ids) {
      assert(paramIndex.has(id), `Unknown parameter ${id}`);
      put("key_table_idx_src.idx", paramIndex.get(id));
    }
    return index;
  }
  binding([]);
  for (const [i, { id, keys, def }] of params.entries()) {
    assert(!paramIndex.has(id));
    paramIndex.set(id, i);
    row("param_src", {
      id,
      minimum_value: keys[0],
      maximum_value: keys.at(-1),
      default_value: def,
      repeat: 0,
      decimal_places: 2,
      key_table_off: i,
      key_table_len: 1,
    });
    row("key_table_src", { keys_off: col("keys_src.key").length, keys_len: keys.length });
    put("keys_src.key", ...keys);
  }

  const parts = [...new Set(["Root", ...meshes.map((m) => m.part)])];
  for (const [i, id] of parts.entries()) {
    table("part_src", `Part${id}`, 0);
    row("part_src", { keyform_off: i, key_len: 1, parent_part_idx: i === 0 ? -1 : 0 });
    put("part_key_src.draw_order", 500);
  }
  const position = col("key_pos_src.xy");
  function forms(prefix, src, points, order) {
    const offset = col(`${prefix}_key_src.opacity`).length;
    const grid = cells(src.axes.map((id) => params[paramIndex.get(id)]));
    assert(grid.length <= 243, "Split high-dimensional bindings across deformers");
    for (const cell of grid) {
      row(`${prefix}_key_src`, { key_pos_off: position.length, opacity: src.opacity?.(cell) ?? 1 });
      if (order !== undefined) put("art_mesh_key_src.draw_order", order);
      for (const [index, p] of points.entries()) {
        const [x, y] = src.pose(p, cell, index);
        // A child uses the unit square of its warp. Root coordinates are
        // expressed in model units around the centre, with positive Y up.
        if (src.parent >= 0) position.push(x / width, 1 - y / height);
        else position.push((x - width / 2) / ppu, (height / 2 - y) / ppu);
      }
      while (position.length % 16) position.push(0);
    }
    return { keyform_off: offset, key_len: grid.length, vertex_count: points.length };
  }

  for (const [i, w] of warps.entries()) {
    assert(w.parent < i);
    const b = binding(w.axes),
      points = [];
    table("deformer_src", w.id, b);
    row("deformer_src", {
      parent_part_idx: 0,
      parent_deformer_idx: w.parent,
      type: 0,
      local_idx: i,
    });
    for (let y = 0; y <= w.row; y++)
      for (let x = 0; x <= w.col; x++) points.push([(width * x) / w.col, height * (1 - y / w.row)]);
    row("warp_src", {
      binding_idx: b,
      ...forms("warp", w, points),
      row: w.row,
      col: w.col,
      quad_transform: 1,
    });
  }
  const uvs = col("uv_src.xy"),
    indices = col("idx_src.idx");
  for (const [i, m] of meshes.entries()) {
    assert(m.indices.every((k) => k >= 0 && k < m.points.length && k < 65536));
    assert(m.parent < warps.length);
    table("art_mesh_src", m.id, binding(m.axes));
    row("art_mesh_src", {
      ...forms("art_mesh", m, m.points, 400 + i),
      parent_part_idx: parts.indexOf(m.part),
      parent_deformer_idx: m.parent,
      texture_no: 0,
      drawable_flag: 4,
      uv_off: uvs.length,
      idx_off: indices.length,
      idx_len: m.indices.length,
      // Keep empty ranges valid for runtimes that check both bounds.
      mask_off: 0,
      mask_len: 0,
    });
    for (const [x, y, u = x, v = y] of m.points) uvs.push(u / width, 1 - v / height);
    for (const k of m.indices) indices.push(k);
    row("draw_group_obj_src", { type: 0, idx: i, self_group_idx: -1 });
  }
  row("draw_group_src", {
    obj_off: 0,
    obj_len: meshes.length,
    obj_total_count: meshes.length,
    max_order: 399 + meshes.length,
    min_order: 400,
  });
  return encode(t, width, height, ppu);
}
