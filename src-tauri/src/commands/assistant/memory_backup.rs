//! Private memory participates in the existing import journal. The journal
//! records ownership before MEMORY.md is staged; preferences CAS publishes it.
//! Finish (also called by startup reconciliation) keeps published memory and
//! removes only unchanged, unpublished revision-one records owned by this import.
use super::memory;
use crate::commands::preferences::{
    imports::{ImportMemoryEntry, ImportTransactionStore},
    LoadStatus, PreferencesStore,
};
use serde::Deserialize;
use std::{collections::HashSet, path::Path};
use tauri::WebviewWindow;
// Journal intent + all staged bodies form one process-local critical section.
static RESTORE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RestoreMemoryEntry {
    suite_id: String,
    content: String,
}

fn canonical_suite_ids(local_root: &Path) -> Result<HashSet<String>, String> {
    let LoadStatus::Ready { preferences, .. } = PreferencesStore::new(local_root).load() else {
        return Err("memory-restore-canonical-unavailable".into());
    };
    let suites = preferences["suiteLibrary"]["suites"]
        .as_array()
        .ok_or("memory-restore-canonical-unavailable")?;
    suites
        .iter()
        .map(|suite| {
            suite["id"]
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| "memory-restore-canonical-unavailable".into())
        })
        .collect()
}

fn stage(
    root: &Path,
    local_root: &Path,
    transaction_id: &str,
    entries: Vec<RestoreMemoryEntry>,
) -> Result<(), String> {
    let _lifecycle = crate::commands::suite_lifecycle::read_guard();
    let _restore = RESTORE_LOCK
        .lock()
        .map_err(|_| "memory-restore-unavailable")?;
    let store = ImportTransactionStore::new(local_root);
    let transaction = store
        .find_checked(transaction_id)
        .map_err(|_| "memory-restore-journal-unreadable")?
        .ok_or("memory-restore-transaction-missing")?;
    if transaction.kind != "backup-restore"
        || transaction.operation_id != format!("import:{transaction_id}")
        || entries.is_empty()
        || entries.len() > 100
    {
        return Err("memory-restore-invalid-transaction".into());
    }
    let existing = canonical_suite_ids(local_root)?;
    let mut owners = HashSet::new();
    for entry in &entries {
        let prefix = format!("{transaction_id}-suite-");
        let suffix = entry
            .suite_id
            .strip_prefix(&prefix)
            .ok_or("memory-restore-invalid-owner")?;
        let index: usize = suffix.parse().map_err(|_| "memory-restore-invalid-owner")?;
        if index >= 100
            || suffix != index.to_string()
            || existing.contains(&entry.suite_id)
            || !owners.insert(entry.suite_id.clone())
        {
            return Err("memory-restore-invalid-owner".into());
        }
        memory::validate_content(&entry.content)?;
    }
    let intents: Vec<_> = entries
        .iter()
        .enumerate()
        .map(|(index, entry)| ImportMemoryEntry {
            suite_id: entry.suite_id.clone(),
            last_change_id: format!("restore-{transaction_id}-{index}"),
        })
        .collect();
    store
        .stage_memory(transaction_id, intents.clone())
        .map_err(|_| "memory-restore-journal-failure")?;
    for (entry, intent) in entries.iter().zip(&intents) {
        memory::restore_new(
            root,
            &entry.suite_id,
            &entry.content,
            &intent.last_change_id,
        )?;
    }
    Ok(())
}

fn finish_at(
    root: &Path,
    local_root: &Path,
    store: &ImportTransactionStore,
    transaction_id: &str,
    rollback: bool,
) -> Result<(), String> {
    let _lifecycle = crate::commands::suite_lifecycle::read_guard();
    let _restore = RESTORE_LOCK
        .lock()
        .map_err(|_| "memory-restore-unavailable")?;
    let Some(transaction) = store
        .find_checked(transaction_id)
        .map_err(|_| "memory-restore-journal-unreadable")?
    else {
        return Ok(());
    };
    if transaction.memory_entries.is_empty() {
        return store
            .finish(transaction_id)
            .map_err(|_| "memory-restore-journal-failure".into());
    }
    let existing = canonical_suite_ids(local_root)?;
    let published = store
        .memory_was_published(&transaction)
        .map_err(|_| "memory-restore-canonical-unavailable")?;
    for entry in transaction.memory_entries {
        if existing.contains(&entry.suite_id) || (published && !rollback) {
            if !memory::read_snapshot(root, &entry.suite_id)?.initialized {
                return Err("memory-restore-body-missing".into());
            }
        } else {
            memory::remove_unpublished(root, &entry.suite_id, &entry.last_change_id)?;
        }
    }
    store
        .finish(transaction_id)
        .map_err(|_| "memory-restore-journal-failure".into())
}

