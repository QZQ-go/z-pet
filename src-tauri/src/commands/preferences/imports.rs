use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use super::store::{CanonicalEvidence, PreferencesStore};

/// ZP-2026-0067 Wave 4：`state/imports/` 事务 journal。
///
/// 套组导入、备份恢复与 legacy 内联图片迁移共用的事务回执：安装资产前先
/// 持久化意图（transactionId、operationId、package/suite 身份与本事务拥有的
/// asset 清单），阶段推进 `prepared → assets-installed → preferences-committed
/// → finished`。启动 reconciliation 先于新导入和 GC：
///
/// - envelope 已含该 operationId 的成功回执（即使阶段停在 assets-installed）
///   → 视为已提交，补齐事务闭环并保留所有被引用资产；
/// - 确认未提交 → 仅清理本事务拥有且无当前引用的新增资产，然后删除事务；
/// - 结果未知或清理失败 → 保留现场并报告 `recovery-required`，不得根据
///   一次 I/O 失败删除资产。
const IMPORTS_DIRECTORY_NAME: &str = "imports";
const IMPORT_TRANSACTIONS_MAX: usize = 64;
static IMPORTS_LOCK: Mutex<()> = Mutex::new(());

fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339()
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum ImportTransactionStage {
    Prepared,
    AssetsInstalled,
    PreferencesCommitted,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImportTransaction {
    pub transaction_id: String,
    pub operation_id: String,
    /// `backup-restore` / `suite-import` / `legacy-inline-image`；仅诊断用途。
    pub kind: String,
    pub package_ids: Vec<String>,
    pub asset_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub memory_entries: Vec<ImportMemoryEntry>,
    pub stage: ImportTransactionStage,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImportMemoryEntry {
    pub suite_id: String,
    pub last_change_id: String,
}

#[derive(Serialize, Clone, Debug)]
// tag 用 kebab-case；字段必须序列化为 camelCase，与 TS 域层
// `ImportReconciliationOutcome` 契约一致（snake_case 会让 bootstrap 的
// reconciliation 处理抛 TypeError，见 docs/records 对应修复记录）。
#[serde(
    tag = "outcome",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub(crate) enum ImportReconciliationResult {
    /// envelope 已含成功回执：事务闭环。调用方确认后 finish 删除 journal 条目。
    Committed {
        transaction_id: String,
        operation_id: String,
    },
    /// 确认未提交且无 canonical 引用：调用方可安全清理这些资产，成功后 finish。
    StaleWithAssets {
        transaction_id: String,
        asset_ids: Vec<String>,
    },
    /// 结果未知（canonical 不可读）或资产已被引用：现场保留，不得清理。
    RecoveryRequired {
        transaction_id: String,
        reason: String,
    },
}

pub(crate) struct ImportTransactionStore {
    directory: PathBuf,
    preferences: PreferencesStore,
}

impl ImportTransactionStore {
    /// 导入 journal 与 canonical 同在 `<data>/suite-library/` 下。
    pub(crate) fn new(data_root: &std::path::Path) -> Self {
        Self {
            directory: crate::profile::suite_library_directory(data_root)
                .join(IMPORTS_DIRECTORY_NAME),
            preferences: PreferencesStore::new(data_root),
        }
    }

    fn transaction_path(&self, transaction_id: &str) -> Option<PathBuf> {
        if !is_safe_transaction_id(transaction_id) {
            return None;
        }
        Some(self.directory.join(format!("{}.json", transaction_id)))
    }

    fn read_all(&self) -> Vec<ImportTransaction> {
        let entries = match fs::read_dir(&self.directory) {
            Ok(entries) => entries,
            Err(_) => return Vec::new(),
        };

        let mut transactions = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(transaction) = serde_json::from_str::<ImportTransaction>(&raw) {
                    transactions.push(transaction);
                }
            }
        }

        transactions.sort_by(|left, right| left.created_at.cmp(&right.created_at));
        transactions
    }

    fn write(&self, transaction: &ImportTransaction) -> Result<(), ()> {
        let path = self
            .transaction_path(&transaction.transaction_id)
            .ok_or(())?;

        if !self.directory.exists() {
            fs::create_dir_all(&self.directory).map_err(|_| ())?;
        }

        let encoded = serde_json::to_string(transaction).map_err(|_| ())?;
        use std::io::Write;
        let mut temporary = tempfile::NamedTempFile::new_in(&self.directory).map_err(|_| ())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            temporary
                .as_file()
                .set_permissions(fs::Permissions::from_mode(0o600))
                .map_err(|_| ())?;
        }
        temporary.write_all(encoded.as_bytes()).map_err(|_| ())?;
        temporary.as_file().sync_all().map_err(|_| ())?;
        #[cfg(windows)]
        {
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::Win32::Storage::FileSystem::{
                MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
            };
            let source: Vec<u16> = temporary
                .path()
                .as_os_str()
                .encode_wide()
                .chain(Some(0))
                .collect();
            let target: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
            if unsafe {
                MoveFileExW(
                    source.as_ptr(),
                    target.as_ptr(),
                    MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
                )
            } == 0
            {
                return Err(());
            }
            drop(temporary);
        }
        #[cfg(not(windows))]
        temporary.persist(&path).map_err(|_| ())?;
        #[cfg(unix)]
        fs::File::open(&self.directory)
            .and_then(|directory| directory.sync_all())
            .map_err(|_| ())?;
        Ok(())
    }

    fn remove(&self, transaction_id: &str) -> Result<(), ()> {
        let path = self.transaction_path(transaction_id).ok_or(())?;
        match fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(()),
        }
    }

    /// 登记导入意图：先落盘意图，再开始安装资产。
    pub(crate) fn begin(
        &self,
        mut transaction: ImportTransaction,
    ) -> Result<ImportTransaction, ()> {
        let _lock = IMPORTS_LOCK.lock().map_err(|_| ())?;
        let path = self
            .transaction_path(&transaction.transaction_id)
            .ok_or(())?;
        if path.try_exists().map_err(|_| ())? {
            return Err(());
        }
        transaction.stage = ImportTransactionStage::Prepared;
        transaction.created_at = now_rfc3339();
        transaction.updated_at = transaction.created_at.clone();
        transaction.asset_ids.clear();
        transaction.memory_entries.clear();

        if self.read_all().len() >= IMPORT_TRANSACTIONS_MAX {
            return Err(());
        }

        self.write(&transaction)?;
        Ok(transaction)
    }

    /// 资产安装完成：记录本事务拥有的 asset 清单。
    pub(crate) fn mark_assets_installed(
        &self,
        transaction_id: &str,
        asset_ids: Vec<String>,
    ) -> Result<(), ()> {
        let _lock = IMPORTS_LOCK.lock().map_err(|_| ())?;
        let mut transaction = self.find(transaction_id).ok_or(())?;
        transaction.stage = ImportTransactionStage::AssetsInstalled;
        transaction.asset_ids = asset_ids;
        transaction.updated_at = now_rfc3339();
        self.write(&transaction)
    }

    /// preferences CAS 已确认：metadata 落盘的证据链补齐。
    pub(crate) fn mark_preferences_committed(&self, transaction_id: &str) -> Result<(), ()> {
        let _lock = IMPORTS_LOCK.lock().map_err(|_| ())?;
        let mut transaction = self.find(transaction_id).ok_or(())?;
        transaction.stage = ImportTransactionStage::PreferencesCommitted;
        transaction.updated_at = now_rfc3339();
        self.write(&transaction)
    }

    /// 事务闭环（成功或已补偿回滚后调用）：删除 journal 条目。
    pub(crate) fn finish(&self, transaction_id: &str) -> Result<(), ()> {
        let _lock = IMPORTS_LOCK.lock().map_err(|_| ())?;
        self.remove(transaction_id)
    }

    pub(crate) fn find(&self, transaction_id: &str) -> Option<ImportTransaction> {
        let path = self.transaction_path(transaction_id)?;
        let raw = fs::read_to_string(path).ok()?;
        serde_json::from_str(&raw).ok()
    }

    /// Missing is idempotent; unreadable/corrupt recovery evidence is not missing.
    /// Private-memory finalization must preserve the scene on an unknown result.
    pub(crate) fn find_checked(
        &self,
        transaction_id: &str,
    ) -> Result<Option<ImportTransaction>, ()> {
        let path = self.transaction_path(transaction_id).ok_or(())?;
        let name = path.file_name().ok_or(())?;
        let pinned = match crate::commands::assistant::PinnedTextResource::prepare(
            &self.directory,
            std::path::Path::new(name),
        ) {
            Ok(pinned) => pinned,
            Err("not-found") => return Ok(None),
            Err(_) => return Err(()),
        };
        let raw = pinned.read(16 * 1024 * 1024).map_err(|_| ())?;
        let transaction: ImportTransaction = serde_json::from_slice(&raw).map_err(|_| ())?;
        if transaction.transaction_id != transaction_id {
            return Err(());
        }
        Ok(Some(transaction))
    }

    /// Memory intent must be durable before creating any unpublished MEMORY.md.
    pub(crate) fn stage_memory(
        &self,
        transaction_id: &str,
        entries: Vec<ImportMemoryEntry>,
    ) -> Result<(), ()> {
        let _lock = IMPORTS_LOCK.lock().map_err(|_| ())?;
        let mut transaction = self.find(transaction_id).ok_or(())?;
        if transaction.kind != "backup-restore" || !transaction.memory_entries.is_empty() {
            return Err(());
        }
        transaction.memory_entries = entries;
        transaction.updated_at = now_rfc3339();
        self.write(&transaction)
    }

    pub(crate) fn memory_was_published(&self, transaction: &ImportTransaction) -> Result<bool, ()> {
        if transaction.stage == ImportTransactionStage::PreferencesCommitted {
            return Ok(true);
        }
        match self
            .preferences
            .has_committed_operation(&transaction.operation_id)
        {
            CanonicalEvidence::Confirmed => Ok(true),
            CanonicalEvidence::Absent => Ok(false),
            CanonicalEvidence::Unknown => Err(()),
        }
    }

    /// 启动 reconciliation：先于新导入与 GC 执行。
    pub(crate) fn reconcile(&self) -> Vec<ImportReconciliationResult> {
        self.read_all()
            .into_iter()
            .map(|transaction| self.reconcile_one(transaction))
            .collect()
    }

    fn reconcile_one(&self, transaction: ImportTransaction) -> ImportReconciliationResult {
        // 已确认 preferences-committed：journal 阶段本身就是 metadata 已落盘的
        // 证据，保留资产（不依赖 canonical 可读）。
        if transaction.stage == ImportTransactionStage::PreferencesCommitted {
            return ImportReconciliationResult::Committed {
                transaction_id: transaction.transaction_id,
                operation_id: transaction.operation_id,
            };
        }

        // envelope 回执已含 operationId（"CAS 后、通知前"强杀）：已提交，保留资产。
        // ZP-2026-0151 N2：canonical 损坏 / I/O 失败 / 不支持 schema / 缺失但仍有
        // 恢复材料时提交状态未知，不得当作未提交进入清理路径。
        match self
            .preferences
            .has_committed_operation(&transaction.operation_id)
        {
            CanonicalEvidence::Confirmed => {
                return ImportReconciliationResult::Committed {
                    transaction_id: transaction.transaction_id,
                    operation_id: transaction.operation_id,
                };
            }
            CanonicalEvidence::Unknown => {
                return ImportReconciliationResult::RecoveryRequired {
                    transaction_id: transaction.transaction_id,
                    reason: "canonical-unreadable".to_string(),
                };
            }
            CanonicalEvidence::Absent => {}
        }

        // 确认未提交：判断本事务资产是否被 canonical 引用。已被引用，或引用
        // 状态未知（读取失败等），都保留现场，不得进入可删除分类。
        for asset_id in &transaction.asset_ids {
            match self.preferences.canonical_references_asset(asset_id) {
                CanonicalEvidence::Confirmed => {
                    return ImportReconciliationResult::RecoveryRequired {
                        transaction_id: transaction.transaction_id,
                        reason: "assets-referenced-without-commit".to_string(),
                    };
                }
                CanonicalEvidence::Unknown => {
                    return ImportReconciliationResult::RecoveryRequired {
                        transaction_id: transaction.transaction_id,
                        reason: "asset-reference-status-unknown".to_string(),
                    };
                }
                CanonicalEvidence::Absent => {}
            }
        }

        ImportReconciliationResult::StaleWithAssets {
            transaction_id: transaction.transaction_id,
            asset_ids: transaction.asset_ids,
        }
    }
}

fn is_safe_transaction_id(transaction_id: &str) -> bool {
    !transaction_id.is_empty()
        && transaction_id.len() <= 128
        && transaction_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
}
