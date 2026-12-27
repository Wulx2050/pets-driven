// Binding data is expressed on the portrait in full-size pixel coordinates.
// The original transparent PNG doubles as the atlas. No skin is mirrored
// or repainted. The eyelid and lip surfaces use local UVs on this same map.
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const ease = (x, a, b) => smooth((x - a) / (b - a));
const sq = (x) => x * x;
const _range = (n) => Array.from({ length: n }, (_, i) => i);
const lerp = (x, y, w) => x * (1 - w) + y * w;
const rotate = ([x, y], [cx, cy], a) => [
  (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a) + cx,
  (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a) + cy,
];

function distance(x, y, edges) {
  let inside = false,
    min = Infinity;
  for (let i = 0; i < edges.length; i += 2) {
    const ax = edges[i],
      ay = edges[i + 1],
      bx = edges[(i + 2) % edges.length],
      by = edges[(i + 3) % edges.length];
    const u = bx - ax,
      v = by - ay;
    if (ay > y !== by > y && x < ax + (u * (y - ay)) / v) inside = !inside;
    const t = clamp(((x - ax) * u + (y - ay) * v) / (u * u + v * v));
    min = Math.min(min, sq(x - (ax + t * u)) + sq(y - (ay + t * v)));
  }
  return inside ? Math.sqrt(min) : 0;
}

function skeleton(profile) {
  const { neck, face, hips, chin } = profile;
  return [
    {
      id: "WarpStance",
      parent: -1,
      col: 9,
      row: 16,
      axes: ["ParamBodyAngleX", "ParamBodyAngleY", "ParamBodyAngleZ", "ParamBreath"],
      pose: ([x, y], p) => {
        const balance = p.ParamBodyAngleX / 10,
          dip = p.ParamBodyAngleY / 10,
          roll = p.ParamBodyAngleZ / 10;
        const above = ease(y, 1680, hips[1]),
          ribs = ease(y, hips[1] + 40, neck[1] + 90);
        const [tx, ty] = rotate([x, y], hips, roll * 0.075 * above);
        return [
          tx + balance * (30 * above + 9 * ribs) - balance * ribs * (x - hips[0]) * 0.02,
          ty - 13 * p.ParamBreath * ribs + dip * (34 * above + 7 * ribs),
        ];
      },
    },
    {
      id: "WarpNeck",
      parent: 0,
      col: 20,
      row: 36,
      axes: ["ParamAngleX", "ParamAngleY", "ParamAngleZ"],
      pose: ([x, y], p) => {
        const turn = p.ParamAngleX / 30,
          nod = p.ParamAngleY / 30,
          tilt = p.ParamAngleZ / 30;
        const at = ease(y, chin + 198, chin - 70) * ease(Math.abs(x - face[0]), 406, 134);
        const nose = ease(Math.hypot(x - face[0], (y - face[1]) * 0.7), 217, 78);
        const [tx, ty] = rotate([x, y], neck, tilt * 0.155 * at);
        return [
          tx + (turn * (13 + 16 * nose) - nod * 6) * at,
          ty +
            (-nod * (18 + 9 * nose) +
              turn * (x - face[0]) * 0.04 -
              (y - face[1]) * Math.abs(nod) * 0.042) *
              at,
        ];
      },
    },
    {
      id: "WarpFabric",
      parent: 1,
      col: 16,
      row: 30,
      axes: ["ParamHairSide", "ParamHairBack"],
      pose: ([x, y], p) => {
        const s = x < face[0] ? -1 : 1;
        const side =
          ease(Math.abs(x - face[0]), 97, 345) *
          ease(y, face[1], face[1] + 220) *
          ease(y, 1330, 930);
        const lower =
          ease(y, 645, 1180) * ease(y, 1570, 1210) * ease(Math.abs(x - hips[0]), 122, 291);
        return [
          x + side * 31 * p.ParamHairSide + lower * 27 * p.ParamHairBack,
          y + s * side * 11 * p.ParamHairSide + lower * (s * 9 - 4) * p.ParamHairBack,
        ];
      },
    },
  ];
}

