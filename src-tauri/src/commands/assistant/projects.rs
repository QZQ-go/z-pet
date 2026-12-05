//! 创作工程（ZP-2026-0181 切片 5）。
//!
//! ```text
//! <workspace>/projects/<project-id>/     工程根：每只桌宠的制作工程一个目录
//!   project.json     宿主维护的工程记录：生命周期、最近完成阶段、继续入口、生成任务与导出
//!   README.md        工程入口；宿主只在建立时写入，之后归桌宠与用户
//!   hatch/<taskId>/  Hatch 生成任务 run（参考图、候选图、package.zpet）
//!   planning/ assets/ picture/ records/ exports/   按《桌宠创作工程规范》，由桌宠按需建立
//! <workspace>/PROJECTS.md                工程索引；宿主在建立与状态变化时更新对应行
//! ```
//!
//! 工程属于用户：目录由宿主独占创建，已存在的文件从不覆盖；同一只桌宠重复启动会得到
//! 新的工程目录，续做已有工程则把新的生成任务追加进去。`project.json` 位于工作区内，
//! 桌宠可以改，宿主读取时只把它当作数据：路径一律由工作区与目录名重新拼出。
use ring::rand::{SecureRandom, SystemRandom};
use serde_json::{json, Value};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::{files, layout, within, Suite};

pub(crate) const RECORD_FILE: &str = "project.json";
pub(crate) const HATCH_DIRECTORY: &str = "hatch";
const RECORD_FORMAT: &str = "z-pet-project";
const RECORD_VERSION: u8 = 1;
const MAX_RECORD_BYTES: u64 = 256 * 1024;
const MAX_INDEX_BYTES: usize = 256 * 1024;
const MAX_SCANNED_PROJECTS: usize = 2000;
const MAX_SLUG_CHARS: usize = 24;
/// 生命周期与《桌宠创作工程规范》一致。
const STATUS_IN_PROGRESS: &str = "在制";
const STATUS_ACTIVE: &str = "现役";
const INDEX_HEADER: &str =
    "| 工程 | 状态 | 当前版本 | 最近完成的阶段 | 入口 |\n| --- | --- | --- | --- | --- |";

pub(crate) struct Project {
    /// `projects/` 下的目录名；工作区其他位置或外部位置的工程用其目录名。
    pub id: String,
    /// 真实路径：所有读写都从这里出发，固定描述符打开不经过符号链接。
    root: PathBuf,
    /// 用户看到的写法：外部位置保留用户给出的路径（例如 `/tmp/…` 而不是 `/private/tmp/…`）。
    display: PathBuf,
    record: Value,
}

/// 目录名是一个安全的路径分量：不空、不是 `.` / `..`、不含分隔符与控制字符、不以点开头。
pub(crate) fn is_safe_component(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 255
        && !name.starts_with('.')
        && !name.ends_with(' ')
        && name
            .chars()
            .all(|character| !character.is_control() && !matches!(character, '/' | '\\'))
        && (!cfg!(windows)
            || !name
                .chars()
                .any(|character| matches!(character, ':' | '*' | '?' | '"' | '<' | '>' | '|')))
}

fn slug(name: &str) -> String {
    let folded: String = name
        .trim()
        .chars()
        .map(|character| {
            if character.is_alphanumeric() {
                character
            } else {
                '-'
            }
        })
        .collect();
    let mut slug: String = folded.chars().take(MAX_SLUG_CHARS).collect();
    while slug.contains("--") {
        slug = slug.replace("--", "-");
    }
    let slug = slug.trim_matches('-').to_owned();
    if slug.is_empty() {
        "pet".to_owned()
    } else {
        slug
    }
}

/// `<名称>-<6 位随机十六进制>`：同名桌宠重复启动也得到不同目录。
fn new_id(name: &str) -> Result<String, String> {
    let mut nonce = [0u8; 3];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| "workspace-unavailable")?;
    Ok(format!(
        "{}-{:06x}",
        slug(name),
        u32::from_be_bytes([0, nonce[0], nonce[1], nonce[2]])
    ))
}

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

