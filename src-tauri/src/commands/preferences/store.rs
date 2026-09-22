use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// ZP-2026-0067：preferences canonical store 核心（Wave 1）。
///
/// 语义与 TS 侧 `pet-preferences-repository-engine.ts` 保持同一基线：
/// revision / CAS、operationId 幂等回执、最近有效备份、损坏恢复、revision 高水位、
/// legacy 候选留档与 needs-selection。生产路径只由 `app_local_data_dir()` 加固定
/// 相对路径构造；测试通过显式 root（tempdir）注入。
pub(crate) const PREFERENCES_EVENT_REVISION_CHANGED: &str = "preferences-revision-changed";

pub(crate) const PREFERENCES_SCHEMA_VERSION: u64 = 1;
pub(crate) const PREFERENCES_LEGACY_MIGRATION_VERSION: u64 = 1;

const STATE_DIRECTORY: &str = "state";
const CANONICAL_FILE_NAME: &str = "preferences.json";
const LAST_GOOD_FILE_NAME: &str = "preferences.last-good.json";
const WATERMARK_FILE_NAME: &str = "preferences.revision-watermark";
const CORRUPT_RETENTION_PREFIX: &str = "preferences.corrupt-";
const LEGACY_DIRECTORY_NAME: &str = "legacy";

const PREFERENCES_MUTATION_KINDS: &[&str] = &[
    "app-field",
    "suite-field",
    "suite-create",
    "suite-import",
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

pub(crate) enum LegacyCandidateInput<'a> {
    Absent,
    Present {
        raw: &'a str,
        source_category: &'a str,
    },
    Unreadable {
        source_category: &'a str,
    },
    Oversized {
        byte_length: u64,
        source_category: &'a str,
    },
    Selected {
        candidate_id: &'a str,
    },
}

pub(crate) struct InitializeRequest<'a> {
    pub candidate: LegacyCandidateInput<'a>,
    pub install_preferences: &'a Value,
}

#[derive(Debug)]
pub(crate) enum InitializeOutcome {
    Ready {
        revision: u64,
    },
    NeedsSelection {
        pending_candidates: Vec<LegacyCandidateSummary>,
    },
    InvalidLegacy {
        reason: &'static str,
        archived_candidates: Vec<LegacyCandidateSummary>,
    },
    StorageFailure,
}

/// 控制台候选文件导入（manual-import）结果：只登记留档，不初始化 canonical。
#[derive(Debug)]
pub(crate) enum ManualImportOutcome {
    Archived {
        summary: LegacyCandidateSummary,
    },
    AlreadyArchived {
        summary: LegacyCandidateSummary,
    },
    InvalidRequest {
        reason: &'static str,
    },
    StorageFailure,
}

enum CanonicalReadError {
    UnsupportedSchema(u64),
    Corrupt,
    Io,
}

pub(crate) struct PreferencesStore {
    state_dir: PathBuf,
    limits: PreferencesLimits,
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

    temporary
        .persist(path)
        .map(|_| ())
        .map_err(|_| ())
}

impl PreferencesStore {
    pub(crate) fn new(app_data_root: &Path) -> Self {
        Self {
            state_dir: app_data_root.join(STATE_DIRECTORY),
            limits: PreferencesLimits::default(),
        }
    }

