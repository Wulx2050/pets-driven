//! Windows program discovery, personal rules and the three presentation routes.
pub mod library;
pub mod media;
mod runtime;
pub mod shortcut;
use super::{lock, native, offscreen, sandbox, Hub, Inner, WorkArea, PET_OVERLAY_LABEL};
pub use library::{Book, Candidates};
use library::{Candidate, Design, Profile};
pub use runtime::{assign, Canvas, ProgramView, Runtime, Window};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::PathBuf};
use tauri::{AppHandle, Emitter, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Opening {
    role: super::roster::Provider,
    title: String,
    compact: bool,
    bounds: Option<WorkArea>,
    id: String,
    media: Option<media::Choice>,
    seconds: u8,
}
impl Inner {
    fn rule_path(&self) -> Option<PathBuf> {
        self.path
            .as_ref()
            .map(|p| p.with_file_name("programs.json"))
    }
    pub(super) fn refresh_ordinary(&mut self) {
        self.runtime.project(&self.book, &mut self.roster);
    }
    pub(super) fn refresh_programs(&mut self) {
        assign(&self.book, &mut self.roster);
        self.view.programs = self.runtime.describe(&self.book, &self.roster);
    }
    pub(super) fn show_opening(&mut self, app: &AppHandle, profile: &Profile, preview: bool) {
        let style = &profile.design;
        if !preview
            && (!self.view.options.splash
                || self.view.options.quiet
                || !style.opening.enabled
                || profile
                    .builtin()
                    .is_some_and(|p| self.view.options.disabled.contains(&p)))
        {
            return;
        }
        let bounds = self
            .runtime
            .current(&profile.id)
            .and_then(|w| w.bounds)
            .map(|[x, y, width, height]| WorkArea {
                x: ((x - self.origin.0) as f64 / self.scale).round() as i32,
                y: ((y - self.origin.1) as f64 / self.scale).round() as i32,
                width: (width as f64 / self.scale).round() as u32,
                height: (height as f64 / self.scale).round() as u32,
            });
        let now = self.now();
        let seconds = style.opening_seconds.unwrap_or(4);
        let duration = if style.opening_media.is_some() {
            u64::from(seconds) * 1000 + 600
        } else {
            3600
        };
        self.splash_until = (self.splash_until.max(now) + duration).min(now + 95_000);
        let opening = Opening {
            role: style.opening.role,
            title: profile.name.clone(),
            compact: style.compact,
            id: profile.id.clone(),
            bounds,
            media: style.opening_media.clone(),
            seconds,
        };
        let _ = app.emit_to(PET_OVERLAY_LABEL, "harness-splash", opening);
    }
    pub(super) fn preview_opening(&mut self, app: &AppHandle, id: &str) {
        if let Some(p) = self.book.get(id).cloned() {
            self.show_opening(app, &p, true);
        }
    }
    pub(super) fn openings(&mut self, app: &AppHandle) {
        let mut keys = std::mem::take(&mut self.runtime.openings);
        for k in self.roster.splashes.drain(..) {
            keys.push(k.key().to_owned());
        }
        for id in keys {
            if let Some(profile) = self.book.get(&id).cloned() {
                self.show_opening(app, &profile, false);
            }
        }
    }
}
pub(super) fn scan(custom: bool) -> (Vec<Window>, isize) {
    if sandbox() && std::env::var_os("PETS_DRIVEN_LIVE").is_none() {
        if let Some(path) = std::env::var_os("PETS_DRIVEN_FIXTURE") {
            let path = library::normalized(&path.to_string_lossy());
            let (mut discovered, front) = native::discover(true);
            discovered.retain(|w| library::normalized(&w.path) == path);
            return (discovered, front);
        }
        return (Vec::new(), 0);
    }
    native::discover(custom)
}
fn main_only(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从共居室管理应用".into());
    }
    Ok(())
}
#[tauri::command]
pub async fn program_catalog(
    window: WebviewWindow,
    app: AppHandle,
    hub: State<'_, Hub>,
    file: bool,
) -> Result<Vec<Candidate>, String> {
    main_only(&window)?;
    if file {
        if offscreen() {
            return Ok(Vec::new());
        }
        let path = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_parent(&window)
                .add_filter("Windows 应用程序", &["exe"])
                .blocking_pick_file()
        })
        .await
        .map_err(|_| "无法打开文件选择器")?;
        let Some(path) = path else {
            return Ok(Vec::new());
        };
        let path = path.into_path().map_err(|_| "请在本机选择应用程序")?;
        let path = path.to_str().ok_or("无法读取程序路径")?.to_owned();
        if !library::allowed(&path) || !std::path::Path::new(&path).is_file() {
            return Err("请选择本机的桌面应用程序".into());
        }
        let mut s = lock(&hub);
        let Inner {
            ref book,
            ref mut candidates,
            ..
        } = *s;
        return Ok(vec![candidates.issue(path, 0, book)]);
    }
    let (rows, _) = scan(true);
    let mut paths = BTreeMap::<String, (String, u32)>::new();
    for w in rows {
        if !library::allowed(&w.path) {
            continue;
        }
        paths
            .entry(library::normalized(&w.path))
            .or_insert((w.path, 0))
            .1 += 1;
    }
    let mut s = lock(&hub);
    let Inner {
        ref book,
        ref mut candidates,
        ..
    } = *s;
    candidates.clear();
    let mut items = paths
        .into_values()
        .map(|(path, count)| candidates.issue(path, count, book))
        .collect::<Vec<_>>();
    items.sort_by_key(|v| (v.existing.is_some(), v.name.to_lowercase()));
    Ok(items)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum Change {
    Register {
        ticket: u64,
        name: String,
        design: Design,
    },
    Save {
        id: String,
        name: String,
        design: Design,
    },
    Remove {
        id: String,
    },
    Open {
        id: String,
    },
    Preview {
        id: String,
    },
    Shortcut {
        id: String,
    },
    Location {
        id: String,
    },
}