/// 对模型与索引显示的工程位置：工作区内是相对路径（`/` 分隔），否则是绝对路径。
pub(crate) fn display_path(workspace: &Path, root: &Path) -> String {
    match root.strip_prefix(workspace) {
        Ok(relative) => relative.to_string_lossy().replace('\\', "/"),
        Err(_) => root.to_string_lossy().replace('\\', "/"),
    }
}

impl Project {
    pub(crate) fn root(&self) -> &Path {
        &self.root
    }

    pub(crate) fn hatch_root(&self) -> PathBuf {
        self.root.join(HATCH_DIRECTORY)
    }

    pub(crate) fn name(&self) -> String {
        self.record["name"].as_str().unwrap_or(&self.id).to_owned()
    }

    /// 工程位置（工作区相对路径或绝对路径）。
    pub(crate) fn path(&self, workspace: &Path) -> String {
        if self.display.starts_with(workspace) || !self.root.starts_with(workspace) {
            display_path(workspace, &self.display)
        } else {
            display_path(workspace, &self.root)
        }
    }

    /// 打开 `projects/<id>`。目录存在但没有工程记录时（用户或桌宠手建的工程）就地
    /// 补一份记录，不改动其他文件，也不改目录权限。
    pub(crate) fn open(workspace: &Path, id: &str) -> Result<Self, String> {
        if !is_safe_component(id) {
            return Err("invalid-project-id".into());
        }
        let root = workspace.join(layout::PROJECTS_DIRECTORY).join(id);
        match fs::symlink_metadata(&root) {
            Ok(metadata) if !metadata.file_type().is_symlink() && metadata.is_dir() => {}
            Ok(_) => return Err("project-invalid".into()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return Err("project-not-found".into())
            }
            Err(_) => return Err("project-unavailable".into()),
        }
        Self::load(root, id, id)
    }

    /// 用户指定位置的工程：`root` 已由调用方按当前任务的授权解析；调用方负责在
    /// 需要时先建立目录。
    pub(crate) fn adopt(root: &Path, name: &str) -> Result<Self, String> {
        let id = root
            .file_name()
            .and_then(|value| value.to_str())
            .filter(|value| is_safe_component(value))
            .ok_or("invalid-project-path")?
            .to_owned();
        Self::load(root.to_path_buf(), &id, name)
    }

    fn load(root: PathBuf, id: &str, name: &str) -> Result<Self, String> {
        let display = root.clone();
        let root = root
            .canonicalize()
            .map_err(|_| "project-invalid".to_owned())?;
        match read_record(&root) {
            Ok(record) => Self::validated(root, id, record),
            Err("not-found") => Self::initialize(root, display, id, name),
            Err(code) => Err(code.to_owned()),
        }
    }

    fn validated(root: PathBuf, id: &str, record: Value) -> Result<Self, String> {
        if record["format"] != RECORD_FORMAT
            || record["version"] != RECORD_VERSION
            || record["id"].as_str() != Some(id)
            || !record["hatchTasks"].is_array()
            || !record["exports"].is_array()
            || record["name"].as_str().is_none()
        {
            return Err("project-invalid".into());
        }
        Ok(Self {
            id: id.to_owned(),
            root: root.clone(),
            display: root,
            record,
        })
    }

