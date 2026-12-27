//! Local, read-only metadata adapters. No transcript, prompts, file names,
//! project paths, tool arguments or model output reach the frontend.
use super::roster::{Phase, Provider, Signal};
use notify::{EventKind, RecursiveMode, Watcher};
use rusqlite::{Connection, OpenFlags};
use serde::Deserialize;
use std::{
    collections::{HashMap, HashSet},
    env, fs,
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{mpsc, Arc, Mutex},
    time::{Duration, Instant, SystemTime},
};

pub fn home(variable: &str, folder: &str) -> Option<PathBuf> {
    env::var_os(variable)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            env::var_os("USERPROFILE")
                .or_else(|| env::var_os("HOME"))
                .map(|p| PathBuf::from(p).join(folder))
        })
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Header {
    id: String,
    session_id: String,
    #[serde(rename = "type")]
    kind: String,
    name: String,
    source: Option<serde_json::Value>,
    parent_thread_id: Option<String>,
    reason: Option<Reason>,
}

#[derive(Deserialize)]
struct Reason {
    kind: String,
}

#[derive(Deserialize)]
struct Entry {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    id: String,
    #[serde(default, rename = "delegationDepth")]
    depth: u32,
    origin: Option<serde_json::Value>,
    payload: Option<Header>,
    data: Option<Header>,
}

fn identify(provider: Provider, line: &[u8]) -> Option<(String, bool)> {
    let entry: Entry = serde_json::from_slice(line).ok()?;
    let result = match (provider, entry.kind.as_str()) {
        (Provider::Codex, "session_meta") => {
            let meta = entry.payload?;
            let source = meta.source.as_ref();
            if meta.parent_thread_id.is_some()
                || source.is_some_and(|v| v.get("subagent").is_some() || v == "subagent")
            {
                return None;
            }
            let id = if meta.id.is_empty() {
                meta.session_id
            } else {
                meta.id
            };
            (id, source.is_some_and(|s| s == "cli" || s == "exec"))
        }
        (Provider::Deepseek, "session")
            if entry.depth == 0
                && !entry.origin.as_ref().is_some_and(|v| {
                    v == "subagent" || v.get("kind").is_some_and(|k| k == "subagent")
                }) =>
        {
            (entry.id, false)
        }
        _ => return None,
    };
    (!result.0.is_empty() && result.0.len() <= 512).then_some(result)
}

fn decode(provider: Provider, line: &[u8]) -> Option<(Phase, bool)> {
    use Phase::*;
    let entry: Entry = serde_json::from_slice(line).ok()?;
    let phase = match provider {
        Provider::Codex => {
            let e = entry.payload?;
            match (entry.kind.as_str(), e.kind.as_str()) {
                ("event_msg", "task_started" | "turn_started" | "user_message") => Thinking,
                ("event_msg", "task_complete" | "turn_complete") => Done,
                ("event_msg", "turn_aborted") => Interrupted,
                ("event_msg", "error" | "stream_error") => Failed,
                ("event_msg", "request_user_input" | "elicitation_request") => Waiting,
                ("event_msg", kind) if kind.ends_with("approval_request") => Waiting,
                (
                    "event_msg",
                    "exec_command_begin" | "patch_apply_begin" | "mcp_tool_call_begin",
                ) => Tool,
                ("response_item", "function_call" | "custom_tool_call")
                    if e.name.contains("request_user_input") =>
                {
                    Waiting
                }
                ("response_item", "function_call" | "custom_tool_call" | "web_search_call") => Tool,
                (
                    "response_item",
                    "function_call_output" | "custom_tool_call_output" | "reasoning",
                ) => Thinking,
                ("event_msg", "shutdown_complete" | "session_end") => return Some((Idle, true)),
                _ => return None,
            }
        }
        Provider::Deepseek => match entry.kind.as_str() {
            "turn/start" | "step/start" | "tool/result" | "approval/decided"
            | "compaction/start" => Thinking,
            "tool/call" | "tool/code-dispatch-start" => Tool,
            "approval/asked" | "question/asked" => Waiting,
            "turn/end" => match entry.data?.reason?.kind.as_str() {
                "completed" => Done,
                "error" => Failed,
                "aborted" | "cancelled" => Interrupted,
                "blocked" => Waiting,
                _ => Idle,
            },
            "session/closed" => return Some((Idle, true)),
            _ => return None,
        },
        _ => return None,
    };
    Some((phase, false))
}

