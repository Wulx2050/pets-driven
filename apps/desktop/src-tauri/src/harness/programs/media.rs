//! Keep media paths inside the native catalog. The public roster, pet events
//! and shortcuts carry only stable, opaque handles. A picker never persists
//! a path until a design using that handle has actually been saved.
use super::{lock, main_only, offscreen, Book, Hub, PET_OVERLAY_LABEL};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, VecDeque},
    fs::File,
    io::Read,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const FORMATS: &[&str] = &[
    "jpg", "jpeg", "png", "bmp", "gif", "webp", "mp4", "m4v", "webm",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Fit {
    Cover,
    Contain,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Choice {
    pub key: String,
    pub fit: Fit,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "PascalCase")]
pub struct BackdropMedia {
    pub file: String,
    pub contain: bool,
    pub animate: bool,
    pub fps: u32,
}

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Files {
    saved: BTreeMap<String, String>,
    #[serde(skip)]
    pending: VecDeque<(String, String)>,
}

impl Files {
    fn lookup(&self, key: &str, allow_draft: bool) -> Option<&str> {
        self.saved.get(key).map(String::as_str).or_else(|| {
            if !allow_draft {
                return None;
            }
            self.pending
                .iter()
                .find(|(id, _)| id == key)
                .map(|(_, p)| p.as_str())
        })
    }

    fn issue(&mut self, path: &str) -> String {
        let key = uuid::Uuid::new_v4().simple().to_string();
        if self.pending.len() >= 64 {
            self.pending.pop_front();
        }
        self.pending.push_back((key.clone(), path.to_owned()));
        key
    }

    // No file access in the window-discovery loop. Check again when the
    // compositor opens a source and let a moved file fall back gracefully.
    pub fn background(&self, item: &Choice, animate: bool, fps: u32) -> Option<BackdropMedia> {
        let path = self.lookup(&item.key, false)?;
        local_format(path)?;
        Some(BackdropMedia {
            file: path.to_owned(),
            contain: item.fit == Fit::Contain,
            animate,
            fps: fps.min(30),
        })
    }
}

impl Book {
    pub(super) fn commit_media(&mut self) -> Result<(), String> {
        let mut keep = BTreeMap::new();
        for profile in &self.profiles {
            let style = &profile.design;
            for asset in [&style.opening_media, &style.background_media]
                .into_iter()
                .flatten()
            {
                let path = self
                    .media
                    .lookup(&asset.key, true)
                    .ok_or("文件选择已失效，请重新选择")?;
                local_format(path).ok_or("请选择本机上的图片、动图或视频")?;
                keep.insert(asset.key.clone(), path.to_owned());
            }
        }
        self.media
            .pending
            .retain(|(key, _)| !keep.contains_key(key));
        self.media.saved = keep;
        Ok(())
    }
}

fn local_format(path: &str) -> Option<String> {
    let p = Path::new(path);
    if !p.is_absolute() || path.contains(['\0', '\r', '\n']) {
        return None;
    }
    #[cfg(windows)]
    if !path.as_bytes()[0].is_ascii_alphabetic()
        || path.as_bytes().get(1) != Some(&b':')
        || path[2..].contains(':')
    {
        return None;
    }
    let ext = p.extension()?.to_str()?.to_ascii_lowercase();
    FORMATS.contains(&ext.as_str()).then_some(ext)
}

#[derive(Serialize)]
pub struct Source {
    key: String,
    name: String,
    path: String,
    kind: &'static str,
}

fn inspect(path: &str) -> Result<&'static str, String> {
    let ext = local_format(path).ok_or("请选择本机上的图片、动图或视频")?;
    let mut file = File::open(path).map_err(|_| "找不到素材，请重新选择文件")?;
    let mut magic = [0u8; 16];
    file.read_exact(&mut magic)
        .map_err(|_| "无法读取这个文件")?;
    let kind = match ext.as_str() {
        "png" if magic.starts_with(b"\x89PNG\r\n\x1a\n") => "image",
        "jpeg" | "jpg" if magic.starts_with(b"\xff\xd8\xff") => "image",
        "bmp" if magic.starts_with(b"BM") => "image",
        "gif" if magic.starts_with(b"GIF89a") || magic.starts_with(b"GIF87a") => "animation",
        "webp" if magic.starts_with(b"RIFF") && &magic[8..12] == b"WEBP" => "animation",
        "mp4" | "m4v" if &magic[4..8] == b"ftyp" => "video",
        "webm" if magic.starts_with(b"\x1a\x45\xdf\xa3") => "video",
        _ => return Err("文件内容和格式不符，请换一份素材".into()),
    };
    if kind != "video" {
        let size = imagesize::size(path).map_err(|_| "图片已损坏或无法识别")?;
        let pixels = size.width.saturating_mul(size.height);
        if !(1..=64_000_000).contains(&pixels) {
            return Err("请使用 6400 万像素以内的图片".into());
        }
    }
    Ok(kind)
}

