//! 套组移除时的助理空间身份保全（ZP-2026-0155 交付的 0154-A 切片）。
//!
//! 在 `PreferencesStore::commit()` 的同一串行写锁内、canonical 替换之前调用：
//! 对比旧 / 新套组集合，为「被移除、绑定专属工作区且该目录已存在」的套组，在其
//! 私有目录内写入版本化 `space.json`（原 suiteId、最后已知名称、登记时间）。
//! ZP-2026-0181 起工作区默认共享：共享工作区不属于任何一只桌宠，删除桌宠不影响它，
//! 也不产生保留项；只有专属工作区在桌宠移除后成为需要保留并仍可打开的成果。
//! 同名 sidecar 幂等跳过，名称变化时刷新名称并保留登记时间；保全失败返回 Err，
//! 提交按可重试存储失败中止。
//!
//! 边界（完整设计归 ZP-2026-0154）：
//! - 只覆盖「提交时可读到旧集合」的删除路径（UI 删除、管理 CLI 删除、整库
//!   library-restore 提交）；`restore_backup()` 恢复损坏 canonical 时旧集合
//!   不可读，无法 diff，旧目录发现与归属待确认由 0154 的空间目录模块承接。
//! - 不读取、不修改 `state.json` 的权限与任务 schema；不移动 workspace /
//!   backups；旧版本忽略该 sidecar，功能回滚不丢用户文件。

use serde_json::{json, Value};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use super::store::SuiteRemovalPreserver;
use crate::commands::assistant::layout::{self, WorkspaceBinding};

const SPACE_METADATA_SCHEMA_VERSION: u8 = 1;
const SPACE_METADATA_FILE: &str = "space.json";

fn suite_hash(suite_id: &str) -> String {
    crate::profile::suite_directory_id(suite_id)
}

fn suite_entries(preferences: &Value) -> Vec<(String, String)> {
    let Some(suites) = preferences
        .get("suiteLibrary")
        .and_then(|library| library.get("suites"))
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };

    suites
        .iter()
        .filter_map(|suite| {
            let id = suite.get("id")?.as_str()?.to_owned();
            let name = suite
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned();
            Some((id, name))
        })
        .collect()
}

fn is_link_or_reparse(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    metadata.file_type().is_symlink()
}

/// 解析 profile 根下该 suite 的私有目录，逐级拒绝链接 / reparse point。
/// 私有目录不存在说明该 suite 从未初始化助理状态；绑定共享或专属目录尚不存在时
/// 同样没有需要保全的空间。
fn resolve_space_directory(
    profile_home: &Path,
    suite_id: &str,
) -> Result<Option<PathBuf>, String> {
    let root = match fs::canonicalize(profile_home) {
        Ok(root) => root,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("profile-home-unavailable:{error}")),
    };
    let root_metadata = fs::metadata(&root).map_err(|error| format!("probe-failed:{error}"))?;
    if !root_metadata.is_dir() {
        return Err("profile-home-not-a-directory".to_owned());
    }

    let mut directory = root.clone();
    let suite_key = suite_hash(suite_id);
    for component in ["data", "assistant-private", suite_key.as_str()] {
        directory.push(component);
        let metadata = match fs::symlink_metadata(&directory) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(format!("probe-failed:{error}")),
        };
        if is_link_or_reparse(&metadata) {
            return Err("space-directory-link".to_owned());
        }
        if !metadata.is_dir() {
            return Err("space-directory-not-a-directory".to_owned());
        }
    }
    // 只有专属工作区是需要保留的成果；绑定文件损坏时明确失败，不猜测。
    if layout::read_binding(&root, suite_id).map_err(|code| format!("binding-unavailable:{code}"))?
        != WorkspaceBinding::Dedicated
    {
        return Ok(None);
    }
    let workspace = layout::dedicated_workspace(&root, suite_id)
        .map_err(|code| format!("binding-unavailable:{code}"))?;
    let metadata = match fs::symlink_metadata(&workspace) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("probe-failed:{error}")),
    };
    if is_link_or_reparse(&metadata) || !metadata.is_dir() {
        return Err("space-directory-link".to_owned());
    }
    Ok(Some(directory))
}

