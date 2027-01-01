import { sanitizePetPreferences } from './pet-preferences-migration';
import { parseStoredPetPreferencesCandidate } from './pet-preferences-storage';
import type { PetPreferences } from './pet-preferences-types';
import {
  computePreferencesMutationFingerprint,
  PREFERENCES_LEGACY_MIGRATION_VERSION,
  type LegacyCandidateSummary,
  type LegacyPreferencesSourceCategory,
} from './pet-preferences-repository';

/**
 * legacy localStorage 候选的纯函数处理边界（Wave 0 固定）。
 *
 * - 候选 raw 原文在留档前不做 sanitize；本模块只在“被选为初始化来源”时才运行 codec。
 * - 候选 hash 在 TS 层使用 FNV-1a 64 作为实现内身份；生产 native repository 必须对
 *   raw 字节重算 SHA-256 并以其结果为准，renderer 自报 hash 不作为可信身份。
 * - 候选去重键为 `(migrationVersion, sourceCategory, hash)`；`appliedRevision` 是结果
 *   字段，不参与去重。
 */

export function sanitizeLegacyPreferencesCandidate(raw: string): PetPreferences | null {
  // 与 native inspect 口径一致：只有 JSON 对象才是有效候选；字符串 / 数组 / null
  // 不进入 codec，避免把坏候选静默 sanitize 成默认值。
  let inspected: unknown;
  try {
    inspected = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof inspected !== 'object' || inspected === null || Array.isArray(inspected)) {
    return null;
  }

  const parsedCandidate = parseStoredPetPreferencesCandidate(raw);

  if (!parsedCandidate) {
    return null;
  }

  return sanitizePetPreferences({ ...parsedCandidate, firstMeetingPending: undefined });
}

export function computeLegacyCandidateContentHash(raw: string): string {
  return computePreferencesMutationFingerprint(raw);
}

const legacyCandidateTextEncoder = new TextEncoder();

/** 候选大小一律按 UTF-8 字节计，与 native 侧 SHA-256 输入的字节口径一致。 */
export function measureLegacyCandidateBytes(raw: string): number {
  return legacyCandidateTextEncoder.encode(raw).length;
}

export function createLegacyCandidateId(
  sourceCategory: LegacyPreferencesSourceCategory,
  contentHash: string,
): string {
  return `${PREFERENCES_LEGACY_MIGRATION_VERSION}:${sourceCategory}:${contentHash}`;
}

export function createLegacyCandidateSummary(options: {
  sourceCategory: LegacyPreferencesSourceCategory;
  collectedAt: string;
  byteLength: number;
  parseStatus: LegacyCandidateSummary['parseStatus'];
  /** 参与身份的原文；不可读 / 超限时用长度派生占位身份，保证摘要仍可登记。 */
  raw?: string | null;
  suiteCount?: number | null;
}): LegacyCandidateSummary {
  const contentHash = computeLegacyCandidateContentHash(
    options.raw ?? `unavailable:${options.byteLength}`,
  );

  return {
    candidateId: createLegacyCandidateId(options.sourceCategory, contentHash),
    sourceCategory: options.sourceCategory,
    contentHash,
    byteLength: options.byteLength,
    collectedAt: options.collectedAt,
    parseStatus: options.parseStatus,
    suiteCount: options.suiteCount ?? null,
  };
}

export interface InspectedLegacyCandidate {
  summary: LegacyCandidateSummary;
  preferences: PetPreferences | null;
}

/** 检查候选原文并产出摘要；`invalid-json` 候选不产生 preferences。 */
export function inspectLegacyCandidate(
  raw: string,
  sourceCategory: LegacyPreferencesSourceCategory,
  collectedAt: string,
): InspectedLegacyCandidate {
  const preferences = sanitizeLegacyPreferencesCandidate(raw);

  return {
    summary: createLegacyCandidateSummary({
      sourceCategory,
      collectedAt,
      byteLength: measureLegacyCandidateBytes(raw),
      parseStatus: preferences ? 'parsed' : 'invalid-json',
      raw,
      suiteCount: preferences ? preferences.suiteLibrary.suites.length : null,
    }),
    preferences,
  };
}
