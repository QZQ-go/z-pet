//! Pin image identities before the generation confirmation card. Confirmation
//! consumes one pending native request and stages only reverified bytes.
//!
//! ZP-2026-0181：生成任务由创作工程承接。默认在 `<workspace>/projects/<id>/` 新建工程，
//! `projectId` 续做已有工程，`projectPath` 用用户指定的位置（工作区之外要求本任务已经
//! 取得覆盖它的写入授权）。任务目录落在工程的 `hatch/<taskId>/`，参考图、候选图和
//! `package.zpet` 都从工程里找到。
use super::super::{files, within, Suite};
use super::HostRequest;
use crate::commands::assistant::projects::{self, Project};
use serde_json::{json, Value};
use std::{
    fs,
    io,
    path::{Path, PathBuf},
};

const MAX_REFERENCE_BYTES: u64 = 20 * 1024 * 1024;

struct Reference {
    original: PathBuf,
    canonical: PathBuf,
    pinned: files::PinnedTextResource,
    sha256: String,
}

/// 生成任务落在哪里。
pub(crate) enum ProjectTarget {
    /// 确认时在 `projects/` 下新建；确认之前不建任何目录。
    New { name: String },
    /// 续做已有工程：新的生成任务追加进同一个工程。
    Existing(Project),
    /// 用户指定的位置；目录不存在时在确认后建立。
    At { root: PathBuf, name: String },
}

pub(crate) struct PreparedHatchStart {
    request: Value,
    references: Vec<Reference>,
    settings_path: PathBuf,
    project: ProjectTarget,
}

pub(crate) struct StartedHatch {
    pub task_id: String,
    pub status: String,
    pub phase: String,
    pub hatch_root: PathBuf,
    pub project_id: String,
    pub project_path: String,
}