#[tauri::command]
pub async fn program_change(
    window: WebviewWindow,
    app: AppHandle,
    hub: State<'_, Hub>,
    change: Change,
) -> Result<String, String> {
    main_only(&window)?;
    if let Change::Shortcut { id } = &change {
        return shortcut::save(window, app, &hub, id).await;
    }
    if let Change::Location { id } = &change {
        // Keep local installation paths out of public roster events and the
        // transparent desktop. Fetch just the selected rule in the editor.
        return lock(&hub)
            .book
            .get(id)
            .and_then(|p| p.exe.clone())
            .ok_or_else(|| "未找到这个应用".into());
    }
    if let Change::Open { id } = &change {
        let profile = lock(&hub).book.get(id).cloned().ok_or("未找到这个应用")?;
        if let Some(opened) = shortcut::open(profile, &scan(true).0)? {
            let mut s = lock(&hub);
            let now = s.now();
            if s.runtime.current(&opened).is_none() {
                s.runtime.launched(&opened, now);
            }
            s.update(&app, true);
        }
        return Ok(id.clone());
    }
    if let Change::Preview { id } = &change {
        lock(&hub).preview_opening(&app, id);
        return Ok(id.clone());
    }
    // Scan outside the lock so a busy desktop cannot block pointer handling.
    let baseline = matches!(&change, Change::Register { .. }).then(|| scan(true).0);
    let mut s = lock(&hub);
    let mut book = s.book.clone();
    let key = match change {
        Change::Register {
            ticket,
            name,
            design,
        } => {
            let exe = s.candidates.take(ticket)?;
            book.register(&exe, &name, design)?
        }
        Change::Save { id, name, design } => {
            book.change(&id, &name, design)?;
            id
        }
        Change::Remove { id } => {
            book.remove(&id)?;
            id
        }
        _ => unreachable!(),
    };
    book.commit_media()?;
    book.save(s.rule_path().as_deref())?;
    if let Some(windows) = baseline {
        let now = s.now();
        s.runtime.adopt(&windows, &book, &key, now);
    }
    s.book = book;
    s.refresh_ordinary();
    s.roster.version += 1;
    s.update(&app, true);
    Ok(key)
}
#[cfg(test)]
mod tests;
