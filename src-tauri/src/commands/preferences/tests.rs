use super::imports::{
    ImportReconciliationResult, ImportTransaction, ImportTransactionStage, ImportTransactionStore,
};
use super::store::{
    CanonicalEvidence, CommitOutcome, CommitRequest, InitializeDefaultOutcome,
    InitializeDefaultRequest, LoadStatus, ManualImportOutcome, PreferencesLimits,
    PreferencesMutationIdentity, PreferencesStore,
};
use serde_json::{json, Value};

fn valid_preferences() -> Value {
    json!({
        "petScale": 1,
        "dividerPercent": 50,
        "suiteLibrary": {
            "activeSuiteId": "default-suite",
            "suites": [
                { "id": "default-suite", "name": "小Z", "galleryItems": [] }
            ]
        }
    })
}

fn legacy_raw_with_suites(suite_count: usize) -> String {
    let suites: Vec<Value> = (0..suite_count)
        .map(|index| json!({ "id": format!("suite-{index}"), "name": format!("套组{index}"), "galleryItems": [] }))
        .collect();

    json!({
        "petScale": 1,
        "suiteLibrary": { "activeSuiteId": "suite-0", "suites": suites }
    })
    .to_string()
}

fn commit_request<'a>(
    revision: u64,
    operation_id: &'a str,
    fingerprint: &'a str,
    preferences: &'a Value,
) -> CommitRequest<'a> {
    CommitRequest {
        expected_revision: revision,
        operation_id,
        mutation: PreferencesMutationIdentity {
            kind: "app-field".to_string(),
            fingerprint: fingerprint.to_string(),
            target_suite_id: None,
        },
        next_preferences: preferences,
    }
}

fn initialize_default(store: &PreferencesStore) -> u64 {
    let request = InitializeDefaultRequest {
        install_preferences: &valid_preferences(),
    };

    match store.initialize_default(&request) {
        InitializeDefaultOutcome::Ready { revision } => revision,
        other => panic!("expected ready initialization, got {other:?}"),
    }
}

#[test]
fn webview_cannot_target_replace_remove_or_duplicate_the_bundled_pet() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    let current = valid_preferences();
    let mut targeted = commit_request(0, "edit", "edit", &current);
    targeted.mutation.target_suite_id = Some(" default-suite ".into());
    assert!(matches!(
        store.commit_from_webview(&targeted, |_, _| panic!()),
        CommitOutcome::InvalidRequest("suite-protected")
    ));
    let builtin = &current["suiteLibrary"]["suites"][0];
    for suites in [
        json!([]),
        json!([builtin, builtin]),
        json!([{"id":"default-suite", "name":"replacement"}]),
        json!([builtin, {"id":"user", "provenance":{"type":"builtin"}}]),
    ] {
        let mut next = valid_preferences();
        next["suiteLibrary"]["suites"] = suites;
        let request = commit_request(0, "replace", "replace", &next);
        assert!(matches!(
            store.commit_from_webview(&request, |_, _| panic!()),
            CommitOutcome::InvalidRequest("suite-protected")
        ));
    }
    assert!(
        matches!(store.load(), LoadStatus::Ready { revision: 0, preferences } if preferences == current)
    );
    let mut refreshed = current.clone();
    refreshed["suiteLibrary"]["suites"][0]["provenance"] = json!({"type":"builtin"});
    let mut request = commit_request(0, "refresh", "refresh", &refreshed);
    request.mutation.kind = "builtin-refresh".into();
    assert!(matches!(
        store.commit_from_webview(&request, |_, _| {}),
        CommitOutcome::Committed { revision: 1, .. }
    ));
}

#[test]
fn global_shortcut_commit_only_changes_its_app_preference() {
    use crate::platform::shortcuts::{ShortcutAction, SYSTEM_PRESENCE_SHORTCUT};

    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    assert_eq!(initialize_default(&store), 0);
    let result = super::commit_global_shortcut(&store, ShortcutAction::QuickInput, "Ctrl+Alt+I");
    assert_eq!(result, Ok(Some(1)));
    let LoadStatus::Ready {
        revision,
        preferences,
    } = PreferencesStore::new(root.path()).load()
    else {
        panic!("saved preferences should reload");
    };
    assert_eq!(revision, 1);
    let mut expected = valid_preferences();
    expected["globalShortcuts"] = json!({
        "quickInput": "Ctrl+Alt+I",
        "togglePet": SYSTEM_PRESENCE_SHORTCUT,
    });
    assert_eq!(preferences, expected);
    assert_eq!(
        super::commit_global_shortcut(&store, ShortcutAction::QuickInput, "Ctrl+Alt+I"),
        Ok(None)
    );
    assert_eq!(
        super::commit_global_shortcut(&store, ShortcutAction::TogglePet, "Alt+Control+I"),
        Err("shortcuts-conflict-with-each-other")
    );
    assert_eq!(super::store_revision(root.path()), Some(1));
}

#[test]
fn global_shortcut_commit_failure_preserves_previous_preferences() {
    use crate::platform::shortcuts::ShortcutAction;

    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    assert_eq!(initialize_default(&store), 0);
    std::fs::create_dir(root.path().join("suite-library/preferences.last-good.json")).unwrap();
    assert_eq!(
        super::commit_global_shortcut(&store, ShortcutAction::QuickInput, "Ctrl+Alt+I"),
        Err("shortcut-preferences-save-failed")
    );
    assert!(matches!(
        store.load(),
        LoadStatus::Ready { revision: 0, preferences } if preferences == valid_preferences()
    ));
}