// Separate mesh groups share identical displacements along common edges.
// This avoids exposed holes where a forearm contacts a sleeve or the face.
function skin(profile, png) {
  const { width, height, data } = png;
  const step = 18,
    cols = Math.ceil(width / step),
    rows = Math.ceil(height / step);
  const grid = [],
    stride = cols + 1;
  const groups = new Map();
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const x = Math.min(i * step, width),
        y = Math.min(j * step, height);
      const weights = [];
      for (const [id, label, [ax, ay], [dx, dy], edges, f] of profile.zones) {
        const d = distance(x, y, edges);
        if (d <= 0) continue;
        const free = id === "Orb" || label === "StarL";
        const spring = id.startsWith("Ear")
          ? 83
          : id === "Tuft"
            ? 52
            : id === "Hem"
              ? 135
              : id === "Ribbon"
                ? 136
                : id === "ArmL"
                  ? 118
                  : id === "Tail"
                    ? 244
                    : 243;
        const spread = Math.max(f, Math.hypot(dx, dy) * 2.16);
        const r = Math.hypot(x - ax, y - ay);
        const gain = free ? ease(r, 167, 75) : smooth(d / spread) * ease(r, 3, spring);
        if (gain > 0.00001) weights.push({ id: `Param${id}`, label, dx: dx * gain, dy: dy * gain });
      }
      grid.push({ x, y, weights });
    }
  function triangle(a, b, c) {
    const ids = [a, b, c];
    const deform = ids.flatMap((id) => grid[id].weights);
    const axes = Array.from(new Set(deform.map((v) => v.id))).sort();
    const label = deform[0]?.label ?? "Portrait";
    const key = `${label}-${axes.join("-")}`;
    let group = groups.get(key);
    if (!group) {
      group = { axes, part: label, id: `Art${label}${groups.size}`, indices: [], verts: new Map() };
      groups.set(key, group);
    }
    for (const i of ids) {
      if (!group.verts.has(i)) group.verts.set(i, group.verts.size);
      group.indices.push(group.verts.get(i));
    }
  }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = i + j * stride,
        b = a + 1,
        c = a + stride,
        d = c + 1;
      let seen = false;
      for (let y = Math.max(0, grid[a].y - 2); y < Math.min(grid[d].y + 2, height) && !seen; y++) {
        for (let x = Math.max(grid[a].x - 2, 0); x < Math.min(grid[d].x + 2, width); x++) {
          if (data[(y * width + x) * 4 + 3] > 0) {
            seen = true;
            break;
          }
        }
      }
      if (!seen) continue;
      triangle(a, c, b);
      triangle(b, c, d);
    }
  return Array.from(groups.values(), ({ verts, ...m }) => {
    const vs = Array.from(verts.keys(), (i) => grid[i]);
    return {
      ...m,
      parent: 2,
      points: vs.map(({ x, y }) => [x, y]),
      pose: ([x, y], p, i) => {
        for (const k of vs[i].weights) {
          x += p[k.id] * k.dx;
          y += p[k.id] * k.dy;
        }
        return [x, y];
      },
    };
  });
}

function surface(id, part, axes, w, h, point, pose, opacity) {
  const points = [],
    indices = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = points.length;
      points.push(point(x, y));
      if (x && y) indices.push(i - w - 1, i - 1, i - w, i - w, i - 1, i);
    }
  return { id, part, axes, points, indices, pose, opacity, parent: 2 };
}

