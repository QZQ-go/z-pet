import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import { measureLegacyCandidateBytes, sanitizeLegacyPreferencesCandidate } from './pet-preferences-legacy-candidate';
import {
  PREFERENCES_LEGACY_CANDIDATE_MAX_BYTES,
  PREFERENCES_REVISION_EVENT,
  runPreferencesLoadAndSubscribe,
  type LegacyCandidateSummary,
  type LegacyPreferencesCandidate,
  type PetPreferencesRepository,
  type PreferencesCommitReceipt,
  type PreferencesCommitRequest,
  type PreferencesCommitResult,
  type PreferencesInitializationResult,
  type PreferencesLoadResult,
  type PreferencesRevisionEvent,
  type PreferencesSubscriptionResult,
} from './pet-preferences-repository';
import { PREFERENCES_KEY, type PetPreferences } from './pet-preferences-types';

/**
 * 桌面 tauri-app-data preferences repository adapter（ZP-2026-0067 Wave 2）。
 *
 * - 所有持久化语义（CAS、幂等、原子写、备份、watermark、候选留档）在 Rust
 *   `commands/preferences` 内实现；本 adapter 只做 DTO 映射与事件接线。
 * - legacy 候选来源类别由 Rust 侧按 WebView URL 推导；这里的 sourceCategory 仅作说明。
 * - 超限候选在 IPC 前被拦截，只提交摘要（oversized 输入），不传输正文。
 */

interface TauriLoadOutcomeDto {
  status: string;
  revision?: number;
  preferences?: PetPreferences;
  schemaVersion?: number;
}

interface TauriCommitReceiptDto {
  operationId: string;
  mutation: {
    kind: PreferencesCommitRequest['mutation']['kind'];
    targetSuiteId?: string;
    fingerprint: string;
  };
  committedRevision: number;
  committedAt: string;
}

interface TauriCommitOutcomeDto {
  status: string;
  receipt?: TauriCommitReceiptDto;
  revision?: number;
  currentRevision?: number;
  reason?: string;
  byteLength?: number;
  maxBytes?: number;
}

interface TauriInitializeOutcomeDto {
  status: string;
  revision?: number;
  pendingCandidates?: LegacyCandidateSummary[];
  reason?: string;
  archivedCandidates?: LegacyCandidateSummary[];
}

interface TauriRevisionEventPayload {
  revision: number;
}

function mapLoadOutcome(dto: TauriLoadOutcomeDto): PreferencesLoadResult {
  switch (dto.status) {
    case 'ready':
      return {
        status: 'ready',
        snapshot: {
          revision: dto.revision ?? 0,
          preferences: dto.preferences as PetPreferences,
        },
      };
    case 'not-initialized':
    case 'recovery-required':
    case 'corrupt-no-recovery':
    case 'storage-failure':
      return { status: dto.status, snapshot: null };
    case 'unsupported-schema':
      return { status: 'unsupported-schema', snapshot: null };
    default:
      return { status: 'storage-failure', snapshot: null };
  }
}

function mapReceipt(dto: TauriCommitReceiptDto): PreferencesCommitReceipt {
  return {
    operationId: dto.operationId,
    mutation: {
      kind: dto.mutation.kind,
      ...(dto.mutation.targetSuiteId !== undefined
        ? { targetSuiteId: dto.mutation.targetSuiteId }
        : {}),
      fingerprint: dto.mutation.fingerprint,
    },
    committedRevision: dto.committedRevision,
    committedAt: dto.committedAt,
  };
}

/**
 * 采集当前 WebView origin 的 legacy `z-pet:preferences` 候选。
 * 只读当前 origin 的单个 key，不扫描其他 key 或 WebKit 数据。
 */
export function collectTauriLegacyPreferencesCandidate(): LegacyPreferencesCandidate | null {
  if (typeof window === 'undefined') {
    return { status: 'absent' };
  }

  let raw: string | null;
  try {
    raw = window.localStorage.getItem(PREFERENCES_KEY);
  } catch {
    return { status: 'unreadable', sourceCategory: 'tauri-dev-origin' };
  }

  if (raw === null) {
    return { status: 'absent' };
  }

  if (measureLegacyCandidateBytes(raw) > PREFERENCES_LEGACY_CANDIDATE_MAX_BYTES) {
    // 阻止 IPC 正文传输：只提交摘要，原值保留在 origin 内等待显式导出。
    return {
      status: 'oversized',
      byteLength: measureLegacyCandidateBytes(raw),
      sourceCategory: 'tauri-dev-origin',
    };
  }

  return { status: 'present', raw, sourceCategory: 'tauri-dev-origin' };
}

async function resolveInstallPreferences(
  candidate: LegacyPreferencesCandidate | null,
): Promise<PetPreferences> {
  if (candidate?.status === 'present') {
    const sanitized = sanitizeLegacyPreferencesCandidate(candidate.raw);
    if (sanitized) {
      return sanitized;
    }
    return createDefaultPetPreferences();
  }

  if (candidate?.status === 'selected') {
    const raw = await invoke<string | null>('preferences_read_legacy_candidate', {
      candidateId: candidate.candidateId,
    });

    if (raw) {
      const sanitized = sanitizeLegacyPreferencesCandidate(raw);
      if (sanitized) {
        return sanitized;
      }
    }
  }

  return createDefaultPetPreferences();
}

