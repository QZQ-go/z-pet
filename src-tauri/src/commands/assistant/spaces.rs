//! 助理空间管理（ZP-2026-0154）：只读发现、归属对账与安全定位。
//!
//! 与 `suite()` 分离：这里不初始化目录、不写 `state.json`、不修改权限或任务。
//! 归属由「完整 canonical 套组集合 + 空间目录事实」派生：
//! - 当前 canonical 中套组 ID 的 `SHA-256` 命中目录键 → `attached`；
//! - canonical 可读且目录键不再命中，但空间记录 / 任务记录能验证原 suite ID
//!   → `preserved`；
//! - canonical 不可读、记录损坏或无法验证 → `unconfirmed`，不冒充已删除。
//!
//! `space.json` 是 0155 在 canonical 提交边界写下的身份保全 sidecar；读侧把
//! 它当作恢复信息，不用它推翻当前 canonical 名称，也不会自动覆盖损坏记录。

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use tauri::WebviewWindow;
use tauri_plugin_opener::OpenerExt;

use super::files::{self, Directory};
use super::{app_root, reader};
use crate::commands::preferences::{LoadStatus, PreferencesStore};

const SPACE_METADATA_FILE: &str = "space.json";
const SPACE_METADATA_VERSION: u8 = 1;
const SPACE_METADATA_MAX_BYTES: u64 = 64 * 1024;
const TASK_STATE_MAX_BYTES: u64 = 4 * 1024 * 1024;
/// 一次列举的空间目录预算；超出后返回 `truncated`，不假装是完整清单。
const MAX_SPACES: usize = 500;
const ACTIVITY_MAX_ENTRIES: usize = 160;
const ACTIVITY_MAX_FILES: usize = 80;
const ACTIVITY_MAX_DEPTH: u32 = 6;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SuiteSpaceProbe {
    /// `exists` / `absent` / `unknown`。只有真实可定位的目录才是 `exists`。
    status: &'static str,
    space_id: String,
    /// 可安全定位时的绝对路径；无法验证时为空，不用推测值补齐。
    location: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SpaceSummary {
    space_id: String,
    short_id: String,
    suite_id: Option<String>,
    /// canonical 名称优先；保留项使用最后已知名称；无法确认时为空。
    name: Option<String>,
    /// `attached` / `preserved` / `unconfirmed`
    ownership: &'static str,
    /// 低敏原因码，例如 `canonical-unavailable`、`metadata-corrupt`。
    reason: Option<&'static str>,
    workspace_path: Option<String>,
    /// 目录内文件的最大修改时间（有证据才返回），不是登记或扫描时间。
    last_activity_at: Option<u64>,
    /// `exact` / `partial` / `unknown`
    activity_coverage: &'static str,
    /// sidecar 登记时间（毫秒），仅作登记事实展示。
    registered_at: Option<u64>,
    /// 目录身份验证通过、可以只读查看 / 打开。
    viewable: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SpaceList {
    /// `ready` / `unavailable`
    canonical: &'static str,
    revision: Option<u64>,
    spaces: Vec<SpaceSummary>,
    truncated: bool,
    /// 目录存在但无法安全读取或定位的条目数。
    unreadable_count: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SpaceSnapshot {
    space_id: String,
    suite_id: Option<String>,
    name: Option<String>,
    ownership: &'static str,
    reason: Option<&'static str>,
    workspace_path: String,
    files: Vec<super::WorkspaceFile>,
    files_truncated: bool,
    tasks: Vec<super::Task>,
    /// `ready` / `missing` / `unreadable`。损坏状态不阻止文件取回。
    task_state: &'static str,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredSpaceMetadata {
    schema_version: u8,
    space_id: String,
    original_suite_id: String,
    #[serde(default)]
    last_known_name: String,
    #[serde(default)]
    registered_at: String,
}

enum SpaceMetadata {
    Missing,
    Valid {
        suite_id: String,
        name: String,
        registered_at: Option<u64>,
    },
    /// 保留原始记录不覆盖；原因码用于界面说明。
    Invalid(&'static str),
}

struct CanonicalIndex {
    status: &'static str,
    revision: Option<u64>,
    /// 目录键（`SHA-256(suiteId)`）→（suiteId, 名称）
    by_hash: HashMap<String, (String, String)>,
    suite_ids: HashSet<String>,
}

struct InspectedSpace {
    space_id: String,
    suite_id: Option<String>,
    name: Option<String>,
    ownership: &'static str,
    reason: Option<&'static str>,
    workspace_path: Option<PathBuf>,
    last_activity_at: Option<u64>,
    activity_coverage: &'static str,
    registered_at: Option<u64>,
    viewable: bool,
}

pub(super) struct FileScan {
    pub(super) files: Vec<super::WorkspaceFile>,
    pub(super) truncated: bool,
}

/// 有界文件扫描：目录与文件都走描述符固定的 `Directory` / `inspect`，
/// 不追随链接，超出预算时如实标记部分结果。
pub(super) fn scan_files(
    workspace: &Path,
    max_files: usize,
    max_entries: usize,
    max_depth: u32,
) -> FileScan {
    let mut files = Vec::new();
    let mut stack = vec![(workspace.to_owned(), 0u32)];
    let mut visited = 0usize;
    let mut truncated = false;
    'outer: while let Some((path, depth)) = stack.pop() {
        if depth > max_depth || visited > max_entries {
            truncated = true;
            break;
        }
        let Ok(dir) = Directory::open(&path) else {
            truncated = true;
            continue;
        };
        let Ok(names) = dir.entries() else {
            truncated = true;
            continue;
        };
        for name in names {
            visited += 1;
            if visited > max_entries {
                truncated = true;
                break 'outer;
            }
            let path = path.join(&name);
            let Ok(info) = files::inspect(&path) else {
                truncated = true;
                continue;
            };
            if info.directory {
                stack.push((path, depth + 1));
            } else {
                let modified_at = std::fs::metadata(&path)
                    .ok()
                    .and_then(|metadata| metadata.modified().ok())
                    .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |duration| duration.as_millis() as u64);
                files.push(super::WorkspaceFile {
                    path: path.to_string_lossy().into_owned(),
                    name,
                    bytes: info.len,
                    modified_at,
                });
                if files.len() >= max_files {
                    truncated = true;
                    break 'outer;
                }
            }
        }
    }
    FileScan { files, truncated }
}

/// canonical 完整可读且目标 suite 已不在集合中 → `Ok(true)`。
/// canonical 不可读、未初始化或损坏时返回 `Err(())`：未知不等于已删除，
/// 调用方不能据此停止任务或标记保留。
pub(super) fn suite_removed_status(local_root: &Path, suite_id: &str) -> Result<bool, ()> {
    match PreferencesStore::new(local_root).load() {
        LoadStatus::Ready { preferences, .. } => {
            let present = preferences["suiteLibrary"]["suites"]
                .as_array()
                .is_some_and(|suites| {
                    suites
                        .iter()
                        .any(|suite| suite["id"].as_str() == Some(suite_id))
                });
            Ok(!present)
        }
        _ => Err(()),
    }
}

/// 任务边界使用的保守判定：只有确认移除才返回 true，避免 canonical 暂时
/// 不可读时误停正在进行的任务。
pub(crate) fn suite_removed(local_root: &Path, suite_id: &str) -> bool {
    matches!(suite_removed_status(local_root, suite_id), Ok(true))
}

fn valid_space_id(space_id: &str) -> bool {
    space_id.len() == 64
        && space_id
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

fn space_root(app_data_root: &Path) -> PathBuf {
    app_data_root.join("assistant")
}

fn space_directory(app_data_root: &Path, space_id: &str) -> PathBuf {
    space_root(app_data_root).join(space_id)
}

fn short_id(space_id: &str) -> String {
    space_id.chars().take(8).collect()
}

fn canonical_index(local_root: &Path) -> CanonicalIndex {
    let (status, revision, preferences) = match PreferencesStore::new(local_root).load() {
        LoadStatus::Ready {
            revision,
            preferences,
        } => ("ready", Some(revision), Some(preferences)),
        _ => ("unavailable", None, None),
    };
    let mut by_hash = HashMap::new();
    let mut suite_ids = HashSet::new();
    if let Some(suites) = preferences
        .as_ref()
        .and_then(|value| value.get("suiteLibrary"))
        .and_then(|library| library.get("suites"))
        .and_then(Value::as_array)
    {
        for suite in suites {
            let Some(id) = suite.get("id").and_then(Value::as_str) else {
                continue;
            };
            let name = suite
                .get("name")
                .and_then(Value::as_str)
                .filter(|name| !name.trim().is_empty())
                .unwrap_or(id)
                .to_owned();
            suite_ids.insert(id.to_owned());
            by_hash.insert(super::files::hash(id.as_bytes()), (id.to_owned(), name));
        }
    }
    CanonicalIndex {
        status,
        revision,
        by_hash,
        suite_ids,
    }
}

fn read_metadata(space_directory: &Path) -> SpaceMetadata {
    let path = space_directory.join(SPACE_METADATA_FILE);
    let identity = match files::inspect(&path) {
        Ok(identity) => identity,
        Err("not-found") => return SpaceMetadata::Missing,
        Err(_) => return SpaceMetadata::Invalid("metadata-unreadable"),
    };
    if identity.directory {
        return SpaceMetadata::Invalid("metadata-not-a-file");
    }
    if identity.len > SPACE_METADATA_MAX_BYTES {
        return SpaceMetadata::Invalid("metadata-too-large");
    }
    let text = match files::read_expected(&path, None) {
        Ok((text, _)) => text,
        Err(_) => return SpaceMetadata::Invalid("metadata-unreadable"),
    };
    let record = match serde_json::from_str::<StoredSpaceMetadata>(&text) {
        Ok(record) => record,
        Err(_) => return SpaceMetadata::Invalid("metadata-corrupt"),
    };
    if record.schema_version != SPACE_METADATA_VERSION {
        return SpaceMetadata::Invalid("metadata-unsupported");
    }
    if record.space_id
        != space_directory
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default()
    {
        return SpaceMetadata::Invalid("metadata-mismatch");
    }
    if super::files::hash(record.original_suite_id.as_bytes()) != record.space_id {
        return SpaceMetadata::Invalid("metadata-mismatch");
    }
    let registered_at = chrono::DateTime::parse_from_rfc3339(&record.registered_at)
        .ok()
        .map(|value| value.timestamp_millis().max(0) as u64);
    SpaceMetadata::Valid {
        suite_id: record.original_suite_id,
        name: record.last_known_name,
        registered_at,
    }
}

/// 任务记录里的 suiteId 只作候选：必须验证 `SHA-256(id)` 与目录键一致。
fn verified_task_suite_id(space_directory: &Path, space_id: &str) -> Result<Option<String>, ()> {
    let path = space_directory.join("state.json");
    let identity = match files::inspect(&path) {
        Ok(identity) => identity,
        Err("not-found") => return Ok(None),
        Err(_) => return Err(()),
    };
    if identity.directory || identity.len > TASK_STATE_MAX_BYTES {
        return Err(());
    }
    let text = files::read_expected(&path, None).map_err(|_| ())?.0;
    let value: Value = serde_json::from_str(&text).map_err(|_| ())?;
    let Some(tasks) = value.get("tasks").and_then(Value::as_array) else {
        return Ok(None);
    };
    let mut candidates = HashSet::new();
    for task in tasks {
        let Some(id) = task.get("suiteId").and_then(Value::as_str) else {
            continue;
        };
        if super::files::hash(id.as_bytes()) == space_id {
            candidates.insert(id.to_owned());
        }
    }
    Ok(candidates.into_iter().next())
}

fn inspect_space(
    app_data_root: &Path,
    space_id: &str,
    canonical: &CanonicalIndex,
) -> Option<InspectedSpace> {
    let directory = space_directory(app_data_root, space_id);
    let metadata = match std::fs::symlink_metadata(&directory) {
        Ok(metadata) => metadata,
        // 列举与读取之间的竞态：目录消失时按不存在处理，不报告为损坏。
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return None,
        Err(_) => {
            return Some(InspectedSpace {
                space_id: space_id.to_owned(),
                suite_id: None,
                name: None,
                ownership: "unconfirmed",
                reason: Some("space-unreadable"),
                workspace_path: None,
                last_activity_at: None,
                activity_coverage: "unknown",
                registered_at: None,
                viewable: false,
            })
        }
    };
    if metadata.file_type().is_symlink() {
        return Some(InspectedSpace {
            space_id: space_id.to_owned(),
            suite_id: None,
            name: None,
            ownership: "unconfirmed",
            reason: Some("unsafe-space"),
            workspace_path: None,
            last_activity_at: None,
            activity_coverage: "unknown",
            registered_at: None,
            viewable: false,
        });
    }
    // 普通文件占用哈希目录不是可管理的空间；直接忽略，不当作保留项。
    if !metadata.is_dir() {
        return None;
    }
    if Directory::open(&directory).is_err() {
        return Some(InspectedSpace {
            space_id: space_id.to_owned(),
            suite_id: None,
            name: None,
            ownership: "unconfirmed",
            reason: Some("space-unreadable"),
            workspace_path: None,
            last_activity_at: None,
            activity_coverage: "unknown",
            registered_at: None,
            viewable: false,
        });
    }

    let workspace = directory.join("workspace");
    let (workspace_path, workspace_scanned) = if Directory::open(&workspace).is_ok() {
        (workspace, true)
    } else {
        (directory.clone(), false)
    };

    let record = read_metadata(&directory);
    let (record_suite_id, record_name, registered_at) = match &record {
        SpaceMetadata::Valid {
            suite_id,
            name,
            registered_at,
        } => (Some(suite_id.clone()), Some(name.clone()), *registered_at),
        _ => (None, None, None),
    };

    let mut suite_id = None;
    let mut name = None;
    let mut ownership = "unconfirmed";
    let mut reason = match record {
        SpaceMetadata::Missing => None,
        SpaceMetadata::Valid { .. } => None,
        SpaceMetadata::Invalid(code) => Some(code),
    };

    if let Some((id, canonical_name)) = canonical.by_hash.get(space_id) {
        // 现存套组优先：sidecar 只保留为恢复信息，不能推翻当前名称。
        suite_id = Some(id.clone());
        name = Some(canonical_name.clone());
        ownership = "attached";
    } else if canonical.status == "ready" {
        match record_suite_id {
            Some(id) => {
                suite_id = Some(id);
                name = record_name.filter(|value| !value.trim().is_empty());
                ownership = "preserved";
            }
            None => match verified_task_suite_id(&directory, space_id) {
                Ok(Some(id)) if !canonical.suite_ids.contains(&id) => {
                    suite_id = Some(id);
                    ownership = "preserved";
                }
                _ => {
                    reason = Some(reason.unwrap_or("owner-unverified"));
                }
            },
        }
    } else {
        // canonical 不可读：可以展示已登记名称，但不能声称原套组已移除。
        reason = Some("canonical-unavailable");
        name = record_name.filter(|value| !value.trim().is_empty());
    }

    let (last_activity_at, activity_coverage) = if workspace_scanned {
        let scan = scan_files(
            &workspace_path,
            ACTIVITY_MAX_FILES,
            ACTIVITY_MAX_ENTRIES,
            ACTIVITY_MAX_DEPTH,
        );
        (
            scan.files
                .iter()
                .map(|file| file.modified_at)
                .max()
                .filter(|at| *at > 0),
            if scan.truncated { "partial" } else { "exact" },
        )
    } else {
        (None, "unknown")
    };

    Some(InspectedSpace {
        space_id: space_id.to_owned(),
        suite_id,
        name,
        ownership,
        reason,
        workspace_path: Some(workspace_path),
        last_activity_at,
        activity_coverage,
        registered_at,
        viewable: true,
    })
}

fn summarize(inspected: &InspectedSpace) -> SpaceSummary {
    SpaceSummary {
        space_id: inspected.space_id.clone(),
        short_id: short_id(&inspected.space_id),
        suite_id: inspected.suite_id.clone(),
        name: inspected.name.clone(),
        ownership: inspected.ownership,
        reason: inspected.reason,
        workspace_path: inspected
            .workspace_path
            .as_ref()
            .map(|path| path.to_string_lossy().into_owned()),
        last_activity_at: inspected.last_activity_at,
        activity_coverage: inspected.activity_coverage,
        registered_at: inspected.registered_at,
        viewable: inspected.viewable,
    }
}

fn ownership_rank(ownership: &str) -> u8 {
    match ownership {
        "attached" => 0,
        "preserved" => 1,
        _ => 2,
    }
}

fn enumerate_space_dirs(root: &Path) -> Result<(Vec<String>, bool), String> {
    let entries = match std::fs::read_dir(root) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok((Vec::new(), false))
        }
        Err(_) => return Err("space-root-unavailable".to_owned()),
    };
    let mut names = Vec::new();
    let mut truncated = false;
    for entry in entries {
        let Ok(entry) = entry else {
            truncated = true;
            continue;
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        if !valid_space_id(&name) {
            continue;
        }
        names.push(name);
        if names.len() > MAX_SPACES {
            names.pop();
            truncated = true;
            break;
        }
    }
    names.sort();
    Ok((names, truncated))
}

pub(super) fn list_spaces(app_data_root: &Path, local_root: &Path) -> Result<SpaceList, String> {
    let canonical = canonical_index(local_root);
    let (names, truncated) = enumerate_space_dirs(&space_root(app_data_root))?;
    let mut spaces: Vec<SpaceSummary> = names
        .iter()
        .filter_map(|name| {
            inspect_space(app_data_root, name, &canonical).map(|value| summarize(&value))
        })
        .collect();
    spaces.sort_by(|left, right| {
        ownership_rank(left.ownership)
            .cmp(&ownership_rank(right.ownership))
            .then_with(|| match (&left.name, &right.name) {
                (Some(a), Some(b)) => a.to_lowercase().cmp(&b.to_lowercase()),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => std::cmp::Ordering::Equal,
            })
            .then_with(|| left.space_id.cmp(&right.space_id))
    });
    let unreadable_count = spaces.iter().filter(|space| !space.viewable).count() as u32;
    Ok(SpaceList {
        canonical: canonical.status,
        revision: canonical.revision,
        spaces,
        truncated,
        unreadable_count,
    })
}

pub(super) fn probe_suite_space(app_data_root: &Path, suite_id: &str) -> SuiteSpaceProbe {
    let space_id = super::files::hash(suite_id.as_bytes());
    let directory = space_directory(app_data_root, &space_id);
    let metadata = match std::fs::symlink_metadata(&directory) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return SuiteSpaceProbe {
                status: "absent",
                space_id,
                location: None,
            }
        }
        Err(_) => {
            return SuiteSpaceProbe {
                status: "unknown",
                space_id,
                location: None,
            }
        }
    };
    if metadata.file_type().is_symlink()
        || !metadata.is_dir()
        || Directory::open(&directory).is_err()
    {
        return SuiteSpaceProbe {
            status: "unknown",
            space_id,
            location: None,
        };
    }
    let location = if Directory::open(&directory.join("workspace")).is_ok() {
        directory.join("workspace")
    } else {
        directory
    };
    SuiteSpaceProbe {
        status: "exists",
        space_id,
        location: Some(location.to_string_lossy().into_owned()),
    }
}

