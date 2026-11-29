use super::*;
use crate::commands::preferences::{InitializeDefaultOutcome, InitializeDefaultRequest};
use serde_json::json;

struct Fixture {
    _temp: tempfile::TempDir,
    root: PathBuf,
}
impl Fixture {
    fn new(legacy: Option<&str>) -> Self {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let fixture = Self { _temp: temp, root };
        let mut suite =
            json!({"id":"suite-memory","name":"synthetic","aiPersona":{"schemaVersion":1}});
        if let Some(body) = legacy {
            suite["aiPersona"]["memorySummary"] = json!(body);
        }
        assert!(matches!(PreferencesStore::new(fixture.root()).initialize_default(&InitializeDefaultRequest{install_preferences:&json!({"suiteLibrary":{"activeSuiteId":"suite-memory","suites":[suite]}})}),InitializeDefaultOutcome::Ready{..}));
        fixture
    }
    fn root(&self) -> &Path {
        &self.root
    }
    fn read(&self) -> MemorySnapshot {
        read_for_suite(self.root(), self.root(), "suite-memory").unwrap()
    }
    fn write(&self, revision: u64, content: &str) -> Result<MemorySnapshot, String> {
        apply_for_suite(
            self.root(),
            self.root(),
            "suite-memory",
            revision,
            MemoryOperation::Replace {
                content: content.into(),
            },
            || true,
        )
    }
    fn dir(&self) -> PathBuf {
        directory(self.root(), "suite-memory").unwrap()
    }
}

