//! Managed skill script execution (ZP-2026-0158 B, M1).
//!
//! One language-agnostic app tool `skill_run`: the native broker prepares a
//! revision-pinned snapshot of the registered skill's entrypoint and declared
//! resources inside the pet's own authoring workspace, then executes it with
//! an app-managed runtime. No bare PATH lookup, no inherited provider
//! credentials; the broker never writes the registry source. These are
//! same-user working copies, not an OS filesystem sandbox.

use crate::commands::skills::ChatSkillSnapshot;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::io::AsyncReadExt;

const MAX_SNAPSHOT_FILES: usize = 512;
const MAX_SNAPSHOT_BYTES: u64 = 128 * 1024 * 1024;
const MAX_SINGLE_RESOURCE_BYTES: u64 = 32 * 1024 * 1024;
pub(crate) const MAX_SCRIPT_ARGS: usize = 16;
pub(crate) const MAX_RESOURCE_ARGS: usize = 64;
const CAPTURE_BYTES: usize = 4 * 1024 * 1024;
const PREVIEW_BYTES: usize = 32 * 1024;
pub(crate) const DEFAULT_TIMEOUT_SECS: u64 = 120;
pub(crate) const MAX_TIMEOUT_SECS: u64 = 600;

/// Validated model arguments for one `skill_run` call.
#[derive(Clone, Debug)]
pub(crate) struct SkillRunRequest {
    pub skill_id: String,
    pub revision: String,
    pub entrypoint: String,
    pub args: Vec<String>,
    pub resources: Vec<String>,
    pub inputs: Vec<String>,
    pub runtime: Option<String>,
    pub timeout_secs: u64,
    /// 创作工程（ZP-2026-0181）：`projects/` 下的目录名，或工作区相对 / 绝对位置。
    pub project: Option<String>,
}

/// Workspace handoff inputs come only from the pet's own attachment directory
/// (ZP-2026-0158 D), keeping arbitrary workspace files out of script runs.
pub(crate) const MAX_INPUT_ARGS: usize = 16;
const INPUT_PREFIX: &str = "authoring/inputs/";

pub(crate) fn valid_input_path(path: &str) -> bool {
    valid_relative_path(path)
        && path.len() <= 512
        && path
            .strip_prefix(INPUT_PREFIX)
            .is_some_and(|rest| !rest.is_empty() && !rest.contains('/'))
}

/// 工程模式下 inputs 还可以是 `projects/<工程>/…` 里的文件；真实路径与归属在准备
/// 快照时核对。
pub(crate) fn valid_project_input_path(path: &str) -> bool {
    valid_relative_path(path)
        && path.len() <= 512
        && path
            .strip_prefix("projects/")
            .and_then(|rest| rest.split_once('/'))
            .is_some_and(|(project, file)| {
                super::super::projects::is_safe_component(project) && !file.is_empty()
            })
}

pub(crate) fn valid_relative_path(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= 4096
        && !path.contains('\\')
        && !path.contains(':')
        && !path.contains('\0')
        && !path.chars().any(|c| c.is_control())
        && !path.starts_with('/')
        && !path
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..")
}

pub(crate) fn valid_entrypoint(path: &str) -> bool {
    valid_relative_path(path)
        && Path::new(path)
            .extension()
            .and_then(|extension| extension.to_str())
            .map(|extension| {
                matches!(
                    extension.to_ascii_lowercase().as_str(),
                    "py" | "pyw" | "mjs" | "cjs" | "js"
                )
            })
            .unwrap_or(false)
}

/// Effective runtime for an entrypoint: the explicit choice wins, otherwise
/// the script extension decides. Python only ever means the managed runtime.
pub(crate) fn effective_runtime(request: &SkillRunRequest) -> Result<&'static str, &'static str> {
    if let Some("node" | "python") = request.runtime.as_deref() {
        return Ok(match request.runtime.as_deref() {
            Some("node") => "node",
            _ => "python",
        });
    }
    if request.runtime.is_some() {
        return Err("invalid-arguments");
    }
    let extension = Path::new(&request.entrypoint)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "py" | "pyw" => Ok("python"),
        "mjs" | "cjs" | "js" => Ok("node"),
        _ => Err("unsupported-entrypoint"),
    }
}

#[derive(Debug)]
struct SnapshotFile {
    relative: String,
    sha256: String,
    bytes: u64,
}

#[derive(Debug)]
pub(crate) struct PreparedSnapshot {
    source_directory: PathBuf,
    skills_snapshot: Option<Arc<ChatSkillSnapshot>>,
    workspace: PathBuf,
    run_relative: String,
    run_directory: PathBuf,
    /// 工程模式下经授权的工程根（真实路径）；脚本由环境变量得到它。
    project: Option<PathBuf>,
    entrypoint_relative: String,
    files: Vec<SnapshotFile>,
    manifest_sha256: String,
}

