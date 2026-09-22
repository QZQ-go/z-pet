use super::store::{
    CommitOutcome, CommitRequest, InitializeOutcome, InitializeRequest, LegacyCandidateInput,
    LoadStatus, ManualImportOutcome, PreferencesLimits, PreferencesMutationIdentity,
    PreferencesStore,
};
use super::imports::{ImportReconciliationResult, ImportTransaction, ImportTransactionStage, ImportTransactionStore};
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

fn initialize_absent(store: &PreferencesStore) -> u64 {
    let request = InitializeRequest {
        candidate: LegacyCandidateInput::Absent,
        install_preferences: &valid_preferences(),
    };

    match store.initialize(&request) {
        InitializeOutcome::Ready { revision } => revision,
        other => panic!("expected ready initialization, got {other:?}"),
    }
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
    assert!(!root.path().join("state/preferences.json").exists());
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

    assert_eq!(initialize_absent(&store), 0);
    assert_eq!(commit_ok(&store, 0, "op-1"), 1);

    // 模拟重启：新 store 实例读同一 root。
    let reopened = PreferencesStore::new(root.path());
    match reopened.load() {
        LoadStatus::Ready { revision, preferences } => {
            assert_eq!(revision, 1);
            assert_eq!(preferences["suiteLibrary"]["activeSuiteId"], "default-suite");
        }
        other => panic!("expected ready load, got {other:?}"),
    }
}

#[test]
fn concurrent_commits_on_same_revision_allow_exactly_one_winner() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_absent(&store);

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

    let outcomes = [first.join().expect("thread-a"), second.join().expect("thread-b")];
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
    initialize_absent(&store);

    let preferences = valid_preferences();
    let request = commit_request(0, "op-1", "fp-1", &preferences);

    assert!(matches!(store.commit(&request), CommitOutcome::Committed { .. }));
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
    initialize_absent(&store);

    let preferences = valid_preferences();
    let first = commit_request(0, "op-1", "fp-1", &preferences);
    assert!(matches!(store.commit(&first), CommitOutcome::Committed { .. }));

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
    initialize_absent(&store);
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
    initialize_absent(&store);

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
fn initialize_from_present_candidate_archives_hash_and_marker() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    let raw = legacy_raw_with_suites(3);

    let request = InitializeRequest {
        candidate: LegacyCandidateInput::Present {
            raw: &raw,
            source_category: "tauri-dev-origin",
        },
        install_preferences: &valid_preferences(),
    };

    match store.initialize(&request) {
        InitializeOutcome::Ready { revision } => assert_eq!(revision, 0),
        other => panic!("expected ready, got {other:?}"),
    }

    // canonical 已存在时重复初始化幂等，且候选不重复留档。
    match store.initialize(&request) {
        InitializeOutcome::Ready { revision } => assert_eq!(revision, 0),
        other => panic!("expected idempotent ready, got {other:?}"),
    }

    let summaries = store.list_legacy_candidates();
    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0].parse_status, "parsed");
    assert_eq!(summaries[0].suite_count, Some(3));
    assert_eq!(summaries[0].source_category, "tauri-dev-origin");
    assert!(summaries[0].content_hash.len() >= 16);
}

#[test]
fn needs_selection_when_conflicting_candidates_are_registered() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    let dev_raw = legacy_raw_with_suites(4);
    let dev_request = InitializeRequest {
        candidate: LegacyCandidateInput::Present {
            raw: &dev_raw,
            source_category: "tauri-dev-origin",
        },
        install_preferences: &valid_preferences(),
    };
    match store.initialize(&dev_request) {
        InitializeOutcome::Ready { revision } => assert_eq!(revision, 0),
        other => panic!("expected ready, got {other:?}"),
    }

    // canonical 已存在：新的不同候选只留档，canonical 不变。
    let packaged_raw = legacy_raw_with_suites(2);
    let packaged_request = InitializeRequest {
        candidate: LegacyCandidateInput::Present {
            raw: &packaged_raw,
            source_category: "tauri-packaged-origin",
        },
        install_preferences: &valid_preferences(),
    };
    match store.initialize(&packaged_request) {
        InitializeOutcome::Ready { revision } => assert_eq!(revision, 0),
        other => panic!("expected canonical-authoritative ready, got {other:?}"),
    }

    let summaries = store.list_legacy_candidates();
    assert_eq!(summaries.len(), 2);
}

