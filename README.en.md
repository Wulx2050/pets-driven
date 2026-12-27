# Pets Driven Home (桌宠共居) for Windows

> [简体中文](README.md) · **English**

Desktop companions for **Codex**, **Antigravity** and **DeepSeek Harness**
sessions, plus per-window opening animations, background themes and pets for
any local `.exe` on Windows x64. Forked from
[young1the/pets-driven](https://github.com/young1the/pets-driven) (MIT);
`--classic` opens the upstream adopted-pet host. Validated on Windows 11.

![Home](docs/screenshots/home.webp)

| App | Companion | Accent |
| --- | --- | --- |
| Codex | 白龙娘 · 云阙 | Teal |
| Antigravity | 猫猫 · 星轨 | Violet |
| DeepSeek Harness | 鲸鱼娘 · 潮汐 | Blue |

Fan designs, not official mascots. Source JPGs and 18 movement sheets are
bundled in `assets/portraits/`.

## Highlights

**App dressing**: splash, background and pet set per client or any `.exe`.

![App dressing](docs/screenshots/app-editor.webp)

- Openings are skippable overlays (`Esc`) and never patch target files.
- Custom splash (images or MP4/WebM), 2–15 s, fit or fill, `.lnk` launchers.

**Backdrops & theatre**: art composites only over flat pixels, text stays crisp.

![Split backdrop](docs/screenshots/theme-split.webp)

![In-window theatre](docs/screenshots/theatre-story.webp)

- Portraits fit into sidebar margins; scenes stay mounted across chat switches.
- Visual-novel scenes, star collecting and dances (muted by default).

**Desktop play**: petting, props, star passes, drag-to-pin and invitations.

![Star pass](docs/screenshots/star-pass.webp)

![Daily gallery](docs/screenshots/daily-life.webp)

- Idle pets walk, sprint and nap; nearby pairs tag and chase, or doze together.
- History keeps metadata for 12 scenes only (no recording). Focus pauses play.

## Build and run

Needs Windows x64 with WebView2, VS C++ build tools, Rust MSVC, Node 24 +
pnpm 10, .NET 10 SDK and **PowerShell 7.2+ (`pwsh`)**. Art is bundled.

```powershell
git clone https://github.com/Wulx2050/pets-driven.git
cd pets-driven
$env:CARGO_TARGET_DIR = Join-Path $PWD 'target/portable'
pwsh -NoProfile -File ./scripts/build-windows.ps1
& (Resolve-Path './release/Windows/桌宠共居.exe').Path
```

Output goes to `release/Windows/` (`-OutputDir` overrides; `-SkipInstall` skips
`pnpm install`). Keep `native/` beside the exe; recreate shortcuts after moving.

| App flag | Effect |
| --- | --- |
| none / `--launch codex` | Open home, or launch/focus client |
| `--tray` | Start hidden in tray |
| `--classic` | Upstream classic host (`pdd` CLI, hooks) |

(`--launch` also accepts `antigravity` and `deepseek`.)

Dev mode without packaging:

```powershell
pnpm install
pnpm dev:playground   # browser playground; `pnpm dev` for Tauri dev
```

## Tests and privacy

Checks: `pnpm check`, `pnpm typecheck`, `pnpm test` (Rust tests in dev doc).
Full Windows suite, flags and privacy boundaries:
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
No LLM API calls, no client file patches, no captured frames written to disk.

## Licensing

- **Code: MIT** (`LICENSE`), same as `pets-driven` and `backdrop` upstreams.
- **Art and characters: original artists' rights — non-commercial, keep credit**
  (not MIT). Art by **ZipZipPipe《大AI和小AI们》**; DeepSeek OC 「溟月」 by **上善无形**.
  Source and terms referenced from
  [Wulx2050/ai-moe-persona](https://github.com/Wulx2050/ai-moe-persona)
  (`references/credits.md`, `LICENSE`; `ai-chan-sheets`: CC BY-NC-SA 4.0).
  Personal non-commercial use only; keep credits and source link when sharing.
- Bundled `assets/portraits/` and character screenshots follow those art terms.
  Character-free backgrounds and text: CC BY-NC-SA 4.0 (`LICENSES/` folder).
  Upstream LICENSE: [LICENSE-ART](LICENSE-ART); notice: [NOTICE.md](NOTICE.md).