impl SkillRunRequest {
    pub(crate) fn from_host(request: &super::HostRequest) -> Result<Self, &'static str> {
        if request.tool != "skill_run" {
            return Err("host-request-not-pending");
        }
        Ok(Self {
            skill_id: request.skill_id.clone().ok_or("host-request-not-pending")?,
            revision: request
                .skill_revision
                .clone()
                .ok_or("host-request-not-pending")?,
            entrypoint: request
                .entrypoint
                .clone()
                .ok_or("host-request-not-pending")?,
            args: request.skill_args.clone().unwrap_or_default(),
            resources: request.resources.clone().unwrap_or_default(),
            inputs: request.skill_inputs.clone().unwrap_or_default(),
            runtime: request.skill_runtime.clone(),
            timeout_secs: request.timeout_secs.unwrap_or(DEFAULT_TIMEOUT_SECS),
            project: request.project_path.clone(),
        })
    }
}

/// The run directory is an editable working copy under the same OS user,
/// not a filesystem sandbox. Approval pins exactly the copied source bytes;
/// recheck them immediately before spawning and never reuse this snapshot for
/// another approval. A changed working copy needs a new invocation/card.
pub(super) fn verify_snapshot(snapshot: &PreparedSnapshot) -> Result<(), &'static str> {
    let metadata =
        std::fs::symlink_metadata(&snapshot.run_directory).map_err(|_| "snapshot-changed")?;
    if !metadata.is_dir()
        || metadata.file_type().is_symlink()
        || std::fs::canonicalize(&snapshot.run_directory).ok().as_ref()
            != Some(&snapshot.run_directory)
    {
        return Err("snapshot-changed");
    }
    let manifest = read_regular_file(
        &snapshot.run_directory.join("run-manifest.json"),
        MAX_SINGLE_RESOURCE_BYTES,
    )
    .map_err(|_| "snapshot-changed")?;
    if format!("{:x}", Sha256::digest(&manifest)) != snapshot.manifest_sha256 {
        return Err("snapshot-changed");
    }
    for file in &snapshot.files {
        let mut path = snapshot.run_directory.clone();
        for component in file.relative.split('/') {
            path.push(component);
            let metadata = std::fs::symlink_metadata(&path).map_err(|_| "snapshot-changed")?;
            if metadata.file_type().is_symlink() {
                return Err("snapshot-changed");
            }
        }
        let bytes =
            read_regular_file(&path, MAX_SINGLE_RESOURCE_BYTES).map_err(|_| "snapshot-changed")?;
        if bytes.len() as u64 != file.bytes
            || format!("{:x}", Sha256::digest(&bytes)) != file.sha256
        {
            return Err("snapshot-changed");
        }
    }
    // An extra sibling module can alter imports even when the entrypoint is
    // unchanged. Reject additions as well as modified declared resources.
    let allowed: std::collections::HashSet<&str> = snapshot
        .files
        .iter()
        .map(|file| file.relative.as_str())
        .chain(["run-manifest.json"])
        .collect();
    let mut stack = vec![(snapshot.run_directory.clone(), String::new())];
    while let Some((directory, prefix)) = stack.pop() {
        for entry in std::fs::read_dir(directory).map_err(|_| "snapshot-changed")? {
            let entry = entry.map_err(|_| "snapshot-changed")?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let relative = if prefix.is_empty() {
                name
            } else {
                format!("{prefix}/{name}")
            };
            let metadata =
                std::fs::symlink_metadata(entry.path()).map_err(|_| "snapshot-changed")?;
            if metadata.file_type().is_symlink() {
                return Err("snapshot-changed");
            }
            if metadata.is_dir() {
                // Empty unexpected directories are also outside the approved
                // snapshot, and avoid unbounded traversal of added trees.
                if !allowed
                    .iter()
                    .any(|path| path.starts_with(&(relative.clone() + "/")))
                {
                    return Err("snapshot-changed");
                }
                stack.push((entry.path(), relative));
            } else if !metadata.is_file() || !allowed.contains(relative.as_str()) {
                return Err("snapshot-changed");
            }
        }
    }
    Ok(())
}

pub(super) struct AuthoringRuntime {
    pub root: PathBuf,
    pub canonical_validator: PathBuf,
    pub node: PathBuf,
}

fn entry_revision(root: &Path) -> Result<String, &'static str> {
    let bytes = std::fs::read(root.join("SKILL.md")).map_err(|_| "skill-unavailable")?;
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

fn read_regular_file(path: &Path, max_bytes: u64) -> Result<Vec<u8>, &'static str> {
    let metadata = std::fs::symlink_metadata(path).map_err(|_| "resource-not-found")?;
    // Symlinks and reparse points never enter a snapshot; only regular files.
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("resource-out-of-scope");
    }
    if metadata.len() > max_bytes {
        return Err("resource-too-large");
    }
    std::fs::read(path).map_err(|_| "resource-unavailable")
}

