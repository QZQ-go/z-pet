//! 助理空间管理（ZP-2026-0154 / ZP-2026-0181）：只读发现、归属对账与安全定位。
//!
//! 与 `suite()` 分离：这里不初始化目录、不写 `state.json`、不修改权限或任务。
//! 一个空间就是一个工作区目录：
//! - 共享工作区 `workspace`：所有未绑定专属的桌宠共用，在列表里只出现一次；
//! - 专属工作区 `workspace-<id>`：属于一只 suite。
//!
//! 归属由「完整 canonical 套组集合 + 绑定文件 + 目录事实」派生：
//! - 专属工作区的 suite 仍在 canonical → `attached`；
//! - canonical 可读且该 suite 已不在集合中，但身份记录能验证原 suite → `preserved`；
//! - canonical 不可读、目录不安全或无法验证归属 → `unconfirmed`，不冒充已删除。
//!
//! `space.json` 是套组移除时在提交边界写下的身份保全 sidecar；读侧把它当作恢复
//! 信息，不用它推翻当前 canonical 名称，也不会自动覆盖损坏记录。

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use tauri::WebviewWindow;
use tauri_plugin_opener::OpenerExt;

use super::files::{self, Directory};
use super::layout::{self, WorkspaceBinding};
use super::{profile_home, reader};
use crate::commands::preferences::{LoadStatus, PreferencesStore};