fn commit_ok(store: &PreferencesStore, revision: u64, operation_id: &str) -> u64 {
    let preferences = valid_preferences();
    let request = commit_request(revision, operation_id, "fp-1", &preferences);

    match store.commit(&request) {
        CommitOutcome::Committed { revision, .. } => revision,
        other => panic!("expected committed, got {other:?}"),
    }
}

#[test]
fn load_reports_not_initialized_without_writing_defaults() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    assert!(matches!(store.load(), LoadStatus::NotInitialized));
    assert!(!root.path().join("suite-library/preferences.json").exists());
}

#[test]
fn commit_requires_initialization_first() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    let preferences = valid_preferences();

    let outcome = store.commit(&commit_request(0, "op-1", "fp-1", &preferences));

    assert!(matches!(
        outcome,
        CommitOutcome::InvalidRequest("not-initialized")
    ));
}

#[test]
fn initialize_creates_canonical_at_revision_zero_and_survives_restart() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    assert_eq!(initialize_default(&store), 0);
    assert_eq!(commit_ok(&store, 0, "op-1"), 1);

    // 模拟重启：新 store 实例读同一 root。
    let reopened = PreferencesStore::new(root.path());
    match reopened.load() {
        LoadStatus::Ready {
            revision,
            preferences,
        } => {
            assert_eq!(revision, 1);
            assert_eq!(
                preferences["suiteLibrary"]["activeSuiteId"],
                "default-suite"
            );
        }
        other => panic!("expected ready load, got {other:?}"),
    }
}

#[test]
fn concurrent_commits_on_same_revision_allow_exactly_one_winner() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);

    let store_dir = root.path().to_path_buf();
    let first_dir = store_dir.clone();
    let second_dir = store_dir.clone();
    let first = std::thread::spawn(move || {
        let store = PreferencesStore::new(&first_dir);
        let preferences = valid_preferences();
        store.commit(&commit_request(0, "thread-a", "fp-a", &preferences))
    });
    let second = std::thread::spawn(move || {
        let store = PreferencesStore::new(&second_dir);
        let preferences = valid_preferences();
        store.commit(&commit_request(0, "thread-b", "fp-b", &preferences))
    });

    let outcomes = [
        first.join().expect("thread-a"),
        second.join().expect("thread-b"),
    ];
    let committed = outcomes
        .iter()
        .filter(|outcome| matches!(outcome, CommitOutcome::Committed { .. }))
        .count();
    let conflicts = outcomes
        .iter()
        .filter(|outcome| matches!(outcome, CommitOutcome::RevisionConflict { .. }))
        .count();

    assert_eq!(committed, 1);
    assert_eq!(conflicts, 1);

    let reopened = PreferencesStore::new(&store_dir);
    match reopened.load() {
        LoadStatus::Ready { revision, .. } => assert_eq!(revision, 1),
        other => panic!("expected ready load, got {other:?}"),
    }
}

#[test]
fn duplicate_operation_id_returns_original_receipt_without_bumping_revision() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);

    let preferences = valid_preferences();
    let request = commit_request(0, "op-1", "fp-1", &preferences);

    assert!(matches!(
        store.commit(&request),
        CommitOutcome::Committed { .. }
    ));
    commit_ok(&store, 1, "op-2");

    match store.commit(&request) {
        CommitOutcome::AlreadyCommitted { receipt, revision } => {
            assert_eq!(receipt.operation_id, "op-1");
            assert_eq!(receipt.committed_revision, 1);
            assert_eq!(revision, 2);
        }
        other => panic!("expected already-committed, got {other:?}"),
    }
}

#[test]
fn operation_id_reuse_with_different_identity_is_rejected() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);

    let preferences = valid_preferences();
    let first = commit_request(0, "op-1", "fp-1", &preferences);
    assert!(matches!(
        store.commit(&first),
        CommitOutcome::Committed { .. }
    ));

    let mismatch = commit_request(0, "op-1", "fp-other", &preferences);
    assert!(matches!(
        store.commit(&mismatch),
        CommitOutcome::InvalidRequest("mutation-identity-mismatch")
    ));
}

#[test]
fn structurally_invalid_requests_are_rejected_with_reasons() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    let preferences = valid_preferences();

    let long_operation_id = "x".repeat(129);
    let cases: Vec<(&str, CommitRequest<'_>)> = vec![
        (
            "empty-operation-id",
            commit_request(0, "", "fp-1", &preferences),
        ),
        (
            "operation-id-too-long",
            commit_request(0, &long_operation_id, "fp-1", &preferences),
        ),
        (
            "reserved-operation-id",
            commit_request(0, "initialize:defaults", "fp-1", &preferences),
        ),
    ];

    for (expected_reason, request) in cases {
        match store.commit(&request) {
            CommitOutcome::InvalidRequest(reason) => assert_eq!(reason, expected_reason),
            other => panic!("expected invalid-request {expected_reason}, got {other:?}"),
        }
    }

    let mut invalid_mutation = commit_request(0, "op-x", "fp-1", &preferences);
    invalid_mutation.mutation.fingerprint = String::new();
    assert!(matches!(
        store.commit(&invalid_mutation),
        CommitOutcome::InvalidRequest("invalid-mutation-identity")
    ));

    let array_preferences = json!([]);
    assert!(matches!(
        store.commit(&commit_request(0, "op-y", "fp-1", &array_preferences)),
        CommitOutcome::InvalidRequest("invalid-preferences")
    ));
}

