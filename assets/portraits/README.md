# Bundled portrait and whole-body assets (内置立绘与动作素材)

- `gpt.jpg`, `gemini.jpg`, `deepseek.jpg`: source portraits from
  <https://github.com/Wulx2050/ai-moe-persona> (`assets/`). `portraits.mjs` reads them here
  by default to derive transparent cutouts and Live2D textures.
- `movement/*.png`: 18 whole-body action sheets adapted for this app and aligned with
  `apps/desktop/src/harness/body/frames.ts`. Synced into `public/portraits/movement/` by
  `portraits.mjs` and `movement.mjs` before Vite builds or serves.

Copyright and terms (not MIT):

- Original art: **ZipZipPipe《大AI和小AI们》** (<https://space.bilibili.com/4168597>).
  DeepSeek's original OC 「溟月」: **上善无形** (adapted by ZipZipPipe).
  Related setting-sheet compilation: <https://github.com/lmy414/ai-chan-sheets> (CC BY-NC-SA 4.0).
- Personal, non-commercial use only. No commercial use. Keep the original artists'
  credits and source link when reprinting or sharing.
- Full notice and verbatim upstream LICENSE: [`../../LICENSE-ART`](../../LICENSE-ART)
  and [`../../NOTICE.md`](../../NOTICE.md).
