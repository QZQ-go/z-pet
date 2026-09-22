import { createDefaultPetPreferences } from './pet-preferences-defaults';
import {
  decodePreferencesEnvelope,
  encodePreferencesEnvelope,
  trimPreferencesEnvelopeReceipts,
  type PreferencesAppliedCandidateMarker,
  type PreferencesEnvelope,
  type PreferencesEnvelopeReceipt,
} from './pet-preferences-envelope';
import {
  inspectLegacyCandidate,
  measureLegacyCandidateBytes,
  sanitizeLegacyPreferencesCandidate,
} from './pet-preferences-legacy-candidate';
import {
  isSamePreferencesMutationIdentity,
  PREFERENCES_ENVELOPE_SCHEMA_VERSION,
  PREFERENCES_LEGACY_CANDIDATE_MAX_ARCHIVED,
  PREFERENCES_LEGACY_CANDIDATE_MAX_BYTES,
  PREFERENCES_LEGACY_MIGRATION_VERSION,
  PREFERENCES_MAX_COMMIT_PAYLOAD_BYTES,
  PREFERENCES_MAX_ENVELOPE_BYTES,
  runPreferencesLoadAndSubscribe,
  validatePreferencesCommitRequest,
  type LegacyCandidateSummary,
  type LegacyPreferencesCandidate,
  type LegacyPreferencesSourceCategory,
  type PetPreferencesRepository,
  type PreferencesCommitRequest,
  type PreferencesCommitResult,
  type PreferencesInitializationResult,
  type PreferencesLoadResult,
  type PreferencesRepositoryKind,
  type PreferencesRevisionEvent,
  type PreferencesSubscriptionResult,
} from './pet-preferences-repository';
import type { PetPreferences } from './pet-preferences-types';

/**
 * TS 侧仓库共享引擎：以单槽 envelope 存储（内存 fake 或 browser sandbox localStorage）
 * 实现任务书固定的 load / initializeFromLegacy / commit / loadAndSubscribe 语义。
 * 桌面 tauri-app-data repository 的 CAS 与幂等在 Rust 侧实现（Wave 1），语义以本引擎
 * 与 contract 测试为共同基线。
 *
 * 线程模型：单事件循环内 run-to-completion。所有决策（读 envelope → 校验 → CAS → 写）
 * 在同步段内完成，await 只出现在方法入口，保证 JS 引擎内的原子性。
 */

export interface PreferencesEnvelopeSlot {
  readCanonicalRaw(): string | null;
  writeCanonicalRaw(raw: string): void;
  readLastGoodRaw(): string | null;
  writeLastGoodRaw(raw: string): void;
  readArchiveRaw(): string | null;
  writeArchiveRaw(raw: string): void;
  /** 显式恢复时留存损坏原文；可选能力，fake 与 browser sandbox 都提供。 */
  writeCorruptRetention?(raw: string): void;
  /**
   * 独立 revision 高水位（可选能力）：每次成功提交同步推进；canonical 损坏时
   * 该值仍可读，恢复据此保证新 revision 严格高于历史任何 revision。
   */
  readRevisionWatermark?(): number | null;
  writeRevisionWatermark?(value: number): void;
}

interface ArchivedCandidateRecord {
  summary: LegacyCandidateSummary;
  raw: string | null;
}

interface DecodedCanonical {
  envelope: PreferencesEnvelope;
  raw: string;
}

const engineTextEncoder = new TextEncoder();

function measureUtf8Bytes(value: string): number {
  return engineTextEncoder.encode(value).length;
}

function decodeArchiveRecords(raw: string | null): ArchivedCandidateRecord[] {
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter((entry): entry is ArchivedCandidateRecord => {
      if (entry === null || typeof entry !== 'object') {
        return false;
      }
      const record = entry as Record<string, unknown>;
      return (
        record.summary !== null &&
        typeof record.summary === 'object' &&
        typeof (record.summary as Record<string, unknown>).candidateId === 'string' &&
        (record.raw === null || typeof record.raw === 'string')
      );
    });
  } catch {
    return [];
  }
}

