import { changesBuiltinPet } from './pet-preferences-builtin';
import { isBuiltinPetSuiteId } from './pet-suite-policy';
import { type PetAiPersona } from '../ai/pet-ai-persona';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import {
  collectGalleryAssetUsage,
  resolveGalleryItemUsage,
} from './pet-gallery-usage';
import {
  planPetGalleryBatchDeletion,
  pruneBatchDeletedGalleryLegacyItems,
  type PetGalleryBatchDeleteSummary,
} from './pet-gallery-batch-deletion';
import { type PetActionGroupSetting, createDefaultPetActionEditorSuiteActionGroups } from '../suite/pet-action-editor-model';
import {
  DEFAULT_PET_REST_CONFIG,
  DEFAULT_PET_SCHEDULER_CONFIG,
  type PetRuntimeRestConfig,
  type PetSchedulerConfig,
} from '../runtime/pet-runtime-contract';
import { normalizePetIdleMotionStyle, type PetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import type { PetPerformancePowerMode } from '../runtime/pet-performance-profile';
import { sanitizePetPreferences, sanitizeSuitePackageReplacementPreferences } from './pet-preferences-migration';
import { sanitizeFreeActivityLineChancePercent } from './pet-interaction-settings';
import { resolveSuiteIdleMotionStyle } from './pet-builtin-idle-motion';
import { createPetPreferencesSaveCandidate, createStoredPetPreferencesValue } from './pet-preferences-storage';
import { clampFreeActivityIntervalSeconds } from './pet-preferences-sanitizers';
import type { PetTouchBounceSettingsPatch } from './pet-touch-bounce-preferences';
import { patchDesktopPetSetting, type DesktopPetSetting } from './pet-desktop-setting';
import { createNextImportedSuiteId } from './pet-preferences-suite-library';
import {
  PetPreferencesMutationConflictError,
  type PetPreferencesMutationPlan,
  type PetPreferencesRepositoryService,
  type PetPreferencesSubmitOutcome,
} from './pet-preferences-repository-service';
import {
  stableStringifyForPreferencesFingerprint,
  type PreferencesMutationKind,
} from './pet-preferences-repository';
import {
  canDeleteSuite,
  cloneSuite,
  createBlankSuite,
  createNextSuiteId,
  deleteActionEditorActionGroupFromPreferences,
  deleteCreatedActionGroupFromPreferences,
  normalizeSuiteName,
  retainCanonicalLegacyMemory,
  setActiveSuiteInPreferences,
  setCreatedActionGroupAssetInPreferences,
  type PetCreatedActionGroupAssetSelection,
  updateSuiteById,
  updateSuiteGalleryItemsById,
} from './pet-preferences-service-state';
import type {
  FreeActivityLineChancePercent,
  PetGalleryItem,
  PetPreferences,
  PetRendererPreference,
  PetSuite,
  PetSuiteAvatar,
  PetSuiteRecoverySlot,
  PetThemePreference,
  PetGlobalShortcuts,
  PetInteractionSettings,
} from './pet-preferences-types';
import type { PetChatStageProfile } from './pet-chat-stage-profile';

/**
 * 旧 `PetPreferencesService` 方法到 repository 提交路径的操作层（ZP-2026-0067 Wave 2）。
 *
 * - mutation 全部可等待；成功（committed）结果携带新 snapshot；
 * - suite 相关编辑在发起时捕获 `targetSuiteId`，重试不跟随新的 active suite，
 *   目标套组被删除时显式冲突；
 * - 存储形状与 legacy `savePetPreferences` 一致：save candidate → sanitize → 剥离
 *   legacy `restConfig`；
 * - `replacePreferences`（整库恢复）绑定发起 revision，冲突不自动 rebase；
 * - 窗口位置不属于本层：主桌宠窗口位置由 Host Shell `pet-window-state.json` 拥有。
 */

interface RawMutationPlan {
  kind: PreferencesMutationKind;
  operationId?: string;
  targetSuiteId?: string;
  fingerprintSource: unknown;
  /** 候选绑定的 revision；携带时 CAS 失败即返回冲突，不重算（备份恢复）。 */
  expectedRevision?: number;
  recompute(current: PetPreferences): PetPreferences;
}

export interface PetPreferencesOperations {
  submitPlan(plan: PetPreferencesMutationPlan): Promise<PetPreferencesSubmitOutcome>;
  replacePreferences(
    preferences: PetPreferences,
    options: { expectedRevision: number; operationId?: string },
  ): Promise<PetPreferencesSubmitOutcome>;
  appendImportedSuite(suite: PetSuite, options?: { operationId?: string; suiteId?: string }): Promise<PetPreferencesSubmitOutcome>;
  replaceSuitePackage(
    suiteId: string,
    replacement: PetSuite,
    options: {
      operationId: string;
      expectedRevision: number;
      kind: 'suite-package-upgrade' | 'suite-package-restore';
      recoverySuiteId?: string;
    },
  ): Promise<PetPreferencesSubmitOutcome>;
  setActiveSuiteId(suiteId: string, options?: {
    initiatingTaskId?: string;
    handoffToken?: string;
    operationId?: string;
    /** Delayed install requests must not stop tasks or supersede another selection. */
    onlyIfIdle?: boolean;
    expectedActiveSuiteId?: string;
  }): Promise<PetPreferencesSubmitOutcome>;
  runSuiteHandoff(
		oldSuiteId: string,
		targetSuiteId: string,
		options: { initiatingTaskId?: string; handoffToken?: string; operationId?: string } | undefined,
		commit: () => Promise<PetPreferencesSubmitOutcome>,
	): Promise<PetPreferencesSubmitOutcome>;
  createSuite(name: string): Promise<PetPreferencesSubmitOutcome>;
  duplicateActiveSuite(name: string): Promise<PetPreferencesSubmitOutcome>;
  renameActiveSuite(name: string): Promise<PetPreferencesSubmitOutcome>;
  deleteSuite(suiteId: string): Promise<PetPreferencesSubmitOutcome>;
  setConfiguredPetScale(petScale: number): Promise<PetPreferencesSubmitOutcome>;
  setPerformancePowerMode(powerMode: PetPerformancePowerMode): Promise<PetPreferencesSubmitOutcome>;
  setRendererPreference(rendererPreference: PetRendererPreference): Promise<PetPreferencesSubmitOutcome>;
  setThemePreference(themePreference: PetThemePreference): Promise<PetPreferencesSubmitOutcome>;
  setReplyBubbleDurationSeconds(seconds: number): Promise<PetPreferencesSubmitOutcome>;
  setFreeActivityIntervalSeconds(seconds: number): Promise<PetPreferencesSubmitOutcome>;
  setTouchBouncePreferences(patch: PetTouchBounceSettingsPatch): Promise<PetPreferencesSubmitOutcome>;
  setActionLinesEnabled(enabled: boolean): Promise<PetPreferencesSubmitOutcome>;
  setFreeActivityLineChancePercent(chance: FreeActivityLineChancePercent): Promise<PetPreferencesSubmitOutcome>;
  setPetInteraction(suiteId: string, key: keyof PetInteractionSettings, enabled: boolean): Promise<PetPreferencesSubmitOutcome>;
  dismissPetRecommendations(): Promise<PetPreferencesSubmitOutcome>;
  setGlobalShortcuts(shortcuts: PetGlobalShortcuts): Promise<PetPreferencesSubmitOutcome>;
  setSchedulerConfig(schedulerConfig: PetSchedulerConfig): Promise<PetPreferencesSubmitOutcome>;
  setSuiteIdleMotionStyle(suiteId: string, style: PetIdleMotionStyle): Promise<PetPreferencesSubmitOutcome>;
  setRestConfig(restConfig: PetRuntimeRestConfig): Promise<PetPreferencesSubmitOutcome>;
  setAppearanceSource(slot: PetVisualSlot, source: string): Promise<PetPreferencesSubmitOutcome>;
  resetAppearanceSource(slot: PetVisualSlot): Promise<PetPreferencesSubmitOutcome>;
  setDividerPercent(dividerPercent: number): Promise<PetPreferencesSubmitOutcome>;
  setActionEditorActionGroupSetting(slot: PetVisualSlot, setting: PetActionGroupSetting): Promise<PetPreferencesSubmitOutcome>;
  resetActionEditorActionGroupSetting(slot: PetVisualSlot): Promise<PetPreferencesSubmitOutcome>;
  setCreatedActionGroupAsset(actionGroupId: string, selection: PetCreatedActionGroupAssetSelection): Promise<PetPreferencesSubmitOutcome>;
  deleteActionEditorActionGroup(actionGroupId: string): Promise<PetPreferencesSubmitOutcome>;
  deleteCreatedActionGroup(actionGroupId: string): Promise<PetPreferencesSubmitOutcome>;
  setGalleryItems(galleryItems: PetGalleryItem[]): Promise<PetPreferencesSubmitOutcome>;
  appendSuiteGalleryItems(suiteId: string, galleryItems: PetGalleryItem[]): Promise<PetPreferencesSubmitOutcome>;
  prependSuiteGalleryItems(suiteId: string, galleryItems: PetGalleryItem[]): Promise<PetPreferencesSubmitOutcome>;
  deleteSuiteGalleryItems(
    suiteId: string,
    itemIds: readonly string[],
  ): Promise<PetGalleryBatchDeleteSubmitOutcome>;
  setGalleryItemUserImageName(itemId: string, userImageName: string): Promise<PetPreferencesSubmitOutcome>;
  deleteGalleryItem(itemId: string): Promise<PetPreferencesSubmitOutcome>;
  setGallerySystemItemName(itemId: string, name: string): Promise<PetPreferencesSubmitOutcome>;
  setActiveSuitePersona(aiPersona: PetAiPersona): Promise<PetPreferencesSubmitOutcome>;
  setActiveSuiteAvatar(avatar: PetSuiteAvatar | undefined, galleryItems?: PetGalleryItem[]): Promise<PetPreferencesSubmitOutcome>;
  setActiveSuiteChatStage(chatStage: PetChatStageProfile | undefined, suiteId?: string): Promise<PetPreferencesSubmitOutcome>;
  resetSurfaceEditablePreferences(): Promise<PetPreferencesSubmitOutcome>;
}

export interface PetSuiteHandoffHooks {
	createToken?: () => string;
	/** Atomically blocks new work and resumes an existing handoff to the same target. */
	begin(oldSuiteId: string, targetSuiteId: string, token: string): Promise<{ token: string; requestIds: readonly string[] }>;
	/** Acquires a fresh gate only when idle. Unlike begin, this never drains any tasks. */
	tryBeginIdle?(oldSuiteId: string, targetSuiteId: string, token: string): Promise<boolean>;
	/** Returns the old suite's currently active task IDs while the gate is held. */
	listActiveRequestIds(oldSuiteId: string, targetSuiteId: string, token: string): Promise<readonly string[]>;
	stopRequest(oldSuiteId: string, requestId: string, token: string): Promise<void>;
	/** Releases the gate after a confirmed switch or an explicit abandon. */
	end(oldSuiteId: string, token: string, activeSuiteId?: string): Promise<void>;
	/** Reconciles gates left by a WebView reload after the canonical preferences commit. */
	releaseCommitted?(activeSuiteId: string): Promise<void>;
}

export class PetSuiteHandoffError extends Error {
	readonly cause?: unknown;

	constructor(
		readonly oldSuiteId: string,
		readonly targetSuiteId: string,
		readonly token: string,
		readonly phase: 'stop' | 'verify' | 'commit' | 'release',
		cause?: unknown,
	) {
		super(`suite handoff ${phase} failed`);
		this.name = 'PetSuiteHandoffError';
		this.cause = cause;
	}
}

function createDefaultSuiteHandoffToken(): string {
	const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
	return `suite-handoff-${random}`;
}

export type PetGalleryBatchDeleteSubmitOutcome =
  | { status: 'committed'; snapshot: PetPreferences; committedRevision: number; summary: PetGalleryBatchDeleteSummary }
  | { status: 'unchanged'; snapshot: PetPreferences; summary: PetGalleryBatchDeleteSummary }
  | Exclude<PetPreferencesSubmitOutcome, { status: 'committed' | 'unchanged' }>;

export type { PetGalleryBatchDeleteSummary } from './pet-gallery-batch-deletion';

export function createPetPreferencesOperations(
  service: PetPreferencesRepositoryService,
	options: {
    installedAssetRegistry?: InstalledAssetRegistry;
    suiteHandoff?: PetSuiteHandoffHooks;
    persistDesktopPetSetting?: (setting: DesktopPetSetting) => Promise<PetPreferencesSubmitOutcome>;
  } = {},
): PetPreferencesOperations {
  const installedAssetRegistry = options.installedAssetRegistry;
	const suiteHandoff = options.suiteHandoff;
	const pendingHandoffs = new Map<string, { token: string; targetSuiteId: string }>();

	async function switchIfIdle(
		oldSuiteId: string,
		targetSuiteId: string,
		commit: () => Promise<PetPreferencesSubmitOutcome>,
	): Promise<PetPreferencesSubmitOutcome> {
		if (!suiteHandoff) return commit();
		const token = suiteHandoff.createToken?.() ?? createDefaultSuiteHandoffToken();
		if (!await suiteHandoff.tryBeginIdle?.(oldSuiteId, targetSuiteId, token)) {
			return { status: 'conflict', reason: 'suite-busy', snapshot: requireSnapshot() };
		}
		// An automatic switch is one-shot. Never leave the previous pet blocked
		// waiting for a manual retry if the selection changed or the write failed.
		try {
			return await commit();
		} finally {
			await suiteHandoff.end(oldSuiteId, token);
		}
	}

	async function runSuiteHandoffInternal(
		oldSuiteId: string,
		targetSuiteId: string,
		handoffOptions: { initiatingTaskId?: string; handoffToken?: string; operationId?: string } | undefined,
		commit: () => Promise<PetPreferencesSubmitOutcome>,
	): Promise<PetPreferencesSubmitOutcome> {
		if (!suiteHandoff) return commit();
		const pending = pendingHandoffs.get(oldSuiteId);
		if (pending && pending.targetSuiteId !== targetSuiteId) {
			throw new PetSuiteHandoffError(oldSuiteId, targetSuiteId, pending.token, 'verify',
				new Error('another suite handoff is awaiting retry'));
		}
		if (pending && handoffOptions?.handoffToken && pending.token !== handoffOptions.handoffToken) {
			throw new PetSuiteHandoffError(oldSuiteId, targetSuiteId, pending.token, 'verify',
				new Error('handoff token does not match the pending retry'));
		}
		let token = pending?.token ?? handoffOptions?.handoffToken ?? handoffOptions?.operationId ?? suiteHandoff.createToken?.() ?? createDefaultSuiteHandoffToken();
		pendingHandoffs.set(oldSuiteId, { token, targetSuiteId });

		let taskIds: readonly string[];
		const initiatingTaskId = handoffOptions?.initiatingTaskId;
		try {
			const gate = await suiteHandoff.begin(oldSuiteId, targetSuiteId, token);
			token = gate.token;
			pendingHandoffs.set(oldSuiteId, { token, targetSuiteId });
			const canonicalToken = gate.token;
			const currentlyActive = await suiteHandoff.listActiveRequestIds(oldSuiteId, targetSuiteId, canonicalToken);
			taskIds = [...new Set([...gate.requestIds, ...currentlyActive])]
				.filter((taskId) => taskId !== initiatingTaskId);
		} catch (cause) {
			throw new PetSuiteHandoffError(oldSuiteId, targetSuiteId, token, 'verify', cause);
		}

		for (const taskId of taskIds) {
			try {
				const activeNow = await suiteHandoff.listActiveRequestIds(oldSuiteId, targetSuiteId, pendingHandoffs.get(oldSuiteId)?.token ?? token);
				if (!activeNow.includes(taskId)) continue;
				await suiteHandoff.stopRequest(oldSuiteId, taskId, pendingHandoffs.get(oldSuiteId)?.token ?? token);
			} catch (cause) {
				throw new PetSuiteHandoffError(oldSuiteId, targetSuiteId, token, 'stop', cause);
			}
		}

		let stillActive: readonly string[];
		try {
			stillActive = (await suiteHandoff.listActiveRequestIds(oldSuiteId, targetSuiteId, pendingHandoffs.get(oldSuiteId)?.token ?? token))
				.filter((taskId) => taskId !== initiatingTaskId);
		} catch (cause) {
			throw new PetSuiteHandoffError(oldSuiteId, targetSuiteId, token, 'verify', cause);
		}
		if (stillActive.length > 0) {
			throw new PetSuiteHandoffError(oldSuiteId, targetSuiteId, token, 'verify',
				new Error(`active tasks remain: ${stillActive.join(', ')}`));
		}

		let outcome: PetPreferencesSubmitOutcome;
		try {
			outcome = await commit();
		} catch (cause) {
			throw new PetSuiteHandoffError(oldSuiteId, targetSuiteId, token, 'commit', cause);
		}
		if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
			// A conflict or unknown commit result keeps the native gate and token so a
			// caller can safely re-enter the same handoff and reconcile the outcome.
			return outcome;
		}

		await releaseCommittedHandoffs(targetSuiteId);
		return outcome;
	}

	async function releaseCommittedHandoffs(activeSuiteId: string): Promise<void> {
		if (!suiteHandoff) return;
		if (suiteHandoff.releaseCommitted) {
			try {
				await suiteHandoff.releaseCommitted(activeSuiteId);
				for (const [oldSuiteId, pending] of pendingHandoffs) {
					if (pending.targetSuiteId === activeSuiteId) pendingHandoffs.delete(oldSuiteId);
				}
				return;
			} catch (cause) {
				const pending = [...pendingHandoffs.entries()].find(([, value]) => value.targetSuiteId === activeSuiteId);
				if (pending) throw new PetSuiteHandoffError(pending[0], activeSuiteId, pending[1].token, 'release', cause);
				throw cause;
			}
		}
		for (const [oldSuiteId, pending] of pendingHandoffs) {
			if (pending.targetSuiteId !== activeSuiteId) continue;
			try {
				await suiteHandoff.end(oldSuiteId, pending.token, activeSuiteId);
				pendingHandoffs.delete(oldSuiteId);
			} catch (cause) {
				throw new PetSuiteHandoffError(oldSuiteId, activeSuiteId, pending.token, 'release', cause);
			}
		}
	}

  function requireSnapshot(): PetPreferences {
    const snapshot = service.getSnapshot();
    if (!snapshot) {
      throw new Error('preferences service is not mounted yet');
    }
    return snapshot;
  }

  function requireActiveSuiteId(): string {
    return requireSnapshot().suiteLibrary.activeSuiteId;
  }

  /** 取 plan 捕获的目标套组记录；套组已被删除时报显式冲突。 */
  function requireSuiteById(preferences: PetPreferences, suiteId: string): PetSuite {
    const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);

    if (!suite) {
      throw new PetPreferencesMutationConflictError('target-suite-missing');
    }

    return suite;
  }

  function setDesktopPetSetting(setting: DesktopPetSetting): Promise<PetPreferencesSubmitOutcome> {
    if (options.persistDesktopPetSetting) return options.persistDesktopPetSetting(setting);
    return service.submit({
      kind: 'app-field',
      fingerprintSource: setting,
      recompute(current) {
        const next = patchDesktopPetSetting(current, setting);
        if (!next) throw new PetPreferencesMutationConflictError('active-suite-changed');
        return next;
      },
    });
  }

  function protectedSuiteConflict(): Promise<PetPreferencesSubmitOutcome> {
    return Promise.resolve({ status: 'conflict', reason: 'suite-protected', snapshot: requireSnapshot() });
  }

  function submit(rawPlan: RawMutationPlan): Promise<PetPreferencesSubmitOutcome> {
    if (isBuiltinPetSuiteId(rawPlan.targetSuiteId)) return protectedSuiteConflict();
    return service.submit({
      kind: rawPlan.kind,
      ...(rawPlan.operationId ? { operationId: rawPlan.operationId } : {}),
      ...(rawPlan.targetSuiteId !== undefined ? { targetSuiteId: rawPlan.targetSuiteId } : {}),
      ...(rawPlan.expectedRevision !== undefined
        ? { expectedRevision: rawPlan.expectedRevision }
        : {}),
      fingerprintSource: rawPlan.fingerprintSource,
      recompute(current) {
        const next = rawPlan.recompute(current);

        if (next === current) {
          return current;
        }

        if (rawPlan.kind === 'suite-package-upgrade' || rawPlan.kind === 'suite-package-restore') {
          return createStoredPetPreferencesValue(
            sanitizeSuitePackageReplacementPreferences(next, installedAssetRegistry),
          );
        }

        const candidate = createPetPreferencesSaveCandidate(next, current);
        if (rawPlan.kind === 'library-restore' || rawPlan.kind === 'suite-import') {
          candidate.firstMeetingPending = undefined;
        }
        const sanitized = sanitizePetPreferences({ ...candidate, installedAssetRegistry });

        return createStoredPetPreferencesValue(sanitized);
      },
    });
  }

  /**
   * active 套组域的 mutation plan（ZP-2026-0151 R1）。
   *
   * 发起时捕获 `targetSuiteId`，并把捕获值显式传给 `update`：CAS 冲突 → reload
   * → 重算期间若外部窗口切了宠，重算仍必须落到同一个套组。`update` 读取套组
   * 自有字段时必须用这个 ID 取记录，不能读 `current` 的顶层投影（那是新的
   * active 套组的值）。
   */
  function activeSuitePlan(
    operation: string,
    fingerprintPayload: Record<string, unknown>,
    update: (current: PetPreferences, targetSuiteId: string) => PetPreferences,
  ): Promise<PetPreferencesSubmitOutcome> {
    const targetSuiteId = requireActiveSuiteId();

    return submit({
      kind: 'suite-field',
      targetSuiteId,
      fingerprintSource: { operation, targetSuiteId, ...fingerprintPayload },
      recompute: (current) => {
        if (!current.suiteLibrary.suites.some((suite) => suite.id === targetSuiteId)) {
          throw new PetPreferencesMutationConflictError('target-suite-missing');
        }

        return update(current, targetSuiteId);
      },
    });
  }

  return {
    /**
     * 旁路 plan 与具名方法共用同一提交管线：recompute 输出必须经过
     * candidate → sanitize → stored 规范化，保证 envelope 内顶层投影与
     * 套组字段一致（imageSrc 等 registry 派生缓存字段统一重算）。
     */
    submitPlan: (plan) => submit({
      ...plan,
      recompute(current) {
        const draft = structuredClone(current);
        const next = plan.recompute(draft);
        if (changesBuiltinPet(current, next)) throw new PetPreferencesMutationConflictError('suite-protected');
        return next === draft ? current : next;
      },
    }),

    replacePreferences(preferences, options) {
      // 整库恢复：候选绑定发起时的 revision，冲突不自动 rebase。
      let boundToFirstCompute = false;

      return submit({
        kind: 'library-restore',
        ...(options?.operationId ? { operationId: options.operationId } : {}),
        expectedRevision: options.expectedRevision,
        fingerprintSource: {
          operation: 'replace-preferences',
          activeSuiteId: preferences.suiteLibrary.activeSuiteId,
          suiteCount: preferences.suiteLibrary.suites.length,
          galleryItemCount: preferences.galleryItems.length,
        },
        recompute(current) {
          if (boundToFirstCompute) {
            throw new PetPreferencesMutationConflictError('revision-conflict');
          }

          boundToFirstCompute = true;
          if (changesBuiltinPet(current, preferences)) throw new PetPreferencesMutationConflictError('suite-protected');

          return preferences.suiteLibrary.activeSuiteId === current.suiteLibrary.activeSuiteId
            ? preferences
            : sanitizePetPreferences(
                createPetPreferencesSaveCandidate(preferences, current),
              );
        },
      });
    },

    appendImportedSuite(suite, options) {
      if (isBuiltinPetSuiteId(suite.id)) return protectedSuiteConflict();
      const plannedSuiteId = options?.suiteId;
      const provenance = suite.provenance?.type === 'imported' ? suite.provenance : { type: 'imported' as const };
      return submit({
        kind: 'suite-import',
        ...(options?.operationId ? { operationId: options.operationId } : {}),
        // ZP-2026-0153：安装 job 在产生副作用前固定 suiteId；提交回执通过
        // targetSuiteId 把 operationId、实际套组与 committed revision 关联起来。
        ...(plannedSuiteId ? { targetSuiteId: plannedSuiteId } : {}),
        fingerprintSource: {
          operation: 'append-imported-suite',
          suiteId: plannedSuiteId ?? suite.id,
          suiteName: suite.name,
          galleryItemCount: suite.galleryItems.length,
        },
        recompute: (current) => {
          if (plannedSuiteId) {
            // A previous attempt already committed this exact operation. Nothing
            // to append; the caller reconciles against the committed snapshot.
            if (current.suiteLibrary.suites.some((existing) => existing.id === plannedSuiteId)) {
              return current;
            }

            return {
              ...current,
              suiteLibrary: {
                ...current.suiteLibrary,
                suites: [
                  ...current.suiteLibrary.suites,
                  {
                    ...suite,
                    provenance,
                    id: plannedSuiteId,
                    galleryItems: suite.galleryItems.map((item) => ({ ...item, suiteId: plannedSuiteId })),
                  },
                ],
              },
            };
          }

          const id = current.suiteLibrary.suites.some((existing) => existing.id === suite.id)
            ? createNextImportedSuiteId(current.suiteLibrary.suites)
            : suite.id;

          return {
            ...current,
            suiteLibrary: {
              ...current.suiteLibrary,
              suites: [
                ...current.suiteLibrary.suites,
                {
                  ...suite,
                  provenance,
                  id,
                  galleryItems: suite.galleryItems.map((item) => ({ ...item, suiteId: id })),
                },
              ],
            },
          };
        },
      });
    },

    replaceSuitePackage(suiteId, replacement, options) {
      if (isBuiltinPetSuiteId(replacement.id) || isBuiltinPetSuiteId(options.recoverySuiteId)) {
        return protectedSuiteConflict();
      }
      const kind = options.kind;
      let bound = false;
      return submit({
        kind,
        operationId: options.operationId,
        targetSuiteId: suiteId,
        expectedRevision: options.expectedRevision,
        fingerprintSource: {
          operation: kind,
          suiteId,
          replacementName: replacement.name,
          replacementPackageId: replacement.packageMetadata?.id ?? null,
          replacement,
          recoverySuiteId: options.recoverySuiteId ?? null,
        },
        recompute(current) {
          if (bound) throw new PetPreferencesMutationConflictError('revision-conflict');
          bound = true;
          const index = current.suiteLibrary.suites.findIndex((suite) => suite.id === suiteId);
          if (index < 0) throw new PetPreferencesMutationConflictError('target-suite-missing');
          const currentSuite = current.suiteLibrary.suites[index];
          if (kind === 'suite-package-restore') {
            const recovery = current.suiteRecoverySlots[suiteId];
            if (!recovery || recovery.suite.id !== suiteId ||
              stableStringifyForPreferencesFingerprint(recovery.suite) !== stableStringifyForPreferencesFingerprint(replacement)) {
              throw new PetPreferencesMutationConflictError('recovery-slot-unavailable');
            }
          }
          const normalizedReplacement: PetSuite = {
            ...replacement,
            id: suiteId,
            galleryItems: replacement.galleryItems.map((item) => ({ ...item, suiteId })),
          };
          const suiteRecoverySlots: PetPreferences['suiteRecoverySlots'] = {
            ...current.suiteRecoverySlots,
            [suiteId]: { suite: currentSuite, savedAt: new Date().toISOString() } satisfies PetSuiteRecoverySlot,
          };
          return {
            ...current,
            suiteLibrary: {
              ...current.suiteLibrary,
              suites: current.suiteLibrary.suites.map((suite, candidateIndex) =>
                candidateIndex === index ? normalizedReplacement : suite,
              ),
            },
            suiteRecoverySlots,
            suiteRecoveryCorruptSuiteIds: current.suiteRecoveryCorruptSuiteIds.filter((id) => id !== suiteId),
          };
        },
      });
    },

    setActiveSuiteId(suiteId, handoffOptions) {
      const oldSuiteId = requireActiveSuiteId();
      if (handoffOptions?.expectedActiveSuiteId !== undefined && handoffOptions.expectedActiveSuiteId !== oldSuiteId) {
        return Promise.resolve({ status: 'conflict', reason: 'revision-conflict', snapshot: requireSnapshot() });
      }
      const commit = () => submit({
        kind: 'app-field',
        ...(handoffOptions?.operationId ? { operationId: handoffOptions.operationId } : {}),
        fingerprintSource: { operation: 'set-active-suite', suiteId },
        recompute: (current) => {
          if (current.suiteLibrary.activeSuiteId !== oldSuiteId) {
            throw new PetPreferencesMutationConflictError('revision-conflict');
          }
          if (handoffOptions?.onlyIfIdle) requireSuiteById(current, suiteId);
          return setActiveSuiteInPreferences(current, suiteId);
        },
      });
      if (oldSuiteId === suiteId) {
        return releaseCommittedHandoffs(suiteId).then(commit);
      }
      if (handoffOptions?.onlyIfIdle) return switchIfIdle(oldSuiteId, suiteId, commit);
      return releaseCommittedHandoffs(oldSuiteId)
        .then(() => runSuiteHandoffInternal(oldSuiteId, suiteId, handoffOptions, commit));
    },
			runSuiteHandoff(oldSuiteId, targetSuiteId, handoffOptions, commit) {
				return releaseCommittedHandoffs(oldSuiteId)
					.then(() => runSuiteHandoffInternal(oldSuiteId, targetSuiteId, handoffOptions, commit));
			},

    createSuite(name) {
      const source = requireSnapshot();
      const oldSuiteId = source.suiteLibrary.activeSuiteId;
      const createdSuite = createBlankSuite(source, name);
      const commit = () => submit({
        kind: 'suite-create',
        fingerprintSource: { operation: 'create-suite', name },
        recompute: (current) => {
          if (current.suiteLibrary.activeSuiteId !== oldSuiteId
					|| current.suiteLibrary.suites.some((suite) => suite.id === createdSuite.id)) {
					throw new PetPreferencesMutationConflictError('revision-conflict');
				}
          // 先构造“未切换”的中间态再显式切换，让顶层投影（scheduler、
          // appearance、动作组与四个可选套组投影）完全按新空白套组重派生；
          // 否则旧 active 的顶层值会在保存时经 synchronize 写进新套组。
          return setActiveSuiteInPreferences(
            {
              ...current,
              suiteLibrary: {
                ...current.suiteLibrary,
                suites: [...current.suiteLibrary.suites, createdSuite],
              },
            },
            createdSuite.id,
          );
        },
      });
      return releaseCommittedHandoffs(oldSuiteId)
			.then(() => runSuiteHandoffInternal(oldSuiteId, createdSuite.id, undefined, commit));
    },

    duplicateActiveSuite(name) {
      const sourceSuiteId = requireActiveSuiteId();
      if (isBuiltinPetSuiteId(sourceSuiteId)) return protectedSuiteConflict();
      const source = requireSnapshot();
      const sourceSuite = requireSuiteById(source, sourceSuiteId);
      const duplicatedSuite = cloneSuite(sourceSuite, {
			id: createNextSuiteId(source),
			name: normalizeSuiteName(name),
		});
      const commit = () => submit({
        kind: 'suite-create',
        fingerprintSource: { operation: 'duplicate-suite', sourceSuiteId, name },
        recompute: (current) => {
			if (current.suiteLibrary.activeSuiteId !== sourceSuiteId
				|| current.suiteLibrary.suites.some((suite) => suite.id === duplicatedSuite.id)) {
				throw new PetPreferencesMutationConflictError('revision-conflict');
          }

          return {
            ...current,
            suiteLibrary: {
              activeSuiteId: duplicatedSuite.id,
              suites: [...current.suiteLibrary.suites, duplicatedSuite],
            },
          };
        },
      });
      return releaseCommittedHandoffs(sourceSuiteId)
			.then(() => runSuiteHandoffInternal(sourceSuiteId, duplicatedSuite.id, undefined, commit));
    },

    renameActiveSuite(name) {
      return activeSuitePlan('rename-suite', { name }, (current, targetSuiteId) => ({
        ...current,
        suiteLibrary: {
          ...current.suiteLibrary,
          suites: current.suiteLibrary.suites.map((suite) =>
            suite.id === targetSuiteId
              ? { ...suite, name: normalizeSuiteName(name) }
              : suite,
          ),
        },
      }));
    },

    deleteSuite(suiteId) {
      if (isBuiltinPetSuiteId(suiteId)) return protectedSuiteConflict();
      const source = requireSnapshot();
      const wasActive = source.suiteLibrary.activeSuiteId === suiteId;
      const fallbackSuiteId = wasActive
			? source.suiteLibrary.suites.find((suite) => suite.id !== suiteId)?.id
			: undefined;
      const commit = () => submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: { operation: 'delete-suite', suiteId },
        recompute: (current) => {
          if (wasActive && current.suiteLibrary.activeSuiteId !== suiteId) {
				throw new PetPreferencesMutationConflictError('revision-conflict');
			}
          if (!canDeleteSuite(current, suiteId)) {
            return current;
          }

          const suites = current.suiteLibrary.suites.filter((suite) => suite.id !== suiteId);

          if (suites.length === current.suiteLibrary.suites.length || suites.length === 0) {
            return current;
          }

          // 删除激活套组时回落到剩余第一个套组；中间态保持旧 active 指向
          // 已删除套组，再经 setActiveSuiteInPreferences 显式切换，保证顶层
          // 投影完全按回落套组重派生，被删套组的人设/配置不会迁移过去。
          return setActiveSuiteInPreferences(
            {
              ...current,
              suiteLibrary: {
                ...current.suiteLibrary,
                suites,
              },
            },
            current.suiteLibrary.activeSuiteId === suiteId
              ? suites[0].id
              : current.suiteLibrary.activeSuiteId,
          );
        },
      });
      return wasActive && fallbackSuiteId
			? releaseCommittedHandoffs(suiteId).then(() => runSuiteHandoffInternal(suiteId, fallbackSuiteId, undefined, commit))
			: commit();
    },

    setConfiguredPetScale(petScale) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-configured-pet-scale', petScale },
        recompute: (current) => ({
          ...current,
          petScale,
          localAppState: { ...current.localAppState, petScale },
        }),
      });
    },

    setPerformancePowerMode(powerMode) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-performance-power-mode', powerMode },
        recompute: (current) => ({
          ...current,
          performancePowerMode: powerMode,
        }),
      });
    },

    setRendererPreference(rendererPreference) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-renderer-preference', rendererPreference },
        recompute: (current) => ({
          ...current,
          rendererPreference,
        }),
      });
    },

    setThemePreference(themePreference) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-theme-preference', themePreference },
        recompute: (current) => current.themePreference === themePreference
          ? current
          : {
              ...current,
              themePreference,
            },
      });
    },

    setReplyBubbleDurationSeconds(seconds) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-reply-bubble-duration', seconds },
        recompute: (current) => current.replyBubbleDurationSeconds === seconds
          ? current
          : { ...current, replyBubbleDurationSeconds: seconds },
      });
    },

    setFreeActivityIntervalSeconds(seconds) {
      return setDesktopPetSetting({ key: 'freeActivityIntervalSeconds', value: clampFreeActivityIntervalSeconds(seconds) });
    },

    setActionLinesEnabled(enabled) {
      return setDesktopPetSetting({ key: 'actionLinesEnabled', value: enabled });
    },

    setFreeActivityLineChancePercent(chance) {
      return setDesktopPetSetting({ key: 'freeActivityLineChancePercent', value: sanitizeFreeActivityLineChancePercent(chance) });
    },

    setPetInteraction(suiteId, key, enabled) {
      return setDesktopPetSetting({ suiteId, key, value: enabled });
    },

    dismissPetRecommendations() {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'dismiss-pet-recommendations' },
        recompute: (current) => current.petRecommendationsDismissed === true
          ? current : { ...current, petRecommendationsDismissed: true },
      });
    },

    setGlobalShortcuts(shortcuts) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-global-shortcuts', shortcuts },
        recompute: (current) => current.globalShortcuts.quickInput === shortcuts.quickInput
          && current.globalShortcuts.togglePet === shortcuts.togglePet
          ? current
          : { ...current, globalShortcuts: { ...shortcuts } },
      });
    },

    setSchedulerConfig(schedulerConfig) {
      return activeSuitePlan(
        'set-scheduler-config',
        { schedulerConfig },
        (current, targetSuiteId) => updateSuiteById(current, targetSuiteId, {
          schedulerConfig: { ...schedulerConfig },
        }),
      );
    },

    setRestConfig(restConfig) {
      return activeSuitePlan('set-rest-config', { restConfig }, (current, targetSuiteId) =>
        updateSuiteById(current, targetSuiteId, {
          schedulerConfig: {
            freeActivityDelayMs: restConfig.idleRestDelayMs,
            freeActivityDelayJitterMs: restConfig.idleRestDelayJitterMs,
          },
          restConfig: { ...restConfig },
        }),
      );
    },

    setAppearanceSource(slot, source) {
      return activeSuitePlan('set-appearance-source', { slot, source }, (current, targetSuiteId) => {
        const suite = requireSuiteById(current, targetSuiteId);
        const { [slot]: _removed, ...appearanceRefs } = suite.appearanceRefs;

        return updateSuiteById(current, targetSuiteId, {
          appearanceSources: { ...suite.appearanceSources, [slot]: source },
          appearanceRefs,
        });
      });
    },

    resetAppearanceSource(slot) {
      return activeSuitePlan('reset-appearance-source', { slot }, (current, targetSuiteId) => {
        const suite = requireSuiteById(current, targetSuiteId);
        const { [slot]: _removed, ...appearanceSources } = suite.appearanceSources;

        return updateSuiteById(current, targetSuiteId, {
          appearanceSources,
        });
      });
    },

    setDividerPercent(dividerPercent) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-divider-percent', dividerPercent },
        recompute: (current) => ({
          ...current,
          dividerPercent,
          localAppState: { ...current.localAppState, dividerPercent },
        }),
      });
    },

    setTouchBouncePreferences(patch) {
      return setDesktopPetSetting({ key: 'touchBounce', value: patch });
    },

    setActionEditorActionGroupSetting(slot, setting) {
      return activeSuitePlan('set-action-group-setting', { slot, setting }, (current, targetSuiteId) => {
        const suite = requireSuiteById(current, targetSuiteId);

        return updateSuiteById(current, targetSuiteId, {
          actionEditorActionGroupSettings: {
            ...suite.actionEditorActionGroupSettings,
            [slot]: setting,
          },
          actionGroups: (suite.actionGroups ?? []).map((actionGroup) =>
            actionGroup.visualSlot === slot && actionGroup.source !== 'user'
              ? {
                  ...actionGroup,
                  durationMs: setting.durationMs,
                  selectedAppliedActionId: setting.selectedAppliedActionId,
                }
              : actionGroup,
          ),
        });
      });
    },

    resetActionEditorActionGroupSetting(slot) {
      return activeSuitePlan('reset-action-group-setting', { slot }, (current, targetSuiteId) => {
        const suite = requireSuiteById(current, targetSuiteId);
        const { [slot]: _removed, ...actionEditorActionGroupSettings } =
          suite.actionEditorActionGroupSettings;
        const defaultActionGroups = createDefaultPetActionEditorSuiteActionGroups({
          actionGroupSettings: {},
        });
        const defaultActionGroup = defaultActionGroups.find(
          (actionGroup) => actionGroup.visualSlot === slot && actionGroup.source !== 'user',
        );

        return updateSuiteById(current, targetSuiteId, {
          actionEditorActionGroupSettings,
          actionGroups: defaultActionGroup
            ? (suite.actionGroups ?? []).map((actionGroup) =>
                actionGroup.visualSlot === slot && actionGroup.source !== 'user'
                  ? { ...defaultActionGroup }
                  : actionGroup,
              )
            : (suite.actionGroups ?? []),
        });
      });
    },

    setCreatedActionGroupAsset(actionGroupId, selection) {
      return activeSuitePlan(
        'set-created-action-group-asset',
        { actionGroupId, assetRef: selection.assetRef ?? null },
        (current, targetSuiteId) =>
          setCreatedActionGroupAssetInPreferences(current, actionGroupId, selection, targetSuiteId),
      );
    },

    deleteActionEditorActionGroup(actionGroupId) {
      return activeSuitePlan(
        'delete-action-editor-action-group',
        { actionGroupId },
        (current, targetSuiteId) =>
          deleteActionEditorActionGroupFromPreferences(current, actionGroupId, targetSuiteId),
      );
    },

    deleteCreatedActionGroup(actionGroupId) {
      return activeSuitePlan(
        'delete-created-action-group',
        { actionGroupId },
        (current, targetSuiteId) =>
          deleteCreatedActionGroupFromPreferences(current, actionGroupId, targetSuiteId),
      );
    },

    setGalleryItems(galleryItems) {
      return activeSuitePlan('set-gallery-items', { count: galleryItems.length }, (current, targetSuiteId) =>
        updateSuiteGalleryItemsById(current, targetSuiteId, galleryItems),
      );
    },

    appendSuiteGalleryItems(suiteId, galleryItems) {
      return submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: {
          operation: 'append-suite-gallery-items',
          suiteId,
          itemIds: galleryItems.map((item) => item.id),
        },
        recompute: (current) => {
          const targetSuite = current.suiteLibrary.suites.find((suite) => suite.id === suiteId);
          if (!targetSuite) {
            throw new PetPreferencesMutationConflictError('target-suite-missing');
          }

          const existingIds = new Set(targetSuite.galleryItems.map((item) => item.id));
          const additions = galleryItems.filter((item) => {
            if (existingIds.has(item.id)) return false;
            existingIds.add(item.id);
            return true;
          }).map((item) => ({ ...item, suiteId }));

          if (additions.length === 0) {
            return current;
          }

          return updateSuiteGalleryItemsById(
            current,
            suiteId,
            [...targetSuite.galleryItems, ...additions],
          );
        },
      });
    },

    prependSuiteGalleryItems(suiteId, galleryItems) {
      return submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: {
          operation: 'prepend-suite-gallery-items',
          suiteId,
          itemIds: galleryItems.map((item) => item.id),
        },
        recompute: (current) => {
          const targetSuite = current.suiteLibrary.suites.find((suite) => suite.id === suiteId);
          if (!targetSuite) {
            throw new PetPreferencesMutationConflictError('target-suite-missing');
          }

          const existingIds = new Set(targetSuite.galleryItems.map((item) => item.id));
          const additions = galleryItems.filter((item) => {
            if (existingIds.has(item.id)) return false;
            existingIds.add(item.id);
            return true;
          }).map((item) => ({ ...item, suiteId }));

          if (additions.length === 0) {
            return current;
          }

          return updateSuiteGalleryItemsById(
            current,
            suiteId,
            [...additions, ...targetSuite.galleryItems],
          );
        },
      });
    },

    deleteSuiteGalleryItems(suiteId, itemIds) {
      const requestedItemIds = [...new Set(itemIds)];
      let lastSummary: PetGalleryBatchDeleteSummary | null = null;

      const outcomePromise = submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: {
          operation: 'delete-suite-gallery-items',
          suiteId,
          itemIds: requestedItemIds,
        },
        recompute: (current) => {
          const plan = planPetGalleryBatchDeletion(
            current,
            suiteId,
            requestedItemIds,
            { installedAssetRegistry },
          );
          if (!plan) {
            throw new PetPreferencesMutationConflictError('target-suite-missing');
          }

          lastSummary = plan.summary;
          if (plan.summary.removedCount === 0) {
            return current;
          }

          return pruneBatchDeletedGalleryLegacyItems(
            updateSuiteGalleryItemsById(current, suiteId, plan.nextGalleryItems),
            plan,
          );
        },
      });

      return outcomePromise.then((outcome): PetGalleryBatchDeleteSubmitOutcome => {
        if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
          return outcome;
        }

        // The last classification belongs to the successfully submitted or
        // unchanged recompute, after any revision-conflict retry.
        const summary = lastSummary ?? planPetGalleryBatchDeletion(
          outcome.snapshot,
          suiteId,
          requestedItemIds,
          { installedAssetRegistry },
        )?.summary;

        return {
          ...outcome,
          summary: summary ?? {
            requestedCount: requestedItemIds.length,
            removedCount: 0,
            lockedCount: 0,
            missingCount: requestedItemIds.length,
          },
        };
      });
    },

    setGalleryItemUserImageName(itemId, userImageName) {
      return activeSuitePlan('set-gallery-item-name', { itemId, userImageName }, (current, targetSuiteId) => {
        const suite = requireSuiteById(current, targetSuiteId);

        return updateSuiteGalleryItemsById(
          current,
          targetSuiteId,
          suite.galleryItems.map((item) =>
            item.id === itemId ? { ...item, userImageName } : item,
          ),
        );
      });
    },

    deleteGalleryItem(itemId) {
      return activeSuitePlan('delete-gallery-item', { itemId }, (current, targetSuiteId) => {
        const suite = requireSuiteById(current, targetSuiteId);
        const item = suite.galleryItems.find((galleryItem) => galleryItem.id === itemId);

        if (!item) {
          return current;
        }

        const usage = collectGalleryAssetUsage(current.suiteLibrary);

        if (resolveGalleryItemUsage(item, usage).locked) {
          return current;
        }

        return updateSuiteGalleryItemsById(
          current,
          targetSuiteId,
          suite.galleryItems.filter((galleryItem) => galleryItem.id !== itemId),
        );
      });
    },

    setGallerySystemItemName(itemId, name) {
      if (isBuiltinPetSuiteId(requireActiveSuiteId())) return protectedSuiteConflict();
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-gallery-system-item-name', itemId, name },
        recompute: (current) => {
          const nextGallerySystemItemNames = { ...current.gallerySystemItemNames };
          const normalizedName = name.trim();

          if (normalizedName.length === 0) {
            delete nextGallerySystemItemNames[itemId];
          } else {
            nextGallerySystemItemNames[itemId] = normalizedName;
          }

          return {
            ...current,
            gallerySystemItemNames: nextGallerySystemItemNames,
            localAppState: {
              ...current.localAppState,
              gallerySystemItemNames: nextGallerySystemItemNames,
            },
          };
        },
      });
    },

    setActiveSuitePersona(aiPersona) {
      return activeSuitePlan('set-active-suite-persona', { aiPersona }, (current, targetSuiteId) =>
        updateSuiteById(current, targetSuiteId, { aiPersona: retainCanonicalLegacyMemory(aiPersona, requireSuiteById(current, targetSuiteId).aiPersona) }),
      );
    },
    setActiveSuiteAvatar(avatar, galleryItems = []) {
      return activeSuitePlan('set-active-suite-avatar', { avatar: avatar ?? null }, (current, targetSuiteId) => {
        const suite = requireSuiteById(current, targetSuiteId);
        const existing = suite.galleryItems;
        const seen = new Set(existing.map((item) => item.assetRef
          ? `${item.assetRef.type}:${item.assetRef.assetId}`
          : item.assetId ?? item.id));
        const memberships = galleryItems.filter((item) => {
          const ref = item.assetRef;
          if (!ref || ref.type !== 'user') return false;
          const key = `${ref.type}:${ref.assetId}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const withAvatar = updateSuiteById(current, targetSuiteId, { avatar });

        // 成员必须经 updateSuiteGalleryItemsById 写入：它给条目打上目标 suiteId，
        // 并（目标仍是 active 时）同步顶层 / localAppState 投影。裸 updateSuiteById
        // 写出无归属成员，会被旧数据通道判给默认套组（ZP-2026-0144）。
        return memberships.length > 0
          ? updateSuiteGalleryItemsById(withAvatar, targetSuiteId, [...existing, ...memberships])
          : withAvatar;
      });
    },

    setActiveSuiteChatStage(chatStage, suiteId = requireActiveSuiteId()) {
      const profile = chatStage ? { ...chatStage } : undefined;
      return submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: { operation: 'set-active-suite-chat-stage', suiteId, chatStage: profile ?? null },
        recompute(current) {
          requireSuiteById(current, suiteId);
          return updateSuiteById(current, suiteId, { chatStage: profile });
        },
      });
    },

    setSuiteIdleMotionStyle(suiteId, style) {
      const idleMotionStyle = normalizePetIdleMotionStyle(style);
      if (isBuiltinPetSuiteId(suiteId)) {
        // The bundled record is app-owned (ADR 0020); its choice lives in the
        // profile instead, so this plan must not carry the protected target id.
        return submit({
          kind: 'app-field',
          fingerprintSource: { operation: 'set-suite-idle-motion-style', suiteId, idleMotionStyle },
          recompute(current) {
            const suite = requireSuiteById(current, suiteId);
            if (resolveSuiteIdleMotionStyle(suite, current) === idleMotionStyle) {
              return current;
            }

            return { ...current, builtinIdleMotionOverride: idleMotionStyle };
          },
        });
      }
      return submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: { operation: 'set-suite-idle-motion-style', suiteId, idleMotionStyle },
        recompute(current) {
          const suite = requireSuiteById(current, suiteId);
          // Compare the stored field, not the effective style: a suite without
          // the field already plays sway, yet picking sway there is still the
          // user's explicit choice and must be written.
          if (suite.idleMotionStyle === idleMotionStyle) {
            return current;
          }

          return updateSuiteById(current, suiteId, { idleMotionStyle: idleMotionStyle });
        },
      });
    },

    resetSurfaceEditablePreferences() {
      return activeSuitePlan('reset-surface-editable-preferences', {}, (current, targetSuiteId) =>
        updateSuiteById(current, targetSuiteId, {
          schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG },
          restConfig: { ...DEFAULT_PET_REST_CONFIG },
          appearanceSources: {},
          appearanceRefs: {},
        }),
      );
    },
  };
}
