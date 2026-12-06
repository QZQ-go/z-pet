//! 助理目录布局（ZP-2026-0181）。
//!
//! ```text
//! <profile home>/data/assistant-private/<sha256(suiteId)>/   每只 suite 的私有目录
//!   state.json        权限模式与最近任务
//!   workspace.json    工作区绑定；本机设置，不进入套组包，改名不影响
//!   context/          私人 MEMORY
//!   backups/          结构化写入与编辑前的原件
//! <profile home>/workspace/                               默认共享工作区
//!   AGENTS.md        目录与约定；不是权限来源
//!   PROJECTS.md      工程索引，每个创作工程一行
//!   ENVIRONMENT.md   本机命令环境（PATH、临时目录、常用工具位置）；宿主维护
//!   projects/ work/ deliverables/ .tmp/   工程与其他成果的入口；inbox/ 由投递按需创建
//! <profile home>/workspace-<sha256(suiteId) 前 12 位>/     单宠专属工作区
//! ```
//!
//! 所有桌宠默认解析到同一个共享工作区；用户可把单只 suite 切换为专属工作区。绑定
//! 只取决于本机 suite ID，写入后只影响后续新任务，不搬运任何文件。工作区入口在目录
//! 首次建立时由随应用编译的不可变模板写入，之后不覆盖用户的内容。
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::files;
use crate::profile;

pub(crate) const WORKSPACE_BINDING_FILE: &str = "workspace.json";
pub(crate) const WORKSPACE_GUIDE_FILE: &str = "AGENTS.md";
pub(crate) const PROJECTS_INDEX_FILE: &str = "PROJECTS.md";
/// 工程目录：每只桌宠的制作工程一个子目录。
pub(crate) const PROJECTS_DIRECTORY: &str = "projects";
const WORK_DIRECTORY: &str = "work";
const DELIVERABLES_DIRECTORY: &str = "deliverables";
/// 命令的 `TMPDIR`：隐藏的临时目录，里面的内容可以随时清空。
pub(crate) const TEMP_DIRECTORY: &str = ".tmp";
const WORKSPACE_DIRECTORIES: [&str; 3] =
    [PROJECTS_DIRECTORY, WORK_DIRECTORY, DELIVERABLES_DIRECTORY];
const GUIDE_TEMPLATE: &str = include_str!("../../../resources/workspace/AGENTS.md");
const PROJECTS_TEMPLATE: &str = include_str!("../../../resources/workspace/PROJECTS.md");
const WORKSPACE_KIND_PLACEHOLDER: &str = "{{WORKSPACE_KIND}}";
const BINDING_VERSION: u8 = 1;
/// 列表与快照使用的共享工作区标识；专属工作区用目录名里的 12 位短 ID。
pub(crate) const SHARED_SPACE_ID: &str = "shared";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum WorkspaceBinding {
    Shared,
    Dedicated,
}

impl WorkspaceBinding {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Shared => "shared",
            Self::Dedicated => "dedicated",
        }
    }
}

#[derive(Serialize, Deserialize)]
struct StoredBinding {
    version: u8,
    binding: WorkspaceBinding,
}

/// `<home>/data/assistant-private`。
pub(crate) fn private_root(profile_home: &Path) -> PathBuf {
    profile::assistant_private_directory(&profile::data_directory(profile_home))
}

/// 某只 suite 的私有目录；suite ID 只以哈希形式出现在磁盘上。
pub(crate) fn suite_directory(profile_home: &Path, suite_id: &str) -> Result<PathBuf, String> {
    if !super::valid_id(suite_id) {
        return Err("invalid-suite-id".into());
    }
    Ok(private_root(profile_home).join(profile::suite_directory_id(suite_id)))
}

/// suite 私人记忆所在的 `context/`。
pub(crate) fn context_directory(profile_home: &Path, suite_id: &str) -> Result<PathBuf, String> {
    Ok(suite_directory(profile_home, suite_id)?.join("context"))
}

pub(crate) fn shared_workspace(profile_home: &Path) -> PathBuf {
    profile::shared_workspace_directory(profile_home)
}

pub(crate) fn dedicated_workspace(profile_home: &Path, suite_id: &str) -> Result<PathBuf, String> {
    if !super::valid_id(suite_id) {
        return Err("invalid-suite-id".into());
    }
    Ok(profile::dedicated_workspace_directory(
        profile_home,
        suite_id,
    ))
}

