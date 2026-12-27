import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { geometry } from "./geometry.mjs";
import { compile } from "./moc.mjs";
import { motions, runtimeFile } from "./motions.mjs";
import { profiles } from "./profiles.mjs";

const dir = fileURLToPath(new URL("../../public/portraits/", import.meta.url));
const sources = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
const hash = (data) => createHash("sha256").update(data).digest("hex");
for (const [name, profile] of Object.entries(profiles)) {
  const texture = readFileSync(path.join(dir, `${name}.png`));
  const official = sources.portraits[name];
  if (hash(texture) !== official.renderHash)
    throw new Error("Portrait does not match the build receipt");
  const out = path.join(dir, "live2d", name);
  mkdirSync(out, { recursive: true });
  const plan = geometry(profile, PNG.sync.read(texture));
  const moc = compile(plan);
  const json = (suffix, obj) =>
    writeFileSync(path.join(out, `${name}.${suffix}.json`), `${JSON.stringify(obj, null, 2)}\n`);
  writeFileSync(path.join(out, `${name}.moc3`), moc);
  copyFileSync(path.join(dir, `${name}.png`), path.join(out, `${name}.png`));
  const manifest = {
    Version: 3,
    FileReferences: {
      Moc: `${name}.moc3`,
      Textures: [`${name}.png`],
      DisplayInfo: `${name}.cdi3.json`,
    },
    Groups: [
      { Target: "Parameter", Name: "EyeBlink", Ids: ["ParamEyeLOpen", "ParamEyeROpen"] },
      { Target: "Parameter", Name: "LipSync", Ids: ["ParamMouthOpenY"] },
    ],
  };
  const bank = motions(name, plan.params);
  mkdirSync(path.join(out, "motions"), { recursive: true });
  manifest.FileReferences.Motions = {};
  for (const [key, clip] of Object.entries(bank)) {
    const file = `motions/${key}.motion3.json`;
    manifest.FileReferences.Motions[key] = [{ File: file, FadeInTime: 0.24, FadeOutTime: 0.38 }];
    writeFileSync(path.join(out, file), `${JSON.stringify(runtimeFile(clip))}\n`);
  }
  json("clips", bank);
  json("model3", manifest);
  json("cdi3", {
    Version: 3,
    Parameters: plan.params.map(({ id }) => ({
      Id: id,
      GroupId: "",
      Name: id.replace("Param", ""),
    })),
    ParameterGroups: [],
    Parts: [...new Set(["Root", ...plan.meshes.map((m) => m.part)])].map((s) => ({
      Id: `Part${s}`,
      Name: s,
    })),
  });
  json("origin", {
    ...official,
    source: sources.source,
    credits: sources.credits,
    use: sources.use,
    moc: hash(moc),
    nMesh: plan.meshes.length,
    nParameters: plan.params.length,
  });
  console.log(
    name +
      " · " +
      plan.params.length +
      " parameters, " +
      plan.meshes.length +
      " meshes, " +
      plan.warps.length +
      " warps · " +
      moc.length +
      " bytes",
  );
}
