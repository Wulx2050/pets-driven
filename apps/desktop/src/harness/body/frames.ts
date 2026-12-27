import type { Provider } from "../model";

// A key drawing describes a whole silhouette. There is no "hidden" forearm
// to stretch out of the standing portrait. The registration point is the
// projection of the pelvis on the ground, in source pixels. One unit is
// the height of this same character standing in the desktop scene.
export type Clip = "walk" | "run" | "rest" | "play";
export type Action = { clip: Clip; frame: number; facing: -1 | 1; lift?: number; offset?: number };
type Pin = [x: number, floor: number, unit?: number];
export type Frame = {
  sx: number;
  sy: number;
  w: number;
  h: number;
  x: number;
  y: number;
  unit: number;
};
type Sheet = { width: number; height: number; frames: Frame[] };
export type Track = Clip | "walk-right" | "run-right";
type Collection = Record<Track, Sheet>;

function grid(xs: number[], ys: number[], unit: number, pins: Pin[]): Sheet {
  const cols = xs.length - 1;
  return {
    width: xs[cols],
    height: ys[ys.length - 1],
    frames: pins.map(([x, y, scale], index) => {
      const col = index % cols,
        row = Math.floor(index / cols),
        sx = xs[col],
        sy = ys[row];
      return {
        sx,
        sy,
        w: xs[col + 1] - sx,
        h: ys[row + 1] - sy,
        x: x - sx,
        y: y - sy,
        unit: scale ?? unit,
      };
    }),
  };
}
function steps(y: number[], x: number[], height: number, unit: number) {
  const dx = height === 1024 ? 384 : 443.5;
  return grid(
    [0, dx, dx * 2, dx * 3, dx * 4].map(Math.round),
    [0, Math.ceil(height / 2), height],
    unit,
    x.map((p, i) => [p, y[i]]),
  );
}

export const sheets: Record<Provider, Collection> = {
  codex: {
    "walk-right": grid([0, 367, 712, 1092, 1536], [0, 493, 1024], 477, [
      [223, 467],
      [575, 464],
      [959, 466],
      [1343, 465],
      [223, 977],
      [575, 982],
      [959, 982],
      [1343, 977],
    ]),
    "run-right": grid([0, 433, 874, 1315, 1774], [0, 438, 887], 445, [
      [259, 422],
      [701, 427],
      [1144, 428],
      [1587, 428],
      [259, 863],
      [701, 871],
      [1144, 873],
      [1587, 871],
    ]),
    walk: steps(
      [479, 480, 478, 464, 987, 990, 989, 981],
      [163, 547, 931, 1315, 163, 547, 931, 1315],
      1024,
      486,
    ),
    run: steps(
      [425, 429, 429, 434, 862, 875, 874, 871],
      [173, 615, 1062, 1505, 173, 615, 1062, 1505],
      887,
      443,
    ),
    play: grid([0, 467, 1036, 1536], [0, 502, 1024], 501, [
      [225, 491],
      [727, 489],
      [1216, 491],
      [244, 1003],
      [753, 1001],
      [1314, 1002],
    ]),
    rest: grid([0, 615, 1274], [0, 452, 877, 1234], 600, [
      [330, 430, 578],
      [966, 433, 675],
      [341, 823, 616],
      [980, 823, 633],
      [327, 1153, 559],
      [940, 1156, 567],
    ]),
  },
  antigravity: {
    "run-right": steps(
      [426, 434, 434, 428, 872, 880, 881, 876],
      [239, 681, 1124, 1567, 239, 681, 1124, 1567],
      887,
      462,
    ),
    "walk-right": grid([0, 413, 756, 1120, 1536], [0, 501, 1024], 501, [
      [221, 482],
      [608, 484],
      [950, 484],
      [1335, 486],
      [221, 995],
      [608, 996],
      [950, 996],
      [1335, 996],
    ]),
    play: grid([0, 467, 1036, 1536], [0, 499, 1024], 516, [
      [270, 480],
      [761, 478],
      [1230, 480],
      [226, 998],
      [753, 998],
      [1276, 1002],
    ]),
    walk: steps(
      [479, 480, 479, 474, 993, 993, 994, 992],
      [160, 544, 928, 1312, 160, 544, 928, 1312],
      1024,
      500,
    ),
    run: steps(
      [421, 428, 429, 426, 860, 870, 870, 870],
      [202, 637, 1058, 1489, 189, 619, 1041, 1484],
      887,
      463,
    ),
    rest: grid([0, 616, 1254], [0, 454, 910, 1254], 650, [
      [326, 440, 680],
      [939, 439, 700],
      [352, 880, 713],
      [958, 852, 699],
      [318, 1181, 632],
      [931, 1166, 619],
    ]),
  },
  deepseek: {
    "walk-right": grid([0, 357, 702, 1071, 1536], [0, 495, 1024], 476, [
      [212, 464],
      [530, 465],
      [915, 470],
      [1297, 465],
      [212, 982],
      [530, 983],
      [915, 986],
      [1297, 979],
    ]),
    "run-right": steps(
      [403, 432, 432, 429, 858, 875, 875, 875],
      [242, 688, 1129, 1568, 242, 688, 1129, 1568],
      887,
      464,
    ),
    play: grid([0, 501, 1048, 1536], [0, 506, 1024], 502, [
      [255, 496],
      [759, 491],
      [1274, 497],
      [218, 1008],
      [753, 1002],
      [1270, 1010],
    ]),
    walk: steps(
      [466, 466, 473, 464, 981, 979, 985, 981],
      [180, 532, 916, 1300, 180, 532, 916, 1300],
      1024,
      475,
    ),
    run: steps(
      [401, 429, 428, 420, 855, 873, 873, 871],
      [185, 624, 1066, 1508, 185, 624, 1066, 1508],
      887,
      463,
    ),
    rest: grid([0, 607, 1254], [0, 472, 909, 1254], 650, [
      [327, 458, 679],
      [929, 459, 681],
      [312, 874, 669],
      [957, 863, 675],
      [305, 1188, 621],
      [936, 1182, 630],
    ]),
  },
};

export function track(a: Action): Track {
  if (a.facing === 1 && a.clip === "walk") return "walk-right";
  if (a.facing === 1 && a.clip === "run") return "run-right";
  return a.clip;
}
export function drawing(role: Provider, a: Action) {
  if (a.clip === "play" && a.facing === 1) return a.frame + 3;
  // The far shoe gets lost behind the leading knee in the left pass.
  if (role === "antigravity" && a.clip === "run" && a.facing === -1 && a.frame === 2) return 6;
  return a.frame;
}