pub(crate) fn workspace_for(
    profile_home: &Path,
    suite_id: &str,
    binding: WorkspaceBinding,
) -> Result<PathBuf, String> {
    match binding {
        WorkspaceBinding::Shared => Ok(shared_workspace(profile_home)),
        WorkspaceBinding::Dedicated => dedicated_workspace(profile_home, suite_id),
    }
}

/// 建立或确认工作区目录（私有权限）并补齐标准入口。
pub(crate) fn prepare_workspace(workspace: &Path, binding: WorkspaceBinding) -> Result<(), String> {
    let created = match fs::symlink_metadata(workspace) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => true,
        _ => false,
    };
    files::private_directory(workspace).map_err(str::to_owned)?;
    initialize_workspace(workspace, created, binding)
}

/// 写入工作区的标准入口。宿主维护的两个入口始终存在：命令临时目录 `.tmp/` 与本机命令
/// 环境 `ENVIRONMENT.md`。用户可改的入口（`AGENTS.md`、`PROJECTS.md` 与三个目录）只在
/// 目录刚建立，或目录早于这份约定（它们一项都没有）时补缺；已存在的条目一律不动，
/// 包括符号链接。不初始化 Git，也不建空工程。指导文件只说明约定，宿主不从其中读取权限。
pub(crate) fn initialize_workspace(
    workspace: &Path,
    created: bool,
    binding: WorkspaceBinding,
) -> Result<(), String> {
    let present = |name: &str| fs::symlink_metadata(workspace.join(name)).is_ok();
    let directory = files::Directory::open(workspace).map_err(str::to_owned)?;
    for name in [TEMP_DIRECTORY] {
        if !present(name) {
            match directory.create_directory(name) {
                Ok(()) | Err("already-exists") => {}
                Err(error) => return Err(error.to_owned()),
            }
        }
    }
    if !present(super::environment::DOCUMENT_FILE) {
        match directory.create(
            super::environment::DOCUMENT_FILE,
            super::environment::document().as_bytes(),
            || false,
        ) {
            Ok(()) | Err("already-exists") => {}
            Err(error) => return Err(error.to_owned()),
        }
    }
    if !(created
        || (WORKSPACE_DIRECTORIES
            .iter()
            .copied()
            .chain([WORKSPACE_GUIDE_FILE, PROJECTS_INDEX_FILE])
            .all(|name| !present(name))))
    {
        return Ok(());
    }
    for name in WORKSPACE_DIRECTORIES {
        if !present(name) {
            match directory.create_directory(name) {
                Ok(()) | Err("already-exists") => {}
                Err(error) => return Err(error.to_owned()),
            }
        }
    }
    let kind = match binding {
        WorkspaceBinding::Shared => "这个工作区由所有桌宠共用，里面也有其他桌宠的成果。",
        WorkspaceBinding::Dedicated => "这个工作区只供当前这一只桌宠使用。",
    };
    let guide = GUIDE_TEMPLATE.replacen(WORKSPACE_KIND_PLACEHOLDER, kind, 1);
    for (name, template) in [
        (WORKSPACE_GUIDE_FILE, guide.as_str()),
        (PROJECTS_INDEX_FILE, PROJECTS_TEMPLATE),
    ] {
        if !present(name) {
            match directory.create(name, template.as_bytes(), || false) {
                Ok(()) | Err("already-exists") => {}
                Err(error) => return Err(error.to_owned()),
            }
        }
    }
    Ok(())
}

/// 让 `ENVIRONMENT.md` 跟上当前命令环境：内容变化时原子替换；被改成链接或不是普通
/// 文件时不碰。
pub(crate) fn synchronize_environment(workspace: &Path) -> Result<(), String> {
    let path = workspace.join(super::environment::DOCUMENT_FILE);
    let identity = match files::inspect(&path) {
        Ok(identity) if !identity.directory && identity.len <= 64 * 1024 => identity,
        Ok(_) => return Err("workspace-unavailable".into()),
        Err("not-found") => return Ok(()),
        Err(error) => return Err(error.to_owned()),
    };
    let (existing, _) = files::read_expected(&path, Some(&identity))?;
    let document = super::environment::document();
    if existing == document {
        return Ok(());
    }
    // 与工程记录相同的提交方式：固定目录描述符内独占创建临时文件，再原子改名。
    let name = format!(
        ".{}.tmp-{}-{}",
        super::environment::DOCUMENT_FILE,
        std::process::id(),
        now_millis()
    );
    files::Directory::open(workspace)
        .map_err(str::to_owned)?
        .create(&name, document.as_bytes(), || false)
        .map_err(str::to_owned)?;
    let temporary = workspace.join(&name);
    if fs::rename(&temporary, &path).is_err() {
        let _ = fs::remove_file(&temporary);
        return Err("workspace-unavailable".into());
    }
    Ok(())
}

