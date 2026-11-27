//! Private companion memory. MEMORY.md is the sole current body; metadata only
//! carries CAS, migration and one undo preimage. No generic file-tool access.
//!
//! Commit protocol: persist a bounded redo intent (the commit point), replace
//! MEMORY.md, replace metadata, then remove intent. Each replacement is synced.
//! A reader always finishes an existing intent before returning a snapshot.
//! Thus a process interruption cannot expose a new body with an old revision.
//! Before the intent is durable a cancellation leaves the previous state intact;
//! after it is durable the committed edit survives cancellation/restart.
use super::files;
use crate::commands::preferences::{
    CommitOutcome, CommitRequest, LoadStatus, PreferencesMutationIdentity, PreferencesStore,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};
use tauri::WebviewWindow;

pub(crate) const LIMIT: usize = 4000;
const MAX_RECORD: usize = 96 * 1024;
static MEMORY_LOCK: Mutex<()> = Mutex::new(());
const BODY: &str = "MEMORY.md";
const META: &str = "memory-state.json";
const INTENT: &str = "memory-intent.json";
const ABSENT: &str = "memory-absent.json";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemorySnapshot {
    pub suite_id: String,
    pub content: String,
    pub revision: u64,
    pub last_change_id: Option<String>,
    pub used: usize,
    pub limit: usize,
    pub can_undo: bool,
    pub initialized: bool,
}
#[derive(Clone, Debug)]
pub(crate) enum MemoryOperation {
    Replace { content: String },
    Add { content: String },
    Patch { target: String, content: String },
    Remove { target: String },
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Undo {
    change_id: String,
    content: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Metadata {
    version: u8,
    revision: u64,
    last_change_id: String,
    sha256: String,
    migration: String,
    undo: Option<Undo>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Record {
    content: String,
    metadata: Metadata,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Intent {
    version: u8,
    previous: Option<Record>,
    next: Record,
}

fn new_id() -> String {
    let mut bytes = [0u8; 16];
    use ring::rand::SecureRandom;
    ring::rand::SystemRandom::new()
        .fill(&mut bytes)
        .expect("OS randomness");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn secret_pattern() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| Regex::new(r"(?i)api[_-]?key|access[_-]?token|authorization|bearer\s+[a-z0-9._-]+|password\s*[:=]|secret\s*[:=]|token\s*[:=]|sk-[a-z0-9_-]{12,}|ghp_[a-z0-9_]{12,}|xox[baprs]-[a-z0-9-]{12,}|eyj[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+|-----begin\s+(?:rsa\s+)?private\s+key-----").unwrap())
}
pub(crate) fn validate_content(content: &str) -> Result<String, String> {
    let content = content.replace("\r\n", "\n");
    if content
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
    {
        return Err("memory-invalid-text".into());
    }
    if content.chars().count() > LIMIT {
        return Err("memory-capacity-exceeded".into());
    }
    if secret_pattern().is_match(&content) {
        return Err("memory-sensitive-content".into());
    }
    Ok(content)
}
fn directory(root: &Path, suite_id: &str) -> Result<PathBuf, String> {
    if !super::valid_id(suite_id) {
        return Err("invalid-suite-id".into());
    }
    Ok(root
        .join("assistant")
        .join(files::hash(suite_id.as_bytes()))
        .join("context"))
}
fn exists(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(_) => {
            files::inspect(path).map_err(str::to_owned)?;
            Ok(true)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(_) => Err("memory-io-error".into()),
    }
}
fn ensure_directory(root: &Path, suite_id: &str) -> Result<PathBuf, String> {
    files::create_parents(&root.join(".memory-root-anchor"), || false).map_err(str::to_owned)?;
    files::private_directory(root).map_err(str::to_owned)?;
    sync_directory(root.parent().ok_or("memory-invalid-path")?)?;
    let dir = directory(root, suite_id)?;
    for path in [
        root.join("assistant"),
        dir.parent().unwrap().to_path_buf(),
        dir.clone(),
    ] {
        files::private_directory(&path).map_err(str::to_owned)?;
        sync_directory(path.parent().ok_or("memory-invalid-path")?)?;
    }
    Ok(dir)
}
fn sync_directory(dir: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        fs::File::open(dir)
            .and_then(|file| file.sync_all())
            .map_err(|_| "memory-sync-failed".to_owned())?;
    }
    #[cfg(not(unix))]
    {
        let _ = dir;
    }
    Ok(())
}
fn read_text(path: &Path, max: usize) -> Result<String, String> {
    let info = files::inspect(path).map_err(str::to_owned)?;
    if info.directory || info.len > max as u64 {
        return Err("memory-invalid-record".into());
    }
    let (bytes, _) = files::read_expected_bytes(path, Some(&info), max).map_err(str::to_owned)?;
    String::from_utf8(bytes).map_err(|_| "memory-invalid-text".into())
}
fn atomic_write(dir: &Path, name: &str, content: &[u8]) -> Result<(), String> {
    atomic_write_checked(dir, name, content, &|| true)
}
fn atomic_write_checked(
    dir: &Path,
    name: &str,
    content: &[u8],
    still_valid: &dyn Fn() -> bool,
) -> Result<(), String> {
    let pinned = files::Directory::open(dir).map_err(str::to_owned)?;
    let path = dir.join(name);
    if exists(&path)? && files::inspect(&path).map_err(str::to_owned)?.directory {
        return Err("memory-invalid-record".into());
    } // refuses links and nonregular objects
    fault(&format!("atomic:{name}:before-temp"))?;
    let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "memory-io-error")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        temp.as_file()
            .set_permissions(fs::Permissions::from_mode(0o600))
            .map_err(|_| "memory-io-error")?;
    }
    temp.write_all(content)
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|_| "memory-io-error")?;
    fault(&format!("atomic:{name}:after-temp"))?;
    pinned.validate().map_err(str::to_owned)?;
    let _ = exists(&path)?;
    if !still_valid() {
        return Err("cancelled".into());
    }
    persist_synced(temp, &path, &pinned)?;
    fault(&format!("atomic:{name}:after-replace"))?;
    pinned.validate().map_err(str::to_owned)?;
    sync_directory(dir)
}
// On Windows a replacement must request write-through; syncing the temporary
// file alone does not make its new directory name durable. Unix syncs the parent
// after rename. Both paths keep the complete intent available for recovery.
fn persist_synced(
    temp: tempfile::NamedTempFile,
    path: &Path,
    pinned: &files::Directory,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let _ = pinned; // Windows Directory pins all ancestors without delete sharing.
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{
            MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
        };
        let from: Vec<u16> = temp
            .path()
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();
        let to: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        if unsafe {
            MoveFileExW(
                from.as_ptr(),
                to.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        } == 0
        {
            return Err("memory-io-error".into());
        }
        drop(temp); // the source name has moved; failed cleanup is harmless
        Ok(())
    }
    #[cfg(unix)]
    {
        let source = temp
            .path()
            .file_name()
            .and_then(|v| v.to_str())
            .ok_or("memory-invalid-path")?;
        let target = path
            .file_name()
            .and_then(|v| v.to_str())
            .ok_or("memory-invalid-path")?;
        pinned
            .replace_temporary(source, target)
            .map_err(str::to_owned)?;
        drop(temp);
        Ok(())
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = pinned;
        temp.persist(path)
            .map(|_| ())
            .map_err(|_| "memory-io-error".into())
    }
}
fn write_json(dir: &Path, name: &str, value: &impl Serialize) -> Result<(), String> {
    let encoded = serde_json::to_vec(value).map_err(|_| "memory-invalid-record")?;
    if encoded.len() > MAX_RECORD {
        return Err("memory-invalid-record".into());
    }
    atomic_write(dir, name, &encoded)
}
fn validate_record(record: &Record) -> Result<(), String> {
    if validate_content(&record.content)? != record.content
        || record.metadata.version != 1
        || (record.metadata.revision == 0 || record.metadata.revision > 9_007_199_254_740_991)
        || record.metadata.last_change_id.is_empty()
        || record.metadata.sha256 != files::hash(record.content.as_bytes())
        || !matches!(
            record.metadata.migration.as_str(),
            "legacy-present" | "legacy-empty" | "absent" | "restored"
        )
    {
        return Err("memory-integrity-error".into());
    }
    if let Some(undo) = &record.metadata.undo {
        if undo.change_id != record.metadata.last_change_id
            || validate_content(&undo.content)? != undo.content
        {
            return Err("memory-integrity-error".into());
        }
    }
    Ok(())
}
fn remove_intent(dir: &Path) -> Result<(), String> {
    files::inspect(&dir.join(INTENT)).map_err(str::to_owned)?;
    fs::remove_file(dir.join(INTENT)).map_err(|_| "memory-io-error")?;
    sync_directory(dir)
}
fn recover(dir: &Path) -> Result<(), String> {
    if !exists(&dir.join(INTENT))? {
        return Ok(());
    }
    let intent: Intent = serde_json::from_str(&read_text(&dir.join(INTENT), MAX_RECORD)?)
        .map_err(|_| "memory-invalid-intent")?;
    if intent.version != 1 {
        return Err("memory-invalid-intent".into());
    }
    validate_record(&intent.next)?;
    if let Some(previous) = &intent.previous {
        validate_record(previous)?;
        if intent.next.metadata.revision != previous.metadata.revision + 1 {
            return Err("memory-invalid-intent".into());
        }
    } else if intent.next.metadata.revision != 1 {
        return Err("memory-invalid-intent".into());
    }
    atomic_write(dir, BODY, intent.next.content.as_bytes())?;
    write_json(dir, META, &intent.next.metadata)?;
    remove_intent(dir)
}
fn load(dir: &Path) -> Result<Option<Record>, String> {
    // Missing memory is legitimate; an unsafe existing ancestor is a read failure.
    files::existing_ancestor(dir).map_err(str::to_owned)?;
    if !exists(dir)? {
        return Ok(None);
    }
    files::Directory::open(dir).map_err(str::to_owned)?;
    recover(dir)?;
    let has_meta = exists(&dir.join(META))?;
    let has_body = exists(&dir.join(BODY))?;
    if !has_meta && !has_body {
        return Ok(None);
    }
    if !has_meta || !has_body {
        return Err("memory-incomplete-state".into());
    }
    let metadata: Metadata = serde_json::from_str(&read_text(&dir.join(META), MAX_RECORD)?)
        .map_err(|_| "memory-invalid-record")?;
    let record = Record {
        content: read_text(&dir.join(BODY), LIMIT * 4)?,
        metadata,
    };
    validate_record(&record)?;
    Ok(Some(record))
}
// A missing legacy field is a durable migration outcome too. This bodyless
// marker prevents a stale preferences client from reviving it before the first
// real memory edit, while backups can still omit an untouched default pet.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Absence {
    version: u8,
    state: String,
}
fn absent_migrated(dir: &Path) -> Result<bool, String> {
    if !exists(&dir.join(ABSENT))? {
        return Ok(false);
    }
    let marker: Absence = serde_json::from_str(&read_text(&dir.join(ABSENT), 128)?)
        .map_err(|_| "memory-invalid-migration")?;
    if marker.version != 1 || marker.state != "absent" {
        return Err("memory-invalid-migration".into());
    }
    Ok(true)
}
fn snapshot(suite_id: &str, record: Option<&Record>) -> MemorySnapshot {
    MemorySnapshot {
        suite_id: suite_id.into(),
        content: record.map(|r| r.content.clone()).unwrap_or_default(),
        revision: record.map(|r| r.metadata.revision).unwrap_or(0),
        last_change_id: record.map(|r| r.metadata.last_change_id.clone()),
        used: record.map(|r| r.content.chars().count()).unwrap_or(0),
        limit: LIMIT,
        can_undo: record.is_some_and(|r| r.metadata.undo.is_some()),
        initialized: record.is_some(),
    }
}
fn canonical(local_root: &Path, suite_id: &str) -> Result<(u64, Value), String> {
    let (revision, preferences) = match PreferencesStore::new(local_root).load() {
        LoadStatus::Ready {
            revision,
            preferences,
        } => (revision, preferences),
        _ => return Err("memory-canonical-unavailable".into()),
    };
    let suites = preferences["suiteLibrary"]["suites"]
        .as_array()
        .ok_or("memory-canonical-unavailable")?;
    let mut ids = HashSet::new();
    for suite in suites {
        let id = suite["id"]
            .as_str()
            .filter(|id| super::valid_id(id))
            .ok_or("memory-canonical-unavailable")?;
        if !ids.insert(id) {
            return Err("memory-canonical-unavailable".into());
        }
    }
    if !ids.contains(suite_id) {
        return Err("suite-removed".into());
    }
    Ok((revision, preferences))
}
fn legacy(preferences: &Value, suite_id: &str) -> Option<String> {
    preferences["suiteLibrary"]["suites"]
        .as_array()?
        .iter()
        .find(|s| s["id"].as_str() == Some(suite_id))?["aiPersona"]["memorySummary"]
        .as_str()
        .map(str::to_owned)
}
fn verified_migration_backup(dir: &Path, preferences: &Value) -> Result<(), String> {
    let encoded = serde_json::to_vec(preferences).map_err(|_| "memory-migration-backup-failed")?;
    let name = format!(
        "memory-migration-preferences-{}.json",
        files::hash(&encoded)
    );
    let name = name.as_str();
    if !exists(&dir.join(name))? {
        atomic_write(dir, name, &encoded)?;
    }
    let backup = read_text(&dir.join(name), 8 * 1024 * 1024)?;
    let saved: Value =
        serde_json::from_str(&backup).map_err(|_| "memory-migration-backup-failed")?;
    if saved != *preferences {
        return Err("memory-migration-backup-conflict".into());
    }
    Ok(())
}
fn commit(
    dir: &Path,
    previous: Option<Record>,
    next: Record,
    still_valid: impl Fn() -> bool,
) -> Result<(), String> {
    validate_record(&next)?;
    if !still_valid() {
        return Err("cancelled".into());
    }
    fault("before-intent")?;
    let intent = serde_json::to_vec(&Intent {
        version: 1,
        previous,
        next: next.clone(),
    })
    .map_err(|_| "memory-invalid-record")?;
    if intent.len() > MAX_RECORD {
        return Err("memory-invalid-record".into());
    }
    atomic_write_checked(dir, INTENT, &intent, &still_valid)?; // durable commit point
    fault("after-intent")?;
    atomic_write(dir, BODY, next.content.as_bytes())?;
    fault("after-body")?;
    write_json(dir, META, &next.metadata)?;
    fault("after-metadata")?;
    remove_intent(dir)?;
    fault("after-cleanup")?;
    Ok(())
}
fn make_record(
    content: String,
    previous: Option<&Record>,
    migration: &str,
    undo: bool,
    change_id: String,
) -> Result<Record, String> {
    let revision = previous.map_or(Ok(1), |r| {
        r.metadata
            .revision
            .checked_add(1)
            .filter(|v| *v <= 9_007_199_254_740_991)
            .ok_or("memory-revision-exhausted")
    })?;
    Ok(Record {
        metadata: Metadata {
            version: 1,
            revision,
            last_change_id: change_id.clone(),
            sha256: files::hash(content.as_bytes()),
            migration: migration.into(),
            undo: if undo {
                Some(Undo {
                    change_id,
                    content: previous.map(|r| r.content.clone()).unwrap_or_default(),
                })
            } else {
                None
            },
        },
        content,
    })
}
fn cleanup_legacy(local_root: &Path, suite_id: &str) -> Result<(), String> {
    // Never take the preferences writer while holding lifecycle or memory locks.
    for _ in 0..4 {
        let (revision, mut prefs) = canonical(local_root, suite_id)?;
        let suite = prefs["suiteLibrary"]["suites"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|s| s["id"].as_str() == Some(suite_id))
            .unwrap();
        let mut removed = suite["aiPersona"]
            .as_object_mut()
            .is_some_and(|persona| persona.remove("memorySummary").is_some());
        // Top-level persona is the active-suite projection, not a second memory
        // owner. Retire its old field in the same versioned preferences commit.
        if prefs["suiteLibrary"]["activeSuiteId"].as_str() == Some(suite_id) {
            removed |= prefs["aiPersona"]
                .as_object_mut()
                .is_some_and(|persona| persona.remove("memorySummary").is_some());
        }
        if !removed {
            return Ok(());
        }
        let fingerprint = files::hash(
            serde_json::to_string(&prefs)
                .map_err(|_| "memory-invalid-record")?
                .as_bytes(),
        );
        let operation_id = format!("memory-migrate-{}", new_id());
        match PreferencesStore::new(local_root).commit(&CommitRequest {
            expected_revision: revision,
            operation_id: &operation_id,
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: Some(suite_id.into()),
                fingerprint,
            },
            next_preferences: &prefs,
        }) {
            CommitOutcome::Committed { .. } | CommitOutcome::AlreadyCommitted { .. } => {
                return Ok(())
            }
            CommitOutcome::RevisionConflict { .. } => continue,
            _ => return Err("memory-legacy-cleanup-failed".into()),
        }
    }
    Err("memory-legacy-cleanup-conflict".into())
}