    fn initialize(root: PathBuf, display: PathBuf, id: &str, name: &str) -> Result<Self, String> {
        files::Directory::open(&root).map_err(str::to_owned)?;
        files::private_directory(&root.join(HATCH_DIRECTORY)).map_err(str::to_owned)?;
        let record = json!({
            "format": RECORD_FORMAT,
            "version": RECORD_VERSION,
            "id": id,
            "name": name,
            "createdAt": now(),
            "updatedAt": now(),
            "status": STATUS_IN_PROGRESS,
            "lastStage": "工程已建立",
            "nextStep": "尚未开始生成",
            "currentVersion": Value::Null,
            "hatchTasks": [],
            "exports": [],
        });
        let mut project = Self::validated(root.clone(), id, record)?;
        project.display = display;
        let directory = files::Directory::open(&root).map_err(str::to_owned)?;
        let bytes =
            serde_json::to_vec_pretty(&project.record).map_err(|_| "project-unavailable")?;
        match directory.create(RECORD_FILE, &bytes, || false) {
            Ok(()) | Err("already-exists") => {}
            Err(error) => return Err(error.to_owned()),
        }
        match directory.create("README.md", readme(&project.name()).as_bytes(), || false) {
            Ok(()) | Err("already-exists") => {}
            Err(error) => return Err(error.to_owned()),
        }
        Ok(project)
    }

    /// 把生成任务登记到工程；同一任务重复登记不产生第二条记录。
    pub(crate) fn record_hatch_task(&mut self, task_id: &str, status: &str, phase: &str) {
        let Some(tasks) = self.record["hatchTasks"].as_array_mut() else {
            return;
        };
        if tasks
            .iter()
            .any(|task| task["taskId"].as_str() == Some(task_id))
        {
            return;
        }
        tasks.push(json!({
            "taskId": task_id,
            "createdAt": now(),
            "status": status,
            "phase": phase,
        }));
        self.record["lastStage"] = json!("生成任务已创建");
        self.record["nextStep"] =
            json!("用 pet_hatch_status 查询生成进度，完成后按用户要求交付成品或安装");
        self.record["updatedAt"] = json!(now());
    }

    /// 按状态快照更新任务与“最近完成阶段”；状态与阶段都没有变化时不写盘。
    pub(crate) fn record_hatch_status(&mut self, task_id: &str, status: &str, phase: &str) -> bool {
        let index = self.record["hatchTasks"].as_array().and_then(|tasks| {
            tasks
                .iter()
                .position(|task| task["taskId"].as_str() == Some(task_id))
        });
        let Some(index) = index else {
            return false;
        };
        let task = &self.record["hatchTasks"][index];
        if task["status"].as_str() == Some(status) && task["phase"].as_str() == Some(phase) {
            return false;
        }
        let mut updated = task.clone();
        updated["status"] = json!(status);
        updated["phase"] = json!(phase);
        if matches!(status, "completed" | "failed" | "cancelled") {
            updated["finishedAt"] = json!(now());
        }
        self.record["hatchTasks"][index] = updated;
        let (stage, next) = match status {
            "completed" => (
                "生成完成，package.zpet 已就绪".to_owned(),
                "交付成品。用户明确要求安装时，用 pet_hatch_prepare_install 取得 requestId，再调用 suite_package_install({requestId})".to_owned(),
            ),
            "failed" => (
                "生成失败，已完成的图片保留".to_owned(),
                "查看 hatch/<任务>/ 里已完成的图片，决定重试、换图或手工继续".to_owned(),
            ),
            "cancelled" => (
                "生成已取消，已完成的图片保留".to_owned(),
                "查看 hatch/<任务>/ 里已完成的图片，决定重试、换图或手工继续".to_owned(),
            ),
            "needs-review" => (
                "等待人工检查候选图".to_owned(),
                "检查 hatch/<任务>/run/qa 的候选图，再用 pet_hatch_retry 继续".to_owned(),
            ),
            _ => (
                format!("生成中（{status} / {phase}）"),
                "继续用 pet_hatch_status 查询进度".to_owned(),
            ),
        };
        self.record["lastStage"] = json!(stage);
        self.record["nextStep"] = json!(next);
        self.record["updatedAt"] = json!(now());
        true
    }

    /// 原子写入工程记录。
    pub(crate) fn save(&self) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(&self.record).map_err(|_| "project-unavailable")?;
        replace_file(&self.root, RECORD_FILE, &bytes)
    }
}