/// 读取绑定。文件不存在即共享；损坏或不支持的版本按错误处理，不猜测落点。
pub(crate) fn read_binding(
    profile_home: &Path,
    suite_id: &str,
) -> Result<WorkspaceBinding, String> {
    let path = suite_directory(profile_home, suite_id)?.join(WORKSPACE_BINDING_FILE);
    match files::inspect(&path) {
        Ok(identity) if !identity.directory && identity.len <= 64 * 1024 => {}
        Ok(_) => return Err("workspace-binding-invalid".into()),
        Err("not-found") => return Ok(WorkspaceBinding::Shared),
        Err(_) => return Err("workspace-binding-unavailable".into()),
    }
    let text = files::read_expected(&path, None)
        .map_err(|_| "workspace-binding-unavailable".to_owned())?
        .0;
    let stored = serde_json::from_str::<StoredBinding>(&text)
        .map_err(|_| "workspace-binding-invalid".to_owned())?;
    if stored.version != BINDING_VERSION {
        return Err("workspace-binding-invalid".into());
    }
    Ok(stored.binding)
}

/// 原子写入绑定；父目录不存在时按私有权限创建。活动任务继续使用原工作区，
/// 绑定在下一次空闲解析时生效。
pub(crate) fn write_binding(
    profile_home: &Path,
    suite_id: &str,
    binding: WorkspaceBinding,
) -> Result<(), String> {
    let directory = suite_directory(profile_home, suite_id)?;
    fs::create_dir_all(&directory).map_err(|_| "workspace-binding-unavailable".to_owned())?;
    files::private_directory(&directory).map_err(str::to_owned)?;
    let path = directory.join(WORKSPACE_BINDING_FILE);
    let bytes = serde_json::to_vec_pretty(&StoredBinding {
        version: BINDING_VERSION,
        binding,
    })
    .map_err(|_| "workspace-binding-unavailable".to_owned())?;
    // 与 state.json 相同的提交方式：固定目录描述符内独占创建临时文件，再原子改名。
    let name = format!(
        ".{WORKSPACE_BINDING_FILE}.tmp-{}-{}",
        std::process::id(),
        now_millis()
    );
    files::Directory::open(&directory)
        .map_err(str::to_owned)?
        .create(&name, &bytes, || false)
        .map_err(str::to_owned)?;
    let temporary = directory.join(name);
    if fs::rename(&temporary, &path).is_err() {
        let _ = fs::remove_file(&temporary);
        return Err("workspace-binding-unavailable".into());
    }
    Ok(())
}

fn now_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

/// 专属工作区的短 ID 是否为宿主生成的形式。
pub(crate) fn is_dedicated_space_id(space_id: &str) -> bool {
    profile::is_dedicated_workspace_name(&format!("workspace-{space_id}"))
}

/// 空间标识对应的工作区路径。共享工作区与专属工作区都是 profile 根的直接子目录。
pub(crate) fn workspace_of_space(profile_home: &Path, space_id: &str) -> Result<PathBuf, String> {
    if space_id == SHARED_SPACE_ID {
        return Ok(shared_workspace(profile_home));
    }
    if !is_dedicated_space_id(space_id) {
        return Err("invalid-space-id".into());
    }
    Ok(profile::dedicated_workspace_directory_for_short_id(
        profile_home,
        space_id,
    ))
}