const MIB: u64 = 1024 * 1024;
const MAGIC: &[u8] = b"\x28\xb5\x2f\xfd";

/// Handle both concatenated DSH frames and split writes. Only advance the
/// cursor for complete frames. The cap also protects against malformed input.
fn frames(bytes: &[u8], first: bool) -> (Vec<u8>, usize) {
    let mut out = Vec::new();
    let mut pos = 0;
    while pos < bytes.len() {
        if !bytes[pos..].starts_with(MAGIC) {
            match bytes[pos..].windows(4).position(|s| s == MAGIC) {
                Some(n) => pos += n,
                None => break,
            }
        }
        let Ok(n) = zstd::zstd_safe::find_frame_compressed_size(&bytes[pos..]) else {
            break;
        };
        if n == 0 || n > bytes.len() - pos {
            break;
        }
        if let Ok(reader) = zstd::Decoder::new(&bytes[pos..pos + n]) {
            let saved = out.len();
            if reader.take(8 * MIB + 1).read_to_end(&mut out).is_err()
                || out.len() - saved > (8 * MIB) as usize
            {
                out.truncate(saved);
            }
        }
        pos += n;
        if first || out.len() >= (8 * MIB) as usize {
            break;
        }
    }
    (out, pos)
}

fn log_type(path: &Path) -> Option<(Provider, bool)> {
    let file = path.file_name()?.to_str()?;
    if file.starts_with("rollout-") && file.ends_with(".jsonl") {
        return Some((Provider::Codex, false));
    }
    if file.starts_with("session.") {
        if file.ends_with(".jsonl.zstd") || file.ends_with(".jsonl.zst") {
            return Some((Provider::Deepseek, true));
        }
        if file.ends_with(".jsonl") {
            return Some((Provider::Deepseek, false));
        }
    }
    None
}

#[derive(Default)]
struct Cursor {
    pos: u64,
    id: Option<(String, bool)>,
    excluded: bool,
    modified: Option<SystemTime>,
    len: u64,
    pending: bool,
}

impl Cursor {
    fn read(&mut self, path: &Path, startup: bool) -> io::Result<Option<Signal>> {
        let Some((provider, zipped)) = log_type(path) else {
            return Ok(None);
        };
        let meta = fs::symlink_metadata(path)?;
        if !meta.is_file() || meta.len() == 0 {
            return Ok(None);
        }
        let modified = meta.modified().ok();
        let len = meta.len();
        if len < self.len || (self.len == len && self.modified != modified) {
            *self = Self::default();
        }
        if self.excluded || (self.pos == len && !self.pending) {
            return Ok(None);
        }
        self.len = len;
        self.modified = modified;
        let mut file = fs::File::open(path)?;
        if self.id.is_none() {
            let mut header = Vec::new();
            let mut reader = io::BufReader::new(file.by_ref().take(MIB));
            if zipped {
                reader.read_to_end(&mut header)?;
            } else {
                io::BufRead::read_until(&mut reader, b'\n', &mut header)?;
            }
            if zipped {
                header = frames(&header, true).0;
            }
            let Some(n) = header.iter().position(|b| *b == b'\n') else {
                return Ok(None);
            };
            self.id = identify(provider, &header[..n]);
            if self.id.is_none() {
                self.excluded = true;
                return Ok(None);
            }
        }
        let (session, terminal) = self.id.clone().unwrap();
        // Resuming a very old (possibly multi-GB) conversation reads one
        // header and a bounded tail, never a replay of the whole conversation.
        let start = self.pos.max(len.saturating_sub(2 * MIB));
        file.seek(SeekFrom::Start(start))?;
        let mut bytes = Vec::new();
        file.take(len - start).read_to_end(&mut bytes)?;
        if zipped {
            let (data, consumed) = frames(&bytes, false);
            self.pos = start + consumed as u64;
            self.pending = consumed > 0 && consumed < bytes.len();
            bytes = data;
        } else {
            let Some(n) = bytes.iter().rposition(|b| *b == b'\n') else {
                return Ok(None);
            };
            self.pos = start + n as u64 + 1;
            bytes.truncate(n);
            self.pending = false;
        }
        let latest = bytes
            .split(|b| *b == b'\n')
            .rev()
            .find_map(|line| decode(provider, line));
        let state = latest.or_else(|| {
            (start == 0 && !startup && !bytes.is_empty()).then_some((Phase::Idle, false))
        });
        // A completed log from before application start is history.
        if startup
            && !matches!(
                state,
                Some((Phase::Thinking | Phase::Tool | Phase::Waiting, false))
            )
        {
            return Ok(None);
        }
        Ok(state.map(|(phase, end)| Signal {
            provider,
            session,
            terminal,
            phase,
            end,
        }))
    }
}