fn map_space_error(code: &'static str) -> String {
    match code {
        "not-found" => "space-not-found".to_owned(),
        "symlink-or-invalid-directory" | "symlink-not-supported" => "unsafe-space".to_owned(),
        "scan-budget-exceeded" => "space-too-large".to_owned(),
        other => other.to_owned(),
    }
}

fn read_tasks(space_directory: &Path) -> (Vec<super::Task>, &'static str) {
    let path = space_directory.join("state.json");
    let identity = match files::inspect(&path) {
        Ok(identity) => identity,
        Err("not-found") => return (Vec::new(), "missing"),
        Err(_) => return (Vec::new(), "unreadable"),
    };
    if identity.directory || identity.len > TASK_STATE_MAX_BYTES {
        return (Vec::new(), "unreadable");
    }
    let text = match files::read_expected(&path, None) {
        Ok((text, _)) => text,
        Err(_) => return (Vec::new(), "unreadable"),
    };
    let stored = match serde_json::from_str::<super::Stored>(&text) {
        Ok(stored) => stored,
        Err(_) => return (Vec::new(), "unreadable"),
    };
    if stored.version != 1 {
        return (Vec::new(), "unreadable");
    }
    // 只读投影不能声称仍有一个正在运行的任务：把活动态显示为已中断，
    // 但不改写磁盘上的原始记录。
    let mut tasks = stored.tasks;
    for task in &mut tasks {
        if matches!(
            task.status.as_str(),
            "running" | "waiting-approval" | "waiting-host"
        ) {
            task.status = "interrupted".to_owned();
            task.approval = None;
            task.host_request = None;
        }
    }
    tasks.reverse();
    (tasks, "ready")
}