function encodeArchiveRecords(records: ArchivedCandidateRecord[]): string {
  return JSON.stringify(records);
}

function createInitializationReceipt(
  operationId: string,
  fingerprintSource: string,
  now: string,
): PreferencesEnvelopeReceipt {
  return {
    operationId,
    mutation: {
      kind: 'legacy-initialize',
      fingerprint: `initialize:${fingerprintSource}`,
    },
    committedRevision: 0,
    committedAt: now,
  };
}

export class PreferencesRepositoryEngine implements PetPreferencesRepository {
  readonly kind: PreferencesRepositoryKind;

  private readonly slot: PreferencesEnvelopeSlot;
  private readonly now: () => string;
  private readonly payloadLimitBytes: number;
  private readonly candidateLimitBytes: number;
  private readonly candidateArchiveLimit: number;
  private readonly revisionListeners = new Set<(event: PreferencesRevisionEvent) => void>();
  private loadInterceptor:
    | ((result: PreferencesLoadResult) => Promise<PreferencesLoadResult>)
    | null = null;
  private nextCommitFault: 'storage-failure' | 'commit-outcome-unknown' | null = null;
  private restoreCounter = 0;

  constructor(options: {
    kind: PreferencesRepositoryKind;
    slot: PreferencesEnvelopeSlot;
    now?: () => string;
    payloadLimitBytes?: number;
    candidateLimitBytes?: number;
    candidateArchiveLimit?: number;
  }) {
    this.kind = options.kind;
    this.slot = options.slot;
    this.now = options.now ?? (() => new Date().toISOString());
    this.payloadLimitBytes = options.payloadLimitBytes ?? PREFERENCES_MAX_COMMIT_PAYLOAD_BYTES;
    this.candidateLimitBytes = options.candidateLimitBytes ?? PREFERENCES_LEGACY_CANDIDATE_MAX_BYTES;
    this.candidateArchiveLimit =
      options.candidateArchiveLimit ?? PREFERENCES_LEGACY_CANDIDATE_MAX_ARCHIVED;
  }

  /** fake 专用：在 load 读取结果与返回之间注入异步延迟，构造初始化竞态。 */
  setLoadInterceptor(
    interceptor: ((result: PreferencesLoadResult) => Promise<PreferencesLoadResult>) | null,
  ): void {
    this.loadInterceptor = interceptor;
  }

  /** fake 专用：注入下一次 commit 故障；outcome-unknown 表示已落盘但响应未知。 */
  setNextCommitFault(fault: 'storage-failure' | 'commit-outcome-unknown' | null): void {
    this.nextCommitFault = fault;
  }

  async load(): Promise<PreferencesLoadResult> {
    const result = this.readLoadResult();

    if (this.loadInterceptor) {
      return this.loadInterceptor(result);
    }

    return result;
  }

