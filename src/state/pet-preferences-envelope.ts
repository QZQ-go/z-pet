import type { PetPreferences } from './pet-preferences-types';
import {
  PREFERENCES_ENVELOPE_SCHEMA_VERSION,
  PREFERENCES_RECEIPT_RETAINED_COUNT,
  type LegacyPreferencesSourceCategory,
  type PreferencesMutationIdentity,
  type PreferencesMutationKind,
} from './pet-preferences-repository';

/**
 * preferences canonical 文件的版本化 envelope（Wave 0 固定的磁盘 DTO）。
 * native repository 是唯一写入者；renderer 不直接解析磁盘 envelope（测试与
 * browser-sandbox 复用本 codec 表达同一规则）。
 *
 * 原子性要求（native 实现遵守）：
 * - 写锁内 read / validate / CAS / write，同目录临时文件 + flush/sync + atomic rename；
 * - 每次成功提交前把当前有效 canonical 备份为 `state/preferences.last-good.json`；
 * - 损坏 canonical 原地保留并返回 recovery-required，显式恢复时才改名留存
 *   （`state/preferences.corrupt-<epoch-ms>.json`），恢复作为新提交产生回执。
 */

export interface PreferencesEnvelopeReceipt {
  operationId: string;
  mutation: PreferencesMutationIdentity;
  committedRevision: number;
  committedAt: string;
}

export interface PreferencesAppliedCandidateMarker {
  candidateId: string;
  migrationVersion: number;
  sourceCategory: LegacyPreferencesSourceCategory;
  candidateHash: string;
  appliedRevision: number;
  appliedAt: string;
}

export interface PreferencesEnvelope {
  schemaVersion: number;
  revision: number;
  /**
   * revision 高水位：始终 ≥ revision。恢复备份时新 revision 从高水位 + 1 起算，
   * 保证旧会话的 CAS token（含损坏 canonical 里不可读的更高 revision）失效。
   */
  revisionWatermark?: number;
  updatedAt: string;
  preferences: PetPreferences;
  receipts: PreferencesEnvelopeReceipt[];
  migration: {
    version: number;
    appliedCandidates: PreferencesAppliedCandidateMarker[];
  };
}

export type PreferencesEnvelopeDecodeResult =
  | { status: 'ok'; envelope: PreferencesEnvelope }
  | { status: 'unsupported-schema'; schemaVersion: number }
  | { status: 'corrupt'; reason: 'invalid-json' | 'invalid-shape' };

function isPositiveIntegerString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function decodeMutation(value: unknown): PreferencesMutationIdentity | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }

  const record = value as Record<string, unknown>;
  const kind = record.kind;
  const fingerprint = record.fingerprint;

  if (typeof kind !== 'string' || typeof fingerprint !== 'string' || fingerprint.length === 0) {
    return null;
  }

  if (
    record.targetSuiteId !== undefined &&
    (typeof record.targetSuiteId !== 'string' || record.targetSuiteId.length === 0)
  ) {
    return null;
  }

  return {
    kind: kind as PreferencesMutationKind,
    ...(record.targetSuiteId !== undefined
      ? { targetSuiteId: record.targetSuiteId as string }
      : {}),
    fingerprint,
  };
}

function decodeReceipt(value: unknown): PreferencesEnvelopeReceipt | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }

  const record = value as Record<string, unknown>;
  const operationId = record.operationId;
  const mutation = decodeMutation(record.mutation);
  const committedRevision = record.committedRevision;
  const committedAt = record.committedAt;

  if (
    !isPositiveIntegerString(operationId) ||
    !mutation ||
    typeof committedRevision !== 'number' ||
    !Number.isInteger(committedRevision) ||
    committedRevision < 0 ||
    typeof committedAt !== 'string'
  ) {
    return null;
  }

  return {
    operationId,
    mutation,
    committedRevision,
    committedAt,
  };
}

