//! Harness mode is a second host for the same Pets Driven world and overlay.
//! It uses ephemeral instances rather than the long-lived adoption database.
mod backdrop;
mod display;
mod interlude;
mod native;
pub(crate) mod packs;
pub(crate) mod programs;
mod readers;
mod roster;

use crate::pet_windows::{open_pet_overlay_window, PET_OVERLAY_LABEL};
use display::{Anchor, Desktop, Limits, Members, Query};
use roster::{Kind, Phase, Provider, Roster, PROVIDERS};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Clone, Serialize, Deserialize, Eq, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    pub quiet: bool,
    pub splash: bool,
    pub background: bool,
    pub monitor: bool,
    pub pets: bool,
    pub socials: bool,
    pub labels: bool,
    pub motion: bool,
    pub size: u32,
    pub opacity: u32,
    pub fps: u32,
    pub disabled: Vec<Provider>,
    pub limits: Limits,
    pub positions: std::collections::BTreeMap<String, Anchor>,
    pub passthrough: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            quiet: false,
            splash: true,
            background: true,
            monitor: true,
            pets: true,
            socials: true,
            labels: true,
            motion: true,
            size: 184,
            opacity: 30,
            fps: 30,
            disabled: Vec::new(),
            limits: Limits::default(),
            positions: Default::default(),
            passthrough: false,
        }
    }
}

impl Options {
    fn validate(mut self) -> Self {
        self.size = self.size.clamp(112, 300);
        self.opacity = self.opacity.clamp(5, 65);
        if !matches!(self.fps, 15 | 30 | 60) {
            self.fps = 30
        }
        self.disabled.retain(|p| PROVIDERS.contains(p));
        self.disabled.truncate(3);
        self.limits.validate();
        self.positions
            .retain(|k, p| k.len() <= 280 && p.x <= 10000 && p.y <= 10000);
        self
    }
}

#[derive(Clone, Serialize, Debug, PartialEq, Eq)]
struct WorkArea {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct View {
    #[serde(flatten)]
    desktop: Desktop,
    programs: Vec<programs::ProgramView>,
    session_revision: u64,
    areas: Vec<WorkArea>,
    options: Options,
    available: Vec<Provider>,
    opened: Vec<Provider>,
    backgrounds: Vec<Provider>,
    backdrop_state: String,
    overlay_error: bool,
    startup_error: Option<String>,
    sandbox: bool,
    revision: u64,
}

struct Inner {
    roster: Roster,
    book: programs::Book,
    candidates: programs::Candidates,
    runtime: programs::Runtime,
    view: View,
    path: Option<PathBuf>,
    hit: Option<Instant>,
    stages: Vec<interlude::Stage>,
    interlude: Option<interlude::Show>,
    origin: (i32, i32),
    scale: f64,
    ready: bool,
    splash_until: u64,
    epoch: Instant,
}

impl Inner {
    fn now(&self) -> u64 {
        self.epoch.elapsed().as_millis() as u64
    }
    fn update(&mut self, app: &AppHandle, force: bool) {
        let opened = PROVIDERS
            .into_iter()
            .filter(|k| self.roster.windows.iter().any(|w| w.provider == *k))
            .collect::<Vec<_>>();
        let changed = self.roster.version != self.view.session_revision;
        if force || changed || self.view.opened != opened {
            self.refresh_programs();
            let desktop = self.roster.desktop(&self.view.options.limits);
            self.view.session_revision = self.roster.version;
            let paint = force || self.view.desktop != desktop || self.view.opened != opened;
            self.view.desktop = desktop;
            self.view.opened = opened;
            self.view.revision += 1;
            if paint {
                let _ = app.emit("harness-roster", &self.view);
            } else {
                let _ = app.emit_to("main", "harness-revision", self.roster.version);
            }
        }
        if self.ready {
            self.openings(app);
        }
    }
}

#[derive(Clone)]
pub struct Hub(Arc<Mutex<Inner>>);

fn lock(hub: &Hub) -> std::sync::MutexGuard<'_, Inner> {
    hub.0.lock().unwrap_or_else(|p| p.into_inner())
}

#[tauri::command]
pub fn harness_classic() -> bool {
    std::env::args().any(|arg| arg == "--classic")
}