  async initializeFromLegacy(
    candidate: LegacyPreferencesCandidate | null,
  ): Promise<PreferencesInitializationResult> {
    const effectiveCandidate = candidate ?? { status: 'absent' } as const;

    // 读档与决策在同步段完成，保证单事件循环内原子。
    const canonical = this.readDecodedCanonical();
    const archive = this.readArchiveRecords();
    const collectedAt = this.now();

    const archiveCandidate = (
      summary: LegacyCandidateSummary,
      raw: string | null,
    ): 'archived' | 'already-present' | 'archive-full' | 'write-failed' => {
      if (archive.some((record) => record.summary.candidateId === summary.candidateId)) {
        return 'already-present';
      }

      if (archive.length >= this.candidateArchiveLimit) {
        return 'archive-full';
      }

      archive.push({ summary, raw });
      if (!this.trySlotWrite(() => this.slot.writeArchiveRaw(encodeArchiveRecords(archive)))) {
        archive.pop();
        return 'write-failed';
      }
      return 'archived';
    };

    if (canonical) {
      // canonical 已存在时永远以 canonical 为准：候选只留档，不覆盖、不自动合并。
      const archivedCandidates: LegacyCandidateSummary[] = [];

      if (effectiveCandidate.status === 'present') {
        const inspected = inspectLegacyCandidate(
          effectiveCandidate.raw,
          effectiveCandidate.sourceCategory,
          collectedAt,
        );

        const archiveOutcome = archiveCandidate(inspected.summary, effectiveCandidate.raw);
        if (archiveOutcome === 'archive-full' || archiveOutcome === 'write-failed') {
          return { status: 'storage-failure' };
        }

        if (archiveOutcome === 'archived') {
          archivedCandidates.push(inspected.summary);
        }
      }

      return {
        status: 'ready',
        snapshot: this.snapshotOf(canonical.envelope),
        archivedCandidates,
      };
    }

    // canonical 尚未建立。
    if (effectiveCandidate.status === 'absent') {
      const pending = this.pendingCandidateSummaries(archive, null);

      if (pending.length > 0) {
        // 存在其他已知候选时不能确认“全部旧数据已迁移”，交由用户显式选择。
        return { status: 'needs-selection', pendingCandidates: pending };
      }

      return this.initializeFromPreferences(
        createDefaultPetPreferences(),
        null,
        'initialize:defaults',
        'defaults',
      );
    }

    if (effectiveCandidate.status === 'unreadable') {
      const summary = this.uninspectedCandidateSummary(
        'unreadable',
        collectedAt,
        0,
        effectiveCandidate.sourceCategory,
      );
      const outcome = archiveCandidate(summary, null);
      if (outcome === 'archive-full' || outcome === 'write-failed') {
        return { status: 'storage-failure' };
      }

      return {
        status: 'invalid-legacy',
        reason: 'unreadable',
        archivedCandidates: outcome === 'archived' ? [summary] : [],
      };
    }

    if (effectiveCandidate.status === 'oversized') {
      const summary = this.uninspectedCandidateSummary(
        'oversized',
        collectedAt,
        effectiveCandidate.byteLength,
        effectiveCandidate.sourceCategory,
      );
      const outcome = archiveCandidate(summary, null);
      if (outcome === 'archive-full' || outcome === 'write-failed') {
        return { status: 'storage-failure' };
      }

      return {
        status: 'invalid-legacy',
        reason: 'oversized',
        archivedCandidates: outcome === 'archived' ? [summary] : [],
      };
    }

    if (effectiveCandidate.status === 'selected') {
      const record = archive.find(
        (entry) => entry.summary.candidateId === effectiveCandidate.candidateId,
      );

      if (!record) {
        return { status: 'invalid-legacy', reason: 'unknown-candidate', archivedCandidates: [] };
      }

      if (record.summary.parseStatus !== 'parsed' || record.raw === null) {
        const reason =
          record.summary.parseStatus === 'invalid-json' ||
          record.summary.parseStatus === 'parsed'
            ? 'invalid-json'
            : record.summary.parseStatus;

        return {
          status: 'invalid-legacy',
          reason,
          archivedCandidates: [],
        };
      }

      const preferences = sanitizeLegacyPreferencesCandidate(record.raw);
      if (!preferences) {
        return { status: 'invalid-legacy', reason: 'invalid-json', archivedCandidates: [] };
      }

      return this.initializeFromPreferences(
        preferences,
        this.createAppliedMarker(record.summary, collectedAt),
        `initialize:legacy:${record.summary.contentHash}`,
        record.summary.contentHash,
      );
    }

    // present：当前 origin 采集到候选。
    const byteLength = measureLegacyCandidateBytes(effectiveCandidate.raw);

    if (byteLength > this.candidateLimitBytes) {
      const summary = this.uninspectedCandidateSummary(
        'oversized',
        collectedAt,
        byteLength,
        effectiveCandidate.sourceCategory,
      );
      const outcome = archiveCandidate(summary, null);
      if (outcome === 'archive-full' || outcome === 'write-failed') {
        return { status: 'storage-failure' };
      }

      return {
        status: 'invalid-legacy',
        reason: 'oversized',
        archivedCandidates: outcome === 'archived' ? [summary] : [],
      };
    }

    const inspected = inspectLegacyCandidate(
      effectiveCandidate.raw,
      effectiveCandidate.sourceCategory,
      collectedAt,
    );

    const archiveOutcome = archiveCandidate(inspected.summary, effectiveCandidate.raw);
    if (archiveOutcome === 'archive-full') {
      return { status: 'storage-failure' };
    }

    if (!inspected.preferences) {
      return {
        status: 'invalid-legacy',
        reason: 'invalid-json',
        archivedCandidates: archiveOutcome === 'archived' ? [inspected.summary] : [],
      };
    }

    const pending = this.pendingCandidateSummaries(archive, null).filter(
      (summary) => summary.candidateId !== inspected.summary.candidateId,
    );

    if (pending.length > 0) {
      // 已登记的其他 origin 候选与当前候选冲突：留档并交给用户选择，不按到达顺序静默取一。
      return {
        status: 'needs-selection',
        pendingCandidates: [...pending, ...(archiveOutcome === 'archived' ? [inspected.summary] : [])],
      };
    }

    return this.initializeFromPreferences(
      inspected.preferences,
      this.createAppliedMarker(inspected.summary, collectedAt),
      `initialize:legacy:${inspected.summary.contentHash}`,
      inspected.summary.contentHash,
    );
  }

