use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use super::diagnostics;

mod store;
pub(crate) mod imports;
#[cfg(test)]
mod tests;

pub(crate) use store::{
    CommitOutcome, CommitRequest, InitializeOutcome, InitializeRequest, LegacyCandidateInput,
    LoadStatus, ManualImportOutcome, PreferencesMutationIdentity, PreferencesStore,
    PREFERENCES_EVENT_REVISION_CHANGED,
};

/// 允许 load / 订阅（bootstrap 挂载）的窗口：所有正式 preferences 消费窗口。
const PREFERENCES_READ_WINDOW_LABELS: &[&str] = &[
    "main",
    "pet-console",
    "pet-chat",
    "pet-story",
    "pet-gallery-preview",
    "pet-lab",
    "pet-resize-editor",
    "pet-assistant-space",
];

/// 允许 commit 的编辑窗口：主窗口 resize 保存、控制台/动作编辑/Lab（复用 pet-console）
/// 与图库预览命名保存。
const PREFERENCES_COMMIT_WINDOW_LABELS: &[&str] =
    &["main", "pet-console", "pet-gallery-preview"];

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

fn preferences_store_root(app_handle: &AppHandle) -> Result<PathBuf, String> {
    app_handle
        .path()
        .app_local_data_dir()
        .map_err(|_| "preferences-data-dir-unavailable".to_string())
}

/// 从 WebView 上下文推导 legacy 候选来源；renderer 自报来源不作为可信身份。
fn derive_legacy_source_category(window: &WebviewWindow) -> String {
    match window.url() {
        Ok(url) if url.scheme() == "http" || url.scheme() == "https" => {
            "tauri-dev-origin".to_string()
        }
        _ => "tauri-packaged-origin".to_string(),
    }
}

