use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::commands::diagnostics;

/// ZP-2026-0067：preferences canonical store 核心（Wave 1）。
///
/// 语义与 TS 侧 `pet-preferences-repository-engine.ts` 保持同一基线：
/// revision / CAS、operationId 幂等回执、最近有效备份、损坏恢复、revision 高水位、
/// legacy 候选留档与 needs-selection。生产路径由用户 profile 的 data 根
/// （`<profile>/data`，ZP-2026-0181）加固定的 `suite-library/` 构造；测试通过显式
/// root（tempdir）注入。
pub(crate) const PREFERENCES_EVENT_REVISION_CHANGED: &str = "preferences-revision-changed";

pub(crate) const PREFERENCES_SCHEMA_VERSION: u64 = 1;
pub(crate) const PREFERENCES_LEGACY_MIGRATION_VERSION: u64 = 1;

const CANONICAL_FILE_NAME: &str = "preferences.json";
const LAST_GOOD_FILE_NAME: &str = "preferences.last-good.json";
const WATERMARK_FILE_NAME: &str = "preferences.revision-watermark";
const CORRUPT_RETENTION_PREFIX: &str = "preferences.corrupt-";
const LEGACY_DIRECTORY_NAME: &str = "legacy";

const PREFERENCES_MUTATION_KINDS: &[&str] = &[
    "app-field",
    "builtin-refresh",
    "suite-field",
    "suite-create",
    "suite-import",
    "suite-package-upgrade",
    "suite-package-restore",
    "library-restore",
    "legacy-initialize",
];

/// 进程内写锁：同一 profile 沿用 shell 单实例约束；所有 read/validate/CAS/write
/// 在锁内完成。测试中的多线程提交同样经此锁串行化。
static PREFERENCES_WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy)]
pub(crate) struct PreferencesLimits {
    pub payload_max_bytes: usize,
    pub envelope_max_bytes: usize,
    pub receipts_retained: usize,
    pub legacy_candidate_max_bytes: usize,
    pub legacy_candidates_archived_max: usize,
    pub operation_id_max_length: usize,
}