pub(super) fn space_snapshot(
    app_data_root: &Path,
    local_root: &Path,
    space_id: &str,
) -> Result<SpaceSnapshot, String> {
    if !valid_space_id(space_id) {
        return Err("invalid-space-id".to_owned());
    }
    let canonical = canonical_index(local_root);
    let inspected = inspect_space(app_data_root, space_id, &canonical)
        .ok_or_else(|| "space-not-found".to_owned())?;
    if !inspected.viewable {
        return Err("unsafe-space".to_owned());
    }
    let directory = space_directory(app_data_root, space_id);
    let workspace = directory.join("workspace");
    let workspace_ready = Directory::open(&workspace).is_ok();
    let (files, files_truncated) = if workspace_ready {
        let scan = scan_files(&workspace, 100, files::MAX_SCAN, 20);
        let mut files = scan.files;
        files.sort_by(|left, right| {
            right
                .modified_at
                .cmp(&left.modified_at)
                .then_with(|| left.name.cmp(&right.name))
        });
        (files, scan.truncated)
    } else {
        (Vec::new(), false)
    };
    let (tasks, task_state) = read_tasks(&directory);
    Ok(SpaceSnapshot {
        space_id: inspected.space_id,
        suite_id: inspected.suite_id,
        name: inspected.name,
        ownership: inspected.ownership,
        reason: inspected.reason,
        workspace_path: inspected
            .workspace_path
            .map(|path| path.to_string_lossy().into_owned())
            .unwrap_or_else(|| directory.to_string_lossy().into_owned()),
        files,
        files_truncated,
        tasks,
        task_state,
    })
}

