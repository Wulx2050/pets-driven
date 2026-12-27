# Notice, Credits and Licensing

This repository combines open-source software under the **MIT License** with artwork whose
copyright remains with its original illustrators (non-commercial use only, attribution required;
the `ai-chan-sheets` setting-sheet compilation is licensed under **CC BY-NC-SA 4.0**). Keeping
code and art separate matters: an MIT code license does not grant any rights to illustrations.

## 1. Source code — MIT

Code in this repository is licensed under the MIT License (`LICENSE`), matching the license
of its upstream code sources. Preserve the applicable copyright notices:

- [`young1the/pets-driven`](https://github.com/young1the/pets-driven/tree/50aa7236c605184e7a019d17175914b08554e92e) —
  desktop shell, deterministic ECS engine, workspace packages, `pdd` CLI and built-in pet
  sprites in `pets/`. Licensed under MIT (`LICENSE`, Copyright (c) 2026 pets-driven contributors).
- [`okisooo/backdrop`](https://github.com/okisooo/backdrop/tree/008e67c6f7dad4908e3c50d5ec4e11df86227cc1) —
  basis of the Windows compositor in `apps/backdrop`. Licensed under MIT
  (`apps/backdrop/LICENSE`, Copyright (c) 2026 OKISO).
- [`realwandering/live2d-autorig-claude`](https://github.com/realwandering/live2d-autorig-claude) (`9c214235`) —
  the MOC3 binary layout in `apps/desktop/scripts/live2d/format.mjs` adapts this project.
  Licensed under MIT (`apps/desktop/scripts/live2d/LICENSE`, Copyright (c) 2026 henceketh).
- [Purism Core 1.1.0](https://github.com/SakuraMotion/PurismCore/releases/tag/v1.1.0) —
  single-file WASM browser runtime in `apps/desktop/public/purism/`. Licensed under MIT
  (`apps/desktop/public/purism/LICENSE`, Copyright (c) 2026 Sakura Motion Project).
- [`crafter-station/petdex`](https://github.com/crafter-station/petdex/tree/917ede68d558e80330a3bb09261c73e349941d47) —
  local pet sheet layout and gaze conventions only; no Petdex runtime code or remote downloads.

Additional references consulted during development (session readers, opening flow, launch
sequences) are listed in the provenance table of [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## 2. Character illustrations and characters — rights stay with original creators

Rather than requiring users to fetch another repository, this repository **bundles the three
source portrait JPGs and 18 whole-body action drawings in `assets/portraits/`** while crediting
and linking their source repository directly, and following the original authors' terms:

- **Source repository:** <https://github.com/Wulx2050/ai-moe-persona>
  - Bundled files in `assets/portraits/`: `gpt.jpg`, `gemini.jpg`, `deepseek.jpg` (copied from
    `ai-moe-persona` `assets/` and verified against SHA-256 digests), plus `movement/` containing
    the 18 locally drawn whole-body action sheets adapted for this app.
  - Detailed provenance in that repository:
    <https://github.com/Wulx2050/ai-moe-persona/blob/main/references/credits.md>.
  - Its verbatim `LICENSE` is reproduced in [`LICENSE-ART`](LICENSE-ART). In summary:
    - The repository author's own text compilation (`SKILL.md`, `README.md`, `references/` text)
      is CC BY-NC-SA 4.0.
    - The `assets/` portraits come from ZipZipPipe and the other credited designers, cropped or
      scaled from setting boards in [`lmy414/ai-chan-sheets`](https://github.com/lmy414/ai-chan-sheets)
      (**CC BY-NC-SA 4.0**) or from original images; they are outside that text license and
      **their rights belong to the original rights holders**. The repository records sources and
      does not substitute for the original rights holders' permission.

Original artwork and character credits:

| Role in this app | Source illustration | Original credit |
| --- | --- | --- |
| Codex — 白龙娘（云阙） | `gpt.jpg` (GPT 娘 / 白龙娘) | ZipZipPipe《大AI和小AI们》（<https://space.bilibili.com/4168597>） |
| Antigravity — 猫猫（星轨） | `gemini.jpg` (Gemini 娘 / 猫猫) | ZipZipPipe《大AI和小AI们》（<https://space.bilibili.com/4168597>） |
| DeepSeek Harness — 鲸鱼娘（潮汐） | `deepseek.jpg` (DeepSeek 娘 / 鲸鱼娘) | ZipZipPipe《大AI和小AI们》; original DeepSeek OC 「溟月」 by 上善无形 |

Additional credits recorded by `ai-moe-persona` where applicable: `@甶丶` (pixiv 72492206),
`@Immyxxr`, B 站「识知不失智」 and others. All three leads are community fan designs (社区二创拟人),
**not official characters** of OpenAI, Google or DeepSeek.

**Terms that apply to illustrations, portraits and adaptations of them:**

1. **Non-commercial only (不得商用):** personal, non-commercial use only. Do not sell or
   commercially exploit the illustrations or character designs.
2. **Attribution when sharing (转载或外传时请保留原作者署名):** credit ZipZipPipe, 上善无形
   (original 溟月 OC) and `https://github.com/Wulx2050/ai-moe-persona` (plus `ai-chan-sheets` where
   relevant).
3. **Share-alike where CC BY-NC-SA 4.0 applies:** `ai-chan-sheets` setting-sheet compilation
   content and `ai-moe-persona`'s own text notes are under **CC BY-NC-SA 4.0** (attribution,
   non-commercial, share-alike under CC BY-NC-SA 4.0 or compatible terms —
   <https://creativecommons.org/licenses/by-nc-sa/4.0/>).

Visual items in this repository specifically:

- Source portraits and whole-body drawings in `assets/portraits/` (including `movement/`) are
  covered by the non-commercial, attribution-required terms above; they are **not** MIT.
- Background scenery illustrations without character figures
  (`apps/desktop/public/scenes/antigravity.png`, `apps/desktop/public/scenes/codex.png`,
  `apps/desktop/public/scenes/deepseek.png`, `apps/desktop/src/harness/observatory.png`)
  are released by this repository under **CC BY-NC-SA 4.0**.
- Screenshots in `docs/screenshots/` were captured from synthetic test fixtures and contain
  characters belonging to their original creators. They are shared for non-commercial
  documentation and showcase only; redistributing them must keep the original artists' credits
  and source link above and must not be commercial. No license to the underlying characters is granted.

## 3. Build intermediates intentionally not committed

`apps/desktop/public/portraits/` (transparent cutouts, manifest and staged movement copies),
`apps/desktop/dist/`, `Live2D` runtime packs, captured window frames, build outputs (`release/`,
`target/`) and personal application profiles are git-ignored and stay out of version control.
`portraits.mjs` generates transparent cutouts locally from the bundled JPGs in `assets/portraits/`.

## 4. Third-party guests

Pet sheets placed by users under `~/.petdex/pets/<slug>` or `~/.codex/pets/<slug>` retain the
terms of their own authors. Bundled sprites in `pets/` come from `young1the/pets-driven` (MIT).