const SPACE_METADATA_FILE: &str = "space.json";
const SPACE_METADATA_VERSION: u8 = 1;
const SPACE_METADATA_MAX_BYTES: u64 = 64 * 1024;
const TASK_STATE_MAX_BYTES: u64 = 4 * 1024 * 1024;
/// 一次列举的专属工作区目录预算；超出后返回 `truncated`，不假装是完整清单。
const MAX_SPACES: usize = 500;
const ACTIVITY_MAX_ENTRIES: usize = 160;
const ACTIVITY_MAX_FILES: usize = 80;
const ACTIVITY_MAX_DEPTH: u32 = 6;
/// 单个空间快照返回的最近任务上限。
const SNAPSHOT_MAX_TASKS: usize = 100;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SuiteSpaceProbe {
    /// `exists` / `absent` / `unknown`。只有真实可定位的目录才是 `exists`。
    pub(crate) status: &'static str,
    /// `shared` / `dedicated`：这只 suite 当前绑定的工作区类型。
    pub(crate) binding: &'static str,
    /// 共享工作区为 `shared`，专属工作区为目录名里的短 ID。
    pub(crate) space_id: String,
    /// 可安全定位时的绝对路径；无法验证时为空，不用推测值补齐。
    pub(crate) location: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SpaceSuite {
    suite_id: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SpaceSummary {
    space_id: String,
    /// `shared` / `dedicated`
    binding: &'static str,
    /// 展示用的短标识；共享工作区与 `space_id` 相同。
    short_id: String,
    /// 专属工作区的归属 suite；共享工作区为空，其桌宠列在 `suites`。
    suite_id: Option<String>,
    /// 专属工作区：canonical 名称优先，保留项使用最后已知名称；共享工作区为空。
    name: Option<String>,
    /// 共享工作区当前绑定的桌宠；专属工作区为空。
    suites: Vec<SpaceSuite>,
    /// `shared` / `attached` / `preserved` / `unconfirmed`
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
    binding: &'static str,
    suite_id: Option<String>,
    name: Option<String>,
    /// 共享工作区当前绑定的桌宠；专属工作区为空。
    suites: Vec<SpaceSuite>,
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
    /// 当前 canonical 中的（suiteId, 名称）。
    suites: Vec<(String, String)>,
    /// 专属工作区短 ID（`SHA-256(suiteId)` 前 12 位）→（suiteId, 名称）。
    by_short: HashMap<String, (String, String)>,
}

struct InspectedSpace {
    space_id: String,
    binding: &'static str,
    suite_id: Option<String>,
    name: Option<String>,
    suites: Vec<SpaceSuite>,
    ownership: &'static str,
    reason: Option<&'static str>,
    workspace_path: Option<PathBuf>,
    /// 任务记录所在的 suite 私有目录；共享工作区在快照时按绑定的 suite 合并。
    task_directory: Option<PathBuf>,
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



fn short_id(space_id: &str) -> String {
    space_id.chars().take(8).collect()
}

fn shared_bound(profile_home: &Path, suite_id: &str) -> bool {
    layout::read_binding(profile_home, suite_id) == Ok(WorkspaceBinding::Shared)
}

fn canonical_index(data_root: &Path) -> CanonicalIndex {
    let (status, revision, preferences) = match PreferencesStore::new(data_root).load() {
        LoadStatus::Ready {
            revision,
            preferences,
        } => ("ready", Some(revision), Some(preferences)),
        _ => ("unavailable", None, None),
    };
    let mut by_short = HashMap::new();
    let mut suites = Vec::new();
    if let Some(list) = preferences
        .as_ref()
        .and_then(|value| value.get("suiteLibrary"))
        .and_then(|library| library.get("suites"))
        .and_then(Value::as_array)
    {
        for suite in list {
            let Some(id) = suite["id"].as_str() else {
                continue;
            };
            let name = suite["name"].as_str().unwrap_or_default().to_owned();
            by_short.insert(
                crate::profile::workspace_short_id(id),
                (id.to_owned(), name.clone()),
            );
            suites.push((id.to_owned(), name));
        }
    }
    CanonicalIndex {
        status,
        revision,
        suites,
        by_short,
    }
}

fn unconfirmed(space_id: &str, binding: &'static str, reason: &'static str) -> InspectedSpace {
    InspectedSpace {
        space_id: space_id.to_owned(),
        binding,
        suite_id: None,
        name: None,
        suites: Vec::new(),
        ownership: "unconfirmed",
        reason: Some(reason),
        workspace_path: None,
        task_directory: None,
        last_activity_at: None,
        activity_coverage: "unknown",
        registered_at: None,
        viewable: false,
    }
}

/// 工作区目录事实：不存在（或被普通文件占用）→ `None`；链接或不可打开 →
/// `Some(Err(..))`，即归属待确认且不可查看；可用 → `Some(Ok(()))`。
fn workspace_status(
    workspace: &Path,
    space_id: &str,
    binding: &'static str,
) -> Option<Result<(), InspectedSpace>> {
    let metadata = match std::fs::symlink_metadata(workspace) {
        Ok(metadata) => metadata,
        // 列举与读取之间的竞态：目录消失时按不存在处理，不报告为损坏。
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return None,
        Err(_) => return Some(Err(unconfirmed(space_id, binding, "space-unreadable"))),
    };
    if metadata.file_type().is_symlink() {
        return Some(Err(unconfirmed(space_id, binding, "unsafe-space")));
    }
    // 普通文件占用目录名不是可管理的空间；直接忽略。
    if !metadata.is_dir() {
        return None;
    }
    if Directory::open(workspace).is_err() {
        return Some(Err(unconfirmed(space_id, binding, "space-unreadable")));
    }
    Some(Ok(()))
}

fn activity(workspace: &Path) -> (Option<u64>, &'static str) {
    let scan = scan_files(
        workspace,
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
}

/// 共享工作区：目录存在才列入，且只占一条；并列出当前绑定到它的全部桌宠。
fn inspect_shared(profile_home: &Path, canonical: &CanonicalIndex) -> Option<InspectedSpace> {
    let workspace = layout::shared_workspace(profile_home);
    match workspace_status(&workspace, layout::SHARED_SPACE_ID, "shared")? {
        Err(denied) => return Some(denied),
        Ok(()) => {}
    }
    let (suites, reason) = if canonical.status == "ready" {
        let bound: Vec<SpaceSuite> = canonical
            .suites
            .iter()
            .filter(|(id, _)| shared_bound(profile_home, id))
            .map(|(id, name)| SpaceSuite {
                suite_id: id.clone(),
                name: name.clone(),
            })
            .collect();
        (bound, None)
    } else {
        // canonical 不可读：仍是共享目录，但不能声称哪些桌宠在用它。
        (Vec::new(), Some("canonical-unavailable"))
    };
    let (last_activity_at, activity_coverage) = activity(&workspace);
    Some(InspectedSpace {
        space_id: layout::SHARED_SPACE_ID.to_owned(),
        binding: "shared",
        suite_id: None,
        name: None,
        suites,
        ownership: "shared",
        reason,
        workspace_path: Some(workspace),
        task_directory: None,
        last_activity_at,
        activity_coverage,
        registered_at: None,
        viewable: true,
    })
}

/// 专属工作区：归属 suite 由 canonical 的短 ID 命中；已移除时需要 sidecar 或
/// 任务记录验证原 suite，否则归属待确认。
fn inspect_dedicated(
    profile_home: &Path,
    space_id: &str,
    canonical: &CanonicalIndex,
) -> Option<InspectedSpace> {
    let workspace = layout::workspace_of_space(profile_home, space_id).ok()?;
    match workspace_status(&workspace, space_id, "dedicated")? {
        Err(denied) => return Some(denied),
        Ok(()) => {}
    }
    let private = layout::private_directory_for_short_id(profile_home, space_id);
    let record = private
        .as_deref()
        .map(read_metadata)
        .unwrap_or(SpaceMetadata::Missing);
    let mut reason = match &record {
        SpaceMetadata::Invalid(code) => Some(*code),
        _ => None,
    };
    let registered_at = match &record {
        SpaceMetadata::Valid { registered_at, .. } => *registered_at,
        _ => None,
    };
    let record_name = match &record {
        SpaceMetadata::Valid { name, .. } => Some(name.clone()).filter(|value| !value.trim().is_empty()),
        _ => None,
    };

    let (suite_id, name, ownership, task_directory) =
        if let Some((id, canonical_name)) = canonical.by_short.get(space_id) {
            // 现存套组优先：sidecar 只保留为恢复信息，不能推翻当前名称。
            (
                Some(id.clone()),
                Some(canonical_name.clone()),
                "attached",
                layout::suite_directory(profile_home, id).ok(),
            )
        } else if canonical.status == "ready" {
            let verified = private.as_deref().and_then(|directory| {
                match &record {
                    SpaceMetadata::Valid { suite_id, .. } => {
                        (crate::profile::workspace_short_id(suite_id) == space_id)
                            .then(|| suite_id.clone())
                    }
                    _ => verified_task_suite_id(directory, dir_name(directory)?).ok().flatten(),
                }
            });
            match verified {
                Some(id) => (Some(id), record_name, "preserved", private.clone()),
                None => {
                    reason = Some(reason.unwrap_or("owner-unverified"));
                    (None, None, "unconfirmed", None)
                }
            }
        } else {
            // canonical 不可读：可以展示已登记名称，但不能声称原套组已移除。
            reason = Some("canonical-unavailable");
            (None, record_name, "unconfirmed", None)
        };

    let (last_activity_at, activity_coverage) = activity(&workspace);
    Some(InspectedSpace {
        space_id: space_id.to_owned(),
        binding: "dedicated",
        suite_id,
        name,
        suites: Vec::new(),
        ownership,
        reason,
        workspace_path: Some(workspace),
        task_directory,
        last_activity_at,
        activity_coverage,
        registered_at,
        viewable: true,
    })
}

fn dir_name(directory: &Path) -> Option<&str> {
    directory.file_name().and_then(|name| name.to_str())
}

fn inspect_space(
    profile_home: &Path,
    space_id: &str,
    canonical: &CanonicalIndex,
) -> Option<InspectedSpace> {
    if space_id == layout::SHARED_SPACE_ID {
        inspect_shared(profile_home, canonical)
    } else {
        inspect_dedicated(profile_home, space_id, canonical)
    }
}

fn summarize(inspected: &InspectedSpace) -> SpaceSummary {
    SpaceSummary {
        space_id: inspected.space_id.clone(),
        binding: inspected.binding,
        short_id: if inspected.binding == "shared" {
            inspected.space_id.clone()
        } else {
            short_id(&inspected.space_id)
        },
        suite_id: inspected.suite_id.clone(),
        name: inspected.name.clone(),
        suites: inspected.suites.clone(),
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
        "shared" => 0,
        "attached" => 1,
        "preserved" => 2,
        _ => 3,
    }
}

/// 列出 profile 根下存在的专属工作区目录名（短 ID），不追随链接。
fn enumerate_dedicated_workspaces(profile_home: &Path) -> Result<(Vec<String>, bool), String> {
    let entries = match std::fs::read_dir(profile_home) {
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
        let Some(short) = name.strip_prefix("workspace-") else {
            continue;
        };
        if !layout::is_dedicated_space_id(short) {
            continue;
        }
        names.push(short.to_owned());
        if names.len() > MAX_SPACES {
            names.pop();
            truncated = true;
            break;
        }
    }
    names.sort();
    Ok((names, truncated))
}

pub(super) fn list_spaces(profile_home: &Path, data_root: &Path) -> Result<SpaceList, String> {
    let canonical = canonical_index(data_root);
    let mut spaces: Vec<SpaceSummary> = Vec::new();
    if let Some(shared) = inspect_shared(profile_home, &canonical) {
        spaces.push(summarize(&shared));
    }
    let (names, truncated) = enumerate_dedicated_workspaces(profile_home)?;
    spaces.extend(
        names
            .iter()
            .filter_map(|name| inspect_dedicated(profile_home, name, &canonical))
            .map(|value| summarize(&value)),
    );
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

/// 只读探测一只 suite 绑定的工作区；不创建目录。绑定文件损坏时返回错误，不猜测落点。
pub(in crate::commands) fn probe_suite_space(
    profile_home: &Path,
    suite_id: &str,
) -> Result<SuiteSpaceProbe, String> {
    let binding = layout::read_binding(profile_home, suite_id)?;
    let space_id = match binding {
        WorkspaceBinding::Shared => layout::SHARED_SPACE_ID.to_owned(),
        WorkspaceBinding::Dedicated => crate::profile::workspace_short_id(suite_id),
    };
    let workspace = layout::workspace_for(profile_home, suite_id, binding)?;
    let (status, location) = match workspace_status(&workspace, &space_id, binding.as_str()) {
        None => ("absent", None),
        Some(Err(_)) => ("unknown", None),
        Some(Ok(())) => ("exists", Some(workspace.to_string_lossy().into_owned())),
    };
    Ok(SuiteSpaceProbe {
        status,
        binding: binding.as_str(),
        space_id,
        location,
    })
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

/// 单空间只读快照。`suite_id` 由聊天空间窗提供时，共享工作区的任务列表只取这只
/// suite；控制台不提供时合并全部绑定到共享工作区的 suite，各自最多 100 条。
pub(super) fn space_snapshot(
    profile_home: &Path,
    data_root: &Path,
    space_id: &str,
    suite_id: Option<&str>,
) -> Result<SpaceSnapshot, String> {
    let canonical = canonical_index(data_root);
    let inspected = inspect_space(profile_home, space_id, &canonical)
        .ok_or_else(|| "space-not-found".to_owned())?;
    if !inspected.viewable {
        return Err("unsafe-space".to_owned());
    }
    let workspace = inspected
        .workspace_path
        .clone()
        .ok_or_else(|| "unsafe-space".to_owned())?;
    let scan = scan_files(&workspace, 100, files::MAX_SCAN, 20);
    let mut files = scan.files;
    files.sort_by(|left, right| {
        right
            .modified_at
            .cmp(&left.modified_at)
            .then_with(|| left.name.cmp(&right.name))
    });
    let (files, files_truncated) = (files, scan.truncated);

    let (suites, suite_id, name, tasks, task_state) = if inspected.binding == "shared" {
        let bound: Vec<SpaceSuite> = canonical
            .suites
            .iter()
            .filter(|(id, _)| shared_bound(profile_home, id))
            .map(|(id, name)| SpaceSuite {
                suite_id: id.clone(),
                name: name.clone(),
            })
            .collect();
        match suite_id {
            Some(requested) => {
                if !super::valid_id(requested)
                    || layout::read_binding(profile_home, requested)? != WorkspaceBinding::Shared
                {
                    return Err("suite-not-in-space".to_owned());
                }
                let name = canonical
                    .suites
                    .iter()
                    .find(|(id, _)| id == requested)
                    .map(|(_, name)| name.clone());
                let (tasks, task_state) = read_tasks(&layout::suite_directory(profile_home, requested)?);
                (
                    bound,
                    Some(requested.to_owned()),
                    name,
                    tasks,
                    task_state,
                )
            }
            None => {
                let mut merged = Vec::new();
                let mut task_state = "missing";
                for suite in &bound {
                    let (tasks, state) =
                        read_tasks(&layout::suite_directory(profile_home, &suite.suite_id)?);
                    if state == "ready" {
                        task_state = "ready";
                    } else if state == "unreadable" && task_state != "ready" {
                        task_state = "unreadable";
                    }
                    merged.extend(tasks);
                }
                merged.sort_by(|left, right| {
                    right
                        .started_at
                        .cmp(&left.started_at)
                        .then_with(|| right.id.cmp(&left.id))
                });
                merged.truncate(SNAPSHOT_MAX_TASKS);
                (bound, None, None, merged, task_state)
            }
        }
    } else {
        let (tasks, task_state) = inspected
            .task_directory
            .as_deref()
            .map(read_tasks)
            .unwrap_or((Vec::new(), "missing"));
        (
            Vec::new(),
            inspected.suite_id.clone(),
            inspected.name.clone(),
            tasks,
            task_state,
        )
    };

    Ok(SpaceSnapshot {
        space_id: inspected.space_id,
        binding: inspected.binding,
        suite_id,
        name,
        suites,
        ownership: inspected.ownership,
        reason: inspected.reason,
        workspace_path: workspace.to_string_lossy().into_owned(),
        files,
        files_truncated,
        tasks,
        task_state,
    })
}

fn resolve_workspace(profile_home: &Path, space_id: &str) -> Result<PathBuf, String> {
    let workspace = layout::workspace_of_space(profile_home, space_id)?;
    Directory::open(&workspace).map_err(map_space_error)?;
    Ok(workspace)
}

fn checked_space_file(profile_home: &Path, space_id: &str, path: &str) -> Result<PathBuf, String> {
    let workspace = resolve_workspace(profile_home, space_id)?;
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
pub(crate) fn assistant_spaces_list(window: WebviewWindow) -> Result<SpaceList, String> {
    if window.label() != "pet-console" {
        return Err("assistant-window-not-allowed".into());
    }
    let profile = crate::profile::Profile::detect()
        .map_err(|_| "preferences-unavailable".to_owned())?;
    list_spaces(profile.home(), &profile.data_root())
}

#[tauri::command]
pub(crate) fn assistant_suite_space_probe(
    window: WebviewWindow,
    suite_id: String,
) -> Result<SuiteSpaceProbe, String> {
    if window.label() != "pet-console" {
        return Err("assistant-window-not-allowed".into());
    }
    if !super::valid_id(&suite_id) {
        return Err("invalid-suite-id".to_owned());
    }
    probe_suite_space(&profile_home()?, &suite_id)
}

#[tauri::command]
pub(crate) fn assistant_space_snapshot(
    window: WebviewWindow,
    space_id: String,
    suite_id: Option<String>,
) -> Result<SpaceSnapshot, String> {
    reader(&window)?;
    let profile = crate::profile::Profile::detect()
        .map_err(|_| "preferences-unavailable".to_owned())?;
    space_snapshot(
        profile.home(),
        &profile.data_root(),
        &space_id,
        suite_id.as_deref(),
    )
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
    let location = resolve_workspace(&profile_home()?, &space_id)?;
    app.opener()
        .open_path(location.to_string_lossy(), None::<&str>)
        .map_err(|_| "open-failed".to_owned())
}

#[tauri::command]
pub(crate) fn assistant_space_open_result(
    app: tauri::AppHandle,
    window: WebviewWindow,
    space_id: String,
    path: String,
) -> Result<(), String> {
    reader(&window)?;
    let target = checked_space_file(&profile_home()?, &space_id, &path)?;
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
    let target = checked_space_file(&profile_home()?, &space_id, &path)?;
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
        /// 用户 profile 根；canonical 在它的 `data/suite-library/`。
        home: PathBuf,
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
            let home = root.join("profile");
            std::fs::create_dir_all(&home).unwrap();
            Self { root, home }
        }

        fn data_root(&self) -> PathBuf {
            crate::profile::data_directory(&self.home)
        }

        fn store(&self) -> PreferencesStore {
            PreferencesStore::new(&self.data_root())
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

        fn short(&self, suite_id: &str) -> String {
            crate::profile::workspace_short_id(suite_id)
        }

        /// 建立 suite 私有目录，可选写入一条已完成任务。
        fn private(&self, suite_id: &str, with_task: bool) -> PathBuf {
            let directory = layout::suite_directory(&self.home, suite_id).unwrap();
            std::fs::create_dir_all(&directory).unwrap();
            if with_task {
                std::fs::write(
                    directory.join("state.json"),
                    serde_json::to_vec(&json!({
                        "version": 1,
                        "permission": "approval",
                        "tasks": [{
                            "id": format!("task-{suite_id}"),
                            "suiteId": suite_id,
                            "title": "旧任务",
                            "status": "completed",
                            "startedAt": 1,
                            "finishedAt": 2,
                            "approval": null,
                            "operations": [],
                        }],
                    }))
                    .unwrap(),
                )
                .unwrap();
            }
            directory
        }

        /// 绑定专属并建立专属工作区。
        fn dedicated(&self, suite_id: &str) -> PathBuf {
            self.private(suite_id, false);
            layout::write_binding(&self.home, suite_id, WorkspaceBinding::Dedicated).unwrap();
            let workspace = layout::dedicated_workspace(&self.home, suite_id).unwrap();
            std::fs::create_dir_all(&workspace).unwrap();
            workspace
        }

        fn shared(&self) -> PathBuf {
            let workspace = layout::shared_workspace(&self.home);
            std::fs::create_dir_all(&workspace).unwrap();
            workspace
        }

        fn sidecar(&self, suite_id: &str, name: &str, registered: &str) {
            let directory = self.private(suite_id, false);
            std::fs::write(
                directory.join(SPACE_METADATA_FILE),
                serde_json::to_vec_pretty(&json!({
                    "schemaVersion": 1,
                    "spaceId": crate::profile::suite_directory_id(suite_id),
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
            list_spaces(&self.home, &self.data_root()).unwrap()
        }

        fn snapshot(&self, space_id: &str) -> Result<SpaceSnapshot, String> {
            space_snapshot(&self.home, &self.data_root(), space_id, None)
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn lists_the_shared_workspace_once_and_dedicated_ownership_from_canonical() {
        let fixture = Fixture::new("list");
        fixture.canonical(&[("suite-a", "阿鲸"), ("suite-b", "B 娜"), ("suite-c", "C")]);
        fixture.shared();
        fixture.dedicated("suite-a");
        // 已删除（canonical 不再包含），但有 sidecar：保留项，名称来自最后已知名称。
        fixture.dedicated("suite-gone");
        fixture.sidecar("suite-gone", "旧桌宠", "2026-10-31T10:00:00Z");
        // 无 sidecar，只有任务记录：验证哈希后仍可确认是已移除的原套组。
        fixture.dedicated("suite-legacy");
        fixture.private("suite-legacy", true);
        // 没有任何私有记录可验证：归属待确认。
        let unknown = "0123456789ab";
        std::fs::create_dir_all(
            crate::profile::dedicated_workspace_directory_for_short_id(&fixture.home, unknown),
        )
        .unwrap();

        let list = fixture.list();
        assert_eq!(list.canonical, "ready");
        assert_eq!(list.revision, Some(0));
        assert_eq!(list.spaces.len(), 5);

        // 共享工作区只占一条，列出未绑定专属的桌宠；绑定专属的 suite-a 不在其中。
        let shared = &list.spaces[0];
        assert_eq!(shared.space_id, layout::SHARED_SPACE_ID);
        assert_eq!(shared.ownership, "shared");
        assert_eq!(shared.binding, "shared");
        assert_eq!(shared.suite_id, None);
        assert_eq!(shared.name, None);
        let shared_pets: Vec<_> = shared.suites.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(shared_pets, vec!["B 娜", "C"]);
        assert!(shared.viewable);
        assert_eq!(shared.activity_coverage, "exact");

        let active = list
            .spaces
            .iter()
            .find(|space| space.space_id == fixture.short("suite-a"))
            .unwrap();
        assert_eq!(active.ownership, "attached");
        assert_eq!(active.binding, "dedicated");
        assert_eq!(active.suite_id.as_deref(), Some("suite-a"));
        assert_eq!(active.name.as_deref(), Some("阿鲸"));
        assert!(active.viewable);

        let preserved = list
            .spaces
            .iter()
            .find(|space| space.space_id == fixture.short("suite-gone"))
            .unwrap();
        assert_eq!(preserved.ownership, "preserved");
        assert_eq!(preserved.suite_id.as_deref(), Some("suite-gone"));
        assert_eq!(preserved.name.as_deref(), Some("旧桌宠"));
        assert!(preserved.registered_at.is_some());

        let legacy = list
            .spaces
            .iter()
            .find(|space| space.space_id == fixture.short("suite-legacy"))
            .unwrap();
        assert_eq!(legacy.ownership, "preserved");
        assert_eq!(legacy.suite_id.as_deref(), Some("suite-legacy"));
        assert_eq!(legacy.name, None);

        let unknown = list
            .spaces
            .iter()
            .find(|space| space.space_id == unknown)
            .unwrap();
        assert_eq!(unknown.ownership, "unconfirmed");
        assert_eq!(unknown.reason.as_deref(), Some("owner-unverified"));
        assert_eq!(unknown.viewable, true);

        // 共享在前、关联其次、保留居中、待确认在后。
        assert_eq!(list.spaces[1].ownership, "attached");
        assert_eq!(list.spaces[2].ownership, "preserved");
        assert_eq!(list.spaces[3].ownership, "preserved");
        assert_eq!(list.spaces[4].ownership, "unconfirmed");
    }

    #[test]
    fn switching_a_pet_to_dedicated_moves_it_out_of_the_shared_list_without_moving_files() {
        let fixture = Fixture::new("binding-list");
        fixture.canonical(&[("suite-a", "A"), ("suite-b", "B")]);
        let shared = fixture.shared();
        std::fs::write(shared.join("notes.md"), b"shared").unwrap();

        let list = fixture.list();
        let names: Vec<_> = list.spaces[0]
            .suites
            .iter()
            .map(|suite| suite.suite_id.as_str())
            .collect();
        assert_eq!(names, vec!["suite-a", "suite-b"]);

        fixture.dedicated("suite-a");
        let list = fixture.list();
        let names: Vec<_> = list.spaces[0]
            .suites
            .iter()
            .map(|suite| suite.suite_id.as_str())
            .collect();
        assert_eq!(names, vec!["suite-b"]);
        // 切换绑定不搬运文件：专属工作区起初是空的，共享文件原地保留。
        let dedicated = list
            .spaces
            .iter()
            .find(|space| space.suite_id.as_deref() == Some("suite-a"))
            .unwrap();
        assert_eq!(dedicated.last_activity_at, None);
        assert!(shared.join("notes.md").is_file());

        // 切回共享后重新出现在共享列表；专属目录作为成果保留，直到用户自行处理。
        layout::write_binding(&fixture.home, "suite-a", WorkspaceBinding::Shared).unwrap();
        let list = fixture.list();
        let names: Vec<_> = list.spaces[0]
            .suites
            .iter()
            .map(|suite| suite.suite_id.as_str())
            .collect();
        assert_eq!(names, vec!["suite-a", "suite-b"]);
        // suite-a 仍在 canonical：它的专属工作区仍是 attached，而不是保留项。
        let orphan = list
            .spaces
            .iter()
            .find(|space| space.space_id == fixture.short("suite-a"))
            .unwrap();
        assert_eq!(orphan.ownership, "attached");
    }

    #[test]
    fn canonical_name_wins_over_stale_sidecar_name() {
        let fixture = Fixture::new("stale-name");
        assert_eq!(fixture.canonical(&[("suite-live", "新名字")]), 0);
        fixture.dedicated("suite-live");
        fixture.sidecar("suite-live", "旧名字", "2026-10-31T10:00:00Z");

        let list = fixture.list();
        let active = list
            .spaces
            .iter()
            .find(|space| space.space_id == fixture.short("suite-live"))
            .unwrap();
        assert_eq!(active.ownership, "attached");
        assert_eq!(active.name.as_deref(), Some("新名字"));
    }

    #[test]
    fn canonical_unavailable_never_claims_preserved_or_invents_names() {
        let fixture = Fixture::new("no-canonical");
        fixture.dedicated("suite-gone");
        fixture.sidecar("suite-gone", "旧桌宠", "2026-10-31T10:00:00Z");
        fixture.shared();

        let list = fixture.list();
        assert_eq!(list.canonical, "unavailable");
        assert_eq!(list.revision, None);
        // 共享目录仍是共享的，但不能声称哪些桌宠在用它。
        let shared = &list.spaces[0];
        assert_eq!(shared.ownership, "shared");
        assert_eq!(shared.reason.as_deref(), Some("canonical-unavailable"));
        assert!(shared.suites.is_empty());
        // 没有 canonical：即使有 sidecar 也只能是归属待确认。
        let space = &list.spaces[1];
        assert_eq!(space.ownership, "unconfirmed");
        assert_eq!(space.reason.as_deref(), Some("canonical-unavailable"));
        // 已登记名称可作恢复信息展示，但不是已确认删除结论。
        assert_eq!(space.name.as_deref(), Some("旧桌宠"));
        assert!(space.viewable);
    }

    #[test]
    fn restored_canonical_confirms_preserved_spaces_without_inventing_metadata() {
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
        fixture.dedicated(legacy_id);
        fixture.private(legacy_id, true);
        let unknown = "fedcba987654";
        std::fs::create_dir_all(
            crate::profile::dedicated_workspace_directory_for_short_id(&fixture.home, unknown),
        )
        .unwrap();

        std::fs::write(
            fixture
                .data_root()
                .join("suite-library/preferences.json"),
            "{ broken",
        )
        .unwrap();
        let unavailable = fixture.list();
        assert_eq!(unavailable.canonical, "unavailable");
        assert_eq!(
            unavailable
                .spaces
                .iter()
                .find(|space| space.space_id == fixture.short(legacy_id))
                .unwrap()
                .ownership,
            "unconfirmed"
        );

        assert!(matches!(
            fixture.store().restore_backup(),
            LoadStatus::Ready { revision: 2, .. }
        ));

        // The task record proves the legacy suite ID, but no sidecar means no
        // name or registration time.
        let restored = fixture.list();
        assert_eq!(restored.canonical, "ready");
        assert_eq!(restored.revision, Some(2));
        let legacy = restored
            .spaces
            .iter()
            .find(|space| space.space_id == fixture.short(legacy_id))
            .unwrap();
        assert_eq!(legacy.ownership, "preserved");
        assert_eq!(legacy.suite_id.as_deref(), Some(legacy_id));
        assert_eq!(legacy.name, None);
        assert_eq!(legacy.registered_at, None);
        assert!(!layout::suite_directory(&fixture.home, legacy_id)
            .unwrap()
            .join(SPACE_METADATA_FILE)
            .exists());

        let unknown = restored
            .spaces
            .iter()
            .find(|space| space.space_id == unknown)
            .unwrap();
        assert_eq!(unknown.ownership, "unconfirmed");
        assert_eq!(unknown.name, None);
        assert_eq!(unknown.registered_at, None);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_workspaces() {
        let fixture = Fixture::new("symlink");
        fixture.canonical(&[("suite-a", "A")]);
        let outside = fixture.root.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), b"outside").unwrap();
        std::os::unix::fs::symlink(&outside, fixture.home.join("workspace")).unwrap();
        let evil = fixture.short("suite-evil");
        fixture.dedicated("suite-evil");
        std::fs::remove_dir_all(layout::dedicated_workspace(&fixture.home, "suite-evil").unwrap())
            .unwrap();
        std::os::unix::fs::symlink(
            &outside,
            crate::profile::dedicated_workspace_directory_for_short_id(&fixture.home, &evil),
        )
        .unwrap();

        let list = fixture.list();
        for space_id in [layout::SHARED_SPACE_ID.to_owned(), evil.clone()] {
            let space = list
                .spaces
                .iter()
                .find(|space| space.space_id == space_id)
                .unwrap();
            assert_eq!(space.ownership, "unconfirmed");
            assert_eq!(space.reason.as_deref(), Some("unsafe-space"));
            assert!(!space.viewable);
            assert_eq!(space.workspace_path, None);
            assert!(fixture.snapshot(&space_id).is_err());
            assert!(resolve_workspace(&fixture.home, &space_id).is_err());
        }

        // 探测套组空间时，符号链接同样不能报告为存在。
        let probe = probe_suite_space(&fixture.home, "suite-evil").unwrap();
        assert_eq!(probe.status, "unknown");
        assert_eq!(probe.location, None);
    }

    #[test]
    fn snapshot_is_read_only_and_survives_corrupt_task_state() {
        let fixture = Fixture::new("snapshot");
        fixture.canonical(&[("suite-a", "A")]);
        let workspace = fixture.dedicated("suite-a");
        std::fs::write(workspace.join("notes.md"), b"hello").unwrap();
        let state = layout::suite_directory(&fixture.home, "suite-a")
            .unwrap()
            .join("state.json");
        std::fs::write(&state, b"{ not json").unwrap();
        let before_state = std::fs::read(&state).unwrap();

        let snapshot = fixture.snapshot(&fixture.short("suite-a")).unwrap();
        assert_eq!(snapshot.ownership, "attached");
        assert_eq!(snapshot.binding, "dedicated");
        assert_eq!(snapshot.suite_id.as_deref(), Some("suite-a"));
        assert_eq!(snapshot.task_state, "unreadable");
        assert_eq!(snapshot.tasks.len(), 0);
        assert_eq!(snapshot.files.len(), 1);
        assert_eq!(snapshot.files[0].name, "notes.md");
        // 原始损坏证据不被覆盖或删除。
        assert_eq!(std::fs::read(&state).unwrap(), before_state);
    }

    #[test]
    fn shared_snapshot_scopes_tasks_to_the_requesting_suite_or_merges_them() {
        let fixture = Fixture::new("shared-snapshot");
        fixture.canonical(&[("suite-a", "A"), ("suite-b", "B"), ("suite-c", "C")]);
        fixture.shared();
        fixture.private("suite-a", true);
        fixture.private("suite-b", true);
        fixture.dedicated("suite-c");

        let merged = fixture.snapshot(layout::SHARED_SPACE_ID).unwrap();
        assert_eq!(merged.binding, "shared");
        assert_eq!(merged.suite_id, None);
        assert_eq!(merged.task_state, "ready");
        let mut task_suites: Vec<_> = merged
            .tasks
            .iter()
            .map(|task| task.suite_id.as_str())
            .collect();
        task_suites.sort();
        // 绑定专属的 suite-c 的任务不出现在共享工作区里。
        assert_eq!(task_suites, vec!["suite-a", "suite-b"]);
        let pets: Vec<_> = merged
            .suites
            .iter()
            .map(|suite| suite.suite_id.as_str())
            .collect();
        assert_eq!(pets, vec!["suite-a", "suite-b"]);

        let scoped = space_snapshot(
            &fixture.home,
            &fixture.data_root(),
            layout::SHARED_SPACE_ID,
            Some("suite-a"),
        )
        .unwrap();
        assert_eq!(scoped.suite_id.as_deref(), Some("suite-a"));
        assert_eq!(scoped.name.as_deref(), Some("A"));
        assert_eq!(scoped.tasks.len(), 1);
        // 专属绑定的 suite 不属于共享工作区。
        assert_eq!(
            space_snapshot(
                &fixture.home,
                &fixture.data_root(),
                layout::SHARED_SPACE_ID,
                Some("suite-c"),
            )
            .err()
            .as_deref(),
            Some("suite-not-in-space")
        );
    }

    #[test]
    fn viewing_an_uninitialized_profile_creates_nothing() {
        let fixture = Fixture::new("no-write");
        fixture.canonical(&[("suite-a", "A")]);

        let list = fixture.list();
        assert!(list.spaces.is_empty());
        assert_eq!(list.unreadable_count, 0);
        assert_eq!(
            probe_suite_space(&fixture.home, "suite-a").unwrap().status,
            "absent"
        );
        assert!(fixture
            .snapshot(layout::SHARED_SPACE_ID)
            .err()
            .is_some_and(|code| code == "space-not-found"));
        assert!(!layout::shared_workspace(&fixture.home).exists());
        assert!(!layout::dedicated_workspace(&fixture.home, "suite-a")
            .unwrap()
            .exists());
        // 只读列表不初始化 suite 私有目录。
        assert!(!layout::private_root(&fixture.home).exists());
    }

    #[test]
    fn probe_reports_the_binding_and_its_directory_facts() {
        let fixture = Fixture::new("probe");
        let absent = probe_suite_space(&fixture.home, "suite-a").unwrap();
        assert_eq!(absent.status, "absent");
        assert_eq!(absent.binding, "shared");
        assert_eq!(absent.space_id, layout::SHARED_SPACE_ID);
        assert_eq!(absent.location, None);

        let shared = fixture.shared();
        let present = probe_suite_space(&fixture.home, "suite-a").unwrap();
        assert_eq!(present.status, "exists");
        assert_eq!(present.binding, "shared");
        assert_eq!(
            present.location.as_deref(),
            Some(shared.to_string_lossy().as_ref())
        );

        // 绑定专属后在目录建立之前是 absent，而不是回退到共享工作区。
        fixture.private("suite-a", false);
        layout::write_binding(&fixture.home, "suite-a", WorkspaceBinding::Dedicated).unwrap();
        let pending = probe_suite_space(&fixture.home, "suite-a").unwrap();
        assert_eq!(pending.status, "absent");
        assert_eq!(pending.binding, "dedicated");
        assert_eq!(pending.space_id, fixture.short("suite-a"));
        let dedicated = layout::dedicated_workspace(&fixture.home, "suite-a").unwrap();
        std::fs::create_dir_all(&dedicated).unwrap();
        let ready = probe_suite_space(&fixture.home, "suite-a").unwrap();
        assert_eq!(ready.status, "exists");
        assert_eq!(
            ready.location.as_deref(),
            Some(dedicated.to_string_lossy().as_ref())
        );

        // 绑定文件损坏：不猜测落点。
        std::fs::write(
            layout::suite_directory(&fixture.home, "suite-a")
                .unwrap()
                .join(layout::WORKSPACE_BINDING_FILE),
            b"{ broken",
        )
        .unwrap();
        assert_eq!(
            probe_suite_space(&fixture.home, "suite-a").err().as_deref(),
            Some("workspace-binding-invalid")
        );
    }

    #[test]
    fn snapshot_rejects_paths_outside_the_space_workspace() {
        let fixture = Fixture::new("paths");
        fixture.canonical(&[("suite-a", "A")]);
        let space_id = fixture.short("suite-a");
        let workspace = fixture.dedicated("suite-a");
        std::fs::write(workspace.join("notes.md"), b"hello").unwrap();
        let private = layout::suite_directory(&fixture.home, "suite-a").unwrap();
        std::fs::write(private.join("space.json"), b"{}").unwrap();

        assert!(checked_space_file(
            &fixture.home,
            &space_id,
            workspace.join("notes.md").to_string_lossy().as_ref()
        )
        .is_ok());
        #[cfg(windows)]
        {
            let home = PathBuf::from(
                fixture
                    .home
                    .to_string_lossy()
                    .strip_prefix(r"\\?\")
                    .expect("fixture root uses the extended Windows path prefix"),
            );
            let raw_workspace =
                crate::profile::dedicated_workspace_directory_for_short_id(&home, &space_id);
            assert!(checked_space_file(
                &home,
                &space_id,
                raw_workspace.join("notes.md").to_string_lossy().as_ref()
            )
            .is_ok());
        }
        for path in [
            workspace
                .join("../../data/assistant-private/x/space.json")
                .to_string_lossy()
                .into_owned(),
            workspace
                .join("../../outside.txt")
                .to_string_lossy()
                .into_owned(),
            "notes.exe".to_owned(),
        ] {
            assert!(checked_space_file(&fixture.home, &space_id, &path).is_err(), "{path}");
        }
        // 共享标识只解析到共享工作区；非法标识不解析到任何目录。
        assert!(checked_space_file(&fixture.home, "../../etc", "notes.md").is_err());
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
                &fixture.home,
                "suite-a",
                id,
                "pet-chat",
                "整理资料",
                None,
                None,
                Some(fixture.data_root()),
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
            &other.home,
            "suite-a",
            "task-3",
            "pet-chat",
            "整理资料",
            None,
            None,
            Some(other.data_root()),
            None,
        )
        .is_ok());
    }

    #[test]
    fn lists_are_bounded_and_report_truncation() {
        let fixture = Fixture::new("budget");
        fixture.canonical(&[("suite-a", "A")]);
        for index in 0..(MAX_SPACES + 1) {
            std::fs::create_dir_all(
                crate::profile::dedicated_workspace_directory_for_short_id(
                    &fixture.home,
                    &format!("{index:012x}"),
                ),
            )
            .unwrap();
        }
        let list = fixture.list();
        assert!(list.truncated);
        assert_eq!(list.spaces.len(), MAX_SPACES);
    }

    #[test]
    fn unrelated_directories_in_the_profile_root_are_not_spaces() {
        let fixture = Fixture::new("not-a-space");
        fixture.canonical(&[("suite-a", "A")]);
        for name in [
            "data",
            "credentials.json",
            "workspace-old",
            "workspace-",
            "workspaces",
            "Workspace-0123456789ab",
        ] {
            let path = fixture.home.join(name);
            if name == "credentials.json" {
                std::fs::write(&path, b"{}").unwrap();
            } else {
                std::fs::create_dir_all(&path).unwrap();
            }
        }
        assert!(fixture.list().spaces.is_empty());
    }
}