fn provider_argument(mut args: impl Iterator<Item = String>) -> Option<Provider> {
    args.find(|a| a == "--launch")?;
    match args.next()?.as_str() {
        "codex" => Some(Provider::Codex),
        "antigravity" => Some(Provider::Antigravity),
        "deepseek" => Some(Provider::Deepseek),
        _ => None,
    }
}

fn requested() -> Option<Provider> {
    provider_argument(std::env::args().skip(1))
}

pub fn single(identifier: &str) -> bool {
    harness_classic()
        || sandbox()
        || native::single(requested(), || programs::shortcut::reopen(identifier))
}
pub fn starts_hidden() -> bool {
    !harness_classic()
        && (requested().is_some()
            || programs::shortcut::requested().is_some()
            || std::env::args().any(|a| a == "--tray"))
}

pub(crate) fn offscreen() -> bool {
    sandbox() && std::env::var_os("PETS_DRIVEN_OFFSCREEN").is_some_and(|v| v == "1")
}

fn sandbox() -> bool {
    std::env::var_os("PETS_DRIVEN_LAB").is_some_and(|v| v == "1")
}

#[tauri::command]
pub fn harness_snapshot(hub: State<'_, Hub>) -> View {
    lock(&hub).view.clone()
}

#[tauri::command]
pub fn harness_sessions(hub: State<'_, Hub>, query: Query) -> Members {
    lock(&hub).roster.members(query)
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Launch { provider: Provider },
    Preview { provider: Provider },
    Ensemble,
    ClearPreviews,
    Simulate { id: String, phase: Phase },
    Splash { provider: Provider },
    Guest { key: String },
    Focus { id: String },
    Interlude { id: String },
    EndInterlude,
    Dismiss { id: String },
    Play { mode: String },
    Options { options: Options },
    Place { id: String, point: Option<Anchor> },
    ResetPositions,
    Rescan,
    Show,
    Quit,
    Ready,
}

#[tauri::command]
pub async fn harness_control(
    app: AppHandle,
    hub: State<'_, Hub>,
    action: Action,
) -> Result<(), String> {
    if let Action::Launch { provider } = action {
        let target = {
            let s = lock(&hub);
            if s.roster
                .pets
                .iter()
                .any(|p| p.kind == Kind::Launch && p.provider == Some(provider))
            {
                return Ok(());
            }
            s.roster
                .windows
                .iter()
                .find(|w| w.provider == provider)
                .copied()
        };
        if let Some(w) = target {
            return native::focus(w);
        }
        native::launch(provider)?;
        let mut s = lock(&hub);
        if !s.view.options.disabled.contains(&provider)
            && !s.roster.windows.iter().any(|w| w.provider == provider)
        {
            let now = s.now();
            s.roster.launch(provider, now);
        }
        s.view.startup_error = None;
        s.update(&app, true);
        return Ok(());
    }
    let mut s = lock(&hub);
    let action = match action {
        Action::Place { id, point } => {
            let mut options = s.view.options.clone();
            if let Some(p) = point {
                if !s.view.desktop.pets.iter().any(|slot| slot.id == id) {
                    return Ok(());
                }
                options.positions.insert(id, p);
            } else {
                options.positions.remove(&id);
            }
            Action::Options { options }
        }
        Action::ResetPositions => {
            let mut options = s.view.options.clone();
            options.positions.clear();
            Action::Options { options }
        }
        other => other,
    };
    let now = s.now();
    let force = matches!(&action, Action::Options { .. } | Action::Rescan);
    match action {
        Action::Launch { .. } | Action::Place { .. } | Action::ResetPositions => unreachable!(),
        Action::Preview { provider } => {
            s.roster.preview(provider, now);
        }
        Action::Ensemble => {
            for provider in PROVIDERS {
                if !s.roster.pets.iter().any(|p| p.provider == Some(provider)) {
                    s.roster.preview(provider, now);
                }
            }
        }
        Action::ClearPreviews => {
            s.roster.retain(|p| p.kind != Kind::Preview);
        }
        Action::Simulate { id, phase } => {
            if let Some(pet) = s
                .roster
                .pets
                .iter_mut()
                .find(|p| p.id == id && p.kind == Kind::Preview)
            {
                pet.phase = phase;
                pet.last = now;
                s.roster.version += 1;
            }
        }
        Action::Splash { provider } => {
            s.preview_opening(&app, provider.key());
        }
        Action::Guest { key } => {
            let (pack, _) = packs::resolve(&key)?;
            s.roster.guest(pack.key, pack.name, now);
        }
        Action::Interlude { id } => return s.invite(&app, &id),
        Action::EndInterlude => {
            s.interlude = None;
            return Ok(());
        }
        Action::Focus { id } => {
            if let Some(w) = s.runtime.window(&id).cloned() {
                drop(s);
                if offscreen() {
                    return Err("离屏测试不会切换窗口".into());
                }
                return native::focus_program(w.hwnd, w.pid, &w.path);
            }
            let target = s
                .roster
                .focus_target(&id)
                .ok_or("暂时找不到这个会话的窗口")?;
            native::focus(target)?;
        }
        Action::Dismiss { id } => {
            if s.runtime.dismiss(&id) {
                s.refresh_ordinary();
            } else {
                s.roster.dismiss(&id, now);
            }
        }
        Action::Play { mode } => {
            if matches!(
                mode.as_str(),
                "relay" | "tag" | "ball" | "gather" | "dance" | "treat" | "clear"
            ) {
                let _ = app.emit_to(PET_OVERLAY_LABEL, "harness-play", mode);
            }
        }
        Action::Options { options } => {
            let options = options.validate();
            if let Some(path) = &s.path {
                let data = serde_json::to_vec_pretty(&options).map_err(|e| e.to_string())?;
                fs::write(path, data).map_err(|_| "无法保存本机偏好")?;
            }
            if !options.monitor && s.view.options.monitor {
                s.roster.forget_sessions();
            }
            if s.view.options.disabled != options.disabled {
                s.roster.rescan();
                s.roster.retain(|p| {
                    matches!(p.kind, Kind::Guest | Kind::Preview)
                        || p.provider.is_none_or(|v| !options.disabled.contains(&v))
                });
            }
            s.view.options = options;
        }
        Action::Rescan => {
            s.runtime.rescan();
            s.refresh_ordinary();
            s.roster.rescan();
            s.view.available = PROVIDERS
                .into_iter()
                .filter(|p| native::installed(*p))
                .collect();
        }
        Action::Show => {
            drop(s);
            if !offscreen() {
                crate::tray::show_main_window(&app);
            }
            return Ok(());
        }
        Action::Quit => {
            drop(s);
            app.exit(0);
            return Ok(());
        }
        Action::Ready => {
            s.ready = true;
        }
    }
    s.update(&app, force);
    Ok(())
}

