//! A single, private pipe to an out-of-process Windows compositor. It never
//! receives session ids, input events, prompts, titles or conversation text.
use super::programs::Canvas;
use serde::Deserialize;
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, Command, Stdio},
    sync::mpsc::{self, Receiver},
    thread,
    time::{Duration, Instant},
};

#[derive(Deserialize)]
struct Status {
    app: String,
    #[serde(default)]
    source: Option<String>,
    attached: bool,
    visible: bool,
    #[serde(default)]
    media: Option<String>,
    #[serde(default)]
    stage: Option<super::interlude::Stage>,
    engine: String,
}

#[derive(Default)]
pub struct Backdrop {
    child: Option<Child>,
    replies: Option<Receiver<Vec<Status>>>,
    last: String,
    state: String,
    active: Vec<String>,
    pub media_fallbacks: Vec<String>,
    pub stages: Vec<super::interlude::Stage>,
    attempt: Option<Instant>,
    reported: Option<Instant>,
}

impl Backdrop {
    fn start(&mut self) -> Result<(), String> {
        let dir = std::env::current_exe()
            .map_err(|e| e.to_string())?
            .parent()
            .ok_or("missing")?
            .join("native");
        let exe = dir.join("HarnessBackdrop.exe");
        if !cfg!(windows) || !exe.is_file() {
            return Err("missing".into());
        }
        if !dir.join("portraits/codex.png").is_file() {
            return Err("missing".into());
        }
        let mut cmd = Command::new(exe);
        cmd.arg("--pipe")
            .current_dir(&dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(
                if super::sandbox() && std::env::var_os("PETS_DRIVEN_DIAGNOSTIC").is_some() {
                    Stdio::inherit()
                } else {
                    Stdio::null()
                },
            );
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut child = cmd.spawn().map_err(|_| "unavailable".to_owned())?;
        let mut out = BufReader::new(child.stdout.take().ok_or("unavailable")?);
        let (tx, rx) = mpsc::sync_channel(6);
        thread::spawn(move || {
            let mut line = String::new();
            while out.read_line(&mut line).is_ok_and(|n| n > 0) {
                if let Ok(rows) = serde_json::from_str(line.trim_start_matches('\u{feff}')) {
                    let _ = tx.try_send(rows);
                }
                line.clear();
            }
        });
        self.child = Some(child);
        self.replies = Some(rx);
        self.reported = Some(Instant::now());
        self.last.clear();
        self.state = "starting".into();
        Ok(())
    }

    pub fn update(
        &mut self,
        targets: &[Canvas],
        enabled: bool,
        opacity: u32,
    ) -> (String, Vec<String>) {
        if !enabled || targets.is_empty() {
            self.stop();
            self.attempt = None;
            return ((if enabled { "ready" } else { "off" }).into(), Vec::new());
        }
        if self
            .child
            .as_mut()
            .is_some_and(|p| p.try_wait().ok().flatten().is_some())
            || self
                .reported
                .is_some_and(|t| t.elapsed() > Duration::from_secs(12))
        {
            self.stop();
            self.state = "unavailable".into();
            self.attempt = Some(Instant::now());
        }
        if self.child.is_none()
            && self
                .attempt
                .is_none_or(|t| t.elapsed() > Duration::from_secs(20))
        {
            self.attempt = Some(Instant::now());
            if let Err(e) = self.start() {
                self.state = e;
            }
        }
        if let Some(child) = &mut self.child {
            let mut ordered = targets.to_vec();
            ordered.sort_by_key(|t| t.handle);
            let ids = ordered;
            let frame = serde_json::json!({"Opacity":opacity,"Targets":ids}).to_string();
            if self.last != frame {
                if child
                    .stdin
                    .as_mut()
                    .is_some_and(|w| writeln!(w, "{frame}").and_then(|_| w.flush()).is_ok())
                {
                    self.last = frame;
                } else {
                    self.stop();
                    self.state = "unavailable".into();
                }
            }
        }
        if let Some(rx) = &self.replies {
            if let Some(rows) = rx.try_iter().last() {
                self.reported = Some(Instant::now());
                self.media_fallbacks = rows
                    .iter()
                    .filter(|row| row.media.as_deref() == Some("fallback"))
                    .map(|row| row.source.as_ref().unwrap_or(&row.app).clone())
                    .collect();
                self.stages = rows
                    .iter()
                    .filter(|row| row.attached)
                    .filter_map(|row| row.stage)
                    .collect();
                self.active = rows
                    .iter()
                    .filter(|row| row.attached)
                    .map(|row| row.source.as_ref().unwrap_or(&row.app).clone())
                    .collect();
                self.state = if rows.is_empty() {
                    "unavailable"
                } else if rows.iter().any(|r| r.visible && r.engine == "cpu") {
                    "cpu"
                } else if rows.iter().any(|r| r.visible) {
                    "gpu"
                } else if !self.active.is_empty() {
                    "covered"
                } else {
                    "waiting"
                }
                .into();
            }
        }
        (self.state.clone(), self.active.clone())
    }

    fn stop(&mut self) {
        if let Some(mut helper) = self.child.take() {
            drop(helper.stdin.take());
            thread::spawn(move || {
                for _ in 0..40 {
                    if helper.try_wait().ok().flatten().is_some() {
                        return;
                    }
                    thread::sleep(Duration::from_millis(75));
                }
                let _ = helper.kill();
                let _ = helper.wait();
            });
        }
        self.replies = None;
        self.reported = None;
        self.active.clear();
        self.media_fallbacks.clear();
        self.stages.clear();
        self.last.clear();
    }
}

impl Drop for Backdrop {
    fn drop(&mut self) {
        self.stop();
    }
}
