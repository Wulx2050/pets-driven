//! The renderer receives bounded group summaries and visible slots only.
//! Session details are pulled in pages and never carry the underlying log key.
use super::roster::{Kind, Phase, Provider, Resident, Roster, PROVIDERS};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const MAX_PER_TYPE: u32 = 64;
pub const PAGE: usize = 24;

#[derive(Clone, Debug, Serialize, Deserialize, Eq, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Limits {
    pub separate: bool,
    pub uniform: u32,
    pub by_type: BTreeMap<String, u32>,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            separate: false,
            uniform: 1,
            by_type: BTreeMap::new(),
        }
    }
}
impl Limits {
    pub fn validate(&mut self) {
        self.uniform = self.uniform.clamp(1, MAX_PER_TYPE);
        self.by_type.retain(|k, n| {
            *n = (*n).clamp(1, MAX_PER_TYPE);
            !k.is_empty() && k.len() <= 270
        });
    }
    fn get(&self, key: &str) -> usize {
        let n = if self.separate {
            self.by_type.get(key).copied().unwrap_or(self.uniform)
        } else {
            self.uniform
        };
        n.clamp(1, MAX_PER_TYPE) as usize
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Eq, PartialEq)]
pub struct Anchor {
    pub screen: u32,
    pub x: u32,
    pub y: u32,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq, Eq)]
pub struct Totals {
    idle: usize,
    thinking: usize,
    tool: usize,
    waiting: usize,
    done: usize,
    failed: usize,
    interrupted: usize,
}
impl Totals {
    fn add(&mut self, phase: Phase) {
        match phase {
            Phase::Idle => self.idle += 1,
            Phase::Thinking => self.thinking += 1,
            Phase::Tool => self.tool += 1,
            Phase::Waiting => self.waiting += 1,
            Phase::Done => self.done += 1,
            Phase::Failed => self.failed += 1,
            Phase::Interrupted => self.interrupted += 1,
        }
    }
}

