//! A live pet belongs to a launch, a native window or a protocol session.
//! Changing the path or title of the session must never change pet identity.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Codex,
    Antigravity,
    Deepseek,
}

impl Provider {
    pub fn key(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Antigravity => "antigravity",
            Self::Deepseek => "deepseek",
        }
    }
}

pub const PROVIDERS: [Provider; 3] = [Provider::Codex, Provider::Antigravity, Provider::Deepseek];

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    #[default]
    Idle,
    Thinking,
    Tool,
    Waiting,
    Done,
    Failed,
    Interrupted,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Signal {
    pub provider: Provider,
    pub session: String,
    pub phase: Phase,
    pub end: bool,
    pub terminal: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Target {
    pub provider: Provider,
    pub hwnd: isize,
    pub pid: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Launch,
    Window,
    Session,
    Preview,
    Guest,
    Application,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Resident {
    pub id: String,
    // The signal source never changes when the user picks another costume.
    pub provider: Option<Provider>,
    pub role: Option<Provider>,
    pub application: Option<String>,
    pub hidden: bool,
    pub number: u32,
    pub kind: Kind,
    pub phase: Phase,
    pub pack: Option<String>,
    pub name: Option<String>,
    #[serde(rename = "focusable", serialize_with = "has_window")]
    target: Option<Target>,
    #[serde(skip)]
    session: Option<String>,
    #[serde(skip)]
    terminal: bool,
    #[serde(skip)]
    pub(super) last: u64,
    #[serde(skip)]
    missing: Option<u64>,
}

impl Resident {
    pub fn ordinary(id: String, program: String, number: u32, role: Provider) -> Self {
        Self {
            id,
            application: Some(program),
            number,
            provider: None,
            kind: Kind::Application,
            role: Some(role),
            hidden: false,
            phase: Phase::Idle,
            pack: None,
            name: None,
            target: None,
            session: None,
            terminal: false,
            last: 0,
            missing: None,
        }
    }
    pub fn group(&self) -> &str {
        self.role
            .map(|p| p.key())
            .or(self.pack.as_deref())
            .unwrap_or("guest")
    }
    pub fn focusable(&self) -> bool {
        self.kind == Kind::Application || (self.target.is_some() && self.missing.is_none())
    }
}

fn has_window<S: serde::Serializer>(
    target: &Option<Target>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.serialize_bool(target.is_some())
}

#[derive(Default)]
pub struct Roster {
    pub pets: Vec<Resident>,
    pub applications: Vec<Resident>,
    pub splashes: Vec<Provider>,
    pub windows: Vec<Target>,
    seq: u64,
    pub version: u64,
    next_number: HashMap<Option<Provider>, u32>,
    live: HashMap<Provider, usize>,
    sessions: HashMap<(Provider, String), usize>,
    vacancies: HashMap<Target, usize>,
    launches: HashMap<Provider, usize>,
    ignored_windows: HashSet<Target>,
    ignored_sessions: HashMap<(Provider, String), u64>,
}

impl Roster {
    fn add(&mut self, provider: Option<Provider>, kind: Kind, at: u64) -> &mut Resident {
        self.seq += 1;
        self.version += 1;
        if let Some(k) = provider.filter(|_| kind != Kind::Preview) {
            *self.live.entry(k).or_default() += 1;
        }
        let number = self.next_number.entry(provider).or_default();
        *number += 1;
        let number = *number;
        self.pets.push(Resident {
            id: format!("resident-{}", self.seq),
            number,
            provider,
            role: provider,
            application: None,
            hidden: false,
            kind,
            phase: Phase::Idle,
            last: at,
            terminal: false,
            target: None,
            missing: None,
            session: None,
            pack: None,
            name: None,
        });
        self.pets.last_mut().unwrap()
    }

    // Only removals have to repair indices. A burst of new sessions must
    // never walk the existing roster for each incoming event.
    fn index(&mut self, i: usize) {
        let p = &self.pets[i];
        match (p.kind, p.provider, p.target, p.session.as_ref()) {
            (Kind::Session, Some(k), _, Some(id)) => {
                self.sessions.insert((k, id.clone()), i);
            }
            (Kind::Window, _, Some(t), _) => {
                self.vacancies.insert(t, i);
            }
            (Kind::Launch, Some(k), _, _) => {
                self.launches.insert(k, i);
            }
            _ => {}
        }
    }

    pub fn retain(&mut self, keep: impl FnMut(&Resident) -> bool) {
        let before = self.pets.len();
        self.pets.retain(keep);
        if before == self.pets.len() {
            return;
        }
        self.version += 1;
        self.sessions.clear();
        self.live.clear();
        for p in &self.pets {
            if let Some(k) = p.provider.filter(|_| p.kind != Kind::Preview) {
                *self.live.entry(k).or_default() += 1;
            }
        }
        self.vacancies.clear();
        self.launches.clear();
        if self.pets.is_empty() {
            self.next_number.clear();
        }
        for i in 0..self.pets.len() {
            self.index(i);
        }
    }

    fn remove(&mut self, i: usize) -> Resident {
        let pet = self.pets.swap_remove(i);
        if let Some(provider) = pet.provider {
            if pet.kind != Kind::Preview {
                if let Some(n) = self.live.get_mut(&provider) {
                    *n = n.saturating_sub(1);
                }
            }
            if let Some(s) = &pet.session {
                self.sessions.remove(&(provider, s.clone()));
            }
            if let Some(t) = pet.target {
                self.vacancies.remove(&t);
            }
            if pet.kind == Kind::Launch {
                self.launches.remove(&provider);
            }
        }
        if i < self.pets.len() {
            self.index(i);
        }
        if self.pets.is_empty() {
            self.next_number.clear();
        }
        self.version += 1;
        pet
    }
    fn opening(&mut self, provider: Provider) {
        if !self.splashes.contains(&provider) {
            self.splashes.push(provider);
        }
    }

    pub fn preview(&mut self, provider: Provider, at: u64) -> String {
        self.add(Some(provider), Kind::Preview, at).id.clone()
    }

    pub fn guest(&mut self, pack: String, name: String, at: u64) {
        let pet = self.add(None, Kind::Guest, at);
        pet.pack = Some(pack);
        pet.name = Some(name);
    }

    pub fn launch(&mut self, provider: Provider, at: u64) {
        if self.launches.contains_key(&provider) {
            return;
        }
        self.opening(provider);
        self.add(Some(provider), Kind::Launch, at);
        self.index(self.pets.len() - 1);
    }

    pub fn focus_target(&self, id: &str) -> Option<Target> {
        let pet = self.pets.iter().find(|p| p.id == id)?;
        pet.target.filter(|w| self.windows.contains(w))
    }

    pub fn dismiss(&mut self, id: &str, at: u64) {
        let Some(index) = self.pets.iter().position(|p| p.id == id) else {
            return;
        };
        let pet = self.remove(index);
        if let Some(win) = pet.target {
            if !self.pets.iter().any(|p| p.target == Some(win)) {
                self.ignored_windows.insert(win);
            }
        }
        if let (Some(provider), Some(session)) = (pet.provider, pet.session) {
            self.ignored_sessions.insert((provider, session), at);
        }
    }

    pub fn forget_sessions(&mut self) {
        self.retain(|p| matches!(p.kind, Kind::Guest | Kind::Preview | Kind::Window));
        self.rescan();
    }

    pub fn rescan(&mut self) {
        self.ignored_windows.clear();
        self.ignored_sessions.clear();
    }

    /// A native launch can race the first log record in either order. Take
    /// over the provisional pet without resetting its position or activity.
    pub fn sync(&mut self, targets: Vec<Target>, foreground: isize, at: u64, initial: bool) {
        self.ignored_windows.retain(|t| targets.contains(t));
        self.ignored_sessions
            .retain(|_, last| at.saturating_sub(*last) < 86_400_000);
        for pet in &mut self.pets {
            if let Some(t) = pet.target {
                if targets.contains(&t) {
                    pet.missing = None;
                } else {
                    pet.missing.get_or_insert(at);
                }
            }
            let age = at.saturating_sub(pet.last);
            if (matches!(pet.phase, Phase::Done | Phase::Interrupted) && age >= 18_000)
                || (matches!(pet.phase, Phase::Thinking | Phase::Tool) && age >= 600_000)
            {
                pet.phase = Phase::Idle;
                self.version += 1;
            }
        }
        // Skip transient hide, minimize-to-tray and window reconstruction.
        self.retain(|p| {
            if p.missing.is_some_and(|m| at.saturating_sub(m) >= 3_500) {
                return false;
            }
            let age = at.saturating_sub(p.last);
            match p.kind {
                Kind::Launch => age < 20_000,
                Kind::Session if p.target.is_none() => age < 1_800_000,
                Kind::Session if age > 1_800_000 && p.phase == Phase::Idle => false,
                _ => true,
            }
        });
        for target in &targets {
            if self.ignored_windows.contains(target)
                || self.pets.iter().any(|p| p.target == Some(*target))
            {
                continue;
            }
            let provider = target.provider;
            let first = self.pets.iter().position(|p| {
                p.provider == Some(provider)
                    && (p.kind == Kind::Launch
                        || (p.kind == Kind::Session
                            && !p.terminal
                            && p.target.is_none()
                            && at.saturating_sub(p.last) < 20_000)
                        || (p.missing.is_some() && p.target.is_some_and(|w| w.pid == target.pid)))
            });
            if let Some(i) = first {
                let pet = &mut self.pets[i];
                if let Some(old) = pet.target {
                    self.vacancies.remove(&old);
                }
                self.launches.remove(&provider);
                self.version += 1;
                pet.target = Some(*target);
                pet.missing = None;
                pet.kind = if pet.session.is_some() {
                    Kind::Session
                } else {
                    Kind::Window
                };
                self.index(i);
            } else {
                self.add(Some(provider), Kind::Window, at).target = Some(*target);
                self.index(self.pets.len() - 1);
                if !initial && !self.windows.contains(target) {
                    self.opening(provider);
                }
            }
        }
        self.windows = targets;
        if let Some(i) = self.windows.iter().position(|t| t.hwnd == foreground) {
            self.windows.swap(0, i);
        }
    }

    pub fn signal(&mut self, event: Signal, at: u64) {
        let Signal {
            provider,
            session,
            phase,
            end,
            terminal,
        } = event;
        if session.trim().is_empty() || session.len() > 512 {
            return;
        }
        let key = (provider, session.clone());
        if end {
            self.ignored_sessions.remove(&key);
        }
        if self.ignored_sessions.contains_key(&key) {
            return;
        }
        let matching = self.sessions.get(&key).copied();
        if end {
            if let Some(i) = matching {
                self.remove(i);
            }
            return;
        }
        if let Some(i) = matching {
            let pet = &mut self.pets[i];
            if pet.phase != phase {
                self.version += 1;
            }
            pet.phase = phase;
            pet.last = at;
            return;
        }
        let open = if terminal {
            None
        } else {
            self.launches.remove(&provider).or_else(|| {
                self.windows
                    .iter()
                    .filter(|w| w.provider == provider)
                    .find_map(|w| self.vacancies.remove(w))
            })
        };
        let target = self
            .windows
            .iter()
            .find(|w| w.provider == provider)
            .copied()
            .filter(|_| !terminal);
        let index = match open {
            Some(i) => {
                self.version += 1;
                i
            }
            None => {
                // A storm of log files isn't a storm of application launches.
                // Once the provider is present, rely on real window events.
                if (terminal || target.is_none())
                    && self.live.get(&provider).copied().unwrap_or(0) == 0
                {
                    self.opening(provider);
                }
                let pet = self.add(Some(provider), Kind::Session, at);
                pet.target = target;
                self.pets.len() - 1
            }
        };
        self.sessions.insert(key, index);
        let pet = &mut self.pets[index];
        pet.session = Some(session);
        pet.terminal = terminal;
        pet.kind = Kind::Session;
        pet.phase = phase;
        pet.last = at;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Provider::*;

    fn target(provider: Provider, hwnd: isize) -> Target {
        Target {
            provider,
            hwnd,
            pid: 42,
        }
    }
    fn msg(provider: Provider, session: &str, phase: Phase) -> Signal {
        Signal {
            provider,
            session: session.into(),
            phase,
            end: false,
            terminal: false,
        }
    }

    #[test]
    fn a_terminal_does_not_steal_a_pending_graphical_launch() {
        let mut r = Roster::default();
        r.launch(Codex, 12);
        let mut event = msg(Codex, "terminal-a", Phase::Thinking);
        event.terminal = true;
        r.signal(event, 14);
        r.sync(vec![target(Codex, 11)], 11, 200, false);
        assert_eq!(r.pets.len(), 2);
        assert_eq!(r.pets[0].kind, Kind::Window);
        let json = serde_json::to_value(&r.pets).unwrap();
        assert_eq!(json[0]["focusable"], true);
        assert_eq!(json[1]["focusable"], false);
        assert!(!json.to_string().contains("terminal-a"));
        assert!(!json.to_string().contains("hwnd"));
    }

    #[test]
    fn same_process_two_windows_three_conversations_and_same_session_id_in_other_harness() {
        let mut r = Roster::default();
        let wins = vec![target(Codex, 1), target(Codex, 2), target(Deepseek, 3)];
        r.sync(wins.clone(), 2, 0, true);
        r.signal(msg(Codex, "a", Phase::Thinking), 100);
        r.signal(msg(Codex, "b", Phase::Tool), 110);
        r.signal(msg(Codex, "c", Phase::Waiting), 120);
        r.signal(msg(Deepseek, "a", Phase::Failed), 125);
        r.signal(msg(Codex, "a", Phase::Done), 130);
        r.sync(wins, 1, 200, false);
        assert_eq!(r.pets.len(), 4);
        assert_eq!(
            r.pets.iter().map(|p| p.phase).collect::<Vec<_>>(),
            vec![Phase::Tool, Phase::Done, Phase::Failed, Phase::Waiting]
        );
        assert_eq!(r.pets[1].target.unwrap().hwnd, 2);
        assert!(r.splashes.is_empty());
        let wire = serde_json::to_string(&r.pets).unwrap();
        assert!(!wire.contains("\"session\":"));
        assert!(!wire.contains("hwnd"));
    }

    #[test]
    fn pending_launch_window_and_log_coalesce_in_both_orders() {
        for log_first in [true, false] {
            let mut r = Roster::default();
            r.launch(Antigravity, 0);
            let id = r.pets[0].id.clone();
            let win = target(Antigravity, 42);
            let m = msg(Antigravity, "a", Phase::Tool);
            if log_first {
                r.signal(m.clone(), 2);
            }
            r.sync(vec![win], 42, 3, false);
            if !log_first {
                r.signal(m, 4);
            }
            assert_eq!(r.pets.len(), 1);
            assert_eq!(r.pets[0].id, id);
            assert_eq!(r.pets[0].phase, Phase::Tool);
            assert_eq!(r.splashes, vec![Antigravity]);
            r.sync(vec![], 0, 20, false);
            r.sync(vec![win], 0, 40, false);
            assert_eq!(r.pets[0].id, id);
            r.sync(vec![], 0, 60, false);
            r.sync(vec![], 0, 4000, false);
            assert!(r.pets.is_empty());
        }
    }

    #[test]
    fn dismiss_survives_updates_and_rescan_restores_window() {
        let mut r = Roster::default();
        let win = target(Deepseek, 3);
        r.sync(vec![win], 0, 0, false);
        r.signal(msg(Deepseek, "a", Phase::Waiting), 1);
        r.dismiss("resident-1", 2);
        r.sync(vec![win], 0, 3, false);
        r.signal(msg(Deepseek, "a", Phase::Done), 4);
        assert!(r.pets.is_empty());
        r.rescan();
        r.sync(vec![win], 0, 5, false);
        assert_eq!(r.pets.len(), 1);
        assert_eq!(r.splashes.len(), 1);
    }
}
