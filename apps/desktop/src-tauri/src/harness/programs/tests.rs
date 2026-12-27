use super::super::{
    roster::{Kind, Phase, Provider::*, Roster, Signal, Target},
    Options,
};
use super::*;
fn sample(path: &str, id: isize) -> Window {
    Window {
        hwnd: id,
        pid: 12,
        provider: native::classify(path),
        path: path.into(),
        bounds: Some([20, 30, 960, 540]),
    }
}
#[test]
fn vivid_defaults_leave_legacy_choices_and_ordinary_apps_alone() {
    let mut b = Book::default();
    for role in [Codex, Antigravity, Deepseek] {
        assert_eq!(b.harness(role).design.opacity, Some(78));
    }
    let mut d = Design::new(Codex, false);
    b.change("codex", "Codex", d.clone()).unwrap();
    assert_eq!(b.harness(Codex).design.opacity, None);
    d.opacity = Some(97);
    b.change("codex", "Codex", d.clone()).unwrap();
    assert_eq!(b.harness(Codex).design.opacity, Some(90));
    let exe = r"C:\paint\Canvas.exe";
    b.register(exe, "Canvas", d).unwrap();
    assert_eq!(b.find(exe).unwrap().design.opacity, Some(65));
}

#[test]
fn existing_design_can_switch_scope_without_losing_the_wallpaper() {
    let mut b = Book::default();
    let mut value = serde_json::to_value(Design::new(Codex, false)).unwrap();
    value.as_object_mut().unwrap().remove("chatOnly");
    let mut d: Design = serde_json::from_value(value).unwrap();
    assert!(!d.chat_only);
    let mut runtime = Runtime::default();
    let windows = [sample("C:/Codex/Codex.exe", 28)];
    for mode in [false, true, false] {
        d.chat_only = mode;
        d.opacity = Some(44);
        b.change("codex", "Codex", d.clone()).unwrap();
        let targets = runtime.sync(&windows, &b, &Options::default(), 50, true);
        assert_eq!(targets.len(), 1);
        assert_eq!(targets[0].themed, !mode);
        assert_eq!(targets[0].opacity, 44);
    }
}

