//! Optional guest packs use the same atlas contract as the Pets Driven
//! renderer. They are never selected as a fallback for a harness portrait.
use super::readers::home;
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    io::Read,
    path::{Component, Path, PathBuf},
};

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Pack {
    pub key: String,
    pub name: String,
    pub source: String,
    pub rows: u32,
    pub width: u32,
    pub height: u32,
    pub format: String,
}

fn roots() -> Vec<(&'static str, PathBuf)> {
    [
        ("petdex", home("PETDEX_HOME", ".petdex")),
        ("codex", home("CODEX_HOME", ".codex")),
    ]
    .into_iter()
    .filter_map(|(k, p)| p.map(|dir| (k, dir.join("pets"))))
    .collect()
}

fn safe_path(root: &Path, rel: &str, limit: u64) -> Option<PathBuf> {
    let relpath = Path::new(rel);
    if rel.is_empty()
        || rel.contains(':')
        || rel.contains('\0')
        || relpath.is_absolute()
        || relpath
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return None;
    }
    let path = root.join(relpath).canonicalize().ok()?;
    if !path.starts_with(root) {
        return None;
    }
    let meta = fs::metadata(&path).ok()?;
    (meta.is_file() && meta.len() <= limit).then_some(path)
}

fn layout(doc: &Value, width: u32, height: u32) -> Option<(u32, u32, u32)> {
    let integer = |pointer: &str| {
        doc.pointer(pointer)
            .and_then(Value::as_u64)
            .and_then(|n| u32::try_from(n).ok())
    };
    let cols = integer("/grid/cols").unwrap_or(8);
    if cols != 8
        || width == 0
        || height == 0
        || width % cols != 0
        || u64::from(width) * u64::from(height) > 20_000_000
    {
        return None;
    }
    let fw = integer("/frameWidth")
        .or_else(|| integer("/frameSize/width"))
        .unwrap_or(width / cols);
    if fw != width / cols || !(16..=768).contains(&fw) {
        return None;
    }
    let fh = integer("/frameHeight").or_else(|| integer("/frameSize/height"));
    let rows = integer("/grid/rows")
        .or_else(|| fh.and_then(|n| height.checked_div(n)))
        .or_else(|| {
            [9, 11]
                .into_iter()
                .find(|r| height % r == 0 && (height / r).abs_diff((fw * 208 + 96) / 192) <= 1)
        })
        .unwrap_or(if integer("/spriteVersionNumber") == Some(2) {
            11
        } else {
            9
        });
    if !matches!(rows, 9 | 11)
        || height % rows != 0
        || !(16..=832).contains(&(height / rows))
        || fh.is_some_and(|n| n != height / rows)
    {
        return None;
    }
    Some((fw, height / rows, rows))
}

fn inspect(source: &str, root: &Path, slug: &str) -> Option<(Pack, PathBuf)> {
    let root = root.canonicalize().ok()?;
    if slug.is_empty()
        || slug.len() > 256
        || slug.contains([':', '/', '\\'])
        || slug == "."
        || slug == ".."
    {
        return None;
    }
    let dir = root.join(slug).canonicalize().ok()?;
    if !dir.starts_with(&root) || dir == root {
        return None;
    }
    let manifest = safe_path(&dir, "pet.json", 128 * 1024)?;
    let manifest = fs::read_to_string(manifest).ok()?;
    let doc: Value = serde_json::from_str(manifest.trim_start_matches('\u{feff}')).ok()?;
    let sprite = match doc.get("spritesheetPath").and_then(Value::as_str) {
        Some(rel) => safe_path(&dir, rel, 32 * 1024 * 1024)?,
        None => ["spritesheet.webp", "spritesheet.png"]
            .iter()
            .find_map(|rel| safe_path(&dir, rel, 32 * 1024 * 1024))?,
    };
    let mut magic = [0u8; 12];
    fs::File::open(&sprite).ok()?.read_exact(&mut magic).ok()?;
    let format = if magic.starts_with(b"\x89PNG\r\n\x1A\n") {
        "png"
    } else if magic.starts_with(b"RIFF") && &magic[8..] == b"WEBP" {
        "webp"
    } else {
        return None;
    };
    let size = imagesize::size(&sprite).ok()?;
    let (width, height, rows) = layout(
        &doc,
        size.width.try_into().ok()?,
        size.height.try_into().ok()?,
    )?;
    let name = doc
        .get("displayName")
        .or_else(|| doc.get("name"))
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(slug)
        .chars()
        .filter(|c| !c.is_control())
        .take(60)
        .collect();
    Some((
        Pack {
            key: format!("{source}:{slug}"),
            name,
            source: source.to_owned(),
            rows,
            width,
            height,
            format: format.into(),
        },
        sprite,
    ))
}

