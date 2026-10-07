//! Persisted skill registry state: app-level source policy, import records,
//! suite-level invocation bindings and the last discovery cache. The file is
//! small, single-writer through a process-wide lock, and lives at
//! `<app-local-data>/skills/registry.json`.

use std::collections::BTreeMap;
use std::fs;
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
    #[serde(skip)]
    load_blocked: bool,
    #[serde(skip)]
    pub(crate) storage_diagnostic: Option<String>,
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
            load_blocked: false,
            storage_diagnostic: None,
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
            global_rows: raw.discovery.global_rows.into_iter().take(512).collect(),
            global_sources: raw.discovery.global_sources.into_iter().take(64).collect(),
        };
        next
    }

    pub(crate) fn load(root: &Path) -> Self {
        match root.symlink_metadata() {
            Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
                return Self::unavailable("skills-state-unsafe-root");
            }
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                return Self::unavailable("skills-state-unreadable");
            }
            _ => {}
        }
        let path = root.join(STATE_FILE);
        let metadata = match fs::symlink_metadata(&path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Self::default(),
            Err(_) => return Self::unavailable("skills-state-unreadable"),
        };
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            let mut state = Self::default();
            state.load_blocked = true;
            state.storage_diagnostic = Some("skills-state-unsafe-file".to_owned());
            return state;
        }
        if metadata.len() > 8 * 1024 * 1024 {
            let mut state = Self::default();
            state.load_blocked = true;
            state.storage_diagnostic = Some("skills-state-too-large".to_owned());
            return state;
        }
        use std::io::Read;
        let mut raw = String::new();
        if fs::File::open(&path)
            .and_then(|file| file.take(8 * 1024 * 1024 + 1).read_to_string(&mut raw))
            .is_err()
        {
            return Self::unavailable("skills-state-unreadable");
        }
        if raw.len() > 8 * 1024 * 1024 {
            return Self::unavailable("skills-state-too-large");
        }
        match serde_json::from_str::<SkillsState>(&raw) {
            Ok(state) if state.format == STATE_FORMAT && state.version == STATE_VERSION => {
                Self::sanitize(state)
            }
            Ok(_) => Self::blocked(root, "skills-state-unsupported-schema", raw.as_bytes()),
            Err(_) => Self::blocked(root, "skills-state-corrupt", raw.as_bytes()),
        }
    }

    pub(crate) fn save(&self, root: &Path) -> std::io::Result<()> {
        self.ensure_writable()?;
        let existing = Self::load(root);
        existing.ensure_writable()?;
        let create_root = !root.exists();
        fs::create_dir_all(root)?;
        #[cfg(unix)]
        if create_root {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(root, fs::Permissions::from_mode(0o700))?;
        }
        #[cfg(not(unix))]
        let _ = create_root;
        let path = root.join(STATE_FILE);
        let body = serde_json::to_vec_pretty(self)
            .map_err(|error| std::io::Error::other(error.to_string()))?;
        if body.len() > 8 * 1024 * 1024 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "skills-state-too-large",
            ));
        }
        if path
            .symlink_metadata()
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false)
        {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "skills-state-unsafe-file",
            ));
        }
        use std::io::Write;
        let mut temporary = tempfile::NamedTempFile::new_in(root)?;
        temporary.write_all(&body)?;
        temporary.as_file().sync_all()?;
        temporary.persist(&path).map_err(|error| error.error)?;
        #[cfg(unix)]
        fs::File::open(root)?.sync_all()?;
        Ok(())
    }

    pub(crate) fn ensure_writable(&self) -> std::io::Result<()> {
        if self.load_blocked {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                self.storage_diagnostic
                    .as_deref()
                    .unwrap_or("skills-state-load-blocked"),
            ));
        }
        Ok(())
    }

    fn unavailable(diagnostic: &str) -> Self {
        let mut state = Self::default();
        state.load_blocked = true;
        state.storage_diagnostic = Some(diagnostic.to_owned());
        state
    }

    fn blocked(root: &Path, diagnostic: &str, bytes: &[u8]) -> Self {
        use sha2::{Digest, Sha256};
        let hash = format!("{:x}", Sha256::digest(bytes));
        let quarantine = root.join(format!("{}.{}.quarantine", STATE_FILE, &hash[..16]));
        // Keep the source available for recovery/audit. A quarantined copy
        // plus `load_blocked` prevents mutation from silently replacing it.
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        if let Ok(mut file) = options.open(quarantine) {
            use std::io::Write;
            let _ = file.write_all(bytes).and_then(|_| file.sync_all());
        }
        Self::unavailable(diagnostic)
    }

    /// Effective invocation for one skill in one suite. The builtin project
    /// guide defaults to `auto`; other builtin skills default to `explicit`.
    /// Discovered global skills default to `auto` while the
    /// external source policy is on; imported skills remain `off` until the
    /// user opts them in. While the external source policy is off, `auto`
    /// downgrades to `explicit` for non-builtin skills so auto routing pauses
    /// without deleting anything.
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
            .unwrap_or(if builtin && skill_id == "builtin/zpet-guide" {
                INVOCATION_AUTO
            } else if builtin {
                INVOCATION_EXPLICIT
            } else if skill_id.starts_with("global:") && self.policy.external_discovery {
                INVOCATION_AUTO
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