fn priority(phase: Phase) -> u8 {
    match phase {
        Phase::Waiting => 6,
        Phase::Failed => 5,
        Phase::Tool => 4,
        Phase::Thinking => 3,
        Phase::Done => 2,
        Phase::Interrupted => 1,
        Phase::Idle => 0,
    }
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub key: String,
    pub name: Option<String>,
    pub count: usize,
    pub live: usize,
    pub shown: usize,
    pub pending: bool,
    pub totals: Totals,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Slot {
    pub id: String,
    pub source_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_id: Option<String>,
    pub group: String,
    pub provider: Option<Provider>,
    pub number: u32,
    pub kind: Kind,
    pub phase: Phase,
    pub pack: Option<String>,
    pub name: Option<String>,
    pub focusable: bool,
    pub count: usize,
    pub alerts: usize,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Desktop {
    pub pets: Vec<Slot>,
    pub groups: Vec<Group>,
    pub total: usize,
    pub live: usize,
    pub trials: usize,
}

#[derive(Deserialize, Default)]
pub struct Query {
    pub group: Option<String>,
    pub phase: Option<Phase>,
    #[serde(default)]
    pub attention: bool,
    pub number: Option<u32>,
    #[serde(default)]
    pub page: usize,
}

#[derive(Serialize)]
pub struct Members {
    pub rows: Vec<Slot>,
    pub total: usize,
    pub page: usize,
    pub pages: usize,
}

impl Slot {
    fn row(p: &Resident) -> Self {
        Self {
            id: p.id.clone(),
            source_id: p.id.clone(),
            group: p.group().to_owned(),
            provider: p.role,
            number: p.number,
            kind: p.kind,
            phase: p.phase,
            name: p.name.clone(),
            pack: p.pack.clone(),
            count: 1,
            focusable: p.focusable(),
            app_id: p.application.clone().or_else(|| {
                p.provider
                    .filter(|_| p.kind != Kind::Preview)
                    .map(|k| k.key().to_owned())
            }),
            alerts: usize::from(matches!(p.phase, Phase::Waiting | Phase::Failed)),
        }
    }
}
impl Roster {
    pub fn desktop(&self, limits: &Limits) -> Desktop {
        let mut out = Desktop {
            total: self.pets.len() + self.applications.len(),
            ..Desktop::default()
        };
        let mut groups: BTreeMap<&str, Vec<&Resident>> = BTreeMap::new();
        for pet in self.pets.iter().chain(&self.applications) {
            groups.entry(pet.group()).or_default().push(pet);
        }
        let mut groups = groups.into_iter().collect::<Vec<_>>();
        groups.sort_by_key(|(key, _)| PROVIDERS.iter().position(|p| p.key() == *key).unwrap_or(3));
        for (key, members) in groups {
            let shown = members
                .iter()
                .filter(|p| !p.hidden)
                .count()
                .min(limits.get(key));
            let mut group = Group {
                key: key.into(),
                name: members[0].name.clone(),
                count: members.len(),
                shown,
                live: 0,
                pending: false,
                totals: Totals::default(),
            };
            let mut lead = members
                .iter()
                .copied()
                .find(|p| !p.hidden)
                .unwrap_or(members[0]);
            let mut visible_count = 0;
            let mut alerts = 0;
            for pet in members.iter().copied() {
                group.totals.add(pet.phase);
                match pet.kind {
                    Kind::Preview => out.trials += 1,
                    Kind::Guest => {}
                    _ => {
                        group.live += 1;
                        group.pending |= pet.kind == Kind::Launch;
                    }
                }
                if pet.hidden {
                    continue;
                }
                let index = visible_count;
                visible_count += 1;
                // Slot 1 carries the overflow, with stable ties to avoid
                // switching focus every time a tool produces an event.
                if index == 0 || index >= shown {
                    if (priority(pet.phase), pet.focusable())
                        > (priority(lead.phase), lead.focusable())
                    {
                        lead = pet;
                    }
                    alerts += usize::from(matches!(pet.phase, Phase::Waiting | Phase::Failed));
                }
            }
            out.live += group.live;
            for (i, item) in members
                .iter()
                .copied()
                .filter(|p| !p.hidden)
                .take(shown)
                .enumerate()
            {
                let p = if i == 0 { lead } else { item };
                let count = if i == 0 { visible_count - shown + 1 } else { 1 };
                let mut slot = Slot::row(p);
                slot.id = format!("{key}#{}", i + 1);
                slot.count = count;
                if count > 1 {
                    slot.number = 1;
                }
                if i == 0 {
                    slot.alerts = alerts;
                }
                out.pets.push(slot);
            }
            out.groups.push(group);
        }
        out
    }

    pub fn members(&self, q: Query) -> Members {
        let matches = |p: &&Resident| {
            q.group.as_deref().is_none_or(|s| s == p.group())
                && q.phase.is_none_or(|f| f == p.phase)
                && (!q.attention || matches!(p.phase, Phase::Waiting | Phase::Failed))
                && q.number.is_none_or(|n| n == p.number)
        };
        let total = self
            .pets
            .iter()
            .chain(&self.applications)
            .filter(matches)
            .count();
        let pages = total.div_ceil(PAGE).max(1);
        let page = q.page.min(pages - 1);
        let rows = self
            .pets
            .iter()
            .chain(&self.applications)
            .filter(matches)
            .skip(page * PAGE)
            .take(PAGE)
            .map(Slot::row)
            .collect();
        Members {
            rows,
            total,
            page,
            pages,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::roster::{Signal, Target};
    use super::*;
    use Provider::*;
    fn event(provider: Provider, n: usize, phase: Phase) -> Signal {
        Signal {
            provider,
            session: format!("private-session-{n}"),
            phase,
            end: false,
            terminal: false,
        }
    }

    #[test]
    fn ten_thousand_sessions_share_one_slot_without_losing_identity_or_attention() {
        let start = std::time::Instant::now();
        let mut r = Roster::default();
        r.sync(
            vec![Target {
                provider: Codex,
                hwnd: 12,
                pid: 1,
            }],
            12,
            0,
            true,
        );
        let limits = Limits::default();
        for i in 0..10000 {
            r.signal(event(Codex, i, Phase::Thinking), 100);
        }
        let first = r.desktop(&limits);
        assert_eq!(first.pets.len(), 1);
        assert_eq!(first.pets[0].count, 10000);
        r.signal(event(Codex, 9974, Phase::Failed), 110);
        r.signal(event(Codex, 7113, Phase::Waiting), 120);
        r.signal(event(Codex, 7222, Phase::Done), 130);
        let projected = r.desktop(&limits);
        assert_eq!(projected.pets[0].id, first.pets[0].id);
        assert_eq!(projected.pets[0].phase, Phase::Waiting);
        assert_eq!(projected.pets[0].alerts, 2);
        assert_eq!(projected.groups[0].totals.thinking, 9997);
        let needed = r.members(Query {
            group: Some("codex".into()),
            attention: true,
            ..Query::default()
        });
        assert_eq!(needed.total, 2);
        assert!(needed
            .rows
            .iter()
            .all(|r| matches!(r.phase, Phase::Waiting | Phase::Failed)));
        let page = r.members(Query {
            phase: Some(Phase::Waiting),
            ..Query::default()
        });
        assert_eq!(page.total, 1);
        assert_eq!(page.rows[0].id, projected.pets[0].source_id);
        assert!(r.focus_target(&page.rows[0].id).is_some());
        let tail = r.members(Query {
            page: usize::MAX,
            ..Query::default()
        });
        assert_eq!(tail.pages, 417);
        assert_eq!(tail.rows.len(), 16);
        let json = serde_json::to_string(&projected).unwrap();
        assert!(!json.contains("private-session"));
        assert!(json.len() < 1024);
        let single = r.members(Query {
            number: Some(9999),
            ..Query::default()
        });
        assert_eq!(single.rows.len(), 1);
        for i in 0..10000 {
            r.signal(event(Codex, i, Phase::Done), 151);
        }
        assert_eq!(r.desktop(&limits).groups[0].totals.done, 10000);
        for i in 0..9999 {
            let mut e = event(Codex, i, Phase::Done);
            e.end = true;
            r.signal(e, 200);
        }
        r.signal(event(Codex, 9999, Phase::Waiting), 240);
        assert_eq!(r.pets.len(), 1);
        assert_eq!(r.pets[0].phase, Phase::Waiting);
        println!("10000 starts, updates, page filters and retirements: {:?}, {} bytes in desktop projection",start.elapsed(),json.len());
    }

    #[test]
    fn unified_then_individual_limits_apply_per_role_and_guest_pack() {
        let mut r = Roster::default();
        for provider in PROVIDERS {
            for n in 0..4 {
                r.signal(event(provider, n, Phase::Thinking), 1);
            }
        }
        for key in ["petdex:a", "petdex:b"] {
            for _ in 0..3 {
                r.guest(key.into(), "Same name".into(), 1);
            }
        }
        assert_eq!(r.splashes.len(), 3);
        let mut limits = Limits::default();
        let a = r.desktop(&limits);
        assert_eq!((a.pets.len(), a.total, a.live), (5, 18, 12));
        limits.uniform = 2;
        assert_eq!(r.desktop(&limits).pets.len(), 10);
        limits.separate = true;
        limits.by_type.insert("codex".into(), 4);
        limits.by_type.insert("antigravity".into(), 1);
        limits.by_type.insert("petdex:b".into(), 3);
        let b = r.desktop(&limits);
        assert_eq!(
            b.groups.iter().map(|g| g.shown).collect::<Vec<_>>(),
            vec![4, 1, 2, 2, 3]
        );
        assert_eq!(b.pets.iter().map(|p| p.count).sum::<usize>(), 18);
        assert_eq!(a.pets[0].id, b.pets[0].id);
        let page = r.members(Query {
            group: Some("petdex:b".into()),
            ..Query::default()
        });
        assert_eq!(page.total, 3);
        limits.separate = false;
        limits.uniform = 0;
        limits.validate();
        assert_eq!(r.desktop(&limits), a);
        r.dismiss(&b.pets[1].source_id, 100);
        r.signal(event(Codex, 1, Phase::Failed), 140);
        assert_eq!(r.desktop(&limits).live, 11);
    }
}