fn emit_revision_changed(app_handle: &AppHandle, command: &str, revision: u64) {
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
    Ready {
        revision: u64,
        preferences: Value,
    },
    NotInitialized,
    RecoveryRequired,
    CorruptNoRecovery,
    UnsupportedSchema {
        schema_version: u64,
    },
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
            LoadStatus::UnsupportedSchema { schema_version } => Self::UnsupportedSchema {
                schema_version,
            },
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
    app_handle: AppHandle,
) -> Result<PreferencesLoadOutcome, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<PreferencesLoadOutcome, String> = (|| {
        authorize_load(&label)?;

        let root = preferences_store_root(&app_handle)?;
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

        let root = preferences_store_root(&app_handle)?;
        let store = PreferencesStore::new(&root);
        let request = CommitRequest {
            expected_revision: input.expected_revision as u64,
            operation_id: &input.operation_id,
            mutation: input.mutation,
            next_preferences: &input.next_preferences,
        };

        Ok(match store.commit(&request) {
            CommitOutcome::Committed { receipt, revision } => {
                emit_revision_changed(&app_handle, "preferences_commit", revision);
                PreferencesCommitOutcomeDto::Committed { receipt, revision }
            }
            CommitOutcome::AlreadyCommitted { receipt, revision } => {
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
                record_preferences_failure(
                    "preferences_commit",
                    started_at,
                    "storage-failure",
                );
                PreferencesCommitOutcomeDto::StorageFailure
            }
        })
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_commit", started_at, error);
    }

    result
}

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub(crate) enum LegacyCandidateInputDto {
    Absent,
    Present {
        raw: String,
    },
    Unreadable,
    Oversized {
        byte_length: u64,
    },
    Selected {
        candidate_id: String,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesInitializeInput {
    candidate: LegacyCandidateInputDto,
    install_preferences: Value,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub(crate) enum PreferencesInitializeOutcomeDto {
    Ready {
        revision: u64,
    },
    NeedsSelection {
        pending_candidates: Vec<store::LegacyCandidateSummary>,
    },
    InvalidLegacy {
        reason: String,
        archived_candidates: Vec<store::LegacyCandidateSummary>,
    },
    StorageFailure,
}

#[tauri::command]
pub(crate) async fn preferences_initialize_from_legacy(
    window: WebviewWindow,
    app_handle: AppHandle,
    input: PreferencesInitializeInput,
) -> Result<PreferencesInitializeOutcomeDto, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let source_category = derive_legacy_source_category(&window);
    let result: Result<PreferencesInitializeOutcomeDto, String> = (|| {
        authorize_load(&label)?;

        let root = preferences_store_root(&app_handle)?;
        let store = PreferencesStore::new(&root);

        let candidate = match &input.candidate {
            LegacyCandidateInputDto::Absent => LegacyCandidateInput::Absent,
            LegacyCandidateInputDto::Present { raw } => LegacyCandidateInput::Present {
                raw,
                source_category: &source_category,
            },
            LegacyCandidateInputDto::Unreadable => LegacyCandidateInput::Unreadable {
                source_category: &source_category,
            },
            LegacyCandidateInputDto::Oversized { byte_length } => LegacyCandidateInput::Oversized {
                byte_length: *byte_length,
                source_category: &source_category,
            },
            LegacyCandidateInputDto::Selected { candidate_id } => LegacyCandidateInput::Selected {
                candidate_id,
            },
        };

        let request = InitializeRequest {
            candidate,
            install_preferences: &input.install_preferences,
        };

        Ok(match store.initialize(&request) {
            InitializeOutcome::Ready { revision } => {
                emit_revision_changed(&app_handle, "preferences_initialize_from_legacy", revision);
                PreferencesInitializeOutcomeDto::Ready { revision }
            }
            InitializeOutcome::NeedsSelection { pending_candidates } => {
                PreferencesInitializeOutcomeDto::NeedsSelection { pending_candidates }
            }
            InitializeOutcome::InvalidLegacy {
                reason,
                archived_candidates,
            } => PreferencesInitializeOutcomeDto::InvalidLegacy {
                reason: reason.to_string(),
                archived_candidates,
            },
            InitializeOutcome::StorageFailure => {
                record_preferences_failure(
                    "preferences_initialize_from_legacy",
                    started_at,
                    "storage-failure",
                );
                PreferencesInitializeOutcomeDto::StorageFailure
            }
        })
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_initialize_from_legacy", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_list_legacy_candidates(
    window: WebviewWindow,
    app_handle: AppHandle,
) -> Result<Vec<store::LegacyCandidateSummary>, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<Vec<store::LegacyCandidateSummary>, String> = (|| {
        authorize_console(&label)?;

        let root = preferences_store_root(&app_handle)?;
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
    app_handle: AppHandle,
    candidate_id: String,
) -> Result<Option<String>, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<Option<String>, String> = (|| {
        authorize_console(&label)?;

        let root = preferences_store_root(&app_handle)?;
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
    app_handle: AppHandle,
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

        let root = preferences_store_root(&app_handle)?;
        let store = PreferencesStore::new(&root);

        Ok(match store.register_manual_import_candidate(&input.raw, origin_note) {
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
        })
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

        let root = preferences_store_root(&app_handle)?;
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

fn import_transaction_store(
    app_handle: &AppHandle,
) -> Result<imports::ImportTransactionStore, String> {
    let root = preferences_store_root(app_handle)?;
    Ok(imports::ImportTransactionStore::new(&root))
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
    app_handle: AppHandle,
    input: PreferencesImportsBeginInput,
) -> Result<(), String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<(), String> = (|| {
        authorize_load(&label)?;

        if input.kind.trim().is_empty() || input.kind.len() > 64 {
            return Err("preferences-imports-invalid-kind".to_string());
        }

        let store = import_transaction_store(&app_handle)?;
        store
            .begin(imports::ImportTransaction {
                transaction_id: input.transaction_id,
                operation_id: input.operation_id,
                kind: input.kind,
                package_ids: input.package_ids,
                asset_ids: Vec::new(),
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
    app_handle: AppHandle,
    transaction_id: String,
    asset_ids: Vec<String>,
) -> Result<(), String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<(), String> = (|| {
        authorize_load(&label)?;

        let store = import_transaction_store(&app_handle)?;
        store
            .mark_assets_installed(&transaction_id, asset_ids)
            .map_err(|_| "preferences-imports-storage-failure".to_string())
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_imports_mark_assets_installed", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_imports_mark_preferences_committed(
    window: WebviewWindow,
    app_handle: AppHandle,
    transaction_id: String,
) -> Result<(), String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<(), String> = (|| {
        authorize_load(&label)?;

        let store = import_transaction_store(&app_handle)?;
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
    app_handle: AppHandle,
    transaction_id: String,
) -> Result<(), String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<(), String> = (|| {
        authorize_load(&label)?;

        let store = import_transaction_store(&app_handle)?;
        store
            .finish(&transaction_id)
            .map_err(|_| "preferences-imports-storage-failure".to_string())
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_imports_finish", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) async fn preferences_imports_reconcile(
    window: WebviewWindow,
    app_handle: AppHandle,
) -> Result<Vec<imports::ImportReconciliationResult>, String> {
    let started_at = Instant::now();
    let label = window.label().to_string();
    let result: Result<Vec<imports::ImportReconciliationResult>, String> = (|| {
        authorize_load(&label)?;

        let store = import_transaction_store(&app_handle)?;
        Ok(store.reconcile())
    })();

    if let Err(error) = &result {
        record_preferences_failure("preferences_imports_reconcile", started_at, error);
    }

    result
}