fn pick(app: AppHandle, window: WebviewWindow) -> Result<Option<PathBuf>, String> {
    if offscreen() {
        // The isolated test host substitutes a picker without showing a dialog.
        return Ok(std::env::var_os("PETS_DRIVEN_MEDIA_FIXTURE").map(PathBuf::from));
    }
    app.dialog()
        .file()
        .set_parent(&window)
        .add_filter("图片、动图或视频", FORMATS)
        .add_filter("图片和动图", &["png", "jpg", "jpeg", "bmp", "gif", "webp"])
        .add_filter("视频", &["mp4", "m4v", "webm"])
        .blocking_pick_file()
        .map(|p| p.into_path().map_err(|_| "仅支持本地文件".into()))
        .transpose()
}

#[tauri::command]
pub async fn program_media(
    window: WebviewWindow,
    app: AppHandle,
    hub: State<'_, Hub>,
    key: Option<String>,
) -> Result<Option<Source>, String> {
    let editor = window.label() == "main";
    if !editor && window.label() != PET_OVERLAY_LABEL {
        return Err("请从应用装扮选择素材".into());
    }
    let path = if let Some(ref id) = key {
        lock(&hub)
            .book
            .media
            .lookup(id, editor)
            .map(str::to_owned)
            .ok_or("找不到已选素材")?
    } else {
        main_only(&window)?;
        let host = app.clone();
        let file = tauri::async_runtime::spawn_blocking(move || pick(host, window))
            .await
            .map_err(|_| "无法打开文件选择器")??;
        let Some(file) = file else {
            return Ok(None);
        };
        let path = file.to_str().ok_or("无法读取文件路径")?;
        path.strip_prefix(r"\\?\").unwrap_or(path).to_owned()
    };
    let (path, kind) =
        tauri::async_runtime::spawn_blocking(move || inspect(&path).map(|kind| (path, kind)))
            .await
            .map_err(|_| "检查媒体失败")??;
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|_| "无法在预览中打开此素材")?;
    let key = key.unwrap_or_else(|| lock(&hub).book.media.issue(&path));
    let name = Path::new(&path)
        .file_name()
        .ok_or("未找到文件名")?
        .to_string_lossy()
        .into_owned();
    Ok(Some(Source {
        key,
        name,
        kind,
        path,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness::roster::Provider;

    #[test]
    fn only_rendered_windows_get_players_and_quiet_mode_requests_stills() {
        use crate::harness::{
            programs::{Runtime, Window},
            roster::Roster,
            Options,
        };
        let mut book = Book::default();
        let file = std::env::current_dir().unwrap().join("silent loop.webm");
        let key = book.media.issue(file.to_str().unwrap());
        let mut d = book.harness(Provider::Codex).design.clone();
        d.background_media = Some(Choice {
            key,
            fit: Fit::Contain,
        });
        book.change("codex", "Codex", d).unwrap();
        book.commit_media().unwrap();
        let mut windows = (1..=500)
            .map(|hwnd| Window {
                hwnd,
                pid: 11,
                provider: Some(Provider::Codex),
                path: "C:/Codex/Codex.exe".into(),
                bounds: Some([0, 0, 1280, 720]),
            })
            .collect::<Vec<_>>();
        let mut runtime = Runtime::default();
        let mut opt = Options::default();
        let surfaces = runtime.sync(&windows, &book, &opt, 0, true);
        assert_eq!(surfaces.len(), 6);
        assert!(surfaces.iter().all(|s| s
            .media
            .as_ref()
            .is_some_and(|m| m.animate && m.contain && m.fps <= 30)));
        for w in &mut windows {
            w.bounds = Some([0, 0, 3840, 2160]);
        }
        opt.quiet = true;
        let stills = runtime.sync(&windows, &book, &opt, 100, false);
        assert_eq!(stills.len(), 2);
        assert!(stills.iter().all(|s| !s.media.as_ref().unwrap().animate));
        let ids = vec![String::from("codex")];
        assert!(runtime.attach(ids.clone(), &ids));
        let roster = Roster::default();
        let views = runtime.describe(&book, &roster);
        assert_eq!(views.iter().filter(|v| v.media_fallback).count(), 1);
        assert!(views.iter().any(|v| v.id == "codex" && v.media_fallback));
        assert!(runtime.attach(ids, &[]));
        assert!(!runtime
            .describe(&book, &roster)
            .iter()
            .any(|v| v.media_fallback));
        opt.background = false;
        assert!(runtime.sync(&windows, &book, &opt, 200, false).is_empty());
    }

    #[test]
    fn only_applied_files_survive_and_no_path_leaks_to_designs() {
        let mut book = Book::default();
        let file = std::env::current_dir().unwrap().join("private name.mp4");
        let path = file.to_str().unwrap();
        let key = book.media.issue(path);
        let unused = book.media.issue("unapplied");
        let mut d = book.harness(Provider::Codex).design.clone();
        let choice = Choice {
            key: key.clone(),
            fit: Fit::Contain,
        };
        d.opening_media = Some(choice.clone());
        d.background_media = Some(Choice {
            fit: Fit::Cover,
            ..choice.clone()
        });
        d.opening_seconds = Some(99);
        book.change("codex", "Codex", d.clone()).unwrap();
        assert!(book.media.background(&choice, true, 30).is_none());
        book.commit_media().unwrap();
        let encoded = serde_json::to_string(&book).unwrap();
        assert!(!encoded.contains(&unused));
        let mut loaded: Book = serde_json::from_str(&encoded).unwrap();
        let design = &loaded.harness(Provider::Codex).design;
        assert_eq!(design.opening_seconds, Some(15));
        assert!(!serde_json::to_string(design)
            .unwrap()
            .contains("private name"));
        let clip = loaded
            .media
            .background(design.background_media.as_ref().unwrap(), false, 60)
            .unwrap();
        assert_eq!(clip.file, path);
        assert!(!clip.animate && !clip.contain);
        assert_eq!(clip.fps, 30);
        d.opening_media = None;
        loaded.change("codex", "Codex", d.clone()).unwrap();
        loaded.commit_media().unwrap();
        assert_eq!(loaded.media.lookup(&key, false), Some(path));
        d.background_media = None;
        loaded.change("codex", "Codex", d).unwrap();
        loaded.commit_media().unwrap();
        assert!(loaded.media.lookup(&key, true).is_none());
    }

    #[test]
    fn a_design_cannot_supply_a_file_path_or_foreign_handle() {
        let mut book = Book::default();
        let mut d = book.harness(Provider::Codex).design.clone();
        for key in [
            "unknown",
            "file:///private.jpg",
            "https://example.org/clip.mp4",
        ] {
            d.opening_media = Some(Choice {
                key: key.into(),
                fit: Fit::Cover,
            });
            book.change("codex", "Codex", d.clone()).unwrap();
            assert!(book.commit_media().is_err());
        }
        assert!(local_format("../photo.png").is_none());
        assert!(local_format("https://example.org/movie.mp4").is_none());
        assert!(local_format(std::env::current_exe().unwrap().to_str().unwrap()).is_none());
    }
}
