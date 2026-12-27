//! Split native window lifetimes from conversation lifetimes. The former
//! require no harness, log access, file watchers or synthetic agent events.
use super::super::{
    roster::{Kind, Provider, Resident, Roster, Target},
    Options,
};
use super::library::{Book, Design, Profile};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone)]
pub struct Window {
    pub hwnd: isize,
    pub pid: u32,
    pub provider: Option<Provider>,
    pub path: String,
    pub bounds: Option<[i32; 4]>,
}
impl Window {
    pub fn harness(&self) -> Option<Target> {
        Some(Target {
            hwnd: self.hwnd,
            pid: self.pid,
            provider: self.provider?,
        })
    }
}
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProgramView {
    pub id: String,
    pub name: String,
    pub builtin: Option<Provider>,
    pub design: Design,
    pub windows: usize,
    pub live: usize,
    pub attached: usize,
    pub pending: bool,
    pub guest_missing: bool,
    pub media_fallback: bool,
}
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "PascalCase")]
pub struct Canvas {
    pub app: u8,
    pub portrait: u8,
    pub handle: i64,
    pub process: u32,
    pub image: Option<String>,
    pub source: String,
    pub position: super::library::Position,
    pub opacity: u32,
    pub zoom: u32,
    pub themed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media: Option<super::media::BackdropMedia>,
}
fn code(p: Provider) -> u8 {
    match p {
        Provider::Codex => 0,
        Provider::Antigravity => 1,
        Provider::Deepseek => 2,
    }
}

