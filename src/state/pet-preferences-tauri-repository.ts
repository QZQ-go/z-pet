import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import {
  PREFERENCES_REVISION_EVENT,
  runPreferencesLoadAndSubscribe,
  type PetPreferencesRepository,
  type PreferencesCommitReceipt,
  type PreferencesCommitRequest,
  type PreferencesCommitResult,
  type PreferencesInitializationResult,
  type PreferencesLoadResult,
  type PreferencesRevisionEvent,
  type PreferencesSubscriptionResult,
} from './pet-preferences-repository';
import type { PetPreferences } from './pet-preferences-types';

/**
 * 桌面 tauri-app-data preferences repository adapter（ZP-2026-0067 Wave 2）。
 *
 * - 所有持久化语义（CAS、幂等、原子写、备份、watermark、候选留档）在 Rust
 *   `commands/preferences` 内实现；本 adapter 只做 DTO 映射与事件接线。
 * - legacy localStorage 不再自动采集（ZP-2026-0070）：canonical 未建立时以默认值
 *   初始化；存量 legacy 数据经控制台「旧设置」手动导入候选文件与显式恢复。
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

export function createTauriAppDataPreferencesRepository(): PetPreferencesRepository {
  async function load(): Promise<PreferencesLoadResult> {
    const dto = await invoke<TauriLoadOutcomeDto>('preferences_load');
    return mapLoadOutcome(dto);
  }

  return {
    kind: 'tauri-app-data',

    load,

    async initializeDefault(): Promise<PreferencesInitializationResult> {
      const dto = await invoke<TauriInitializeOutcomeDto>(
        'preferences_initialize_default',
        { input: { installPreferences: { ...createDefaultPetPreferences(), firstMeetingPending: true } } },
      );

      if (dto.status !== 'ready') {
        return { status: 'storage-failure' };
      }

      // canonical 可能刚刚初始化（快照 = 默认值），也可能早已存在
      // （快照 = 现有 canonical）；统一以 load 结果为准。
      const latest = await load();
      return {
        status: 'ready',
        snapshot:
          latest.status === 'ready'
            ? latest.snapshot
            : { revision: dto.revision ?? 0, preferences: createDefaultPetPreferences() },
      };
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
            'suite-protected',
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