/// Copies one declared resource (file or bounded directory) into the
/// snapshot, preserving the relative layout and enforcing budgets.
fn copy_resource(
    source_root: &Path,
    relative: &str,
    destination_root: &Path,
    files: &mut Vec<SnapshotFile>,
    budget_files: &mut usize,
    budget_bytes: &mut u64,
) -> Result<(), &'static str> {
    // Inspect intermediate components too: testing only the leaf would allow
    // `scripts/run.py` to cross a symlinked `scripts/` directory.
    let mut checked = source_root.to_path_buf();
    for component in relative.split('/') {
        checked.push(component);
        let metadata = std::fs::symlink_metadata(&checked).map_err(|_| "resource-not-found")?;
        if metadata.file_type().is_symlink() {
            return Err("resource-out-of-scope");
        }
    }
    let copy_file = |source: &Path,
                     relative: &str,
                     budget_bytes: &mut u64|
     -> Result<SnapshotFile, &'static str> {
        let bytes = read_regular_file(source, MAX_SINGLE_RESOURCE_BYTES)?;
        if *budget_bytes < bytes.len() as u64 {
            return Err("snapshot-too-large");
        }
        let destination = destination_root.join(relative);
        if let Some(parent) = destination.parent() {
            std::fs::create_dir_all(parent).map_err(|_| "snapshot-unavailable")?;
        }
        std::fs::write(&destination, &bytes).map_err(|_| "snapshot-unavailable")?;
        *budget_bytes -= bytes.len() as u64;
        Ok(SnapshotFile {
            relative: relative.to_owned(),
            sha256: format!("{:x}", Sha256::digest(&bytes)),
            bytes: bytes.len() as u64,
        })
    };
    let source = source_root.join(relative);
    let metadata = std::fs::symlink_metadata(&source).map_err(|_| "resource-not-found")?;
    if metadata.file_type().is_symlink() {
        return Err("resource-out-of-scope");
    }
    if metadata.is_file() {
        if *budget_files == 0 {
            return Err("snapshot-too-large");
        }
        *budget_files -= 1;
        files.push(copy_file(&source, relative, budget_bytes)?);
        return Ok(());
    }
    if !metadata.is_dir() {
        return Err("resource-out-of-scope");
    }
    let mut stack = vec![(source, relative.to_owned())];
    while let Some((directory, prefix)) = stack.pop() {
        let entries = std::fs::read_dir(&directory).map_err(|_| "resource-unavailable")?;
        for entry in entries {
            let entry = entry.map_err(|_| "resource-unavailable")?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.contains('\0') || name.chars().any(|c| c.is_control()) {
                return Err("resource-out-of-scope");
            }
            let child = entry.path();
            let child_relative = format!("{prefix}/{name}");
            let metadata = std::fs::symlink_metadata(&child).map_err(|_| "resource-unavailable")?;
            if metadata.file_type().is_symlink() {
                return Err("resource-out-of-scope");
            }
            if metadata.is_dir() {
                stack.push((child, child_relative));
            } else if metadata.is_file() {
                if *budget_files == 0 {
                    return Err("snapshot-too-large");
                }
                *budget_files -= 1;
                files.push(copy_file(&child, &child_relative, budget_bytes)?);
            } else {
                return Err("resource-out-of-scope");
            }
        }
    }
    Ok(())
}

/// Copies one workspace handoff input to `<run>/inputs/<name>`; used by
/// `prepare_snapshot` outside `copy_resource`'s skill-root scope.
fn copy_handoff_input(
    source: &Path,
    name: &str,
    destination_root: &Path,
    budget_bytes: &mut u64,
) -> Result<SnapshotFile, &'static str> {
    let bytes = read_regular_file(source, MAX_SINGLE_RESOURCE_BYTES)?;
    if *budget_bytes < bytes.len() as u64 {
        return Err("snapshot-too-large");
    }
    let relative = format!("inputs/{name}");
    let destination = destination_root.join(&relative);
    if let Some(parent) = destination.parent() {
        std::fs::create_dir_all(parent).map_err(|_| "snapshot-unavailable")?;
    }
    std::fs::write(&destination, &bytes).map_err(|_| "snapshot-unavailable")?;
    *budget_bytes -= bytes.len() as u64;
    Ok(SnapshotFile {
        relative,
        sha256: format!("{:x}", Sha256::digest(&bytes)),
        bytes: bytes.len() as u64,
    })
}

/// 一个已经按授权解析好的输入：`source` 是真实路径，`name` 是快照 `inputs/` 里的文件名。
struct ResolvedInput {
    source: PathBuf,
    name: String,
}