pub(crate) fn read_for_suite(
    root: &Path,
    local_root: &Path,
    suite_id: &str,
) -> Result<MemorySnapshot, String> {
    let value = {
        let _lifecycle = crate::commands::suite_lifecycle::read_guard();
        let (_, prefs) = canonical(local_root, suite_id)?;
        let _lock = MEMORY_LOCK.lock().map_err(|_| "memory-state-unavailable")?;
        let dir = directory(root, suite_id)?;
        let mut current = load(&dir)?;
        if current.is_none() && !absent_migrated(&dir)? {
            if let Some(old) = legacy(&prefs, suite_id) {
                let content = validate_content(&old)?;
                let dir = ensure_directory(root, suite_id)?;
                verified_migration_backup(&dir, &prefs)?;
                let migration = if content.is_empty() {
                    "legacy-empty"
                } else {
                    "legacy-present"
                };
                let record = make_record(content, None, migration, false, new_id())?;
                canonical(local_root, suite_id)?;
                commit(&dir, None, record.clone(), || true)?;
                current = Some(record);
            } else {
                let dir = ensure_directory(root, suite_id)?;
                write_json(
                    &dir,
                    ABSENT,
                    &Absence {
                        version: 1,
                        state: "absent".into(),
                    },
                )?;
            }
        }
        snapshot(suite_id, current.as_ref())
    };
    // New storage already wins even when retirement of the old field needs a
    // retry. Report cleanup failures explicitly; never resume reading it.
    cleanup_legacy(local_root, suite_id)?;
    Ok(value)
}
fn changed_content(previous: &str, operation: MemoryOperation) -> Result<String, String> {
    let result = match operation {
        MemoryOperation::Replace { content } => content,
        MemoryOperation::Add { content } => {
            let content = validate_content(&content)?;
            if content.trim().is_empty() {
                return Err("memory-empty-content".into());
            }
            if previous.is_empty() {
                content
            } else {
                format!("{previous}\n\n{content}")
            }
        }
        MemoryOperation::Patch { target, content } => replace_unique(previous, &target, &content)?,
        MemoryOperation::Remove { target } => replace_unique(previous, &target, "")?,
    };
    validate_content(&result)
}
fn replace_unique(previous: &str, target: &str, replacement: &str) -> Result<String, String> {
    if target.is_empty() {
        return Err("memory-empty-target".into());
    }
    let matches = previous
        .char_indices()
        .filter(|(index, _)| previous[*index..].starts_with(target))
        .count();
    if matches == 0 {
        return Err("memory-target-not-found".into());
    }
    if matches != 1 {
        return Err("memory-ambiguous-target".into());
    }
    Ok(previous.replacen(target, replacement, 1))
}
pub(crate) fn apply_for_suite(
    root: &Path,
    local_root: &Path,
    suite_id: &str,
    expected_revision: u64,
    operation: MemoryOperation,
    still_valid: impl Fn() -> bool,
) -> Result<MemorySnapshot, String> {
    read_for_suite(root, local_root, suite_id)?;
    let _lifecycle = crate::commands::suite_lifecycle::read_guard();
    canonical(local_root, suite_id)?;
    let _lock = MEMORY_LOCK.lock().map_err(|_| "memory-state-unavailable")?;
    let dir = directory(root, suite_id)?;
    let previous = load(&dir)?;
    if previous.as_ref().map_or(0, |r| r.metadata.revision) != expected_revision {
        return Err("memory-revision-conflict".into());
    }
    let content = changed_content(
        previous.as_ref().map_or("", |r| r.content.as_str()),
        operation,
    )?;
    if previous.as_ref().is_some_and(|r| r.content == content) {
        return Ok(snapshot(suite_id, previous.as_ref()));
    }
    let dir = ensure_directory(root, suite_id)?;
    let migration = previous
        .as_ref()
        .map_or("absent", |r| r.metadata.migration.as_str());
    let next = make_record(content, previous.as_ref(), migration, true, new_id())?;
    canonical(local_root, suite_id)?;
    commit(&dir, previous, next.clone(), still_valid)?;
    Ok(snapshot(suite_id, Some(&next)))
}
pub(crate) fn undo_for_suite(
    root: &Path,
    local_root: &Path,
    suite_id: &str,
    expected_revision: u64,
    last_change_id: &str,
) -> Result<MemorySnapshot, String> {
    read_for_suite(root, local_root, suite_id)?;
    let _lifecycle = crate::commands::suite_lifecycle::read_guard();
    canonical(local_root, suite_id)?;
    let _lock = MEMORY_LOCK.lock().map_err(|_| "memory-state-unavailable")?;
    let dir = directory(root, suite_id)?;
    let previous = load(&dir)?.ok_or("memory-undo-unavailable")?;
    if previous.metadata.revision != expected_revision
        || previous.metadata.last_change_id != last_change_id
    {
        return Err("memory-revision-conflict".into());
    }
    let undo = previous
        .metadata
        .undo
        .as_ref()
        .ok_or("memory-undo-unavailable")?;
    let next = make_record(
        undo.content.clone(),
        Some(&previous),
        &previous.metadata.migration,
        false,
        new_id(),
    )?;
    canonical(local_root, suite_id)?;
    commit(&dir, Some(previous), next.clone(), || true)?;
    Ok(snapshot(suite_id, Some(&next)))
}

