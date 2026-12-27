//! Passive discovery. No client injection, debug ports or UI scraping.
#[cfg(windows)]
use super::programs::library::{allowed, normalized};
use super::programs::Window;
use super::roster::{Provider, Target};

pub fn classify(path: &str) -> Option<Provider> {
    let lower = path.replace('/', "\\").to_ascii_lowercase();
    let exe = lower.rsplit('\\').next()?;
    match exe {
        "codex.exe" | "codex desktop.exe" => Some(Provider::Codex),
        "chatgpt.exe" if lower.contains("\\openai.codex_") || lower.contains("\\codex\\") => {
            Some(Provider::Codex)
        }
        "antigravity.exe" | "antigravity insiders.exe" => Some(Provider::Antigravity),
        "deepseek harness.exe" | "dsh-desktop.exe" => Some(Provider::Deepseek),
        _ => None,
    }
}

#[cfg(windows)]
pub use platform::*;

#[cfg(windows)]
mod platform {
    use super::*;
    use std::{
        env,
        os::windows::{
            ffi::OsStrExt,
            io::{AsRawHandle, FromRawHandle, OwnedHandle},
        },
        path::PathBuf,
        ptr::{null, null_mut},
        sync::OnceLock,
    };
    use windows_sys::Win32::{
        Foundation::{
            CloseHandle, GetLastError, BOOL, ERROR_ALREADY_EXISTS, HWND, LPARAM, POINT, RECT,
            WAIT_OBJECT_0,
        },
        System::Threading::{
            CreateEventW, OpenProcess, QueryFullProcessImageNameW, SetEvent, WaitForSingleObject,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
        UI::WindowsAndMessaging::*,
    };

    #[link(name = "Shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: HWND,
            verb: *const u16,
            file: *const u16,
            param: *const u16,
            dir: *const u16,
            show: i32,
        ) -> isize;
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    // A per-logon auto-reset event is also the instance token. Only the
    // resident Tauri process can change the window's visibility. An external
    // ShowWindow bypasses Tao's state and makes the next hide a no-op.
    static RESTORE: OnceLock<OwnedHandle> = OnceLock::new();

    pub fn single(launch_requested: Option<Provider>, reopen: impl FnOnce() -> bool) -> bool {
        unsafe {
            let raw = CreateEventW(
                null(),
                0,
                0,
                wide("Local\\PetsDriven.HarnessHome.Restore.v1").as_ptr(),
            );
            if raw.is_null() {
                return true;
            }
            let resident = GetLastError() == ERROR_ALREADY_EXISTS;
            let handle = OwnedHandle::from_raw_handle(raw);
            if !resident {
                let _ = RESTORE.set(handle);
                return true;
            }
            if reopen() {
                return false;
            }
            if let Some(provider) = launch_requested {
                let (windows, _) = discover(false);
                let app = windows
                    .iter()
                    .filter_map(Window::harness)
                    .find(|w| w.provider == provider);
                if app.map_or_else(|| launch(provider), focus).is_ok() {
                    return false;
                }
            }
            let existing = FindWindowW(null(), wide("桌宠共居 · Pets Driven").as_ptr());
            let mut pid = 0;
            if !existing.is_null() && GetWindowThreadProcessId(existing, &mut pid) != 0 {
                AllowSetForegroundWindow(pid);
            }
            SetEvent(handle.as_raw_handle());
            false
        }
    }

    pub fn wait_for_restore(ms: u32) -> bool {
        if let Some(handle) = RESTORE.get() {
            return unsafe { WaitForSingleObject(handle.as_raw_handle(), ms) == WAIT_OBJECT_0 };
        }
        std::thread::sleep(std::time::Duration::from_millis(ms as u64));
        false
    }