#[test]
fn unicode_limits_and_markdown_are_exact_and_not_truncated() {
    assert_eq!(
        validate_content("# 偏好\r\n\r\n- 中文👩‍💻\n").unwrap(),
        "# 偏好\n\n- 中文👩‍💻\n"
    );
    assert_eq!(
        validate_content(&"中".repeat(4000))
            .unwrap()
            .chars()
            .count(),
        4000
    );
    assert_eq!(validate_content(&"😀".repeat(4000)).unwrap().len(), 16000);
    assert_eq!(
        validate_content(&"😀".repeat(4001)).unwrap_err(),
        "memory-capacity-exceeded"
    );
    assert_eq!(validate_content("👩‍💻").unwrap().chars().count(), 3);
    assert_eq!(
        validate_content("line\0body").unwrap_err(),
        "memory-invalid-text"
    );
    for secret in [
        "api_key",
        "password: synthetic",
        "sk-abcdefghijklmnop",
        "Bearer abc",
    ] {
        assert_eq!(
            validate_content(secret).unwrap_err(),
            "memory-sensitive-content"
        );
    }
}
#[test]
fn absent_is_distinct_from_explicit_empty_and_cleared() {
    let f = Fixture::new(None);
    assert!(!f.read().initialized);
    assert!(f.dir().join(ABSENT).exists());
    assert!(!f.dir().join(BODY).exists());
    let empty = f.write(0, "").unwrap();
    assert!(empty.initialized);
    assert!(empty.can_undo);
    assert_eq!(empty.revision, 1);
    assert!(f.read().initialized);
    let migrated = Fixture::new(Some(""));
    assert!(migrated.read().initialized);
    assert!(!migrated.read().can_undo);
}
#[test]
fn monotonic_cas_prevents_aba_and_same_content_keeps_undo() {
    let f = Fixture::new(None);
    let a = f.write(0, "A").unwrap();
    let b = f.write(a.revision, "B").unwrap();
    let again = f.write(b.revision, "A").unwrap();
    assert_eq!(again.revision, 3);
    assert_ne!(again.last_change_id, a.last_change_id);
    assert_eq!(
        f.write(a.revision, "stale").unwrap_err(),
        "memory-revision-conflict"
    );
    let same = f.write(again.revision, "A").unwrap();
    assert_eq!(same.revision, again.revision);
    assert_eq!(same.last_change_id, again.last_change_id);
    assert!(same.can_undo);
    let undo = undo_for_suite(
        f.root(),
        f.root(),
        "suite-memory",
        same.revision,
        same.last_change_id.as_deref().unwrap(),
    )
    .unwrap();
    assert_eq!(undo.content, "B");
    assert_eq!(undo.revision, 4);
    assert!(!undo.can_undo);
    assert_eq!(
        undo_for_suite(
            f.root(),
            f.root(),
            "suite-memory",
            undo.revision,
            undo.last_change_id.as_deref().unwrap()
        )
        .unwrap_err(),
        "memory-undo-unavailable"
    );
    assert_eq!(
        undo_for_suite(
            f.root(),
            f.root(),
            "suite-memory",
            a.revision,
            a.last_change_id.as_deref().unwrap()
        )
        .unwrap_err(),
        "memory-revision-conflict"
    );
}
#[test]
fn simultaneous_same_revision_only_one_commits() {
    let f = Fixture::new(None);
    f.write(0, "initial").unwrap();
    let barrier = std::sync::Barrier::new(2);
    std::thread::scope(|scope| {
        let a = scope.spawn(|| {
            barrier.wait();
            f.write(1, "A")
        });
        let b = scope.spawn(|| {
            barrier.wait();
            f.write(1, "B")
        });
        let results = [a.join().unwrap(), b.join().unwrap()];
        assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
        assert_eq!(
            results
                .iter()
                .filter(|r| r
                    .as_ref()
                    .err()
                    .is_some_and(|s| s == "memory-revision-conflict"))
                .count(),
            1
        );
    });
    assert_eq!(f.read().revision, 2);
}
#[test]
fn clear_survives_reload_and_undo_restores_exact_body() {
    let f = Fixture::new(Some("旧摘要"));
    let migrated = f.read();
    assert_eq!(migrated.content, "旧摘要");
    let body = "# 长期约定\n\n- 喜欢茶\n";
    let a = f.write(migrated.revision, body).unwrap();
    let cleared = f.write(a.revision, "").unwrap();
    assert_eq!(f.read().content, "");
    assert!(f.read().initialized);
    assert_eq!(fs::read_to_string(f.dir().join(BODY)).unwrap(), "");
    let undone = undo_for_suite(
        f.root(),
        f.root(),
        "suite-memory",
        cleared.revision,
        cleared.last_change_id.as_deref().unwrap(),
    )
    .unwrap();
    assert_eq!(undone.content, body);
}
#[test]
fn every_commit_boundary_recovers_one_consistent_pair() {
    for step in [
        "before-intent",
        "after-intent",
        "after-body",
        "after-metadata",
        "after-cleanup",
    ] {
        let f = Fixture::new(None);
        let old = f.write(0, "before").unwrap();
        FAULT.with(|fault| *fault.borrow_mut() = Some(step));
        let result = f.write(old.revision, "after\n\n- 你好😀");
        FAULT.with(|fault| *fault.borrow_mut() = None);
        assert_eq!(result.unwrap_err(), "memory-injected-failure");
        let recovered = f.read();
        if step == "before-intent" {
            assert_eq!(recovered.content, "before");
            assert_eq!(recovered.revision, 1);
        } else {
            assert_eq!(recovered.content, "after\n\n- 你好😀");
            assert_eq!(recovered.revision, 2);
            assert!(recovered.can_undo);
        }
        assert!(!f.dir().join(INTENT).exists());
        assert_eq!(
            fs::read_to_string(f.dir().join(BODY)).unwrap(),
            recovered.content
        );
        let meta: Metadata =
            serde_json::from_str(&fs::read_to_string(f.dir().join(META)).unwrap()).unwrap();
        assert_eq!(meta.revision, recovered.revision);
        assert_eq!(meta.sha256, files::hash(recovered.content.as_bytes()));
    }
}
#[test]
fn failed_disk_write_never_turns_previous_memory_empty() {
    let f = Fixture::new(None);
    let before = f.write(0, "保留这条合成事实").unwrap();
    fs::create_dir(f.dir().join(INTENT)).unwrap();
    assert!(f.write(before.revision, "failed").is_err());
    fs::remove_dir(f.dir().join(INTENT)).unwrap();
    assert_eq!(f.read().content, before.content);
    fs::write(f.dir().join(BODY), [0xff, 0xfe]).unwrap();
    assert!(read_for_suite(f.root(), f.root(), "suite-memory").is_err());
}
#[test]
fn migration_backs_up_verifies_retires_and_never_resurrects() {
    let f = Fixture::new(Some("旧摘要 中文😀"));
    let first = f.read();
    assert_eq!(first.revision, 1);
    assert_eq!(first.content, "旧摘要 中文😀");
    let backup_path = fs::read_dir(f.dir())
        .unwrap()
        .filter_map(Result::ok)
        .map(|e| e.path())
        .find(|p| {
            p.file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("memory-migration-preferences-")
        })
        .unwrap();
    let backup: Value = serde_json::from_str(&fs::read_to_string(backup_path).unwrap()).unwrap();
    assert_eq!(
        legacy(&backup, "suite-memory").as_deref(),
        Some("旧摘要 中文😀")
    );
    let (_, prefs) = canonical(f.root(), "suite-memory").unwrap();
    assert!(legacy(&prefs, "suite-memory").is_none());
    assert_eq!(f.read().revision, first.revision);
    let clear = f.write(first.revision, "").unwrap();
    // Simulate stale persona client resubmitting the retired field.
    let (revision, mut prefs) = canonical(f.root(), "suite-memory").unwrap();
    prefs["suiteLibrary"]["suites"][0]["aiPersona"]["memorySummary"] = json!("do not revive");
    assert!(matches!(
        PreferencesStore::new(f.root()).commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "stale-persona",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: Some("suite-memory".into()),
                fingerprint: "stale".into()
            },
            next_preferences: &prefs
        }),
        CommitOutcome::Committed { .. }
    ));
    assert_eq!(f.read().content, "");
    assert_eq!(f.read().revision, clear.revision);
}
#[test]
fn migration_failure_preserves_legacy_and_retry_finishes() {
    let f = Fixture::new(Some("legacy stable"));
    FAULT.with(|fault| *fault.borrow_mut() = Some("after-intent"));
    assert!(read_for_suite(f.root(), f.root(), "suite-memory").is_err());
    FAULT.with(|fault| *fault.borrow_mut() = None);
    assert_eq!(
        legacy(
            &canonical(f.root(), "suite-memory").unwrap().1,
            "suite-memory"
        )
        .as_deref(),
        Some("legacy stable")
    );
    assert_eq!(f.read().content, "legacy stable");
    assert_eq!(f.read().revision, 1);
    assert!(legacy(
        &canonical(f.root(), "suite-memory").unwrap().1,
        "suite-memory"
    )
    .is_none());
}
#[test]
fn rejected_old_migration_does_not_retire_or_truncate() {
    for body in ["中".repeat(4001), "api_key synthetic".into()] {
        let f = Fixture::new(Some(&body));
        assert!(read_for_suite(f.root(), f.root(), "suite-memory").is_err());
        assert_eq!(
            legacy(
                &canonical(f.root(), "suite-memory").unwrap().1,
                "suite-memory"
            )
            .as_deref(),
            Some(body.as_str())
        );
        assert!(!f.dir().join(META).exists());
    }
}
#[test]
fn unique_patch_remove_and_append_validate_full_result() {
    let f = Fixture::new(None);
    let a = f.write(0, "tea\n\ncoffee").unwrap();
    let b = apply_for_suite(
        f.root(),
        f.root(),
        "suite-memory",
        a.revision,
        MemoryOperation::Patch {
            target: "tea".into(),
            content: "water".into(),
        },
        || true,
    )
    .unwrap();
    assert_eq!(b.content, "water\n\ncoffee");
    let c = apply_for_suite(
        f.root(),
        f.root(),
        "suite-memory",
        b.revision,
        MemoryOperation::Remove {
            target: "coffee".into(),
        },
        || true,
    )
    .unwrap();
    assert_eq!(c.content, "water\n\n");
    let d = apply_for_suite(
        f.root(),
        f.root(),
        "suite-memory",
        c.revision,
        MemoryOperation::Add {
            content: "- fact".into(),
        },
        || true,
    )
    .unwrap();
    assert!(d.content.ends_with("- fact"));
    for (target, code) in [
        ("", "memory-empty-target"),
        ("missing", "memory-target-not-found"),
    ] {
        assert_eq!(replace_unique(&d.content, target, "").unwrap_err(), code);
    }
    assert_eq!(
        replace_unique("aaa", "aa", "").unwrap_err(),
        "memory-ambiguous-target"
    );
    let full = f.write(d.revision, &"中".repeat(4000)).unwrap();
    assert_eq!(
        apply_for_suite(
            f.root(),
            f.root(),
            "suite-memory",
            full.revision,
            MemoryOperation::Add {
                content: "x".into()
            },
            || true
        )
        .unwrap_err(),
        "memory-capacity-exceeded"
    );
    assert_eq!(f.read().revision, full.revision);
}
#[test]
fn cancelled_or_removed_or_unknown_suite_cannot_create_or_change_memory() {
    let f = Fixture::new(None);
    let result = apply_for_suite(
        f.root(),
        f.root(),
        "suite-memory",
        0,
        MemoryOperation::Add {
            content: "late".into(),
        },
        || false,
    );
    assert_eq!(result.unwrap_err(), "cancelled");
    assert!(!f.dir().join(META).exists());
    assert_eq!(
        read_for_suite(f.root(), f.root(), "other").unwrap_err(),
        "suite-removed"
    );
    assert!(!directory(f.root(), "other").unwrap().exists());
    let bad = tempfile::tempdir().unwrap();
    assert_eq!(
        read_for_suite(bad.path(), bad.path(), "suite-memory").unwrap_err(),
        "memory-canonical-unavailable"
    );
}
#[test]
fn restored_data_has_new_revision_and_no_undo_and_cleanup_checks_identity() {
    let f = Fixture::new(None);
    let restored = restore_new(f.root(), "fresh-suite", "# restored", "restore-test-1").unwrap();
    assert_eq!(restored.revision, 1);
    assert!(!restored.can_undo);
    assert!(restored.initialized);
    assert_eq!(
        restore_new(f.root(), "fresh-suite", "duplicate", "restore-test-2").unwrap_err(),
        "memory-restore-target-exists"
    );
    assert_eq!(
        remove_unpublished(f.root(), "fresh-suite", "wrong").unwrap_err(),
        "memory-restore-cleanup-conflict"
    );
    remove_unpublished(f.root(), "fresh-suite", "restore-test-1").unwrap();
    assert!(!read_snapshot(f.root(), "fresh-suite").unwrap().initialized);
}
#[cfg(unix)]
#[test]
fn symlink_and_hardlink_private_state_are_refused() {
    use std::os::unix::fs::symlink;
    let f = Fixture::new(None);
    let a = f.write(0, "safe").unwrap();
    let outside = f.root().join("outside");
    fs::write(&outside, "outside").unwrap();
    fs::remove_file(f.dir().join(BODY)).unwrap();
    symlink(&outside, f.dir().join(BODY)).unwrap();
    assert!(f.write(a.revision, "unsafe").is_err());
    assert_eq!(fs::read_to_string(&outside).unwrap(), "outside");
    fs::remove_file(f.dir().join(BODY)).unwrap();
    fs::hard_link(&outside, f.dir().join(BODY)).unwrap();
    assert!(f.read_result().is_err());
}
#[cfg(unix)]
impl Fixture {
    fn read_result(&self) -> Result<MemorySnapshot, String> {
        read_for_suite(self.root(), self.root(), "suite-memory")
    }
}