impl Default for PreferencesLimits {
    fn default() -> Self {
        Self {
            payload_max_bytes: 8 * 1024 * 1024,
            envelope_max_bytes: 16 * 1024 * 1024,
            receipts_retained: 256,
            legacy_candidate_max_bytes: 8 * 1024 * 1024,
            legacy_candidates_archived_max: 16,
            operation_id_max_length: 128,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesMutationIdentity {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_suite_id: Option<String>,
    pub fingerprint: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesEnvelopeReceipt {
    pub operation_id: String,
    pub mutation: PreferencesMutationIdentity,
    pub committed_revision: u64,
    pub committed_at: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesAppliedCandidateMarker {
    pub candidate_id: String,
    pub migration_version: u64,
    pub source_category: String,
    pub candidate_hash: String,
    pub applied_revision: u64,
    pub applied_at: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesMigrationSection {
    pub version: u64,
    pub applied_candidates: Vec<PreferencesAppliedCandidateMarker>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreferencesEnvelope {
    pub schema_version: u64,
    pub revision: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision_watermark: Option<u64>,
    pub updated_at: String,
    pub preferences: Value,
    pub receipts: Vec<PreferencesEnvelopeReceipt>,
    pub migration: PreferencesMigrationSection,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LegacyCandidateSummary {
    pub candidate_id: String,
    pub source_category: String,
    pub content_hash: String,
    pub byte_length: u64,
    pub collected_at: String,
    pub parse_status: String,
    pub suite_count: Option<u64>,
    /// manual-import 候选的自报 origin，只作说明，不作为可信身份。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin_note: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ArchivedCandidateRecord {
    summary: LegacyCandidateSummary,
    #[serde(default)]
    raw: Option<String>,
}

#[derive(Debug)]
pub(crate) enum LoadStatus {
    Ready { revision: u64, preferences: Value },
    NotInitialized,
    RecoveryRequired,
    CorruptNoRecovery,
    UnsupportedSchema { schema_version: u64 },
    StorageFailure,
}

pub(crate) struct CommitRequest<'a> {
    pub expected_revision: u64,
    pub operation_id: &'a str,
    pub mutation: PreferencesMutationIdentity,
    pub next_preferences: &'a Value,
}

#[derive(Debug)]
pub(crate) enum CommitOutcome {
    Committed {
        receipt: PreferencesEnvelopeReceipt,
        revision: u64,
    },
    AlreadyCommitted {
        receipt: PreferencesEnvelopeReceipt,
        revision: u64,
    },
    RevisionConflict {
        current_revision: u64,
    },
    InvalidRequest(&'static str),
    PayloadTooLarge {
        byte_length: usize,
        max_bytes: usize,
    },
    StorageFailure,
}

pub(crate) struct InitializeDefaultRequest<'a> {
    pub install_preferences: &'a Value,
}

#[derive(Debug)]
pub(crate) enum InitializeDefaultOutcome {
    Ready { revision: u64 },
    StorageFailure,
}

/// 控制台候选文件导入（manual-import）结果：只登记留档，不初始化 canonical。
#[derive(Debug)]
pub(crate) enum ManualImportOutcome {
    Archived { summary: LegacyCandidateSummary },
    AlreadyArchived { summary: LegacyCandidateSummary },
    InvalidRequest { reason: &'static str },
    StorageFailure,
}

enum CanonicalReadError {
    UnsupportedSchema(u64),
    Corrupt,
    Io,
}

/// imports 事务 reconciliation 用的三态证据（ZP-2026-0151 N2）。
/// `Confirmed` / `Absent` 只在 canonical 可读（或确认磁盘上没有任何恢复
/// 材料）时给出；canonical 损坏、I/O 失败、schema 不支持，或缺失但仍留有
/// last-good 时返回 `Unknown`。调用方不得把 `Unknown` 当作否定结论授权
/// 清理：last-good 恢复后引用与回执都可能重新成立。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CanonicalEvidence {
    Confirmed,
    Absent,
    Unknown,
}

/// 套组移除观察者（ZP-2026-0155 / 0154-A 切片）：在 canonical 替换之前对比
/// 旧 / 新完整套组集合，为被移除且已有助理空间的套组保全身份。返回 Err 表示
/// 保全失败，提交必须以可重试失败中止，不能丢掉已有空间身份。
pub(crate) type SuiteRemovalPreserver =
    std::sync::Arc<dyn Fn(&Value, &Value) -> Result<(), String> + Send + Sync>;

pub(crate) struct PreferencesStore {
    state_dir: PathBuf,
    limits: PreferencesLimits,
    suite_removal_preserver: Option<SuiteRemovalPreserver>,
}

fn now_rfc3339() -> String {
    Utc::now().to_rfc3339()
}

fn reject_symlink(path: &Path) -> Result<(), CanonicalReadError> {
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err(CanonicalReadError::Corrupt);
    }

    Ok(())
}

fn set_owner_only_file_permissions(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

fn set_owner_only_directory_permissions(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

/// 同目录临时文件 + flush/sync + 原子 rename；写入前拒绝 symlink。
/// 目录私有权限只在首次创建时设置，不覆盖已有目录的权限状态。
fn write_file_atomically(path: &Path, contents: &str) -> Result<(), ()> {
    let parent = path.parent().ok_or(())?;
    reject_symlink(path).map_err(|_| ())?;

    if !parent.exists() {
        if fs::create_dir_all(parent).is_err() {
            return Err(());
        }
        set_owner_only_directory_permissions(parent);
    }

    let mut temporary = tempfile::NamedTempFile::new_in(parent).map_err(|_| ())?;
    set_owner_only_file_permissions(temporary.path());

    use std::io::Write;
    if temporary
        .write_all(contents.as_bytes())
        .and_then(|_| temporary.as_file().sync_all())
        .is_err()
    {
        return Err(());
    }

    temporary.persist(path).map(|_| ()).map_err(|_| ())
}

fn builtin_records(preferences: &Value) -> impl Iterator<Item = &Value> {
    preferences["suiteLibrary"]["suites"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|suite| {
            suite["id"]
                .as_str()
                .is_some_and(|id| id.trim() == crate::BUILTIN_PET_SUITE_ID)
        })
}

// The webview supplies the bundled record at initialization and on app updates.
// Check ordinary commits against the locked canonical revision, even if the
// operation claims to change an app setting or replace the whole library.
fn protects_builtin(previous: &Value, request: &CommitRequest<'_>) -> bool {
    let mutation = &request.mutation;
    if mutation
        .target_suite_id
        .as_deref()
        .is_some_and(|id| id.trim() == crate::BUILTIN_PET_SUITE_ID)
    {
        return false;
    }
    let mut current = builtin_records(previous);
    let before = current.next();
    let next = request.next_preferences;
    let mut candidates = builtin_records(next);
    let Some(builtin) = candidates.next() else {
        return before.is_none() && mutation.kind != "builtin-refresh";
    };
    if builtin["id"] != crate::BUILTIN_PET_SUITE_ID
        || candidates.next().is_some()
        || !next["suiteRecoverySlots"][crate::BUILTIN_PET_SUITE_ID].is_null()
        || next["suiteLibrary"]["suites"]
            .as_array()
            .is_some_and(|suites| {
                suites.iter().any(|suite| {
                    suite["id"] != crate::BUILTIN_PET_SUITE_ID
                        && suite["provenance"]["type"] == "builtin"
                })
            })
    {
        return false;
    }
    if mutation.kind == "builtin-refresh" {
        let memory = builtin_records(previous)
            .find(|suite| suite["id"] == crate::BUILTIN_PET_SUITE_ID)
            .and_then(|suite| suite["aiPersona"]["memorySummary"].as_str());
        return mutation.target_suite_id.is_none()
            && builtin["provenance"]["type"] == "builtin"
            && builtin["aiPersona"]["memorySummary"].as_str() == memory;
    }
    let Some(before) = before else {
        return false;
    };
    if before == builtin {
        return true;
    }
    // The first normal save strips obsolete restConfig from every record.
    let mut without_legacy = before.clone();
    if let Some(record) = without_legacy.as_object_mut() {
        record.remove("restConfig");
    }
    without_legacy == *builtin
}

impl PreferencesStore {
    /// `data_root` 是用户 profile 的 data 根；store 自身位于其 `suite-library/` 下。
    pub(crate) fn new(data_root: &Path) -> Self {
        Self {
            state_dir: crate::profile::suite_library_directory(data_root),
            limits: PreferencesLimits::default(),
            suite_removal_preserver: None,
        }
    }

    /// 供 isolated test profile / E2E 注入非默认上限；生产路径使用默认值。
    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) fn with_limits(mut self, limits: PreferencesLimits) -> Self {
        self.limits = limits;
        self
    }

    /// ZP-2026-0155：注入套组移除身份保全协调器（删除依赖的 0154-A 切片）。
    pub(crate) fn with_suite_removal_preserver(mut self, preserver: SuiteRemovalPreserver) -> Self {
        self.suite_removal_preserver = Some(preserver);
        self
    }

    fn canonical_path(&self) -> PathBuf {
        self.state_dir.join(CANONICAL_FILE_NAME)
    }

    fn last_good_path(&self) -> PathBuf {
        self.state_dir.join(LAST_GOOD_FILE_NAME)
    }

    fn watermark_path(&self) -> PathBuf {
        self.state_dir.join(WATERMARK_FILE_NAME)
    }

    fn legacy_directory(&self) -> PathBuf {
        self.state_dir.join(LEGACY_DIRECTORY_NAME)
    }

    fn read_raw_bounded(path: &Path, max_bytes: u64) -> Result<Option<String>, CanonicalReadError> {
        if reject_symlink(path).is_err() {
            return Err(CanonicalReadError::Corrupt);
        }

        let metadata = match fs::metadata(path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err(CanonicalReadError::Io),
        };

        if !metadata.is_file() || metadata.len() > max_bytes {
            return Err(CanonicalReadError::Corrupt);
        }

        fs::read_to_string(path)
            .map(Some)
            .map_err(|_| CanonicalReadError::Corrupt)
    }

    fn decode_envelope(raw: &str) -> Result<PreferencesEnvelope, CanonicalReadError> {
        let envelope: PreferencesEnvelope =
            serde_json::from_str(raw).map_err(|_| CanonicalReadError::Corrupt)?;

        if envelope.schema_version < 1 {
            return Err(CanonicalReadError::Corrupt);
        }

        if envelope.schema_version > PREFERENCES_SCHEMA_VERSION {
            return Err(CanonicalReadError::UnsupportedSchema(
                envelope.schema_version,
            ));
        }

        if envelope
            .revision_watermark
            .is_some_and(|watermark| watermark < envelope.revision)
        {
            return Err(CanonicalReadError::Corrupt);
        }

        if !envelope.preferences.is_object() {
            return Err(CanonicalReadError::Corrupt);
        }

        Ok(envelope)
    }

    fn read_canonical(&self) -> Result<Option<(PreferencesEnvelope, String)>, CanonicalReadError> {
        let raw = Self::read_raw_bounded(
            &self.canonical_path(),
            self.limits.envelope_max_bytes as u64,
        )?;

        match raw {
            None => Ok(None),
            Some(raw) => {
                let envelope = Self::decode_envelope(&raw)?;
                Ok(Some((envelope, raw)))
            }
        }
    }

    fn read_last_good(&self) -> Option<PreferencesEnvelope> {
        let raw = Self::read_raw_bounded(
            &self.last_good_path(),
            self.limits.envelope_max_bytes as u64,
        )
        .ok()??;
        Self::decode_envelope(&raw).ok()
    }

    fn classify_corrupt(&self) -> LoadStatus {
        if self.read_last_good().is_some() {
            LoadStatus::RecoveryRequired
        } else {
            LoadStatus::CorruptNoRecovery
        }
    }

    pub(crate) fn load(&self) -> LoadStatus {
        match self.read_canonical() {
            Ok(None) => LoadStatus::NotInitialized,
            Ok(Some((envelope, _))) => LoadStatus::Ready {
                revision: envelope.revision,
                preferences: envelope.preferences,
            },
            Err(CanonicalReadError::UnsupportedSchema(version)) => LoadStatus::UnsupportedSchema {
                schema_version: version,
            },
            Err(CanonicalReadError::Corrupt) | Err(CanonicalReadError::Io) => {
                self.classify_corrupt()
            }
        }
    }

    /// imports 事务 reconciliation 用：canonical envelope 是否已含该 operationId
    /// 的成功回执（metadata 是否已落盘的证据）。canonical 未建立、损坏或不支持
    /// 时无法确认：缺失但仍有恢复材料或读取失败返回 `Unknown`，不得解释为未提交。
    pub(crate) fn has_committed_operation(&self, operation_id: &str) -> CanonicalEvidence {
        self.committed_operation_evidence(operation_id).0
    }

    /// 管理通道恢复用（ZP-2026-0155）：除三态证据外，Confirmed 时附带原提交
    /// 的 canonical revision，供崩溃后从提交证据恢复回执。
    pub(crate) fn committed_operation_evidence(
        &self,
        operation_id: &str,
    ) -> (CanonicalEvidence, Option<u64>) {
        match self.read_canonical() {
            Ok(Some((envelope, _))) => {
                match envelope
                    .receipts
                    .iter()
                    .rev()
                    .find(|receipt| receipt.operation_id == operation_id)
                {
                    Some(receipt) => (
                        CanonicalEvidence::Confirmed,
                        Some(receipt.committed_revision),
                    ),
                    None => (CanonicalEvidence::Absent, None),
                }
            }
            // canonical 未建立：当前没有回执；但 last-good 仍在时，过去的有效
            // 状态可能已含回执并可经恢复通道取回，按未知处理。
            Ok(None) if self.last_good_exists() => (CanonicalEvidence::Unknown, None),
            Ok(None) => (CanonicalEvidence::Absent, None),
            Err(_) => (CanonicalEvidence::Unknown, None),
        }
    }

    /// imports 事务 reconciliation 用：canonical preferences 中出现的 user asset ID
    /// 集合（引用检查的近似下界，正文 JSON 包含即视为被引用）。canonical 未建立、
    /// 损坏或不支持时无法确认；缺失但仍有恢复材料或读取失败返回 `Unknown`，
    /// 不得解释为无引用。
    pub(crate) fn canonical_references_asset(&self, asset_id: &str) -> CanonicalEvidence {
        match self.read_canonical() {
            Ok(Some((_, raw))) => {
                if raw.contains(asset_id) {
                    CanonicalEvidence::Confirmed
                } else {
                    CanonicalEvidence::Absent
                }
            }
            Ok(None) if self.last_good_exists() => CanonicalEvidence::Unknown,
            Ok(None) => CanonicalEvidence::Absent,
            Err(_) => CanonicalEvidence::Unknown,
        }
    }

    /// 恢复材料（last-good 备份文件）是否仍在磁盘上。以文件存在性判断：
    /// 内容损坏的 last-good 同样意味着存在历史有效状态，不能当作不存在。
    fn last_good_exists(&self) -> bool {
        fs::symlink_metadata(self.last_good_path()).is_ok()
    }

    fn read_revision_watermark_file(&self) -> Option<u64> {
        let raw = fs::read_to_string(self.watermark_path()).ok()?;
        raw.trim().parse::<u64>().ok()
    }

    fn write_revision_watermark_file(&self, watermark: u64) {
        // 独立高水位尽力写入；失败不否定已成功提交。
        let _ = write_file_atomically(&self.watermark_path(), &watermark.to_string());
    }

    fn validate_commit_request(&self, request: &CommitRequest<'_>) -> Result<(), &'static str> {
        if request.operation_id.is_empty() {
            return Err("empty-operation-id");
        }

        if request.operation_id.len() > self.limits.operation_id_max_length {
            return Err("operation-id-too-long");
        }

        if request.operation_id.starts_with("initialize:") {
            return Err("reserved-operation-id");
        }

        let mutation = &request.mutation;
        if !PREFERENCES_MUTATION_KINDS.contains(&mutation.kind.as_str())
            || mutation.fingerprint.is_empty()
            || mutation
                .target_suite_id
                .as_ref()
                .is_some_and(|suite_id| suite_id.is_empty())
        {
            return Err("invalid-mutation-identity");
        }

        if !request.next_preferences.is_object() {
            return Err("invalid-preferences");
        }

        Ok(())
    }

    pub(crate) fn commit(&self, request: &CommitRequest<'_>) -> CommitOutcome {
        // Trusted host writers also retire legacy private memory in place.
        self.commit_inner(request, false, |_, _| {})
    }

    /// Observe exactly the committed transition before the suite gate reopens.
    pub(super) fn commit_from_webview(
        &self,
        request: &CommitRequest<'_>,
        changed: impl FnOnce(&Value, &Value),
    ) -> CommitOutcome {
        self.commit_inner(request, true, changed)
    }

    fn commit_inner(
        &self,
        request: &CommitRequest<'_>,
        from_webview: bool,
        changed: impl FnOnce(&Value, &Value),
    ) -> CommitOutcome {
        let _guard = match PREFERENCES_WRITE_LOCK.lock() {
            Ok(guard) => guard,
            Err(_) => return CommitOutcome::StorageFailure,
        };
        let _lifecycle_guard = crate::commands::suite_lifecycle::write_guard();

        if let Err(reason) = self.validate_commit_request(request) {
            return CommitOutcome::InvalidRequest(reason);
        }

        let (envelope, canonical_raw) = match self.read_canonical() {
            Ok(Some(canonical)) => canonical,
            Ok(None) => return CommitOutcome::InvalidRequest("not-initialized"),
            Err(_) => return CommitOutcome::StorageFailure,
        };

        if let Some(existing) = envelope
            .receipts
            .iter()
            .rev()
            .find(|receipt| receipt.operation_id == request.operation_id)
        {
            if existing.mutation != request.mutation {
                return CommitOutcome::InvalidRequest("mutation-identity-mismatch");
            }

            return CommitOutcome::AlreadyCommitted {
                receipt: existing.clone(),
                revision: envelope.revision,
            };
        }

        let serialized = match serde_json::to_string(request.next_preferences) {
            Ok(serialized) => serialized,
            Err(_) => return CommitOutcome::InvalidRequest("invalid-preferences"),
        };

        if serialized.len() > self.limits.payload_max_bytes {
            return CommitOutcome::PayloadTooLarge {
                byte_length: serialized.len(),
                max_bytes: self.limits.payload_max_bytes,
            };
        }

        if request.expected_revision != envelope.revision {
            return CommitOutcome::RevisionConflict {
                current_revision: envelope.revision,
            };
        }

        if from_webview && !protects_builtin(&envelope.preferences, request) {
            return CommitOutcome::InvalidRequest("suite-protected");
        }
        let active_suite = &envelope.preferences["suiteLibrary"]["activeSuiteId"];
        if active_suite != &request.next_preferences["suiteLibrary"]["activeSuiteId"] {
            if let Some(suite_id) = active_suite.as_str() {
                if crate::commands::chat_turns::check_suite_drained(suite_id).is_err() {
                    return CommitOutcome::InvalidRequest("hosted-suite-turns-active");
                }
            }
        }

        // ZP-2026-0155（0154-A 切片）：CAS 通过之后、canonical 替换之前保全
        // 被移除套组的助理空间身份。保全失败按可重试存储失败中止提交，
        // 不丢掉已有空间身份；无差异提交不做任何额外 I/O。
        if let Some(preserver) = &self.suite_removal_preserver {
            if let Err(error) = preserver(&envelope.preferences, request.next_preferences) {
                diagnostics::append_native_diagnostic_event(
                    "native-preferences-command",
                    "warn",
                    &format!("suite removal preservation failed: {error}"),
                );
                return CommitOutcome::StorageFailure;
            }
        }

        let next_revision = envelope.revision + 1;
        let watermark = envelope
            .revision_watermark
            .unwrap_or(envelope.revision)
            .max(next_revision);
        let committed_at = now_rfc3339();
        let receipt = PreferencesEnvelopeReceipt {
            operation_id: request.operation_id.to_string(),
            mutation: request.mutation.clone(),
            committed_revision: next_revision,
            committed_at: committed_at.clone(),
        };

        let mut receipts = envelope.receipts.clone();
        receipts.push(receipt.clone());
        if receipts.len() > self.limits.receipts_retained {
            let overflow = receipts.len() - self.limits.receipts_retained;
            receipts.drain(..overflow);
        }

        let next_envelope = PreferencesEnvelope {
            schema_version: PREFERENCES_SCHEMA_VERSION,
            revision: next_revision,
            revision_watermark: Some(watermark),
            updated_at: committed_at,
            preferences: request.next_preferences.clone(),
            receipts,
            migration: envelope.migration.clone(),
        };

        // 先保留最近有效备份，再原子替换 canonical；任一步失败都不改变 canonical。
        if write_file_atomically(&self.last_good_path(), &canonical_raw).is_err() {
            return CommitOutcome::StorageFailure;
        }

        let encoded = match serde_json::to_string_pretty(&next_envelope) {
            Ok(encoded) => encoded,
            Err(_) => return CommitOutcome::StorageFailure,
        };
        if write_file_atomically(&self.canonical_path(), &encoded).is_err() {
            return CommitOutcome::StorageFailure;
        }

        self.write_revision_watermark_file(watermark);
        changed(&envelope.preferences, request.next_preferences);

        CommitOutcome::Committed {
            receipt,
            revision: next_revision,
        }
    }

    fn read_legacy_archive(&self) -> Vec<ArchivedCandidateRecord> {
        let directory = self.legacy_directory();
        let entries = match fs::read_dir(&directory) {
            Ok(entries) => entries,
            Err(_) => return Vec::new(),
        };

        let mut records = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }

            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(record) = serde_json::from_str::<ArchivedCandidateRecord>(&raw) {
                    records.push(record);
                }
            }
        }

        records.sort_by(|left, right| {
            left.summary
                .collected_at
                .cmp(&right.summary.collected_at)
                .then_with(|| left.summary.candidate_id.cmp(&right.summary.candidate_id))
        });

        records
    }

    fn archive_candidate(
        &self,
        summary: LegacyCandidateSummary,
        raw: Option<String>,
    ) -> Result<(), ()> {
        let directory = self.legacy_directory();
        if !directory.exists() {
            if fs::create_dir_all(&directory).is_err() {
                return Err(());
            }
            set_owner_only_directory_permissions(&directory);
        }

        let existing = self.read_legacy_archive();
        if existing
            .iter()
            .any(|record| record.summary.candidate_id == summary.candidate_id)
        {
            return Ok(());
        }

        if existing.len() >= self.limits.legacy_candidates_archived_max {
            return Err(());
        }

        let record = ArchivedCandidateRecord {
            summary: summary.clone(),
            raw,
        };
        let encoded = serde_json::to_string(&record).map_err(|_| ())?;
        let path = directory.join(format!("{}.json", summary.candidate_id));
        write_file_atomically(&path, &encoded)
    }

    fn inspect_raw_candidate_with_note(
        &self,
        raw: &str,
        source_category: &str,
        origin_note: Option<&str>,
    ) -> (LegacyCandidateSummary, Option<Value>) {
        let byte_length = raw.len() as u64;
        let mut hasher = Sha256::new();
        hasher.update(raw.as_bytes());
        let content_hash = format!("{:x}", hasher.finalize());
        let parsed: Option<Value> = serde_json::from_str(raw).ok();
        let parsed_object = parsed.as_ref().filter(|value| value.is_object()).cloned();

        let suite_count = parsed_object.as_ref().and_then(|value| {
            value
                .get("suiteLibrary")
                .and_then(|suite_library| suite_library.get("suites"))
                .and_then(|suites| suites.as_array())
                .map(|suites| suites.len() as u64)
        });

        let summary = LegacyCandidateSummary {
            candidate_id: format!(
                "v{}-{}-{}",
                PREFERENCES_LEGACY_MIGRATION_VERSION,
                source_category,
                &content_hash[..16.min(content_hash.len())]
            ),
            source_category: source_category.to_string(),
            content_hash,
            byte_length,
            collected_at: now_rfc3339(),
            parse_status: if parsed_object.is_some() {
                "parsed".to_string()
            } else {
                "invalid-json".to_string()
            },
            suite_count,
            origin_note: origin_note.map(str::to_string),
        };

        (summary, parsed_object)
    }

    fn uninspected_summary(
        &self,
        parse_status: &str,
        source_category: &str,
        byte_length: u64,
    ) -> LegacyCandidateSummary {
        LegacyCandidateSummary {
            candidate_id: format!(
                "v{}-{}-{}-{}",
                PREFERENCES_LEGACY_MIGRATION_VERSION, source_category, parse_status, byte_length
            ),
            source_category: source_category.to_string(),
            content_hash: format!("unavailable:{}:{}", parse_status, byte_length),
            byte_length,
            collected_at: now_rfc3339(),
            parse_status: parse_status.to_string(),
            suite_count: None,
            origin_note: None,
        }
    }

    fn install_initial_envelope(
        &self,
        preferences: &Value,
        marker: Option<PreferencesAppliedCandidateMarker>,
        operation_id: &str,
        fingerprint_source: &str,
    ) -> InitializeDefaultOutcome {
        let committed_at = now_rfc3339();
        let mut preferences = preferences.clone();
        // A missing canonical file may belong to a previously used profile.
        if self.watermark_path().try_exists().unwrap_or(true)
            || self.last_good_path().try_exists().unwrap_or(true)
        {
            if let Some(fields) = preferences.as_object_mut() {
                fields.remove("firstMeetingPending");
            }
        }
        let envelope = PreferencesEnvelope {
            schema_version: PREFERENCES_SCHEMA_VERSION,
            revision: 0,
            revision_watermark: Some(0),
            updated_at: committed_at.clone(),
            preferences,
            receipts: vec![PreferencesEnvelopeReceipt {
                operation_id: operation_id.to_string(),
                mutation: PreferencesMutationIdentity {
                    kind: "legacy-initialize".to_string(),
                    fingerprint: format!("initialize:{}", fingerprint_source),
                    target_suite_id: None,
                },
                committed_revision: 0,
                committed_at,
            }],
            migration: PreferencesMigrationSection {
                version: PREFERENCES_LEGACY_MIGRATION_VERSION,
                applied_candidates: marker.into_iter().collect(),
            },
        };

        let encoded = match serde_json::to_string_pretty(&envelope) {
            Ok(encoded) => encoded,
            Err(_) => return InitializeDefaultOutcome::StorageFailure,
        };

        if write_file_atomically(&self.canonical_path(), &encoded).is_err() {
            return InitializeDefaultOutcome::StorageFailure;
        }

        self.write_revision_watermark_file(0);

        InitializeDefaultOutcome::Ready { revision: 0 }
    }

    /// canonical 未建立时以默认 preferences 初始化（revision 0）；已存在时幂等返回
    /// 现有 revision。legacy localStorage 不再自动采集（ZP-2026-0070）：存量数据经
    /// 控制台「旧设置」手动导入候选文件与显式恢复通道迁移。
    pub(crate) fn initialize_default(
        &self,
        request: &InitializeDefaultRequest<'_>,
    ) -> InitializeDefaultOutcome {
        let _guard = match PREFERENCES_WRITE_LOCK.lock() {
            Ok(guard) => guard,
            Err(_) => return InitializeDefaultOutcome::StorageFailure,
        };
        let _lifecycle_guard = crate::commands::suite_lifecycle::write_guard();

        if !request.install_preferences.is_object() {
            return InitializeDefaultOutcome::StorageFailure;
        }

        let existing = match self.read_canonical() {
            Ok(Some((envelope, _))) => Some(envelope),
            Ok(None) => None,
            // canonical 损坏或未知 schema 时阻止初始化，先走恢复入口。
            Err(_) => return InitializeDefaultOutcome::StorageFailure,
        };

        if let Some(envelope) = existing {
            // canonical 已存在时永远以 canonical 为准：初始化幂等返回现状。
            return InitializeDefaultOutcome::Ready {
                revision: envelope.revision,
            };
        }

        self.install_initial_envelope(
            request.install_preferences,
            None,
            "initialize:defaults",
            "defaults",
        )
    }

    /// canonical 已存在时，新发现且内容不同的 legacy 候选只留档并记录
    /// `legacy-preferences-conflict`（低敏：hash 前缀 / 来源 / 状态 / 套组数）。
    fn record_legacy_conflict_diagnostic(summary: &LegacyCandidateSummary) {
        super::super::diagnostics::append_native_diagnostic_event_with_payload(
            "legacy-preferences",
            "warning",
            "legacy-preferences-conflict",
            Some("content-differs"),
            Some(serde_json::json!({
                "candidateHashPrefix": &summary.content_hash[..16.min(summary.content_hash.len())],
                "sourceCategory": summary.source_category,
                "parseStatus": summary.parse_status,
                "suiteCount": summary.suite_count,
            })),
        );
    }

    /// 登记控制台导入的候选文件（manual-import 来源）：只留档，不初始化 canonical。
    /// 自报 origin 只作说明；hash / 字节数 / 解析状态由 native 重算。
    pub(crate) fn register_manual_import_candidate(
        &self,
        raw: &str,
        origin_note: Option<&str>,
    ) -> ManualImportOutcome {
        let _guard = match PREFERENCES_WRITE_LOCK.lock() {
            Ok(guard) => guard,
            Err(_) => return ManualImportOutcome::StorageFailure,
        };

        if raw.trim().is_empty() {
            return ManualImportOutcome::InvalidRequest {
                reason: "empty-raw",
            };
        }

        let byte_length = raw.len() as u64;
        if byte_length > self.limits.legacy_candidate_max_bytes as u64 {
            // 超限候选只留档摘要，不把未验证正文写入 AppLocalData。
            let summary = self.uninspected_summary("oversized", "manual-import", byte_length);
            if self.archive_candidate(summary, None).is_err() {
                return ManualImportOutcome::StorageFailure;
            }

            return ManualImportOutcome::InvalidRequest {
                reason: "oversized",
            };
        }

        let (summary, _parsed) =
            self.inspect_raw_candidate_with_note(raw, "manual-import", origin_note);
        let already_archived = self
            .read_legacy_archive()
            .iter()
            .any(|record| record.summary.candidate_id == summary.candidate_id);

        if already_archived {
            return ManualImportOutcome::AlreadyArchived { summary };
        }

        if self
            .archive_candidate(summary.clone(), Some(raw.to_string()))
            .is_err()
        {
            return ManualImportOutcome::StorageFailure;
        }

        if let Ok(Some((envelope, _))) = self.read_canonical() {
            let applied = envelope
                .migration
                .applied_candidates
                .iter()
                .any(|marker| marker.candidate_hash == summary.content_hash);
            if !applied {
                Self::record_legacy_conflict_diagnostic(&summary);
            }
        }

        ManualImportOutcome::Archived { summary }
    }

    pub(crate) fn list_legacy_candidates(&self) -> Vec<LegacyCandidateSummary> {
        self.read_legacy_archive()
            .into_iter()
            .map(|record| record.summary)
            .collect()
    }

    /// 读取已登记候选的 raw 原文；仅控制台恢复预览 / 显式恢复流程使用。
    pub(crate) fn read_legacy_candidate_raw(&self, candidate_id: &str) -> Option<String> {
        self.read_legacy_archive()
            .into_iter()
            .find(|record| record.summary.candidate_id == candidate_id)
            .and_then(|record| record.raw)
    }

    /// 显式恢复最近有效备份：损坏原文留存，新 revision 从高水位 + 1 起算，
    /// 旧会话 CAS token 全部失效，恢复本身产生回执。
    pub(crate) fn restore_backup(&self) -> LoadStatus {
        let _guard = match PREFERENCES_WRITE_LOCK.lock() {
            Ok(guard) => guard,
            Err(_) => return LoadStatus::StorageFailure,
        };
        let _lifecycle_guard = crate::commands::suite_lifecycle::write_guard();

        let canonical_path = self.canonical_path();

        if let Ok(Some((envelope, _))) = self.read_canonical() {
            return LoadStatus::Ready {
                revision: envelope.revision,
                preferences: envelope.preferences,
            };
        }

        // 未知 schema 不能误判为损坏并回退旧备份。
        if let Err(CanonicalReadError::UnsupportedSchema(version)) = self.read_canonical() {
            return LoadStatus::UnsupportedSchema {
                schema_version: version,
            };
        }

        let Some(last_good) = self.read_last_good() else {
            return LoadStatus::CorruptNoRecovery;
        };

        // 损坏原文留存为 retention；失败不阻断恢复本身。
        if canonical_path.exists() {
            let retention_path = self.state_dir.join(format!(
                "{}{}.json",
                CORRUPT_RETENTION_PREFIX,
                Utc::now().timestamp_millis().max(0)
            ));
            let _ = fs::rename(&canonical_path, &retention_path);
        }

        let known_watermark = last_good
            .revision_watermark
            .unwrap_or(last_good.revision)
            .max(self.read_revision_watermark_file().unwrap_or(0));
        let restored_revision = known_watermark + 1;
        let committed_at = now_rfc3339();

        let mut receipts = last_good.receipts.clone();
        receipts.push(PreferencesEnvelopeReceipt {
            operation_id: format!("initialize:restore-backup:{}", committed_at),
            mutation: PreferencesMutationIdentity {
                kind: "legacy-initialize".to_string(),
                fingerprint: format!("initialize:restore:{}", last_good.revision),
                target_suite_id: None,
            },
            committed_revision: restored_revision,
            committed_at: committed_at.clone(),
        });
        if receipts.len() > self.limits.receipts_retained {
            let overflow = receipts.len() - self.limits.receipts_retained;
            receipts.drain(..overflow);
        }

        let mut restored_preferences = last_good.preferences.clone();
        if let Some(preferences) = restored_preferences.as_object_mut() {
            preferences.remove("firstMeetingPending");
        }
        let restored = PreferencesEnvelope {
            schema_version: PREFERENCES_SCHEMA_VERSION,
            revision: restored_revision,
            revision_watermark: Some(restored_revision),
            updated_at: committed_at,
            preferences: restored_preferences,
            receipts,
            migration: last_good.migration.clone(),
        };

        let encoded = match serde_json::to_string_pretty(&restored) {
            Ok(encoded) => encoded,
            Err(_) => return LoadStatus::StorageFailure,
        };

        if write_file_atomically(&self.canonical_path(), &encoded).is_err() {
            return LoadStatus::StorageFailure;
        }

        self.write_revision_watermark_file(restored_revision);

        LoadStatus::Ready {
            revision: restored_revision,
            preferences: restored.preferences,
        }
    }
}