  async commit(request: PreferencesCommitRequest): Promise<PreferencesCommitResult> {
    const invalidReason = validatePreferencesCommitRequest(request);
    if (invalidReason) {
      return { status: 'invalid-request', reason: invalidReason };
    }

    const canonical = this.readDecodedCanonical();

    if (!canonical) {
      if (this.slot.readCanonicalRaw() === null) {
        // canonical 尚未建立：普通 mutation 不能替代显式初始化。
        return { status: 'invalid-request', reason: 'not-initialized' };
      }

      // canonical 损坏或未知 schema：阻止普通 mutation，走恢复入口。
      return { status: 'storage-failure' };
    }

    const envelope = canonical.envelope;

    const existingReceipt = [...envelope.receipts]
      .reverse()
      .find((receipt) => receipt.operationId === request.operationId);

    if (existingReceipt) {
      if (!isSamePreferencesMutationIdentity(existingReceipt.mutation, request.mutation)) {
        return { status: 'invalid-request', reason: 'mutation-identity-mismatch' };
      }

      return {
        status: 'already-committed',
        receipt: existingReceipt,
        snapshot: this.snapshotOf(envelope),
      };
    }

    let serializedPreferences: string;
    try {
      serializedPreferences = JSON.stringify(request.nextPreferences);
    } catch {
      return { status: 'invalid-request', reason: 'invalid-preferences' };
    }

    const payloadBytes = measureUtf8Bytes(serializedPreferences);
    if (payloadBytes > this.payloadLimitBytes) {
      return {
        status: 'payload-too-large',
        byteLength: payloadBytes,
        maxBytes: this.payloadLimitBytes,
      };
    }

    if (request.expectedRevision !== envelope.revision) {
      return { status: 'revision-conflict', currentRevision: envelope.revision };
    }

    const committedAt = this.now();
    const receipt: PreferencesEnvelopeReceipt = {
      operationId: request.operationId,
      mutation: request.mutation,
      committedRevision: envelope.revision + 1,
      committedAt,
    };

    if (this.nextCommitFault === 'storage-failure') {
      this.nextCommitFault = null;
      return { status: 'storage-failure' };
    }

    const nextRevision = envelope.revision + 1;
    const nextEnvelope: PreferencesEnvelope = {
      ...envelope,
      revision: nextRevision,
      revisionWatermark: Math.max(envelope.revisionWatermark ?? envelope.revision, nextRevision),
      updatedAt: committedAt,
      preferences: request.nextPreferences,
      receipts: trimPreferencesEnvelopeReceipts([...envelope.receipts, receipt]),
    };

    if (!this.writeCanonical(canonical.raw, nextEnvelope)) {
      // 写盘失败：canonical 与回执都保持提交前状态，不产生 revision 事件。
      return { status: 'storage-failure' };
    }

    // 独立高水位尽力同步推进；失败不否定已成功提交。
    this.trySlotWrite(() => this.slot.writeRevisionWatermark?.(nextEnvelope.revisionWatermark!));

    const outcomeUnknown = this.nextCommitFault === 'commit-outcome-unknown';
    if (outcomeUnknown) {
      this.nextCommitFault = null;
    }

    this.emitRevision(nextEnvelope.revision);

    if (outcomeUnknown) {
      // 已落盘但响应未知：调用方按 operationId 重试可取得 already-committed 回执。
      return { status: 'commit-outcome-unknown' };
    }

    return {
      status: 'committed',
      receipt,
      snapshot: this.snapshotOf(nextEnvelope),
    };
  }

