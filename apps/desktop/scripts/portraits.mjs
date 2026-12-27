import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";

// Only these three exact non-chibi portraits are accepted. Coordinates refer to
// the supplied artwork at its native aspect ratio. RGB on opaque pixels is kept.
const sources = {
  codex: ["gpt", "a4dc528b506e31e5bf374c32b0ae4ed40c03abf959aff15d4ec49c718f8274aa"],
  antigravity: ["gemini", "c92b04662bec0c0adcb83a886b91f4cb3f8daeb65f9fc3400e7a286e44ab1410"],
  deepseek: ["deepseek", "53212f1a109ac83f39d6b4016e85a8a6ccc90e0b9986d485401e076faff89087"],
};
// Source portraits ship with this repository in assets/portraits/. Set
// AI_MOE_PERSONA_ASSETS to override; an external ai-moe-persona skill copy is
// only used as a fallback when the bundled directory is absent.
const bundledRoot = fileURLToPath(new URL("../../../assets/portraits/", import.meta.url));
const legacyRoot = join(
  process.env.CODEX_HOME || join(homedir(), ".codex"),
  "skills",
  "ai-moe-persona",
  "assets",
);
const root =
  process.env.AI_MOE_PERSONA_ASSETS || (existsSync(bundledRoot) ? bundledRoot : legacyRoot);
const out = fileURLToPath(new URL("../public/portraits/", import.meta.url));
mkdirSync(out, { recursive: true });
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const revision = digest(readFileSync(fileURLToPath(import.meta.url)));
const receipt = join(out, "manifest.json");
const cache = existsSync(receipt) ? JSON.parse(readFileSync(receipt, "utf8")) : {};

// Only key white connected to the exterior and selected negative spaces.
// The dragon's dress, pearl trim, eyes and hair are themselves almost white.
const openings = {
  codex: [
    [125, 368],
    [273, 375],
    [271, 472],
    [303, 521],
    [326, 408],
    [120, 531],
    [135, 113],
    [172, 79],
    [292, 173],
    [284, 145],
    [104, 258],
    [102, 217],
    [122, 211],
    [315, 221],
    [273, 112],
    [282, 136],
    [127, 269],
    [110, 279],
    [153, 652],
    [299, 180],
  ],
  antigravity: [
    [151, 450],
    [207, 527],
    [284, 478],
    [88, 264],
    [68, 258],
    [107, 254],
    [55, 295],
    [315, 174],
    [367, 376],
    [380, 345],
    [335, 192],
    [54, 311],
    [219, 437],
    [81, 268],
    [59, 231],
    [93, 257],
    [35, 288],
    [25, 328],
    [405, 282],
    [49, 388],
    [402, 326],
    [157, 152],
    [210, 455],
  ],
  deepseek: [
    [105, 269],
    [115, 198],
    [78, 337],
    [132, 318],
    [185, 300],
    [316, 251],
    [337, 290],
    [85, 272],
    [59, 220],
    [111, 260],
    [140, 324],
    [107, 180],
    [301, 212],
    [297, 177],
    [281, 147],
    [170, 293],
    [49, 287],
  ],
};

function matte({ data, width: w, height: h }, key) {
  const count = w * h;
  const bg = new Uint8Array(count);
  const light = new Uint8Array(count);
  const queue = new Int32Array(count);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const j = i * 4;
    light[i] = Math.min(data[j], data[j + 1], data[j + 2]);
  }
  const seed = (i) => {
    if (i < 0 || i >= count || bg[i] || light[i] < 236) return;
    bg[i] = 1;
    queue[n++] = i;
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  for (const [x, y] of openings[key]) {
    const i = Math.round((y * h) / 745) * w + Math.round((x * h) / 745);
    if (light[i] >= 244) seed(i);
  }
  for (let k = 0; k < n; k++) {
    const i = queue[k];
    seed(i - 1);
    seed(i + 1);
    seed(i - w);
    seed(i + w);
  }
  for (let i = 0; i < count; i++) {
    const j = i * 4;
    if (bg[i]) {
      data[j + 3] = 0;
      continue;
    }
    if (!bg[i - 1] && !bg[i + 1] && !bg[i - w] && !bg[i + w]) continue;
    // Remove the white fringe at sub-pixel ink boundaries on dark desktops.
    const alpha = Math.min(1, Math.max(0, (244 - light[i]) / 123));
    for (let c = 0; c < 3; c++)
      data[j + c] = Math.max(0, Math.round(255 - (255 - data[j + c]) / Math.max(0.01, alpha)));
    data[j + 3] = Math.round(alpha * 255);
  }
  return { width: w, height: h, data };
}

const manifest = {
  revision,
  source: "ai-moe-persona",
  credits: "ZipZipPipe · 大AI和小AI们 / DeepSeek 原始 OC 溟月 · 上善无形",
  use: "Personal, non-commercial",
  portraits: {},
};
for (const [key, [name, expected]] of Object.entries(sources)) {
  const input = readFileSync(join(root, `${name}.jpg`));
  if (digest(input) !== expected)
    throw new Error(`Unrecognized ai-moe-persona original: ${name}.jpg. Check the source edition.`);
  const dest = join(out, `${key}.png`);
  if (
    cache.revision === revision &&
    existsSync(dest) &&
    digest(readFileSync(dest)) === cache.portraits[key]?.renderHash
  ) {
    manifest.portraits[key] = cache.portraits[key];
    continue;
  }
  const photo = jpeg.decode(input, { maxResolutionInMP: 3 });
  const bytes = PNG.sync.write(matte(photo, key), { deflateLevel: 7 });
  writeFileSync(dest, bytes);
  manifest.portraits[key] = {
    file: `${name}.jpg`,
    sha256: expected,
    width: photo.width,
    height: photo.height,
    renderHash: digest(bytes),
  };
}
if (JSON.stringify(manifest) !== JSON.stringify(cache))
  writeFileSync(receipt, JSON.stringify(manifest, null, 2));

// Stage bundled whole-body sheets into Vite's public directory so dev serves and
// `vite build` bundles them at /portraits/movement/*.png.
const bundledMovement = fileURLToPath(
  new URL("../../../assets/portraits/movement/", import.meta.url),
);
if (existsSync(bundledMovement)) {
  const destMovement = join(out, "movement");
  mkdirSync(destMovement, { recursive: true });
  for (const file of readdirSync(bundledMovement).filter((n) => n.endsWith(".png"))) {
    const from = join(bundledMovement, file);
    const to = join(destMovement, file);
    if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to);
  }
}
