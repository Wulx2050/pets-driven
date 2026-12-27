export type Batch = {
  image: HTMLImageElement;
  points: Float32Array;
  indices: Uint16Array;
};
type Drawables = {
  vertexPositions: Float32Array[];
  vertexUvs: Float32Array[];
  opacities: Float32Array;
  indices: Uint16Array[];
};
export function createBatch(image: HTMLImageElement, d: Drawables): Batch {
  const count = d.vertexUvs.reduce((n, vec) => n + vec.length / 2, 0);
  if (count > 65535) throw Error("Too many vertices for one batch");
  const points = new Float32Array(count * 5);
  const indices = new Uint16Array(d.indices.reduce((n, part) => n + part.length, 0));
  let first = 0,
    offset = 0;
  // Fixed source order, one texture, no masks or animated draw orders.
  for (const [i, uv] of d.vertexUvs.entries()) {
    for (const idx of d.indices[i]) indices[offset++] = first + idx;
    for (let j = 0; j < uv.length; j += 2) {
      points[first * 5 + 2] = uv[j];
      points[first * 5 + 3] = 1 - uv[j + 1];
      first++;
    }
  }
  return { image, points, indices };
}

export function updateBatch(b: Batch, d: Drawables) {
  let k = 0;
  for (let i = 0; i < d.vertexPositions.length; i++) {
    const v = d.vertexPositions[i],
      opacity = d.opacities[i];
    for (let j = 0; j < v.length; j += 2) {
      b.points[k] = v[j];
      b.points[k + 1] = v[j + 1];
      b.points[k + 4] = opacity;
      k += 5;
    }
  }
  return b;
}
