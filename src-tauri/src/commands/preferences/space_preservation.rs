//! 套组移除时的助理空间身份保全（ZP-2026-0155 交付的 0154-A 切片）。
//!
//! 在 `PreferencesStore::commit()` 的同一串行写锁内、canonical 替换之前调用：
//! 对比旧 / 新套组集合，为「被移除且磁盘上已有助理空间」的套组在空间目录内
//! 写入版本化 `space.json`（原 suiteId、最后已知名称、登记时间）。已有同身份
//! sidecar 时幂等跳过；保全失败返回 Err，提交按可重试存储失败中止。
//!
//! 边界（完整设计归 ZP-2026-0154）：
//! - 只覆盖「提交时可读到旧集合」的删除路径（UI 删除、管理 CLI 删除、整库
//!   library-restore 提交）；`restore_backup()` 恢复损坏 canonical 时旧集合
//!   不可读，无法 diff，旧目录发现与归属待确认由 0154 的空间目录模块承接。
//! - 不读取、不修改 `state.json` 的权限与任务 schema；不移动 workspace /
//!   backups；旧版本忽略该 sidecar，功能回滚不丢用户文件。

use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

use super::store::SuiteRemovalPreserver;

const SPACE_METADATA_SCHEMA_VERSION: u8 = 1;
const SPACE_METADATA_FILE: &str = "space.json";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SpaceMetadata {
    schema_version: u8,
    space_id: String,
    original_suite_id: String,
    last_known_name: String,
    registered_at: String,
    /// 登记来源：本切片只在套组被移除的提交边界登记。
    reason: &'static str,
}

fn suite_hash(suite_id: &str) -> String {
    format!("{:x}", Sha256::digest(suite_id.as_bytes()))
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

fn space_directory(app_data_root: &Path, suite_id: &str) -> PathBuf {
    app_data_root
        .join("assistant")
        .join(suite_hash(suite_id))
}

/// 已有 sidecar 且身份一致 → 幂等通过；损坏 / 身份不符 → 保全失败。
fn existing_archive_matches(path: &Path, suite_id: &str) -> Result<bool, String> {
    let raw = std::fs::read_to_string(path).map_err(|error| format!("read-failed:{error}"))?;
    let value: Value =
        serde_json::from_str(&raw).map_err(|error| format!("corrupt-sidecar:{error}"))?;
    let archived = value
        .get("originalSuiteId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if archived == suite_id {
        return Ok(true);
    }
    Err("sidecar-identity-mismatch".to_owned())
}

fn preserve_removed_suite(
    app_data_root: &Path,
    suite_id: &str,
    last_known_name: &str,
) -> Result<(), String> {
    let directory = space_directory(app_data_root, suite_id);
    let metadata = match std::fs::symlink_metadata(&directory) {
        Ok(metadata) => metadata,
        // 空间目录不存在：该套组从未初始化助理空间，无需保全。
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(format!("probe-failed:{error}")),
    };

    // 空间目录是符号链接时写入会被重定向，无法保证落在本实例管理根内。
    if metadata.file_type().is_symlink() {
        return Err("space-directory-symlink".to_owned());
    }
    if !metadata.is_dir() {
        return Err("space-directory-not-a-directory".to_owned());
    }

    let sidecar = directory.join(SPACE_METADATA_FILE);
    if sidecar.is_file() {
        return match existing_archive_matches(&sidecar, suite_id) {
            Ok(true) => Ok(()),
            Ok(false) => unreachable!("identity mismatch surfaces as Err"),
            Err(error) => Err(error),
        };
    }

    let record = SpaceMetadata {
        schema_version: SPACE_METADATA_SCHEMA_VERSION,
        space_id: suite_hash(suite_id),
        original_suite_id: suite_id.to_owned(),
        last_known_name: last_known_name.to_owned(),
        registered_at: chrono::Utc::now().to_rfc3339(),
        reason: "delete-preservation",
    };
    let bytes = serde_json::to_vec_pretty(&record).map_err(|error| format!("encode-failed:{error}"))?;
    let temporary = sidecar.with_extension("tmp-preserve");
    std::fs::write(&temporary, &bytes).map_err(|error| format!("write-failed:{error}"))?;
    std::fs::rename(&temporary, &sidecar).map_err(|error| {
        let _ = std::fs::remove_file(&temporary);
        format!("rename-failed:{error}")
    })
}

/// 构造提交边界使用的保全协调器。无套组移除时立即返回，不做任何 I/O。
pub(crate) fn create_suite_removal_preserver(app_data_root: PathBuf) -> SuiteRemovalPreserver {
    std::sync::Arc::new(move |old_preferences: &Value, new_preferences: &Value| {
        let old_suites = suite_entries(old_preferences);
        let new_ids: Vec<String> = suite_entries(new_preferences)
            .into_iter()
            .map(|(id, _)| id)
            .collect();

        let removed = old_suites
            .iter()
            .filter(|(id, _)| !new_ids.contains(id));

        for (suite_id, last_known_name) in removed {
            preserve_removed_suite(&app_data_root, suite_id, last_known_name)?;
        }

        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
            let directory = std::env::temp_dir().join(format!(
                "zpet-space-preserve-{tag}-{}",
                std::process::id()
            ));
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

    fn create_space(root: &TempRoot, suite_id: &str) -> PathBuf {
        let directory = space_directory(&root.0, suite_id);
        std::fs::create_dir_all(directory.join("workspace")).unwrap();
        directory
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
        assert!(!space_directory(&root.0, "suite-b").join("space.json").is_file());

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
            super::super::store::LoadStatus::Ready { revision, preferences } => {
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
        std::fs::create_dir_all(blocked.join("workspace")).unwrap();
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