/// 从专属工作区短 ID 找到 suite 私有目录：目录名是同一哈希的前 12 位，正常只有
/// 一个候选；多个候选或不唯一时返回 `None`，调用方按归属待确认处理。
pub(crate) fn private_directory_for_short_id(
    profile_home: &Path,
    space_id: &str,
) -> Option<PathBuf> {
    if !is_dedicated_space_id(space_id) {
        return None;
    }
    let root = private_root(profile_home);
    let mut matches = Vec::new();
    for entry in fs::read_dir(&root).ok()? {
        let Ok(entry) = entry else { continue };
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if name.len() == 64 && name.starts_with(space_id) {
            matches.push(entry.path());
            if matches.len() > 1 {
                return None;
            }
        }
    }
    matches.pop().filter(|path| path.is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_suite_without_a_binding_file_uses_the_shared_workspace() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let home = home.as_path();
        assert_eq!(
            read_binding(home, "pet-1").unwrap(),
            WorkspaceBinding::Shared
        );
        assert_eq!(
            workspace_for(home, "pet-1", WorkspaceBinding::Shared).unwrap(),
            shared_workspace(home)
        );
    }

    #[test]
    fn bindings_are_stable_per_suite_and_private_to_the_profile() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let home = home.as_path();
        write_binding(home, "pet-1", WorkspaceBinding::Dedicated).unwrap();
        assert_eq!(
            read_binding(home, "pet-1").unwrap(),
            WorkspaceBinding::Dedicated
        );
        // 其他 suite 不受影响；未绑定者仍是共享。
        assert_eq!(
            read_binding(home, "pet-2").unwrap(),
            WorkspaceBinding::Shared
        );
        let dedicated = workspace_for(home, "pet-1", WorkspaceBinding::Dedicated).unwrap();
        assert_eq!(
            dedicated,
            profile::dedicated_workspace_directory(home, "pet-1")
        );
        assert_ne!(dedicated, shared_workspace(home));
        // 绑定文件位于 suite 私有目录，不在任何工作区内。
        let binding_file = suite_directory(home, "pet-1")
            .unwrap()
            .join(WORKSPACE_BINDING_FILE);
        assert!(binding_file.is_file());
        assert!(!binding_file.starts_with(&dedicated));
        assert!(!binding_file.starts_with(shared_workspace(home)));
        // 切回共享后不再留下专属绑定。
        write_binding(home, "pet-1", WorkspaceBinding::Shared).unwrap();
        assert_eq!(
            read_binding(home, "pet-1").unwrap(),
            WorkspaceBinding::Shared
        );
    }

    #[test]
    fn a_corrupt_binding_is_an_error_rather_than_a_guess() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let home = home.as_path();
        let directory = suite_directory(home, "pet-1").unwrap();
        fs::create_dir_all(&directory).unwrap();
        fs::write(directory.join(WORKSPACE_BINDING_FILE), b"{ not json").unwrap();
        assert_eq!(
            read_binding(home, "pet-1"),
            Err("workspace-binding-invalid".to_owned())
        );
        fs::write(
            directory.join(WORKSPACE_BINDING_FILE),
            br#"{"version":2,"binding":"dedicated"}"#,
        )
        .unwrap();
        assert_eq!(
            read_binding(home, "pet-1"),
            Err("workspace-binding-invalid".to_owned())
        );
        assert_eq!(
            read_binding(home, "../escape"),
            Err("invalid-suite-id".to_owned())
        );
    }

    #[test]
    fn space_ids_map_to_direct_children_of_the_profile_root() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let home = home.as_path();
        assert_eq!(
            workspace_of_space(home, SHARED_SPACE_ID).unwrap(),
            shared_workspace(home)
        );
        assert!(is_dedicated_space_id("01c550b5d112"));
        assert_eq!(
            workspace_of_space(home, "01c550b5d112").unwrap(),
            home.join("workspace-01c550b5d112")
        );
        for rejected in [
            "",
            "workspace",
            "01c550b5d11",
            "../01c550b5d112",
            "01C550B5D112",
        ] {
            assert_eq!(
                workspace_of_space(home, rejected),
                Err("invalid-space-id".to_owned()),
                "{rejected}"
            );
        }
    }

    #[test]
    fn a_dedicated_workspace_finds_its_private_directory_by_hash_prefix() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let home = home.as_path();
        let short_id = profile::workspace_short_id("suite-550e8400-e29b-41d4-a716-446655440000");
        assert_eq!(short_id, "01c550b5d112");
        assert_eq!(private_directory_for_short_id(home, &short_id), None);
        let directory =
            suite_directory(home, "suite-550e8400-e29b-41d4-a716-446655440000").unwrap();
        fs::create_dir_all(&directory).unwrap();
        assert_eq!(
            private_directory_for_short_id(home, &short_id),
            Some(directory)
        );
        // 共享标识与非专属标识不解析到任何私有目录。
        assert_eq!(private_directory_for_short_id(home, SHARED_SPACE_ID), None);
    }

    fn names(path: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(path)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn a_new_workspace_gets_the_standard_entries_and_nothing_else() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let workspace = shared_workspace(home.as_path());
        prepare_workspace(&workspace, WorkspaceBinding::Shared).unwrap();
        assert_eq!(
            names(&workspace),
            [
                ".tmp",
                "AGENTS.md",
                "ENVIRONMENT.md",
                "PROJECTS.md",
                "deliverables",
                "projects",
                "work"
            ]
        );
        let guide = fs::read_to_string(workspace.join(WORKSPACE_GUIDE_FILE)).unwrap();
        assert_eq!(
            guide,
            GUIDE_TEMPLATE.replacen(
                WORKSPACE_KIND_PLACEHOLDER,
                "这个工作区由所有桌宠共用，里面也有其他桌宠的成果。",
                1
            )
        );
        assert_eq!(
            fs::read_to_string(workspace.join(PROJECTS_INDEX_FILE)).unwrap(),
            PROJECTS_TEMPLATE
        );
        // 命令环境说明由宿主维护：内容变化时更新，被删掉后在下次解析时重建。
        assert_eq!(
            fs::read_to_string(workspace.join(super::super::environment::DOCUMENT_FILE)).unwrap(),
            super::super::environment::document()
        );
        fs::write(
            workspace.join(super::super::environment::DOCUMENT_FILE),
            "旧内容",
        )
        .unwrap();
        synchronize_environment(&workspace).unwrap();
        assert_eq!(
            fs::read_to_string(workspace.join(super::super::environment::DOCUMENT_FILE)).unwrap(),
            super::super::environment::document()
        );
        // 不初始化 Git，也不建空工程；入口目录以私有权限建立。
        for name in WORKSPACE_DIRECTORIES {
            let path = workspace.join(name);
            assert_eq!(fs::read_dir(&path).unwrap().count(), 0, "{name}");
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(
                    fs::metadata(&path).unwrap().permissions().mode() & 0o777,
                    0o700
                );
            }
        }
    }

    #[test]
    fn a_dedicated_workspace_guide_says_it_is_dedicated() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let workspace =
            workspace_for(home.as_path(), "pet-1", WorkspaceBinding::Dedicated).unwrap();
        prepare_workspace(&workspace, WorkspaceBinding::Dedicated).unwrap();
        let guide = fs::read_to_string(workspace.join(WORKSPACE_GUIDE_FILE)).unwrap();
        assert!(guide.contains("这个工作区只供当前这一只桌宠使用。"));
        assert!(!guide.contains(WORKSPACE_KIND_PLACEHOLDER));
        // 专属工作区与共享工作区各有一份入口，互不指向。
        let shared = shared_workspace(home.as_path());
        prepare_workspace(&shared, WorkspaceBinding::Shared).unwrap();
        assert!(!fs::read_to_string(shared.join(WORKSPACE_GUIDE_FILE))
            .unwrap()
            .contains("只供当前这一只桌宠"));
    }

    #[test]
    fn existing_entries_are_never_overwritten_or_resurrected() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let workspace = shared_workspace(home.as_path());
        prepare_workspace(&workspace, WorkspaceBinding::Shared).unwrap();
        fs::write(workspace.join(WORKSPACE_GUIDE_FILE), "我的约定").unwrap();
        fs::write(
            workspace.join(PROJECTS_INDEX_FILE),
            "# 工程索引\n\n| 工程 | 状态 |\n| --- | --- |\n| 鲸鱼娘 | 在制 |\n",
        )
        .unwrap();
        // 用户删掉一个入口目录、在索引旁放了自己的文件。
        fs::remove_dir(workspace.join("work")).unwrap();
        fs::write(workspace.join("笔记.md"), "用户文件").unwrap();
        prepare_workspace(&workspace, WorkspaceBinding::Shared).unwrap();
        assert_eq!(
            fs::read_to_string(workspace.join(WORKSPACE_GUIDE_FILE)).unwrap(),
            "我的约定"
        );
        assert!(fs::read_to_string(workspace.join(PROJECTS_INDEX_FILE))
            .unwrap()
            .contains("| 鲸鱼娘 | 在制 |"));
        assert!(!workspace.join("work").exists());
        assert!(workspace.join("笔记.md").is_file());
        // 宿主维护的两个入口不受这条约束：删掉后仍在下次解析时补齐。
        fs::remove_dir_all(workspace.join(TEMP_DIRECTORY)).unwrap();
        fs::remove_file(workspace.join(super::super::environment::DOCUMENT_FILE)).unwrap();
        prepare_workspace(&workspace, WorkspaceBinding::Shared).unwrap();
        assert!(workspace.join(TEMP_DIRECTORY).is_dir());
        assert!(workspace
            .join(super::super::environment::DOCUMENT_FILE)
            .is_file());
    }

    #[test]
    fn a_workspace_from_before_the_guide_gets_only_the_missing_entries() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let workspace = shared_workspace(home.as_path());
        files::private_directory(&workspace).unwrap();
        fs::create_dir(workspace.join("旅行")).unwrap();
        prepare_workspace(&workspace, WorkspaceBinding::Shared).unwrap();
        let mut entries = names(&workspace);
        let mut expected = vec!["旅行".to_owned()];
        expected.extend(
            [
                ".tmp",
                "AGENTS.md",
                "ENVIRONMENT.md",
                "PROJECTS.md",
                "deliverables",
                "projects",
                "work",
            ]
            .map(str::to_owned),
        );
        entries.sort();
        expected.sort();
        assert_eq!(entries, expected);
        // 一旦有了标准入口，之后缺什么都是用户的选择，不再补。
        fs::remove_file(workspace.join(WORKSPACE_GUIDE_FILE)).unwrap();
        prepare_workspace(&workspace, WorkspaceBinding::Shared).unwrap();
        assert!(!workspace.join(WORKSPACE_GUIDE_FILE).exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_guidance_entry_that_is_a_symlink_is_left_alone() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let outside = temporary.path().canonicalize().unwrap();
        let target = outside.join("别处的说明.md");
        fs::write(&target, "别处").unwrap();
        let workspace = shared_workspace(home.as_path());
        files::private_directory(&workspace).unwrap();
        std::os::unix::fs::symlink(&target, workspace.join(WORKSPACE_GUIDE_FILE)).unwrap();
        prepare_workspace(&workspace, WorkspaceBinding::Shared).unwrap();
        assert!(fs::symlink_metadata(workspace.join(WORKSPACE_GUIDE_FILE))
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_to_string(&target).unwrap(), "别处");
    }

    #[test]
    fn the_guide_states_the_boundaries_the_host_relies_on() {
        // 模板是模型每轮都可能读到的文字：必须写明人格与记忆的归属、生命周期、
        // 删除桌宠后的处理，以及自己不是权限来源。
        for template in [GUIDE_TEMPLATE, PROJECTS_TEMPLATE] {
            assert!(template.ends_with('\n'));
        }
        assert_eq!(
            GUIDE_TEMPLATE.matches(WORKSPACE_KIND_PLACEHOLDER).count(),
            1
        );
        for template in [
            PROJECTS_TEMPLATE,
            GUIDE_TEMPLATE
                .replace(WORKSPACE_KIND_PLACEHOLDER, "")
                .as_str(),
        ] {
            assert!(!template.contains("{{"));
        }
        for required in [
            "suite library",
            "私人记忆",
            "在制",
            "现役",
            "退役",
            "搁置",
            "删除桌宠不会删除工作区",
            "工具按本轮用户要求和应用提供的能力执行",
            "PROJECTS.md",
            "projects/",
            "docs/records/",
            "ENVIRONMENT.md",
            ".tmp/",
        ] {
            assert!(GUIDE_TEMPLATE.contains(required), "{required}");
        }
        for required in [
            "| 工程 | 状态 | 当前版本 | 最近完成的阶段 | 入口 |",
            "在制",
            "现役",
            "退役",
            "搁置",
        ] {
            assert!(PROJECTS_TEMPLATE.contains(required), "{required}");
        }
    }
}