/// 单空间只读视图仍按当前 canonical 判定归属；canonical 由调用方显式提供根目录。
fn resolve_space_directory(app_data_root: &Path, space_id: &str) -> Result<PathBuf, String> {
    if !valid_space_id(space_id) {
        return Err("invalid-space-id".to_owned());
    }
    let directory = space_directory(app_data_root, space_id);
    Directory::open(&directory).map_err(map_space_error)?;
    Ok(directory)
}

fn resolve_space_location(app_data_root: &Path, space_id: &str) -> Result<PathBuf, String> {
    let directory = resolve_space_directory(app_data_root, space_id)?;
    let workspace = directory.join("workspace");
    if Directory::open(&workspace).is_ok() {
        return Ok(workspace);
    }
    Ok(directory)
}

#[tauri::command]
pub(crate) fn assistant_spaces_list(
    app: tauri::AppHandle,
    window: WebviewWindow,
) -> Result<SpaceList, String> {
    if window.label() != "pet-console" {
        return Err("assistant-window-not-allowed".into());
    }
    let app_data_root = app_root(&app)?;
    // canonical preferences 在用户 profile 的 data 根（ZP-2026-0181）。
    let local_root = crate::profile::Profile::detect()
        .map(|profile| profile.data_root())
        .map_err(|_| "preferences-unavailable".to_owned())?;
    list_spaces(&app_data_root, &local_root)
}

