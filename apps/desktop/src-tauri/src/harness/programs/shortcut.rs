//! Explicit, user-created Shell links. The link never carries an executable
//! argument, a document, or any launch command from the webview.
use super::Hub;
use super::{library::normalized, native, offscreen, Book, Profile, Window};
use tauri::{AppHandle, WebviewWindow};

fn valid(key: &str) -> bool {
    key.len() == 32 && key.bytes().all(|c| c.is_ascii_hexdigit())
}

pub fn requested() -> Option<String> {
    let mut args = std::env::args().skip(1);
    let flag = args.next()?;
    let key = args.next()?;
    (flag == "--profile" && valid(&key) && args.next().is_none()).then_some(key)
}

pub fn lookup(book: &Book, key: &str) -> Result<Profile, String> {
    let mut candidates = book
        .profiles
        .iter()
        .filter(|p| p.exe.is_some() && valid(key) && p.shortcut.as_deref() == Some(key));
    let first = candidates.next();
    match (first, candidates.next()) {
        (Some(p), None) => Ok(p.clone()),
        _ => Err("这个快捷方式已失效，请在「应用装扮」重新保存。".into()),
    }
}

// An already-running target keeps its document and gets focus. A new process
// is launched from the installed profile only, with no command-line arguments.
pub fn open(p: Profile, windows: &[Window]) -> Result<Option<String>, String> {
    let exe = p.exe.as_deref().ok_or("应用已移除")?;
    let path = normalized(exe);
    let existing = windows
        .iter()
        .find(|w| w.provider.is_none() && normalized(&w.path) == path);
    if offscreen() {
        return Err(if existing.is_some() {
            "离屏测试不会切换外部窗口"
        } else {
            "离屏测试不会启动外部程序"
        }
        .into());
    }
    if let Some(w) = existing {
        native::focus_program(w.hwnd, w.pid, exe)?;
        Ok(None)
    } else {
        native::launch_program(exe)?;
        Ok(Some(p.id))
    }
}

// The resident process will discover a new native window and present it.
// This short-lived instance never needs a second Tauri webview or tray.
#[cfg(windows)]
pub fn reopen(identifier: &str) -> bool {
    let Some(key) = requested() else { return false };
    let Some(root) = dirs::config_dir() else {
        return false;
    };
    let book = Book::read(Some(&root.join(identifier).join("programs.json")));
    let Ok(profile) = lookup(&book, &key) else {
        return false;
    };
    open(profile, &native::discover(true).0).is_ok()
}

#[cfg(not(windows))]
pub fn reopen(_: &str) -> bool {
    false
}

#[cfg(not(windows))]
pub async fn save(_: WebviewWindow, _: AppHandle, _: &Hub, _: &str) -> Result<String, String> {
    Err("启动快捷方式仅适用于 Windows".into())
}

#[cfg(windows)]
pub use win::save;

#[cfg(windows)]
mod win {
    use super::super::lock;
    use super::*;
    use std::{
        fs,
        path::{Path, PathBuf},
    };
    use tauri_plugin_dialog::DialogExt;
    use windows::{
        core::{Interface, HSTRING},
        Win32::{
            System::Com::{
                CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile,
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
            },
            UI::Shell::{IShellLinkW, ShellLink},
        },
    };

    fn resolve_link(hub: &Hub, id: &str) -> Result<(String, String, Option<String>), String> {
        let mut s = lock(hub);
        let mut book = s.book.clone();
        let p = book
            .profiles
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or("未找到应用")?;
        if let Some(k) = p.builtin() {
            return Ok((p.name.clone(), format!("--launch {}", k.key()), None));
        }
        let exe = p.exe.clone().ok_or("未找到应用程序")?;
        if !Path::new(&exe).is_file() {
            return Err("程序已移动，请重新添加应用".into());
        }
        let issue = !p.shortcut.as_deref().is_some_and(valid);
        if issue {
            p.shortcut = Some(uuid::Uuid::new_v4().simple().to_string());
        }
        let key = p.shortcut.as_ref().unwrap().clone();
        let name = p.name.clone();
        lookup(&book, &key)?;
        if issue {
            book.save(s.rule_path().as_deref())?;
            s.book = book;
        }
        Ok((name, format!("--profile {key}"), Some(exe)))
    }