#[test]
fn payload_limit_is_enforced() {
    let root = tempfile::tempdir().expect("tempdir");
    let limits = PreferencesLimits {
        payload_max_bytes: 64,
        ..PreferencesLimits::default()
    };
    let store = PreferencesStore::new(root.path()).with_limits(limits);
    initialize_default(&store);

    let preferences = valid_preferences();
    match store.commit(&commit_request(0, "op-1", "fp-1", &preferences)) {
        CommitOutcome::PayloadTooLarge {
            byte_length,
            max_bytes,
        } => {
            assert_eq!(max_bytes, 64);
            assert!(byte_length > 64);
        }
        other => panic!("expected payload-too-large, got {other:?}"),
    }
}

#[test]
fn missing_preferences_file_does_not_rearm_first_meeting() {
    let root = tempfile::tempdir().unwrap();
    let store = PreferencesStore::new(root.path());
    let mut defaults = valid_preferences();
    defaults["firstMeetingPending"] = json!(true);
    let request = InitializeDefaultRequest {
        install_preferences: &defaults,
    };
    store.initialize_default(&request);
    assert!(matches!(store.load(), LoadStatus::Ready { preferences, .. }
        if preferences["firstMeetingPending"] == true));
    let dir = crate::profile::suite_library_directory(root.path());
    std::fs::remove_file(dir.join("preferences.json")).unwrap();
    store.initialize_default(&request);
    assert!(matches!(store.load(), LoadStatus::Ready { preferences, .. }
        if preferences.get("firstMeetingPending").is_none()));
}

#[test]
fn initialize_default_is_idempotent_when_canonical_exists() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    assert_eq!(initialize_default(&store), 0);

    // canonical 已存在时重复初始化幂等，不覆盖、不推进 revision。
    assert_eq!(initialize_default(&store), 0);
    assert!(matches!(
        store.load(),
        LoadStatus::Ready { revision: 0, .. }
    ));
}

#[test]
fn archived_candidates_do_not_block_default_initialization() {
    // ZP-2026-0070：legacy localStorage 不再自动采集，canonical 未建立时直接初始化
    // 默认值；已登记的 manual-import 候选只留档，不构成 needs-selection。
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    let raw = legacy_raw_with_suites(2);
    assert!(matches!(
        store.register_manual_import_candidate(&raw, Some("old-origin")),
        ManualImportOutcome::Archived { .. }
    ));

    assert_eq!(initialize_default(&store), 0);
    assert!(matches!(
        store.load(),
        LoadStatus::Ready { revision: 0, .. }
    ));
    assert_eq!(store.list_legacy_candidates().len(), 1);
}

#[test]
fn non_object_install_preferences_fails_without_writing_canonical() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    let request = InitializeDefaultRequest {
        install_preferences: &json!("not an object"),
    };
    assert!(matches!(
        store.initialize_default(&request),
        InitializeDefaultOutcome::StorageFailure
    ));
    assert!(matches!(store.load(), LoadStatus::NotInitialized));
}

#[test]
fn corrupt_canonical_reports_recovery_required_and_restore_invalidates_cas() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    commit_ok(&store, 0, "op-1");

    std::fs::write(
        root.path().join("suite-library/preferences.json"),
        "{\"schemaVersion\":1,",
    )
    .expect("corrupt write");

    assert!(matches!(store.load(), LoadStatus::RecoveryRequired));

    let preferences = valid_preferences();
    assert!(matches!(
        store.commit(&commit_request(1, "op-2", "fp-1", &preferences)),
        CommitOutcome::StorageFailure
    ));

    match store.restore_backup() {
        LoadStatus::Ready { revision, .. } => {
            // 高水位 + 1：旧会话的 revision 1 token 必须失效。
            assert_eq!(revision, 2);
        }
        other => panic!("expected restored ready, got {other:?}"),
    }

    // 损坏原文已留存。
    let state_dir = root.path().join("suite-library");
    let retention = std::fs::read_dir(&state_dir)
        .expect("state dir")
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with("preferences.corrupt-")
        })
        .count();
    assert_eq!(retention, 1);

    // 旧 expected revision 现在 conflict。
    match store.commit(&commit_request(1, "op-3", "fp-1", &preferences)) {
        CommitOutcome::RevisionConflict { current_revision } => assert_eq!(current_revision, 2),
        other => panic!("expected revision conflict, got {other:?}"),
    }
}

#[test]
fn both_corrupt_reports_corrupt_no_recovery_without_reset() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);

    std::fs::write(
        root.path().join("suite-library/preferences.json"),
        "not json",
    )
    .expect("corrupt");

    assert!(matches!(store.load(), LoadStatus::CorruptNoRecovery));
    assert!(matches!(
        store.restore_backup(),
        LoadStatus::CorruptNoRecovery
    ));
    // 不静默重置：canonical 原文仍在。
    assert!(root.path().join("suite-library/preferences.json").exists());
}

#[test]
fn unknown_schema_is_reported_independently_and_never_restores_backup() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    commit_ok(&store, 0, "op-1");

    let future = json!({
        "schemaVersion": 99,
        "revision": 0,
        "updatedAt": "2026-09-22T00:00:00Z",
        "preferences": {},
        "receipts": [],
        "migration": { "version": 1, "appliedCandidates": [] }
    });
    std::fs::write(
        root.path().join("suite-library/preferences.json"),
        serde_json::to_string(&future).expect("encode"),
    )
    .expect("write");

    assert!(matches!(
        store.load(),
        LoadStatus::UnsupportedSchema { schema_version: 99 }
    ));
    // 不允许用备份覆盖未知 schema。
    assert!(matches!(
        store.restore_backup(),
        LoadStatus::UnsupportedSchema { schema_version: 99 }
    ));
}