/// 旧路线的输入：只能是本宠 `authoring/inputs/` 下的交接文件（ZP-2026-0158 D），
/// 任意工作区文件不进入脚本运行。
fn handoff_inputs(workspace: &Path, inputs: &[String]) -> Result<Vec<ResolvedInput>, &'static str> {
    let workspace = std::fs::canonicalize(workspace).map_err(|_| "workspace-unavailable")?;
    inputs
        .iter()
        .map(|input| handoff_input(&workspace, input))
        .collect()
}

fn handoff_input(workspace: &Path, input: &str) -> Result<ResolvedInput, &'static str> {
    {
        {
            let name = input
                .strip_prefix(INPUT_PREFIX)
                .ok_or("invalid-arguments")?;
            if name.is_empty() || name.contains('/') {
                return Err("invalid-arguments");
            }
            let source = workspace.join(input);
            let metadata = std::fs::symlink_metadata(&source).map_err(|_| "input-not-found")?;
            if metadata.file_type().is_symlink() || !metadata.is_file() {
                return Err("input-out-of-scope");
            }
            // The artifact must resolve inside this pet's workspace; a link
            // swapped in after the attach handoff must not escape it.
            let resolved = std::fs::canonicalize(&source).map_err(|_| "input-not-found")?;
            if !resolved.starts_with(workspace) {
                return Err("input-out-of-scope");
            }
            Ok(ResolvedInput {
                source: resolved,
                name: name.to_owned(),
            })
        }
    }
}

/// 工程引用的写法：`projects/` 下的目录名，或工作区相对 / 绝对位置。
pub(crate) fn valid_project_reference(value: &str) -> bool {
    let bounded = !value.is_empty()
        && value.len() <= 4096
        && !value.contains('\\')
        && !value.contains('\0')
        && !value.chars().any(char::is_control);
    bounded
        && if Path::new(value).is_absolute() {
            !value
                .split('/')
                .skip(1)
                .any(|part| part.is_empty() || part == "..")
        } else {
            // 单独的目录名按工程 ID 处理；带分隔符的相对位置不能从隐藏目录开始。
            if value.contains('/') {
                valid_relative_path(value) && !value.starts_with('.')
            } else {
                super::super::projects::is_safe_component(value)
            }
        }
}

/// 工程模式：`project` 必须是已存在的工程（或用户指定位置），输入还可以引用工程
/// 内的普通文件。工作区之外的工程沿用外部读写授权。
fn project_inputs(
    state: &super::super::Suite,
    task_id: &str,
    inputs: &[String],
    project: Option<&Path>,
) -> Result<Vec<ResolvedInput>, &'static str> {
    let mut seen = std::collections::HashSet::new();
    inputs
        .iter()
        .map(|input| {
            let resolved = match handoff_input(&state.workspace, input) {
                Ok(handoff) => handoff,
                Err(_) => {
                    let project = project.ok_or("invalid-arguments")?;
                    let reference = input.strip_prefix("projects/").ok_or("invalid-arguments")?;
                    if reference.is_empty() || reference.contains('\\') || reference.contains(':') {
                        return Err("invalid-arguments");
                    }
                    let source = state.workspace.join("projects").join(reference);
                    let metadata =
                        std::fs::symlink_metadata(&source).map_err(|_| "input-not-found")?;
                    if metadata.file_type().is_symlink() || !metadata.is_file() {
                        return Err("input-out-of-scope");
                    }
                    let resolved = std::fs::canonicalize(&source).map_err(|_| "input-not-found")?;
                    if !resolved.starts_with(project) {
                        return Err("input-out-of-scope");
                    }
                    ResolvedInput {
                        source: resolved,
                        name: std::path::Path::new(input)
                            .file_name()
                            .and_then(|value| value.to_str())
                            .ok_or("invalid-arguments")?
                            .to_owned(),
                    }
                }
            };
            // 快照里的 inputs/ 是平铺目录：同名输入会互相覆盖。
            if !seen.insert(resolved.name.clone()) {
                return Err("invalid-arguments");
            }
            state.permitted_path(&resolved.source)?;
            if !resolved.source.starts_with(&state.workspace) {
                let active = state.active.get(task_id).ok_or("task-not-active")?;
                let granted = state.permission == "full"
                    || active.grants.iter().any(|scope| {
                        scope.operation == "read"
                            && (super::super::within(
                                &resolved.source,
                                &scope.path,
                                &scope.identity,
                            ) || resolved.source.starts_with(&scope.path))
                    });
                if !granted {
                    return Err("permission-denied");
                }
            }
            Ok(resolved)
        })
        .collect()
}