#[test]
fn needs_selection_blocks_default_initialization_when_other_candidates_pending() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    // 事故现场：packaged origin 候选留档（此处以 unreadable 模拟不可直接采集的已知候选），
    // canonical 未建立；dev origin 采集结果为 absent。
    let unreadable_request = InitializeRequest {
        candidate: LegacyCandidateInput::Unreadable {
            source_category: "tauri-packaged-origin",
        },
        install_preferences: &valid_preferences(),
    };
    assert!(matches!(
        store.initialize(&unreadable_request),
        InitializeOutcome::InvalidLegacy { reason: "unreadable", .. }
    ));

    // 已登记候选（含不可用候选）阻塞 absent 默认初始化：needs-selection，不建 canonical。
    let absent_request = InitializeRequest {
        candidate: LegacyCandidateInput::Absent,
        install_preferences: &valid_preferences(),
    };
    match store.initialize(&absent_request) {
        InitializeOutcome::NeedsSelection { pending_candidates } => {
            assert_eq!(pending_candidates.len(), 1);
            assert_eq!(pending_candidates[0].parse_status, "unreadable");
        }
        other => panic!("expected needs-selection, got {other:?}"),
    }
    assert!(matches!(store.load(), LoadStatus::NotInitialized));

    // 显式恢复路径（选定候选或控制台入口）后续由 Wave 3 交付；
    // 此处验证 present + pending 冲突时仍是 needs-selection，不自动选择。
    let dev_raw = legacy_raw_with_suites(1);
    let dev_request = InitializeRequest {
        candidate: LegacyCandidateInput::Present {
            raw: &dev_raw,
            source_category: "tauri-dev-origin",
        },
        install_preferences: &valid_preferences(),
    };
    assert!(matches!(
        store.initialize(&dev_request),
        InitializeOutcome::NeedsSelection { .. }
    ));
}

#[test]
fn corrupt_canonical_reports_recovery_required_and_restore_invalidates_cas() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_absent(&store);
    commit_ok(&store, 0, "op-1");

    std::fs::write(root.path().join("state/preferences.json"), "{\"schemaVersion\":1,").expect("corrupt write");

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
    let state_dir = root.path().join("state");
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
    initialize_absent(&store);

    std::fs::write(root.path().join("state/preferences.json"), "not json").expect("corrupt");

    assert!(matches!(store.load(), LoadStatus::CorruptNoRecovery));
    assert!(matches!(
        store.restore_backup(),
        LoadStatus::CorruptNoRecovery
    ));
    // 不静默重置：canonical 原文仍在。
    assert!(root.path().join("state/preferences.json").exists());
}