#[test]
#[cfg(unix)]
fn symlinked_canonical_is_rejected() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    commit_ok(&store, 0, "op-1");

    let state_dir = root.path().join("suite-library");
    let canonical = state_dir.join("preferences.json");
    let target = root.path().join("outside.json");
    std::fs::write(&target, "{}").expect("target");
    std::fs::remove_file(&canonical).expect("remove");
    std::os::unix::fs::symlink(&target, &canonical).expect("symlink");

    // symlink 视为损坏（不跟随），存在 last-good → recovery-required。
    assert!(matches!(store.load(), LoadStatus::RecoveryRequired));

    let preferences = valid_preferences();
    assert!(matches!(
        store.commit(&commit_request(0, "op-x", "fp-1", &preferences)),
        CommitOutcome::StorageFailure
    ));
    // 外部目标文件未被触碰。
    assert_eq!(std::fs::read_to_string(&target).expect("target"), "{}");
}

#[test]
fn commit_failure_leaves_canonical_unchanged_and_survives_temp_residue() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    commit_ok(&store, 0, "op-1");

    let state_dir = root.path().join("suite-library");
    // 制造临时文件残留：不影响后续读取。
    std::fs::write(state_dir.join(".tmp-leftover"), "garbage").expect("leftover");

    // 收紧目录权限使新提交失败（无法创建临时文件）。
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&state_dir, std::fs::Permissions::from_mode(0o500)).expect("perm");
    }
    // Windows 没有目录权限等价物：把 canonical 设为只读，让原子 rename 以
    // ACCESS_DENIED 失败（MoveFileEx 拒绝覆盖只读目标），同样落在写入步骤。
    #[cfg(windows)]
    {
        let canonical = state_dir.join("preferences.json");
        let mut permissions = std::fs::metadata(&canonical)
            .expect("canonical")
            .permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&canonical, permissions).expect("readonly canonical");
    }

    let preferences = valid_preferences();
    let outcome = store.commit(&commit_request(1, "op-2", "fp-1", &preferences));

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&state_dir, std::fs::Permissions::from_mode(0o700))
            .expect("restore perm");
    }
    #[cfg(windows)]
    {
        let canonical = state_dir.join("preferences.json");
        let mut permissions = std::fs::metadata(&canonical)
            .expect("canonical")
            .permissions();
        permissions.set_readonly(false);
        std::fs::set_permissions(&canonical, permissions).expect("restore canonical");
    }

    assert!(matches!(outcome, CommitOutcome::StorageFailure));

    let reopened = PreferencesStore::new(root.path());
    match reopened.load() {
        LoadStatus::Ready { revision, .. } => assert_eq!(revision, 1),
        other => panic!("expected ready load after failed commit, got {other:?}"),
    }
}

#[cfg(unix)]
#[test]
fn canonical_files_use_owner_only_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    commit_ok(&store, 0, "op-1");

    let state_dir = root.path().join("suite-library");
    let mode = |path: &std::path::Path| {
        std::fs::metadata(path)
            .expect("metadata")
            .permissions()
            .mode()
            & 0o777
    };

    assert_eq!(mode(&state_dir), 0o700);
    assert_eq!(mode(&state_dir.join("preferences.json")), 0o600);
    assert_eq!(mode(&state_dir.join("preferences.last-good.json")), 0o600);
}

#[test]
fn receipts_are_trimmed_to_retained_window() {
    let root = tempfile::tempdir().expect("tempdir");
    let limits = PreferencesLimits {
        receipts_retained: 4,
        ..PreferencesLimits::default()
    };
    let store = PreferencesStore::new(root.path()).with_limits(limits);
    initialize_default(&store);

    let mut revision = 0;
    for index in 0..6 {
        revision = commit_ok(&store, revision, &format!("op-{index}"));
    }

    let raw =
        std::fs::read_to_string(root.path().join("suite-library/preferences.json")).expect("read");
    let envelope: Value = serde_json::from_str(&raw).expect("parse");
    let receipts = envelope["receipts"].as_array().expect("receipts");

    assert_eq!(receipts.len(), 4);
    assert_eq!(receipts[0]["operationId"], "op-2");
    assert_eq!(receipts[3]["operationId"], "op-5");

    // 窗口外 operationId 的重试按新提交处理。
    let preferences = valid_preferences();
    match store.commit(&commit_request(revision, "op-0", "fp-1", &preferences)) {
        CommitOutcome::Committed { revision, .. } => assert_eq!(revision, 7),
        other => panic!("expected fresh commit, got {other:?}"),
    }
}

#[test]
fn oversized_manual_import_only_archives_summary() {
    let root = tempfile::tempdir().expect("tempdir");
    let limits = PreferencesLimits {
        legacy_candidate_max_bytes: 32,
        ..PreferencesLimits::default()
    };
    let store = PreferencesStore::new(root.path()).with_limits(limits);

    assert!(matches!(
        store.register_manual_import_candidate(&legacy_raw_with_suites(5), None),
        ManualImportOutcome::InvalidRequest {
            reason: "oversized"
        }
    ));

    assert!(matches!(store.load(), LoadStatus::NotInitialized));

    let summaries = store.list_legacy_candidates();
    assert_eq!(summaries.len(), 1);
    assert!(summaries
        .iter()
        .any(|summary| summary.parse_status == "oversized"));
}

#[test]
fn revision_watermark_file_tracks_committed_revision() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    let revision = commit_ok(&store, 0, "op-1");

    let watermark = std::fs::read_to_string(
        root.path()
            .join("suite-library/preferences.revision-watermark"),
    )
    .expect("watermark");
    assert_eq!(watermark.trim().parse::<u64>().expect("u64"), revision);
}