/// Native transaction reconciliation only; caller must establish ownership.
pub(crate) fn read_snapshot(root: &Path, suite_id: &str) -> Result<MemorySnapshot, String> {
    let _lock = MEMORY_LOCK.lock().map_err(|_| "memory-state-unavailable")?;
    let current = load(&directory(root, suite_id)?)?;
    Ok(snapshot(suite_id, current.as_ref()))
}

/// Restore staging only: caller owns the import transaction and lifecycle gate.
/// Fresh IDs only. This intentionally does not accept a path from the archive.
pub(crate) fn restore_new(
    root: &Path,
    suite_id: &str,
    content: &str,
    last_change_id: &str,
) -> Result<MemorySnapshot, String> {
    let content = validate_content(content)?;
    if last_change_id.is_empty() || last_change_id.len() > 128 {
        return Err("memory-invalid-change-id".into());
    }
    let _lock = MEMORY_LOCK.lock().map_err(|_| "memory-state-unavailable")?;
    let dir = directory(root, suite_id)?;
    if load(&dir)?.is_some() {
        return Err("memory-restore-target-exists".into());
    }
    let dir = ensure_directory(root, suite_id)?;
    let next = make_record(content, None, "restored", false, last_change_id.into())?;
    commit(&dir, None, next.clone(), || true)?;
    Ok(snapshot(suite_id, Some(&next)))
}
pub(crate) fn remove_unpublished(
    root: &Path,
    suite_id: &str,
    expected_last_change_id: &str,
) -> Result<(), String> {
    let _lock = MEMORY_LOCK.lock().map_err(|_| "memory-state-unavailable")?;
    let dir = directory(root, suite_id)?;
    let Some(current) = load(&dir)? else {
        return Ok(());
    };
    if current.metadata.last_change_id != expected_last_change_id
        || current.metadata.revision != 1
        || current.metadata.migration != "restored"
        || current.metadata.undo.is_some()
    {
        return Err("memory-restore-cleanup-conflict".into());
    }
    // Move the complete unpublished context out of the live name atomically.
    // A crash cannot leave half a body/metadata pair for the next reconciliation.
    let parent = dir.parent().ok_or("memory-invalid-path")?;
    let tombstone = parent.join(format!(
        "memory-rollback-{}",
        files::hash(expected_last_change_id.as_bytes())
    ));
    if exists(&tombstone)? {
        return Err("memory-restore-cleanup-conflict".into());
    }
    files::Directory::open(parent).map_err(str::to_owned)?;
    fs::rename(&dir, &tombstone).map_err(|_| "memory-io-error")?;
    sync_directory(parent)?;
    fs::remove_dir_all(&tombstone).map_err(|_| "memory-io-error")?;
    sync_directory(parent)
}