#[tauri::command]
pub(crate) fn assistant_suite_space_probe(
    app: tauri::AppHandle,
    window: WebviewWindow,
    suite_id: String,
) -> Result<SuiteSpaceProbe, String> {
    if window.label() != "pet-console" {
        return Err("assistant-window-not-allowed".into());
    }
    if !super::valid_id(&suite_id) {
        return Err("invalid-suite-id".into());
    }
    Ok(probe_suite_space(&app_root(&app)?, &suite_id))
}

#[tauri::command]
pub(crate) fn assistant_space_snapshot(
    app: tauri::AppHandle,
    window: WebviewWindow,
    space_id: String,
) -> Result<SpaceSnapshot, String> {
    reader(&window)?;
    let app_data_root = app_root(&app)?;
    // canonical preferences 在用户 profile 的 data 根（ZP-2026-0181）。
    let local_root = crate::profile::Profile::detect()
        .map(|profile| profile.data_root())
        .map_err(|_| "preferences-unavailable".to_owned())?;
    space_snapshot(&app_data_root, &local_root, &space_id)
}

#[tauri::command]
pub(crate) fn assistant_space_open_folder(
    app: tauri::AppHandle,
    window: WebviewWindow,
    space_id: String,
) -> Result<(), String> {
    if !matches!(window.label(), "pet-console" | "pet-assistant-space") {
        return Err("assistant-window-not-allowed".into());
    }
    let location = resolve_space_location(&app_root(&app)?, &space_id)?;
    app.opener()
        .open_path(location.to_string_lossy(), None::<&str>)
        .map_err(|_| "open-failed".to_owned())
}

fn checked_space_file(app_data_root: &Path, space_id: &str, path: &str) -> Result<PathBuf, String> {
    let workspace = resolve_space_directory(app_data_root, space_id)?.join("workspace");
    if Directory::open(&workspace).is_err() {
        return Err("workspace-unavailable".to_owned());
    }
    let workspace = files::absolute(".", &workspace).map_err(str::to_owned)?;
    let target = files::absolute(path, &workspace).map_err(str::to_owned)?;
    if !target.starts_with(&workspace) {
        return Err("invalid-path".to_owned());
    }
    files::inspect(&target).map_err(str::to_owned)?;
    if !files::safe_to_open(&target) {
        return Err("unsupported-file-type".to_owned());
    }
    Ok(target)
}

#[tauri::command]
pub(crate) fn assistant_space_open_result(
    app: tauri::AppHandle,
    window: WebviewWindow,
    space_id: String,
    path: String,
) -> Result<(), String> {
    reader(&window)?;
    let target = checked_space_file(&app_root(&app)?, &space_id, &path)?;
    app.opener()
        .open_path(target.to_string_lossy(), None::<&str>)
        .map_err(|_| "open-failed".to_owned())
}