#[test]
fn atomic_replacement_faults_never_expose_mixed_revision_or_silent_empty() {
    for name in [INTENT, BODY, META] {
        for phase in ["before-temp", "after-temp", "after-replace"] {
            let f = Fixture::new(None);
            let old = f.write(0, "before").unwrap();
            let step: &'static str = Box::leak(format!("atomic:{name}:{phase}").into_boxed_str());
            FAULT.with(|fault| *fault.borrow_mut() = Some(step));
            assert!(f.write(old.revision, "after").is_err());
            FAULT.with(|fault| *fault.borrow_mut() = None);
            let recovered = f.read();
            let uncommitted = name == INTENT && phase != "after-replace";
            assert_eq!(
                recovered.content,
                if uncommitted { "before" } else { "after" }
            );
            assert_eq!(recovered.revision, if uncommitted { 1 } else { 2 });
            assert_eq!(
                fs::read_to_string(f.dir().join(BODY)).unwrap(),
                recovered.content
            );
        }
    }
}
#[test]
fn final_request_check_occurs_after_intent_temp_sync_before_publish() {
    let f = Fixture::new(None);
    let a = f.write(0, "before").unwrap();
    let checks = std::cell::Cell::new(0);
    let result = apply_for_suite(
        f.root(),
        f.root(),
        "suite-memory",
        a.revision,
        MemoryOperation::Replace {
            content: "late".into(),
        },
        || {
            checks.set(checks.get() + 1);
            checks.get() == 1
        },
    );
    assert_eq!(result.unwrap_err(), "cancelled");
    assert_eq!(checks.get(), 2);
    assert_eq!(f.read().content, "before");
    assert!(!f.dir().join(INTENT).exists());
}
#[test]
fn migration_backup_retry_after_preferences_change_and_cleanup_failure() {
    let f = Fixture::new(Some("old stable"));
    FAULT.with(|fault| *fault.borrow_mut() = Some("before-intent"));
    assert!(read_for_suite(f.root(), f.root(), "suite-memory").is_err());
    FAULT.with(|fault| *fault.borrow_mut() = None);
    let (revision, mut prefs) = canonical(f.root(), "suite-memory").unwrap();
    prefs["unrelated"] = json!("new");
    assert!(matches!(
        PreferencesStore::new(f.root()).commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "edit-other",
            mutation: PreferencesMutationIdentity {
                kind: "app-field".into(),
                target_suite_id: None,
                fingerprint: "edit-other".into()
            },
            next_preferences: &prefs
        }),
        CommitOutcome::Committed { .. }
    ));
    // Fail legacy cleanup's last-good write, after the new memory commits.
    let last_good = f.root().join("suite-library/preferences.last-good.json");
    fs::remove_file(&last_good).unwrap();
    fs::create_dir(&last_good).unwrap();
    assert_eq!(
        read_for_suite(f.root(), f.root(), "suite-memory").unwrap_err(),
        "memory-legacy-cleanup-failed"
    );
    assert_eq!(
        read_snapshot(f.root(), "suite-memory").unwrap().content,
        "old stable"
    );
    fs::remove_dir(&last_good).unwrap();
    let retry = f.read();
    assert_eq!(retry.content, "old stable");
    assert_eq!(retry.revision, 1);
    assert!(legacy(
        &canonical(f.root(), "suite-memory").unwrap().1,
        "suite-memory"
    )
    .is_none());
}

