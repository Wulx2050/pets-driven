import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";

// Whole-body sheets ship in assets/portraits/movement and are staged into
// public/portraits/movement so Vite serves and bundles them. Registration
// includes foot contacts and asymmetric details, so a same-size replacement
// can still be incompatible with this version of body/frames.ts.
const expected = {
  "antigravity-play.png": "baafd75df0cb9c2356dd11458332b6852aa8318e4682163e8501617dfc97285c",
  "antigravity-rest.png": "d7719bcace6eea68fb8b938a80ade4c7d4db9994eaa808b4aa434615bf9b0a42",
  "antigravity-run-right.png": "b9e931f51f10298f23ca4b1282cf5775773e9c188a2ee646eceb585d2ccdebd1",
  "antigravity-run.png": "4b13b4d04b7980f30102118116cd320d9b9229df07242a8a639a037278894d1c",
  "antigravity-walk-right.png": "d5c47f0ca92f88f14343c0c4fafe693a663b502b1c860ed861d72e824332567b",
  "antigravity-walk.png": "3dbec8a269213f0e4399923702ba76073a36558fd07aef3e8c0783038af88025",
  "codex-play.png": "2c3ae908fa1ca25a177571cd280daf6df6f3ddc891b5c602fd9b97b7fc90efa9",
  "codex-rest.png": "b16bd3f51b90c323217bf39ea99bf146cc2ce24250ffc24e3350d8ebdc09e1c6",
  "codex-run-right.png": "86a3a8eef920196a066bd0506104df8988ad1d3ed08ab76337a223afcd883b78",
  "codex-run.png": "8f2ed6d673b2a6ea031d93bf8e661b4f24dcb69f6125b94addd7f1d0b62c9860",
  "codex-walk-right.png": "8bf64bd782a9a0c0a2cdb4068e42366b953365116e9879d33830fa6e4efce29e",
  "codex-walk.png": "cfd8735327dc22ee6e46cc23b8ca1316cd78171e900b6498da9b8f1e3bdd52ba",
  "deepseek-play.png": "afd28cf760bc00a0b5ad4ae077ff4f156cb54158d0b95e6cdddefbc5b3d9b28f",
  "deepseek-rest.png": "686502d4dfccbf2164f5a9db7df6a825802f695015b612356df116e080d63d29",
  "deepseek-run-right.png": "dbc52dce5d26482378bd3139a0bd4ded25895f4c5896d3de9394b0ee88f2268c",
  "deepseek-run.png": "144cd7cbbc9b0edef7622604803c62d88abdf8a3995ea432583029028e7d8a67",
  "deepseek-walk-right.png": "bd54d481b5f8db02595cdaf8fc9db0db7692c4151c571deed6d48bee894bb23a",
  "deepseek-walk.png": "a1d71a12b176a4bc392fb413403aacd44f22c5369b0d16bd71a0c3123a71567e",
};
const bundled = new URL("../../../assets/portraits/movement/", import.meta.url);
const src = new URL("../public/portraits/movement/", import.meta.url);
const out = new URL("../dist/portraits/movement/", import.meta.url);
if (existsSync(bundled)) {
  mkdirSync(src, { recursive: true });
  for (const file of Object.keys(expected)) {
    const from = new URL(file, bundled);
    const to = new URL(file, src);
    if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to);
  }
}
if (!existsSync(src) && !existsSync(out)) {
  console.warn("No local action sheets. Building with standing Live2D gestures only.");
} else {
  const roots = existsSync(out) ? [src, out] : [src];
  for (const root of roots) {
    assert.deepEqual(
      readdirSync(root)
        .filter((n) => n.endsWith(".png"))
        .sort(),
      Object.keys(expected).sort(),
      `Incomplete or stale movement set in ${root}`,
    );
    for (const [file, hash] of Object.entries(expected)) {
      assert.equal(
        createHash("sha256")
          .update(readFileSync(new URL(file, root)))
          .digest("hex"),
        hash,
        `Mismatched full-body drawings in ${file}`,
      );
    }
  }
  console.log(
    existsSync(out)
      ? "Verified 18 full-body sheets against the registered poses and packaged output."
      : "Verified 18 bundled full-body sheets in public/ (dist/ not staged yet).",
  );
}