#[test]
fn exact_path_tickets_and_independent_routes() {
    let mut b = Book::default();
    let path = r"D:\项目\一\Reader.exe";
    let mut ticket = Candidates::default();
    let c = ticket.issue(path.into(), 1, &b);
    assert_eq!(c.name, "Reader");
    assert!(ticket.take(100).is_err());
    let mut d = Design::new(Codex, true);
    d.opening.role = Antigravity;
    d.pet.role = Deepseek;
    d.opacity = Some(17);
    let id = b.register(&ticket.take(1).unwrap(), "阅读", d).unwrap();
    assert_eq!(b.find(r"d:/项目/一/reader.EXE").unwrap().id, id);
    assert!(b.find(r"D:\项目\二\Reader.exe").is_none());
    assert!(b.register(path, "Other", Design::new(Codex, true)).is_err());
    for bad in [
        "app.exe",
        "C:/../app.exe",
        "c:/a.txt",
        "C:/a.exe:foo.exe",
        "c:/consent.exe",
    ] {
        assert!(!library::allowed(bad));
    }
    let mut live = Runtime::default();
    let mut roster = Roster::default();
    let mut options = Options::default();
    let left = sample(path, 408);
    let right = sample(path, 409);
    let other = sample(r"D:\项目\二\Reader.exe", 410);
    let canvas = live.sync(
        &[left.clone(), right.clone(), other],
        &b,
        &options,
        100,
        false,
    );
    assert_eq!(canvas.len(), 2);
    assert_eq!(canvas[0].portrait, 0);
    assert!(!canvas[0].themed);
    assert_eq!(canvas[0].opacity, 17);
    assert_eq!(live.openings, vec![id.clone()]);
    assert_eq!(b.get(&id).unwrap().design.opening.role, Antigravity);
    live.project(&b, &mut roster);
    assert_eq!(roster.applications.len(), 2);
    let projected = roster.desktop(&options.limits);
    assert_eq!(projected.pets.len(), 1);
    assert_eq!(projected.pets[0].count, 2);
    assert_eq!(projected.pets[0].provider, Some(Deepseek));
    assert_eq!(projected.pets[0].app_id.as_ref(), Some(&id));
    assert!(projected.pets[0].focusable);
    assert_eq!(live.window(&projected.pets[0].source_id).unwrap().hwnd, 408);
    let key = roster.applications[0].id.clone();
    live.dismiss(&key);
    live.project(&b, &mut roster);
    assert_eq!(roster.applications.len(), 1);
    live.rescan();
    live.project(&b, &mut roster);
    assert_eq!(roster.applications.len(), 2);
    let mut style = b.get(&id).unwrap().design.clone();
    style.background.enabled = false;
    style.pet.enabled = false;
    b.change(&id, "阅读", style).unwrap();
    options.monitor = false;
    live.openings.clear();
    assert!(live
        .sync(&[left, right], &b, &options, 7000, false)
        .is_empty());
    live.project(&b, &mut roster);
    assert!(live.openings.is_empty());
    assert!(roster.applications.is_empty());
    assert_eq!(live.describe(&b, &roster).last().unwrap().windows, 2);
    live.sync(&[], &b, &options, 9200, false);
    assert_eq!(live.window_count(), 0);
}
#[test]
fn registration_only_silences_the_exact_windows_already_open() {
    let mut live = Runtime::default();
    let mut book = Book::default();
    let paper = r"D:\test\Paper.exe";
    let ink = r"D:\test\Ink.exe";
    let style = Design::new(Codex, true);
    let ink_id = book.register(ink, "Ink", style.clone()).unwrap();
    let opts = Options::default();
    live.sync(&[], &book, &opts, 0, true);
    let id = book.register(paper, "Paper", style.clone()).unwrap();
    let first = sample(paper, 10);
    let other = sample(ink, 20);
    let both = [first.clone(), other.clone()];
    live.adopt(&both, &book, &id, 130);
    assert_eq!(live.window_count(), 1);
    assert!(live.openings.is_empty());
    // A different program started while the editor was open.
    live.sync(&both, &book, &opts, 425, false);
    assert_eq!(live.openings, vec![ink_id]);
    live.openings.clear();
    // Reproduce a rapid pet change followed by a second process.
    let mut updated = style;
    updated.pet.role = Deepseek;
    book.change(&id, "Paper", updated).unwrap();
    book.save(None).unwrap();
    let second = sample(paper, 11);
    let three = [first, other, second];
    live.sync(&three, &book, &opts, 850, false);
    assert_eq!(live.window_count(), 3);
    assert_eq!(live.openings, vec![id]);
    live.openings.clear();
    live.sync(&three, &book, &opts, 6400, false);
    assert!(live.openings.is_empty());
}
#[test]
fn client_logs_never_consume_other_applications_even_in_one_merged_slot() {
    let mut b = Book::default();
    let path = r"C:\other\Paint.exe";
    b.register(path, "画板", Design::new(Deepseek, true))
        .unwrap();
    let d = Design::new(Deepseek, false);
    b.change("codex", "Ignored", d.clone()).unwrap();
    let mut rt = Runtime::default();
    let windows = [sample(path, 314)];
    let mut r = Roster::default();
    let options = Options::default();
    rt.sync(&windows, &b, &options, 10, true);
    assert!(rt.openings.is_empty());
    rt.project(&b, &mut r);
    r.sync(
        vec![Target {
            hwnd: 7,
            provider: Codex,
            pid: 57,
        }],
        7,
        1,
        true,
    );
    r.signal(
        Signal {
            provider: Codex,
            session: "a".into(),
            phase: Phase::Waiting,
            terminal: false,
            end: false,
        },
        100,
    );
    assign(&b, &mut r);
    let desktop = r.desktop(&options.limits);
    assert_eq!(desktop.pets.len(), 1);
    assert_eq!(desktop.pets[0].count, 2);
    assert_eq!(desktop.pets[0].phase, Phase::Waiting);
    assert_eq!(desktop.pets[0].app_id.as_deref(), Some("codex"));
    assert_eq!(r.focus_target(&desktop.pets[0].source_id).unwrap().hwnd, 7);
    let mut hidden = d;
    hidden.pet.enabled = false;
    b.change("codex", "x", hidden).unwrap();
    assign(&b, &mut r);
    let desktop = r.desktop(&options.limits);
    assert_eq!(desktop.pets.len(), 1);
    assert_eq!(desktop.pets[0].count, 1);
    assert_eq!(desktop.pets[0].kind, Kind::Application);
    assert_eq!(r.members(Default::default()).total, 2);
    assert_eq!(
        serde_json::to_value(&desktop.groups[0]).unwrap()["totals"]["waiting"],
        1
    );
    r.forget_sessions();
    assert_eq!(r.applications.len(), 1);
}