/// Interactive capture is a lease. The watchdog always returns the desktop
/// to click-through if the overlay renderer stalls or is reloaded mid-drag.
#[tauri::command]
pub fn harness_hit(app: AppHandle, hub: State<'_, Hub>, active: bool) -> Result<(), String> {
    let mut s = lock(&hub);
    let active = active && !s.view.options.passthrough && s.view.options.pets;
    if active != s.hit.is_some() {
        if let Some(w) = app.get_webview_window(PET_OVERLAY_LABEL) {
            w.set_ignore_cursor_events(!active)
                .map_err(|e| e.to_string())?;
        }
    }
    s.hit = active.then(Instant::now);
    Ok(())
}

fn cursor_loop(app: AppHandle, hub: Hub) {
    let mut last = None;
    loop {
        let (active, origin, scale) = {
            let mut s = lock(&hub);
            s.close_if_away(&app);
            if s.hit
                .is_some_and(|t| t.elapsed() > Duration::from_millis(1300))
            {
                if let Some(w) = app.get_webview_window(PET_OVERLAY_LABEL) {
                    let _ = w.set_ignore_cursor_events(true);
                }
                s.hit = None;
            }
            (
                s.ready
                    && (s.view.options.pets && !s.view.desktop.pets.is_empty()
                        || s.now() < s.splash_until),
                s.origin,
                s.scale,
            )
        };
        if active && !offscreen() {
            if let Some((x, y, escape)) = native::pointer() {
                let cursor = (x, y, escape, origin, scale);
                if last != Some(cursor) {
                    let _ = app.emit_to(
                        PET_OVERLAY_LABEL,
                        "harness-pointer",
                        (
                            (x - origin.0) as f64 / scale,
                            (y - origin.1) as f64 / scale,
                            escape,
                        ),
                    );
                    last = Some(cursor);
                }
            }
        } else {
            last = None;
        }
        thread::sleep(Duration::from_millis(if active { 22 } else { 200 }));
    }
}

