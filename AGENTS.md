# AGENTS.md

This repository is **Pets Driven Home（桌宠共居）**, a Windows fork of [young1the/pets-driven](https://github.com/young1the/pets-driven) at `50aa723` that adds a harness home for Codex, Antigravity and DeepSeek Harness (`apps/desktop/src/harness` + `apps/desktop/src-tauri/src/harness`) and a native Windows backdrop compositor (`apps/backdrop`). The default build opens the harness home; `--classic` opens the upstream adopted-pet host.

Upstream's marketing site (`apps/web`), Remotion videos, `docs/assets` demo GIFs and NSIS installer pipeline are **not part of this checkout**. Packaging is done by the portable build script `scripts/build-windows.ps1` (default output: git-ignored `release/Windows/`, override with `-OutputDir`).

Start with `CONTEXT.md` for the domain language and `ARCHITECTURE.md` for how the upstream modules connect (`README.md` covers the harness home in detail).

## Language

- All code comments, JSDoc, and technical documentation (Markdown ADRs, `AGENTS.md`, `CONTEXT.md`, `ARCHITECTURE.md`, package READMEs) must be written in English.
- **Exception:** the top-level user guide is intentionally a bilingual pair: `README.md` in Chinese and `README.en.md` in English. Keep both in sync when changing documented behavior.
- Git commit messages and pull request descriptions must be written in English.
- This applies to source files, type definitions, and test descriptions.

## Commands

```bash
pnpm dev              # desktop app (Tauri); pass app flags with: pnpm --filter pets-driven exec tauri dev -- -- --classic
pnpm dev:playground   # simulation playground in the browser
pnpm dev:design       # design-system component gallery
pnpm test             # every package's suite + scripts/*.test.mjs and plugin tests
pnpm typecheck        # tsc across the workspace
pnpm check            # biome lint + format check
pnpm sync-pets        # copy repo-root pets/ into each app's public assets
pnpm test:e2e         # Playwright, desktop only
pnpm test:path-hook    # PATH registry edit helper, against a scratch registry key
pnpm release:bump <major|minor|patch|X.Y.Z>  # one version across every manifest, committed and tagged
pwsh -NoProfile -File ./scripts/build-windows.ps1  # portable Windows build -> release/Windows/桌宠共居.exe
```

Note: `pnpm test:install` (`scripts/clean-install-test.ps1`) is an upstream NSIS installer check and is not used by the portable build.

## Modules

| Path | What it owns | Docs |
| --- | --- | --- |
| `apps/desktop` | Tauri shell, harness home/launcher/observatory, classic pet windows, session readers and event ingress | `apps/desktop/AGENTS.md` |
| `apps/backdrop` | Windows .NET compositor (Windows Graphics Capture + D3D11/CPU compositing over target windows) | — |
| `crates/pets-driven-core` | Authoritative Pet + Registered Working Directory state behind a repository seam | `crates/AGENTS.md` |
| `crates/pets-driven-fs` | Shared on-disk `state.v1.json` repository with a cross-process file lock | `crates/AGENTS.md` |
| `crates/pets-driven-protocol` | Hook-forwarding wire contract (routes, synthesized event) | `crates/AGENTS.md` |
| `crates/pets-driven-git` | Git worktree behavior the app and the CLI share (where a worktree goes, what git is asked) | `crates/AGENTS.md` |
| `crates/pets-driven-cli` | The `pdd` CLI: direct state ops + live hook forwarding | `crates/AGENTS.md` |
| `packages/pet-engine` | ECS simulation, personalities, sprite state | `packages/pet-engine/AGENTS.md` |
| `packages/design-system` | Tokens and shared React components | `packages/design-system/AGENTS.md` |
| `packages/i18n` | Locales, i18next setup, translation catalog | `packages/i18n/AGENTS.md` |
| `plugins/pets-driven` | Shared Claude Code + Codex plugin: hooks, Claude commands, Codex skills (used by `--classic`) | — |
| `pets/` | Canonical built-in pet definitions and spritesheets | `pets/README.md` |
| `scripts/` | Portable Windows build, asset sync, version bump | — |

```mermaid
graph TD
  desktop[apps/desktop] --> engine[packages/pet-engine]
  desktop --> ds[packages/design-system]
  desktop --> i18n[packages/i18n]
  desktop --> core[crates/pets-driven-core]
  desktop --> fs[crates/pets-driven-fs]
  desktop --> git[crates/pets-driven-git]
  cli[crates/pets-driven-cli] --> core
  cli --> fs
  cli --> git
  git --> core
  ds -.->|dev only| engine
```

`pet-engine` depends on nothing in the workspace and must stay that way. Full graph, runtime event flow, and a ripple table: `ARCHITECTURE.md`.

The Rust side is a Cargo workspace (root `Cargo.toml`): the desktop Tauri crate plus `crates/pets-driven-core` (persisted Pet + Registered Working Directory behavior behind a `StateRepository` seam; depends only on `serde`, `serde_json`, `thiserror`), `crates/pets-driven-fs` (the shared `FileStateRepository` — the on-disk `state.v1.json` plus an `fslock` cross-process lock), `crates/pets-driven-protocol` (the hook-forwarding wire contract), `crates/pets-driven-git` (the git worktree behavior the desktop and the CLI share), and `crates/pets-driven-cli` (the `pdd` binary).

**The desktop and the `pdd` CLI both write state directly** through the core over the *same* `pets-driven-fs` repository — the same file, resolved identically (`dirs::data_dir()/com.petsdriven.desktop/state.v1.json`, overridable with `PETS_DRIVEN_STATE_PATH`), and serialised by the same cross-process lock. So `pdd` works whether or not the desktop is running and cannot race it. A write is a durable state change; a *hook event* is not — it is a transient signal a running pet reacts to, so `pdd forward` goes to the live app over the loopback ingress and no-ops when the app is down. The desktop watches the state file and reloads the webview when the CLI writes it.

## Non-obvious rules

- **Art inputs and licensing:** code is MIT (see `LICENSE`). Character illustrations and character designs remain copyrighted by their original artists (ZipZipPipe, 上善无形, etc.) — personal non-commercial use only, keep credits when sharing; `ai-chan-sheets` compilation and background scenery without characters are CC BY-NC-SA 4.0. See `LICENSE-ART` and `NOTICE.md` for exact scope. Never commit original portraits, derived transparent PNGs, Live2D MOC3 exports, full-body movement sheets or packaged binaries.
- **Vite config builds portrait assets on every run:** `apps/desktop/vite.config.ts` executes `scripts/portraits.mjs` and `scripts/live2d/build.mjs` in its `config()` hook, so `vite`, `vitest`, `dev:playground` and `build:playground` all require `gpt.jpg`, `gemini.jpg` and `deepseek.jpg` from `ai-moe-persona` to be present with matching SHA-256 digests. `pnpm check` and `pnpm typecheck` do not run Vite and need no art.
- **Movement sheets are optional at build time, required by `daily.py` and `movement.py`:** with no `apps/desktop/public/portraits/movement` directory, `scripts/movement.mjs` warns and builds with standing Live2D gestures only. A partial or hash-mismatched set fails intentionally to prevent misaligned limbs.
- **Harness host vs classic host:** the default harness home reads local session logs/metadata directly and does **not** start the classic loopback hook server. `plugins/pets-driven` hooks and the `127.0.0.1:43187` ingress belong to the `--classic` host.
- **Gotcha: `pets/` at the repo root is the source of truth for built-in pets.** `pnpm sync-pets` copies it into each app's git-ignored public assets directory. Editing the copied output looks like it works until the next sync silently reverts it.
- **Note: the pet window is a fixed 192x268 always-on-top overlay.** The OS window never shrinks, so the projection must center that fixed window rather than the scaled sprite frame — otherwise small pets sink and the collision capsule clips.
- **Why the engine is a separate package:** the simulation must stay deterministic and headless so it can be tested without a window. Keep `Math.random()`, `Date.now()`, and DOM access out of it.
- **Don't add a system without registering it** in the pet-engine phase pipeline (`packages/pet-engine/src/core/phases.ts`); an unregistered system silently never runs.
- **Caveat: `pnpm test` is the full workspace suite and is slow.** For a change scoped to one package, run that package's own suite with `pnpm --filter <pkg> test`. A pure token hex edit needs neither the desktop suite nor a typecheck.

## Conventions

- Each module keeps its context in its own `AGENTS.md`, with a one-line `CLAUDE.md` beside it that reads `See [AGENTS.md](./AGENTS.md).` — content lives in exactly one file.
- Every cross-package import goes through the target package's declared `exports` entry (`@pets-driven/<pkg>/...`), never a deep relative path across a package boundary.