#[test]
fn manual_import_archives_candidate_without_initializing_canonical() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    let raw = legacy_raw_with_suites(3);

    let outcome = store.register_manual_import_candidate(&raw, Some("tauri-dev-origin"));

    let summary = match outcome {
        ManualImportOutcome::Archived { summary } => summary,
        other => panic!("expected archived, got {other:?}"),
    };
    assert_eq!(summary.source_category, "manual-import");
    // store 层按原样保留自报说明；命令层负责 trim。
    assert_eq!(summary.origin_note.as_deref(), Some("tauri-dev-origin"));
    assert_eq!(summary.parse_status, "parsed");
    assert_eq!(summary.suite_count, Some(3));

    // 只留档，不初始化 canonical。
    assert!(matches!(store.load(), LoadStatus::NotInitialized));
    let listed = store.list_legacy_candidates();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].candidate_id, summary.candidate_id);
    assert_eq!(
        store.read_legacy_candidate_raw(&summary.candidate_id),
        Some(raw)
    );
}

#[test]
fn manual_import_deduplicates_by_candidate_id() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    let raw = legacy_raw_with_suites(1);

    assert!(matches!(
        store.register_manual_import_candidate(&raw, None),
        ManualImportOutcome::Archived { .. }
    ));
    assert!(matches!(
        store.register_manual_import_candidate(&raw, None),
        ManualImportOutcome::AlreadyArchived { .. }
    ));
    assert_eq!(store.list_legacy_candidates().len(), 1);
}

#[test]
fn manual_import_rejects_empty_and_oversized_raw() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    assert!(matches!(
        store.register_manual_import_candidate("   ", None),
        ManualImportOutcome::InvalidRequest {
            reason: "empty-raw"
        }
    ));

    let oversized = "x".repeat(9 * 1024 * 1024);
    assert!(matches!(
        store.register_manual_import_candidate(&oversized, None),
        ManualImportOutcome::InvalidRequest {
            reason: "oversized"
        }
    ));

    // 超限候选只留档摘要（无正文）。
    let listed = store.list_legacy_candidates();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].parse_status, "oversized");
    assert_eq!(
        store.read_legacy_candidate_raw(&listed[0].candidate_id),
        None
    );
}

#[test]
fn manual_import_keeps_canonical_authoritative() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_default(&store);
    let canonical_revision = match store.load() {
        LoadStatus::Ready { revision, .. } => revision,
        other => panic!("expected ready load, got {other:?}"),
    };

    // canonical 已存在：manual-import 只留档，不覆盖、不替换。
    let raw = legacy_raw_with_suites(2);
    assert!(matches!(
        store.register_manual_import_candidate(&raw, None),
        ManualImportOutcome::Archived { .. }
    ));
    assert!(matches!(
        store.load(),
        LoadStatus::Ready { revision, .. } if revision == canonical_revision
    ));
}

#[test]
fn manual_import_respects_archive_capacity() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path()).with_limits(PreferencesLimits {
        legacy_candidates_archived_max: 1,
        ..Default::default()
    });

    assert!(matches!(
        store.register_manual_import_candidate(&legacy_raw_with_suites(1), None),
        ManualImportOutcome::Archived { .. }
    ));
    assert!(matches!(
        store.register_manual_import_candidate(&legacy_raw_with_suites(2), None),
        ManualImportOutcome::StorageFailure
    ));
}

// ---------------------------------------------------------------------------
// imports 事务 journal：三个强杀窗口的 reconciliation。
// ---------------------------------------------------------------------------