fn monitor(app: AppHandle, hub: Hub) {
    let mut compositor = backdrop::Backdrop::default();
    let mut readers = None;
    let mut initial = true;
    let mut requested_once = requested();
    let mut profile = programs::shortcut::requested()
        .map(|key| programs::shortcut::lookup(&lock(&hub).book, &key));
    let mut tick = 0u64;
    loop {
        let (options, custom) = {
            let s = lock(&hub);
            (s.view.options.clone(), s.book.profiles.len() > 3)
        };
        let (program_windows, front) = programs::scan(custom);
        let mut wins = program_windows
            .iter()
            .filter_map(programs::Window::harness)
            .collect::<Vec<_>>();
        let ordinary = profile
            .take()
            .map(|p| p.and_then(|p| programs::shortcut::open(p, &program_windows)));
        let boot = requested_once.take().map(|provider| {
            let existing = wins.iter().find(|w| w.provider == provider).copied();
            let result = existing.map_or_else(|| native::launch(provider), native::focus);
            (provider, existing.is_none(), result)
        });
        wins.retain(|w| !options.disabled.contains(&w.provider));
        let plans = {
            let mut s = lock(&hub);
            let now = s.now();
            let Inner {
                ref book,
                ref mut runtime,
                ..
            } = *s;
            runtime.sync(&program_windows, book, &options, now, initial)
        };
        let (state, attached) = compositor.update(&plans, options.background, options.opacity);
        let backgrounds = attached
            .iter()
            .filter_map(|id| PROVIDERS.into_iter().find(|p| p.key() == id))
            .collect::<Vec<_>>();
        let (first_batch, events) = if options.monitor {
            readers.get_or_insert_with(readers::Worker::new).poll()
        } else {
            readers = None;
            (false, Vec::new())
        };
        {
            let mut s = lock(&hub);
            let now = s.now();
            let mut force_apps = s.runtime.attach(attached, &compositor.media_fallbacks);
            s.stages.clone_from(&compositor.stages);
            force_apps |= s.runtime.take_changed();
            s.roster.sync(wins, front, now, initial);
            s.refresh_ordinary();
            let window_splashes = s.roster.splashes.len();
            for e in events {
                if !s.view.options.disabled.contains(&e.provider) && s.view.options.monitor {
                    s.roster.signal(e, now);
                }
            }
            if first_batch {
                s.roster.splashes.truncate(window_splashes);
            }
            if initial {
                s.roster.splashes.clear();
            }
            if let Some(result) = ordinary {
                match result {
                    Ok(Some(id)) => s.runtime.launched(&id, now),
                    Ok(None) => {}
                    Err(e) => s.view.startup_error = Some(e),
                }
            }
            if let Some((provider, launched, result)) = boot {
                match result {
                    Ok(()) if launched && !options.disabled.contains(&provider) => {
                        s.roster.launch(provider, now);
                    }
                    Err(message) => s.view.startup_error = Some(message),
                    _ => {}
                }
            }
            let force = initial
                || force_apps
                || s.view.backgrounds != backgrounds
                || s.view.backdrop_state != state;
            s.view.backgrounds = backgrounds;
            s.view.backdrop_state = state;
            s.update(&app, force);
        }
        if initial && lock(&hub).view.startup_error.is_some() {
            if !offscreen() {
                crate::tray::show_main_window(&app);
            }
        }
        if tick % 8 == 0 {
            resize_overlay(&app, &hub);
        }
        tick += 1;
        initial = false;
        if native::wait_for_restore(425) {
            if !offscreen() {
                crate::tray::show_main_window(&app);
            }
        }
    }
}