impl PreparedHatchStart {
    pub(in crate::commands::assistant) fn prepare(
        state: &Suite,
        host: &HostRequest,
        settings_path: Option<&Path>,
    ) -> Result<Self, &'static str> {
        let plan = host.generation_plan.as_ref().ok_or("invalid-arguments")?;
        let credential_ref = plan["provider"]["credentialRef"]
            .as_str()
            .ok_or("invalid-arguments")?;
        // 用户 AI 设置属于 profile 的 canonical data，不在 application support 里。
        let settings_path = settings_path.ok_or("provider-settings-unavailable")?;
        crate::commands::hatch_tasks::generation_plan::validate_grsai_credential_binding(
            settings_path,
            credential_ref,
        )
        .map_err(|code| match code.as_str() {
            "hatch-image-credential-provider-mismatch" => "credential-provider-mismatch",
            _ => "provider-settings-unavailable",
        })?;
        let name = host.pet_name.clone().unwrap_or_default();
        let project = match (host.project_id.as_deref(), host.project_path.as_deref()) {
            (None, None) => ProjectTarget::New { name },
            (Some(_), Some(_)) => return Err("invalid-arguments"),
            (Some(id), None) => ProjectTarget::Existing(
                projects::Project::open(&state.workspace, id).map_err(project_code)?,
            ),
            (None, Some(reference)) => ProjectTarget::At {
                root: resolve_location(state, &host.task_id, reference).map_err(project_code)?,
                name,
            },
        };
        let mut request = json!({
            "profileId": "neutral-minimal", "petName": host.pet_name,
            "generationPlan": plan,
        });
        for (key, value) in [
            (
                "description",
                host.hatch_description.as_ref().map(|v| json!(v)),
            ),
            ("style", host.style.as_ref().map(|v| json!(v))),
            ("interactionProfile", host.interaction_profile.clone()),
            ("actionPlan", host.action_plan.clone()),
        ] {
            if let Some(value) = value {
                request[key] = value;
            }
        }
        if let Some(path) = &host.reference_path {
            if plan["references"][0]["sourcePath"].as_str() != Some(path.as_str()) {
                return Err("invalid-arguments");
            }
            request["reference"] = json!({"kind":"image", "sourcePath":path});
        }
        let mut references = Vec::new();
        for reference in plan["references"].as_array().ok_or("invalid-arguments")? {
            let original = files::absolute(
                reference["sourcePath"]
                    .as_str()
                    .ok_or("invalid-arguments")?,
                &state.workspace,
            )?;
            state.permitted_path(&original)?;
            if fs::symlink_metadata(&original)
                .map_err(|_| "resource-not-found")?
                .file_type()
                .is_symlink()
            {
                return Err("resource-out-of-scope");
            }
            let canonical = original.canonicalize().map_err(|_| "resource-not-found")?;
            state.permitted_path(&canonical)?;
            let pinned = files::PinnedTextResource::prepare(
                canonical.parent().ok_or("invalid-path")?,
                Path::new(canonical.file_name().ok_or("invalid-path")?),
            )?;
            let bytes = pinned.read(MAX_REFERENCE_BYTES)?;
            if bytes.is_empty() {
                return Err("invalid-image");
            }
            references.push(Reference {
                original,
                canonical,
                pinned,
                sha256: files::hash(&bytes),
            });
        }
        Ok(Self {
            request,
            references,
            settings_path: settings_path.to_path_buf(),
            project,
        })
    }

    /// The source is checked again at confirmation. The fresh run consumes
    /// the checked bytes, so a later source edit cannot change the request.
    pub(crate) fn create_verified(mut self, state: &Suite, task_id: &str) -> Result<StartedHatch, String> {
        let credential_ref = self.request["generationPlan"]["provider"]["credentialRef"]
            .as_str()
            .ok_or_else(|| "invalid-arguments".to_owned())?;
        crate::commands::hatch_tasks::generation_plan::validate_grsai_credential_binding(
            &self.settings_path,
            credential_ref,
        )?;
        let mut verified = Vec::new();
        for reference in &self.references {
            if fs::symlink_metadata(&reference.original)
                .map(|info| info.file_type().is_symlink())
                .unwrap_or(true)
                || reference.original.canonicalize().ok().as_ref() != Some(&reference.canonical)
            {
                return Err("resource-changed".to_owned());
            }
            let bytes = reference
                .pinned
                .read(MAX_REFERENCE_BYTES)
                .map_err(str::to_owned)?;
            if files::hash(&bytes) != reference.sha256 {
                return Err("resource-changed".to_owned());
            }
            verified.push(bytes);
        }
        let temporary = tempfile::tempdir().map_err(|_| "reference-stage-failed".to_owned())?;
        let directory = temporary
            .path()
            .canonicalize()
            .map_err(|_| "reference-stage-failed".to_owned())?;
        for (index, (reference, bytes)) in self.references.iter().zip(verified).enumerate() {
            let extension = reference
                .canonical
                .extension()
                .and_then(|v| v.to_str())
                .filter(|value| {
                    matches!(
                        value.to_ascii_lowercase().as_str(),
                        "png" | "jpg" | "jpeg" | "webp"
                    )
                })
                .ok_or("unsupported-image".to_owned())?;
            let path = directory.join(format!("plan-{index}.{extension}"));
            fs::write(&path, bytes).map_err(|_| "reference-stage-failed".to_owned())?;
            self.request["generationPlan"]["references"][index]["sourcePath"] = json!(path);
            if index == 0 && self.request.get("reference").is_some() {
                self.request["reference"]["sourcePath"] = json!(path);
            }
        }
        // 授权与工程落点在确认时重新解析：确认卡之后新增的拒绝同样生效。
        let mut project = match self.project {
            ProjectTarget::New { name } => projects::create(&state.workspace, &name)?,
            ProjectTarget::Existing(project) => {
                if files::inspect(project.root()).is_err() {
                    return Err("project-not-found".to_owned());
                }
                project
            }
            ProjectTarget::At { root, name } => {
                let reference = root.to_string_lossy().into_owned();
                let root = resolve_location(state, task_id, &reference)?;
                match fs::symlink_metadata(&root) {
                    Ok(metadata) if !metadata.file_type().is_symlink() && metadata.is_dir() => {}
                    Ok(_) => return Err("project-invalid".to_owned()),
                    Err(error) if error.kind() == io::ErrorKind::NotFound => {
                        match fs::create_dir(&root) {
                            Ok(()) => {}
                            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                            Err(_) => return Err("project-unavailable".to_owned()),
                        }
                    }
                    Err(_) => return Err("project-unavailable".to_owned()),
                }
                Project::adopt(&root, &name)?
            }
        };
        let hatch_root = project.hatch_root();
        files::private_directory(&hatch_root)?;
        let created =
            crate::commands::hatch_tasks::create_hatch_task_in_root(&hatch_root, &self.request)?;
        let hatch_id = created["taskId"]
            .as_str()
            .ok_or("hatch-command-failed".to_owned())?
            .to_owned();
        let staged: Value = serde_json::from_slice(
            &fs::read(hatch_root.join(&hatch_id).join("run/zpet_request.json"))
                .map_err(|_| "reference-stage-failed".to_owned())?,
        )
        .map_err(|_| "reference-stage-failed".to_owned())?;
        for (index, reference) in self.references.iter().enumerate() {
            if staged["generationPlan"]["references"][index]["sha256"].as_str()
                != Some(&reference.sha256)
            {
                return Err("resource-changed".to_owned());
            }
        }
        project.record_hatch_task(
            &hatch_id,
            created["status"].as_str().unwrap_or("unknown"),
            created["phase"].as_str().unwrap_or("unknown"),
        );
        // 管道尚未启动：登记失败时撤回刚建的任务目录，不留下一个找不到的 run。
        let registered = project
            .save()
            .and_then(|_| projects::update_index(&state.workspace, &project));
        if registered.is_err() {
            let _ = fs::remove_dir_all(hatch_root.join(&hatch_id));
            return Err("project-unavailable".to_owned());
        }
        Ok(StartedHatch {
            status: created["status"].as_str().unwrap_or("unknown").to_owned(),
            phase: created["phase"].as_str().unwrap_or("unknown").to_owned(),
            project_path: project.path(&state.workspace),
            project_id: project.id,
            hatch_root,
            task_id: hatch_id,
        })
    }
}