  async loadAndSubscribe(
    listener: (event: PreferencesRevisionEvent) => void,
  ): Promise<PreferencesSubscriptionResult> {
    return runPreferencesLoadAndSubscribe(
      () => this.load(),
      async (revisionListener) => {
        this.revisionListeners.add(revisionListener);
        return () => {
          this.revisionListeners.delete(revisionListener);
        };
      },
      listener,
    );
  }

  /** 广播 revision 事件（含 sandbox 跨 storage event 适配路径）。 */
  emitRevision(revision: number): void {
    for (const listener of this.revisionListeners) {
      try {
        listener({ revision });
      } catch {
        // 消费者回调异常不得中断广播。
      }
    }
  }

  /** 读取当前 envelope（测试与恢复入口用）；缺失或损坏返回 null。 */
  readDecodedCanonical(): DecodedCanonical | null {
    const raw = this.slot.readCanonicalRaw();
    if (raw === null || measureUtf8Bytes(raw) > PREFERENCES_MAX_ENVELOPE_BYTES) {
      return null;
    }

    const decoded = decodePreferencesEnvelope(raw);
    if (decoded.status !== 'ok') {
      return null;
    }

    return { envelope: decoded.envelope, raw };
  }

  /** 直接写 canonical 原文（测试注入损坏 / 未知 schema 用）。 */
  writeCanonicalRawForTests(raw: string): void {
    this.slot.writeCanonicalRaw(raw);
  }

  /** 登记候选但不初始化（bootstrap 从另一构建启动时的采集路径，测试直接使用）。 */
  registerLegacyCandidate(
    raw: string,
    sourceCategory: LegacyCandidateSummary['sourceCategory'],
  ): LegacyCandidateSummary {
    const inspected = inspectLegacyCandidate(raw, sourceCategory, this.now());
    const archive = this.readArchiveRecords();

    if (!archive.some((record) => record.summary.candidateId === inspected.summary.candidateId)) {
      if (archive.length >= this.candidateArchiveLimit) {
        throw new Error('Legacy candidate archive is full');
      }

      archive.push({ summary: inspected.summary, raw });
      this.slot.writeArchiveRaw(encodeArchiveRecords(archive));
    }

    return inspected.summary;
  }

  /** 已登记候选摘要（含未解析/超限留档）。 */
  archivedCandidateSummaries(): LegacyCandidateSummary[] {
    return this.readArchiveRecords().map((record) => record.summary);
  }