/// Prepares the revision-pinned snapshot inside the pet's authoring
/// workspace. The registry source is never written to; the SKILL.md revision
/// is verified before and after the copy so a changed source cannot mix
/// revisions with an approved run.
pub(crate) fn prepare_snapshot(
    env: &crate::commands::skills::SkillsEnv,
    suite_id: Option<&str>,
    skills_snapshot: Option<Arc<ChatSkillSnapshot>>,
    workspace: &Path,
    request: &SkillRunRequest,
) -> Result<PreparedSnapshot, &'static str> {
    if request.project.is_some() {
        return Err("invalid-arguments");
    }
    let inputs = handoff_inputs(workspace, &request.inputs)?;
    prepare_snapshot_with_inputs(
        env,
        suite_id,
        skills_snapshot,
        workspace,
        request,
        inputs,
        None,
    )
}

/// 工程路线（ZP-2026-0181）：按当前任务的授权解析工程，输入可以引用工程内的文件。
pub(in crate::commands::assistant) fn prepare_project_snapshot(
    env: &crate::commands::skills::SkillsEnv,
    suite_id: Option<&str>,
    skills_snapshot: Option<Arc<ChatSkillSnapshot>>,
    state: &super::super::Suite,
    task_id: &str,
    request: &SkillRunRequest,
) -> Result<PreparedSnapshot, &'static str> {
    let project = match request.project.as_deref() {
        Some(reference) => Some(
            super::super::projects::resolve_target(state, task_id, reference)
                .map_err(super::super::projects::code)?,
        ),
        None => None,
    };
    let inputs = project_inputs(state, task_id, &request.inputs, project.as_deref())?;
    prepare_snapshot_with_inputs(
        env,
        suite_id,
        skills_snapshot,
        &state.workspace,
        request,
        inputs,
        project,
    )
}

/// 工程模式下脚本运行成功后，把导出登记进工程记录与索引；尽力而为。
pub(crate) fn record_project_export(snapshot: &PreparedSnapshot) {
    let Some(project) = snapshot.project.as_deref() else {
        return;
    };
    let Ok(report) = std::fs::read(snapshot.run_directory.join("package.report.json")) else {
        return;
    };
    let Ok(report) = serde_json::from_slice::<Value>(&report) else {
        return;
    };
    if report["ok"] != true || !report["metadata"]["version"].is_string() {
        return;
    }
    super::super::projects::record_export(&snapshot.workspace, project, &report);
}

fn prepare_snapshot_with_inputs(
    env: &crate::commands::skills::SkillsEnv,
    suite_id: Option<&str>,
    skills_snapshot: Option<Arc<ChatSkillSnapshot>>,
    workspace: &Path,
    request: &SkillRunRequest,
    inputs: Vec<ResolvedInput>,
    project: Option<PathBuf>,
) -> Result<PreparedSnapshot, &'static str> {
    let (root, registry_fingerprint) = crate::commands::skills::turn_skill_directory(
        env,
        suite_id,
        skills_snapshot.as_deref(),
        &request.skill_id,
    )?;
    if registry_fingerprint != request.revision {
        return Err("skill-revision-mismatch");
    }
    if entry_revision(&root)? != request.revision {
        return Err("skill-changed");
    }
    if !valid_entrypoint(&request.entrypoint) {
        return Err("invalid-arguments");
    }
    for resource in &request.resources {
        if !valid_relative_path(resource) {
            return Err("invalid-arguments");
        }
    }
    // A fresh run directory under authoring/, unique per execution.
    let slug: String = request
        .skill_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let base = format!("{}-{}", slug.trim_matches('-'), &request.revision[..8]);
    let authoring = workspace.join("authoring");
    std::fs::create_dir_all(&authoring).map_err(|_| "workspace-unavailable")?;
    let authoring_metadata =
        std::fs::symlink_metadata(&authoring).map_err(|_| "workspace-unavailable")?;
    let workspace_root = std::fs::canonicalize(workspace).map_err(|_| "workspace-unavailable")?;
    let authoring_root = std::fs::canonicalize(&authoring).map_err(|_| "workspace-unavailable")?;
    if authoring_metadata.file_type().is_symlink() || !authoring_root.starts_with(&workspace_root) {
        return Err("workspace-unavailable");
    }
    let mut counter = 0usize;
    let run_directory = loop {
        let candidate = authoring.join(if counter == 0 {
            base.clone()
        } else {
            format!("{base}-{counter}")
        });
        match std::fs::create_dir(&candidate) {
            Ok(()) => break candidate,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(_) => return Err("workspace-unavailable"),
        }
        counter += 1;
        if counter > 10_000 {
            return Err("workspace-unavailable");
        }
    };
    let mut files = Vec::new();
    let mut budget_files = MAX_SNAPSHOT_FILES;
    let mut budget_bytes = MAX_SNAPSHOT_BYTES;
    let copy_outcome = copy_resource(
        &root,
        &request.entrypoint,
        &run_directory,
        &mut files,
        &mut budget_files,
        &mut budget_bytes,
    )
    .and_then(|_| {
        for resource in &request.resources {
            if resource == &request.entrypoint {
                continue;
            }
            copy_resource(
                &root,
                resource,
                &run_directory,
                &mut files,
                &mut budget_files,
                &mut budget_bytes,
            )?;
        }
        for input in &inputs {
            if budget_files == 0 {
                return Err("snapshot-too-large");
            }
            budget_files -= 1;
            files.push(copy_handoff_input(
                &input.source,
                &input.name,
                &run_directory,
                &mut budget_bytes,
            )?);
        }
        Ok(())
    });
    if let Err(code) = copy_outcome {
        let _ = std::fs::remove_dir_all(&run_directory);
        return Err(code);
    }
    // Re-verify the source revision after copying: a replaced or removed
    // source invalidates the whole snapshot.
    if entry_revision(&root)? != request.revision
        || crate::commands::skills::turn_skill_directory(
            env,
            suite_id,
            skills_snapshot.as_deref(),
            &request.skill_id,
        )
        .map(|(resolved, _)| resolved != root)
        .unwrap_or(true)
    {
        let _ = std::fs::remove_dir_all(&run_directory);
        return Err("skill-changed");
    }
    let manifest = json!({
        "format": "z-pet-skill-run-snapshot",
        "version": 1,
        "skillId": request.skill_id,
        "revision": request.revision,
        "entrypoint": request.entrypoint,
        "files": files
            .iter()
            .map(|file| json!({"path": file.relative, "sha256": file.sha256, "bytes": file.bytes}))
            .collect::<Vec<_>>(),
    });
    let manifest_bytes = serde_json::to_vec(&manifest).map_err(|_| "snapshot-unavailable")?;
    let manifest_sha256 = format!("{:x}", Sha256::digest(&manifest_bytes));
    std::fs::write(run_directory.join("run-manifest.json"), manifest_bytes)
        .map_err(|_| "snapshot-unavailable")?;
    let run_relative = run_directory
        .strip_prefix(workspace)
        .map_err(|_| "workspace-unavailable")?
        .to_string_lossy()
        .replace('\\', "/");
    Ok(PreparedSnapshot {
        source_directory: root,
        skills_snapshot,
        workspace: workspace_root,
        run_relative,
        run_directory: std::fs::canonicalize(run_directory).map_err(|_| "snapshot-unavailable")?,
        project,
        entrypoint_relative: request.entrypoint.clone(),
        files,
        manifest_sha256,
    })
}

