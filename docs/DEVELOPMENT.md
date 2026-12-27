# Development, Verification and Runtime Notes

Extended reference linked from `README.md` and `README.en.md`. Domain language and upstream
module graph are in `CONTEXT.md`, `ARCHITECTURE.md` and module `AGENTS.md` files.

## Dev modes

- `pnpm install && pnpm dev:playground` — browser simulation playground (no Tauri shell needed).
- `pnpm dev` — Tauri development build opening the harness home.
- `pnpm --filter pets-driven exec tauri dev -- -- --classic` — Tauri development build opening
  the upstream adopted-pet host. In packaged builds, pass `--classic` to `桌宠共居.exe` instead.

## Asset pipeline (bundled in `assets/portraits/`)

- **Source JPGs**: `gpt.jpg`, `gemini.jpg`, `deepseek.jpg` in `assets/portraits/` originate from
  <https://github.com/Wulx2050/ai-moe-persona>. `apps/desktop/scripts/portraits.mjs` reads
  `assets/portraits/` by default (`AI_MOE_PERSONA_ASSETS` overrides; legacy
  `$CODEX_HOME/skills/ai-moe-persona/assets` is a fallback if the bundled folder is missing).
  It verifies exact SHA-256 digests before deriving transparent cutouts into the git-ignored
  `apps/desktop/public/portraits/`.
- **Whole-body movement sheets**: 18 PNGs live in `assets/portraits/movement/` (6 sheets per
  role: `walk`, `walk-right`, `run`, `run-right`, `play`, `rest`; eight-frame walk/run cycles
  plus sit/crouch/lie, ready, high-five and dodge poses). Both `portraits.mjs` and `movement.mjs`
  stage them into `apps/desktop/public/portraits/movement/` (copying when missing or different
  in size) so Vite serves them in dev and bundles them into `dist/portraits/movement/` on build.
- **Registration checks**: `movement.mjs` checks the exact file set and SHA-256 digests of the
  sheets in `public/` and (when present) `dist/`. They are tied to `body/frames.ts` crop and
  registration coordinates and `body/stride.ts` foot/palm alignment — do not replace them with
  same-size lookalikes.
- **Standing Live2D**: `scripts/live2d/` compiles hand-placed masks, mesh keys and warp deformers
  into 3 MOC3 models and 12 motion3 clips per model (36 total) in git-ignored portrait folders.
  Vite runs it automatically via `vite.config.ts`; Windows builds copy model packs into `Live2D/`.
  Run `node apps/desktop/scripts/live2d/audit.mjs` to verify files, parameter extrema, motion
  keys, winding and return to rest. Exported MOC3 clips cover standing poses only; whole-body
  drawings are played by the runtime (`body/cel.ts`).