/// Read without following a sidecar swapped for a symlink/reparse point.
fn read_archive(path: &Path, suite_id: &str) -> Result<Value, String> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_CLOEXEC);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x02000000 | 0x00200000);
    }
    let mut file = options
        .open(path)
        .map_err(|error| format!("read-failed:{error}"))?;
    let metadata = file
        .metadata()
        .map_err(|error| format!("read-failed:{error}"))?;
    if is_link_or_reparse(&metadata) || !metadata.is_file() {
        return Err("sidecar-not-a-regular-file".to_owned());
    }
    let mut raw = String::new();
    file.read_to_string(&mut raw)
        .map_err(|error| format!("read-failed:{error}"))?;
    let value: Value =
        serde_json::from_str(&raw).map_err(|error| format!("corrupt-sidecar:{error}"))?;
    let archived = value
        .get("originalSuiteId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if archived != suite_id {
        return Err("sidecar-identity-mismatch".to_owned());
    }
    if value.get("schemaVersion").and_then(Value::as_u64)
        != Some(SPACE_METADATA_SCHEMA_VERSION as u64)
        || value.get("spaceId").and_then(Value::as_str) != Some(suite_hash(suite_id).as_str())
        || value.get("lastKnownName").and_then(Value::as_str).is_none()
        || value.get("registeredAt").and_then(Value::as_str).is_none()
    {
        return Err("corrupt-sidecar:invalid-metadata".to_owned());
    }
    Ok(value)
}

fn write_archive(path: &Path, directory: &Path, value: &Value) -> Result<(), String> {
    let bytes =
        serde_json::to_vec_pretty(value).map_err(|error| format!("encode-failed:{error}"))?;
    let mut temporary = tempfile::NamedTempFile::new_in(directory)
        .map_err(|error| format!("temp-create-failed:{error}"))?;
    temporary
        .write_all(&bytes)
        .map_err(|error| format!("write-failed:{error}"))?;
    temporary
        .as_file()
        .sync_all()
        .map_err(|error| format!("sync-failed:{error}"))?;
    temporary
        .persist(path)
        .map(|_| ())
        .map_err(|error| format!("rename-failed:{}", error.error))
}

