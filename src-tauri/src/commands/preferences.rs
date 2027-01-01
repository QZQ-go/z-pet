use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Instant;
use tauri::{AppHandle, Emitter, WebviewWindow};

use super::diagnostics;

pub(crate) mod imports;
mod space_preservation;
mod store;
#[cfg(test)]
mod tests;

pub(crate) use store::{
    CommitOutcome, CommitRequest, InitializeDefaultOutcome, InitializeDefaultRequest, LoadStatus,
    ManualImportOutcome, PreferencesMutationIdentity, PreferencesStore,
    PREFERENCES_EVENT_REVISION_CHANGED,
};

/// 允许 load / 订阅（bootstrap 挂载）的窗口：所有正式 preferences 消费窗口。
const PREFERENCES_READ_WINDOW_LABELS: &[&str] = &[
    "main",
    "pet-console",
    "pet-chat",
    "pet-quick-input",
    "pet-story",
    "pet-gallery-preview",
    "pet-lab",
    "pet-resize-editor",
    "pet-assistant-space",
];

/// 允许 commit 的编辑窗口：主窗口 resize 保存、控制台/动作编辑/Lab（复用 pet-console）、
/// 图库预览命名保存，以及聊天窗口保存套组级 chatStage（ZP-2026-0075）。
const PREFERENCES_COMMIT_WINDOW_LABELS: &[&str] =
    &["main", "pet-console", "pet-gallery-preview", "pet-chat"];

/// 候选列表 / 恢复入口只属于控制台。
const PREFERENCES_CONSOLE_WINDOW_LABEL: &str = "pet-console";

fn authorize_load(label: &str) -> Result<(), String> {
    if PREFERENCES_READ_WINDOW_LABELS.contains(&label) {
        Ok(())
    } else {
        Err("preferences-window-not-allowed".to_string())
    }
}

fn authorize_commit(label: &str) -> Result<(), String> {
    if PREFERENCES_COMMIT_WINDOW_LABELS.contains(&label) {
        Ok(())
    } else {
        Err("preferences-window-not-allowed".to_string())
    }
}

fn authorize_console(label: &str) -> Result<(), String> {
    if label == PREFERENCES_CONSOLE_WINDOW_LABEL {
        Ok(())
    } else {
        Err("preferences-window-not-allowed".to_string())
    }
}

// ---- Assistant app-tool read projections (ZP-2026-0073) ----
// Read-only views over the canonical store for the native app-tool broker.
// They never widen window authorization: only the broker calls them.

pub(crate) fn store_revision(app_data_root: &std::path::Path) -> Option<u64> {
    match PreferencesStore::new(app_data_root).load() {
        LoadStatus::Ready { revision, .. } => Some(revision),
        _ => None,
    }
}

fn suite_entry(
    suite: &Value,
    active_suite_id: &str,
    recovery_suite: Option<&Value>,
    recovery_corrupt: bool,
) -> Value {
    let id = suite["id"].as_str().unwrap_or_default();
    let asset_count = suite["appearanceSources"]
        .as_object()
        .map(|sources| {
            sources
                .values()
                .filter(|value| value.as_str().is_some_and(|source| !source.is_empty()))
                .count()
        })
        .unwrap_or(0);
    let builtin = id == crate::BUILTIN_PET_SUITE_ID;
    let source = if builtin {
        "builtin"
    } else if suite["provenance"]["type"] == "imported" || suite["importedAt"].is_string() {
        "imported"
    } else {
        "user"
    };
    let recovery = recovery_suite.filter(|suite| !builtin && suite.is_object());
    json!({
        "suiteId": id,
        "name": suite["name"].as_str().unwrap_or(id),
        "active": id == active_suite_id,
        "source": source,
        "assetCount": asset_count,
        "recoveryState": if recovery.is_some() { "available" } else if !builtin && recovery_corrupt { "corrupt" } else { "none" },
        "recoveryVersion": recovery.map(|suite| json!({
            "name": suite["name"].as_str().unwrap_or("Recovered suite"),
            "version": suite["packageMetadata"]["version"].as_str(),
        })),
    })
}