fn import_transaction(id: &str, operation_id: &str) -> ImportTransaction {
    ImportTransaction {
        transaction_id: id.to_string(),
        operation_id: operation_id.to_string(),
        kind: "backup-restore".to_string(),
        package_ids: vec!["pkg-1".to_string()],
        asset_ids: Vec::new(),
        memory_entries: Vec::new(),
        stage: ImportTransactionStage::Prepared,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn begin_import(
    imports: &ImportTransactionStore,
    id: &str,
    operation_id: &str,
) -> ImportTransaction {
    imports
        .begin(import_transaction(id, operation_id))
        .expect("begin import transaction")
}

#[test]
fn imports_journal_survives_restart_and_reconciles_empty() {
    let root = tempfile::tempdir().expect("tempdir");
    let imports = ImportTransactionStore::new(root.path());
    assert!(imports.reconcile().is_empty());

    // 无事务时 journal 目录不存在也不报错；重启后仍为空。
    let reopened = ImportTransactionStore::new(root.path());
    assert!(reopened.reconcile().is_empty());
}

#[test]
fn import_reconciliation_results_serialize_with_camel_case_fields() {
    // TS 域层 `ImportReconciliationOutcome` 契约要求字段 camelCase；
    // snake_case 会让 bootstrap reconciliation 处理抛 TypeError 并把
    // preferences mount 整体拖挂（表现为 storage-failure）。
    let stale = ImportReconciliationResult::StaleWithAssets {
        transaction_id: "txn-1".to_string(),
        asset_ids: vec!["user:imported/pkg-1/asset".to_string()],
    };
    let raw = serde_json::to_value(&stale).expect("serialize stale outcome");
    assert_eq!(
        raw,
        serde_json::json!({
            "outcome": "stale-with-assets",
            "transactionId": "txn-1",
            "assetIds": ["user:imported/pkg-1/asset"],
        })
    );

    let committed = ImportReconciliationResult::Committed {
        transaction_id: "txn-2".to_string(),
        operation_id: "op-2".to_string(),
    };
    assert_eq!(
        serde_json::to_value(&committed).expect("serialize committed outcome"),
        serde_json::json!({
            "outcome": "committed",
            "transactionId": "txn-2",
            "operationId": "op-2",
        })
    );

    let recovery = ImportReconciliationResult::RecoveryRequired {
        transaction_id: "txn-3".to_string(),
        reason: "assets-referenced-without-commit".to_string(),
    };
    assert_eq!(
        serde_json::to_value(&recovery).expect("serialize recovery outcome"),
        serde_json::json!({
            "outcome": "recovery-required",
            "transactionId": "txn-3",
            "reason": "assets-referenced-without-commit",
        })
    );
}

#[test]
fn kill_after_assets_before_cas_is_cleaned_as_stale() {
    // 强杀窗口一：资产已安装、preferences CAS 前。
    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());
    initialize_default(&preferences);
    let imports = ImportTransactionStore::new(root.path());

    begin_import(&imports, "txn-1", "op-imports-1");
    imports
        .mark_assets_installed("txn-1", vec!["user:imported/pkg-1/asset".to_string()])
        .expect("mark assets");

    let results = imports.reconcile();
    assert_eq!(results.len(), 1);
    match &results[0] {
        ImportReconciliationResult::StaleWithAssets {
            transaction_id,
            asset_ids,
        } => {
            assert_eq!(transaction_id, "txn-1");
            assert_eq!(asset_ids, &["user:imported/pkg-1/asset".to_string()]);
        }
        other => panic!("expected stale-with-assets, got {other:?}"),
    }
    // 调用方确认清理后 finish 删除 journal 条目。
    imports.finish("txn-1").expect("finish");
    assert!(imports.reconcile().is_empty());
}

#[test]
fn kill_after_cas_before_notify_is_committed_via_operation_receipt() {
    // 强杀窗口二：CAS 已落盘、mark_preferences_committed / 通知前。
    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());
    initialize_default(&preferences);
    let imports = ImportTransactionStore::new(root.path());

    begin_import(&imports, "txn-2", "op-imports-2");
    imports
        .mark_assets_installed("txn-2", vec!["user:imported/pkg-1/asset".to_string()])
        .expect("mark assets");

    // CAS 已提交：envelope 回执包含 op-imports-2（journal 停在 assets-installed）。
    let updated = valid_preferences();
    let request = commit_request(0, "op-imports-2", "fp-2", &updated);
    assert!(matches!(
        preferences.commit(&request),
        CommitOutcome::Committed { .. }
    ));

    let results = imports.reconcile();
    assert_eq!(results.len(), 1);
    match &results[0] {
        ImportReconciliationResult::Committed {
            transaction_id,
            operation_id,
        } => {
            assert_eq!(transaction_id, "txn-2");
            assert_eq!(operation_id, "op-imports-2");
        }
        other => panic!("expected committed, got {other:?}"),
    }
    // 资产不在清理清单中：保留。
    imports.finish("txn-2").expect("finish");
}

#[test]
fn kill_after_legacy_apply_before_journal_is_committed_by_stage() {
    // 强杀窗口三：初始化提交（initialize）后、journal 推进前。initialize 的 receipt
    // 与 canonical 原子保存；事务停在 preferences-committed。
    let root = tempfile::tempdir().expect("tempdir");
    let imports = ImportTransactionStore::new(root.path());

    begin_import(&imports, "txn-3", "initialize:defaults");
    imports
        .mark_assets_installed("txn-3", vec![])
        .expect("mark assets");
    imports
        .mark_preferences_committed("txn-3")
        .expect("mark committed");

    let results = imports.reconcile();
    match &results[0] {
        ImportReconciliationResult::Committed { transaction_id, .. } => {
            assert_eq!(transaction_id, "txn-3");
        }
        other => panic!("expected committed, got {other:?}"),
    }
}

#[test]
fn referenced_assets_without_commit_are_recovery_required() {
    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());
    initialize_default(&preferences);

    let imports = ImportTransactionStore::new(root.path());
    begin_import(&imports, "txn-4", "op-imports-4");
    // canonical 引用了同 id 字符串（default-suite）但 envelope 没有该 operationId 回执。
    imports
        .mark_assets_installed("txn-4", vec!["default-suite".to_string()])
        .expect("mark assets");

    let results = imports.reconcile();
    match &results[0] {
        ImportReconciliationResult::RecoveryRequired { reason, .. } => {
            assert_eq!(reason, "assets-referenced-without-commit");
        }
        other => panic!("expected recovery-required, got {other:?}"),
    }
    // 保留现场：journal 条目仍在。
    assert!(imports.find("txn-4").is_some());
}

// ---------------------------------------------------------------------------
// ZP-2026-0151 N2：恢复期「引用未知」不得被当作「无引用」。
// canonical 损坏 / 读取失败 / 不支持 schema / 缺失但仍有恢复材料时，
// reconcile 不得给出可删除分类；恢复完成后基于可读状态重新判断。
// ---------------------------------------------------------------------------

fn preferences_referencing_import_asset() -> Value {
    json!({
        "petScale": 1,
        "dividerPercent": 50,
        "suiteLibrary": {
            "activeSuiteId": "imported-suite",
            "suites": [
                {
                    "id": "imported-suite",
                    "name": "导入套组",
                    "galleryItems": [
                        { "id": "user:imported/pkg-1/asset", "assetId": "user:imported/pkg-1/asset" }
                    ]
                }
            ]
        }
    })
}