#[test]
fn migration_retires_active_top_level_projection_and_rejects_ambiguous_owner() {
    let f = Fixture::new(Some("one owner"));
    let (revision, mut prefs) = canonical(f.root(), "suite-memory").unwrap();
    prefs["aiPersona"] = json!({"schemaVersion":1,"memorySummary":"one owner"});
    assert!(matches!(
        PreferencesStore::new(f.root()).commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "add-projection",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: Some("suite-memory".into()),
                fingerprint: "projection".into()
            },
            next_preferences: &prefs
        }),
        CommitOutcome::Committed { .. }
    ));
    assert_eq!(f.read().content, "one owner");
    let (revision, mut prefs) = canonical(f.root(), "suite-memory").unwrap();
    assert!(prefs["aiPersona"].get("memorySummary").is_none());
    let duplicate = prefs["suiteLibrary"]["suites"][0].clone();
    prefs["suiteLibrary"]["suites"]
        .as_array_mut()
        .unwrap()
        .push(duplicate);
    assert!(matches!(
        PreferencesStore::new(f.root()).commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "ambiguous-owner",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: Some("suite-memory".into()),
                fingerprint: "duplicate".into()
            },
            next_preferences: &prefs
        }),
        CommitOutcome::Committed { .. }
    ));
    assert_eq!(
        read_for_suite(f.root(), f.root(), "suite-memory").unwrap_err(),
        "memory-canonical-unavailable"
    );
    assert_eq!(
        f.write(1, "must not write").unwrap_err(),
        "memory-canonical-unavailable"
    );
    assert_eq!(
        read_snapshot(f.root(), "suite-memory").unwrap().content,
        "one owner"
    );
}