pub(crate) fn suite_library(app_data_root: &std::path::Path) -> Option<Value> {
    let preferences = match PreferencesStore::new(app_data_root).load() {
        LoadStatus::Ready { preferences, .. } => preferences,
        _ => return None,
    };
    let library = &preferences["suiteLibrary"];
    let active_suite_id = library["activeSuiteId"].as_str().unwrap_or_default();
    let recovery_slots = preferences["suiteRecoverySlots"].as_object();
    let corrupt_slots = preferences["suiteRecoveryCorruptSuiteIds"].as_array();
    let suites = library["suites"]
        .as_array()
        .map(|suites| {
            suites
                .iter()
                .take(128)
                .map(|suite| {
                    let id = suite["id"].as_str().unwrap_or_default();
                    let recovery = recovery_slots
                        .and_then(|slots| slots.get(id))
                        .and_then(|slot| slot.get("suite"));
                    let corrupt = corrupt_slots.is_some_and(|ids| {
                        ids.iter().any(|candidate| candidate.as_str() == Some(id))
                    });
                    suite_entry(suite, active_suite_id, recovery, corrupt)
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Some(json!(suites))
}

pub(crate) fn suite_exists(app_data_root: &std::path::Path, suite_id: &str) -> bool {
    match PreferencesStore::new(app_data_root).load() {
        LoadStatus::Ready { preferences, .. } => preferences["suiteLibrary"]["suites"]
            .as_array()
            .is_some_and(|suites| {
                suites
                    .iter()
                    .any(|suite| suite["id"].as_str() == Some(suite_id))
            }),
        _ => false,
    }
}

/// canonical preferences 所在的用户数据根（`<profile>/data`，ZP-2026-0181）。
/// 套组库与应用偏好是用户拥有的数据，不再写进 Tauri 的 application support。
fn preferences_data_root() -> Result<PathBuf, String> {
    crate::profile::Profile::detect()
        .map(|profile| profile.data_root())
        .map_err(str::to_owned)
}

/// ZP-2026-0155（0154-A 切片）：canonical 提交边界的套组移除身份保全。
/// 助理的私有目录与专属工作区都在用户 profile 根下，与 canonical 同源。
fn preferences_store_for() -> Result<PreferencesStore, String> {
    let root = preferences_data_root()?;
    let mut store = PreferencesStore::new(&root);
    if let Ok(home) = crate::profile::Profile::detect().map(|profile| profile.home().to_path_buf())
    {
        store = store
            .with_suite_removal_preserver(space_preservation::create_suite_removal_preserver(home));
    }
    Ok(store)
}

/// Read shortcuts at startup before the renderer bootstraps preferences.
pub(crate) fn load_global_shortcut_preferences() -> Value {
    preferences_data_root()
        .ok()
        .and_then(|root| match PreferencesStore::new(&root).load() {
            LoadStatus::Ready { preferences, .. } => Some(preferences),
            _ => None,
        })
        .unwrap_or(Value::Null)
}

pub(crate) fn persist_global_shortcut(
    action: crate::platform::shortcuts::ShortcutAction,
    shortcut: &str,
) -> Result<Option<u64>, String> {
    let started_at = Instant::now();
    let result = preferences_store_for()
        .map_err(|_| "shortcut-preferences-save-failed")
        .and_then(|store| commit_global_shortcut(&store, action, shortcut));
    match result {
        Ok(revision) => Ok(revision),
        Err(error) => {
            if error == "shortcut-preferences-save-failed" {
                record_preferences_failure("rebind_global_shortcuts", started_at, error);
            }
            Err(error.to_owned())
        }
    }
}

fn commit_global_shortcut(
    store: &PreferencesStore,
    action: crate::platform::shortcuts::ShortcutAction,
    shortcut: &str,
) -> Result<Option<u64>, &'static str> {
    use crate::platform::shortcuts::{configured_shortcut, shortcut_matches};
    use ring::rand::{SecureRandom, SystemRandom};

    let mut operation_bytes = [0_u8; 16];
    SystemRandom::new()
        .fill(&mut operation_bytes)
        .map_err(|_| "shortcut-preferences-save-failed")?;
    let operation_id: String = operation_bytes
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let key = action.preference_key();
    let sibling = action.sibling();
    let mutation = PreferencesMutationIdentity {
        kind: "app-field".to_owned(),
        target_suite_id: None,
        fingerprint: format!("set-global-shortcut:{key}:{shortcut}"),
    };
    for _ in 0..4 {
        let LoadStatus::Ready {
            revision,
            mut preferences,
        } = store.load()
        else {
            return Err("shortcut-preferences-save-failed");
        };
        let sibling_shortcut = configured_shortcut(&preferences, sibling);
        if shortcut_matches(shortcut, sibling_shortcut) {
            return Err("shortcuts-conflict-with-each-other");
        }
        if preferences["globalShortcuts"][key].as_str() == Some(shortcut) {
            return Ok(None);
        }
        let mut shortcuts = serde_json::Map::new();
        shortcuts.insert(key.to_owned(), json!(shortcut));
        shortcuts.insert(sibling.preference_key().to_owned(), json!(sibling_shortcut));
        preferences["globalShortcuts"] = Value::Object(shortcuts);
        match store.commit(&CommitRequest {
            expected_revision: revision,
            operation_id: &operation_id,
            mutation: mutation.clone(),
            next_preferences: &preferences,
        }) {
            CommitOutcome::Committed { revision, .. }
            | CommitOutcome::AlreadyCommitted { revision, .. } => return Ok(Some(revision)),
            CommitOutcome::RevisionConflict { .. } => continue,
            _ => return Err("shortcut-preferences-save-failed"),
        }
    }
    Err("shortcut-preferences-save-failed")
}

/// ZP-2026-0153：canonical 提交就是安装完成事实。套组导入提交成功后写一份
/// 与安装生命周期同寿的证据（operationId → suiteId + committedRevision），
/// 不随 envelope 的 256 条滚动回执淘汰，供安装 job 在终态写失败后对账。
/// 安装 job 属于 application support，与 canonical preferences 不同根。
fn record_install_evidence(app_handle: &AppHandle, receipt: &store::PreferencesEnvelopeReceipt) {
    if !matches!(
        receipt.mutation.kind.as_str(),
        "suite-import" | "suite-package-upgrade" | "suite-package-restore"
    ) {
        return;
    }
    let Some(suite_id) = receipt.mutation.target_suite_id.as_deref() else {
        return;
    };
    let Ok(local_data) = crate::profile::app_support::local_data_dir(app_handle) else {
        return;
    };
    let job_root = super::install_jobs::job_root(&local_data);
    let instance_id = super::install_jobs::read_instance_id(&job_root);
    if let Err(error) = super::install_jobs::write_evidence(
        &job_root,
        &receipt.operation_id,
        &instance_id,
        suite_id,
        receipt.committed_revision,
    ) {
        diagnostics::append_native_command_failure_diagnostic(
            "native-preferences-command",
            "install commit evidence write failed",
            "preferences_commit",
            Instant::now(),
            &error,
            "io",
            Some(serde_json::json!({ "committedRevision": receipt.committed_revision })),
        );
    }
}

pub(crate) fn emit_revision_changed(app_handle: &AppHandle, command: &str, revision: u64) {
    // 广播失败只记诊断，不把已落盘提交报告为写盘失败。
    if let Err(error) = app_handle.emit(
        PREFERENCES_EVENT_REVISION_CHANGED,
        serde_json::json!({ "revision": revision }),
    ) {
        diagnostics::append_native_command_failure_diagnostic(
            "native-preferences-command",
            "preferences revision broadcast failed",
            command,
            Instant::now(),
            &error.to_string(),
            "event-emit-failed",
            Some(serde_json::json!({ "revision": revision })),
        );
    }
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub(crate) enum PreferencesLoadOutcome {
    Ready { revision: u64, preferences: Value },
    NotInitialized,
    RecoveryRequired,
    CorruptNoRecovery,
    UnsupportedSchema { schema_version: u64 },
    StorageFailure,
}

impl From<LoadStatus> for PreferencesLoadOutcome {
    fn from(status: LoadStatus) -> Self {
        match status {
            LoadStatus::Ready {
                revision,
                preferences,
            } => Self::Ready {
                revision,
                preferences,
            },
            LoadStatus::NotInitialized => Self::NotInitialized,
            LoadStatus::RecoveryRequired => Self::RecoveryRequired,
            LoadStatus::CorruptNoRecovery => Self::CorruptNoRecovery,
            LoadStatus::UnsupportedSchema { schema_version } => {
                Self::UnsupportedSchema { schema_version }
            }
            LoadStatus::StorageFailure => Self::StorageFailure,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesCommitInput {
    expected_revision: i64,
    operation_id: String,
    mutation: PreferencesMutationIdentity,
    next_preferences: Value,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub(crate) enum PreferencesCommitOutcomeDto {
    Committed {
        receipt: store::PreferencesEnvelopeReceipt,
        revision: u64,
    },
    AlreadyCommitted {
        receipt: store::PreferencesEnvelopeReceipt,
        revision: u64,
    },
    RevisionConflict {
        current_revision: u64,
    },
    InvalidRequest {
        reason: String,
    },
    PayloadTooLarge {
        byte_length: usize,
        max_bytes: usize,
    },
    StorageFailure,
}

fn record_preferences_failure(command: &str, started_at: Instant, reason: &str) {
    diagnostics::append_native_command_failure_diagnostic(
        "native-preferences-command",
        "preferences command failed",
        command,
        started_at,
        reason,
        "preferences-storage",
        None,
    );
}

#[tauri::command]
pub(crate) async fn preferences_load(
    window: WebviewWindow,
) -> Result<PreferencesLoadOutcome, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<PreferencesLoadOutcome, String> = (|| {
        authorize_load(&label)?;

        let root = preferences_data_root()?;
        let store = PreferencesStore::new(&root);
        Ok(store.load().into())
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_load", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_commit(
    window: WebviewWindow,
    app_handle: AppHandle,
    input: PreferencesCommitInput,
) -> Result<PreferencesCommitOutcomeDto, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<PreferencesCommitOutcomeDto, String> = (|| {
        authorize_commit(&label)?;

        if input.expected_revision < 0 {
            return Ok(PreferencesCommitOutcomeDto::InvalidRequest {
                reason: "invalid-expected-revision".to_string(),
            });
        }

        let store = preferences_store_for()?;
        let request = CommitRequest {
            expected_revision: input.expected_revision as u64,
            operation_id: &input.operation_id,
            mutation: input.mutation,
            next_preferences: &input.next_preferences,
        };

        let result = store.commit_from_webview(&request, |previous, next| {
            crate::commands::pet_interaction::preferences_committed(&app_handle, previous, next);
        });
        Ok(match result {
            CommitOutcome::Committed { receipt, revision } => {
                record_install_evidence(&app_handle, &receipt);
                emit_revision_changed(&app_handle, "preferences_commit", revision);
                PreferencesCommitOutcomeDto::Committed { receipt, revision }
            }
            CommitOutcome::AlreadyCommitted { receipt, revision } => {
                record_install_evidence(&app_handle, &receipt);
                PreferencesCommitOutcomeDto::AlreadyCommitted { receipt, revision }
            }
            CommitOutcome::RevisionConflict { current_revision } => {
                PreferencesCommitOutcomeDto::RevisionConflict { current_revision }
            }
            CommitOutcome::InvalidRequest(reason) => PreferencesCommitOutcomeDto::InvalidRequest {
                reason: reason.to_string(),
            },
            CommitOutcome::PayloadTooLarge {
                byte_length,
                max_bytes,
            } => PreferencesCommitOutcomeDto::PayloadTooLarge {
                byte_length,
                max_bytes,
            },
            CommitOutcome::StorageFailure => {
                record_preferences_failure("preferences_commit", started_at, "storage-failure");
                PreferencesCommitOutcomeDto::StorageFailure
            }
        })
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_commit", started_at, error);
    }

    result
}

/// ZP-2026-0155：管理执行器的提交证据查询。canonical envelope 回执窗口内可
/// 确认 operationId 是否已提交并取回原提交 revision；不可确认时返回 unknown，
/// 调用方不得把 unknown 当作未提交而重放写操作。
#[derive(Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub(crate) enum PreferencesOperationEvidenceOutcome {
    Confirmed { committed_revision: u64 },
    Absent,
    Unknown,
}

#[tauri::command]
pub(crate) async fn preferences_operation_evidence(
    window: WebviewWindow,
    operation_id: String,
) -> Result<PreferencesOperationEvidenceOutcome, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<PreferencesOperationEvidenceOutcome, String> = (|| {
        if label != "main" {
            return Err("preferences-window-not-allowed".to_string());
        }
        if operation_id.is_empty() || operation_id.len() > 128 {
            return Err("invalid-arguments".to_string());
        }

        let store = preferences_store_for()?;
        Ok(match store.committed_operation_evidence(&operation_id) {
            (store::CanonicalEvidence::Confirmed, Some(revision)) => {
                PreferencesOperationEvidenceOutcome::Confirmed {
                    committed_revision: revision,
                }
            }
            (store::CanonicalEvidence::Absent, _) => PreferencesOperationEvidenceOutcome::Absent,
            _ => PreferencesOperationEvidenceOutcome::Unknown,
        })
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_operation_evidence", started_at, error);
    }

    result
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesInitializeDefaultInput {
    install_preferences: Value,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub(crate) enum PreferencesInitializeDefaultOutcomeDto {
    Ready { revision: u64 },
    StorageFailure,
}

#[tauri::command]
pub(crate) async fn preferences_initialize_default(
    window: WebviewWindow,
    app_handle: AppHandle,
    input: PreferencesInitializeDefaultInput,
) -> Result<PreferencesInitializeDefaultOutcomeDto, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<PreferencesInitializeDefaultOutcomeDto, String> = (|| {
        authorize_load(&label)?;

        let root = preferences_data_root()?;
        let store = PreferencesStore::new(&root);

        let request = InitializeDefaultRequest {
            install_preferences: &input.install_preferences,
        };

        Ok(match store.initialize_default(&request) {
            InitializeDefaultOutcome::Ready { revision } => {
                emit_revision_changed(&app_handle, "preferences_initialize_default", revision);
                PreferencesInitializeDefaultOutcomeDto::Ready { revision }
            }
            InitializeDefaultOutcome::StorageFailure => {
                record_preferences_failure(
                    "preferences_initialize_default",
                    started_at,
                    "storage-failure",
                );
                PreferencesInitializeDefaultOutcomeDto::StorageFailure
            }
        })
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_initialize_default", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_list_legacy_candidates(
    window: WebviewWindow,
) -> Result<Vec<store::LegacyCandidateSummary>, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<Vec<store::LegacyCandidateSummary>, String> = (|| {
        authorize_console(&label)?;

        let root = preferences_data_root()?;
        let store = PreferencesStore::new(&root);
        Ok(store.list_legacy_candidates())
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_list_legacy_candidates", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_read_legacy_candidate(
    window: WebviewWindow,
    candidate_id: String,
) -> Result<Option<String>, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<Option<String>, String> = (|| {
        authorize_console(&label)?;

        let root = preferences_data_root()?;
        let store = PreferencesStore::new(&root);
        Ok(store.read_legacy_candidate_raw(&candidate_id))
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_read_legacy_candidate", started_at, error);
    }

    result
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesImportLegacyCandidateInput {
    raw: String,
    origin_note: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub(crate) enum PreferencesImportLegacyCandidateOutcomeDto {
    Archived {
        summary: store::LegacyCandidateSummary,
    },
    AlreadyArchived {
        summary: store::LegacyCandidateSummary,
    },
    InvalidRequest {
        reason: String,
    },
    StorageFailure,
}

/// 控制台候选文件导入：登记 manual-import 来源候选（只留档，不初始化 canonical，
/// 不覆盖 canonical）。自报 origin 只作说明，不作为可信身份。
#[tauri::command]
pub(crate) async fn preferences_import_legacy_candidate(
    window: WebviewWindow,
    input: PreferencesImportLegacyCandidateInput,
) -> Result<PreferencesImportLegacyCandidateOutcomeDto, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let origin_note = input
        .origin_note
        .as_deref()
        .map(str::trim)
        .filter(|note| !note.is_empty());
    let result: Result<PreferencesImportLegacyCandidateOutcomeDto, String> = (|| {
        authorize_console(&label)?;

        let root = preferences_data_root()?;
        let store = PreferencesStore::new(&root);

        Ok(
            match store.register_manual_import_candidate(&input.raw, origin_note) {
                ManualImportOutcome::Archived { summary } => {
                    PreferencesImportLegacyCandidateOutcomeDto::Archived { summary }
                }
                ManualImportOutcome::AlreadyArchived { summary } => {
                    PreferencesImportLegacyCandidateOutcomeDto::AlreadyArchived { summary }
                }
                ManualImportOutcome::InvalidRequest { reason } => {
                    PreferencesImportLegacyCandidateOutcomeDto::InvalidRequest {
                        reason: reason.to_string(),
                    }
                }
                ManualImportOutcome::StorageFailure => {
                    record_preferences_failure(
                        "preferences_import_legacy_candidate",
                        started_at,
                        "storage-failure",
                    );
                    PreferencesImportLegacyCandidateOutcomeDto::StorageFailure
                }
            },
        )
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_import_legacy_candidate", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_restore_backup(
    window: WebviewWindow,
    app_handle: AppHandle,
) -> Result<PreferencesLoadOutcome, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<PreferencesLoadOutcome, String> = (|| {
        authorize_console(&label)?;

        let root = preferences_data_root()?;
        let store = PreferencesStore::new(&root);
        let status = store.restore_backup();

        if let LoadStatus::Ready { revision, .. } = &status {
            emit_revision_changed(&app_handle, "preferences_restore_backup", *revision);
        }

        Ok(status.into())
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_restore_backup", started_at, error);
    }

    result
}

// ---------------------------------------------------------------------------
// imports 事务 journal（ZP-2026-0067 Wave 4）：登记仅允许受支持的本地消费
// 窗口（bootstrap / 控制台导入），reconciliation 结果由调用方执行清理。
// ---------------------------------------------------------------------------

fn import_transaction_store() -> Result<imports::ImportTransactionStore, String> {
    Ok(imports::ImportTransactionStore::new(
        &preferences_data_root()?,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesImportsBeginInput {
    transaction_id: String,
    operation_id: String,
    kind: String,
    #[serde(default)]
    package_ids: Vec<String>,
}

#[tauri::command]
pub(crate) async fn preferences_imports_begin(
    window: WebviewWindow,
    input: PreferencesImportsBeginInput,
) -> Result<(), String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<(), String> = (|| {
        authorize_load(&label)?;

        if input.kind.trim().is_empty() || input.kind.len() > 64 {
            return Err("preferences-imports-invalid-kind".to_string());
        }

        let store = import_transaction_store()?;
        store
            .begin(imports::ImportTransaction {
                transaction_id: input.transaction_id,
                operation_id: input.operation_id,
                kind: input.kind,
                package_ids: input.package_ids,
                asset_ids: Vec::new(),
                memory_entries: Vec::new(),
                stage: imports::ImportTransactionStage::Prepared,
                created_at: String::new(),
                updated_at: String::new(),
            })
            .map(|_| ())
            .map_err(|_| "preferences-imports-storage-failure".to_string())
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_imports_begin", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_imports_mark_assets_installed(
    window: WebviewWindow,
    transaction_id: String,
    asset_ids: Vec<String>,
) -> Result<(), String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<(), String> = (|| {
        authorize_load(&label)?;

        let store = import_transaction_store()?;
        store
            .mark_assets_installed(&transaction_id, asset_ids)
            .map_err(|_| "preferences-imports-storage-failure".to_string())
    })();

    if let Err(error) = &result {
        record_preferences_failure(
            "preferences_imports_mark_assets_installed",
            started_at,
            error,
        );
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_imports_mark_preferences_committed(
    window: WebviewWindow,
    transaction_id: String,
) -> Result<(), String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<(), String> = (|| {
        authorize_load(&label)?;

        let store = import_transaction_store()?;
        store
            .mark_preferences_committed(&transaction_id)
            .map_err(|_| "preferences-imports-storage-failure".to_string())
    })();

    if let Err(error) = &result {
        record_preferences_failure(
            "preferences_imports_mark_preferences_committed",
            started_at,
            error,
        );
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_imports_finish(
    window: WebviewWindow,
    transaction_id: String,
    rollback: Option<bool>,
) -> Result<(), String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<(), String> = (|| {
        authorize_load(&label)?;

        let store = import_transaction_store()?;
        super::assistant::memory_backup::finish(&store, &transaction_id, rollback.unwrap_or(false))
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_imports_finish", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_imports_reconcile(
    window: WebviewWindow,
) -> Result<Vec<imports::ImportReconciliationResult>, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<Vec<imports::ImportReconciliationResult>, String> = (|| {
        authorize_load(&label)?;

        let store = import_transaction_store()?;
        Ok(store.reconcile())
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_imports_reconcile", started_at, error);
    }

    result
}