- **Libraries and compatibility**: MOC3 binary layout adapts
  [live2d-autorig-claude](https://github.com/realwandering/live2d-autorig-claude) at `9c214235`
  (MIT); the browser runtime is [Purism Core 1.1.0](https://github.com/SakuraMotion/PurismCore)
  single-file WASM (MIT). One model instance per role is shared per webview with WebGL2 (or a CPU
  triangle rasterizer). Models were independently checked in Mocari 0.4.3 (`5037e718`): finite,
  changing vertex positions for all 36 clips at 23 interior samples each. Mocari is not shipped.

## Runtime boundaries (harness home)

- **Window and session identity**: new windows key on `provider + PID + HWND`; once activity
  arrives, `provider + native conversation ID` wins. Folder paths and window titles are never
  routing keys. Brief window replacement gets a 3.5 s grace period; detached/idle sessions age
  out in roughly 30 minutes. Focusing a pet focuses its window but cannot select a private client tab.
- **Local readers (`readers.rs`)**: Codex `CODEX_HOME/sessions/**/rollout-*.jsonl` (`~/.codex`);
  DeepSeek `DSH_HOME/sessions/**/session.*.jsonl` including concatenated Zstandard frames
  (`~/.dsh`); Antigravity read-only metadata queries on
  `GEMINI_HOME/antigravity/conversation_summaries.db` (`~/.gemini`). Child sessions and unknown
  records are skipped; prompts, outputs, file paths and native session IDs never enter the
  webview snapshot. The harness home does not start the classic `127.0.0.1:43187` hook server.
- **Slots and attention**: one visible slot per provider by default (merged count badge, pending
  and failed states prioritized). Quick-expand up to 6; configure global or per-type limit 1–64;
  overflow stays on the first slot. Attention filter pages at 24 rows.
- **Backdrop compositor (`apps/backdrop`)**: Windows Graphics Capture + D3D11 (set
  `PETS_DRIVEN_CPU=1` for CPU path), compositing artwork only over flat pixels. Protected/elevated
  Store or exclusive-fullscreen surfaces and pages without enough flat neutral area may not
  composite. At most 6 surfaces share ~16.6M physical pixels; minimized windows release capture.
  Control pipe carries no titles or text; captured frames are never written to disk.
- **Dressing and shortcuts**: custom media includes PNG/JPEG/BMP/GIF/WebP/MP4/M4V/WebM, splash
  duration 2–15 s, theme intensity up to 90% (default 78%), fit/crop modes. Profiles live in
  `programs.json` next to `preferences.json` under Tauri identifier `local.petsdriven.harnesshome`
  (exact executable path match; no shell commands or titles saved). `.lnk` shortcuts use opaque
  local profile IDs, never overwrite existing files and write no startup registry entries.
- **Unattended play and memories**: shared timeline in `src/harness/routines` uses idle state,
  display, proximity, local time and recent partners (no screen reader, mic, network or activity
  log). Only the last 12 completed scenes are kept as metadata in WebView2 storage (scene ID,
  role order, seating indices, completion time) — restaged live on replay, never screen-recorded.
- **External petdex guests**: `PETDEX_HOME/pets/<slug>` (`~/.petdex`) or `CODEX_HOME/pets/<slug>`,
  `pet.json` + PNG/WebP sheet with 8 columns and 9 or 11 rows. Last two rows of 11-row sheets are
  read as 16 clockwise gazes from north (not mandated by Petdex for every 11-row sheet). Path,
  type, size and geometry checks run before loading; no remote downloads or script plugins.

## Full verification suite

Run on an interactive Windows desktop after a full `build-windows.ps1` build (packaged output
already includes all 18 movement sheets and 3 Live2D models):

```powershell
pnpm check
pnpm typecheck
pnpm test
cargo test --locked --release --workspace
node apps/desktop/scripts/live2d/audit.mjs

python -m pip install -r tests/windows/requirements.txt
$env:TEST_APP = (Resolve-Path './release/Windows/桌宠共居.exe').Path
python -B tests/windows/desktop.py
python -B tests/windows/daily.py
python -B tests/windows/movement.py
python -B tests/windows/scale.py
python -B tests/windows/mixed.py
dotnet publish tests/windows/HarnessFixture/HarnessFixture.csproj -r win-x64 -c Release --self-contained false -p:AssemblyName=PaperDemo -o target/office
python -B tests/windows/programs.py
$env:PETS_DRIVEN_PARK = '1'
try {
    cargo test --locked --release -p pets-driven --lib opens_headless_paper_from_a_saved_profile -- --ignored --test-threads=1
} finally { Remove-Item Env:PETS_DRIVEN_PARK }
dotnet run --project tests/windows/Backdrop.Tests -c Release -- ./release/Windows/native/portraits target/document-proof
python -B tests/windows/tray.py
dotnet publish tests/windows/HarnessFixture/HarnessFixture.csproj -c Release -r win-x64 --self-contained true -o target/fixture
python tests/windows/compose.py
$env:PETS_DRIVEN_CPU = '1'
try { python tests/windows/compose.py } finally { Remove-Item Env:PETS_DRIVEN_CPU }
```

Notes on coverage:

- Python tests need Python 3.12 with Playwright and zstandard, and attach loopback inspection
  only to test-spawned child processes. Keep other windows away from `compose.py`'s fixture.
- `daily.py` checks unattended travel, all 36 model clips, 12 single-character full-body
  selections, local history and embedded assets. `movement.py` catches and drags a runner,
  wakes a prone sleeper and starts a fresh chase.
- `scale.py` tests 10,000 grouped synthetic sessions; `mixed.py` mixes 3,000 Codex, 4,000
  Antigravity and 3,000 DeepSeek sessions across the three native readers.
- `programs.py` registers an offscreen Windows process through the editor and verifies routes,
  native capture, merging, removal, restart and real `.lnk` targets via Windows Script Host.
- Optional local read-only probes of installed client formats and pet manifests:

  ```powershell
  cargo test --release --locked -p pets-driven --lib installed_ -- --ignored --nocapture
  ```

## Source provenance

The build uses this repository only; no sibling reference checkout is required at build or run time.

| Project | Revision | Role |
| --- | --- | --- |
| [young1the/pets-driven](https://github.com/young1the/pets-driven/tree/50aa7236c605184e7a019d17175914b08554e92e) | `50aa723` | Desktop shell, ECS, workspace and `pdd` CLI (MIT, `LICENSE`) |
| [okisooo/backdrop](https://github.com/okisooo/backdrop/tree/008e67c6f7dad4908e3c50d5ec4e11df86227cc1) | `008e67c` | Adapted compositor (MIT, `apps/backdrop/LICENSE`) |
| [crafter-station/petdex](https://github.com/crafter-station/petdex/tree/917ede68d558e80330a3bb09261c73e349941d47) | `917ede6` | Sheet and gaze conventions |
| [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness/tree/22f5e5ba5fe4990824a6d5101e75d752763d9ac0) | `22f5e5b` | Session persistence format reference |
| [myunwang/LLMPET](https://github.com/myunwang/LLMPET/tree/ad74008579c3f262057e8841294b281dcf2fb199) | `ad74008` | Log watcher reference |
| [addrun/codex-startup-animation](https://github.com/addrun/codex-startup-animation/tree/98caed6ce28da2aa16889e82936e2a5187aef9c6) | `98caed6` | Opening flow reference |
| [yushua0808-cpu/dragon-codex-boot](https://github.com/yushua0808-cpu/dragon-codex-boot/tree/c63a203e5857e85fb3c8a9891eddb570e7a27b54) | `c63a203` | Launch sequence reference |
| [Wulx2050/ai-moe-persona](https://github.com/Wulx2050/ai-moe-persona) | `be25e3f` (verified hashes) | Source portrait JPGs bundled in `assets/portraits/` |