/// (assistant 私有目录所在的 application support 根, canonical preferences 所在的
/// 用户 data 根)。自 ZP-2026-0181 起两者不再同处 Tauri 的 data root。
fn root_paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let assistant_root = crate::profile::app_support::data_dir(app)
        .map_err(|_| "memory-data-dir-unavailable".to_owned())?;
    let data_root = crate::profile::Profile::detect()
        .map(|profile| profile.data_root())
        .map_err(|_| "memory-data-dir-unavailable".to_owned())?;
    Ok((assistant_root, data_root))
}
#[tauri::command]
pub(crate) fn assistant_memory_read(
    app: tauri::AppHandle,
    window: WebviewWindow,
    suite_id: String,
) -> Result<MemorySnapshot, String> {
    if !matches!(
        window.label(),
        "pet-console" | "pet-chat" | "pet-quick-input"
    ) {
        return Err("caller-window-not-allowed".into());
    }
    let (root, local) = root_paths(&app)?;
    read_for_suite(&root, &local, &suite_id)
}
#[tauri::command]
pub(crate) fn assistant_memory_write(
    app: tauri::AppHandle,
    window: WebviewWindow,
    suite_id: String,
    content: String,
    expected_revision: u64,
) -> Result<MemorySnapshot, String> {
    if window.label() != "pet-console" {
        return Err("caller-window-not-allowed".into());
    }
    let (root, local) = root_paths(&app)?;
    apply_for_suite(
        &root,
        &local,
        &suite_id,
        expected_revision,
        MemoryOperation::Replace { content },
        || true,
    )
}
#[tauri::command]
pub(crate) fn assistant_memory_undo(
    app: tauri::AppHandle,
    window: WebviewWindow,
    suite_id: String,
    expected_revision: u64,
    last_change_id: String,
) -> Result<MemorySnapshot, String> {
    if window.label() != "pet-console" {
        return Err("caller-window-not-allowed".into());
    }
    let (root, local) = root_paths(&app)?;
    undo_for_suite(&root, &local, &suite_id, expected_revision, &last_change_id)
}

#[cfg(not(test))]
fn fault(_: &str) -> Result<(), String> {
    Ok(())
}
#[cfg(test)]
thread_local! { static FAULT: std::cell::RefCell<Option<&'static str>> = const {std::cell::RefCell::new(None)}; }
#[cfg(test)]
fn fault(step: &str) -> Result<(), String> {
    if FAULT.with(|f| *f.borrow() == Some(step)) {
        Err("memory-injected-failure".into())
    } else {
        Ok(())
    }
}
#[cfg(test)]
mod tests;