#[test]
fn reconcile_keeps_scene_when_canonical_corrupt_but_last_good_holds_the_import() {
    // 审查 N2 原始复现：assets-installed journal 保留、canonical 损坏、
    // last-good 仍引用该素材。修复前 reconcile 落入 StaleWithAssets，
    // 启动清理会删掉恢复后仍需要的 index / bytes。
    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());
    initialize_default(&preferences);

    let imports = ImportTransactionStore::new(root.path());
    begin_import(&imports, "txn-n2", "op-imports-n2");
    imports
        .mark_assets_installed("txn-n2", vec!["user:imported/pkg-1/asset".to_string()])
        .expect("mark assets");

    // 先提交导入（envelope 含素材引用与回执），再提交一次使 last-good 也含引用。
    let with_asset = preferences_referencing_import_asset();
    match preferences.commit(&commit_request(
        0,
        "op-imports-n2",
        "fp-import",
        &with_asset,
    )) {
        CommitOutcome::Committed { revision, .. } => assert_eq!(revision, 1),
        other => panic!("expected committed import, got {other:?}"),
    }
    commit_ok(&preferences, 1, "op-after-import");

    // 损坏 canonical：load 报需恢复（last-good 可读）。
    std::fs::write(
        root.path().join("suite-library/preferences.json"),
        "{\"schemaVersion\":1,",
    )
    .expect("corrupt canonical");
    assert!(matches!(preferences.load(), LoadStatus::RecoveryRequired));

    // 引用/回执状态未知：保留现场，不得进入可删除分类。
    let results = imports.reconcile();
    assert_eq!(results.len(), 1);
    match &results[0] {
        ImportReconciliationResult::RecoveryRequired {
            reason,
            transaction_id,
        } => {
            assert_eq!(transaction_id, "txn-n2");
            assert_eq!(reason, "canonical-unreadable");
        }
        other => panic!("expected recovery-required, got {other:?}"),
    }
    assert!(imports.find("txn-n2").is_some());

    // 恢复 last-good：原套组的素材引用仍能解析（envelope 原样保留），
    // 且恢复后的回执让同一事务闭环为 Committed 而不是清理。
    match preferences.restore_backup() {
        LoadStatus::Ready {
            revision,
            preferences: restored,
        } => {
            assert_eq!(revision, 3);
            let raw = serde_json::to_string(&restored).expect("encode restored");
            assert!(raw.contains("user:imported/pkg-1/asset"));
        }
        other => panic!("expected restored ready, got {other:?}"),
    }
    match &imports.reconcile()[0] {
        ImportReconciliationResult::Committed {
            operation_id,
            transaction_id,
        } => {
            assert_eq!(transaction_id, "txn-n2");
            assert_eq!(operation_id, "op-imports-n2");
        }
        other => panic!("expected committed after restore, got {other:?}"),
    }
}

#[test]
fn reconcile_keeps_scene_when_canonical_has_unsupported_schema() {
    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());
    initialize_default(&preferences);

    let imports = ImportTransactionStore::new(root.path());
    begin_import(&imports, "txn-schema", "op-imports-schema");
    imports
        .mark_assets_installed("txn-schema", vec!["user:imported/pkg-1/asset".to_string()])
        .expect("mark assets");

    let future = json!({
        "schemaVersion": 99,
        "revision": 0,
        "updatedAt": "2026-10-24T00:00:00Z",
        "preferences": {},
        "receipts": [],
        "migration": { "version": 1, "appliedCandidates": [] }
    });
    std::fs::write(
        root.path().join("suite-library/preferences.json"),
        serde_json::to_string(&future).expect("encode"),
    )
    .expect("write future canonical");

    assert!(matches!(
        preferences.load(),
        LoadStatus::UnsupportedSchema { schema_version: 99 }
    ));

    // 不支持 schema 同样是未知状态：不得清理（也不得用 last-good 覆盖）。
    let results = imports.reconcile();
    assert_eq!(results.len(), 1);
    match &results[0] {
        ImportReconciliationResult::RecoveryRequired { reason, .. } => {
            assert_eq!(reason, "canonical-unreadable");
        }
        other => panic!("expected recovery-required, got {other:?}"),
    }
    assert!(imports.find("txn-schema").is_some());
}

#[test]
fn reconcile_keeps_scene_when_canonical_missing_but_recovery_material_remains() {
    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());
    initialize_default(&preferences);

    let imports = ImportTransactionStore::new(root.path());
    begin_import(&imports, "txn-missing", "op-imports-missing");
    imports
        .mark_assets_installed("txn-missing", vec!["user:imported/pkg-1/asset".to_string()])
        .expect("mark assets");
    // stage 证据不受 canonical 影响：已推到 preferences-committed 的事务
    // 即使 canonical 缺失也应闭环为 Committed。
    begin_import(&imports, "txn-committed", "op-imports-committed");
    imports
        .mark_assets_installed("txn-committed", vec![])
        .expect("mark assets");
    imports
        .mark_preferences_committed("txn-committed")
        .expect("mark committed");

    commit_ok(&preferences, 0, "op-1");
    std::fs::remove_file(root.path().join("suite-library/preferences.json"))
        .expect("remove canonical");

    let results = imports.reconcile();
    assert_eq!(results.len(), 2);
    for result in &results {
        match result {
            ImportReconciliationResult::RecoveryRequired {
                reason,
                transaction_id,
            } => {
                assert_eq!(transaction_id, "txn-missing");
                assert_eq!(reason, "canonical-unreadable");
            }
            ImportReconciliationResult::Committed { transaction_id, .. } => {
                assert_eq!(transaction_id, "txn-committed");
            }
            other => panic!("unexpected outcome {other:?}"),
        }
    }
    assert!(imports.find("txn-missing").is_some());
}

