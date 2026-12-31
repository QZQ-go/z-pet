import { invoke } from '@tauri-apps/api/core';
import { PREFERENCES_KEY } from './pet-preferences-types';
import { refreshBuiltinPet } from './pet-preferences-builtin';
import { sanitizeLegacyPreferencesCandidate } from './pet-preferences-legacy-candidate';
import type { LegacyCandidateSummary, PreferencesSnapshot } from './pet-preferences-repository';
import type { PetPreferencesOperations } from './pet-preferences-service-operations';
import { isBuiltinPetSuite } from './pet-suite-policy';

/**
 * 控制台"旧设置恢复"域层（ZP-2026-0067 Wave 3）。
 *
 * 只有 `pet-console` 窗口被 native 授权调用这些命令（列表 / 读取 / 导入 / 恢复备份）。
 * 候选文件导出 helper 在原 origin 只读单个 `z-pet:preferences` key，不扫描其他 key
 * 或 WebKit 数据。
 */

export type LegacyCandidateImportResult =
  | { status: 'archived'; summary: LegacyCandidateSummary }
  | { status: 'already-archived'; summary: LegacyCandidateSummary }
  | { status: 'invalid-request'; reason: 'empty-raw' | 'oversized' }
  | { status: 'storage-failure' };

export type LegacyCandidateRestoreResult =
  | { status: 'restored' }
  | { status: 'candidate-unavailable' }
  | { status: 'invalid-candidate' }
  | { status: 'conflict' | 'commit-outcome-unknown' | 'storage-failure' | 'not-ready' };

/** 列出已留档候选（来源类别、hash、解析状态、套组数、时间；无正文 / 路径）。 */
export async function listLegacyPreferencesCandidates(): Promise<LegacyCandidateSummary[]> {
  return invoke<LegacyCandidateSummary[]>('preferences_list_legacy_candidates');
}

/** 读取候选留档原文（仅控制台授权；native 以候选 ID 定址，不接受任意路径）。 */
export async function readLegacyPreferencesCandidateRaw(
  candidateId: string,
): Promise<string | null> {
  return invoke<string | null>('preferences_read_legacy_candidate', { candidateId });
}

/**
 * 导入候选文件（manual-import 来源）：只登记留档，不初始化也不覆盖 canonical。
 * 自报 origin 只作说明；hash / 字节数 / 解析状态由 native 重算。
 */
export async function importLegacyPreferencesCandidateFile(input: {
  raw: string;
  originNote?: string;
}): Promise<LegacyCandidateImportResult> {
  const dto = await invoke<
    | { status: 'archived'; summary: LegacyCandidateSummary }
    | { status: 'already-archived'; summary: LegacyCandidateSummary }
    | { status: 'invalid-request'; reason: string }
    | { status: 'storage-failure' }
  >('preferences_import_legacy_candidate', {
    input: { raw: input.raw, originNote: input.originNote || null },
  });

  switch (dto.status) {
    case 'archived':
      return { status: 'archived', summary: dto.summary };
    case 'already-archived':
      return { status: 'already-archived', summary: dto.summary };
    case 'invalid-request':
      return {
        status: 'invalid-request',
        reason: dto.reason === 'oversized' ? 'oversized' : 'empty-raw',
      };
    default:
      return { status: 'storage-failure' };
  }
}

/**
 * 显式恢复已留档候选：读原文 → 同一 sanitize 管线 → 整库替换提交。
 * 提交走 repository CAS，写前保留最近有效备份；冲突时由调用方重新预览。
 */
export async function restoreArchivedLegacyPreferencesCandidate(
  candidateId: string,
  { base, commit }: { base: PreferencesSnapshot; commit: PetPreferencesOperations['replacePreferences'] },
): Promise<LegacyCandidateRestoreResult> {
  const builtin = base.preferences.suiteLibrary.suites.find(isBuiltinPetSuite);
  if (!builtin) return { status: 'not-ready' };

  const raw = await readLegacyPreferencesCandidateRaw(candidateId);
  if (!raw) {
    return { status: 'candidate-unavailable' };
  }

  const sanitized = sanitizeLegacyPreferencesCandidate(raw);
  if (!sanitized) {
    return { status: 'invalid-candidate' };
  }

  // The archived identity may carry another profile's pending memory. Use
  // the local record from the same CAS revision, including its active projection.
  const restored = refreshBuiltinPet({
    ...sanitized,
    suiteLibrary: {
      ...sanitized.suiteLibrary,
      suites: sanitized.suiteLibrary.suites.map(suite => isBuiltinPetSuite(suite) ? builtin : suite),
    },
  });
  const outcome = await commit(restored, { expectedRevision: base.revision });
  if (outcome.status === 'committed' || outcome.status === 'unchanged') {
    return { status: 'restored' };
  }

  return { status: outcome.status };
}

export const LEGACY_PREFERENCES_CANDIDATE_FILE_KIND = 'z-pet-legacy-preferences-candidate';

export interface LegacyPreferencesCandidateFile {
  kind: typeof LEGACY_PREFERENCES_CANDIDATE_FILE_KIND;
  key: string;
  raw: string;
  origin?: string;
  exportedAt: string;
}

/**
 * 原 origin 单 key 只读导出 helper：读取当前 origin 的 `z-pet:preferences` 原文，
 * 生成候选文件内容。候选不存在时返回 null。
 */
export function exportLegacyPreferencesCandidateFile(
  storage: Pick<Storage, 'getItem'> = window.localStorage,
): { fileName: string; content: string } | null {
  const raw = storage.getItem(PREFERENCES_KEY);
  if (raw === null) {
    return null;
  }

  const payload: LegacyPreferencesCandidateFile = {
    kind: LEGACY_PREFERENCES_CANDIDATE_FILE_KIND,
    key: PREFERENCES_KEY,
    raw,
    origin: typeof location !== 'undefined' ? location.origin : undefined,
    exportedAt: new Date().toISOString(),
  };

  return {
    fileName: `z-pet-legacy-preferences-${payload.exportedAt.slice(0, 10)}.json`,
    content: JSON.stringify(payload, null, 2),
  };
}

export type LegacyPreferencesCandidateFileParseResult =
  | { raw: string; originNote?: string }
  | { error: 'invalid-json' | 'not-candidate-file' };

/** 解析候选文件内容：校验 kind 与 raw 字段，拒绝无关 JSON。 */
export function parseLegacyPreferencesCandidateFile(
  text: string,
): LegacyPreferencesCandidateFileParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: 'invalid-json' };
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as { kind?: unknown }).kind !== LEGACY_PREFERENCES_CANDIDATE_FILE_KIND ||
    typeof (parsed as { raw?: unknown }).raw !== 'string'
  ) {
    return { error: 'not-candidate-file' };
  }

  const record = parsed as { raw: string; origin?: unknown };
  return {
    raw: record.raw,
    originNote: typeof record.origin === 'string' && record.origin ? record.origin : undefined,
  };
}
