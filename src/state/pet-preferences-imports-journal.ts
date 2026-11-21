import { invoke } from '@tauri-apps/api/core';

/**
 * ZP-2026-0067 Wave 4：`state/imports/` 事务 journal 的 TS 域层。
 *
 * 套组导入、备份恢复与 legacy 内联图片迁移共用：安装资产前登记意图，
 * 阶段推进 prepared → assets-installed → preferences-committed，闭环后
 * finish。启动 reconciliation（bootstrap）先于新导入和 GC：
 * - `committed`（envelope 已含 operationId 回执）→ 保留资产，finish 闭环；
 * - `stale-with-assets`（确认未提交且无引用）→ 用 asset store 管线清理后 finish；
 * - `recovery-required` → 保留现场并记低敏诊断，不得清理。
 */

export type ImportTransactionKind = 'backup-restore' | 'suite-import' | 'suite-package-upgrade' | 'suite-package-restore' | 'legacy-inline-image';

export type ImportReconciliationOutcome =
  | { outcome: 'committed'; transactionId: string; operationId: string }
  | { outcome: 'stale-with-assets'; transactionId: string; assetIds: string[] }
  | { outcome: 'recovery-required'; transactionId: string; reason: string };

export async function beginImportTransaction(input: {
  transactionId: string;
  operationId: string;
  kind: ImportTransactionKind;
  packageIds?: string[];
}): Promise<void> {
  await invoke('preferences_imports_begin', {
    input: {
      transactionId: input.transactionId,
      operationId: input.operationId,
      kind: input.kind,
      packageIds: input.packageIds ?? [],
    },
  });
}

export async function markImportAssetsInstalled(
  transactionId: string,
  assetIds: string[],
): Promise<void> {
  await invoke('preferences_imports_mark_assets_installed', { transactionId, assetIds });
}

export async function markImportPreferencesCommitted(transactionId: string): Promise<void> {
  await invoke('preferences_imports_mark_preferences_committed', { transactionId });
}

export async function finishImportTransaction(transactionId: string, rollback = false): Promise<void> {
  await invoke('preferences_imports_finish', { transactionId, ...(rollback ? { rollback: true } : {}) });
}

export async function reconcileImportTransactions(): Promise<ImportReconciliationOutcome[]> {
  return invoke<ImportReconciliationOutcome[]>('preferences_imports_reconcile');
}
