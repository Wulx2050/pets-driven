//! Consent is local to one foreground window. Never activate a client to start a scene.
use super::{native, Inner, Provider, WorkArea, PET_OVERLAY_LABEL, PROVIDERS};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

type Foreground = (isize, u32, [i32; 4]);

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq)]
pub(super) struct Stage {
    hwnd: isize,
    pid: u32,
    window: [i32; 4],
    pane: [i32; 4],
}

#[derive(Clone, Serialize)]
struct Invitation {
    pet: String,
    role: Provider,
    bounds: WorkArea,
}

pub(super) struct Show {
    stage: Stage,
    invitation: Invitation,
    until: u64,
}

impl Stage {
    fn matches(&self, front: Option<Foreground>) -> bool {
        front == Some((self.hwnd, self.pid, self.window))
    }

    // Round inwards. Keep both exit controls on a single usable display,
    // including when a window straddles two differently scaled monitors.
    fn viewport(&self, origin: (i32, i32), scale: f64, areas: &[WorkArea]) -> Option<WorkArea> {
        let [x, y, w, h] = self.pane;
        let [wx, wy, ww, wh] = self.window;
        let l = ((x.max(wx) - origin.0) as f64 / scale).ceil() as i32;
        let t = ((y.max(wy) - origin.1) as f64 / scale).ceil() as i32;
        let r = (((x + w).min(wx + ww) - origin.0) as f64 / scale).floor() as i32;
        let b = (((y + h).min(wy + wh) - origin.1) as f64 / scale).floor() as i32;
        areas
            .iter()
            .filter_map(|a| {
                let x = l.max(a.x);
                let y = t.max(a.y);
                let width = r.min(a.x + a.width as i32) - x;
                let height = b.min(a.y + a.height as i32) - y;
                (width >= 312 && height >= 260).then_some(WorkArea {
                    x,
                    y,
                    width: width as u32,
                    height: height as u32,
                })
            })
            .max_by_key(|a| a.width as u64 * a.height as u64)
    }
}

impl Inner {
    fn stage_available(&self) -> bool {
        let opts = &self.view.options;
        opts.pets
            && opts.background
            && !opts.passthrough
            && !opts.quiet
            && !self.view.desktop.pets.is_empty()
    }

    pub(super) fn invite(&mut self, app: &AppHandle, id: &str) -> Result<(), String> {
        if !self.stage_available() {
            return Err("先开启桌宠和背景，退出安静或穿透模式。".into());
        }
        let slot = self
            .view
            .desktop
            .pets
            .iter()
            .find(|p| p.id == id)
            .ok_or("我已经离开这扇窗啦。")?;
        // A merged slot can represent many sessions and several windows.
        // Use the foreground window of the source app, never a stale lead session.
        let app_id = slot.app_id.as_deref().ok_or("先打开对应的应用吧。")?;
        let provider = PROVIDERS
            .into_iter()
            .find(|p| p.key() == app_id)
            .ok_or("先打开对应的应用吧。")?;
        let background = self.book.harness(provider).design.background;
        if !background.enabled || self.view.options.disabled.contains(&provider) {
            return Err("先为这个应用打开对话背景吧。".into());
        }
        let front = native::foreground();
        let target = self
            .roster
            .windows
            .iter()
            .find(|w| {
                w.provider == provider
                    && front.is_some_and(|(h, pid, _)| h == w.hwnd && pid == w.pid)
            })
            .ok_or("切回对应的对话窗口，再来找我。")?;
        let stage = *self
            .stages
            .iter()
            .find(|s| s.hwnd == target.hwnd && s.matches(front))
            .ok_or("等对话背景出现后再来吧。")?;
        let bounds = stage
            .viewport(self.origin, self.scale, &self.view.areas)
            .ok_or("给舞台再留一点空间吧。")?;
        let invitation = Invitation {
            pet: slot.id.clone(),
            role: background.role,
            bounds,
        };
        app.emit_to(PET_OVERLAY_LABEL, "harness-interlude", &invitation)
            .map_err(|_| "小剧场暂时没准备好。")?;
        self.interlude = Some(Show {
            stage,
            invitation,
            until: self.now() + 120_000,
        });
        Ok(())
    }

    pub(super) fn close_if_away(&mut self, app: &AppHandle) {
        let Some(show) = &self.interlude else {
            return;
        };
        if self.now() >= show.until
            || !self.stage_available()
            || !self
                .view
                .desktop
                .pets
                .iter()
                .any(|slot| slot.id == show.invitation.pet)
            || !show.stage.matches(native::foreground())
            || !self.stages.contains(&show.stage)
            || show
                .stage
                .viewport(self.origin, self.scale, &self.view.areas)
                .as_ref()
                != Some(&show.invitation.bounds)
        {
            self.interlude = None;
            let _ = app.emit_to(PET_OVERLAY_LABEL, "harness-interlude", None::<Invitation>);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const STAGE: Stage = Stage {
        hwnd: 13,
        pid: 72,
        window: [-2568, -8, 2576, 1544],
        pane: [-2169, 54, 1005, 1474],
    };

    #[test]
    fn rejects_a_new_owner_move_resize_or_blur() {
        assert!(STAGE.matches(Some((13, 72, STAGE.window))));
        assert!(!STAGE.matches(Some((13, 73, STAGE.window))));
        assert!(!STAGE.matches(Some((14, 72, STAGE.window))));
        assert!(!STAGE.matches(Some((13, 72, [-2569, -8, 2576, 1544]))));
        assert!(!STAGE.matches(Some((13, 72, [-2568, -8, 2575, 1544]))));
        assert!(!STAGE.matches(None));
    }

    #[test]
    fn confines_stage_to_the_conversation_on_a_left_hand_display() {
        let displays = [WorkArea {
            x: 0,
            y: 0,
            width: 1707,
            height: 1019,
        }];
        assert_eq!(
            STAGE.viewport((-2560, 0), 1.5, &displays),
            Some(WorkArea {
                x: 261,
                y: 36,
                width: 669,
                height: 982,
            })
        );
        assert_eq!(STAGE.viewport((0, 0), 1., &displays), None);
        let tiny = Stage {
            pane: [-2169, 54, 385, 1474],
            ..STAGE
        };
        assert_eq!(tiny.viewport((-2560, 0), 1.5, &displays), None);
    }
}