/// 用户指定的工程位置，按当前任务的授权解析。工作区内（按真实路径判断）的目录直接
/// 可用；工作区之外，包括经符号链接指到工作区外的目录，要求完全开放，或本任务已经
/// 取得覆盖它的写入授权。
fn resolve_location(state: &Suite, task_id: &str, reference: &str) -> Result<PathBuf, String> {
    let path =
        files::absolute(reference, &state.workspace).map_err(|_| "project-invalid".to_owned())?;
    state.permitted_path(&path).map_err(str::to_owned)?;
    let existing = match fs::symlink_metadata(&path) {
        Ok(metadata) => {
            if metadata.file_type().is_symlink() || !metadata.is_dir() {
                return Err("project-invalid".to_owned());
            }
            Some(path.clone())
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(_) => return Err("project-unavailable".to_owned()),
    };
    // 目录已存在看它的真实路径；尚不存在时由最近的已存在祖先决定落点。祖先可以用
    // 普通元数据逐级向上找：用户给出的路径常带符号链接前缀（/tmp、/var）。
    let anchor = existing.as_deref().unwrap_or(&path);
    let anchor = nearest_existing(anchor).ok_or_else(|| "project-unavailable".to_owned())?;
    let alias = anchor.join(
        path.strip_prefix(existing.as_deref().unwrap_or(&path))
            .map_err(|_| "project-unavailable".to_owned())?,
    );
    // 别名写法再按真实路径查一次私有边界，符号链接祖先不能把 profile 内部伪装成外部位置。
    state.permitted_path(&alias).map_err(str::to_owned)?;
    if within(&anchor, &state.workspace, &state.workspace_identity) {
        return Ok(path);
    }
    let active = state
        .active
        .get(task_id)
        .ok_or_else(|| "task-not-active".to_owned())?;
    let covers = |scope: &super::super::Scope| {
        within(&anchor, &scope.path, &scope.identity) || anchor.starts_with(&scope.path)
    };
    let denied = active.denials.iter().any(covers);
    let granted = state.permission == "full"
        || active.grants.iter().any(|scope| {
            matches!(scope.operation.as_str(), "create" | "update") && covers(scope)
        });
    if denied || !granted {
        return Err("external-write-authorization-required".to_owned());
    }
    Ok(path)
}

fn nearest_existing(path: &Path) -> Option<PathBuf> {
    let mut current = path;
    loop {
        if fs::symlink_metadata(current).is_ok() {
            return current.canonicalize().ok();
        }
        current = current.parent()?;
    }
}

fn project_code(code: String) -> &'static str {
    match code.as_str() {
        "project-not-found" => "project-not-found",
        "project-invalid" => "project-invalid",
        "external-write-authorization-required" => "external-write-authorization-required",
        "private-app-data" => "private-app-data",
        _ => "project-unavailable",
    }
}