    fn executable(pid: u32) -> Option<String> {
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process.is_null() {
                return None;
            }
            let mut path = [0u16; 2048];
            let mut len = path.len() as u32;
            let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len);
            CloseHandle(process);
            if ok == 0 {
                return None;
            }
            String::from_utf16(&path[..len as usize]).ok()
        }
    }
    struct Scan {
        all: bool,
        paths: std::collections::HashMap<u32, Option<String>>,
        found: Vec<Window>,
    }

    unsafe fn inspect(hwnd: HWND, scan: &mut Scan) -> Option<Window> {
        if IsWindowVisible(hwnd) == 0
            || !GetWindow(hwnd, GW_OWNER).is_null()
            || GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) != 0
            || GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_CHILD != 0
        {
            return None;
        }
        let mut cl = [0u16; 128];
        let n = GetClassNameW(hwnd, cl.as_mut_ptr(), cl.len() as i32);
        if n <= 0 {
            return None;
        }
        let class = String::from_utf16_lossy(&cl[..n as usize]);
        let chromium = class == "Chrome_WidgetWin_1";
        if (!chromium && !scan.all)
            || matches!(
                class.as_str(),
                "Shell_TrayWnd"
                    | "Shell_SecondaryTrayWnd"
                    | "Progman"
                    | "WorkerW"
                    | "Windows.UI.Core.CoreWindow"
                    | "ApplicationFrameWindow"
                    | "tooltips_class32"
                    | "#32768"
                    | "#32770"
                    | "SysShadow"
            )
        {
            return None;
        }
        let minimized = IsIconic(hwnd) != 0;
        let mut r: RECT = std::mem::zeroed();
        if GetWindowRect(hwnd, &mut r) == 0 {
            return None;
        }
        let (width, height) = (r.right - r.left, r.bottom - r.top);
        if !minimized && (width < 100 || height < 84) {
            return None;
        }
        let mut pid = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        let path = scan
            .paths
            .entry(pid)
            .or_insert_with(|| executable(pid))
            .as_ref()?;
        let provider = classify(path);
        if provider.is_some() && (!chromium || (!minimized && (width < 380 || height < 300))) {
            return None;
        }
        if provider.is_none() && (!scan.all || !allowed(path)) {
            return None;
        }
        if path
            .rsplit('\\')
            .next()?
            .eq_ignore_ascii_case("explorer.exe")
            && !matches!(class.as_str(), "CabinetWClass" | "ExploreWClass")
        {
            return None;
        }
        Some(Window {
            provider,
            path: path.clone(),
            hwnd: hwnd as isize,
            pid,
            bounds: if minimized {
                None
            } else {
                Some([r.left, r.top, width, height])
            },
        })
    }

    unsafe extern "system" fn collect(hwnd: HWND, p: LPARAM) -> BOOL {
        let scan = &mut *(p as *mut Scan);
        if let Some(window) = inspect(hwnd, scan) {
            scan.found.push(window);
        }
        1
    }

    pub fn discover(all: bool) -> (Vec<Window>, isize) {
        unsafe {
            let mut result = Scan {
                all,
                paths: Default::default(),
                found: Vec::new(),
            };
            EnumWindows(Some(collect), &mut result as *mut Scan as LPARAM);
            let front = GetForegroundWindow() as isize;
            if let Some(index) = result.found.iter().position(|w| w.hwnd == front) {
                result.found[..=index].rotate_right(1);
            }
            (result.found, front)
        }
    }

    pub fn foreground() -> Option<(isize, u32, [i32; 4])> {
        unsafe {
            let hwnd = GetForegroundWindow();
            let mut r: RECT = std::mem::zeroed();
            let mut pid = 0;
            if hwnd.is_null()
                || IsIconic(hwnd) != 0
                || GetWindowRect(hwnd, &mut r) == 0
                || GetWindowThreadProcessId(hwnd, &mut pid) == 0
            {
                return None;
            }
            Some((
                hwnd as isize,
                pid,
                [r.left, r.top, r.right - r.left, r.bottom - r.top],
            ))
        }
    }
    pub fn focus_program(hwnd: isize, pid: u32, path: &str) -> Result<(), String> {
        activate(hwnd, |w| {
            w.pid == pid && normalized(&w.path) == normalized(path)
        })
    }
    pub fn focus(target: Target) -> Result<(), String> {
        activate(target.hwnd, |w| {
            w.pid == target.pid && w.provider == Some(target.provider)
        })
    }
    fn activate(id: isize, check: impl FnOnce(&Window) -> bool) -> Result<(), String> {
        unsafe {
            let hwnd = id as HWND;
            let mut scan = Scan {
                all: true,
                paths: Default::default(),
                found: Vec::new(),
            };
            let Some(window) = inspect(hwnd, &mut scan) else {
                return Err("窗口已经关闭".into());
            };
            if !check(&window) {
                return Err("目标窗口已改变".into());
            }
            if IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            }
            if SetForegroundWindow(hwnd) == 0 {
                return Err("Windows 暂时阻止了窗口切换".into());
            }
        }
        Ok(())
    }
    pub fn launch_program(path: &str) -> Result<(), String> {
        if !allowed(path) || !std::path::Path::new(path).is_file() {
            return Err("程序已移动或无权直接启动，请从系统打开。".into());
        }
        use std::os::windows::process::CommandExt;
        let mut command = std::process::Command::new(path);
        if let Some(parent) = std::path::Path::new(path).parent() {
            command.current_dir(parent);
        }
        // Never forward shell arguments or use a run-as verb. A GUI app still
        // creates its own window. A registered console program can open a console.
        command
            .creation_flags(0x00000010)
            .spawn()
            .map(|_| ())
            .map_err(|_| "无法直接启动，请从系统打开。".into())
    }

    fn app_path(provider: Provider) -> Option<PathBuf> {
        let (name, paths): (&str, &[&str]) = match provider {
            Provider::Codex => ("Codex", &["Programs/Codex/Codex.exe"]),
            Provider::Antigravity => ("Antigravity", &["Programs/Antigravity/Antigravity.exe"]),
            Provider::Deepseek => (
                "DeepSeek Harness",
                &[
                    "Programs/DeepSeek Harness/DeepSeek Harness.exe",
                    "Programs/dsh/DeepSeek Harness.exe",
                ],
            ),
        };
        for folder in ["APPDATA", "PROGRAMDATA"] {
            if let Some(root) = env::var_os(folder) {
                let base = PathBuf::from(root).join("Microsoft/Windows/Start Menu/Programs");
                for path in [
                    base.join(format!("{name}.lnk")),
                    base.join(name).join(format!("{name}.lnk")),
                ] {
                    if path.is_file() {
                        return Some(path);
                    }
                }
            }
        }
        if let Some(local) = env::var_os("LOCALAPPDATA") {
            let root = PathBuf::from(local);
            for path in paths {
                let file = root.join(path);
                if file.is_file() {
                    return Some(file);
                }
            }
            if provider == Provider::Codex
                && root.join("Packages/OpenAI.Codex_2p2nqsd0c76g0").is_dir()
            {
                return Some(PathBuf::from(
                    r"shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App",
                ));
            }
        }
        None
    }

    pub fn installed(p: Provider) -> bool {
        app_path(p).is_some()
    }

    pub fn launch(p: Provider) -> Result<(), String> {
        let path = app_path(p).ok_or("未找到启动入口。请先从开始菜单打开，应用会自动识别窗口。")?;
        let file: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
        let result = unsafe {
            ShellExecuteW(
                null_mut(),
                null(),
                file.as_ptr(),
                null(),
                null(),
                SW_SHOWNORMAL,
            )
        };
        if result <= 32 {
            return Err(format!("启动失败，Windows 错误码 {result}"));
        }
        Ok(())
    }

    pub fn pointer() -> Option<(i32, i32, bool)> {
        unsafe {
            use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
            let mut position = POINT { x: 0, y: 0 };
            (GetCursorPos(&mut position) != 0).then(|| {
                (
                    position.x,
                    position.y,
                    GetAsyncKeyState(VK_ESCAPE as i32) < 0,
                )
            })
        }
    }
}