#[tauri::command]
pub(crate) fn assistant_space_reveal_result(
    app: tauri::AppHandle,
    window: WebviewWindow,
    space_id: String,
    path: String,
) -> Result<(), String> {
    reader(&window)?;
    let target = checked_space_file(&app_root(&app)?, &space_id, &path)?;
    app.opener()
        .reveal_item_in_dir(target)
        .map_err(|_| "open-failed".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::preferences::{
        InitializeDefaultOutcome, InitializeDefaultRequest, PreferencesStore,
    };
    use serde_json::json;

    struct Fixture {
        root: PathBuf,
        app_data: PathBuf,
        local: PathBuf,
    }

    impl Fixture {
        fn new(tag: &str) -> Self {
            // macOS 的 temp_dir 位于 /var（符号链接）：Directory 的逐级 no-follow
            // 打开要求真实路径，与 assistant 其他测试一样先 canonicalize。
            let root = std::env::temp_dir()
                .canonicalize()
                .unwrap()
                .join(format!("zpet-spaces-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let app_data = root.join("app-data");
            let local = root.join("app-local");
            std::fs::create_dir_all(&app_data).unwrap();
            std::fs::create_dir_all(&local).unwrap();
            Self {
                root,
                app_data,
                local,
            }
        }

        fn store(&self) -> PreferencesStore {
            PreferencesStore::new(&self.local)
        }

        fn canonical(&self, suites: &[(&str, &str)]) -> u64 {
            let value = json!({
                "dividerPercent": 50,
                "suiteLibrary": {
                    "activeSuiteId": suites.first().map(|(id, _)| *id).unwrap_or_default(),
                    "suites": suites
                        .iter()
                        .map(|(id, name)| json!({ "id": id, "name": name }))
                        .collect::<Vec<_>>(),
                },
            });
            match self.store().initialize_default(&InitializeDefaultRequest {
                install_preferences: &value,
            }) {
                InitializeDefaultOutcome::Ready { revision } => revision,
                InitializeDefaultOutcome::StorageFailure => panic!("canonical init failed"),
            }
        }

        fn space(&self, suite_id: &str) -> PathBuf {
            let directory = space_directory(
                &self.app_data,
                &super::super::files::hash(suite_id.as_bytes()),
            );
            std::fs::create_dir_all(directory.join("workspace")).unwrap();
            directory
        }

        fn raw_space(&self, space_id: &str) -> PathBuf {
            let directory = space_directory(&self.app_data, space_id);
            std::fs::create_dir_all(directory.join("workspace")).unwrap();
            directory
        }

        fn write_sidecar(&self, space_id: &str, suite_id: &str, name: &str, registered: &str) {
            let directory = space_directory(&self.app_data, space_id);
            std::fs::create_dir_all(&directory).unwrap();
            std::fs::write(
                directory.join(SPACE_METADATA_FILE),
                serde_json::to_vec_pretty(&json!({
                    "schemaVersion": 1,
                    "spaceId": space_id,
                    "originalSuiteId": suite_id,
                    "lastKnownName": name,
                    "registeredAt": registered,
                    "reason": "delete-preservation",
                }))
                .unwrap(),
            )
            .unwrap();
        }

        fn list(&self) -> SpaceList {
            list_spaces(&self.app_data, &self.local).unwrap()
        }

        fn find<'a>(&self, list: &'a SpaceList, suite_id: &str) -> &'a SpaceSummary {
            let space_id = super::super::files::hash(suite_id.as_bytes());
            list.spaces
                .iter()
                .find(|space| space.space_id == space_id)
                .expect("space summary")
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn lists_attached_preserved_and_unconfirmed_spaces_from_canonical() {
        let fixture = Fixture::new("list");
        fixture.canonical(&[("suite-a", "阿鲸"), ("suite-b", "B 娜")]);
        fixture.space("suite-a");
        fixture.space("suite-b");
        // 已删除（canonical 不再包含），但有 sidecar：保留项，名称来自最后已知名称。
        let preserved_hash = super::super::files::hash(b"suite-gone");
        fixture.write_sidecar(
            &preserved_hash,
            "suite-gone",
            "旧桌宠",
            "2026-10-31T10:00:00Z",
        );
        // 无 sidecar，只有任务记录：验证哈希后仍可确认是已移除的原套组。
        let legacy_hash = super::super::files::hash(b"suite-legacy");
        let legacy = fixture.raw_space(&legacy_hash);
        std::fs::write(
            legacy.join("state.json"),
            serde_json::to_vec(&json!({
                "version": 1,
                "permission": "approval",
                "tasks": [{ "id": "task-1", "suiteId": "suite-legacy", "title": "旧任务", "status": "completed", "startedAt": 1, "finishedAt": 2, "approval": null, "operations": [] }],
            }))
            .unwrap(),
        )
        .unwrap();
        // 无任何记录：归属待确认。
        let unknown_hash = super::super::files::hash(b"suite-unknown");
        fixture.raw_space(&unknown_hash);

        let list = fixture.list();
        assert_eq!(list.canonical, "ready");
        assert_eq!(list.revision, Some(0));
        assert_eq!(list.spaces.len(), 5);

        let active = fixture.find(&list, "suite-a");
        assert_eq!(active.ownership, "attached");
        assert_eq!(active.name.as_deref(), Some("阿鲸"));
        assert!(active.viewable);
        assert_eq!(active.activity_coverage, "exact");

        let preserved = list
            .spaces
            .iter()
            .find(|space| space.space_id == preserved_hash)
            .unwrap();
        assert_eq!(preserved.ownership, "preserved");
        assert_eq!(preserved.suite_id.as_deref(), Some("suite-gone"));
        assert_eq!(preserved.name.as_deref(), Some("旧桌宠"));
        assert!(preserved.registered_at.is_some());

        let legacy = list
            .spaces
            .iter()
            .find(|space| space.space_id == legacy_hash)
            .unwrap();
        assert_eq!(legacy.ownership, "preserved");
        assert_eq!(legacy.suite_id.as_deref(), Some("suite-legacy"));
        assert_eq!(legacy.name, None);

        let unknown = list
            .spaces
            .iter()
            .find(|space| space.space_id == unknown_hash)
            .unwrap();
        assert_eq!(unknown.ownership, "unconfirmed");
        assert_eq!(unknown.reason.as_deref(), Some("owner-unverified"));
        assert_eq!(unknown.viewable, true);

        // 关联在前、保留居中、待确认在后。
        assert_eq!(list.spaces[0].ownership, "attached");
        assert_eq!(list.spaces[1].ownership, "attached");
        assert_eq!(list.spaces[4].ownership, "unconfirmed");
    }

    #[test]
    fn canonical_name_wins_over_stale_sidecar_name() {
        let fixture = Fixture::new("stale-name");
        let revision = fixture.canonical(&[("suite-live", "新名字")]);
        assert_eq!(revision, 0);
        let space_id = super::super::files::hash(b"suite-live");
        fixture.write_sidecar(&space_id, "suite-live", "旧名字", "2026-10-31T10:00:00Z");

        let list = fixture.list();
        let active = fixture.find(&list, "suite-live");
        assert_eq!(active.ownership, "attached");
        assert_eq!(active.name.as_deref(), Some("新名字"));
    }

    #[test]
    fn canonical_unavailable_never_claims_preserved_or_invents_names() {
        let fixture = Fixture::new("no-canonical");
        // 没有 canonical：即使有 sidecar 也只能是归属待确认。
        let space_id = super::super::files::hash(b"suite-gone");
        fixture.write_sidecar(&space_id, "suite-gone", "旧桌宠", "2026-10-31T10:00:00Z");

        let list = fixture.list();
        assert_eq!(list.canonical, "unavailable");
        assert_eq!(list.revision, None);
        let space = &list.spaces[0];
        assert_eq!(space.ownership, "unconfirmed");
        assert_eq!(space.reason.as_deref(), Some("canonical-unavailable"));
        // 已登记名称可作恢复信息展示，但不是已确认删除结论。
        assert_eq!(space.name.as_deref(), Some("旧桌宠"));
        assert!(space.viewable);
    }

    #[test]
    fn restore_backup_reconciles_legacy_spaces_without_inventing_metadata() {
        use crate::commands::preferences::{
            CommitOutcome, CommitRequest, PreferencesMutationIdentity,
        };

        let fixture = Fixture::new("restore-backup");
        fixture.canonical(&[("suite-live", "当前桌宠")]);
        let preferences = json!({
            "dividerPercent": 50,
            "suiteLibrary": {
                "activeSuiteId": "suite-live",
                "suites": [{ "id": "suite-live", "name": "当前桌宠" }],
            },
        });
        let store = fixture.store();
        assert!(matches!(
            store.commit(&CommitRequest {
                expected_revision: 0,
                operation_id: "prepare-restore-backup-test",
                mutation: PreferencesMutationIdentity {
                    kind: "app-field".into(),
                    fingerprint: "restore-backup-fixture".into(),
                    target_suite_id: None,
                },
                next_preferences: &preferences,
            }),
            CommitOutcome::Committed { .. }
        ));

        let legacy_id = "suite-legacy-before-backup";
        let legacy_hash = super::super::files::hash(legacy_id.as_bytes());
        let legacy = fixture.raw_space(&legacy_hash);
        let state = json!({
            "version": 1,
            "permission": "approval",
            "tasks": [{
                "id": "legacy-task",
                "suiteId": legacy_id,
                "title": "旧资料",
                "status": "completed",
                "startedAt": 1,
                "finishedAt": 2,
                "approval": null,
                "operations": [],
            }],
        });
        std::fs::write(
            legacy.join("state.json"),
            serde_json::to_vec(&state).unwrap(),
        )
        .unwrap();

        let unknown_hash = super::super::files::hash(b"suite-without-evidence");
        fixture.raw_space(&unknown_hash);

        std::fs::write(fixture.local.join("suite-library/preferences.json"), "{ broken").unwrap();
        let unavailable = fixture.list();
        assert_eq!(unavailable.canonical, "unavailable");
        assert_eq!(
            unavailable
                .spaces
                .iter()
                .find(|space| space.space_id == legacy_hash)
                .unwrap()
                .ownership,
            "unconfirmed"
        );

        assert!(matches!(
            fixture.store().restore_backup(),
            LoadStatus::Ready { revision: 2, .. }
        ));

        // A fresh store/list pass models startup after recovery. The task record
        // proves the legacy suite ID, but no sidecar means no name or registration time.
        let restored = fixture.list();
        assert_eq!(restored.canonical, "ready");
        assert_eq!(restored.revision, Some(2));
        let legacy = restored
            .spaces
            .iter()
            .find(|space| space.space_id == legacy_hash)
            .unwrap();
        assert_eq!(legacy.ownership, "preserved");
        assert_eq!(legacy.suite_id.as_deref(), Some(legacy_id));
        assert_eq!(legacy.name, None);
        assert_eq!(legacy.registered_at, None);
        assert!(!space_directory(&fixture.app_data, &legacy_hash)
            .join(SPACE_METADATA_FILE)
            .exists());

        let unknown = restored
            .spaces
            .iter()
            .find(|space| space.space_id == unknown_hash)
            .unwrap();
        assert_eq!(unknown.ownership, "unconfirmed");
        assert_eq!(unknown.name, None);
        assert_eq!(unknown.registered_at, None);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_space_directories() {
        let fixture = Fixture::new("symlink");
        fixture.canonical(&[("suite-a", "A")]);
        let outside = fixture.root.join("outside");
        std::fs::create_dir_all(outside.join("workspace")).unwrap();
        std::fs::write(outside.join("workspace/secret.txt"), b"outside").unwrap();
        let space_id = super::super::files::hash(b"suite-evil");
        std::fs::create_dir_all(space_root(&fixture.app_data)).unwrap();
        std::os::unix::fs::symlink(&outside, space_directory(&fixture.app_data, &space_id))
            .unwrap();

        let list = fixture.list();
        let space = list
            .spaces
            .iter()
            .find(|space| space.space_id == space_id)
            .unwrap();
        assert_eq!(space.ownership, "unconfirmed");
        assert_eq!(space.reason.as_deref(), Some("unsafe-space"));
        assert!(!space.viewable);
        assert_eq!(space.workspace_path, None);
        assert!(space_snapshot(&fixture.app_data, &fixture.local, &space_id).is_err());

        // 探测套组空间时，符号链接同样不能报告为存在。
        let probe = probe_suite_space(&fixture.app_data, "suite-evil");
        assert_eq!(probe.status, "unknown");
        assert_eq!(probe.location, None);
    }

    #[test]
    fn snapshot_is_read_only_and_survives_corrupt_task_state() {
        let fixture = Fixture::new("snapshot");
        fixture.canonical(&[("suite-a", "A")]);
        let directory = fixture.space("suite-a");
        std::fs::write(directory.join("workspace/notes.md"), b"hello").unwrap();
        std::fs::write(directory.join("state.json"), b"{ not json").unwrap();
        let before_state = std::fs::read(directory.join("state.json")).unwrap();

        let snapshot = space_snapshot(
            &fixture.app_data,
            &fixture.local,
            &super::super::files::hash(b"suite-a"),
        )
        .unwrap();
        assert_eq!(snapshot.ownership, "attached");
        assert_eq!(snapshot.task_state, "unreadable");
        assert_eq!(snapshot.tasks.len(), 0);
        assert_eq!(snapshot.files.len(), 1);
        assert_eq!(snapshot.files[0].name, "notes.md");
        // 原始损坏证据不被覆盖或删除。
        assert_eq!(
            std::fs::read(directory.join("state.json")).unwrap(),
            before_state
        );
    }

    #[test]
    fn viewing_an_uninitialized_directory_creates_nothing() {
        let fixture = Fixture::new("no-write");
        fixture.canonical(&[("suite-a", "A")]);
        let space_id = super::super::files::hash(b"suite-a");
        let directory = fixture.raw_space(&space_id);
        std::fs::remove_dir_all(directory.join("workspace")).unwrap();

        let snapshot = space_snapshot(&fixture.app_data, &fixture.local, &space_id).unwrap();
        assert!(snapshot.files.is_empty());
        assert_eq!(snapshot.task_state, "missing");
        assert_eq!(
            snapshot.workspace_path,
            directory.to_string_lossy().into_owned()
        );
        assert!(!directory.join("workspace").exists());
        assert!(!directory.join("state.json").exists());
        // 只读定位不建立目录，但可以打开已有空间目录。
        assert_eq!(
            resolve_space_location(&fixture.app_data, &space_id).unwrap(),
            directory
        );
    }

    #[test]
    fn probe_reports_absent_and_existing_spaces() {
        let fixture = Fixture::new("probe");
        assert_eq!(
            probe_suite_space(&fixture.app_data, "suite-missing").status,
            "absent"
        );
        let directory = fixture.space("suite-present");
        let probe = probe_suite_space(&fixture.app_data, "suite-present");
        assert_eq!(probe.status, "exists");
        assert_eq!(
            probe.location.as_deref(),
            Some(directory.join("workspace").to_string_lossy().as_ref())
        );
    }

    #[test]
    fn snapshot_rejects_paths_outside_the_space_workspace() {
        let fixture = Fixture::new("paths");
        fixture.canonical(&[("suite-a", "A")]);
        let directory = fixture.space("suite-a");
        std::fs::write(directory.join("workspace/notes.md"), b"hello").unwrap();
        std::fs::write(directory.join("space.json"), b"{}").unwrap();
        let space_id = super::super::files::hash(b"suite-a");

        let workspace = directory.join("workspace");
        assert!(checked_space_file(
            &fixture.app_data,
            &space_id,
            workspace.join("notes.md").to_string_lossy().as_ref()
        )
        .is_ok());
        #[cfg(windows)]
        {
            let app_data = PathBuf::from(
                fixture
                    .app_data
                    .to_string_lossy()
                    .strip_prefix(r"\\?\")
                    .expect("fixture root uses the extended Windows path prefix"),
            );
            let raw_workspace = app_data.join("assistant").join(&space_id).join("workspace");
            assert!(checked_space_file(
                &app_data,
                &space_id,
                raw_workspace.join("notes.md").to_string_lossy().as_ref()
            )
            .is_ok());
        }
        for path in [
            workspace
                .join("../space.json")
                .to_string_lossy()
                .into_owned(),
            workspace
                .join("../../outside.txt")
                .to_string_lossy()
                .into_owned(),
            "notes.exe".to_owned(),
        ] {
            assert!(checked_space_file(&fixture.app_data, &space_id, &path).is_err());
        }
    }

    #[test]
    fn removed_suite_cannot_start_new_tasks_but_unknown_canonical_does_not_block() {
        use crate::commands::preferences::{
            CommitOutcome, CommitRequest, PreferencesMutationIdentity,
        };

        let fixture = Fixture::new("task-start");
        fixture.canonical(&[("suite-a", "A")]);
        let start = |id: &str| {
            super::super::begin_task_at_with_chat_origin(
                &fixture.app_data,
                "suite-a",
                id,
                "pet-chat",
                "整理资料",
                None,
                None,
                Some(fixture.local.clone()),
                None,
            )
        };
        assert!(start("task-1").is_ok());

        let next = json!({
            "dividerPercent": 50,
            "suiteLibrary": { "activeSuiteId": "", "suites": [] },
        });
        match fixture.store().commit(&CommitRequest {
            expected_revision: 0,
            operation_id: "test-delete-suite-a",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".to_owned(),
                target_suite_id: Some("suite-a".to_owned()),
                fingerprint: "fnv1a64:deadbeef".to_owned(),
            },
            next_preferences: &next,
        }) {
            CommitOutcome::Committed { .. } => {}
            other => panic!("expected committed, got {other:?}"),
        }
        assert_eq!(start("task-2").err().as_deref(), Some("suite-removed"));

        // canonical 不可读（没有初始化）时保持现有聊天行为，不把未知当删除。
        let other = Fixture::new("task-start-unknown");
        assert!(super::super::begin_task_at_with_chat_origin(
            &other.app_data,
            "suite-a",
            "task-3",
            "pet-chat",
            "整理资料",
            None,
            None,
            Some(other.local.clone()),
            None,
        )
        .is_ok());
    }

    #[test]
    fn lists_are_bounded_and_report_truncation() {
        let fixture = Fixture::new("budget");
        fixture.canonical(&[("suite-a", "A")]);
        let root = space_root(&fixture.app_data);
        std::fs::create_dir_all(&root).unwrap();
        for index in 0..(MAX_SPACES + 1) {
            std::fs::create_dir_all(root.join(format!("{index:064x}"))).unwrap();
        }
        let list = fixture.list();
        assert!(list.truncated);
        assert_eq!(list.spaces.len(), MAX_SPACES);
    }
}