    /// 供 isolated test profile / E2E 注入非默认上限；生产路径使用默认值。
    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) fn with_limits(mut self, limits: PreferencesLimits) -> Self {
        self.limits = limits;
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
            return Err(CanonicalReadError::UnsupportedSchema(envelope.schema_version));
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
        let raw = Self::read_raw_bounded(&self.canonical_path(), self.limits.envelope_max_bytes as u64)?;

        match raw {
            None => Ok(None),
            Some(raw) => {
                let envelope = Self::decode_envelope(&raw)?;
                Ok(Some((envelope, raw)))
            }
        }
    }

    fn read_last_good(&self) -> Option<PreferencesEnvelope> {
        let raw = Self::read_raw_bounded(&self.last_good_path(), self.limits.envelope_max_bytes as u64).ok()??;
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
            Err(CanonicalReadError::UnsupportedSchema(version)) => {
                LoadStatus::UnsupportedSchema {
                    schema_version: version,
                }
            }
            Err(CanonicalReadError::Corrupt) | Err(CanonicalReadError::Io) => self.classify_corrupt(),
        }
    }

    /// imports 事务 reconciliation 用：canonical envelope 是否已含该 operationId
    /// 的成功回执（metadata 是否已落盘的证据）。canonical 未建立或损坏视为未提交。
    pub(crate) fn has_committed_operation(&self, operation_id: &str) -> bool {
        match self.read_canonical() {
            Ok(Some((envelope, _))) => envelope
                .receipts
                .iter()
                .any(|receipt| receipt.operation_id == operation_id),
            _ => false,
        }
    }

    /// imports 事务 reconciliation 用：canonical preferences 中出现的 user asset ID
    /// 集合（引用检查的近似下界，正文 JSON 包含即视为被引用）。
    pub(crate) fn canonical_references_asset(&self, asset_id: &str) -> bool {
        match self.read_canonical() {
            Ok(Some((_, raw))) => raw.contains(asset_id),
            _ => false,
        }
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
        let _guard = match PREFERENCES_WRITE_LOCK.lock() {
            Ok(guard) => guard,
            Err(_) => return CommitOutcome::StorageFailure,
        };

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

    fn inspect_raw_candidate(
        &self,
        raw: &str,
        source_category: &str,
    ) -> (LegacyCandidateSummary, Option<Value>) {
        self.inspect_raw_candidate_with_note(raw, source_category, None)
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
            candidate_id: format!("v{}-{}-{}-{}", PREFERENCES_LEGACY_MIGRATION_VERSION, source_category, parse_status, byte_length),
            source_category: source_category.to_string(),
            content_hash: format!("unavailable:{}:{}", parse_status, byte_length),
            byte_length,
            collected_at: now_rfc3339(),
            parse_status: parse_status.to_string(),
            suite_count: None,
            origin_note: None,
        }
    }

    fn pending_candidates(
        &self,
        archive: &[ArchivedCandidateRecord],
        applied_hashes: &dyn Fn(&str) -> bool,
    ) -> Vec<LegacyCandidateSummary> {
        archive
            .iter()
            .filter(|record| !applied_hashes(&record.summary.content_hash))
            .map(|record| record.summary.clone())
            .collect()
    }

    fn install_initial_envelope(
        &self,
        preferences: &Value,
        marker: Option<PreferencesAppliedCandidateMarker>,
        operation_id: &str,
        fingerprint_source: &str,
    ) -> InitializeOutcome {
        let committed_at = now_rfc3339();
        let envelope = PreferencesEnvelope {
            schema_version: PREFERENCES_SCHEMA_VERSION,
            revision: 0,
            revision_watermark: Some(0),
            updated_at: committed_at.clone(),
            preferences: preferences.clone(),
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
            Err(_) => return InitializeOutcome::StorageFailure,
        };

        if write_file_atomically(&self.canonical_path(), &encoded).is_err() {
            return InitializeOutcome::StorageFailure;
        }

        self.write_revision_watermark_file(0);

        InitializeOutcome::Ready { revision: 0 }
    }

    pub(crate) fn initialize(&self, request: &InitializeRequest<'_>) -> InitializeOutcome {
        let _guard = match PREFERENCES_WRITE_LOCK.lock() {
            Ok(guard) => guard,
            Err(_) => return InitializeOutcome::StorageFailure,
        };

        if !request.install_preferences.is_object() {
            return InitializeOutcome::InvalidLegacy {
                reason: "invalid-json",
                archived_candidates: Vec::new(),
            };
        }

        let existing = match self.read_canonical() {
            Ok(Some((envelope, _))) => Some(envelope),
            Ok(None) => None,
            // canonical 损坏或未知 schema 时阻止初始化，先走恢复入口。
            Err(_) => return InitializeOutcome::StorageFailure,
        };

        if let Some(envelope) = existing {
            // canonical 已存在时永远以 canonical 为准；present 候选只留档。
            if let LegacyCandidateInput::Present { raw, source_category } = &request.candidate {
                let (summary, _) = self.inspect_raw_candidate(raw, source_category);
                let already_archived = self
                    .read_legacy_archive()
                    .iter()
                    .any(|record| record.summary.candidate_id == summary.candidate_id);
                if self.archive_candidate(summary.clone(), Some(raw.to_string())).is_err() {
                    return InitializeOutcome::StorageFailure;
                }

                let applied = envelope
                    .migration
                    .applied_candidates
                    .iter()
                    .any(|marker| marker.candidate_hash == summary.content_hash);
                if !already_archived && !applied {
                    Self::record_legacy_conflict_diagnostic(&summary);
                }

                return InitializeOutcome::Ready {
                    revision: envelope.revision,
                };
            }

            return InitializeOutcome::Ready {
                revision: envelope.revision,
            };
        }

        let archive = self.read_legacy_archive();

        match &request.candidate {
            LegacyCandidateInput::Absent => {
                let pending = self.pending_candidates(&archive, &|_| false);
                if !pending.is_empty() {
                    return InitializeOutcome::NeedsSelection {
                        pending_candidates: pending,
                    };
                }

                self.install_initial_envelope(
                    request.install_preferences,
                    None,
                    "initialize:defaults",
                    "defaults",
                )
            }
            LegacyCandidateInput::Present { raw, source_category } => {
                let byte_length = raw.len() as u64;
                if byte_length > self.limits.legacy_candidate_max_bytes as u64 {
                    let summary = self.uninspected_summary("oversized", source_category, byte_length);
                    if self.archive_candidate(summary.clone(), None).is_err() {
                        return InitializeOutcome::StorageFailure;
                    }

                    return InitializeOutcome::InvalidLegacy {
                        reason: "oversized",
                        archived_candidates: vec![summary],
                    };
                }

                let (summary, parsed) = self.inspect_raw_candidate(raw, source_category);
                if self
                    .archive_candidate(summary.clone(), Some(raw.to_string()))
                    .is_err()
                {
                    return InitializeOutcome::StorageFailure;
                }

                let pending: Vec<LegacyCandidateSummary> = archive
                    .iter()
                    .filter(|record| record.summary.candidate_id != summary.candidate_id)
                    .map(|record| record.summary.clone())
                    .collect();

                if parsed.is_none() {
                    return InitializeOutcome::InvalidLegacy {
                        reason: "invalid-json",
                        archived_candidates: vec![summary],
                    };
                }

                if !pending.is_empty() {
                    return InitializeOutcome::NeedsSelection {
                        pending_candidates: {
                            let mut candidates = pending;
                            candidates.push(summary);
                            candidates
                        },
                    };
                }

                let applied_marker = PreferencesAppliedCandidateMarker {
                    candidate_id: summary.candidate_id.clone(),
                    migration_version: PREFERENCES_LEGACY_MIGRATION_VERSION,
                    source_category: summary.source_category.clone(),
                    candidate_hash: summary.content_hash.clone(),
                    applied_revision: 0,
                    applied_at: now_rfc3339(),
                };

                self.install_initial_envelope(
                    request.install_preferences,
                    Some(applied_marker),
                    &format!("initialize:legacy:{}", summary.content_hash),
                    &summary.content_hash,
                )
            }
            LegacyCandidateInput::Unreadable { source_category } => {
                let summary = self.uninspected_summary("unreadable", source_category, 0);
                if self.archive_candidate(summary.clone(), None).is_err() {
                    return InitializeOutcome::StorageFailure;
                }

                InitializeOutcome::InvalidLegacy {
                    reason: "unreadable",
                    archived_candidates: vec![summary],
                }
            }
            LegacyCandidateInput::Oversized {
                byte_length,
                source_category,
            } => {
                let summary = self.uninspected_summary("oversized", source_category, *byte_length);
                if self.archive_candidate(summary.clone(), None).is_err() {
                    return InitializeOutcome::StorageFailure;
                }

                InitializeOutcome::InvalidLegacy {
                    reason: "oversized",
                    archived_candidates: vec![summary],
                }
            }
            LegacyCandidateInput::Selected { candidate_id } => {
                let record = archive
                    .iter()
                    .find(|record| record.summary.candidate_id == *candidate_id);

                let Some(record) = record else {
                    return InitializeOutcome::InvalidLegacy {
                        reason: "unknown-candidate",
                        archived_candidates: Vec::new(),
                    };
                };

                if record.summary.parse_status != "parsed" || record.raw.is_none() {
                    let reason = match record.summary.parse_status.as_str() {
                        "invalid-json" | "parsed" => "invalid-json",
                        "oversized" => "oversized",
                        _ => "unreadable",
                    };

                    return InitializeOutcome::InvalidLegacy {
                        reason,
                        archived_candidates: Vec::new(),
                    };
                }

                let applied_marker = PreferencesAppliedCandidateMarker {
                    candidate_id: record.summary.candidate_id.clone(),
                    migration_version: PREFERENCES_LEGACY_MIGRATION_VERSION,
                    source_category: record.summary.source_category.clone(),
                    candidate_hash: record.summary.content_hash.clone(),
                    applied_revision: 0,
                    applied_at: now_rfc3339(),
                };

                self.install_initial_envelope(
                    request.install_preferences,
                    Some(applied_marker),
                    &format!("initialize:legacy:{}", record.summary.content_hash),
                    &record.summary.content_hash,
                )
            }
        }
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

        let canonical_path = self.canonical_path();

        if let Ok(Some((envelope, _))) = self.read_canonical() {
            return LoadStatus::Ready {
                revision: envelope.revision,
                preferences: envelope.preferences,
            };
        }

        // 未知 schema 不能误判为损坏并回退旧备份。
        if let Err(CanonicalReadError::UnsupportedSchema(version)) = self.read_canonical() {
            return LoadStatus::UnsupportedSchema { schema_version: version };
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

        let restored = PreferencesEnvelope {
            schema_version: PREFERENCES_SCHEMA_VERSION,
            revision: restored_revision,
            revision_watermark: Some(restored_revision),
            updated_at: committed_at,
            preferences: last_good.preferences.clone(),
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