async fn capture(mut stream: impl tokio::io::AsyncRead + Unpin) -> (Vec<u8>, bool) {
    let mut output = Vec::new();
    let mut truncated = false;
    let mut buffer = [0u8; 8192];
    loop {
        let count = match stream.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        let keep = count.min(CAPTURE_BYTES.saturating_sub(output.len()));
        output.extend_from_slice(&buffer[..keep]);
        truncated |= keep < count;
    }
    (output, truncated)
}

struct SupervisedOutcome {
    exit_code: Option<i32>,
    timed_out: bool,
    stopped: bool,
    content: String,
    truncated: bool,
}

/// Supervises the runtime child exactly like the terminal tool: timeout,
/// task liveness polling and bounded output capture. Killing the child kills
/// its process group (macOS) or the supervised child (Windows); deliberate
/// setsid/external-broker escapes are outside supervision, same as `bash`.
async fn supervise(
    mut child: tokio::process::Child,
    live: impl Fn() -> bool,
    timeout_secs: u64,
) -> SupervisedOutcome {
    let mut stdout = tokio::spawn(capture(child.stdout.take().expect("piped stdout")));
    let mut stderr = tokio::spawn(capture(child.stderr.take().expect("piped stderr")));
    let deadline = tokio::time::sleep(std::time::Duration::from_secs(
        timeout_secs.clamp(1, MAX_TIMEOUT_SECS),
    ));
    tokio::pin!(deadline);
    let mut policy_tick = tokio::time::interval(std::time::Duration::from_millis(100));
    policy_tick.tick().await;
    let mut timed_out = false;
    let mut stopped = false;
    let status = loop {
        tokio::select! {
            biased;
            _ = &mut deadline => { timed_out = true; break None; }
            _ = policy_tick.tick() => {
                if !live() { stopped = true; break None; }
            }
            status = child.wait() => break status.ok(),
        }
    };
    let _ = child.kill().await;
    let _ = child.wait().await;
    let (stdout_result, stderr_result) = tokio::join!(
        tokio::time::timeout(std::time::Duration::from_secs(1), &mut stdout),
        tokio::time::timeout(std::time::Duration::from_secs(1), &mut stderr),
    );
    let (stdout_bytes, stdout_truncated) = stdout_result
        .ok()
        .and_then(Result::ok)
        .unwrap_or((Vec::new(), true));
    let (stderr_bytes, stderr_truncated) = stderr_result
        .ok()
        .and_then(Result::ok)
        .unwrap_or((Vec::new(), true));
    let mut content = String::from_utf8_lossy(&stdout_bytes).into_owned();
    if !stderr_bytes.is_empty() {
        content.push_str("\n[stderr]\n");
        content.push_str(&String::from_utf8_lossy(&stderr_bytes));
    }
    let captured = content.clone();
    while content.len() > PREVIEW_BYTES
        || serde_json::to_vec(&content).map_or(true, |v| v.len() > PREVIEW_BYTES + 16 * 1024)
    {
        let mut end = content.len().saturating_sub(1024);
        while end > 0 && !content.is_char_boundary(end) {
            end -= 1;
        }
        content.truncate(end);
    }
    SupervisedOutcome {
        exit_code: status.and_then(|status| status.code()),
        timed_out,
        stopped,
        truncated: stdout_truncated || stderr_truncated || content.len() != captured.len(),
        content,
    }
}