#[test]
fn unknown_schema_is_reported_independently_and_never_restores_backup() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_absent(&store);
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
        root.path().join("state/preferences.json"),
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
fn symlinked_canonical_is_rejected() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_absent(&store);
    commit_ok(&store, 0, "op-1");

    let state_dir = root.path().join("state");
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
    initialize_absent(&store);
    commit_ok(&store, 0, "op-1");

    let state_dir = root.path().join("state");
    // 制造临时文件残留：不影响后续读取。
    std::fs::write(state_dir.join(".tmp-leftover"), "garbage").expect("leftover");

    // 收紧目录权限使新提交失败（无法创建临时文件）。
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&state_dir, std::fs::Permissions::from_mode(0o500)).expect("perm");
    }

    let preferences = valid_preferences();
    let outcome = store.commit(&commit_request(1, "op-2", "fp-1", &preferences));

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&state_dir, std::fs::Permissions::from_mode(0o700)).expect("restore perm");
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
    initialize_absent(&store);
    commit_ok(&store, 0, "op-1");

    let state_dir = root.path().join("state");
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
    initialize_absent(&store);

    let mut revision = 0;
    for index in 0..6 {
        revision = commit_ok(&store, revision, &format!("op-{index}"));
    }

    let raw = std::fs::read_to_string(root.path().join("state/preferences.json")).expect("read");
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
fn oversized_and_invalid_legacy_candidates_do_not_initialize_canonical() {
    let root = tempfile::tempdir().expect("tempdir");
    let limits = PreferencesLimits {
        legacy_candidate_max_bytes: 32,
        ..PreferencesLimits::default()
    };
    let store = PreferencesStore::new(root.path()).with_limits(limits);

    let oversized_request = InitializeRequest {
        candidate: LegacyCandidateInput::Present {
            raw: &legacy_raw_with_suites(5),
            source_category: "tauri-dev-origin",
        },
        install_preferences: &valid_preferences(),
    };
    assert!(matches!(
        store.initialize(&oversized_request),
        InitializeOutcome::InvalidLegacy { reason: "oversized", .. }
    ));

    let invalid_request = InitializeRequest {
        candidate: LegacyCandidateInput::Present {
            raw: "{\"petScale\":",
            source_category: "tauri-dev-origin",
        },
        install_preferences: &valid_preferences(),
    };
    assert!(matches!(
        store.initialize(&invalid_request),
        InitializeOutcome::InvalidLegacy { reason: "invalid-json", .. }
    ));

    assert!(matches!(store.load(), LoadStatus::NotInitialized));

    let summaries = store.list_legacy_candidates();
    assert_eq!(summaries.len(), 2);
    assert!(summaries
        .iter()
        .any(|summary| summary.parse_status == "oversized"));
    assert!(summaries
        .iter()
        .any(|summary| summary.parse_status == "invalid-json"));
}

#[test]
fn selected_candidate_initializes_canonical() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());

    // 登记 packaged origin 候选。
    let packaged_raw = legacy_raw_with_suites(2);
    let packaged_request = InitializeRequest {
        candidate: LegacyCandidateInput::Present {
            raw: &packaged_raw,
            source_category: "tauri-packaged-origin",
        },
        install_preferences: &valid_preferences(),
    };
    assert!(matches!(
        store.initialize(&packaged_request),
        InitializeOutcome::Ready { .. }
    ));
    // 模拟 canonical 被清除的事故现场：删除 canonical 但保留留档。
    std::fs::remove_file(root.path().join("state/preferences.json")).expect("remove canonical");

    let summaries = store.list_legacy_candidates();
    let selected_id = summaries[0].candidate_id.clone();

    let selected_request = InitializeRequest {
        candidate: LegacyCandidateInput::Selected {
            candidate_id: &selected_id,
        },
        install_preferences: &valid_preferences(),
    };

    match store.initialize(&selected_request) {
        InitializeOutcome::Ready { revision } => assert_eq!(revision, 0),
        other => panic!("expected selected ready, got {other:?}"),
    }

    let reopened = PreferencesStore::new(root.path());
    assert!(matches!(reopened.load(), LoadStatus::Ready { .. }));

    // canonical 再次缺失时，未知候选 ID 才会被评估并拒绝。
    std::fs::remove_file(root.path().join("state/preferences.json")).expect("remove canonical 2");
    let unknown_request = InitializeRequest {
        candidate: LegacyCandidateInput::Selected {
            candidate_id: "missing",
        },
        install_preferences: &valid_preferences(),
    };
    assert!(matches!(
        reopened.initialize(&unknown_request),
        InitializeOutcome::InvalidLegacy {
            reason: "unknown-candidate",
            ..
        }
    ));
}