/// 在固定目录描述符内写临时文件再原子改名：读者不会看到半份文件，也不跟随链接。
fn replace_file(directory: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    let pinned = files::Directory::open(directory).map_err(str::to_owned)?;
    let temporary = format!(".{name}.tmp-{}-{}", std::process::id(), now());
    pinned
        .create(&temporary, bytes, || false)
        .map_err(str::to_owned)?;
    match fs::rename(directory.join(&temporary), directory.join(name)) {
        Ok(()) => Ok(()),
        Err(_) => {
            let _ = fs::remove_file(directory.join(&temporary));
            Err("project-unavailable".into())
        }
    }
}

/// 工具结果使用的稳定错误码。
pub(crate) fn code(code: String) -> &'static str {
    match code.as_str() {
        "project-not-found" => "project-not-found",
        "project-invalid" => "project-invalid",
        "external-write-authorization-required" => "external-write-authorization-required",
        "private-app-data" => "private-app-data",
        _ => "project-unavailable",
    }
}

/// 解析模型给出的工程引用：单独的目录名是 `projects/` 下已有的工程；带分隔符或
/// 绝对路径是用户指定的位置，必须已经存在。
pub(crate) fn resolve_target(
    state: &super::Suite,
    task_id: &str,
    reference: &str,
) -> Result<PathBuf, String> {
    if !reference.contains('/') && !Path::new(reference).is_absolute() {
        return Project::open(&state.workspace, reference)
            .map(|project| project.root().to_path_buf());
    }
    let path = resolve_location(state, task_id, reference)?;
    match fs::symlink_metadata(&path) {
        Ok(metadata) if !metadata.file_type().is_symlink() && metadata.is_dir() => path
            .canonicalize()
            .map_err(|_| "project-unavailable".to_owned()),
        Ok(_) => Err("project-invalid".into()),
        Err(_) => Err("project-not-found".into()),
    }
}

pub(crate) fn resolve_location(
    state: &Suite,
    task_id: &str,
    reference: &str,
) -> Result<PathBuf, String> {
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
    let covers = |scope: &super::Scope| {
        within(&anchor, &scope.path, &scope.identity) || anchor.starts_with(&scope.path)
    };
    let denied = active.denials.iter().any(covers);
    let granted = state.permission == "full"
        || active
            .grants
            .iter()
            .any(|scope| matches!(scope.operation.as_str(), "create" | "update") && covers(scope));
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

/// 组包脚本在工程模式下成功后：把导出登记进工程记录与索引。`report` 是运行目录里的
/// 公开报告，`exportPath` 由脚本给出；纯尽力而为。
pub(crate) fn record_export(workspace: &Path, project_root: &Path, report: &Value) {
    let Some(id) = project_root.file_name().and_then(|value| value.to_str()) else {
        return;
    };
    let (Some(path), Some(version)) = (
        report["exportPath"].as_str(),
        report["metadata"]["version"].as_str(),
    ) else {
        return;
    };
    if !path.starts_with("exports/")
        || !path.ends_with(".zpet")
        || path.contains("..")
        || path.contains('\\')
    {
        return;
    }
    let Ok(mut project) = Project::adopt(project_root, id) else {
        return;
    };
    // 手建的工程目录以目录名登记；第一次导出后用包里的名字作为工程名。
    if let Some(name) = report["metadata"]["name"]
        .as_str()
        .filter(|name| !name.is_empty() && name.len() <= 80 && !name.chars().any(char::is_control))
    {
        if project.name() == project.id {
            project.record["name"] = json!(name);
        }
    }
    let exports = project.record["exports"].as_array_mut();
    let Some(exports) = exports else {
        return;
    };
    if exports
        .iter()
        .any(|entry| entry["path"].as_str() == Some(path))
    {
        return;
    }
    exports.push(json!({
        "path": path,
        "version": version,
        "sha256": report["sha256"],
        "bytes": report["bytes"],
        "at": now(),
    }));
    project.record["currentVersion"] = json!(version);
    project.record["status"] = json!(STATUS_ACTIVE);
    project.record["lastStage"] = json!(format!("已导出 v{version}"));
    project.record["nextStep"] = json!(
        "交付 exports 里的版本包。用户明确要求安装时，用导出包路径直接调用 suite_package_install({path})"
    );
    project.record["updatedAt"] = json!(now());
    if project.save().is_ok() {
        let _ = update_index(workspace, &project);
    }
}

fn readme(name: &str) -> String {
    format!(
        "# {name}\n\n桌宠创作工程。当前状态以 `project.json` 为准（宿主随生成与导出更新）；设定、选图理由和续作说明写在本文件与 `records/`。\n\n## 目录\n\n- `hatch/<任务 ID>/`：生成任务 run，含参考图、各阶段候选图和 `package.zpet`。\n- `planning/`：角色与呈现设定。\n- `assets/`：制作素材与历史。\n- `picture/`：当前成品图。\n- `exports/`：带版本号的 `.zpet` 导出包。\n- `records/`：工作记录。\n\n## 续作\n\n接手时先读本文件、`project.json` 和 `records/`，再动 `planning/` 与 `picture/`；每完成一个阶段，把进展和下一步写回这里，并更新工作区的 `PROJECTS.md`。\n"
    )
}

fn read_record(root: &Path) -> Result<Value, &'static str> {
    let path = root.join(RECORD_FILE);
    let identity = files::inspect(&path)?;
    if identity.directory || identity.len > MAX_RECORD_BYTES {
        return Err("project-invalid");
    }
    let (text, _) = files::read_expected(&path, None)?;
    serde_json::from_str(&text).map_err(|_| "project-invalid")
}