/// Spawns the runtime with a clean environment. The executable is always an
/// app-managed absolute path; nothing is resolved through PATH, and provider
/// credentials or loader hooks are never inherited.
pub(super) fn spawn_runtime(
    runtime: &str,
    executable: &Path,
    snapshot: &PreparedSnapshot,
    request: &SkillRunRequest,
    authoring: Option<&AuthoringRuntime>,
) -> Result<tokio::process::Child, &'static str> {
    use std::process::Stdio;
    use tokio::process::Command;
    let mut command = Command::new(executable);
    command.env_clear();
    // 工程模式：宿主只交出已经按授权解析过的工程根，脚本把成品写进工程。
    if let Some(project) = &snapshot.project {
        command.env("ZPET_AUTHORING_PROJECT_ROOT", project);
    }
    if runtime == "python" {
        // Isolated, deterministic interpreter: ignore PYTHON* variables, skip
        // the user site, never write bytecode into the pinned snapshot, and
        // force UTF-8 so Windows pipes carry Chinese output and paths. `-I` is
        // deliberately absent: the script's own directory stays importable.
        command.args(["-E", "-s", "-B", "-X", "utf8"]);
        if let Some(authoring) = authoring {
            command
                .env("ZPET_AUTHORING_COMPONENT_ROOT", &authoring.root)
                .env("ZPET_CANONICAL_VALIDATOR", &authoring.canonical_validator)
                .env("ZPET_NODE", &authoring.node);
        }
    }
    command.arg(snapshot.run_directory.join(&snapshot.entrypoint_relative));
    for argument in &request.args {
        command.arg(argument);
    }
    command
        .current_dir(&snapshot.run_directory)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        command.process_group(0);
        command
            .env("PATH", "/usr/bin:/bin")
            .env("LANG", "en_US.UTF-8")
            .env("LC_ALL", "en_US.UTF-8")
            .env("TMPDIR", &snapshot.run_directory);
    }
    #[cfg(windows)]
    {
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        for name in ["SystemRoot", "WINDIR"] {
            if let Some(value) = std::env::var_os(name) {
                command.env(name, value);
            }
        }
        command.env("TEMP", &snapshot.run_directory);
        command.env("TMP", &snapshot.run_directory);
    }
    command.spawn().map_err(|_| "runtime-spawn-failed")
}

/// Resolves the executable for an effective runtime. Both runtimes are only
/// ever app-managed components: Node through the Pi runtime validation, Python
/// through the managed build manifest. Neither touches a system interpreter.
pub(super) async fn runtime_executable(runtime: &str) -> Result<PathBuf, &'static str> {
    match runtime {
        "node" => crate::commands::ai::authoring_node_executable()
            .await
            .map_err(|_| "node-runtime-unavailable"),
        "python" => crate::commands::python_runtime::executable(),
        _ => Err("invalid-arguments"),
    }
}
fn failure(code: &str) -> Value {
    json!({ "ok": false, "code": code })
}

/// Full `skill_run` pipeline used by the host-executed command. A completed
/// run reports `ok` with its real `exitCode`: a non-zero exit is script
/// failure data for the model, not a broker failure; cancellation, timeout
/// and broker errors stay two-key failures.
#[cfg(test)]
pub(crate) async fn run(
    env: &crate::commands::skills::SkillsEnv,
    suite_id: Option<&str>,
    workspace: &Path,
    request: &SkillRunRequest,
    live: impl Fn() -> bool,
) -> Value {
    let runtime = match effective_runtime(request) {
        Ok(runtime) => runtime,
        Err(code) => return failure(code),
    };
    let executable = match runtime_executable(runtime).await {
        Ok(executable) => executable,
        Err(code) => return failure(code),
    };
    let authoring = if runtime == "python" {
        resolve_authoring_runtime().await
    } else {
        None
    };
    run_with_executable_and_authoring(
        runtime,
        &executable,
        env,
        suite_id,
        workspace,
        request,
        authoring.as_ref(),
        live,
    )
    .await
}