function eye(profile, side) {
  const samples = profile.eyes[side],
    count = samples.length;
  const suffix = side ? "R" : "L";
  const open = `ParamEye${suffix}Open`;
  const part = `Eye${suffix}`;
  const [sx, sy, ex, ey] = profile.skin[side];
  const lid = (i) => {
    const [x] = samples[i],
      a = samples[0],
      b = samples.at(-1);
    const w = (x - a[0]) / (b[0] - a[0]);
    return lerp(a[2], b[2], w) + Math.sin(Math.PI * w) * 7;
  };
  // Cover the open iris with skin from the same cheek. Keep the hair and
  // fingertip outside this contour, even when one eye winks on its own.
  const behind = surface(
    `Skin${suffix}`,
    part,
    [open],
    count,
    2,
    (i, j) => {
      const [x, t, b] = samples[i];
      return [x, j ? b + 1.5 : t - 1.5, (j ? ex : sx) + (i / count - 0.5) * 4, j ? ey : sy];
    },
    (p) => p,
    (v) => clamp((1 - v[open]) * 15),
  );
  const axis = [open, "ParamEyeBallX", "ParamEyeBallY"];
  const iris = surface(
    `Iris${suffix}`,
    part,
    axis,
    count,
    9,
    (i, j) => {
      const [x, t, b] = samples[i];
      return [x, lerp(t - 1.5, b + 1.5, j / 8)];
    },
    ([x, y], p, n) => {
      const i = n % count,
        j = Math.floor(n / count),
        f = p[open];
      const [, , b] = samples[i],
        thickness = b - samples[i][1] + 3;
      const span = samples.at(-1)[0] - samples[0][0];
      const inner =
        Math.sin((Math.PI * (x - samples[0][0])) / span) *
        Math.sin((Math.PI * j) / 8) *
        f *
        ease(thickness, 12, 35);
      return [
        x + inner * p.ParamEyeBallX * 2.75,
        lerp(lid(i), y, Math.max(f, 0.019)) + inner * p.ParamEyeBallY * 1.75,
      ];
    },
    (v) => clamp(v[open] * 4),
  );
  const lash = surface(
    `Lash${suffix}`,
    part,
    [open],
    count,
    2,
    (i, j) => {
      const [x] = samples[i],
        a = Math.sin((Math.PI * i) / (count - 1));
      const [, top] = samples[Math.floor(count / 2)];
      return [
        x,
        lid(i) + (j - 0.5) * (0.3 + 3.8 * a),
        samples[Math.floor(count / 2)][0] + a,
        top + 4,
      ];
    },
    (pt) => pt,
    (v) => 1 - clamp(v[open] * 2.5),
  );
  return [behind, iris, lash];
}

function mouth({ lip: [x, y, rx, ry, angle] }) {
  const w = 13,
    h = 11;
  const rotateMouth = (cx, cy) => rotate([cx + x, cy + y], [x, y], angle);
  return surface(
    "Mouth",
    "Mouth",
    ["ParamMouthOpenY", "ParamMouthForm"],
    w,
    h,
    (i, j) => {
      const dx = ((2 * i) / (w - 1) - 1) * (rx + 6),
        dy = ((2 * j) / (h - 1) - 1) * (ry + 11);
      return [...rotateMouth(dx, dy), undefined, undefined, dx, dy];
    },
    ([, , , , dx, dy], p) => {
      const edge = ease(Math.abs(dx), rx + 6, rx - 1) * ease(Math.abs(dy), ry + 11, ry);
      const spread = ry < 9 ? p.ParamMouthOpenY * 0.68 : (p.ParamMouthOpenY - 1) * 0.88;
      return rotateMouth(
        dx * (1 + edge * 0.055 * p.ParamMouthForm),
        dy + edge * (dy * spread + (0.3 - sq(dx / rx)) * p.ParamMouthForm * 2.1),
      );
    },
  );
}

export function geometry(profile, png) {
  const warps = skeleton(profile);
  const meshes = [...skin(profile, png), ...eye(profile, 0), ...eye(profile, 1), mouth(profile)];
  const names = Array.from(new Set([...warps, ...meshes].flatMap((a) => a.axes)));
  const params = names.map((id) => {
    const eyeOpen = id.endsWith("Open"),
      openMouth = id === "ParamMouthOpenY";
    if (eyeOpen || openMouth || id === "ParamBreath") {
      return {
        id,
        def: eyeOpen || (openMouth && profile.lip[3] >= 9) ? 1 : 0,
        keys: eyeOpen ? [0, 0.4, 0.92, 1] : [0, 1],
      };
    }
    const r = id.startsWith("ParamAngle") ? 30 : id.startsWith("ParamBodyAngle") ? 10 : 1;
    return { id, keys: [-r, 0, r], def: 0 };
  });
  return { width: png.width, height: png.height, params, meshes, warps };
}