pub(crate) fn finish(
    app: &tauri::AppHandle,
    store: &ImportTransactionStore,
    transaction_id: &str,
    rollback: bool,
) -> Result<(), String> {
    let root = crate::profile::app_support::data_dir(app)
        .map_err(|_| "memory-data-dir-unavailable".to_owned())?;
    // canonical preferences 在用户 profile 的 data 根。
    let local_root = crate::profile::Profile::detect()
        .map(|profile| profile.data_root())
        .map_err(|_| "memory-data-dir-unavailable".to_owned())?;
    finish_at(&root, &local_root, store, transaction_id, rollback)
}

#[tauri::command]
pub(crate) fn assistant_memory_restore_stage(
    app: tauri::AppHandle,
    window: WebviewWindow,
    transaction_id: String,
    entries: Vec<RestoreMemoryEntry>,
) -> Result<(), String> {
    if window.label() != "pet-console" {
        return Err("assistant-window-not-allowed".into());
    }
    let root = crate::profile::app_support::data_dir(&app)
        .map_err(|_| "memory-data-dir-unavailable".to_owned())?;
    // canonical preferences 在用户 profile 的 data 根。
    let local_root = crate::profile::Profile::detect()
        .map(|profile| profile.data_root())
        .map_err(|_| "memory-data-dir-unavailable".to_owned())?;
    stage(&root, &local_root, &transaction_id, entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::preferences::{
        imports::{ImportTransaction, ImportTransactionStage},
        CommitOutcome, CommitRequest, InitializeDefaultRequest, PreferencesMutationIdentity,
    };
    use serde_json::{json, Value};
    const TXN: &str = "backup-test";
    const OWNER: &str = "backup-test-suite-0";

    fn setup(root: &Path) -> ImportTransactionStore {
        PreferencesStore::new(root).initialize_default(&InitializeDefaultRequest {
            install_preferences: &json!({
                "suiteLibrary": {"activeSuiteId":"default-suite","suites":[{"id":"default-suite"}]}
            }),
        });
        let imports = ImportTransactionStore::new(root);
        imports
            .begin(ImportTransaction {
                transaction_id: TXN.into(),
                operation_id: format!("import:{TXN}"),
                kind: "backup-restore".into(),
                package_ids: vec![],
                asset_ids: vec![],
                memory_entries: vec![],
                stage: ImportTransactionStage::Prepared,
                created_at: String::new(),
                updated_at: String::new(),
            })
            .unwrap();
        imports
    }
    fn publish(root: &Path) {
        let store = PreferencesStore::new(root);
        let LoadStatus::Ready {
            revision,
            mut preferences,
            ..
        } = store.load()
        else {
            panic!()
        };
        preferences["suiteLibrary"]["suites"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":OWNER}));
        assert!(matches!(
            store.commit(&CommitRequest {
                expected_revision: revision,
                operation_id: &format!("import:{TXN}"),
                mutation: PreferencesMutationIdentity {
                    kind: "library-restore".into(),
                    target_suite_id: None,
                    fingerprint: "restore".into()
                },
                next_preferences: &preferences,
            }),
            CommitOutcome::Committed { .. }
        ));
    }
    fn write(root: &Path, content: &str) {
        stage(
            root,
            root,
            TXN,
            vec![RestoreMemoryEntry {
                suite_id: OWNER.into(),
                content: content.into(),
            }],
        )
        .unwrap();
    }
    #[test]
    fn unpublished_staged_body_is_compensated_after_restart() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        let imports = setup(&root);
        write(&root, "合成事实");
        assert!(memory::read_snapshot(&root, OWNER).unwrap().initialized);
        let reopened = ImportTransactionStore::new(&root);
        finish_at(&root, &root, &reopened, TXN, false).unwrap();
        assert!(!memory::read_snapshot(&root, OWNER).unwrap().initialized);
        finish_at(&root, &root, &imports, TXN, false).unwrap();
    }
    #[test]
    fn preference_commit_before_journal_stage_update_preserves_body_after_restart() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        let imports = setup(&root);
        write(&root, "");
        publish(&root);
        finish_at(&root, &root, &imports, TXN, false).unwrap();
        let snapshot = memory::read_snapshot(&root, OWNER).unwrap();
        assert!(snapshot.initialized);
        assert_eq!(snapshot.content, "");
        assert!(!snapshot.can_undo);
    }
    #[test]
    fn missing_canonical_retains_private_body_and_journal() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        let imports = setup(&root);
        write(&root, "保全");
        std::fs::write(&root.join("suite-library/preferences.json"), "broken").unwrap();
        assert!(finish_at(&root, &root, &imports, TXN, false).is_err());
        assert!(imports.find(TXN).is_some());
        assert_eq!(memory::read_snapshot(&root, OWNER).unwrap().content, "保全");
    }
    #[test]
    fn cleanup_never_removes_a_later_user_write_even_if_suite_was_deleted() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        let imports = setup(&root);
        write(&root, "before");
        publish(&root);
        memory::apply_for_suite(
            &root,
            &root,
            OWNER,
            1,
            memory::MemoryOperation::Replace {
                content: "later user write".into(),
            },
            || true,
        )
        .unwrap();
        // Simulate suite removal after publication. The unchanged revision-one
        // ownership predicate must fail rather than treating it as stale staging.
        let store = PreferencesStore::new(&root);
        let LoadStatus::Ready {
            revision,
            mut preferences,
            ..
        } = store.load()
        else {
            panic!()
        };
        preferences["suiteLibrary"]["suites"] = Value::Array(vec![json!({"id":"default-suite"})]);
        store.commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "delete",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: None,
                fingerprint: "delete".into(),
            },
            next_preferences: &preferences,
        });
        assert!(finish_at(&root, &root, &imports, TXN, true).is_err());
        assert_eq!(
            memory::read_snapshot(&root, OWNER).unwrap().content,
            "later user write"
        );
    }
    #[test]
    fn normal_startup_finish_retains_published_memory_of_a_later_deleted_suite() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        let imports = setup(&root);
        write(&root, "retained deleted-space memory");
        publish(&root);
        let store = PreferencesStore::new(&root);
        let LoadStatus::Ready {
            revision,
            mut preferences,
            ..
        } = store.load()
        else {
            panic!()
        };
        preferences["suiteLibrary"]["suites"] = Value::Array(vec![json!({"id":"default-suite"})]);
        store.commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "delete",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: None,
                fingerprint: "delete".into(),
            },
            next_preferences: &preferences,
        });
        finish_at(&root, &root, &imports, TXN, false).unwrap();
        assert_eq!(
            memory::read_snapshot(&root, OWNER).unwrap().content,
            "retained deleted-space memory"
        );
        assert!(imports.find(TXN).is_none());
    }
    #[test]
    fn rejects_duplicate_owner_existing_suite_and_foreign_restore_ids_before_staging() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        let imports = setup(&root);
        for owners in [
            vec![OWNER, OWNER],
            vec!["default-suite"],
            vec!["backup-other-suite-0"],
        ] {
            assert!(stage(
                &root,
                &root,
                TXN,
                owners
                    .into_iter()
                    .map(|owner| RestoreMemoryEntry {
                        suite_id: owner.into(),
                        content: "合成".into()
                    })
                    .collect()
            )
            .is_err());
            assert!(imports.find(TXN).unwrap().memory_entries.is_empty());
        }
    }
    #[test]
    fn corrupt_or_unreadable_journal_never_reports_finalization_success() {
        for published in [false, true] {
            let directory = tempfile::tempdir().unwrap();
            let root = directory.path().canonicalize().unwrap();
            let imports = setup(&root);
            write(&root, "private staged body");
            if published {
                publish(&root)
            }
            let path = root.join(format!("suite-library/imports/{TXN}.json"));
            let original = std::fs::read(&path).unwrap();
            std::fs::write(&path, b"broken journal").unwrap();
            assert_eq!(
                finish_at(&root, &root, &imports, TXN, false).unwrap_err(),
                "memory-restore-journal-unreadable"
            );
            assert_eq!(
                memory::read_snapshot(&root, OWNER).unwrap().content,
                "private staged body"
            );
            assert_eq!(std::fs::read(&path).unwrap(), b"broken journal");
            std::fs::remove_file(&path).unwrap();
            std::fs::create_dir(&path).unwrap();
            assert_eq!(
                finish_at(&root, &root, &imports, TXN, false).unwrap_err(),
                "memory-restore-journal-unreadable"
            );
            assert!(path.is_dir());
            assert_eq!(
                memory::read_snapshot(&root, OWNER).unwrap().content,
                "private staged body"
            );
            std::fs::remove_dir(&path).unwrap();
            std::fs::write(&path, &original).unwrap();
            finish_at(&root, &root, &imports, TXN, false).unwrap();
            assert_eq!(
                memory::read_snapshot(&root, OWNER).unwrap().initialized,
                published
            );
            finish_at(&root, &root, &imports, TXN, false).unwrap();
        }
    }
}