#[test]
fn many_documents_share_a_rendering_budget_without_losing_identity() {
    let mut book = Book::default();
    let path = r"C:\Portable\Reader.exe";
    let deleted = book
        .register(r"C:\other\Reader.exe", "old", Design::new(Codex, true))
        .unwrap();
    let id = book
        .register(path, "Paper", Design::new(Antigravity, true))
        .unwrap();
    book.remove(&deleted).unwrap();
    assert_eq!(book.find(path).unwrap().id, id);
    assert!(book.find(r"C:\other\Reader.exe").is_none());
    let mut live = Runtime::default();
    let mut roster = Roster::default();
    let mut windows = (1..=500).map(|i| sample(path, i)).collect::<Vec<_>>();
    let opt = Options::default();
    let active = live.sync(&windows, &book, &opt, 90, true);
    assert_eq!(active.len(), 6);
    assert!(live.take_changed());
    live.project(&book, &mut roster);
    assert_eq!(roster.desktop(&opt.limits).pets[0].count, 500);
    windows.rotate_right(1);
    windows[1].bounds = None;
    let changed = live.sync(&windows, &book, &opt, 590, false);
    assert!(!live.take_changed());
    assert_eq!(changed[0].handle, 500);
    assert!(!changed.iter().any(|c| c.handle == 1));
    live.project(&book, &mut roster);
    assert_eq!(roster.applications[0].id, "application-1");
    for w in &mut windows {
        w.bounds = Some([0, 0, 3840, 2160]);
    }
    assert_eq!(live.sync(&windows, &book, &opt, 1000, false).len(), 2);
    assert!(live.openings.is_empty());
}

#[test]
fn a_link_survives_edits_but_not_removal_or_a_reset() {
    let key = "899cad1ee27945c59a85acd92f10899b";
    let style = Design::new(Codex, true);
    let mut book = Book::default();
    let id = book
        .register(r"C:\Apps\Paper.exe", "Paper", style.clone())
        .unwrap();
    assert!(shortcut::lookup(&book, key).is_err());
    book.profiles.last_mut().unwrap().shortcut = Some(key.into());
    let new_style = Design::new(Deepseek, true);
    book.change(&id, "笔记", new_style).unwrap();
    let p = shortcut::lookup(&book, key).unwrap();
    assert_eq!(p.name, "笔记");
    assert_eq!(p.design.pet.role, Deepseek);
    assert!(shortcut::lookup(&book, "app-1").is_err());
    assert!(shortcut::lookup(&book, r"C:\Apps\Paper.exe").is_err());
    book.remove(&id).unwrap();
    assert!(shortcut::lookup(&book, key).is_err());
    let mut reset = Book::default();
    let next = reset.register(r"C:\Apps\Ink.exe", "Ink", style).unwrap();
    assert_eq!(next, id);
    assert!(shortcut::lookup(&reset, key).is_err());
}

// Run separately after publishing our own WinExe fixture to target/office.
// The child acknowledges only the process start. No desktop or window is needed.
#[cfg(windows)]
#[test]
#[ignore = "requires the headless PaperDemo Windows test application"]
fn opens_headless_paper_from_a_saved_profile() {
    use std::{env, fs, path::Path, time::Duration};
    assert_eq!(env::var("PETS_DRIVEN_PARK").as_deref(), Ok("1"));
    let folder = Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .unwrap()
        .join("target/office");
    let exe = folder.join("PaperDemo.exe");
    let key = uuid::Uuid::new_v4().simple().to_string();
    let config = folder.join(format!("profile-{key}.json"));
    let receipt = folder.join(format!("probe-{key}.txt"));
    assert!(exe.is_file() && !receipt.exists());
    let mut b = Book::default();
    let id = b
        .register(
            exe.to_str().unwrap(),
            "星光笔记",
            Design::new(Antigravity, true),
        )
        .unwrap();
    b.profiles.last_mut().unwrap().shortcut = Some(key.clone());
    b.save(Some(&config)).unwrap();
    env::set_var("PETS_DRIVEN_LAUNCH_PROBE", &key);
    let profile = shortcut::lookup(&Book::read(Some(&config)), &key).unwrap();
    assert_eq!(shortcut::open(profile, &[]), Ok(Some(id)));
    for _ in 0..100 {
        if fs::read_to_string(&receipt).as_deref().ok() == Some("ok") {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(fs::read_to_string(&receipt).unwrap(), "ok");
    fs::remove_file(receipt).unwrap();
    fs::remove_file(config).unwrap();
}