#[cfg(not(windows))]
pub fn wait_for_restore(ms: u32) -> bool {
    std::thread::sleep(std::time::Duration::from_millis(ms as u64));
    false
}
#[cfg(not(windows))]
pub fn single(_: Option<Provider>, _: impl FnOnce() -> bool) -> bool {
    true
}
#[cfg(not(windows))]
pub fn discover(_: bool) -> (Vec<Window>, isize) {
    (Vec::new(), 0)
}
#[cfg(not(windows))]
pub fn launch_program(_: &str) -> Result<(), String> {
    Err("请从系统启动应用".into())
}
#[cfg(not(windows))]
pub fn focus_program(_: isize, _: u32, _: &str) -> Result<(), String> {
    Err("请从系统切换应用".into())
}
#[cfg(not(windows))]
pub fn foreground() -> Option<(isize, u32, [i32; 4])> {
    None
}
#[cfg(not(windows))]
pub fn focus(_: Target) -> Result<(), String> {
    Err("仅支持 Windows 原生窗口".into())
}
#[cfg(not(windows))]
pub fn installed(_: Provider) -> bool {
    false
}
#[cfg(not(windows))]
pub fn launch(_: Provider) -> Result<(), String> {
    Err("请从系统启动应用".into())
}
#[cfg(not(windows))]
pub fn pointer() -> Option<(i32, i32, bool)> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn distinguish_packaged_codex_from_unrelated_chatgpt() {
        assert_eq!(
            classify(r"C:\Program Files\WindowsApps\OpenAI.Codex_26.x\app\ChatGPT.exe"),
            Some(Provider::Codex)
        );
        assert_eq!(classify(r"C:\tools\ChatGPT.exe"), None);
        assert_eq!(
            classify("C:/apps/Antigravity.exe"),
            Some(Provider::Antigravity)
        );
        assert_eq!(
            classify("D:/any/path/DeepSeek Harness.EXE"),
            Some(Provider::Deepseek)
        );
    }
    #[test]
    #[ignore = "Local Windows acceptance probe"]
    fn installed_windows() {
        let (wins, _) = discover(false);
        println!(
            "Active {:?}",
            wins.iter().map(|w| w.provider).collect::<Vec<_>>()
        );
        for p in super::super::roster::PROVIDERS {
            println!("{:?} launchable {}", p, installed(p));
            assert!(installed(p));
        }
    }
}