fn resize_overlay(app: &AppHandle, hub: &Hub) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let Ok(Some(monitor)) = main.primary_monitor() else {
        return;
    };
    let Some(w) = app.get_webview_window(PET_OVERLAY_LABEL) else {
        return;
    };
    let mut screens = main.available_monitors().unwrap_or_default();
    screens.retain(|m| m.position() != monitor.position());
    screens.sort_by_key(|m| (m.position().x, m.position().y));
    screens.insert(0, monitor);
    let areas: Vec<_> = screens.iter().map(|m| m.work_area()).collect();
    let left = areas.iter().map(|a| a.position.x).min().unwrap();
    let top = areas.iter().map(|a| a.position.y).min().unwrap();
    let right = areas
        .iter()
        .map(|a| a.position.x + a.size.width as i32)
        .max()
        .unwrap();
    let bottom = areas
        .iter()
        .map(|a| a.position.y + a.size.height as i32)
        .max()
        .unwrap();
    let pos = tauri::PhysicalPosition::new(left, top);
    let size = tauri::PhysicalSize::new((right - left) as u32, (bottom - top) as u32);
    if w.outer_position().ok() != Some(pos) {
        let _ = w.set_position(pos);
    }
    if w.inner_size().ok() != Some(size) {
        let _ = w.set_max_size(Some(size));
        let _ = w.set_size(size);
    }
    // The single WebView has one CSS-to-physical scale even when its
    // monitors use different scaling. Use the same origin as GetCursorPos.
    let scale = w.scale_factor().unwrap_or(1.).max(0.1);
    let logical = areas
        .iter()
        .map(|a| WorkArea {
            x: ((a.position.x - left) as f64 / scale).round() as i32,
            y: ((a.position.y - top) as f64 / scale).round() as i32,
            width: (a.size.width as f64 / scale).round() as u32,
            height: (a.size.height as f64 / scale).round() as u32,
        })
        .collect::<Vec<_>>();
    let mut s = lock(hub);
    s.origin = (left, top);
    s.scale = scale;
    if logical != s.view.areas {
        s.view.areas = logical;
        s.update(app, true);
    }
}

pub fn setup(app: &AppHandle) {
    let lab = sandbox();
    let path = if offscreen() {
        // Isolated smoke tests can restart with the same private WebView profile.
        std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
            .map(PathBuf::from)
            .filter(|d| d.is_absolute() && d.is_dir())
            .map(|d| d.join("smoke-preferences.json"))
    } else if lab {
        None
    } else {
        app.path().app_config_dir().ok().and_then(|d| {
            fs::create_dir_all(&d).ok()?;
            Some(d.join("preferences.json"))
        })
    };
    let options = path
        .as_ref()
        .and_then(|p| fs::read(p).ok())
        .and_then(|data| serde_json::from_slice::<Options>(&data).ok())
        .unwrap_or_default()
        .validate();
    let book = programs::Book::read(
        path.as_ref()
            .map(|p| p.with_file_name("programs.json"))
            .as_deref(),
    );
    let runtime = programs::Runtime::default();
    let roster = Roster::default();
    let programs = runtime.describe(&book, &roster);
    let hub = Hub(Arc::new(Mutex::new(Inner {
        roster,
        book,
        runtime,
        candidates: Default::default(),
        path,
        hit: None,
        stages: Vec::new(),
        interlude: None,
        ready: false,
        splash_until: 0,
        epoch: Instant::now(),
        origin: (0, 0),
        scale: 1.,
        view: View {
            options,
            desktop: Desktop::default(),
            programs,
            session_revision: 0,
            areas: Vec::new(),
            available: PROVIDERS
                .into_iter()
                .filter(|p| native::installed(*p))
                .collect(),
            opened: Vec::new(),
            backgrounds: Vec::new(),
            backdrop_state: "off".into(),
            overlay_error: false,
            startup_error: None,
            sandbox: lab,
            revision: 0,
        },
    })));
    app.manage(hub.clone());
    if starts_hidden() {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.hide();
        }
    }
    let cursor_app = app.clone();
    let cursor_hub = hub.clone();
    thread::spawn(move || cursor_loop(cursor_app, cursor_hub));
    let monitor_app = app.clone();
    let monitor_hub = hub.clone();
    thread::spawn(move || monitor(monitor_app, monitor_hub));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let m = app
            .get_webview_window("main")
            .and_then(|w| w.primary_monitor().ok().flatten());
        let (x, y, width, height) = if let Some(m) = m {
            let area = m.work_area();
            let scale = m.scale_factor();
            (
                area.position.x as f64 / scale,
                area.position.y as f64 / scale,
                area.size.width as f64 / scale,
                area.size.height as f64 / scale,
            )
        } else {
            (0., 0., 1280., 720.)
        };
        let error = open_pet_overlay_window(app.clone(), x, y, width, height, Some(true))
            .await
            .is_err();
        resize_overlay(&app, &hub);
        if error {
            let mut s = lock(&hub);
            s.view.overlay_error = true;
            s.update(&app, true);
        }
    });
}
