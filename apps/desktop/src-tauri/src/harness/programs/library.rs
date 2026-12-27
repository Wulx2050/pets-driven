//! A persisted program identity owns three independent appearance choices.
//! A path is accepted only from a native picker or a discovered window.
//! Neither app titles nor private document paths are used as identities.
use super::super::{
    native, packs,
    roster::{Provider, PROVIDERS},
};
use super::media;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Eq, PartialEq)]
pub struct Layer {
    pub enabled: bool,
    pub role: Provider,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Position {
    #[default]
    Auto,
    Left,
    Center,
    Right,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Design {
    pub opening: Layer,
    pub background: Layer,
    pub pet: Layer,
    #[serde(default)]
    pub compact: bool,
    #[serde(default)]
    pub chat_only: bool,
    #[serde(default)]
    pub position: Position,
    #[serde(default)]
    pub opacity: Option<u32>,
    #[serde(default)]
    pub guest: Option<String>,
    #[serde(default)]
    pub zoom: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opening_media: Option<media::Choice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_media: Option<media::Choice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opening_seconds: Option<u8>,
}

impl Design {
    pub fn new(role: Provider, compact: bool) -> Self {
        let layer = Layer {
            role,
            enabled: true,
        };
        Self {
            opening: layer,
            background: layer,
            pet: layer,
            compact,
            chat_only: false,
            opacity: None,
            position: Position::Auto,
            guest: None,
            zoom: None,
            opening_media: None,
            background_media: None,
            opening_seconds: None,
        }
    }
    fn validate(&mut self, builtin: bool) {
        self.opacity = self
            .opacity
            .map(|v| v.clamp(5, if builtin { 90 } else { 65 }));
        self.zoom = self.zoom.map(|v| v.clamp(55, 135));
        self.opening_seconds = self
            .opening_media
            .as_ref()
            .and(self.opening_seconds)
            .map(|v| v.clamp(2, 15));
    }
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub exe: Option<String>,
    pub design: Design,
    // A saved link identifies this registration even after rename or restyling.
    // A removed profile can never redirect its link to a different application.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<String>,
    #[serde(skip)]
    pub guest_name: Option<String>,
}

impl Profile {
    pub fn builtin(&self) -> Option<Provider> {
        PROVIDERS.into_iter().find(|p| p.key() == self.id)
    }
    pub fn pet_pack(&self) -> Option<(&str, &str)> {
        self.design.guest.as_deref().zip(self.guest_name.as_deref())
    }
    fn resolve(&mut self) {
        self.design.validate(self.builtin().is_some());
        self.guest_name = self
            .design
            .guest
            .as_deref()
            .and_then(|key| packs::resolve(key).ok())
            .map(|(p, _)| p.name);
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Book {
    pub profiles: Vec<Profile>,
    #[serde(default)]
    pub(super) media: media::Files,
    counter: u64,
    // Rebuild this index only when the user's library changes, never in the
    // polling loop for each combination of running window and saved profile.
    #[serde(skip)]
    by_path: HashMap<String, usize>,
}
impl Default for Book {
    fn default() -> Self {
        Self {
            profiles: PROVIDERS
                .into_iter()
                .zip(["Codex", "Antigravity", "DeepSeek Harness"])
                .map(|(role, name)| Profile {
                    id: role.key().to_string(),
                    name: name.into(),
                    exe: None,
                    // Only new built-in themes opt into the vivid scene.
                    // Existing per-app values, including inheritance, survive.
                    design: Design {
                        opacity: Some(78),
                        ..Design::new(role, false)
                    },
                    guest_name: None,
                    shortcut: None,
                })
                .collect(),
            counter: 0,
            media: Default::default(),
            by_path: HashMap::new(),
        }
    }
}

pub fn normalized(path: &str) -> String {
    path.strip_prefix(r"\\?\")
        .unwrap_or(path)
        .replace('/', r"\")
        .to_lowercase()
}
pub fn allowed(path: &str) -> bool {
    let key = normalized(path);
    let file = key.rsplit('\\').next().unwrap_or("");
    // Avoid binding the desktop, UAC or a shared host for unrelated programs.
    key.as_bytes().get(1..3) == Some(b":\\")
        && key.as_bytes()[0].is_ascii_alphabetic()
        && !key[3..].contains(['\0', ':', '"', '\r', '\n'])
        && !key.split('\\').any(|s| s == ".." || s == ".")
        && file.ends_with(".exe")
        && file.len() > 4
        && !matches!(
            file,
            "applicationframehost.exe"
                | "shellexperiencehost.exe"
                | "searchhost.exe"
                | "startmenuexperiencehost.exe"
                | "lockapp.exe"
                | "textinputhost.exe"
                | "widgets.exe"
                | "consent.exe"
                | "winlogon.exe"
                | "dwm.exe"
                | "sihost.exe"
                | "harnessbackdrop.exe"
                | "pets-driven.exe"
                | "桌宠共居.exe"
        )
}

pub fn suggested_name(path: &str) -> String {
    let file = path.rsplit(['\\', '/']).next().unwrap_or("");
    file.get(..file.len().saturating_sub(4))
        .unwrap_or("")
        .chars()
        .take(56)
        .collect()
}
pub fn label(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() || name.chars().count() > 56 || name.chars().any(char::is_control) {
        return Err("应用名称请填写 1 到 56 个字符".into());
    }
    Ok(name.into())
}
impl Book {
    pub fn read(path: Option<&Path>) -> Self {
        let mut out = Self::default();
        let Some(saved) = path
            .and_then(|p| fs::read(p).ok())
            .and_then(|s| serde_json::from_slice::<Self>(&s).ok())
        else {
            return out;
        };
        out.counter = saved.counter;
        out.media = saved.media;
        let mut paths = HashSet::new();
        for mut p in saved.profiles {
            p.resolve();
            if let Some(k) = p.builtin() {
                out.profiles
                    .iter_mut()
                    .find(|s| s.id == k.key())
                    .unwrap()
                    .design = p.design;
                out.profiles
                    .iter_mut()
                    .find(|s| s.id == k.key())
                    .unwrap()
                    .guest_name = p.guest_name;
                continue;
            }
            let Some(path) = p.exe.as_deref() else {
                continue;
            };
            let Some(n) =
                p.id.strip_prefix("app-")
                    .and_then(|n| n.parse::<u64>().ok())
            else {
                continue;
            };
            if label(&p.name).is_err()
                || !allowed(path)
                || native::classify(path).is_some()
                || !paths.insert(normalized(path))
                || out.get(&p.id).is_some()
            {
                continue;
            }
            out.counter = out.counter.max(n);
            out.by_path.insert(normalized(path), out.profiles.len());
            out.profiles.push(p);
        }
        out
    }
    pub fn save(&self, path: Option<&Path>) -> Result<(), String> {
        if let Some(path) = path {
            let data = serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?;
            let tmp = path.with_extension("writing");
            fs::write(&tmp, data)
                .and_then(|_| fs::rename(&tmp, path))
                .map_err(|_| "无法保存应用装扮，请检查设置目录")?;
        }
        Ok(())
    }
    pub fn get(&self, id: &str) -> Option<&Profile> {
        self.profiles.iter().find(|p| p.id == id)
    }
    pub fn harness(&self, k: Provider) -> &Profile {
        self.get(k.key()).expect("default profiles")
    }
    pub fn find(&self, path: &str) -> Option<&Profile> {
        if let Some(p) = native::classify(path) {
            return Some(self.harness(p));
        }
        self.by_path
            .get(&normalized(path))
            .and_then(|&index| self.profiles.get(index))
    }
    pub fn register(&mut self, exe: &str, name: &str, design: Design) -> Result<String, String> {
        if !allowed(exe) {
            return Err("请选择本机的桌面应用程序".into());
        }
        if self.find(exe).is_some() {
            return Err("这个程序已经在应用列表里了".into());
        }
        self.counter = self.counter.checked_add(1).ok_or("无法添加应用")?;
        let id = format!("app-{}", self.counter);
        let mut profile = Profile {
            id: id.clone(),
            name: label(name)?,
            exe: Some(exe.into()),
            design,
            guest_name: None,
            shortcut: None,
        };
        profile.resolve();
        if profile.design.guest.is_some() && profile.guest_name.is_none() {
            return Err("没有找到所选宠物".into());
        }
        self.by_path.insert(normalized(exe), self.profiles.len());
        self.profiles.push(profile);
        Ok(id)
    }
    pub fn change(&mut self, id: &str, name: &str, design: Design) -> Result<(), String> {
        let p = self
            .profiles
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or("找不到这个应用")?;
        if p.exe.is_some() {
            p.name = label(name)?;
        }
        let same_pack = p.design.guest == design.guest;
        p.design = design;
        p.resolve();
        if p.design.guest.is_some() && p.guest_name.is_none() && !same_pack {
            return Err("没有找到所选宠物".into());
        }
        Ok(())
    }
    pub fn remove(&mut self, id: &str) -> Result<(), String> {
        let at = self
            .profiles
            .iter()
            .position(|p| p.id == id && p.exe.is_some())
            .ok_or("内置应用可用开关停用")?;
        self.profiles.remove(at);
        self.by_path.retain(|_, index| {
            if *index == at {
                return false;
            }
            if *index > at {
                *index -= 1;
            }
            true
        });
        Ok(())
    }
}

// Tickets are local, short-lived handles. A webview can choose only an entry
// that the native host has actually enumerated or received from the picker.
#[derive(Default)]
pub struct Candidates {
    paths: BTreeMap<u64, PathBuf>,
    next: u64,
}
#[derive(Clone, Serialize)]
pub struct Candidate {
    ticket: u64,
    pub name: String,
    pub path: String,
    pub windows: u32,
    pub existing: Option<String>,
}
impl Candidates {
    pub fn issue(&mut self, path: String, windows: u32, book: &Book) -> Candidate {
        self.next += 1;
        self.paths.insert(self.next, PathBuf::from(&path));
        let existing = book.find(&path).map(|p| p.id.clone());
        let name = suggested_name(&path);
        Candidate {
            ticket: self.next,
            name,
            path,
            windows,
            existing,
        }
    }
    pub fn take(&mut self, ticket: u64) -> Result<String, String> {
        self.paths
            .get(&ticket)
            .and_then(|p| p.to_str())
            .map(str::to_owned)
            .ok_or_else(|| "请重新选择程序".into())
    }
    pub fn clear(&mut self) {
        self.paths.clear();
    }
}