    fn write_link(
        dest: &Path,
        app: &Path,
        args: &str,
        name: &str,
        icon: &Path,
    ) -> windows::core::Result<()> {
        // This runs on a fresh thread, including COM teardown. No apartment
        // or object from the main window is shared with the Shell.
        struct Apartment;
        impl Drop for Apartment {
            fn drop(&mut self) {
                unsafe { CoUninitialize() }
            }
        }
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let _session = Apartment;
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            link.SetPath(&HSTRING::from(app.as_os_str()))?;
            if let Some(parent) = app.parent() {
                link.SetWorkingDirectory(&HSTRING::from(parent.as_os_str()))?;
            }
            link.SetArguments(&HSTRING::from(args))?;
            link.SetDescription(&HSTRING::from(format!("打开{name}和桌宠共居")))?;
            link.SetIconLocation(&HSTRING::from(icon.as_os_str()), 0)?;
            let persist: IPersistFile = link.cast()?;
            persist.Save(&HSTRING::from(dest.as_os_str()), true)
        }
    }

    fn reserve(dir: &Path, name: &str) -> Result<(String, PathBuf), String> {
        let stem = name
            .chars()
            .filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c))
            .collect::<String>();
        let stem = stem.trim_matches([' ', '.']);
        let stem = if stem.is_empty() { "应用" } else { stem };
        for i in 1..=999 {
            let suffix = if i == 1 {
                String::new()
            } else {
                format!(" ({i})")
            };
            let file = format!("{stem} · 桌宠共居{suffix}.lnk");
            let path = dir.join(&file);
            match fs::File::create_new(&path) {
                Ok(_) => return Ok((file, path)),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(_) => return Err("无法写入，请选择可写的文件夹".into()),
            }
        }
        Err("同名快捷方式太多，请换个文件夹".into())
    }

    pub async fn save(
        window: WebviewWindow,
        app: AppHandle,
        hub: &Hub,
        id: &str,
    ) -> Result<String, String> {
        let dir = if offscreen() {
            // The acceptance test uses its isolated WebView directory. It must
            // never create links on the desktop or show a system dialog.
            let s = lock(hub);
            let dir = s
                .path
                .as_deref()
                .and_then(Path::parent)
                .ok_or("缺少测试目录")?
                .join("shortcuts");
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            dir
        } else {
            let target = tauri::async_runtime::spawn_blocking(move || {
                app.dialog()
                    .file()
                    .set_parent(&window)
                    .set_title("选择保存启动快捷方式的文件夹")
                    .blocking_pick_folder()
            })
            .await
            .map_err(|_| "无法打开文件夹选择器")?;
            let Some(folder) = target else {
                return Ok(String::new());
            };
            folder.into_path().map_err(|_| "请选择本机文件夹")?
        };
        let (name, args, icon) = resolve_link(hub, id)?;
        let host = std::env::current_exe().map_err(|_| "找不到桌宠共居")?;
        let icon = icon.map(PathBuf::from).unwrap_or_else(|| host.clone());
        tauri::async_runtime::spawn_blocking(move || {
            std::thread::spawn(move || {
                let (file, dest) = reserve(&dir, &name)?;
                if write_link(&dest, &host, &args, &name, &icon).is_err() {
                    // The placeholder was exclusively reserved in this call.
                    if fs::metadata(&dest).is_ok_and(|d| d.len() == 0) {
                        let _ = fs::remove_file(dest);
                    }
                    return Err("Windows 无法保存快捷方式，请换个文件夹重试".to_owned());
                }
                Ok(file)
            })
            .join()
            .map_err(|_| "创建快捷方式失败".to_owned())?
        })
        .await
        .map_err(|_| "创建快捷方式失败".to_owned())?
    }
}