/// 在 `projects/` 下建立新工程；同名工程已存在时换一个随机后缀，不覆盖。
pub(crate) fn create(workspace: &Path, name: &str) -> Result<Project, String> {
    let parent = workspace.join(layout::PROJECTS_DIRECTORY);
    files::private_directory(&parent).map_err(str::to_owned)?;
    for _ in 0..8 {
        let id = new_id(name)?;
        let root = parent.join(&id);
        match fs::create_dir(&root) {
            Ok(()) => {
                files::private_directory(&root).map_err(str::to_owned)?;
                let display = root.clone();
                return Project::initialize(root, display, &id, name);
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("workspace-unavailable".into()),
        }
    }
    Err("workspace-unavailable".into())
}

fn project_root_for_task(workspace: &Path, task_id: &str) -> Option<PathBuf> {
    if task_id.is_empty() || !task_id.starts_with("hatch-") {
        return None;
    }
    let mut scanned = 0;
    for entry in fs::read_dir(workspace.join(layout::PROJECTS_DIRECTORY)).ok()? {
        let entry = entry.ok()?;
        let file_type = entry.file_type().ok()?;
        if !file_type.is_dir() || file_type.is_symlink() {
            continue;
        }
        scanned += 1;
        if scanned > MAX_SCANNED_PROJECTS {
            return None;
        }
        let root = entry.path();
        // 只认工程记录里登记过的任务：目录名可以被工作区里的文件工具伪造，记录
        // 说明宿主把它交给过这个工程。
        let registered = read_record(&root).is_ok_and(|record| {
            record["hatchTasks"].as_array().is_some_and(|tasks| {
                tasks
                    .iter()
                    .any(|task| task["taskId"].as_str() == Some(task_id))
            })
        });
        if registered {
            return Some(root);
        }
    }
    None
}

/// 从生成任务 ID 找到承接它的工程 Hatch 根。
pub(crate) fn hatch_root_for_task(workspace: &Path, task_id: &str) -> Option<PathBuf> {
    project_root_for_task(workspace, task_id).map(|root| root.join(HATCH_DIRECTORY))
}

/// 按状态快照更新登记了这个任务的工程记录与索引；纯尽力而为，失败不影响工具结果。
pub(crate) fn observe_hatch_status(workspace: &Path, task_id: &str, snapshot: &Value) {
    let Some(root) = project_root_for_task(workspace, task_id) else {
        return;
    };
    let Some(id) = root
        .file_name()
        .and_then(|value| value.to_str())
        .map(str::to_owned)
    else {
        return;
    };
    let Ok(record) = read_record(&root) else {
        return;
    };
    let Ok(mut project) = Project::validated(root, &id, record) else {
        return;
    };
    if !project.record_hatch_status(
        task_id,
        snapshot["status"].as_str().unwrap_or_default(),
        snapshot["phase"].as_str().unwrap_or_default(),
    ) {
        return;
    }
    if project.save().is_ok() {
        let _ = update_index(workspace, &project);
    }
}

fn cell(value: &str) -> String {
    value
        .chars()
        .map(|character| match character {
            '|' | '\n' | '\r' => ' ',
            other => other,
        })
        .collect()
}

/// 索引里的一行：工程 / 状态 / 当前版本 / 最近完成的阶段 / 入口。
fn index_row(project: &Project, workspace: &Path) -> String {
    let version = match project.record["currentVersion"].as_str() {
        Some(version) if !version.is_empty() => format!("v{version}"),
        _ => "—".to_owned(),
    };
    format!(
        "| {} | {} | {} | {} | {}/README.md |",
        cell(&project.name()),
        cell(
            project.record["status"]
                .as_str()
                .unwrap_or(STATUS_IN_PROGRESS)
        ),
        version,
        cell(project.record["lastStage"].as_str().unwrap_or("")),
        project.path(workspace)
    )
}

/// 把工程的行写进 `PROJECTS.md`：按入口目录找到旧行就替换，否则接在表尾。索引被用户
/// 删掉时不重建；被改成找不到表时在末尾追加一张。
pub(crate) fn update_index(workspace: &Path, project: &Project) -> Result<(), String> {
    let text = match fs::read_to_string(workspace.join(layout::PROJECTS_INDEX_FILE)) {
        Ok(text) if text.len() <= MAX_INDEX_BYTES => text,
        Ok(_) => return Err("project-index-unavailable".into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(_) => return Err("project-index-unavailable".into()),
    };
    let updated = upsert_row(
        &text,
        &format!("{}/", project.path(workspace)),
        &index_row(project, workspace),
    );
    if updated != text {
        replace_file(workspace, layout::PROJECTS_INDEX_FILE, updated.as_bytes())?;
    }
    Ok(())
}

fn upsert_row(text: &str, entry: &str, row: &str) -> String {
    let is_row = |line: &str| line.trim_start().starts_with('|');
    let mut lines: Vec<String> = text.split('\n').map(str::to_owned).collect();
    if let Some(index) = lines
        .iter()
        .position(|line| is_row(line) && line.contains(entry))
    {
        lines[index] = row.to_owned();
        return lines.join("\n");
    }
    let header = lines.iter().position(|line| {
        is_row(line)
            && ["工程", "状态", "入口"]
                .iter()
                .all(|word| line.contains(word))
    });
    match header {
        Some(header) => {
            let mut end = header + 1;
            while end < lines.len() && is_row(&lines[end]) {
                end += 1;
            }
            lines.insert(end, row.to_owned());
            lines.join("\n")
        }
        None => {
            let mut appended = text.trim_end().to_owned();
            if !appended.is_empty() {
                appended.push_str("\n\n");
            }
            appended.push_str(INDEX_HEADER);
            appended.push('\n');
            appended.push_str(row);
            appended.push('\n');
            appended
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> (tempfile::TempDir, PathBuf) {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let workspace = home.join("workspace");
        layout::prepare_workspace(&workspace, layout::WorkspaceBinding::Shared).unwrap();
        (temporary, workspace)
    }

    #[test]
    fn a_new_project_gets_a_record_a_readme_and_an_index_row() {
        let (_temporary, workspace) = workspace();
        let project = create(&workspace, "鲸鱼娘 v2").unwrap();
        assert!(project.id.starts_with("鲸鱼娘-v2-"), "{}", project.id);
        let root = workspace.join("projects").join(&project.id);
        assert_eq!(project.root(), root);
        assert!(root.join("hatch").is_dir());
        assert!(!root.join("planning").exists(), "不预建空目录");
        let record: Value =
            serde_json::from_slice(&fs::read(root.join(RECORD_FILE)).unwrap()).unwrap();
        assert_eq!(record["format"], "z-pet-project");
        assert_eq!(record["name"], "鲸鱼娘 v2");
        assert_eq!(record["status"], "在制");
        assert!(root.join("README.md").is_file());
        update_index(&workspace, &project).unwrap();
        let index = fs::read_to_string(workspace.join("PROJECTS.md")).unwrap();
        assert!(
            index.contains(&format!(
                "| 鲸鱼娘 v2 | 在制 | — | 工程已建立 | projects/{}/README.md |",
                project.id
            )),
            "{index}"
        );
    }

    #[test]
    fn repeated_starts_and_slugs_never_reuse_or_overwrite_a_project() {
        let (_temporary, workspace) = workspace();
        let first = create(&workspace, "鲸鱼娘").unwrap();
        let second = create(&workspace, "鲸鱼娘").unwrap();
        assert_ne!(first.id, second.id);
        fs::write(first.root().join("README.md"), "用户改过的入口").unwrap();
        let third = create(&workspace, "***").unwrap();
        assert!(third.id.starts_with("pet-"), "{}", third.id);
        assert!(third.id.chars().count() <= MAX_SLUG_CHARS + 8);
        assert_eq!(
            fs::read_to_string(first.root().join("README.md")).unwrap(),
            "用户改过的入口"
        );
        assert_eq!(
            Project::open(&workspace, &first.id).unwrap().name(),
            "鲸鱼娘"
        );
        assert_eq!(
            Project::open(&workspace, "missing").err().as_deref(),
            Some("project-not-found")
        );
        assert_eq!(
            Project::open(&workspace, "../escape").err().as_deref(),
            Some("invalid-project-id")
        );
    }

    #[test]
    fn a_handmade_project_directory_gets_a_record_without_touching_its_files() {
        let (_temporary, workspace) = workspace();
        let root = workspace.join("projects").join("香奈美·小恶魔");
        fs::create_dir_all(root.join("planning")).unwrap();
        fs::write(root.join("README.md"), "# 手写工程").unwrap();
        let project = Project::open(&workspace, "香奈美·小恶魔").unwrap();
        assert_eq!(project.name(), "香奈美·小恶魔");
        assert!(root.join(RECORD_FILE).is_file());
        assert!(root.join("hatch").is_dir());
        assert_eq!(
            fs::read_to_string(root.join("README.md")).unwrap(),
            "# 手写工程"
        );
        // 损坏的记录按错误处理，不猜测内容。
        fs::write(root.join(RECORD_FILE), "{ not json").unwrap();
        assert_eq!(
            Project::open(&workspace, "香奈美·小恶魔").err().as_deref(),
            Some("project-invalid")
        );
    }

    #[test]
    fn hatch_tasks_are_registered_once_and_report_their_stage() {
        let (_temporary, workspace) = workspace();
        let mut project = create(&workspace, "砂金").unwrap();
        project.record_hatch_task("hatch-1", "queued", "prepare");
        project.record_hatch_task("hatch-1", "queued", "prepare");
        project.save().unwrap();
        let mut reopened = Project::open(&workspace, &project.id).unwrap();
        assert_eq!(reopened.record["hatchTasks"].as_array().unwrap().len(), 1);
        assert!(hatch_root_for_task(&workspace, "hatch-1").is_some());
        assert!(hatch_root_for_task(&workspace, "hatch-2").is_none());
        assert!(hatch_root_for_task(&workspace, "other-1").is_none());
        assert!(!reopened.record_hatch_status("hatch-1", "queued", "prepare"));
        assert!(reopened.record_hatch_status("hatch-1", "running", "generate"));
        assert_eq!(reopened.record["lastStage"], "生成中（running / generate）");
        assert!(reopened.record_hatch_status("hatch-1", "completed", "done"));
        assert_eq!(
            reopened.record["lastStage"],
            "生成完成，package.zpet 已就绪"
        );
        assert!(reopened.record["hatchTasks"][0]["finishedAt"].is_u64());
        // 只看登记过的工程：伪造目录名不构成承接关系。
        let forged = workspace.join("projects").join("伪造");
        fs::create_dir_all(forged.join("hatch").join("hatch-9")).unwrap();
        assert!(hatch_root_for_task(&workspace, "hatch-9").is_none());
    }

    #[test]
    fn the_index_row_is_replaced_in_place_or_appended_to_the_table() {
        let (_temporary, workspace) = workspace();
        let mut project = create(&workspace, "A").unwrap();
        update_index(&workspace, &project).unwrap();
        let before = fs::read_to_string(workspace.join("PROJECTS.md")).unwrap();
        project.record["lastStage"] = json!("动作图定稿");
        project.record["currentVersion"] = json!("1.5.0");
        update_index(&workspace, &project).unwrap();
        let after = fs::read_to_string(workspace.join("PROJECTS.md")).unwrap();
        assert_ne!(before, after);
        assert_eq!(before.lines().count(), after.lines().count(), "{after}");
        assert!(after.contains(&format!(
            "| A | 在制 | v1.5.0 | 动作图定稿 | projects/{}/README.md |",
            project.id
        )));
        // 用户自己加的行保留，新工程接在表尾。
        let user_line = "| 手写工程 | 搁置 | — | 用户自己写的 | projects/手写工程/README.md |";
        fs::write(
            workspace.join("PROJECTS.md"),
            format!("{after}{user_line}\n"),
        )
        .unwrap();
        let second = create(&workspace, "B").unwrap();
        update_index(&workspace, &second).unwrap();
        let text = fs::read_to_string(workspace.join("PROJECTS.md")).unwrap();
        assert!(text.contains(user_line));
        assert!(text.trim_end().ends_with(&format!(
            "| B | 在制 | — | 工程已建立 | projects/{}/README.md |",
            second.id
        )));
        // 索引被删掉时不重建；被改成没有表时追加一张。
        fs::remove_file(workspace.join("PROJECTS.md")).unwrap();
        assert!(update_index(&workspace, &second).is_ok());
        assert!(!workspace.join("PROJECTS.md").exists());
        fs::write(
            workspace.join("PROJECTS.md"),
            "# 我的索引\n\n暂时没有表。\n",
        )
        .unwrap();
        update_index(&workspace, &second).unwrap();
        assert!(fs::read_to_string(workspace.join("PROJECTS.md"))
            .unwrap()
            .contains("| 工程 | 状态 | 当前版本 | 最近完成的阶段 | 入口 |"));
    }

    #[test]
    fn safe_components_reject_traversal_and_platform_hazards() {
        for accepted in ["鲸鱼娘-v1", "pet-3f9a2c", "a b", "香奈美·小恶魔"] {
            assert!(is_safe_component(accepted), "{accepted}");
        }
        for rejected in ["", ".", "..", ".hidden", "a/b", "a\\b", "x\0y", "trailing "] {
            assert!(!is_safe_component(rejected), "{rejected}");
        }
        if cfg!(windows) {
            assert!(!is_safe_component("a:b"));
        }
    }
}