  /**
   * 显式恢复最近有效备份：损坏原文留存为 retention，备份内容作为新提交写回 canonical
   * （revision 在备份基础上 +1，旧 CAS token 全部失效），产生恢复回执。
   */
  restoreLastGoodBackup(): PreferencesLoadResult {
    const canonicalRaw = this.slot.readCanonicalRaw();
    const canonicalDecoded = canonicalRaw === null ? null : decodePreferencesEnvelope(canonicalRaw);

    if (canonicalDecoded?.status === 'ok') {
      return {
        status: 'ready',
        snapshot: this.snapshotOf(canonicalDecoded.envelope),
      };
    }

    const lastGoodRaw = this.slot.readLastGoodRaw();
    if (lastGoodRaw === null) {
      return { status: 'corrupt-no-recovery', snapshot: null };
    }

    const lastGood = decodePreferencesEnvelope(lastGoodRaw);
    if (lastGood.status !== 'ok') {
      return { status: 'corrupt-no-recovery', snapshot: null };
    }

    if (canonicalRaw !== null) {
      // 留存损坏原文是尽力而为；写入失败不阻断恢复本身。
      this.trySlotWrite(() => this.slot.writeCorruptRetention?.(canonicalRaw));
    }

    const now = this.now();
    this.restoreCounter += 1;

    // 新 revision 从高水位 + 1 起算，保证旧会话 CAS token（含损坏 canonical 内
    // 不可读的更高 revision）全部失效。
    const knownHighWatermark = Math.max(
      lastGood.envelope.revisionWatermark ?? lastGood.envelope.revision,
      this.slot.readRevisionWatermark?.() ?? -1,
    );
    const restoredRevision = knownHighWatermark + 1;

    const restoredEnvelope: PreferencesEnvelope = {
      ...lastGood.envelope,
      revision: restoredRevision,
      revisionWatermark: restoredRevision,
      updatedAt: now,
      receipts: trimPreferencesEnvelopeReceipts([
        ...lastGood.envelope.receipts,
        {
          operationId: `initialize:restore-backup:${now}:${this.restoreCounter}`,
          mutation: {
            kind: 'legacy-initialize',
            fingerprint: `initialize:restore:${lastGood.envelope.revision}`,
          },
          committedRevision: restoredRevision,
          committedAt: now,
        },
      ]),
    };

    if (!this.trySlotWrite(() => this.slot.writeCanonicalRaw(encodePreferencesEnvelope(restoredEnvelope)))) {
      return { status: 'storage-failure', snapshot: null };
    }
    this.trySlotWrite(() => this.slot.writeRevisionWatermark?.(restoredRevision));
    this.emitRevision(restoredEnvelope.revision);

    return { status: 'ready', snapshot: this.snapshotOf(restoredEnvelope) };
  }

  private readLoadResult(): PreferencesLoadResult {
    const raw = this.slot.readCanonicalRaw();

    if (raw === null) {
      return { status: 'not-initialized', snapshot: null };
    }

    if (measureUtf8Bytes(raw) > PREFERENCES_MAX_ENVELOPE_BYTES) {
      return this.classifyCorruptCanonical();
    }

    const decoded = decodePreferencesEnvelope(raw);

    if (decoded.status === 'unsupported-schema') {
      // 未知 schema 不能误判为损坏并回退旧备份。
      return { status: 'unsupported-schema', snapshot: null };
    }

    if (decoded.status === 'corrupt') {
      return this.classifyCorruptCanonical();
    }

    return { status: 'ready', snapshot: this.snapshotOf(decoded.envelope) };
  }

  private classifyCorruptCanonical(): PreferencesLoadResult {
    const lastGoodRaw = this.slot.readLastGoodRaw();
    if (lastGoodRaw === null) {
      return { status: 'corrupt-no-recovery', snapshot: null };
    }

    const lastGood = decodePreferencesEnvelope(lastGoodRaw);
    return lastGood.status === 'ok'
      ? { status: 'recovery-required', snapshot: null }
      : { status: 'corrupt-no-recovery', snapshot: null };
  }