#[test]
fn first_memory_write_creates_distinct_app_data_root_safely() {
    let f = Fixture::new(None);
    let app_root = f.root().join("not-yet-created-app-data");
    assert!(
        !read_for_suite(&app_root, f.root(), "suite-memory")
            .unwrap()
            .initialized
    );
    let saved = apply_for_suite(
        &app_root,
        f.root(),
        "suite-memory",
        0,
        MemoryOperation::Replace {
            content: "separate Windows roots".into(),
        },
        || true,
    )
    .unwrap();
    assert_eq!(saved.content, "separate Windows roots");
    assert_eq!(
        read_for_suite(&app_root, f.root(), "suite-memory")
            .unwrap()
            .content,
        saved.content
    );
}
#[cfg(unix)]
#[test]
fn missing_context_below_link_is_a_read_error_not_empty_memory() {
    let f = Fixture::new(None);
    let outside = f.root().join("outside");
    fs::create_dir(&outside).unwrap();
    fs::create_dir_all(crate::profile::data_directory(f.root())).unwrap();
    std::os::unix::fs::symlink(
        &outside,
        crate::profile::assistant_private_directory(&crate::profile::data_directory(f.root())),
    )
    .unwrap();
    assert!(read_for_suite(f.root(), f.root(), "suite-memory").is_err());
}

