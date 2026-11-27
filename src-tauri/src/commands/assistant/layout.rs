//! 助理目录布局（ZP-2026-0181）。
//!
//! ```text
//! <profile home>/data/assistant-private/<sha256(suiteId)>/   每只 suite 的私有目录
//!   state.json        权限模式与最近任务
//!   workspace.json    工作区绑定；本机设置，不进入套组包，改名不影响
//!   context/          私人 MEMORY
//!   backups/          结构化写入与编辑前的原件
//! <profile home>/workspace/                               默认共享工作区
//! <profile home>/workspace-<sha256(suiteId) 前 12 位>/     单宠专属工作区
//! ```
//!
//! 所有桌宠默认解析到同一个共享工作区；用户可把单只 suite 切换为专属工作区。绑定
//! 只取决于本机 suite ID，写入后只影响后续新任务，不搬运任何文件。
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

use super::files;
use crate::profile;

pub(crate) const WORKSPACE_BINDING_FILE: &str = "workspace.json";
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
    Ok(profile::dedicated_workspace_directory(profile_home, suite_id))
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

/// 读取绑定。文件不存在即共享；损坏或不支持的版本按错误处理，不猜测落点。
pub(crate) fn read_binding(profile_home: &Path, suite_id: &str) -> Result<WorkspaceBinding, String> {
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
        profile_home, space_id,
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
        assert_eq!(workspace_for(home, "pet-1", WorkspaceBinding::Shared).unwrap(), shared_workspace(home));
    }

    #[test]
    fn bindings_are_stable_per_suite_and_private_to_the_profile() {
        // macOS 的 temp_dir 位于 /var：固定描述符打开要求真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().canonicalize().unwrap();
        let home = home.as_path();
        write_binding(home, "pet-1", WorkspaceBinding::Dedicated).unwrap();
        assert_eq!(read_binding(home, "pet-1").unwrap(), WorkspaceBinding::Dedicated);
        // 其他 suite 不受影响；未绑定者仍是共享。
        assert_eq!(read_binding(home, "pet-2").unwrap(), WorkspaceBinding::Shared);
        let dedicated = workspace_for(home, "pet-1", WorkspaceBinding::Dedicated).unwrap();
        assert_eq!(
            dedicated,
            profile::dedicated_workspace_directory(home, "pet-1")
        );
        assert_ne!(dedicated, shared_workspace(home));
        // 绑定文件位于 suite 私有目录，不在任何工作区内。
        let binding_file = suite_directory(home, "pet-1").unwrap().join(WORKSPACE_BINDING_FILE);
        assert!(binding_file.is_file());
        assert!(!binding_file.starts_with(&dedicated));
        assert!(!binding_file.starts_with(shared_workspace(home)));
        // 切回共享后不再留下专属绑定。
        write_binding(home, "pet-1", WorkspaceBinding::Shared).unwrap();
        assert_eq!(read_binding(home, "pet-1").unwrap(), WorkspaceBinding::Shared);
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
        for rejected in ["", "workspace", "01c550b5d11", "../01c550b5d112", "01C550B5D112"] {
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
        let directory = suite_directory(home, "suite-550e8400-e29b-41d4-a716-446655440000").unwrap();
        fs::create_dir_all(&directory).unwrap();
        assert_eq!(private_directory_for_short_id(home, &short_id), Some(directory));
        // 共享标识与非专属标识不解析到任何私有目录。
        assert_eq!(private_directory_for_short_id(home, SHARED_SPACE_ID), None);
    }
}
