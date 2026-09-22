import {
  PreferencesRepositoryEngine,
  type PreferencesEnvelopeSlot,
} from './pet-preferences-repository-engine';
import type { PreferencesEnvelope } from './pet-preferences-envelope';
import type {
  LegacyCandidateSummary,
  LegacyPreferencesSourceCategory,
  PetPreferencesRepository,
  PreferencesLoadResult,
} from './pet-preferences-repository';

/**
 * 测试 fake：Wave 0 contract 的机器可判定实现，供 service 迁移（Wave 2）与
 * 迁移协议（Wave 3）的单元测试在不触碰真实用户目录的前提下完整表达冲突、
 * 损坏与回滚行为。
 */
export interface FakePreferencesRepository extends PetPreferencesRepository {
  /** 让下一次 load 在读取结果后暂停，构造“订阅已注册、load 未返回”的初始化竞态。 */
  holdNextLoad(): void;
  releaseHeldLoad(): void;
  setNextCommitFault(fault: 'storage-failure' | 'commit-outcome-unknown' | null): void;
  /** 用任意原文覆盖 canonical（损坏 / 未知 schema 注入）。 */
  writeCanonicalRaw(raw: string): void;
  restoreLastGoodBackup(): PreferencesLoadResult;
  registerLegacyCandidate(
    raw: string,
    sourceCategory: LegacyPreferencesSourceCategory,
  ): LegacyCandidateSummary;
  archivedCandidateSummaries(): LegacyCandidateSummary[];
  readDecodedEnvelope(): PreferencesEnvelope | null;
  corruptRetentionEntries(): string[];
  emitRevisionForTests(revision: number): void;
}

export function createFakePreferencesRepository(options?: {
  now?: () => string;
  payloadLimitBytes?: number;
  candidateLimitBytes?: number;
  candidateArchiveLimit?: number;
}): FakePreferencesRepository {
  let canonicalRaw: string | null = null;
  let lastGoodRaw: string | null = null;
  let archiveRaw: string | null = null;
  let revisionWatermark: number | null = null;
  const corruptRetentionEntries: string[] = [];

  const slot: PreferencesEnvelopeSlot = {
    readCanonicalRaw: () => canonicalRaw,
    writeCanonicalRaw: (raw) => {
      canonicalRaw = raw;
    },
    readLastGoodRaw: () => lastGoodRaw,
    writeLastGoodRaw: (raw) => {
      lastGoodRaw = raw;
    },
    readArchiveRaw: () => archiveRaw,
    writeArchiveRaw: (raw) => {
      archiveRaw = raw;
    },
    writeCorruptRetention: (raw) => {
      corruptRetentionEntries.push(raw);
    },
    readRevisionWatermark: () => revisionWatermark,
    writeRevisionWatermark: (value) => {
      revisionWatermark = value;
    },
  };

  const engine = new PreferencesRepositoryEngine({
    kind: 'test-fake',
    slot,
    ...options,
  });

  let releaseHeldLoad: (() => void) | null = null;

  return {
    kind: engine.kind,
    load: () => engine.load(),
    initializeFromLegacy: (candidate) => engine.initializeFromLegacy(candidate),
    commit: (request) => engine.commit(request),
    loadAndSubscribe: (listener) => engine.loadAndSubscribe(listener),
    holdNextLoad() {
      let resolve: () => void = () => {};
      const held = new Promise<void>((heldResolve) => {
        resolve = heldResolve;
      });
      releaseHeldLoad = resolve;
      engine.setLoadInterceptor(async (result) => {
        await held;
        engine.setLoadInterceptor(null);
        return result;
      });
    },
    releaseHeldLoad() {
      releaseHeldLoad?.();
      releaseHeldLoad = null;
    },
    setNextCommitFault(fault) {
      engine.setNextCommitFault(fault);
    },
    writeCanonicalRaw(raw) {
      engine.writeCanonicalRawForTests(raw);
    },
    restoreLastGoodBackup: () => engine.restoreLastGoodBackup(),
    registerLegacyCandidate: (raw, sourceCategory) =>
      engine.registerLegacyCandidate(raw, sourceCategory),
    archivedCandidateSummaries: () => engine.archivedCandidateSummaries(),
    readDecodedEnvelope: () => engine.readDecodedCanonical()?.envelope ?? null,
    corruptRetentionEntries: () => [...corruptRetentionEntries],
    emitRevisionForTests: (revision) => engine.emitRevision(revision),
  };
}