#[test]
fn revision_watermark_file_tracks_committed_revision() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_absent(&store);
    let revision = commit_ok(&store, 0, "op-1");

    let watermark = std::fs::read_to_string(root.path().join("state/preferences.revision-watermark"))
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
        ManualImportOutcome::InvalidRequest { reason: "empty-raw" }
    ));

    let oversized = "x".repeat(9 * 1024 * 1024);
    assert!(matches!(
        store.register_manual_import_candidate(&oversized, None),
        ManualImportOutcome::InvalidRequest { reason: "oversized" }
    ));

    // 超限候选只留档摘要（无正文）。
    let listed = store.list_legacy_candidates();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].parse_status, "oversized");
    assert_eq!(store.read_legacy_candidate_raw(&listed[0].candidate_id), None);
}

#[test]
fn manual_import_keeps_canonical_authoritative_and_feeds_needs_selection() {
    let root = tempfile::tempdir().expect("tempdir");
    let store = PreferencesStore::new(root.path());
    initialize_absent(&store);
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

    // canonical 缺失（新 profile）：manual-import 候选参与 needs-selection。
    let fresh_root = tempfile::tempdir().expect("tempdir 2");
    let fresh_store = PreferencesStore::new(fresh_root.path());
    assert!(matches!(
        fresh_store.register_manual_import_candidate(&raw, Some("old-origin")),
        ManualImportOutcome::Archived { .. }
    ));
    let request = InitializeRequest {
        candidate: LegacyCandidateInput::Absent,
        install_preferences: &valid_preferences(),
    };
    match fresh_store.initialize(&request) {
        InitializeOutcome::NeedsSelection { pending_candidates } => {
            assert_eq!(pending_candidates.len(), 1);
            assert_eq!(pending_candidates[0].source_category, "manual-import");
        }
        other => panic!("expected needs-selection, got {other:?}"),
    }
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
fn kill_after_assets_before_cas_is_cleaned_as_stale() {
    // 强杀窗口一：资产已安装、preferences CAS 前。
    let root = tempfile::tempdir().expect("tempdir");
    let preferences = PreferencesStore::new(root.path());
    initialize_absent(&preferences);
    let imports = ImportTransactionStore::new(root.path());

    begin_import(&imports, "txn-1", "op-imports-1");
    imports
        .mark_assets_installed("txn-1", vec!["user:imported/pkg-1/asset".to_string()])
        .expect("mark assets");

    let results = imports.reconcile();
    assert_eq!(results.len(), 1);
    match &results[0] {
        ImportReconciliationResult::StaleWithAssets { transaction_id, asset_ids } => {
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
    initialize_absent(&preferences);
    let imports = ImportTransactionStore::new(root.path());

    begin_import(&imports, "txn-2", "op-imports-2");
    imports
        .mark_assets_installed("txn-2", vec!["user:imported/pkg-1/asset".to_string()])
        .expect("mark assets");

    // CAS 已提交：envelope 回执包含 op-imports-2（journal 停在 assets-installed）。
    let updated = valid_preferences();
    let request = commit_request(0, "op-imports-2", "fp-2", &updated);
    assert!(matches!(preferences.commit(&request), CommitOutcome::Committed { .. }));

    let results = imports.reconcile();
    assert_eq!(results.len(), 1);
    match &results[0] {
        ImportReconciliationResult::Committed { transaction_id, operation_id } => {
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
    // 强杀窗口三：legacy 应用（initialize）后、journal 推进前。initialize 的
    // applied marker 与 canonical 原子保存；事务停在 preferences-committed。
    let root = tempfile::tempdir().expect("tempdir");
    let imports = ImportTransactionStore::new(root.path());

    begin_import(&imports, "txn-3", "initialize:legacy:hash");
    imports
        .mark_assets_installed("txn-3", vec![])
        .expect("mark assets");
    imports.mark_preferences_committed("txn-3").expect("mark committed");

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
    let raw = legacy_raw_with_suites(1);
    let request = InitializeRequest {
        candidate: LegacyCandidateInput::Present {
            raw: &raw,
            source_category: "tauri-dev-origin",
        },
        install_preferences: &valid_preferences(),
    };
    assert!(matches!(preferences.initialize(&request), InitializeOutcome::Ready { .. }));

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
    assert!(imports.begin(import_transaction("txn-overflow", "op-x")).is_err());
}