#[derive(Default)]
struct Summaries {
    seen: HashMap<String, (String, Phase)>,
    ready: bool,
}

impl Summaries {
    fn read(&mut self, path: &Path) -> rusqlite::Result<Vec<Signal>> {
        let db = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        db.busy_timeout(Duration::from_millis(35))?;
        let mut stmt = db.prepare(
            "SELECT conversation_id, coalesce(last_modified_time,''), coalesce(status,''),
              coalesce(not_fully_idle,0), coalesce(killed,0)
             FROM conversation_summaries WHERE coalesce(nesting_depth,0)=0
              AND coalesce(parent_conversation_id,'')=''
             ",
        )?;
        let rows = stmt.query_map([], |row| {
            let status: String = row.get(2)?;
            let active: bool = row.get(3)?;
            let killed: bool = row.get(4)?;
            let phase = if killed {
                Phase::Interrupted
            } else if status.contains("WAIT")
                || status.contains("APPROVAL")
                || status.contains("INPUT")
            {
                Phase::Waiting
            } else if status.contains("ERROR") || status.contains("FAIL") {
                Phase::Failed
            } else if status.contains("CANCEL") {
                Phase::Interrupted
            } else if status.ends_with("_IDLE") && !active {
                Phase::Done
            } else if active || status.contains("RUNNING") || status.contains("IN_PROGRESS") {
                Phase::Thinking
            } else {
                Phase::Idle
            };
            Ok((row.get::<_, String>(0)?, (row.get::<_, String>(1)?, phase)))
        })?;
        let mut signals = Vec::new();
        for record in rows {
            let (session, state) = record?;
            let phase = state.1;
            let changed = self.seen.get(&session) != Some(&state);
            self.seen.insert(session.clone(), state);
            if changed && (self.ready || matches!(phase, Phase::Thinking | Phase::Waiting)) {
                signals.push(Signal {
                    provider: Provider::Antigravity,
                    session,
                    terminal: false,
                    phase,
                    end: false,
                });
            }
        }
        self.ready = true;
        Ok(signals)
    }
}

/// Filesystem and SQLite work runs outside the window and input loops. A
/// slow disk can coalesce refresh requests without delaying the desktop.
pub struct Worker {
    wake: mpsc::SyncSender<()>,
    results: mpsc::Receiver<(bool, Vec<Signal>)>,
}
impl Worker {
    pub fn new() -> Self {
        let (wake, ticks) = mpsc::sync_channel(1);
        let (send, results) = mpsc::sync_channel(1);
        std::thread::spawn(move || {
            let mut r = Readers::new();
            let mut initial = true;
            while ticks.recv().is_ok() {
                let changes = r.poll();
                if (!changes.is_empty() || initial) && send.send((initial, changes)).is_err() {
                    break;
                }
                initial = false;
            }
        });
        Self { wake, results }
    }
    pub fn poll(&self) -> (bool, Vec<Signal>) {
        let batch = self.results.try_recv().unwrap_or_default();
        let _ = self.wake.try_send(());
        batch
    }
}

