//! Persisted skill registry state: app-level source policy, import records,
//! suite-level invocation bindings and the last discovery cache. The file is
//! small, single-writer through a process-wide lock, and lives at
//! `<app-local-data>/skills/registry.json`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::constants::{
    valid_invocation as invocation_is_valid, INVOCATION_AUTO, INVOCATION_EXPLICIT, INVOCATION_OFF,
    STATE_FILE, STATE_FORMAT, STATE_VERSION,
};

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PolicyState {
    #[serde(default)]
    pub(crate) external_discovery: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImportRecord {
    pub(crate) skill_id: String,
    pub(crate) name: String,
    pub(crate) origin_path: String,
    pub(crate) mode: String,
    pub(crate) imported_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiscoveryCache {
    #[serde(default)]
    pub(crate) scanned_at: u64,
    #[serde(default)]
    pub(crate) global_rows: Vec<Value>,
    #[serde(default)]
    pub(crate) global_sources: Vec<Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BindingEntry {
    pub(crate) skill_id: String,
    pub(crate) invocation: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SkillsState {
    pub(crate) format: String,
    pub(crate) version: u64,
    #[serde(default)]
    pub(crate) policy: PolicyState,
    #[serde(default)]
    pub(crate) imports: Vec<ImportRecord>,
    #[serde(default)]
    pub(crate) bindings: BTreeMap<String, Vec<BindingEntry>>,
    #[serde(default)]
    pub(crate) discovery: DiscoveryCache,
}

impl Default for SkillsState {
    fn default() -> Self {
        Self {
            format: STATE_FORMAT.to_owned(),
            version: STATE_VERSION,
            policy: PolicyState::default(),
            imports: Vec::new(),
            bindings: BTreeMap::new(),
            discovery: DiscoveryCache::default(),
        }
    }
}

impl SkillsState {
    fn sanitize(raw: SkillsState) -> Self {
        let mut next = Self::default();
        next.policy.external_discovery = raw.policy.external_discovery;
        next.imports = raw
            .imports
            .into_iter()
            .filter(|record| {
                !record.skill_id.is_empty()
                    && record.skill_id.len() <= 192
                    && !record.name.is_empty()
                    && record.name.len() <= 96
                    && !record.origin_path.is_empty()
                    && record.origin_path.len() <= 1024
                    && matches!(record.mode.as_str(), "copy" | "symlink")
                    && record.skill_id.starts_with("import/")
            })
            .take(128)
            .collect();
        for (suite_id, entries) in raw.bindings {
            if suite_id.is_empty()
                || suite_id.len() > 160
                || !suite_id
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
            {
                continue;
            }
            let cleaned: Vec<BindingEntry> = entries
                .into_iter()
                .filter(|entry| {
                    !entry.skill_id.is_empty()
                        && entry.skill_id.len() <= 192
                        && invocation_is_valid(&entry.invocation)
                })
                .take(512)
                .collect();
            if !cleaned.is_empty() {
                next.bindings.insert(suite_id, cleaned);
            }
        }
        next.discovery = DiscoveryCache {
            scanned_at: raw.discovery.scanned_at.min(4_102_444_800_000),
            global_rows: raw
                .discovery
                .global_rows
                .into_iter()
                .take(512)
                .collect(),
            global_sources: raw
                .discovery
                .global_sources
                .into_iter()
                .take(64)
                .collect(),
        };
        next
    }

    pub(crate) fn load(root: &Path) -> Self {
        let path = root.join(STATE_FILE);
        let Ok(raw) = std::fs::read_to_string(&path) else {
            return Self::default();
        };
        match serde_json::from_str::<SkillsState>(&raw) {
            Ok(state) if state.format == STATE_FORMAT && state.version == STATE_VERSION => {
                Self::sanitize(state)
            }
            _ => Self::default(),
        }
    }

    pub(crate) fn save(&self, root: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(root)?;
        let path = root.join(STATE_FILE);
        let body = serde_json::to_vec_pretty(self)
            .map_err(|error| std::io::Error::other(error.to_string()))?;
        std::fs::write(path, body)
    }

    /// Effective invocation for one skill in one suite. Builtin skills default
    /// to `explicit`; everything else defaults to `off`. While the external
    /// source policy is off, `auto` downgrades to `explicit` for non-builtin
    /// skills so auto routing pauses without deleting anything.
    pub(crate) fn effective_invocation(
        &self,
        suite_id: &str,
        skill_id: &str,
        builtin: bool,
    ) -> &'static str {
        let bound = self
            .bindings
            .get(suite_id)
            .and_then(|entries| {
                entries
                    .iter()
                    .find(|entry| entry.skill_id == skill_id)
                    .map(|entry| entry.invocation.as_str())
            })
            .unwrap_or(if builtin {
                INVOCATION_EXPLICIT
            } else {
                INVOCATION_OFF
            });
        match bound {
            INVOCATION_AUTO if !self.policy.external_discovery && !builtin => INVOCATION_EXPLICIT,
            INVOCATION_OFF => INVOCATION_OFF,
            INVOCATION_EXPLICIT => INVOCATION_EXPLICIT,
            INVOCATION_AUTO => INVOCATION_AUTO,
            _ => INVOCATION_OFF,
        }
    }

    pub(crate) fn set_binding(&mut self, suite_id: &str, skill_id: &str, invocation: &str) {
        let entries = self.bindings.entry(suite_id.to_owned()).or_default();
        entries.retain(|entry| entry.skill_id != skill_id);
        // `off` bindings persist too: an explicit disable must survive for
        // builtin skills whose implicit default is `explicit`.
        entries.push(BindingEntry {
            skill_id: skill_id.to_owned(),
            invocation: invocation.to_owned(),
        });
    }

    /// Drops bindings for suites that no longer exist in the library so the
    /// map cannot grow unbounded across pet deletions. Wired in Phase 2 with
    /// the import lifecycle; kept beside the state it guards.
    #[allow(dead_code)]
    pub(crate) fn prune_bindings(&mut self, live_suite_ids: &std::collections::HashSet<String>) {
        self.bindings
            .retain(|suite_id, _| live_suite_ids.contains(suite_id));
    }
}

pub(crate) fn registry_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

pub(crate) fn registry_root(app_data_root: &Path) -> PathBuf {
    app_data_root.join(super::constants::SKILLS_DIRECTORY)
}
