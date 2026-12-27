// Key times are fractions of the action, with a hold where the character's
// attention changes. Each track uses the same eased cubic in the runtime and
// in the portable motion3 file. Motions always resolve to the original pose.
export function motions(role, params) {
  const cat = role === "antigravity",
    dragon = role === "codex",
    whale = role === "deepseek";
  const defs = new Map(params.map((p) => [p.id, p]));
  const small = whale ? 1 : 0;
  const bank = {};
  function add(name, seconds, tracks, loop = false) {
    const curves = {};
    for (const [channel, pairs] of Object.entries(tracks)) {
      const id = `Param${channel}`,
        spec = defs.get(id);
      if (!spec) continue;
      const points = [[0, spec.def]];
      for (let i = 0; i < pairs.length; i += 2) {
        const at = +(pairs[i] * seconds).toFixed(4),
          x = pairs[i + 1];
        if (at <= points.at(-1)[0] || at >= seconds || x < spec.keys[0] || x > spec.keys.at(-1))
          throw Error(`Out of bounds ${channel}`);
        points.push([at, x]);
      }
      points.push([seconds, spec.def]);
      curves[id] = points;
    }
    bank[name] = { seconds, loop, curves };
  }
  const blink = [0.41, 1, 0.438, 0, 0.46, 0, 0.49, 1];
  add(
    "Idle",
    cat ? 5.6 : whale ? 7.6 : 6.8,
    {
      Breath: [0.26, 0.96, 0.49, 0, 0.73, 0.8],
      BodyAngleX: [0.4, 1, 0.78, -0.48],
      AngleZ: [0.5, 2.5],
      HairSide: [0.32, 0.16, 0.72, -0.08],
      HairBack: [0.42, 0.16, 0.82, -0.12],
      Tail: [0.39, 0.25, 0.81, -0.22],
      WingL: [0.31, 0.13, 0.8, -0.14],
      WingR: [0.38, 0.18, 0.75, -0.13],
      EyeLOpen: blink,
      EyeROpen: blink,
      Orb: [0.33, 0.42, 0.78, -0.48],
      EarL: [0.68, 0, 0.71, 0.32, 0.78, 0],
      Tuft: [0.49, 0.2, 0.81, -0.2],
    },
    true,
  );
  add("Greet", 2.5, {
    AngleY: [0.14, -11, 0.37, 10, 0.73, 3],
    BodyAngleY: [0.19, 3.8, 0.42, -3],
    ArmR: [0.2, 0.69, 0.31, 0.44, 0.46, 0.99, 0.59, 0.51, 0.7, 0.93],
    EyeLOpen: [0.1, 1, 0.16, 0, 0.29, 1],
    EyeROpen: [0.1, 1, 0.16, 0, 0.29, 1],
    Hem: [0.47, 0.41, 0.79, -0.28],
    HairBack: [0.5, -0.48, 0.8, 0.25],
    Charm: [0.32, 0.63, 0.7, -0.46],
    Tail: [0.21, -0.47, 0.6, 0.72],
    WingR: [0.45, 0.74],
    EarR: [0.25, 0.83, 0.49, -0.23],
  });
  add("Nod", 1.45, {
    AngleY: [0.16, 6, 0.4, -18, 0.7, 3],
    BodyAngleY: [0.41, 3.8, 0.71, -0.41],
    HairSide: [0.28, 0, 0.58, -0.45, 0.79, 0.16],
    Tuft: [0.38, -0.43, 0.49, 0.7, 0.78, -0.2],
    EyeLOpen: [0.22, 1, 0.38, 0, 0.5, 0, 0.67, 1],
    EyeROpen: [0.22, 1, 0.38, 0, 0.5, 0, 0.67, 1],
  });
  add("Shake", 1.75, {
    AngleX: [0.2, -18, 0.41, 21, 0.6, -17, 0.79, 8],
    AngleZ: [0.18, -4, 0.55, 7],
    EyeBallX: [0.12, -0.74, 0.36, 0.66, 0.51, -0.6],
    HairSide: [0.24, 0.54, 0.47, -0.67, 0.7, 0.52],
    EarL: [0.42, 0.69, 0.68, -0.25],
    EarR: [0.19, -0.2, 0.58, 0.51],
    WingL: [0.43, 0.42],
  });
  add("Reach", 2.15, {
    EyeBallX: [0.09, 0.82, 0.69, 0.96],
    AngleX: [0.22, 16, 0.56, 19, 0.76, 10],
    AngleZ: [0.33, 8, 0.75, 4],
    ArmR: [0.15, -0.22, 0.37, 0.93, 0.56, 0.96, 0.75, 0.33],
    BodyAngleX: [0.35, 5, 0.66, 6],
    BodyAngleZ: [0.59, 3],
    Step: [0.62, 0.51],
    Ribbon: [0.22, -0.22, 0.56, 0.74, 0.87, -0.36],
    Tail: [0.5, -0.56, 0.87, -0.2],
  });
  add("Think", 5.3, {
    AngleY: [0.18, -7, 0.55, -13, 0.77, -6],
    AngleX: [0.16, -10, 0.4, -8, 0.58, 2, 0.79, 6],
    AngleZ: [0.4, -7, 0.78, 4],
    EyeBallX: [0.09, -0.84, 0.31, -0.66, 0.39, 0.48, 0.56, -0.5, 0.74, 0.49],
    EyeBallY: [0.22, 0.76, 0.75, 0.61],
    ArmL: [0.23, 0.54, 0.69, 0.5],
    EarL: [0.54, 0, 0.59, 0.58, 0.65, 0],
    MouthOpenY: [0.2, 0, 0.76, 0],
    Breath: [0.26, 0.5, 0.56, 0, 0.83, 0.45],
  });
  add("Stretch", 5.6, {
    EyeLOpen: [0.14, 1, 0.22, 0, 0.69, 0, 0.8, 1],
    EyeROpen: [0.14, 1, 0.22, 0, 0.71, 0, 0.84, 1],
    BodyAngleZ: [0.1, 1, 0.37, -7, 0.58, -4, 0.82, 2],
    BodyAngleY: [0.12, 3, 0.42, -7, 0.56, -6, 0.79, 2],
    AngleY: [0.18, -6, 0.47, 23, 0.66, 18, 0.79, -9],
    ArmR: [0.16, -0.34, 0.43, 1, 0.57, 0.96, 0.84, -0.24],
    ArmL: [0.35, 0.72, 0.58, 0.6],
    WingL: [0.18, -0.16, 0.46, 0.99, 0.68, 0.93, 0.86, -0.18],
    WingR: [0.27, -0.12, 0.52, 0.97, 0.68, 0.86],
    EarL: [0.36, 0.94, 0.7, -0.13],
    EarR: [0.31, 0.97, 0.67, -0.21],
    HairBack: [0.62, -0.79, 0.89, 0.3],
    Tail: [0.18, -0.26, 0.54, 0.93, 0.86, -0.49],
    Step: [0.27, 0.33, 0.56, 0.84, 0.83, -0.3],
    Hem: [0.38, 0.56, 0.74, -0.23],
  });
  add("Nap", 11.8, {
    AngleY: [0.08, -8, 0.13, 3, 0.23, -21, 0.39, -18, 0.6, -20, 0.78, -23, 0.86, 9, 0.94, -4],
    AngleZ: [0.26, 14, 0.57, 16, 0.81, 15, 0.91, -3],
    BodyAngleY: [0.3, 5, 0.6, 4, 0.8, 6, 0.86, -1],
    EyeLOpen: [0.06, 0.5, 0.09, 0, 0.13, 0.74, 0.23, 0, 0.812, 0, 0.865, 1, 0.918, 0.73],
    EyeROpen: [0.06, 0.5, 0.09, 0, 0.13, 0.74, 0.23, 0, 0.825, 0, 0.88, 1, 0.93, 0.73],
    MouthOpenY: [0.17, 0, 0.84, 0, 0.94, small],
    Breath: [0.24, 0.24, 0.36, 0.99, 0.51, 0.06, 0.65, 0.84, 0.78, 0.03],
    EarL: [0.25, 0.6, 0.57, 0.55, 0.61, 0.86, 0.65, 0.53, 0.83, 0.7, 0.87, -0.6],
    EarR: [0.25, 0.61, 0.83, 0.34, 0.87, -0.65],
    ArmR: [0.23, -0.43, 0.84, -0.49, 0.89, 0.67],
    Tail: [0.19, -0.3, 0.4, -0.47, 0.65, -0.29, 0.71, 0.17, 0.8, -0.41, 0.91, 0.85],
    WingL: [0.3, -0.45, 0.8, -0.41, 0.93, 0.33],
    WingR: [0.23, -0.4, 0.8, -0.34, 0.93, 0.42],
  });
  add("Delight", 2.8, {
    AngleY: [0.18, -12, 0.32, 14, 0.69, 6],
    BodyAngleY: [0.17, 5, 0.32, -7, 0.48, 2, 0.68, -2],
    AngleZ: [0.52, -9],
    EyeLOpen: [0.19, 1, 0.29, 0, 0.66, 0, 0.74, 1],
    EyeROpen: [0.19, 1, 0.29, 0, 0.62, 0, 0.72, 1],
    MouthForm: [0.29, 1, 0.72, 0.83],
    MouthOpenY: [0.25, 1, 0.73, 1],
    EarL: [0.36, -0.7, 0.76, 0.35],
    Tail: [0.22, -0.33, 0.47, 0.73, 0.77, -0.56],
    Step: [0.36, 0.71, 0.55, -0.24],
    WingL: [0.42, 0.8],
    WingR: [0.38, 0.84],
    Orb: [0.2, -0.55, 0.45, 0.99, 0.75, -0.19],
  });
  add("Listen", 3.85, {
    AngleZ: [0.25, 14, 0.72, 13],
    AngleY: [0.37, -4, 0.65, 5],
    EyeBallY: [0.2, 0.38, 0.41, -0.24],
    EarL: [0.17, 0.81, 0.23, -0.28, 0.66, -0.21, 0.83, 0.21],
    EarR: [0.2, 0.37, 0.58, 0.75, 0.67, -0.11],
    Tuft: [0.36, -0.39, 0.62, 0.5],
    ArmL: [0.37, 0.39, 0.74, 0.29],
    MouthOpenY: [0.27, 0, 0.64, 0.04],
  });
  add(
    "Tiptoe",
    1.3,
    {
      Step: [0.16, 0.81, 0.41, -0.17, 0.65, 0.63, 0.89, -0.26],
      BodyAngleY: [0.2, -3, 0.4, 2, 0.72, -4, 0.91, 1],
      BodyAngleX: [0.31, 2, 0.78, -2],
      Tail: [0.2, 0.48, 0.64, -0.53],
      Hem: [0.24, -0.63, 0.62, 0.72],
      Ribbon: [0.25, 0.57, 0.73, -0.68],
      HairSide: [0.3, -0.35, 0.72, 0.41],
    },
    true,
  );
  if (cat)
    add("Stargaze", 6.4, {
      EyeBallX: [0.08, -1, 0.22, -0.95, 0.37, 0.99, 0.58, 0.94, 0.7, -1, 0.88, -0.7],
      EyeBallY: [0.15, -0.08, 0.28, -1, 0.48, -0.36, 0.64, -1, 0.76, 0.36],
      AngleX: [0.15, -18, 0.28, -13, 0.45, 23, 0.59, 21, 0.77, -17],
      AngleY: [0.32, 17, 0.52, 3, 0.68, 16, 0.81, -10],
      AngleZ: [0.2, -9, 0.45, 13, 0.84, -9],
      BodyAngleZ: [0.24, -5, 0.54, 6, 0.79, -4],
      EarL: [0.11, 0.9, 0.18, -0.25, 0.7, 0.76, 0.78, -0.3],
      EarR: [0.33, 0.9, 0.46, -0.31, 0.58, 0.72],
      ArmR: [0.32, -0.24, 0.48, 0.87, 0.53, 0.31, 0.58, 0.98, 0.66, -0.3],
      Tail: [0.25, 0.85, 0.6, -0.91, 0.86, 0.73],
      Step: [0.43, 0.31, 0.59, 0.81, 0.81, 0.19],
      Orb: [0.4, 0.94, 0.53, -0.48, 0.63, 0.78],
      Charm: [0.14, 0.82, 0.25, -0.44, 0.75, 0.86, 0.86, -0.28],
    });
  if (dragon)
    add("Clouds", 6.4, {
      EyeBallX: [0.12, 0.72, 0.69, 0.87],
      EyeBallY: [0.28, -0.71, 0.51, 0.26, 0.7, -0.87],
      AngleX: [0.27, 16, 0.74, 13],
      AngleY: [0.3, 14, 0.54, -9, 0.73, 15],
      ArmR: [0.18, -0.31, 0.31, 0.79, 0.56, -0.24, 0.72, 0.71],
      Orb: [0.16, -0.61, 0.33, 1, 0.56, -0.79, 0.74, 0.93],
      WingR: [0.15, -0.36, 0.37, 0.92, 0.59, -0.28, 0.76, 0.67],
      WingL: [0.21, -0.23, 0.43, 0.77, 0.64, -0.3, 0.82, 0.61],
      Ribbon: [0.26, -0.46, 0.48, 0.8, 0.77, 0.42],
      HairBack: [0.5, -0.62, 0.79, 0.35],
      Tail: [0.37, -0.75, 0.77, 0.58],
    });
  if (whale)
    add("Bubbles", 6.4, {
      EyeBallX: [0.14, 0.9, 0.73, 0.71],
      EyeBallY: [0.19, 0.39, 0.62, -0.86, 0.79, -0.67],
      AngleY: [0.25, -14, 0.51, 10, 0.73, 18, 0.91, -5],
      AngleZ: [0.36, 8, 0.79, -6],
      AngleX: [0.18, 15, 0.74, 10],
      ArmR: [0.2, -0.51, 0.32, 0.34, 0.43, 0.87, 0.73, 0.66],
      ArmL: [0.46, 0.7, 0.86, 0.25],
      EarR: [0.36, 0.51, 0.49, -0.36, 0.63, 0.4],
      Tail: [0.17, -0.77, 0.37, 0.93, 0.63, -0.81, 0.79, 0.72],
      MouthOpenY: [0.22, 0.11, 0.43, 0.19, 0.51, 0.95],
      Hem: [0.26, 0.69, 0.5, 0.95, 0.82, -0.38],
      HairSide: [0.38, 0.51, 0.78, -0.64],
    });
  return bank;
}

export function runtimeFile({ seconds, loop, curves }) {
  let segments = 0;
  const Curves = Object.entries(curves).map(([Id, keys]) => {
    const Segments = [...keys[0]];
    for (let i = 1; i < keys.length; i++) {
      const [a, v] = keys[i - 1],
        [b, w] = keys[i],
        d = (b - a) / 3;
      Segments.push(1, a + d, v, b - d, w, b, w);
      segments++;
    }
    return { Target: "Parameter", Id, Segments };
  });
  return {
    Version: 3,
    Meta: {
      Duration: seconds,
      Fps: 30,
      Loop: loop,
      AreBeziersRestricted: true,
      CurveCount: Curves.length,
      TotalSegmentCount: segments,
      TotalPointCount: Curves.length + segments * 3,
      UserDataCount: 0,
      TotalUserDataSize: 0,
    },
    Curves,
  };
}