pub struct Readers {
    roots: Vec<PathBuf>,
    db: Option<PathBuf>,
    watcher: Option<notify::RecommendedWatcher>,
    watched: HashSet<PathBuf>,
    queue: Arc<Mutex<HashSet<PathBuf>>>,
    cursors: HashMap<PathBuf, Cursor>,
    pending: HashSet<PathBuf>,
    agy: Summaries,
    last_scan: Option<Instant>,
    last_heartbeat: Option<Instant>,
    last_db: Option<(SystemTime, Option<SystemTime>)>,
    start: SystemTime,
}

fn scan(dir: &Path, depth: u8, since: SystemTime, out: &mut HashSet<PathBuf>) {
    if depth == 0 {
        return;
    }
    let Ok(children) = fs::read_dir(dir) else {
        return;
    };
    for child in children.flatten() {
        let Ok(kind) = child.file_type() else {
            continue;
        };
        if kind.is_symlink() {
            continue;
        }
        let path = child.path();
        if kind.is_dir() {
            scan(&path, depth - 1, since, out)
        } else if log_type(&path).is_some()
            && child
                .metadata()
                .and_then(|m| m.modified())
                .is_ok_and(|t| t >= since)
        {
            out.insert(path);
        }
    }
}

impl Readers {
    pub fn new() -> Self {
        // Coalesce the same hot path rather than dropping new clients after a
        // fixed number of filesystem notifications.
        let queue = Arc::new(Mutex::new(HashSet::<PathBuf>::new()));
        let sender = queue.clone();
        let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            if let Ok(e) = res {
                if matches!(
                    e.kind,
                    EventKind::Create(_) | EventKind::Modify(_) | EventKind::Any
                ) {
                    for p in e.paths {
                        if log_type(&p).is_some() {
                            sender.lock().unwrap_or_else(|e| e.into_inner()).insert(p);
                        }
                    }
                }
            }
        })
        .ok();
        Self {
            roots: [home("CODEX_HOME", ".codex"), home("DSH_HOME", ".dsh")]
                .into_iter()
                .flatten()
                .map(|p| p.join("sessions"))
                .collect(),
            db: home("GEMINI_HOME", ".gemini")
                .map(|p| p.join("antigravity/conversation_summaries.db")),
            watcher,
            watched: HashSet::new(),
            queue,
            cursors: HashMap::new(),
            pending: HashSet::new(),
            agy: Summaries::default(),
            last_scan: None,
            last_heartbeat: None,
            last_db: None,
            start: SystemTime::now(),
        }
    }

    pub fn poll(&mut self) -> Vec<Signal> {
        let mut signals = Vec::new();
        let mut dirty = std::mem::take(&mut self.pending);
        let startup = self.last_scan.is_none();
        let interval = if self.watcher.is_some() && self.watched.len() == self.roots.len() {
            60
        } else {
            6
        };
        if self
            .last_scan
            .is_none_or(|i| i.elapsed() >= Duration::from_secs(interval))
        {
            let since = if startup {
                self.start - Duration::from_secs(90)
            } else {
                SystemTime::now() - Duration::from_secs(interval + 3)
            };
            for root in &self.roots {
                if !root.exists() {
                    continue;
                }
                if !self.watched.contains(root)
                    && self
                        .watcher
                        .as_mut()
                        .is_some_and(|w| w.watch(root, RecursiveMode::Recursive).is_ok())
                {
                    self.watched.insert(root.clone());
                }
                scan(root, 5, since, &mut dirty);
            }
            self.last_scan = Some(Instant::now());
            self.cursors.retain(|p, _| p.exists());
        }
        let queued = std::mem::take(&mut *self.queue.lock().unwrap_or_else(|e| e.into_inner()));
        dirty.extend(queued);
        for path in dirty {
            let cursor = self.cursors.entry(path.clone()).or_default();
            if let Ok(Some(s)) = cursor.read(&path, startup) {
                signals.push(s)
            }
            if cursor.pending {
                self.pending.insert(path);
            }
        }
        if self
            .last_heartbeat
            .is_none_or(|i| i.elapsed() >= Duration::from_millis(800))
        {
            self.last_heartbeat = Some(Instant::now());
            if let Some(path) = &self.db {
                if let Ok(mtime) = fs::metadata(path).and_then(|m| m.modified()) {
                    let stamp = (
                        mtime,
                        fs::metadata(path.with_extension("db-wal"))
                            .and_then(|m| m.modified())
                            .ok(),
                    );
                    if self.last_db != Some(stamp) {
                        if let Ok(mut out) = self.agy.read(path) {
                            signals.append(&mut out);
                            self.last_db = Some(stamp);
                        }
                    }
                }
            }
        }
        signals
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness::roster::{Roster, Target};
    use std::io::Write;
    use Phase::*;
    use Provider::*;

    fn workspace(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pdd-fixture-{}-{name}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn clean(dir: PathBuf) {
        for f in fs::read_dir(&dir).unwrap().flatten() {
            if f.file_type().unwrap().is_file() {
                fs::remove_file(f.path()).unwrap();
            }
        }
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn two_codex_files_same_cwd_partial_flush_do_not_cross_talk() {
        let dir = workspace("codex");
        let mut r = Roster::default();
        r.sync(
            vec![Target {
                provider: Codex,
                hwnd: 1,
                pid: 12,
            }],
            1,
            0,
            true,
        );
        for (sid, ty) in [("alpha", "task_started"), ("beta", "exec_approval_request")] {
            let path = dir.join(format!("rollout-{sid}.jsonl"));
            let mut file = fs::File::create(&path).unwrap();
            writeln!(file,r#"{{"type":"session_meta","payload":{{"cwd":"G:/same","id":"{sid}","source":"vscode"}}}}"#).unwrap();
            writeln!(
                file,
                r#"{{"type":"event_msg","payload":{{"type":"{ty}","message":"secret"}}}}"#
            )
            .unwrap();
            let mut cursor = Cursor::default();
            r.signal(cursor.read(&path, false).unwrap().unwrap(), 20);
            assert!(cursor.read(&path, false).unwrap().is_none());
            if sid == "alpha" {
                file.write_all(br#"{"type":"event_msg","payload":{"type":"task_"#)
                    .unwrap();
                assert!(cursor.read(&path, false).unwrap().is_none());
                file.write_all(b"complete\"}}\n").unwrap();
                r.signal(cursor.read(&path, false).unwrap().unwrap(), 30);
            }
        }
        assert_eq!(r.pets.len(), 2);
        assert_eq!((r.pets[0].phase, r.pets[1].phase), (Done, Waiting));
        let json = serde_json::to_string(&r.pets).unwrap();
        for word in ["G:/same", "alpha", "beta", "secret"] {
            assert!(!json.contains(word));
        }
        clean(dir);
    }

    #[test]
    fn deepseek_v4_independent_frames_and_incomplete_tail() {
        let dir = workspace("dsh");
        let path = dir.join("session.v4.jsonl.zstd");
        let mut cursor = Cursor::default();
        let mut file = fs::File::create(&path).unwrap();
        for (line, expected) in [
            (
                r#"{"type":"session","version":4,"id":"live","cwd":"G:/same","delegationDepth":0}"#,
                Idle,
            ),
            (r#"{"type":"turn/start","seq":1,"data":{}}"#, Thinking),
            (
                r#"{"type":"tool/call","seq":2,"data":{"name":"shell"}}"#,
                Tool,
            ),
            (r#"{"type":"approval/asked","seq":3,"data":{}}"#, Waiting),
            (
                r#"{"type":"turn/end","seq":4,"data":{"reason":{"kind":"error"}}}"#,
                Failed,
            ),
        ] {
            let data = zstd::encode_all(format!("{line}\n").as_bytes(), 1).unwrap();
            let cut = data.len() - 3;
            file.write_all(&data[..cut]).unwrap();
            assert!(cursor.read(&path, false).unwrap().is_none());
            file.write_all(&data[cut..]).unwrap();
            let event = cursor.read(&path, false).unwrap().unwrap();
            assert_eq!(event.phase, expected);
            assert_eq!(event.session, "live");
        }
        assert!(Cursor::default().read(&path, true).unwrap().is_none());
        drop(file);
        clean(dir);
    }

    #[test]
    fn antigravity_uses_metadata_only_and_excludes_subagents() {
        let dir = workspace("agy");
        let path = dir.join("conversation_summaries.db");
        let db = Connection::open(&path).unwrap();
        db.execute_batch("CREATE TABLE conversation_summaries(conversation_id,last_modified_time,status,not_fully_idle,killed,nesting_depth,parent_conversation_id);
            INSERT INTO conversation_summaries VALUES('past','1','CASCADE_RUN_STATUS_IDLE',0,0,0,NULL),('sub','2','RUNNING',1,0,1,'past');").unwrap();
        let mut reader = Summaries::default();
        assert!(reader.read(&path).unwrap().is_empty());
        for (status, expected) in [
            ("RUNNING", Thinking),
            ("WAITING_FOR_INPUT", Waiting),
            ("CASCADE_RUN_STATUS_IDLE", Done),
        ] {
            db.execute(
                "UPDATE conversation_summaries SET status = ? WHERE conversation_id='past'",
                [status],
            )
            .unwrap();
            let entries = reader.read(&path).unwrap();
            assert_eq!(entries.len(), 1);
            assert_eq!(entries[0].phase, expected);
            assert!(reader.read(&path).unwrap().is_empty());
        }
        drop(db);
        clean(dir);
    }

    #[test]
    fn antigravity_handles_a_large_active_set_and_old_waiters() {
        let dir = workspace("agy-bulk");
        let path = dir.join("conversation_summaries.db");
        let db = Connection::open(&path).unwrap();
        db.execute_batch("CREATE TABLE conversation_summaries(conversation_id,last_modified_time,status,not_fully_idle,killed,nesting_depth,parent_conversation_id);
          WITH RECURSIVE ids(n) AS (values(1) union all select n+1 from ids where n<10000)
          INSERT INTO conversation_summaries SELECT 'room-'||n,printf('%08d',n),case n when 1 then 'WAITING_FOR_INPUT' else 'RUNNING' end,1,0,0,null FROM ids;").unwrap();
        let mut reader = Summaries::default();
        let initial = reader.read(&path).unwrap();
        assert_eq!(initial.len(), 10000);
        assert_eq!(initial.iter().filter(|s| s.phase == Waiting).count(), 1);
        assert!(reader.read(&path).unwrap().is_empty());
        db.execute("UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_IDLE', not_fully_idle=0 WHERE conversation_id='room-1'",[]).unwrap();
        let delta = reader.read(&path).unwrap();
        assert_eq!(delta.len(), 1);
        assert_eq!(delta[0].phase, Done);
        drop(db);
        clean(dir);
    }

    #[test]
    fn skip_workers_and_broken_data() {
        assert!(identify(
            Codex,
            br#"{"type":"session_meta","payload":{"id":"worker","source":{"subagent":"review"}}}"#
        )
        .is_none());
        assert!(identify(
            Deepseek,
            br#"{"type":"session","version":4,"id":"child","delegationDepth":1}"#
        )
        .is_none());
        assert!(decode(Codex, b"invalid").is_none());
        assert!(decode(
            Deepseek,
            br#"{"type":"session/title","data":{"title":"ignore"}}"#
        )
        .is_none());
    }

    #[test]
    #[ignore = "Local acceptance probe, reports only aggregate counts"]
    fn installed_formats() {
        let mut r = Readers::new();
        for root in r.roots.clone() {
            let mut paths = HashSet::new();
            scan(&root, 5, SystemTime::UNIX_EPOCH, &mut paths);
            let mut parsed = 0;
            let mut excluded = 0;
            for path in &paths {
                let mut c = Cursor::default();
                c.read(path, false).unwrap();
                parsed += usize::from(c.id.is_some());
                excluded += usize::from(c.excluded);
            }
            println!(
                "readable {} subagents {} total {}",
                parsed,
                excluded,
                paths.len()
            );
            assert_eq!(parsed + excluded, paths.len());
            assert!(parsed > 0);
        }
        r.agy.read(&r.db.unwrap()).unwrap();
        assert!(r.agy.ready);
    }
}