#[test]
#[cfg(unix)]
fn reconcile_keeps_scene_when_canonical_read_fails() {
    use std::os::unix::fs::PermissionsExt;

    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());
    initialize_default(&preferences);
    commit_ok(&preferences, 0, "op-1");

    let imports = ImportTransactionStore::new(root.path());
    begin_import(&imports, "txn-io", "op-imports-io");
    imports
        .mark_assets_installed("txn-io", vec!["user:imported/pkg-1/asset".to_string()])
        .expect("mark assets");

    // canonical 读取失败（权限）：读取失败不得解释为“未提交且无引用”。
    let canonical = root.path().join("suite-library/preferences.json");
    std::fs::set_permissions(&canonical, std::fs::Permissions::from_mode(0o000))
        .expect("deny read");

    let load_status = preferences.load();
    let results = imports.reconcile();

    std::fs::set_permissions(&canonical, std::fs::Permissions::from_mode(0o600))
        .expect("restore perm");

    assert!(matches!(load_status, LoadStatus::RecoveryRequired));
    assert_eq!(results.len(), 1);
    match &results[0] {
        ImportReconciliationResult::RecoveryRequired { reason, .. } => {
            assert_eq!(reason, "canonical-unreadable");
        }
        other => panic!("expected recovery-required, got {other:?}"),
    }
    assert!(imports.find("txn-io").is_some());
}

#[test]
fn reconcile_evidence_checks_distinguish_confirmed_absent_and_unknown() {
    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());

    // canonical 未建立且无任何恢复材料：可作确定性否定（正常 stale 清理的依据）。
    assert_eq!(
        preferences.has_committed_operation("op-imports-n2"),
        CanonicalEvidence::Absent
    );
    assert_eq!(
        preferences.canonical_references_asset("user:imported/pkg-1/asset"),
        CanonicalEvidence::Absent
    );

    initialize_default(&preferences);
    let with_asset = preferences_referencing_import_asset();
    match preferences.commit(&commit_request(
        0,
        "op-imports-n2",
        "fp-import",
        &with_asset,
    )) {
        CommitOutcome::Committed { .. } => {}
        other => panic!("expected committed import, got {other:?}"),
    }

    // canonical 可读：回执与引用都给出确定结论。
    assert_eq!(
        preferences.has_committed_operation("op-imports-n2"),
        CanonicalEvidence::Confirmed
    );
    assert_eq!(
        preferences.has_committed_operation("op-other"),
        CanonicalEvidence::Absent
    );
    assert_eq!(
        preferences.canonical_references_asset("user:imported/pkg-1/asset"),
        CanonicalEvidence::Confirmed
    );
    assert_eq!(
        preferences.canonical_references_asset("user:imported/pkg-9/none"),
        CanonicalEvidence::Absent
    );

    // canonical 损坏：一律 Unknown，不得当作否定。
    std::fs::write(
        root.path().join("suite-library/preferences.json"),
        "{\"schemaVersion\":1,",
    )
    .expect("corrupt canonical");
    assert_eq!(
        preferences.has_committed_operation("op-imports-n2"),
        CanonicalEvidence::Unknown
    );
    assert_eq!(
        preferences.canonical_references_asset("user:imported/pkg-1/asset"),
        CanonicalEvidence::Unknown
    );

    // canonical 缺失但 last-good 仍在：恢复材料可能取回引用与回执，仍为 Unknown。
    std::fs::remove_file(root.path().join("suite-library/preferences.json"))
        .expect("remove canonical");
    assert_eq!(
        preferences.has_committed_operation("op-imports-n2"),
        CanonicalEvidence::Unknown
    );
    assert_eq!(
        preferences.canonical_references_asset("user:imported/pkg-1/asset"),
        CanonicalEvidence::Unknown
    );

    // 连 last-good 也移除后：没有任何已提交状态存在过，恢复为确定否定。
    std::fs::remove_file(root.path().join("suite-library/preferences.last-good.json"))
        .expect("remove last-good");
    assert_eq!(
        preferences.has_committed_operation("op-imports-n2"),
        CanonicalEvidence::Absent
    );
    assert_eq!(
        preferences.canonical_references_asset("user:imported/pkg-1/asset"),
        CanonicalEvidence::Absent
    );
}

#[test]
fn imports_journal_rejects_unsafe_transaction_ids_and_enforces_capacity() {
    let root = tempfile::tempdir().expect("tempdir");
    let imports = ImportTransactionStore::new(root.path());

    assert!(imports
        .begin(import_transaction("../escaped", "op-x"))
        .is_err());
    assert!(imports.begin(import_transaction("", "op-x")).is_err());

    for index in 0..64 {
        begin_import(&imports, &format!("txn-{index}"), &format!("op-{index}"));
    }
    assert!(imports
        .begin(import_transaction("txn-overflow", "op-x"))
        .is_err());
}

#[test]
fn commit_authorization_covers_editing_windows_and_rejects_read_only_windows() {
    // 写入窗口必须显式登记：聊天窗口保存套组级 chatStage 依赖 pet-chat 可提交。
    for label in ["main", "pet-console", "pet-gallery-preview", "pet-chat"] {
        assert!(
            super::authorize_commit(label).is_ok(),
            "{label} should be allowed to commit preferences"
        );
    }

    // 只读消费窗口与未知窗口不得提交。
    for label in [
        "pet-story",
        "pet-lab",
        "pet-resize-editor",
        "pet-assistant-space",
        "unknown-window",
    ] {
        assert!(
            super::authorize_commit(label).is_err(),
            "{label} should not be allowed to commit preferences"
        );
    }
}

#[test]
fn quick_input_can_load_preferences_but_cannot_commit_them() {
    assert!(super::authorize_load("pet-quick-input").is_ok());
    assert!(super::authorize_commit("pet-quick-input").is_err());
}