export function createTauriAppDataPreferencesRepository(): PetPreferencesRepository {
  async function load(): Promise<PreferencesLoadResult> {
    const dto = await invoke<TauriLoadOutcomeDto>('preferences_load');
    return mapLoadOutcome(dto);
  }

  return {
    kind: 'tauri-app-data',

    load,

    async initializeFromLegacy(
      candidate: LegacyPreferencesCandidate | null,
    ): Promise<PreferencesInitializationResult> {
      const installPreferences = await resolveInstallPreferences(candidate);
      const effectiveCandidate = candidate ?? { status: 'absent' } as const;

      const candidateDto =
        effectiveCandidate.status === 'present'
          ? { status: 'present', raw: effectiveCandidate.raw }
          : effectiveCandidate.status === 'oversized'
            ? { status: 'oversized', byteLength: effectiveCandidate.byteLength }
            : effectiveCandidate.status === 'unreadable'
              ? { status: 'unreadable' }
              : effectiveCandidate.status === 'selected'
                ? { status: 'selected', candidateId: effectiveCandidate.candidateId }
                : { status: 'absent' };

      const dto = await invoke<TauriInitializeOutcomeDto>(
        'preferences_initialize_from_legacy',
        { input: { candidate: candidateDto, installPreferences } },
      );

      switch (dto.status) {
        case 'ready': {
          // canonical 可能刚刚初始化（快照 = installPreferences），也可能早已存在
          // （快照 = 现有 canonical）；统一以 load 结果为准。
          const latest = await load();
          return {
            status: 'ready',
            snapshot:
              latest.status === 'ready'
                ? latest.snapshot
                : { revision: dto.revision ?? 0, preferences: installPreferences },
            archivedCandidates: dto.archivedCandidates ?? [],
          };
        }
        case 'needs-selection':
          return {
            status: 'needs-selection',
            pendingCandidates: dto.pendingCandidates ?? [],
          };
        case 'invalid-legacy': {
          const reason = dto.reason ?? 'invalid-json';
          return {
            status: 'invalid-legacy',
            reason:
              reason === 'invalid-json' ||
              reason === 'unreadable' ||
              reason === 'oversized' ||
              reason === 'unknown-candidate'
                ? reason
                : 'invalid-json',
            archivedCandidates: dto.archivedCandidates ?? [],
          };
        }
        default:
          return { status: 'storage-failure' };
      }
    },

    async commit(request: PreferencesCommitRequest): Promise<PreferencesCommitResult> {
      const dto = await invoke<TauriCommitOutcomeDto>('preferences_commit', {
        input: {
          expectedRevision: request.expectedRevision,
          operationId: request.operationId,
          mutation: request.mutation,
          nextPreferences: request.nextPreferences,
        },
      });

      switch (dto.status) {
        case 'committed':
          return {
            status: 'committed',
            receipt: mapReceipt(dto.receipt!),
            snapshot: {
              revision: dto.revision ?? dto.receipt!.committedRevision,
              preferences: request.nextPreferences,
            },
          };
        case 'already-committed': {
          const receipt = mapReceipt(dto.receipt!);
          const latest = await load();
          return {
            status: 'already-committed',
            receipt,
            snapshot:
              latest.status === 'ready'
                ? latest.snapshot
                : { revision: dto.revision ?? receipt.committedRevision, preferences: request.nextPreferences },
          };
        }
        case 'revision-conflict':
          return { status: 'revision-conflict', currentRevision: dto.currentRevision ?? 0 };
        case 'invalid-request': {
          const reason = dto.reason ?? 'invalid-request';
          const knownReasons = [
            'not-initialized',
            'empty-operation-id',
            'operation-id-too-long',
            'reserved-operation-id',
            'invalid-mutation-identity',
            'invalid-expected-revision',
            'invalid-preferences',
            'mutation-identity-mismatch',
          ] as const;

          return {
            status: 'invalid-request',
            reason: (knownReasons as readonly string[]).includes(reason)
              ? (reason as (typeof knownReasons)[number])
              : ('invalid-request' as const),
          };
        }
        case 'payload-too-large':
          return {
            status: 'payload-too-large',
            byteLength: dto.byteLength ?? 0,
            maxBytes: dto.maxBytes ?? 0,
          };
        case 'storage-failure':
          return { status: 'storage-failure' };
        default:
          return { status: 'storage-failure' };
      }
    },

    async loadAndSubscribe(
      listener: (event: PreferencesRevisionEvent) => void,
    ): Promise<PreferencesSubscriptionResult> {
      return runPreferencesLoadAndSubscribe(
        load,
        async (revisionListener) => {
          const unlisten: UnlistenFn = await listen<TauriRevisionEventPayload>(
            PREFERENCES_REVISION_EVENT,
            (event) => {
              revisionListener({ revision: event.payload.revision });
            },
          );

          return unlisten;
        },
        listener,
      );
    },
  };
}