fn preserve_removed_suite(
    profile_home: &Path,
    suite_id: &str,
    last_known_name: &str,
) -> Result<(), String> {
    let Some(directory) = resolve_space_directory(profile_home, suite_id)? else {
        // 没有专属工作区（从未初始化，或使用共享工作区）：无需保全。
        return Ok(());
    };

    let sidecar = directory.join(SPACE_METADATA_FILE);
    let record = match fs::symlink_metadata(&sidecar) {
        Ok(metadata) => {
            if is_link_or_reparse(&metadata) || !metadata.is_file() {
                return Err("sidecar-not-a-regular-file".to_owned());
            }
            let mut record = read_archive(&sidecar, suite_id)?;
            if record.get("lastKnownName").and_then(Value::as_str) == Some(last_known_name) {
                return Ok(());
            }
            record["lastKnownName"] = Value::String(last_known_name.to_owned());
            record
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => json!({
            "schemaVersion": SPACE_METADATA_SCHEMA_VERSION,
            "spaceId": suite_hash(suite_id),
            "originalSuiteId": suite_id,
            "lastKnownName": last_known_name,
            "registeredAt": chrono::Utc::now().to_rfc3339(),
            "reason": "delete-preservation",
        }),
        Err(error) => return Err(format!("probe-failed:{error}")),
    };
    write_archive(&sidecar, &directory, &record)
}

/// 构造提交边界使用的保全协调器。无套组移除时立即返回，不做任何 I/O。
/// `profile_home` 是用户 profile 根：suite 私有目录与专属工作区都从这里派生。
pub(crate) fn create_suite_removal_preserver(profile_home: PathBuf) -> SuiteRemovalPreserver {
    std::sync::Arc::new(move |old_preferences: &Value, new_preferences: &Value| {
        let old_suites = suite_entries(old_preferences);
        let new_ids: Vec<String> = suite_entries(new_preferences)
            .into_iter()
            .map(|(id, _)| id)
            .collect();

        let removed = old_suites.iter().filter(|(id, _)| !new_ids.contains(id));

        for (suite_id, last_known_name) in removed {
            preserve_removed_suite(&profile_home, suite_id, last_known_name)?;
        }

        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn space_directory(profile_home: &Path, suite_id: &str) -> PathBuf {
        crate::profile::assistant_private_directory(&crate::profile::data_directory(profile_home))
            .join(suite_hash(suite_id))
    }

    fn base_preferences(ids: &[(&str, &str)]) -> Value {
        json!({
            "dividerPercent": 50,
            "petScale": 1,
            "localAppState": {},
            "suiteLibrary": {
                "activeSuiteId": ids.first().map(|(id, _)| *id).unwrap_or_default(),
                "suites": ids
                    .iter()
                    .map(|(id, name)| json!({ "id": id, "name": name }))
                    .collect::<Vec<_>>(),
            },
        })
    }

    struct TempRoot(PathBuf);

    impl TempRoot {
        fn new(tag: &str) -> Self {
            // macOS 的 temp_dir 位于 /var：绑定文件的固定描述符读写要求真实路径。
            let directory = std::env::temp_dir()
                .canonicalize()
                .unwrap()
                .join(format!("zpet-space-preserve-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&directory);
            std::fs::create_dir_all(&directory).unwrap();
            TempRoot(directory)
        }
    }

    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn preferences_with_suites(ids: &[(&str, &str)]) -> Value {
        json!({
            "suiteLibrary": {
                "activeSuiteId": ids.first().map(|(id, _)| *id).unwrap_or_default(),
                "suites": ids
                    .iter()
                    .map(|(id, name)| json!({ "id": id, "name": name }))
                    .collect::<Vec<_>>(),
            }
        })
    }

    /// 建立一只 suite 的私有目录，绑定专属并创建它的专属工作区。
    fn create_space_at(profile_home: &Path, suite_id: &str) -> PathBuf {
        let directory = space_directory(profile_home, suite_id);
        std::fs::create_dir_all(&directory).unwrap();
        layout::write_binding(profile_home, suite_id, WorkspaceBinding::Dedicated).unwrap();
        std::fs::create_dir_all(layout::dedicated_workspace(profile_home, suite_id).unwrap())
            .unwrap();
        directory
    }

    fn create_space(root: &TempRoot, suite_id: &str) -> PathBuf {
        create_space_at(&root.0, suite_id)
    }

    #[test]
    fn archives_identity_for_removed_suites_with_spaces() {
        let root = TempRoot::new("archive");
        create_space(&root, "suite-b");
        let preserver = create_suite_removal_preserver(root.0.clone());

        let old = preferences_with_suites(&[("suite-a", "A"), ("suite-b", "B 娜")]);
        let new = preferences_with_suites(&[("suite-a", "A")]);
        preserver(&old, &new).unwrap();

        let sidecar = space_directory(&root.0, "suite-b").join("space.json");
        let raw = std::fs::read_to_string(&sidecar).unwrap();
        let value: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(value["schemaVersion"], 1);
        assert_eq!(value["originalSuiteId"], "suite-b");
        assert_eq!(value["lastKnownName"], "B 娜");
        assert_eq!(value["reason"], "delete-preservation");
        assert_eq!(
            value["spaceId"],
            serde_json::Value::String(suite_hash("suite-b"))
        );

        // 同一移除重放（重试）：幂等通过，不重写。
        preserver(&old, &new).unwrap();
        let raw_again = std::fs::read_to_string(&sidecar).unwrap();
        assert_eq!(raw, raw_again);
    }

    #[test]
    fn skips_removed_suites_without_spaces_and_no_op_commits() {
        let root = TempRoot::new("skip");
        let preserver = create_suite_removal_preserver(root.0.clone());

        // 无空间目录的移除：直接通过，不产生 sidecar。
        let old = preferences_with_suites(&[("suite-a", "A"), ("suite-b", "B")]);
        let new = preferences_with_suites(&[("suite-a", "A")]);
        preserver(&old, &new).unwrap();
        assert!(!space_directory(&root.0, "suite-b")
            .join("space.json")
            .is_file());

        // 使用共享工作区的 suite（即使已有私有目录和共享目录）不是保留项：
        // 删除桌宠不影响共享工作区，也不写 sidecar。
        let shared_dir = space_directory(&root.0, "suite-shared");
        std::fs::create_dir_all(&shared_dir).unwrap();
        std::fs::create_dir_all(layout::shared_workspace(&root.0)).unwrap();
        let old = preferences_with_suites(&[("suite-a", "A"), ("suite-shared", "S")]);
        let new = preferences_with_suites(&[("suite-a", "A")]);
        preserver(&old, &new).unwrap();
        assert!(!shared_dir.join("space.json").is_file());
        assert!(layout::shared_workspace(&root.0).is_dir());

        // 绑定专属但目录尚不存在：同样没有需要保全的成果。
        let pending = space_directory(&root.0, "suite-pending");
        std::fs::create_dir_all(&pending).unwrap();
        layout::write_binding(&root.0, "suite-pending", WorkspaceBinding::Dedicated).unwrap();
        let old = preferences_with_suites(&[("suite-a", "A"), ("suite-pending", "P")]);
        preserver(&old, &new).unwrap();
        assert!(!pending.join("space.json").exists());

        // 无差异：不触发任何探测。
        let same = preferences_with_suites(&[("suite-a", "A")]);
        preserver(&same, &same).unwrap();
    }

    #[test]
    fn blocks_removal_when_archive_cannot_be_guaranteed() {
        let root = TempRoot::new("block");
        // 空间路径被同名文件占位：无法写入 sidecar，保全失败必须阻止移除。
        let directory = space_directory(&root.0, "suite-x");
        std::fs::create_dir_all(directory.parent().unwrap()).unwrap();
        std::fs::write(&directory, b"not-a-directory").unwrap();

        let preserver = create_suite_removal_preserver(root.0.clone());
        let old = preferences_with_suites(&[("suite-x", "X"), ("suite-keep", "K")]);
        let new = preferences_with_suites(&[("suite-keep", "K")]);

        let error = preserver(&old, &new).unwrap_err();
        assert!(error.contains("space-directory-not-a-directory"));
    }

    #[test]
    fn rejects_corrupt_or_foreign_sidecars_instead_of_overwriting() {
        let root = TempRoot::new("foreign");
        let directory = create_space(&root, "suite-y");
        // 身份不符的既有 sidecar：不自动覆盖，保全失败。
        std::fs::write(
            directory.join("space.json"),
            serde_json::to_vec_pretty(&json!({
                "schemaVersion": 1,
                "originalSuiteId": "suite-other",
            }))
            .unwrap(),
        )
        .unwrap();

        let preserver = create_suite_removal_preserver(root.0.clone());
        let old = preferences_with_suites(&[("suite-y", "Y"), ("suite-keep", "K")]);
        let new = preferences_with_suites(&[("suite-keep", "K")]);

        let error = preserver(&old, &new).unwrap_err();
        assert!(error.contains("sidecar-identity-mismatch"));

        // 损坏 sidecar 同样阻止移除，不静默覆盖原始证据。
        std::fs::write(directory.join("space.json"), b"{ not json").unwrap();
        let error = preserver(&old, &new).unwrap_err();
        assert!(error.contains("corrupt-sidecar"));
    }

    #[test]
    fn refreshes_last_known_name_after_same_suite_is_restored_and_removed_again() {
        let root = TempRoot::new("rename-after-restore");
        let directory = create_space(&root, "suite-renamed");
        let preserver = create_suite_removal_preserver(root.0.clone());
        let old = preferences_with_suites(&[("suite-renamed", "旧名字")]);
        let new = preferences_with_suites(&[("suite-renamed", "新名字")]);
        let removed = preferences_with_suites(&[]);

        preserver(&old, &removed).unwrap();
        let first: Value =
            serde_json::from_slice(&std::fs::read(directory.join(SPACE_METADATA_FILE)).unwrap())
                .unwrap();
        let registered_at = first["registeredAt"].clone();

        preserver(&removed, &new).unwrap();
        preserver(&new, &removed).unwrap();

        let latest: Value =
            serde_json::from_slice(&std::fs::read(directory.join(SPACE_METADATA_FILE)).unwrap())
                .unwrap();
        assert_eq!(latest["lastKnownName"], "新名字");
        assert_eq!(latest["registeredAt"], registered_at);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_assistant_ancestor() {
        use std::os::unix::fs::symlink;

        let root = TempRoot::new("ancestor-symlink");
        let app_data = root.0.join("app-data");
        let outside = root.0.join("outside");
        std::fs::create_dir_all(app_data.join("data")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        symlink(
            &outside,
            crate::profile::assistant_private_directory(&app_data.join("data")),
        )
        .unwrap();

        let preserver = create_suite_removal_preserver(app_data.clone());
        let old = preferences_with_suites(&[("suite-link", "Linked")]);
        let removed = preferences_with_suites(&[]);

        let error = preserver(&old, &removed).unwrap_err();
        assert!(error.contains("space-directory-link"));
        assert!(!outside
            .join(suite_hash("suite-link"))
            .join(SPACE_METADATA_FILE)
            .exists());
    }

    #[cfg(unix)]
    #[test]
    fn uses_exclusive_temporary_file_instead_of_following_fixed_temp_symlink() {
        use std::os::unix::fs::symlink;

        let root = TempRoot::new("temporary-symlink");
        let directory = create_space(&root, "suite-temp-link");
        let outside = root.0.join("outside");
        std::fs::write(&outside, b"keep this content").unwrap();
        symlink(&outside, directory.join("space.tmp-preserve")).unwrap();

        let preserver = create_suite_removal_preserver(root.0.clone());
        let old = preferences_with_suites(&[("suite-temp-link", "Temp Link")]);
        let removed = preferences_with_suites(&[]);
        preserver(&old, &removed).unwrap();

        assert_eq!(std::fs::read(&outside).unwrap(), b"keep this content");
        assert!(
            std::fs::symlink_metadata(directory.join(SPACE_METADATA_FILE))
                .unwrap()
                .is_file()
        );
        assert_eq!(
            std::fs::read_link(directory.join("space.tmp-preserve")).unwrap(),
            outside
        );
    }

    #[test]
    fn ignores_a_preexisting_fixed_name_hard_link() {
        let root = TempRoot::new("temporary-hard-link");
        let directory = create_space(&root, "suite-hard-link");
        let outside = root.0.join("outside");
        std::fs::write(&outside, b"keep this content").unwrap();
        std::fs::hard_link(&outside, directory.join("space.tmp-preserve")).unwrap();

        let preserver = create_suite_removal_preserver(root.0.clone());
        let old = preferences_with_suites(&[("suite-hard-link", "Hard Link")]);
        let removed = preferences_with_suites(&[]);
        preserver(&old, &removed).unwrap();

        assert_eq!(std::fs::read(&outside).unwrap(), b"keep this content");
        let metadata = std::fs::symlink_metadata(directory.join(SPACE_METADATA_FILE)).unwrap();
        assert!(metadata.is_file());
        assert!(!metadata.file_type().is_symlink());
        assert_eq!(
            std::fs::read(directory.join("space.tmp-preserve")).unwrap(),
            b"keep this content"
        );
    }

    #[cfg(windows)]
    #[test]
    fn refuses_junctioned_assistant_ancestor() {
        use std::process::Command;

        let root = TempRoot::new("assistant-junction");
        let app_data = root.0.join("app-data");
        let outside = root.0.join("outside");
        std::fs::create_dir_all(app_data.join("data")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        let junction = crate::profile::assistant_private_directory(&app_data.join("data"));
        let output = Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&junction)
            .arg(&outside)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "mklink failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );

        let preserver = create_suite_removal_preserver(app_data);
        let old = preferences_with_suites(&[("suite-junction", "Junction")]);
        let removed = preferences_with_suites(&[]);
        let result = preserver(&old, &removed);
        let escaped_sidecar = outside
            .join(suite_hash("suite-junction"))
            .join(SPACE_METADATA_FILE)
            .exists();
        std::fs::remove_dir(&junction).unwrap();

        let error = result.unwrap_err();
        assert!(error.contains("space-directory-link"));
        assert!(!escaped_sidecar);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_sidecar_symlink_without_reading_or_replacing_target() {
        use std::os::unix::fs::symlink;

        let root = TempRoot::new("sidecar-symlink");
        let directory = create_space(&root, "suite-sidecar-link");
        let outside = root.0.join("outside.json");
        std::fs::write(&outside, b"keep this content").unwrap();
        symlink(&outside, directory.join(SPACE_METADATA_FILE)).unwrap();

        let preserver = create_suite_removal_preserver(root.0.clone());
        let old = preferences_with_suites(&[("suite-sidecar-link", "Sidecar Link")]);
        let removed = preferences_with_suites(&[]);
        let error = preserver(&old, &removed).unwrap_err();

        assert!(error.contains("sidecar-not-a-regular-file"));
        assert_eq!(std::fs::read(outside).unwrap(), b"keep this content");
        assert!(
            std::fs::symlink_metadata(directory.join(SPACE_METADATA_FILE))
                .unwrap()
                .file_type()
                .is_symlink()
        );
    }

    #[cfg(windows)]
    #[test]
    fn refuses_sidecar_junction_without_touching_target() {
        use std::process::Command;

        let root = TempRoot::new("sidecar-junction");
        let directory = create_space(&root, "suite-sidecar-junction");
        let outside = root.0.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("keep.txt"), b"keep this content").unwrap();
        let sidecar = directory.join(SPACE_METADATA_FILE);
        let output = Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&sidecar)
            .arg(&outside)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "mklink failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );

        let preserver = create_suite_removal_preserver(root.0.clone());
        let old = preferences_with_suites(&[("suite-sidecar-junction", "Sidecar Junction")]);
        let removed = preferences_with_suites(&[]);
        let result = preserver(&old, &removed);
        let outside_content = std::fs::read(outside.join("keep.txt")).unwrap();
        let is_reparse = is_link_or_reparse(&std::fs::symlink_metadata(&sidecar).unwrap());
        std::fs::remove_dir(&sidecar).unwrap();

        let error = result.unwrap_err();
        assert!(error.contains("sidecar-not-a-regular-file"));
        assert_eq!(outside_content, b"keep this content");
        assert!(is_reparse);
    }

    /// store 级集成：保全失败必须中止提交（canonical 不变），成功时 sidecar
    /// 与 canonical 一起落盘。这是 0154-A 删除依赖切片的核心验收。
    #[test]
    fn store_commit_blocks_on_preservation_failure_and_archives_on_success() {
        use super::super::store::{
            CommitOutcome, CommitRequest, InitializeDefaultRequest, PreferencesStore,
        };

        let temp = TempRoot::new("store-integration");
        let local_root = temp.0.join("local");
        std::fs::create_dir_all(&local_root).unwrap();

        let failing_store = PreferencesStore::new(&local_root)
            .with_suite_removal_preserver(create_suite_removal_preserver(temp.0.join("app-data")));
        assert!(matches!(
            failing_store.initialize_default(&InitializeDefaultRequest {
                install_preferences: &base_preferences(&[("suite-a", "A"), ("suite-b", "B")]),
            }),
            super::super::store::InitializeDefaultOutcome::Ready { .. }
        ));

        // suite-b 空间路径被同名文件占位：保全必然失败。
        let app_data_root = temp.0.join("app-data");
        let blocked = space_directory(&app_data_root, "suite-b");
        std::fs::create_dir_all(blocked.parent().unwrap()).unwrap();
        std::fs::write(&blocked, b"occupied").unwrap();

        let current = base_preferences(&[("suite-a", "A")]);
        let blocked_commit = failing_store.commit(&CommitRequest {
            expected_revision: 0,
            operation_id: "mgmt-delete-blocked",
            mutation: super::super::store::PreferencesMutationIdentity {
                kind: "suite-field".to_owned(),
                target_suite_id: Some("suite-b".to_owned()),
                fingerprint: "fnv1a64:deadbeef".to_owned(),
            },
            next_preferences: &current,
        });
        assert!(matches!(blocked_commit, CommitOutcome::StorageFailure));
        // canonical 未被替换：revision 仍是 0，套组仍在。
        match failing_store.load() {
            super::super::store::LoadStatus::Ready {
                revision,
                preferences,
            } => {
                assert_eq!(revision, 0);
                assert!(preferences["suiteLibrary"]["suites"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|suite| suite["id"] == "suite-b"));
            }
            other => panic!("unexpected load status: {other:?}"),
        }

        // 移除占位后重试同一删除：提交成功且 sidecar 已写。
        std::fs::remove_file(&blocked).unwrap();
        create_space_at(&app_data_root, "suite-b");
        let retry = failing_store.commit(&CommitRequest {
            expected_revision: 0,
            operation_id: "mgmt-delete-retry",
            mutation: super::super::store::PreferencesMutationIdentity {
                kind: "suite-field".to_owned(),
                target_suite_id: Some("suite-b".to_owned()),
                fingerprint: "fnv1a64:deadbeef".to_owned(),
            },
            next_preferences: &current,
        });
        match retry {
            CommitOutcome::Committed { revision, .. } => assert_eq!(revision, 1),
            other => panic!("expected committed, got {other:?}"),
        }
        let sidecar = std::fs::read_to_string(blocked.join("space.json")).unwrap();
        let archived: Value = serde_json::from_str(&sidecar).unwrap();
        assert_eq!(archived["originalSuiteId"], "suite-b");
        assert_eq!(archived["lastKnownName"], "B");
    }
}