#[test]
fn absent_migration_is_durable_and_stale_summary_cannot_revive_it() {
    let f = Fixture::new(None);
    let first = f.read();
    assert!(!first.initialized);
    assert_eq!(first.revision, 0);
    let (revision, mut prefs) = canonical(f.root(), "suite-memory").unwrap();
    prefs["suiteLibrary"]["suites"][0]["aiPersona"]["memorySummary"] =
        json!("stale cannot resurrect");
    assert!(matches!(
        PreferencesStore::new(f.root()).commit(&CommitRequest {
            expected_revision: revision,
            operation_id: "stale-after-absence",
            mutation: PreferencesMutationIdentity {
                kind: "suite-field".into(),
                target_suite_id: Some("suite-memory".into()),
                fingerprint: "stale-absence".into()
            },
            next_preferences: &prefs
        }),
        CommitOutcome::Committed { .. }
    ));
    let reread = f.read();
    assert!(!reread.initialized);
    assert_eq!(reread.content, "");
    assert_eq!(reread.revision, 0);
    assert!(legacy(
        &canonical(f.root(), "suite-memory").unwrap().1,
        "suite-memory"
    )
    .is_none());
    fs::write(f.dir().join(ABSENT), b"invalid").unwrap();
    assert!(read_for_suite(f.root(), f.root(), "suite-memory").is_err());
}
