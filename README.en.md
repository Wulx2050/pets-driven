# Pets Driven Home for Windows

> [简体中文（图文说明）](README.md) · **English**

[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D6)](#build-and-run)
[![Code License](https://img.shields.io/badge/code-MIT-blue)](LICENSE)
[![Art License](https://img.shields.io/badge/art-non--commercial%2C%20attribution-orange)](LICENSE-ART)

A Windows desktop companion host where **Codex**, **Antigravity** and **DeepSeek Harness** sessions
appear as full-proportion characters that react to work state, wander around the desktop and play
together — and where you can **dress up any local desktop window** with its own opening animation,
background theme and desktop pet.

Built as a fork of [young1the/pets-driven](https://github.com/young1the/pets-driven) (`50aa723`, Tauri 2 +
React + deterministic ECS). The default host is the new harness home (`apps/desktop/src/harness`); the
upstream adopted-pet host remains available with `--classic`.

![Harness home](docs/screenshots/home.webp)

| Application | Companion | Source illustration (read locally at build time, never committed here) | Theme |
| --- | --- | --- | --- |
| Codex | 白龙娘 · 云阙 (White Dragon) | `ai-moe-persona/assets/gpt.jpg` | White gown & horns, teal accent |
| Antigravity | 猫猫 · 星轨 (Cat) | `ai-moe-persona/assets/gemini.jpg` | Purple-haired cat, violet accent |
| DeepSeek Harness | 鲸鱼娘 · 潮汐 (Whale) | `ai-moe-persona/assets/deepseek.jpg` (original OC 「溟月」) | Blue-and-white maid dress, ocean blue |

All three are community fan designs, not official vendor mascots. Code is **MIT** (same as upstream code
authors). Illustration and character rights belong to their original artists (**non-commercial use only,
keep attribution when sharing**; `ai-chan-sheets` compilation material is CC BY-NC-SA 4.0). See
[Licensing and artwork credits](#licensing-and-artwork-credits) and [`NOTICE.md`](NOTICE.md).

---

## Features (illustrated)

### 1. Skippable opening animations

New client windows get a skippable overlay opening (`Esc` skips immediately). The overlay never modifies
the target application's installation files or startup code. Windows already open at launch attach
quietly; only newly appearing windows play an opening.

![Codex opening with its verse](docs/screenshots/opening-codex.webp)

- Each companion has an opening verse that echoes in later state changes and daily gestures.
- Launch flags: `--launch codex`, `--launch antigravity` or `--launch deepseek` open (or focus an already
  running) client. `--tray` starts hidden in the notification area and can be combined with `--launch`.
- Closing the main window returns it to the tray (double-click tray icon to restore, power button to exit).
  Launching a second copy wakes the original window through a per-logon Win32 event.

### 2. Dressing an application

In **应用装扮 (App Dressing)**, pick an existing top-level window or a local `.exe` via the native picker,
and configure **opening**, **background** and **companion** independently. Built-in clients keep their
session readers even if you change which companion represents them.

![Application editor](docs/screenshots/app-editor.webp)

- **Opening**: one of the built-in themes, or custom local media (`PNG`, `JPEG`, `BMP`, `GIF`, `WebP`,
  `MP4`, `M4V`, `WebM`), duration 2–15 s, `铺满` (crop to fill) or `完整显示` (fit whole), compact or fullscreen.
- **Background**: built-in theme (initial intensity 78%, max 90%; `整窗主题` tints navigation/messages/composer,
  `仅对话` decorates only the conversation area), or custom still / animated image / muted looping video.
  With focus mode or reduced motion on, animated backgrounds fall back to a still frame.
- **Companion**: one of the three leads, or a local Petdex sheet; or set all three to one character with one click.

Custom media references the file's local path (keep the source file in place). If a custom file becomes
unavailable, the built-in asset is shown temporarily. Video and WebP playback depend on local codecs —
H.264 MP4 is recommended. Custom apps default to a compact opening near their window.

![Custom local media opening](docs/screenshots/custom-splash.webp)

**Launch shortcuts (`.lnk`)**: on a saved design, click `保存启动快捷方式` and choose a destination folder.

- Existing files at that location are kept (not overwritten).
- For custom programs the link passes an opaque local `profile ID` to this host. Design changes apply
  to the same link automatically; removing the profile invalidates the link.
- A running target is focused; a closed target is opened directly with its working directory and **no
  application arguments** (launchers needing extra flags should keep using their own shortcuts with this host running).
- **No login or startup entries are written.**

![Custom background theme compositing](docs/screenshots/custom-theme.webp)

- **Local program library** matches exact executable paths only. Profiles live in `programs.json` beside
  `preferences.json` in the Tauri config directory for `local.petsdriven.harnesshome`. No shell commands,
  document titles or arguments are saved.
- **Discovery and limits**: applications are detected while this host runs (including in the tray). Each
  custom program gets one resident per matching window. Standard profiles need a discoverable Win32 window
  (if a launcher delegates to a child process, select the running window). Protected content, elevated
  clients, Store hosts and exclusive fullscreen surfaces may not be accessible. Removing a profile stops
  tracking without touching client files.

### 3. Conversation backdrop compositor (legibility-first)

`apps/backdrop` validates each target window, captures with **Windows Graphics Capture (WGC)** and
composites only artwork over **flat background pixels**. Foreground text, code blocks and composer controls
keep their original colors and contrast.

- **Portrait placement**: `自动` / `靠左` / `居中` / `靠右` plus scale. Automatic placement samples both
  margins, prefers fitting the complete portrait into side margins in split layouts and changes sides only
  when enough room opens up; where margins are narrow it keeps just the scenery.
- **Stays mounted** across chat switches, image previews and sidebar rail changes; it avoids painting over
  wide image previews and skips pages without a dominant neutral background color.
- **Budget**: up to **6 surfaces** share approximately **16.6 million physical pixels**; the first surface
  has priority. Minimized windows keep their resident without reserving a capture.
- **Limitations**: protected surfaces, unsupported layouts or windows lacking flat background areas may
  show no portrait. D3D11 is preferred; set `PETS_DRIVEN_CPU=1` to force the CPU compositor.

![Split-layout background and portrait placement](docs/screenshots/theme-split.webp)

### 4. In-window mini theatre

Right-click a desktop pet and choose `窗内小剧场`, or click `小剧场` in the App Dressing preview pane.

![Visual-novel style theatre scene](docs/screenshots/theatre-story.webp)

- **Story scenes**: visual-novel dialogue with selectable replies; hide dialogue to watch the stage.
- **Star collecting**: collect five stars, then click `送给桌宠` — the stars fly to the desktop pet that
  invited you. With social play enabled, companions can relay them too.
- **Dances**: invite a solo dance or a three-person encore (`三人合舞` / `星光三重奏`). Music is muted by
  default (click the speaker icon to unmute). With reduced motion enabled, step through dance poses manually.

![Three-person encore](docs/screenshots/theatre-dance.webp)

To run theatre inside a real client window: enable desktop pet and background, leave focus mode and
pointer pass-through off, and keep the target window in the foreground. Grouped sessions use the current
foreground window, and the cast follows that window's background theme. Pressing `Esc`, clicking close,
switching windows, moving/resizing the window or waiting about two minutes ends the scene. Custom non-lead
applications demo theatre only inside the App Dressing preview pane.

### 5. Desktop interaction, poses and unattended play

Click a character in the observatory to start a **star pass** (`传星`); stars travel between the same hand
anchors on the desktop and in the observatory on one shared clock. Dragging or pressing `Esc` ends a pass.

![Star pass between desktop companions](docs/screenshots/star-pass.webp)

- **Petting & props**: stroke her head back and forth, or click her orb, star or whale tail for different
  reactions. Right-click for head pats, ball, chase, dance/rhythm, sit or nap invitations.
- **Dragging & pinning**: dropping a dragged pet makes that spot her home; dragging ends the current outing.
  Right-click `恢复自由活动` to unpin one, or unpin all in preferences. `Esc` cancels an active drag.
- **Pointer pass-through**: enable it to click through pets; turn it back off from the tray home window.
- **Double-click** a bound pet to focus its client window (selecting a specific private tab inside the
  client is not possible). Pets are drawn with opaque-hit-area tracking (`stage.ts`) and a **1.3 s native
  watchdog** that drops stale pointer capture.

**Animated portraits and whole-body poses**:

- **Standing Live2D (included by build)**: the model compiler in `apps/desktop/scripts/live2d` binds
  hand-placed masks, mesh keys and warp deformers to the pinned source portraits, writing **3 MOC3 models**
  and **12 motion3 clips each** (36 total) plus provenance into the git-ignored portrait directory. Vite runs
  it automatically. Run `node apps/desktop/scripts/live2d/audit.mjs` after generation to verify files,
  parameter extrema, motion keys, winding and return to rest. Runtime packs in `Live2D/` are model3 entry
  bundles with a source generator, not Cubism Editor projects. One model instance per role is shared per
  webview; actor-local poses evaluate on the same clock with WebGL2, or a CPU triangle rasterizer without WebGL.
- **Whole-body action drawings (optional local sheets)**: large silhouette changes use up to 6 transparent
  sheets per role in `apps/desktop/public/portraits/movement/` — 8-drawing walk/run cycles and 12 additional
  poses covering crouch, sit, lying on forearms, ready, high-five and dodge facing both ways (44 drawings per
  role in the full private set). `body/frames.ts` holds crop/registration coordinates; `body/stride.ts` aligns
  planted feet and handoffs to distance travelled and measured sole/palm positions. Drawings are never baked
  into MOC3 exports. **This repository does not include those 18 PNGs** — without them the app uses standing
  Live2D gestures (see [step 2 of the build guide](#2-optional-whole-body-movement-sheets)).

![Whole-body pose sheet overview (local optional sheets)](docs/screenshots/fullbody-poses.webp)

**Unattended play** (observatory and desktop sample the same timeline in `apps/desktop/src/harness/routines`):

- The scheduler considers who is idle, which display a character lives on, proximity, local time and recent
  partners. History stays in memory per visible slot. **No user activity log, network request, microphone or
  screen reader** is involved. Solo routines continue with social play off. Focus mode and reduced motion
  suppress ambient scenes.
- With the local movement sheets present, free groups can start a relay within seconds on an open strip of a
  work area (busy and imported guests are avoided). The runner tags a partner's hand and flees; a third partner
  can join the return leg. Pairs sit to recover; trios can doze together. Solo walks and sprints also cost energy,
  and a companion can walk over and sit by a sleeper.
- Completed exchanges can lead to follow-ups with the same partner (the cat blowing a bubble back to the whale,
  the whale sharing lunch). Unanswered invitations expire. Right-click improvisation invites one idle character
  immediately; drags and work alerts take priority, and pinned actors join without losing their saved anchor.

![Daily gallery](docs/screenshots/daily-life.webp)

**Daily gallery & desktop memories**: the daily gallery restages scene functions and rig banks at a new size
without moving desktop actors. Only the **last 12 completed desktop scenes** are kept locally in WebView2
storage — each entry holds a scene identifier, role order, left-to-right seating indices and completion time
(**no screen recording**). Playback restages the scene live; pause or clear the history at any time. Viewing
examples or interrupting a routine never appends entries.

**Quiet / focus mode**: independent of visibility and pointer pass-through. Suspends automatic entrances,
conversation and movement while keeping state badges, manual gestures and star passes available. Only one
automatic speech bubble gets the floor across the scene at a time; user gestures always take priority.

**Roster slots & attention filtering**: a stable visible slot represents a group of sessions (default 1 per
type, badge shows merged count, pending-input and failure states prioritized). Expand a group quickly (up to
6 per quick-expand action), set global or per-type limits of 1–64, or place any pet anywhere on a work area.
Overflow is carried by the first slot; only visible slots own actors. Pending-input and failed sessions have a
direct filter with a 24-row page size.

### 6. Session readers and routing boundaries

`apps/desktop/src-tauri/src/harness` owns window discovery, session identity, options, pointer leases, the
private compositor pipe and local guest catalog. Settings live in the Tauri config directory for
`local.petsdriven.harnesshome`; the roster is in memory. **The default harness host does not start the classic
hook server.**

- **Identity**: new windows are keyed by `provider + PID + HWND`; once session activity is available,
  `provider + native conversation ID` takes precedence. Multiple sessions can point at one window. A folder
  path or window title is **never** a routing key. Window associations use provisional windows and foreground
  hints; focusing a pet restores its window but cannot select a private client tab. Detached/idle sessions age
  out in roughly 30 minutes; brief window replacement has a 3.5 s grace period.
- **`readers.rs`** uses filesystem notifications, periodic scans and bounded reads:
  - Codex: `CODEX_HOME/sessions/**/rollout-*.jsonl` (default `~/.codex`)
  - DeepSeek Harness: `DSH_HOME/sessions/**/session.*.jsonl` including concatenated Zstandard frames (default `~/.dsh`)
  - Antigravity: read-only metadata query on `GEMINI_HOME/antigravity/conversation_summaries.db` (default `~/.gemini`)

  Recognized child sessions are filtered and unknown log records skipped. **Prompts, outputs, file paths and
  native session IDs are excluded from the webview snapshot.**
- **External guests (opt-in)**: install a local `pet.json` and PNG/WebP sheet in `PETDEX_HOME/pets/<slug>` or
  `CODEX_HOME/pets/<slug>` (`PETDEX_HOME` defaults to `~/.petdex`). Supported sheets have 8 columns and 9 or
  11 rows; for compatible 11-row sheets the last two rows are treated as 16 clockwise gaze directions starting
  at north (Petdex itself does not mandate this interpretation for every 11-row sheet). Path containment,
  file type, image size and geometry are checked before loading. Custom plugins and remote downloads are outside
  this adapter. Guests can visit independently or supply only the desktop-pet layer of a saved dressing rule.

### Architecture at a glance

```mermaid
flowchart LR
  subgraph Clients["Local application windows"]
    C1["Codex"]
    C2["Antigravity"]
    C3["DeepSeek Harness"]
    C4["Any custom .exe"]
  end

  subgraph Native["src-tauri (Rust / Win32)"]
    W["Window discovery & identity<br/>provider+PID+HWND"]
    R["readers.rs session readers<br/>jsonl / zstd / sqlite read-only"]
    P["programs / lifetime / pointer lease / pipe"]
  end

  subgraph Web["WebView2 UI (apps/desktop/src/harness)"]
    H["Home / Dressing / Sessions / Daily gallery"]
    S["Shared scene, opening queue, routines"]
    L["Live2D (Purism WASM) + movement player"]
  end

  subgraph Bg["apps/backdrop (.NET 10 C#)"]
    Cap["Windows Graphics Capture"]
    Comp["D3D11 compositor (or CPU)<br/>flat-area check + foreground preservation"]
  end

  C1 --> R
  C2 --> R
  C3 --> R
  C1 --> W
  C2 --> W
  C3 --> W
  C4 --> W
  W --> P
  R --> H
  P <--> S
  S --> H
  S --> L
  S -->|private local pipe: ids and params only, no text| Bg
  Cap --> Comp
  Bg -->|artwork over flat pixels only| C1
  Bg --> C2
  Bg --> C3
```

The upstream classic stack (`--classic`) uses `packages/pet-engine` (deterministic ECS with no `Math.random`,
`Date.now` or DOM), `crates/pets-driven-*` (shared `state.v1.json` behind an `fslock` cross-process lock at
`dirs::data_dir()/com.petsdriven.desktop/state.v1.json`, overridable with `PETS_DRIVEN_STATE_PATH`), the `pdd`
CLI, and `plugins/pets-driven` forwarding Claude Code / Codex lifecycle hooks to the loopback ingress at
`127.0.0.1:43187` (`plugins` docs in `apps/desktop/src-tauri/README.md`).

---

## Build and run

Validated on **Windows 11 x64**. The self-contained compositor targets Windows build **19041** (Windows 10 2004)
or newer. No other operating system has been validated.

### 0. Prerequisites

Use **PowerShell 7.2+ (`pwsh`)** for the build script:

- Windows x64 with **WebView2 Runtime**
- **Git for Windows**
- **Visual Studio C++ build tools** and a **Windows SDK**
- **Rust MSVC toolchain** (tested with Rust 1.94, `x86_64-pc-windows-msvc`)
- **Node.js** (tested Node 24.13) and **pnpm** (tested 10.32.1)
- **.NET 10 SDK** (tested 10.0.405)
- Optional for Windows integration tests: **Python 3.12** with `python -m pip install -r tests/windows/requirements.txt` (Playwright and zstandard)

### 1. Obtain the three source illustrations (required)

Original portrait JPGs are **not** in this repository — reference and clone their source repository directly:

- Repository: **<https://github.com/Wulx2050/ai-moe-persona>** (credits in its `references/credits.md`)
- Needed files: `assets/gpt.jpg`, `assets/gemini.jpg`, `assets/deepseek.jpg`

Choose either placement:

**Option A — clone into the default Codex skills path (no environment variable needed)**

```powershell
git clone https://github.com/Wulx2050/ai-moe-persona.git "$HOME/.codex/skills/ai-moe-persona"
```

**Option B — clone anywhere and point `AI_MOE_PERSONA_ASSETS` at its `assets` directory**

```powershell
git clone https://github.com/Wulx2050/ai-moe-persona.git D:\src\ai-moe-persona
$env:AI_MOE_PERSONA_ASSETS = 'D:\src\ai-moe-persona\assets'
```

`apps/desktop/scripts/portraits.mjs` resolves `AI_MOE_PERSONA_ASSETS` first, otherwise
`$CODEX_HOME/skills/ai-moe-persona/assets` (`CODEX_HOME` defaults to `~/.codex`). It verifies exact SHA-256
digests, derives transparent edges and writes input/output hashes into the git-ignored
`apps/desktop/public/portraits/` directory.

> **Digest note**: the current `ai-moe-persona` `main` commit **`be25e3fbdf4d7f64a7c48a9bb1ed8f394f43e8ea`** was
> verified to match all three built-in SHA-256 digests exactly. If a future upstream update changes one of those
> JPGs and the build stops with `Unrecognized ai-moe-persona original`, check out that commit:
> `git -C <path-to-ai-moe-persona> checkout be25e3fbdf4d7f64a7c48a9bb1ed8f394f43e8ea`.
>
> **Why this is needed even for browser dev/test**: `apps/desktop/vite.config.ts` runs `portraits.mjs` and
> `scripts/live2d/build.mjs` in its `config()` hook on **every Vite start** (`dev`, `dev:playground`, `build`,
> and `vitest` inside `pnpm test`). `pnpm check` and `pnpm typecheck` do not invoke Vite and need no art.
> Never commit generated portraits, derived frames or `Live2D` packs — the MIT license on code does not cover illustrations.

### 2. (Optional) whole-body movement sheets

This repository does not contain the 18 whole-body PNGs under `apps/desktop/public/portraits/movement/`.
The names and accepted SHA-256 digests are recorded in `apps/desktop/scripts/movement.mjs`:

- **Neither `public/portraits/movement` nor staged `dist/portraits/movement` exists**: `movement.mjs` prints
  `No local action sheets. Building with standing Live2D gestures only.` and continues. Standing Live2D rigs
  and standing gestures work normally.
- **Complete, matching set of all 18 PNGs** present: verified against both the source and staged directories
  and packaged, unlocking full-body walk/run/sit/sleep/high-five playback.
- **Partial or hash-mismatched set**: the Windows build **fails on purpose** so uncalibrated limb registration
  in `body/frames.ts` cannot produce misaligned limbs or stale atlas cells. Same-size lookalikes are rejected.

### 3. Build the portable Windows package

Run from this repository root in PowerShell 7:

```powershell
$env:CARGO_TARGET_DIR = Join-Path $PWD 'target/portable'
pwsh -NoProfile -File ./scripts/build-windows.ps1
& (Resolve-Path './release/Windows/桌宠共居.exe').Path
```

- The isolated `CARGO_TARGET_DIR` keeps bundled webview assets separate from everyday dev artifacts; the CLI
  staging script and host use the same target directory, so keep this setting for subsequent runs.
- `-SkipInstall` skips `pnpm install --frozen-lockfile --ignore-scripts` on subsequent builds.
- Default `-OutputDir` is the **git-ignored repo-local `release/Windows`** (pass `-OutputDir <path>` to stage
  somewhere else). `-StageOnly` only copies existing build outputs — use only with matching release output.

Output layout:

```text
release/Windows/
├── 桌宠共居.exe          # Tauri host compiled with tauri/custom-protocol
├── native/               # HarnessBackdrop.exe + portrait assets (must stay next to the main exe!)
├── Live2D/               # three runtime model3 bundles with textures, 12 motion3 each, provenance
├── licenses/             # MIT, model compiler, Purism Core and .NET runtime license notices
├── 启动/                 # Codex.lnk / Antigravity.lnk / DeepSeek Harness.lnk
└── 使用说明.txt          # Chinese end-user notes
```

The three `.lnk` shortcuts point to the **local absolute executable path** — recreate them after moving the
folder. There is **no installer, login item, client patch or plugin registration**.

### 4. Running the app

Run before opening clients, or launch clients through the host:

| Command | Behavior |
| --- | --- |
| `.\release\Windows\桌宠共居.exe` | Open harness home, quietly attach to already-open client windows |
| `.\release\Windows\桌宠共居.exe --launch codex` | Launch or focus Codex (also `antigravity` or `deepseek`) |
| `.\release\Windows\桌宠共居.exe --tray` | Start hidden in the tray (combinable with `--launch`) |
| `.\release\Windows\桌宠共居.exe --classic` | Open the upstream adopted-pet developer host |

New windows get an opening, `Esc` skips it, and each launcher card can replay one. Close returns to the tray;
the power action exits. Launching a second copy wakes the original Tauri window via a per-logon Win32 event.

### 5. Development commands

```powershell
pnpm install

pnpm dev:playground   # browser simulation playground (needs source JPGs for Vite portrait hook)
pnpm dev              # Tauri dev host (compiles pdd sidecar and starts Vite; needs source JPGs)
pnpm --filter pets-driven exec tauri dev -- -- --classic   # dev host in --classic mode

node apps/desktop/scripts/live2d/audit.mjs   # audit generated MOC3 + motion3 files
```

MOC3 binary layout adapts [live2d-autorig-claude](https://github.com/realwandering/live2d-autorig-claude)
at `9c214235` (MIT). The browser runtime is the single-file WASM build of
[Purism Core 1.1.0](https://github.com/SakuraMotion/PurismCore/releases/tag/v1.1.0) (MIT). Exported models were
also verified in [Mocari](https://github.com/Eatgrapes/Mocari) 0.4.3 at `5037e718` (finite, changing vertex
positions across all 36 clips at 23 interior sample points each). Mocari is not shipped with the app; check
other external editors per host.

---

## Verification

```powershell
pnpm check
pnpm typecheck
pnpm test
cargo test --locked --release --workspace

python -m pip install -r tests/windows/requirements.txt
$env:TEST_APP = (Resolve-Path './release/Windows/桌宠共居.exe').Path

# Tests that run WITHOUT the 18 local movement sheets:
python -B tests/windows/desktop.py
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

# Tests below REQUIRE the 18 local movement sheets (assert embedded portraits/movement/*.png):
python -B tests/windows/daily.py
python -B tests/windows/movement.py
```

Use an interactive desktop. WebView2 tests attach a loopback inspector only to the test child.

- `desktop.py` isolates log roots and uses a synthetic six-session workload.
- `scale.py` checks one group of 10,000 synthetic sessions, its attention filter, paging and expansion.
- `mixed.py` runs the three native readers with 3,000 Codex, 4,000 Antigravity and 3,000 DeepSeek sessions and
  checks the three visible actors and the direct jump from the combined alert to the three affected rows.
- `programs.py` registers a separate Windows process outside the display through the editor and checks
  independent routes, native capture, new windows, merging, removal and restart. It reads actual `.lnk`
  links via Windows Script Host and uses a headless fixture to check process launch and argument count.
- `daily.py` (with sheets) checks unattended travel, all 36 model clips, the 12 single-character full-body
  selections, local history and embedded assets.
- `movement.py` (with sheets) catches a running actor, drags it, wakes a prone sleeper by touch and starts a chase.
- `Backdrop.Tests` checks foreground preservation, automatic placement and unsupported surfaces using in-memory documents.
- `tray.py` tests the real single-instance lock with app initially closed, isolated session roots and passive discovery.
- `compose.py` checks preserved foreground colors, image coverage, click-through and minimize/restore against a
  local synthetic chat window — keep other windows clear of that fixture.

Optional machine probes (read the current user's installed client logs and pet manifests):

```powershell
cargo test --release --locked -p pets-driven --lib installed_ -- --ignored --nocapture
```

---

## Repository layout

| Path | Owns |
| --- | --- |
| `apps/desktop/src/harness/` | Home, app dressing, daily gallery, sessions, mini theatre, opening queue, Live2D/standing rigs and stride logic |
| `apps/desktop/src-tauri/src/harness/` | Win32 window discovery, session routing, log readers, custom program registry, compositor pipe, pointer leases |
| `apps/desktop/scripts/` | `portraits.mjs`, `live2d/` MOC3 compiler and audit, `movement.mjs` verification |
| `apps/backdrop/` | C# / .NET 10 compositor (WGC capture, D3D11/CPU compositing, overlay windows, media compositing) |
| `crates/` | Upstream Rust crates (`pets-driven-core`, `-fs`, `-git`, `-protocol`, `-cli` / `pdd`) |
| `packages/` | `pet-engine` (deterministic ECS), `design-system`, `i18n` |
| `pets/` | Canonical built-in pet definitions (`pnpm sync-pets` copies into git-ignored public folders) |
| `plugins/pets-driven/` | Claude Code + Codex hook plugin (for `--classic`) |
| `scripts/build-windows.ps1` | Portable Windows build script |
| `tests/windows/` | Windows integration tests and fixtures |
| `docs/screenshots/` | README images (all from synthetic fixtures) |

Upstream module details are in `CONTEXT.md`, `ARCHITECTURE.md` and module `AGENTS.md` files. Upstream's
`apps/web` marketing site is not included in this checkout.

---

## Licensing and artwork credits

Code and artwork are licensed separately, matching their respective original authors. **The MIT license on
source code does not cover illustrations.**

### Code — MIT

All code follows the licenses of its upstream code authors (MIT):

- Desktop, ECS, workspace and `pdd` CLI from [`young1the/pets-driven`](https://github.com/young1the/pets-driven/tree/50aa7236c605184e7a019d17175914b08554e92e) (MIT, `LICENSE`).
- Adapted compositor from [`okisooo/backdrop`](https://github.com/okisooo/backdrop/tree/008e67c6f7dad4908e3c50d5ec4e11df86227cc1) (MIT, [`apps/backdrop/LICENSE`](apps/backdrop/LICENSE), Copyright OKISO).
- MOC3 binary layout adapted from [`live2d-autorig-claude`](https://github.com/realwandering/live2d-autorig-claude) at `9c214235` (MIT, Copyright henceketh, [`apps/desktop/scripts/live2d/LICENSE`](apps/desktop/scripts/live2d/LICENSE)).
- Browser runtime [Purism Core 1.1.0](https://github.com/SakuraMotion/PurismCore/releases/tag/v1.1.0) (MIT, Copyright Sakura Motion Project, [`apps/desktop/public/purism/LICENSE`](apps/desktop/public/purism/LICENSE)).

### Illustrations and characters — original artists' rights, non-commercial, keep attribution

**Source repository referenced directly:** **[`Wulx2050/ai-moe-persona`](https://github.com/Wulx2050/ai-moe-persona)**.

- **Provenance & upstream license documents**: [`references/credits.md`](https://github.com/Wulx2050/ai-moe-persona/blob/main/references/credits.md) and [`LICENSE`](https://github.com/Wulx2050/ai-moe-persona/blob/main/LICENSE).
  The exact upstream `LICENSE` text is reproduced verbatim in [`LICENSE-ART`](LICENSE-ART) in this repository.
- **Original credits (must be kept when reprinting or sharing)**:
  - GPT 娘 / 白龙娘, Gemini 娘 / 猫猫, DeepSeek 娘 base illustrations: **ZipZipPipe《大AI和小AI们》** (<https://space.bilibili.com/4168597>).
  - DeepSeek's original character OC 「**溟月**」: **上善无形** (adapted into the blue-and-white maid whale design by ZipZipPipe).
  - Setting-sheet compilation: [`lmy414/ai-chan-sheets`](https://github.com/lmy414/ai-chan-sheets) (**CC BY-NC-SA 4.0**); additional credits in `credits.md` (`@甶丶`, `@Immyxxr`, B 站「识知不失智」, etc.).
  - All three are community fan designs, not official characters of OpenAI, Google or DeepSeek.
- **License scope (exactly matching upstream statements)**:
  1. Text organized/written by `ai-moe-persona` (`SKILL.md`, `README.md`, `references/` text) and the `ai-chan-sheets`
     setting-sheet compilation are **CC BY-NC-SA 4.0** (attribution, non-commercial, share-alike; official full
     text in [`LICENSES/CC-BY-NC-SA-4.0.txt`](LICENSES/CC-BY-NC-SA-4.0.txt)).
  2. The portrait files under `assets/` and the underlying characters remain **copyright of their respective
     original creators** and are **outside that text license**. Upstream explicitly does not re-license original
     rights or substitute for original rights holders' permission.
  3. Terms for portraits and character designs: **personal, non-commercial use only; no commercial use. Keep
     original artists' credits and source link when reprinting or sharing.**
- **Visual items inside this repository**:
  - Background scenery images without characters (`apps/desktop/public/scenes/*.png`, `apps/desktop/src/harness/observatory.png`)
    are released by this repository under **CC BY-NC-SA 4.0**.
  - Documentation screenshots in `docs/screenshots/` (which depict those characters) are provided for
    **non-commercial documentation/showcase only** — redistribution must keep the original artists' credits
    and source link above and must not be commercial. No rights to the characters themselves are granted.
- **No original portraits or models in git**: original JPGs, derived transparent PNGs, MOC3 files, movement
  sheets and built binaries are git-ignored and never committed. Each builder generates local derivatives
  from their own copy of `ai-moe-persona`.

See [`NOTICE.md`](NOTICE.md) for the full itemized notice. Third-party petdex guests keep their own authors' terms.

---

## Source provenance

Pinned revisions of projects referenced during development (the build uses this repository only and has no
dependency on external reference checkouts):

| Project | Revision | Role |
| --- | --- | --- |
| [young1the/pets-driven](https://github.com/young1the/pets-driven/tree/50aa7236c605184e7a019d17175914b08554e92e) | `50aa723` | Desktop, ECS, workspace and CLI source, MIT in `LICENSE` |
| [okisooo/backdrop](https://github.com/okisooo/backdrop/tree/008e67c6f7dad4908e3c50d5ec4e11df86227cc1) | `008e67c` | Adapted compositor, MIT in `apps/backdrop/LICENSE` |
| [crafter-station/petdex](https://github.com/crafter-station/petdex/tree/917ede68d558e80330a3bb09261c73e349941d47) | `917ede6` | Sheet and gaze conventions |
| [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness/tree/22f5e5ba5fe4990824a6d5101e75d752763d9ac0) | `22f5e5b` | Session persistence and desktop lifecycle reference |
| [myunwang/LLMPET](https://github.com/myunwang/LLMPET/tree/ad74008579c3f262057e8841294b281dcf2fb199) | `ad74008` | Log watcher reference |
| [addrun/codex-startup-animation](https://github.com/addrun/codex-startup-animation/tree/98caed6ce28da2aa16889e82936e2a5187aef9c6) | `98caed6` | Opening flow reference |
| [yushua0808-cpu/dragon-codex-boot](https://github.com/yushua0808-cpu/dragon-codex-boot/tree/c63a203e5857e85fb3c8a9891eddb570e7a27b54) | `c63a203` | Launch sequence reference |
| [Wulx2050/ai-moe-persona](https://github.com/Wulx2050/ai-moe-persona) | source art (`be25e3f` verified) | Source illustration repository; ZipZipPipe《大AI和小AI们》, original 「溟月」 by 上善无形 |

All README screenshots were captured by automated tests against synthetic chat data in isolated environments;
they contain no real user conversations, desktop contents or local filesystem paths.
