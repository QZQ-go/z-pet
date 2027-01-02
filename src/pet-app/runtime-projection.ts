import type { PetSuite } from "../suite/pet-suite-model";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { createRuntimeClipSource } from "./runtime-clip-source";
import {
  createDesktopPetActionEditorModel,
  type PetActionEditorActionGroup,
  type PetActionEditorResolvedActionGroupMaterialPool,
  type PetActionEditorCreatedActionGroupInput,
  type PetActionEditorSuiteActionGroupInput,
  type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import {
  projectPetActionEditorInputsFromActionGroupsV2,
  projectPetTriggerBindingsFromActionGroupsV2,
} from "../suite/pet-action-group-v2";
import {
  derivePetActionRoutesFromLegacy,
  getPetActionRouteSanitizationDiagnostics,
  resolvePetActionRoutesForRuntime,
  type PetActionRoutesV1,
  type ResolvedPetActionRouteTarget,
} from "../suite/pet-action-routes";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import {
  BUILT_IN_ASSET_REGISTRY,
  DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS,
  DEFAULT_SYSTEM_ASSET_IDS,
} from "../asset-store/pet-asset-registry";
import {
  clampRestDurationMs,
  DEFAULT_PET_TRIGGER_BINDINGS,
  type PetTriggerBindings,
  type PetPreferences,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
} from "../state/pet-preferences";
import {
  compilePetActionCapabilityRegistry,
  PET_ACTION_CAPABILITY_DEFINITIONS,
} from "../suite/pet-action-capability-registry";
import { PET_TRIGGER_TOKENS } from "../suite/pet-trigger-semantics";
import {
  DEFAULT_PET_SPEECH_POSE_FREQUENCY,
  sanitizePetSpeechPoseConfig,
} from "../suite/pet-speech-pose";
import type {
  PetRuntimeActionGroup,
  PetRuntimeActionGroupMode,
  PetRuntimeAvailableActionGroupMode,
  PetRuntimeClickFeedbackMode,
  PetRuntimeMaterialSelection,
  PetRuntimeTriggerBindingTarget,
  PetRuntimeTriggerBindings,
  PetSchedulerConfig,
} from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
import { createSuiteScopedAppearanceSources } from "../state/pet-appearance-preferences";
import { stableStringifyForPreferencesFingerprint } from "../state/pet-preferences-repository";
import { isBuiltinPetSuite } from "../state/pet-suite-policy";
import type { PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";
import {
  compilePetRuntimeActionGroups,
} from "./runtime-action-adapter";
import type { PetRuntimeProjection, PetRuntimeSpeechPoseCandidate } from "../runtime/pet-runtime-projection";
export type { PetRuntimeProjection } from "../runtime/pet-runtime-projection";

/** A read-only view of the authored facts for one accepted desktop selection.
 * The scheduler, model and expression routes never draw from this list. */
export function projectPetInteractionAction(preferences: PetPreferences, selection: PetRuntimeMaterialSelection) {
  if (selection.suiteId !== preferences.suiteLibrary.activeSuiteId) return;
  const group = preferences.actionGroupsV2?.groups.find(group => group.id === selection.actionGroupId);
  if (!group || group.lifecycle.state !== "active") return;
  const materials = group.visual.materialPool.materials;
  const legacy = selection.materialId === selection.actionGroupId + ":legacy-single";
  const material = materials.find(item => item.id === selection.materialId)
    ?? (legacy && materials.length === 1 ? materials[0] : undefined);
  if (!material?.enabled && !(legacy && materials.length === 0)) return;
  const materialId = material?.id ?? selection.materialId;
  const clipId = selection.clipRef?.id;
  if (selection.kind === "clip-candidate" && (material?.clipRef?.id !== clipId || !material?.clipRef?.enabled)) return;
  return {
    materialId,
    lines: group.lines ?? [],
    descriptions: group.descriptions ?? [],
    // A scale-only save can reorder JSON keys across the native round trip.
    // Compare authored values so the active cue survives that reflow.
    revision: stableStringifyForPreferencesFingerprint([group, preferences.actionRoutes]),
  } as const;
}

function isUnmodifiedDefaultSystemMaterialPool(
  pool: PetActionEditorResolvedActionGroupMaterialPool,
): boolean {
  const defaultAssetIds = DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS[
    pool.actionGroupId as keyof typeof DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS
  ];

  const defaultSingleAssetId =
    DEFAULT_SYSTEM_ASSET_IDS[
      pool.actionGroupId as keyof typeof DEFAULT_SYSTEM_ASSET_IDS
    ];

  if (
    defaultSingleAssetId &&
    pool.materialRefs.length === 1 &&
    pool.materialRefs[0]?.enabled &&
    pool.coverAssetRef?.type === "system" &&
    pool.coverAssetRef.assetId === defaultSingleAssetId &&
    pool.materialRefs[0].assetRef.type === "system" &&
    pool.materialRefs[0].assetRef.assetId === defaultSingleAssetId
  ) {
    return true;
  }

  if (
    !defaultAssetIds ||
    pool.coverAssetRef?.type !== "system" ||
    pool.coverAssetRef.assetId !== defaultAssetIds[0]
  ) {
    return false;
  }

  return (
    pool.materialRefs.length === defaultAssetIds.length &&
    pool.materialRefs.every(
      (material, index) =>
        material.enabled &&
        material.assetRef.type === "system" &&
        material.assetRef.assetId === defaultAssetIds[index],
    )
  );
}

function hasDefaultSystemMultiMaterialPool(actionGroupId: string): boolean {
  return actionGroupId in DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS;
}

// The V2 projection rebuilds pools from refs only; the resolved src map lives
// on the sanitized flat pools. Without this merge, imported suites' user
// asset materials lose their srcs and their action groups drop out of the
// runtime (isRuntimeActiveActionGroup requires a material with a src).
function mergeResolvedMaterialSources(
  pool: PetActionEditorResolvedActionGroupMaterialPool,
  resolvedPools: readonly PetActionEditorResolvedActionGroupMaterialPool[],
): PetActionEditorResolvedActionGroupMaterialPool {
  const resolvedPool = resolvedPools.find(
    (candidate) => candidate.actionGroupId === pool.actionGroupId,
  );
  const resolvedMaterialSources = resolvedPool?.resolvedMaterialSources;

  if (!resolvedMaterialSources) {
    return pool;
  }

  return {
    ...pool,
    resolvedMaterialSources: { ...resolvedMaterialSources },
  };
}

export function createPetRuntimeProjection({
  suiteId,
  clips,
  installedAssetRegistry,
  appearanceSources,
  actionEditorActionGroupSettings,
  actionGroups,
  actionTemplates,
  createdActionGroups = [],
  actionGroupMaterialPools = [],
  removedActionEditorActionGroupIds = [],
  triggerBindings,
  actionRoutes,
}: {
  suiteId?: string;
  clips?: PetSuite["clips"];
  installedAssetRegistry?: InstalledAssetRegistry;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionEditorActionGroupSettings: Partial<
    Record<PetVisualSlot, PetActionGroupSetting>
  >;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  actionTemplates?: readonly PetActionTemplateDefinitionV1[];
  createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
  actionGroupMaterialPools?: PetActionEditorResolvedActionGroupMaterialPool[];
  removedActionEditorActionGroupIds?: string[];
  triggerBindings?: PetTriggerBindings;
  actionRoutes?: PetActionRoutesV1;
}): PetRuntimeProjection {
  const actionEditorModel = createDesktopPetActionEditorModel({
    appearanceSources,
    actionGroupSettings: actionEditorActionGroupSettings,
    actionGroups,
    actionTemplates,
    createdActionGroups,
    actionGroupMaterialPools,
    removedActionEditorActionGroupIds,
  });
  const runtimeActionGroups = actionEditorModel.actionGroups.filter(
    (actionGroup) =>
      isRuntimeActiveActionGroup(actionGroup, appearanceSources),
  );

  const availableActionGroupModes = Array.from(new Set(
    runtimeActionGroups.map((actionGroup) =>
      actionGroup.summary.stateGroupId === "free-activity"
        ? "free-activity" as const
        : actionGroup.slot,
    ),
  ));
  const availableActionGroupIds = new Set(
    runtimeActionGroups.map((actionGroup) => actionGroup.id),
  );
  const existingActionGroupIds = new Set(
    actionEditorModel.actionGroups.map((actionGroup) => actionGroup.id),
  );
  const actionGroupModeEntries: Array<[string, PetRuntimeActionGroupMode]> = [];
  for (const actionGroup of runtimeActionGroups) {
    if (actionGroup.slot !== "idle") {
      actionGroupModeEntries.push([
        actionGroup.id,
        actionGroup.summary.stateGroupId === "free-activity"
          ? "free-activity"
          : actionGroup.slot,
      ]);
    }
  }
  const actionGroupModeById = new Map(actionGroupModeEntries);
  const idleActionGroupIds = new Set(
    actionEditorModel.actionGroups
      .filter((actionGroup) => actionGroup.slot === "idle")
      .map((actionGroup) => actionGroup.id),
  );

  const resolvedActionRoutes = resolvePetActionRoutesForRuntime({
    actionRoutes,
    runtimeActiveActionGroupIds: availableActionGroupIds,
    existingActionGroupIds,
    idleActionGroupIds,
  });
  const actionRouteDiagnostics = [
    ...getPetActionRouteSanitizationDiagnostics(actionRoutes),
    ...resolvedActionRoutes.map((target) => target.diagnostic),
  ];
  const actionCapabilityRegistry = compilePetActionCapabilityRegistry(
    actionRouteDiagnostics.flatMap((diagnostic) => {
      if (!diagnostic.token) {
        return [];
      }
      const capability = PET_ACTION_CAPABILITY_DEFINITIONS.find(
        (definition) => definition.triggerToken === diagnostic.token,
      );
      if (!capability) {
        return [];
      }

      return [{
        token: capability.token,
        routeId: diagnostic.routeId,
        status: diagnostic.status,
        ...(diagnostic.reason ? { reason: diagnostic.reason } : {}),
        skippedActionGroupIds: diagnostic.skippedActionGroupIds,
      }];
    }),
  );
  const freeActivityActionGroups = runtimeActionGroups.filter(
    (actionGroup) => actionGroup.summary.stateGroupId === "free-activity",
  );
  const availableActionCapabilities = Array.from(actionCapabilityRegistry.values())
    .filter((diagnostic) => diagnostic.status !== "unavailable")
    .filter((diagnostic) =>
      diagnostic.token !== "free-activity" || freeActivityActionGroups.length > 0,
    )
    .map((diagnostic) => diagnostic.token);

  const compiledGroups = compilePetRuntimeActionGroups(runtimeActionGroups, suiteId);
  const clipSource = createRuntimeClipSource(
    suiteId, appearanceSources.idle ?? BUILT_IN_ASSET_REGISTRY[DEFAULT_SYSTEM_ASSET_IDS.idle].src,
    clips, compiledGroups, installedAssetRegistry,
  );
  return {
    ...(clipSource ? {clipSource} : {}),
    actionGroups: runtimeActionGroups,
    freeActivityActionGroups,
    runtimeActionGroups: compiledGroups,
    runtimeFreeActivityActionGroups: compiledGroups.filter(group => group.summary.stateGroupId === "free-activity"),
    availableActionGroupModes,
    availableActionCapabilities,
    selectedAppliedActionIds: runtimeActionGroups.reduce<
      Partial<Record<PetVisualSlot, string | null>>
    >((selectedAppliedActionIds, actionGroup) => {
      // A custom group can reuse a built-in slot without replacing that
      // slot's own fallback motion. Route playback reads the group directly.
      if (actionGroup.id !== actionGroup.slot && availableActionGroupIds.has(actionGroup.slot)) {
        return selectedAppliedActionIds;
      }
      selectedAppliedActionIds[actionGroup.slot] =
        actionGroup.summary.selectedTemplateFailureReason !== null
          ? actionGroup.summary.selectedAppliedActionId
          : actionGroup.summary.runtimeSelectedAppliedActionId;
      return selectedAppliedActionIds;
    }, {}),
    actionTemplates: actionTemplates ?? [],
    triggerBindings: actionRoutes
      ? resolveRuntimeTriggerBindingsFromRoutes(
          resolvedActionRoutes,
          actionGroupModeById,
        )
      : resolveRuntimeTriggerBindings(
          triggerBindings,
          availableActionGroupIds,
          actionGroupModeById,
        ),
    actionRouteDiagnostics,
    actionCapabilityRegistry,
    // Without a suite there is nothing to speak from; the suite projection below decides.
    quickReplySpeechPose: { candidates: [], frequency: DEFAULT_PET_SPEECH_POSE_FREQUENCY },
  };
}

/**
 * Compile the declarative routes into the runtime trigger bindings: each
 * available route becomes a runnable target (pool routes carry their
 * runnable group ids for the scheduler), unavailable routes resolve to a
 * disabled binding while their reason stays visible in the diagnostics.
 */
function resolveRuntimeTriggerBindingsFromRoutes(
  resolvedActionRoutes: ResolvedPetActionRouteTarget[],
  actionGroupModeById: ReadonlyMap<string, PetRuntimeActionGroupMode>,
): PetRuntimeTriggerBindings {
  const routesByToken = new Map(
    resolvedActionRoutes.map((target) => [target.token, target]),
  );
  return PET_TRIGGER_TOKENS.reduce<PetRuntimeTriggerBindings>(
    (bindings, token) => {
      const route = routesByToken.get(token);

      if (!route || route.diagnostic.status === "unavailable") {
        bindings[token] = null;
        return bindings;
      }

      if (route.selection.type === "single") {
        const actionToken = actionGroupModeById.get(
          route.selection.actionGroupId,
        );
        bindings[token] = actionToken
          ? {
              actionGroupId: route.selection.actionGroupId,
              actionToken,
              completion: route.completion,
            }
          : null;
        return bindings;
      }

      const firstPoolActionGroupId = route.selection.actionGroupIds.find(
        (actionGroupId) => actionGroupModeById.has(actionGroupId),
      );
      const actionToken = firstPoolActionGroupId
        ? actionGroupModeById.get(firstPoolActionGroupId)
        : undefined;
      bindings[token] = actionToken
        ? {
            actionGroupId: "",
            actionToken,
            completion: route.completion,
            poolActionGroupIds: [...route.selection.actionGroupIds],
          }
        : null;
      return bindings;
    },
    {} as PetRuntimeTriggerBindings,
  );
}

function isRuntimeActiveActionGroup(
  actionGroup: PetActionEditorActionGroup,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
): boolean {
  if (actionGroup.definition.isFallbackAnchor || actionGroup.slot === "idle") {
    return true;
  }

  if (actionGroup.summary.selectedTemplateFailureReason !== null) {
    return false;
  }

  if (actionGroup.materialPool && !actionGroup.materialPool.usesLegacySingleMaterial) {
    return actionGroup.materialPool.enabledMaterials.some((material) => material.src);
  }

  const groupVisualSrc = actionGroup.resolvedVisual?.src.trim();
  if (groupVisualSrc) {
    return true;
  }

  return appearanceSources[actionGroup.slot] !== "";
}

function resolveRuntimeTriggerBindings(
  triggerBindings: PetTriggerBindings | undefined,
  availableActionGroupIds: ReadonlySet<string>,
  actionGroupModeById: ReadonlyMap<string, PetRuntimeActionGroupMode>,
): PetRuntimeTriggerBindings {
  const bindings = triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS;

  return PET_TRIGGER_TOKENS.reduce<PetRuntimeTriggerBindings>((nextBindings, token) => {
    const configuredActionGroupId = bindings[token];
    const actionGroupId = configuredActionGroupId === undefined
      ? DEFAULT_PET_TRIGGER_BINDINGS[token] ?? null
      : configuredActionGroupId;
    nextBindings[token] = resolveRuntimeTriggerBinding(
      actionGroupId,
      availableActionGroupIds,
      actionGroupModeById,
    );
    return nextBindings;
  }, {} as PetRuntimeTriggerBindings);
}

function resolveRuntimeTriggerBinding(
  actionGroupId: string | null | undefined,
  availableActionGroupIds: ReadonlySet<string>,
  actionGroupModeById: ReadonlyMap<string, PetRuntimeActionGroupMode>,
): PetRuntimeTriggerBindingTarget | null {
  if (actionGroupId === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID) {
    return {
      actionGroupId: "",
      actionToken: "free-activity",
    };
  }

  if (!actionGroupId || !availableActionGroupIds.has(actionGroupId)) {
    return null;
  }

  const actionToken = actionGroupModeById.get(actionGroupId);

  if (!actionToken) {
    return null;
  }

  return {
    actionGroupId,
    actionToken,
  };
}

export function createPetRuntimeProjectionFromPreferences(
  preferences: Pick<
    PetPreferences,
    | "appearanceSources"
    | "actionEditorActionGroupSettings"
    | "actionGroups"
    | "actionGroupsV2"
    | "actionTemplates"
    | "actionRoutes"
    | "createdActionGroups"
    | "actionGroupMaterialPools"
    | "removedActionEditorActionGroupIds"
    | "suiteLibrary"
  > & { triggerBindings?: PetPreferences["triggerBindings"] },
  options: {
    installedAssetRegistry?: InstalledAssetRegistry;
    appearanceSources?: Partial<Record<PetVisualSlot, string>>;
  } = {},
): PetRuntimeProjection {
  const appearanceSources =
    options.appearanceSources ??
    createSuiteScopedAppearanceSources({
      appearanceSources: preferences.appearanceSources,
      suiteLibrary: preferences.suiteLibrary,
    });
  const actionGroupsV2Projection = projectPetActionEditorInputsFromActionGroupsV2(
    preferences.actionGroupsV2,
  );
  const activeSuite = preferences.suiteLibrary.suites.find(
    (suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
  );
  const allowsSystemDefaultMaterialPools = isBuiltinPetSuite(activeSuite);
  const triggerBindings = projectPetTriggerBindingsFromActionGroupsV2(
    preferences.actionGroupsV2,
    preferences.triggerBindings,
  ) ?? preferences.triggerBindings;
  // Routes are the canonical trigger contract: use the stored routes, or
  // derive them once from the canonical V2 groups plus the legacy bindings.
  const actionRoutes = preferences.actionRoutes ??
    activeSuite?.actionRoutes ??
    (preferences.actionGroupsV2
      ? derivePetActionRoutesFromLegacy({
          actionGroupsV2: preferences.actionGroupsV2,
          triggerBindings,
        })
      : undefined);

  const projection = createPetRuntimeProjection({
    suiteId: activeSuite?.id,
    clips: activeSuite?.clips,
    installedAssetRegistry: options.installedAssetRegistry,
    appearanceSources,
    actionEditorActionGroupSettings:
      preferences.actionEditorActionGroupSettings,
    actionGroups: actionGroupsV2Projection?.actionGroups ?? preferences.actionGroups,
    createdActionGroups:
      actionGroupsV2Projection?.createdActionGroups ??
      preferences.createdActionGroups,
    actionGroupMaterialPools:
      actionGroupsV2Projection?.actionGroupMaterialPools.map((pool) =>
        mergeResolvedMaterialSources(pool, preferences.actionGroupMaterialPools ?? []),
      ).filter((pool) => {
        const actionGroup = actionGroupsV2Projection.actionGroups?.find(
          (candidate) => candidate.id === pool.actionGroupId,
        );
        // Source-only legacy suites have no asset refs to put in a V2 pool.
        if (
          pool.materialRefs.length === 0 && actionGroup &&
          !activeSuite?.appearanceRefs[actionGroup.visualSlot] &&
          appearanceSources[actionGroup.visualSlot]
        ) {
          return false;
        }

        // Free activities share one slot; resolving them via its fallback
        // would erase explicit variants when copying or importing the suite.
        if (actionGroup?.stateGroupId === "free-activity" && pool.materialRefs.length) return true;
        if (pool.materialRefs.some(material => material.clipRef)) return true;
        return !(
          actionGroup &&
          appearanceSources[actionGroup.visualSlot] &&
          isUnmodifiedDefaultSystemMaterialPool(pool) &&
          (!allowsSystemDefaultMaterialPools ||
            !hasDefaultSystemMultiMaterialPool(pool.actionGroupId))
        );
      }) ?? preferences.actionGroupMaterialPools,
    actionTemplates: preferences.actionTemplates ?? activeSuite?.actionTemplates,
    removedActionEditorActionGroupIds:
      actionGroupsV2Projection?.removedActionEditorActionGroupIds ??
      preferences.removedActionEditorActionGroupIds ??
      [],
    triggerBindings,
    actionRoutes,
  });
  // The bundled narrator is a gallery pose, not a persisted action or a new
  // AI capability. Give it the normal runtime flip, hit test and lease only
  // while the template still uses the matching character's idle artwork.
  const idle = activeSuite?.appearanceRefs.idle;
  const narration = BUILT_IN_ASSET_REGISTRY["bundled/xiaoz-feedback-narrating"];
  const id = "system:quick-reply-narration";
  const narrationDefaultApplies = allowsSystemDefaultMaterialPools
    && idle?.type === "system" && idle.assetId === DEFAULT_SYSTEM_ASSET_IDS.idle
    && (appearanceSources.idle === undefined || appearanceSources.idle === BUILT_IN_ASSET_REGISTRY[idle.assetId].src)
    && Boolean(narration) && projection.availableActionGroupModes.includes("expression")
    && !projection.runtimeActionGroups.some((group) => group.id === id);
  // ZP-2026-0229: speaking poses are the suite's own configuration. An untouched
  // 小 Z template keeps the narrator as its implicit default; an explicit empty
  // list means the user unbound speaking, and other suites talk from their idle.
  const speechPose = sanitizePetSpeechPoseConfig(activeSuite?.speechPose);
  const speechPoseIds = speechPose
    ? speechPose.actionGroupIds
    : narrationDefaultApplies ? [id] : [];
  if (narrationDefaultApplies && speechPoseIds.includes(id)) {
    projection.runtimeActionGroups.push({
      id,
      slot: "expression",
      editable: { durationMs: 0, selectedAppliedActionId: null },
      resolvedVisual: { src: narration.src, hitTestSrc: narration.hitTestSrc, assetKey: narration.assetId },
      materialPool: { actionGroupId: id, usesLegacySingleMaterial: true, coverMaterial: null, enabledMaterials: [], materials: [] },
      summary: { selectedTemplateFailureReason: null, runtimeSelectedAppliedActionId: null },
    });
  }
  projection.quickReplySpeechPose = {
    candidates: compileQuickReplySpeechPoseCandidates(speechPoseIds, projection.runtimeActionGroups, projection.availableActionGroupModes),
    frequency: speechPose?.frequency ?? DEFAULT_PET_SPEECH_POSE_FREQUENCY,
  };
  return projection;
}

/** Keep the configured order; drop groups that cannot play, and never offer a material without a source. */
export function compileQuickReplySpeechPoseCandidates(
	actionGroupIds: readonly string[],
	groups: readonly PetRuntimeActionGroup[],
	availableActionGroupModes: readonly PetRuntimeAvailableActionGroupMode[],
): PetRuntimeSpeechPoseCandidate[] {
  const candidates: PetRuntimeSpeechPoseCandidate[] = [];
  for (const actionGroupId of actionGroupIds) {
    if (candidates.some((candidate) => candidate.actionGroupId === actionGroupId)) continue;
    const group = groups.find((candidate) => candidate.id === actionGroupId);
    if (!group || group.summary.selectedTemplateFailureReason) continue;
    // Speaking from idle is the fallback, not a pose; the runtime only plays non-idle groups.
    if (!group.slot || group.slot === "idle" || !availableActionGroupModes.includes(group.slot)) continue;
    const materialIds = group.materialPool.usesLegacySingleMaterial
      ? []
      : group.materialPool.enabledMaterials.filter((material) => material.src).map((material) => material.id);
    if (!group.materialPool.usesLegacySingleMaterial && materialIds.length === 0) continue;
    candidates.push({ actionToken: group.slot as PetRuntimeActionGroupMode, actionGroupId, materialIds });
  }
  return candidates;
}

const FREE_ACTIVITY_DURATION_OVERRIDE_SLOTS = [
  "free-activity",
] as const satisfies readonly PetMode[];

const CLICK_FEEDBACK_DURATION_OVERRIDE_SLOTS = [
  "feedback-head-pat",
  "feedback-shy",
] as const satisfies readonly PetMode[];

export function resolveRestDurationOverrides(
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetMode, number>> {
  return FREE_ACTIVITY_DURATION_OVERRIDE_SLOTS.reduce<Partial<Record<PetMode, number>>>(
    (overrides, slot) => {
      const durationMs = actionGroupSettings[slot]?.durationMs;

      if (typeof durationMs === "number" && Number.isFinite(durationMs)) {
        overrides[slot] = clampRestDurationMs(durationMs);
      }

      return overrides;
    },
    {},
  );
}

export function resolveClickFeedbackDurationOverrides(
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetRuntimeClickFeedbackMode, number>> {
  return CLICK_FEEDBACK_DURATION_OVERRIDE_SLOTS.reduce<
    Partial<Record<PetRuntimeClickFeedbackMode, number>>
  >((overrides, slot) => {
    const durationMs = actionGroupSettings[slot]?.durationMs;

    if (typeof durationMs === "number" && Number.isFinite(durationMs)) {
      overrides[slot] = clampRestDurationMs(durationMs);
    }

    return overrides;
  }, {});
}

export function areSchedulerConfigsEqual(
  left: PetSchedulerConfig,
  right: PetSchedulerConfig,
): boolean {
  return (
    left.freeActivityDelayMs === right.freeActivityDelayMs &&
    left.freeActivityDelayJitterMs === right.freeActivityDelayJitterMs
  );
}