pub fn resolve(key: &str) -> Result<(Pack, PathBuf), String> {
    let (src, slug) = key.split_once(':').ok_or("无效的宠物标识")?;
    roots()
        .into_iter()
        .find(|(source, _)| source == &src)
        .and_then(|(source, dir)| inspect(source, &dir, slug))
        .ok_or("宠物包不存在或规格不受支持".into())
}

fn catalog() -> Vec<Pack> {
    let mut result = Vec::new();
    for (source, root) in roots() {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for e in entries.flatten().take(2048) {
            if !e.file_type().is_ok_and(|t| t.is_dir()) {
                continue;
            }
            if let Some((pack, _)) = inspect(source, &root, &e.file_name().to_string_lossy()) {
                result.push(pack)
            }
        }
    }
    result.sort_by(|a, b| b.source.cmp(&a.source).then(a.name.cmp(&b.name)));
    result
}

#[tauri::command]
pub async fn harness_packs() -> Result<Vec<Pack>, String> {
    tauri::async_runtime::spawn_blocking(catalog)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn harness_sheet(key: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (_, path) = resolve(&key)?;
        fs::read(path)
            .map(tauri::ipc::Response::new)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn standard_and_explicit_layouts() {
        assert_eq!(layout(&json!({}), 1536, 1872), Some((192, 208, 9)));
        assert_eq!(layout(&json!({}), 1536, 2288), Some((192, 208, 11)));
        assert_eq!(
            layout(&json!({"frameSize":{"width":96,"height":104}}), 768, 1144),
            Some((96, 104, 11))
        );
        assert_eq!(
            layout(&json!({"grid":{"cols":8,"rows":9}}), 1024, 1152),
            Some((128, 128, 9))
        );
        assert!(layout(&json!({"grid":{"rows":0}}), 12, 0).is_none());
        assert!(layout(&json!({}), 128000, 128000).is_none());
        assert!(layout(&json!({"frameHeight":0}), 1536, 1872).is_none());
        assert!(layout(&json!({"grid":{"cols":1}}), 1536, 1872).is_none());
    }
    #[test]
    fn prevent_escaping_pack_directories() {
        let here = std::env::current_dir().unwrap();
        for name in [
            "../Cargo.toml",
            "C:\\Users\\x",
            "a:stream",
            "//server/x",
            "..\\file",
        ] {
            assert!(safe_path(&here, name, 1000000).is_none());
        }
        assert!(resolve("petdex:..").is_err());
        assert!(resolve("other:x").is_err());
    }
    #[test]
    #[ignore = "Local pack acceptance test"]
    fn installed_packs() {
        let packs = catalog();
        for source in ["petdex", "codex"] {
            let group = packs
                .iter()
                .filter(|p| p.source == source)
                .collect::<Vec<_>>();
            println!(
                "{source} {} found, {} v2, {} PNG",
                group.len(),
                group.iter().filter(|p| p.rows == 11).count(),
                group.iter().filter(|p| p.format == "png").count()
            );
            assert!(!group.is_empty());
            for p in group {
                assert!(resolve(&p.key).is_ok());
            }
        }
    }
}