  private snapshotOf(envelope: PreferencesEnvelope) {
    return {
      revision: envelope.revision,
      preferences: this.clonePreferences(envelope.preferences),
    };
  }

  private clonePreferences(preferences: PetPreferences): PetPreferences {
    return JSON.parse(JSON.stringify(preferences)) as PetPreferences;
  }

  private readArchiveRecords(): ArchivedCandidateRecord[] {
    return decodeArchiveRecords(this.slot.readArchiveRaw());
  }

  private pendingCandidateSummaries(
    archive: ArchivedCandidateRecord[],
    canonical: DecodedCanonical | null,
  ): LegacyCandidateSummary[] {
    const appliedHashes = new Set(
      (canonical?.envelope.migration.appliedCandidates ?? []).map((marker) => marker.candidateHash),
    );

    return archive
      .filter((record) => !appliedHashes.has(record.summary.contentHash))
      .map((record) => record.summary);
  }

  private uninspectedCandidateSummary(
    parseStatus: 'unreadable' | 'oversized',
    _collectedAt: string,
    byteLength: number,
    sourceCategory: LegacyPreferencesSourceCategory | undefined,
  ): LegacyCandidateSummary {
    const effectiveSourceCategory = sourceCategory ?? 'manual-import';

    return {
      candidateId: `uninspected:${effectiveSourceCategory}:${parseStatus}:${byteLength}`,
      sourceCategory: effectiveSourceCategory,
      contentHash: `unavailable:${effectiveSourceCategory}:${parseStatus}:${byteLength}`,
      byteLength,
      collectedAt: _collectedAt,
      parseStatus,
      suiteCount: null,
    };
  }

  private createAppliedMarker(
    summary: LegacyCandidateSummary,
    appliedAt: string,
  ): PreferencesAppliedCandidateMarker {
    return {
      candidateId: summary.candidateId,
      migrationVersion: PREFERENCES_LEGACY_MIGRATION_VERSION,
      sourceCategory: summary.sourceCategory,
      candidateHash: summary.contentHash,
      appliedRevision: 0,
      appliedAt,
    };
  }

  private initializeFromPreferences(
    preferences: PetPreferences,
    marker: PreferencesAppliedCandidateMarker | null,
    operationId: string,
    fingerprintSource: string,
  ): PreferencesInitializationResult {
    const now = this.now();
    const envelope: PreferencesEnvelope = {
      schemaVersion: PREFERENCES_ENVELOPE_SCHEMA_VERSION,
      revision: 0,
      updatedAt: now,
      preferences,
      receipts: [createInitializationReceipt(operationId, fingerprintSource, now)],
      migration: {
        version: PREFERENCES_LEGACY_MIGRATION_VERSION,
        appliedCandidates: marker ? [marker] : [],
      },
    };

    if (!this.trySlotWrite(() => this.slot.writeCanonicalRaw(encodePreferencesEnvelope(envelope)))) {
      return { status: 'storage-failure' };
    }
    this.emitRevision(0);

    return {
      status: 'ready',
      snapshot: this.snapshotOf(envelope),
      archivedCandidates: [],
    };
  }

  private trySlotWrite(write: () => void): boolean {
    try {
      write();
      return true;
    } catch {
      // 存储层异常统一折叠为 storage-failure 类别，不向 renderer 暴露底层错误。
      return false;
    }
  }

  private writeCanonical(previousRaw: string, nextEnvelope: PreferencesEnvelope): boolean {
    if (!this.trySlotWrite(() => this.slot.writeLastGoodRaw(previousRaw))) {
      return false;
    }

    return this.trySlotWrite(() => this.slot.writeCanonicalRaw(encodePreferencesEnvelope(nextEnvelope)));
  }
}