function decodeAppliedCandidate(value: unknown): PreferencesAppliedCandidateMarker | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }

  const record = value as Record<string, unknown>;

  if (
    !isPositiveIntegerString(record.candidateId) ||
    typeof record.migrationVersion !== 'number' ||
    !Number.isInteger(record.migrationVersion) ||
    record.migrationVersion < 1 ||
    typeof record.sourceCategory !== 'string' ||
    !isPositiveIntegerString(record.candidateHash) ||
    typeof record.appliedRevision !== 'number' ||
    !Number.isInteger(record.appliedRevision) ||
    record.appliedRevision < 0 ||
    typeof record.appliedAt !== 'string'
  ) {
    return null;
  }

  return {
    candidateId: record.candidateId,
    migrationVersion: record.migrationVersion,
    sourceCategory: record.sourceCategory as LegacyPreferencesSourceCategory,
    candidateHash: record.candidateHash,
    appliedRevision: record.appliedRevision,
    appliedAt: record.appliedAt,
  };
}

export function decodePreferencesEnvelope(raw: string): PreferencesEnvelopeDecodeResult {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: 'corrupt', reason: 'invalid-json' };
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { status: 'corrupt', reason: 'invalid-shape' };
  }

  const record = parsed as Record<string, unknown>;
  const schemaVersion = record.schemaVersion;

  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 1) {
    return { status: 'corrupt', reason: 'invalid-shape' };
  }

  if (schemaVersion > PREFERENCES_ENVELOPE_SCHEMA_VERSION) {
    return { status: 'unsupported-schema', schemaVersion };
  }

  const revision = record.revision;
  const updatedAt = record.updatedAt;
  const preferences = record.preferences;
  const receipts = record.receipts;
  const migration = record.migration;

  if (
    typeof revision !== 'number' ||
    !Number.isInteger(revision) ||
    revision < 0 ||
    typeof updatedAt !== 'string' ||
    preferences === null ||
    typeof preferences !== 'object' ||
    !Array.isArray(receipts) ||
    migration === null ||
    typeof migration !== 'object'
  ) {
    return { status: 'corrupt', reason: 'invalid-shape' };
  }

  const decodedReceipts: PreferencesEnvelopeReceipt[] = [];
  for (const entry of receipts) {
    const decodedReceipt = decodeReceipt(entry);
    if (!decodedReceipt) {
      return { status: 'corrupt', reason: 'invalid-shape' };
    }
    decodedReceipts.push(decodedReceipt);
  }

  const migrationRecord = migration as Record<string, unknown>;
  if (
    typeof migrationRecord.version !== 'number' ||
    !Number.isInteger(migrationRecord.version) ||
    migrationRecord.version < 1 ||
    !Array.isArray(migrationRecord.appliedCandidates)
  ) {
    return { status: 'corrupt', reason: 'invalid-shape' };
  }

  const appliedCandidates: PreferencesAppliedCandidateMarker[] = [];
  for (const entry of migrationRecord.appliedCandidates) {
    const marker = decodeAppliedCandidate(entry);
    if (!marker) {
      return { status: 'corrupt', reason: 'invalid-shape' };
    }
    appliedCandidates.push(marker);
  }

  const revisionWatermark = record.revisionWatermark;
  if (
    revisionWatermark !== undefined &&
    (typeof revisionWatermark !== 'number' ||
      !Number.isInteger(revisionWatermark) ||
      revisionWatermark < revision)
  ) {
    return { status: 'corrupt', reason: 'invalid-shape' };
  }

  return {
    status: 'ok',
    envelope: {
      schemaVersion,
      revision,
      ...(revisionWatermark !== undefined ? { revisionWatermark } : {}),
      updatedAt,
      preferences: preferences as PetPreferences,
      receipts: decodedReceipts,
      migration: {
        version: migrationRecord.version as number,
        appliedCandidates,
      },
    },
  };
}

export function encodePreferencesEnvelope(envelope: PreferencesEnvelope): string {
  return JSON.stringify(envelope, null, 2);
}

/** 只保留最近 N 条成功回执；去重保证以保留窗口为界。 */
export function trimPreferencesEnvelopeReceipts(
  receipts: PreferencesEnvelopeReceipt[],
): PreferencesEnvelopeReceipt[] {
  if (receipts.length <= PREFERENCES_RECEIPT_RETAINED_COUNT) {
    return receipts;
  }

  return receipts.slice(receipts.length - PREFERENCES_RECEIPT_RETAINED_COUNT);
}