#[derive(Clone)]
struct Instance {
    window: Window,
    profile: String,
    index: u32,
    key: String,
    seen: u64,
    dismissed: bool,
}
#[derive(Default)]
pub struct Runtime {
    live: Vec<Instance>,
    sequence: u64,
    numbers: HashMap<String, u32>,
    launches: HashMap<String, u64>,
    presented: HashMap<String, u64>,
    pub openings: Vec<String>,
    attached: Vec<String>,
    media_fallbacks: Vec<String>,
    changed: bool,
}
impl Runtime {
    pub fn attach(&mut self, active: Vec<String>, fallbacks: &[String]) -> bool {
        if self.attached == active && self.media_fallbacks == fallbacks {
            return false;
        }
        self.attached = active;
        self.media_fallbacks = fallbacks.to_vec();
        true
    }
    pub fn take_changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }
    #[cfg(test)]
    pub fn window_count(&self) -> usize {
        self.live.len()
    }
    pub fn current(&self, id: &str) -> Option<&Window> {
        self.live
            .iter()
            .filter(|x| x.profile == id)
            .max_by_key(|x| x.seen)
            .map(|x| &x.window)
    }
    pub fn window(&self, key: &str) -> Option<&Window> {
        self.live.iter().find(|x| x.key == key).map(|x| &x.window)
    }
    pub fn dismiss(&mut self, key: &str) -> bool {
        if let Some(x) = self.live.iter_mut().find(|x| x.key == key) {
            x.dismissed = true;
            return true;
        }
        false
    }
    pub fn rescan(&mut self) {
        for x in &mut self.live {
            x.dismissed = false;
        }
    }
    pub fn launched(&mut self, id: &str, now: u64) {
        self.launches.insert(id.to_owned(), now);
        self.request(id, now);
    }
    fn request(&mut self, id: &str, now: u64) {
        if self
            .presented
            .get(id)
            .is_some_and(|last| now.saturating_sub(*last) < 3500)
        {
            return;
        }
        self.presented.insert(id.to_owned(), now);
        if !self.openings.iter().any(|x| x == id) {
            self.openings.push(id.into());
        }
    }

    fn track(&mut self, source: &str, w: &Window, now: u64) {
        self.sequence += 1;
        let n = self.numbers.entry(source.to_owned()).or_default();
        *n = n.saturating_add(1);
        self.live.push(Instance {
            window: w.clone(),
            profile: source.to_owned(),
            index: *n,
            key: format!("application-{}", self.sequence),
            seen: now,
            dismissed: false,
        });
    }
    // Only the windows already present at registration should attach silently.
    // A later launch, even in this same polling interval, still gets its opening.
    pub fn adopt(&mut self, windows: &[Window], book: &Book, id: &str, now: u64) {
        for w in windows {
            if w.provider.is_none() && book.find(&w.path).is_some_and(|p| p.id == id) {
                self.track(id, w, now);
            }
        }
    }
    pub fn sync(
        &mut self,
        windows: &[Window],
        book: &Book,
        options: &Options,
        now: u64,
        initial: bool,
    ) -> Vec<Canvas> {
        // Discovery is front to back. Never allocate a graphics capture and
        // swap chain per hidden tab or per session. A foreground change moves
        // the visible document into the rendering budget on the next poll.
        const MAX_SURFACES: usize = 6;
        const MAX_PIXELS: u64 = 16_600_000;
        let mut pixels = 0;
        let mut output = Vec::new();
        let count = self.live.len();
        let sequence = self.sequence;
        let pending = self.launches.len();
        self.launches
            .retain(|_, when| now.saturating_sub(*when) < 20_000);
        self.presented
            .retain(|_, when| now.saturating_sub(*when) < 5000);
        let mut running = HashSet::new();
        let existing = self
            .live
            .iter()
            .enumerate()
            .map(|(i, a)| ((a.window.hwnd, a.window.pid), i))
            .collect::<HashMap<_, _>>();
        for w in windows {
            let Some(profile) = book.find(&w.path) else {
                continue;
            };
            let source = &profile.id;
            if w.provider.is_some_and(|p| options.disabled.contains(&p)) {
                continue;
            }
            running.insert((w.hwnd, w.pid, source.as_str()));
            let style = &profile.design;
            if let Some([_, _, width, height]) = w
                .bounds
                .filter(|_| options.background && style.background.enabled)
            {
                let cost = width.max(1) as u64 * height.max(1) as u64;
                if output.len() < MAX_SURFACES && (output.is_empty() || pixels + cost <= MAX_PIXELS)
                {
                    pixels += cost;
                    output.push(Canvas {
                        handle: w.hwnd as i64,
                        process: w.pid,
                        app: w.provider.map(code).unwrap_or(3),
                        portrait: code(style.background.role),
                        image: profile.exe.clone(),
                        source: source.clone(),
                        position: style.position,
                        zoom: style.zoom.unwrap_or(100),
                        opacity: style.opacity.unwrap_or(options.opacity),
                        themed: w.provider.is_some() && !style.chat_only,
                        media: style.background_media.as_ref().and_then(|choice| {
                            book.media.background(
                                choice,
                                options.motion && !options.quiet,
                                options.fps,
                            )
                        }),
                    });
                }
            }
            if w.provider.is_some() {
                continue;
            }
            if let Some(slot) = existing
                .get(&(w.hwnd, w.pid))
                .and_then(|&i| self.live.get_mut(i))
                .filter(|x| x.profile == *source)
            {
                slot.window = w.clone();
                slot.seen = now;
                continue;
            }
            let manual = self.launches.remove(source).is_some();
            if !manual && !initial && style.opening.enabled && w.bounds.is_some() {
                self.request(source, now);
            }
            self.track(source, w, now);
        }
        self.live.retain(|x| {
            book.get(&x.profile).is_some()
                && (running.contains(&(x.window.hwnd, x.window.pid, x.profile.as_str()))
                    || now.saturating_sub(x.seen) < 1200)
        });
        self.numbers
            .retain(|k, _| self.live.iter().any(|x| x.profile == *k));
        self.openings.retain(|id| book.get(id).is_some());
        self.changed |=
            self.sequence != sequence || self.live.len() != count || self.launches.len() != pending;
        output
    }

    pub fn project(&self, book: &Book, roster: &mut Roster) {
        let mut ordinary = Vec::new();
        for x in self.live.iter().filter(|x| !x.dismissed) {
            let Some(p) = book.get(&x.profile) else {
                continue;
            };
            if !p.design.pet.enabled {
                continue;
            }
            let mut row =
                Resident::ordinary(x.key.clone(), x.profile.clone(), x.index, p.design.pet.role);
            dress(p, &mut row);
            ordinary.push(row);
        }
        if roster.applications != ordinary {
            roster.applications = ordinary;
            roster.version += 1;
        }
    }
    pub fn describe(&self, book: &Book, roster: &Roster) -> Vec<ProgramView> {
        // Count the original source even when its displayed companion differs.
        let mut counts = HashMap::<Provider, usize>::new();
        let mut pending = HashSet::new();
        for p in &roster.pets {
            if let Some(k) = p.provider.filter(|_| p.kind != Kind::Preview) {
                *counts.entry(k).or_default() += 1;
                if p.kind == Kind::Launch {
                    pending.insert(k);
                }
            }
        }
        book.profiles
            .iter()
            .map(|p| {
                let k = p.builtin();
                let windows = if let Some(origin) = k {
                    roster
                        .windows
                        .iter()
                        .filter(|w| w.provider == origin)
                        .count()
                } else {
                    self.live.iter().filter(|x| x.profile == p.id).count()
                };
                ProgramView {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    builtin: k,
                    design: p.design.clone(),
                    windows,
                    live: if let Some(k) = k {
                        counts.get(&k).copied().unwrap_or(0)
                    } else {
                        windows
                    },
                    pending: k.is_some_and(|s| pending.contains(&s))
                        || self.launches.contains_key(&p.id),
                    attached: self.attached.iter().filter(|id| **id == p.id).count(),
                    guest_missing: p.design.guest.is_some() && p.guest_name.is_none(),
                    media_fallback: self.media_fallbacks.contains(&p.id),
                }
            })
            .collect()
    }
}

fn dress(profile: &Profile, p: &mut Resident) {
    let layer = profile.design.pet;
    p.hidden = !layer.enabled;
    if let Some((key, name)) = profile.pet_pack() {
        p.role = None;
        if p.pack.as_deref() != Some(key) {
            p.pack = Some(key.into());
        }
        if p.name.as_deref() != Some(name) {
            p.name = Some(name.into());
        }
    } else {
        p.pack = None;
        p.name = None;
        p.role = Some(layer.role);
    }
}

pub fn assign(book: &Book, roster: &mut Roster) {
    for pet in &mut roster.pets {
        if let Some(k) = pet.provider.filter(|_| pet.kind != Kind::Preview) {
            dress(book.harness(k), pet);
        }
    }
}