async fn resolve_authoring_runtime() -> Option<AuthoringRuntime> {
    if crate::commands::authoring_component::fact().status != "ready" {
        return None;
    }
    let root = crate::commands::authoring_component::root()?;
    let canonical_validator = crate::commands::authoring_component::canonical_validator()?;
    let node = crate::commands::ai::authoring_node_executable()
        .await
        .ok()?;
    Some(AuthoringRuntime {
        root,
        canonical_validator,
        node,
    })
}

/// Execution pipeline with an already-resolved runtime executable, so tests
/// can pin the binary without touching the global Pi resource state.
#[cfg(test)]
pub(super) async fn run_with_executable(
    runtime: &str,
    executable: &Path,
    env: &crate::commands::skills::SkillsEnv,
    suite_id: Option<&str>,
    workspace: &Path,
    request: &SkillRunRequest,
    live: impl Fn() -> bool,
) -> Value {
    run_with_executable_and_authoring(
        runtime, executable, env, suite_id, workspace, request, None, live,
    )
    .await
}

#[cfg(test)]
pub(super) async fn run_with_executable_and_authoring(
    runtime: &str,
    executable: &Path,
    env: &crate::commands::skills::SkillsEnv,
    suite_id: Option<&str>,
    workspace: &Path,
    request: &SkillRunRequest,
    authoring: Option<&AuthoringRuntime>,
    live: impl Fn() -> bool,
) -> Value {
    let snapshot = match prepare_snapshot(env, suite_id, None, workspace, request) {
        Ok(snapshot) => snapshot,
        Err(code) => return failure(code),
    };
    run_prepared_with_executable(runtime, executable, snapshot, request, authoring, live).await
}

/// Executes the exact native-only snapshot prepared before the host card.
pub(crate) async fn run_prepared(
    env: &crate::commands::skills::SkillsEnv,
    suite_id: Option<&str>,
    snapshot: PreparedSnapshot,
    request: &SkillRunRequest,
    live: impl Fn() -> bool,
) -> Value {
    // Visibility and the entry revision remain live policy. The copied bytes
    // stay pinned, but disabling a global source or changing SKILL.md cannot
    // spend an earlier card's approval on a newly discovered revision.
    match crate::commands::skills::turn_skill_directory(
        env,
        suite_id,
        snapshot.skills_snapshot.as_deref(),
        &request.skill_id,
    ) {
        Ok((root, revision))
            if root == snapshot.source_directory
                && revision == request.revision
                && entry_revision(&root).ok().as_deref() == Some(&request.revision) => {}
        Ok(_) => return failure("skill-changed"),
        Err(code) => return failure(code),
    }
    let runtime = match effective_runtime(request) {
        Ok(runtime) => runtime,
        Err(code) => return failure(code),
    };
    let executable = match runtime_executable(runtime).await {
        Ok(executable) => executable,
        Err(code) => return failure(code),
    };
    let authoring = if runtime == "python" {
        resolve_authoring_runtime().await
    } else {
        None
    };
    run_prepared_with_executable(
        runtime,
        &executable,
        snapshot,
        request,
        authoring.as_ref(),
        live,
    )
    .await
}

pub(super) async fn run_prepared_with_executable(
    runtime: &str,
    executable: &Path,
    snapshot: PreparedSnapshot,
    request: &SkillRunRequest,
    authoring: Option<&AuthoringRuntime>,
    live: impl Fn() -> bool,
) -> Value {
    if !live() {
        return failure("cancelled");
    }
    if let Err(code) = verify_snapshot(&snapshot) {
        return failure(code);
    }
    let child = match spawn_runtime(runtime, executable, &snapshot, request, authoring) {
        Ok(child) => child,
        Err(code) => return failure(code),
    };
    let started = std::time::Instant::now();
    let outcome = supervise(child, live, request.timeout_secs).await;
    if outcome.stopped {
        return failure("cancelled");
    }
    if outcome.timed_out {
        return failure("command-timeout");
    }
    let mut result = json!({
        "ok": true,
        "code": "ok",
        "skillId": request.skill_id,
        "revision": request.revision,
        "runtime": runtime,
        "entrypoint": request.entrypoint,
        "runDirectory": snapshot.run_relative,
        "exitCode": outcome.exit_code,
        "durationMs": started.elapsed().as_millis() as u64,
        "content": outcome.content,
        "truncated": outcome.truncated,
        "resourceCount": snapshot.files.len(),
    });
    if let Some(project) = snapshot.project.as_deref() {
        result["projectPath"] = json!(super::super::projects::display_path(
            &snapshot.workspace,
            project
        ));
        if outcome.exit_code == Some(0) {
            record_project_export(&snapshot);
        }
    }
    result
}
