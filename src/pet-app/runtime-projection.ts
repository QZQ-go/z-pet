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
  resolvePetActionRoutesForRuntime,
  type PetActionRouteDiagnostic,
  type PetActionRoutesV1,
  type ResolvedPetActionRouteTarget,
} from "../suite/pet-action-routes";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import {
  DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS,
  DEFAULT_SYSTEM_ASSET_IDS,
} from "../asset-store/pet-asset-registry";
import {
  clampRestDurationMs,
  type PetTriggerBindings,
  type PetTriggerToken,
  type PetPreferences,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
} from "../state/pet-preferences";
import type {
  PetRuntimeAvailableActionGroupMode,
  PetRuntimeActionGroupMode,
  PetRuntimeClickFeedbackMode,
  PetRuntimeTriggerBindingTarget,
  PetRuntimeTriggerBindings,
  PetRuntimeTriggerToken,
  PetSchedulerConfig,
} from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
import { createSuiteScopedAppearanceSources } from "../state/pet-appearance-preferences";
import { isTemplateSeededSuite } from "../state/pet-suite-policy";
import type { PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";
import {
  compilePetRuntimeActionGroups,
} from "./runtime-action-adapter";
import type {
  PetRuntimeActionGroup,
} from "../runtime/pet-runtime-contract";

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

export interface PetRuntimeProjection {
  actionGroups: PetActionEditorActionGroup[];
  freeActivityActionGroups: PetActionEditorActionGroup[];
  runtimeActionGroups: PetRuntimeActionGroup[];
  runtimeFreeActivityActionGroups: PetRuntimeActionGroup[];
  availableActionGroupModes: PetRuntimeAvailableActionGroupMode[];
  selectedAppliedActionIds: Partial<Record<PetVisualSlot, string | null>>;
  actionTemplates: readonly PetActionTemplateDefinitionV1[];
  triggerBindings: PetRuntimeTriggerBindings;
  actionRouteDiagnostics: PetActionRouteDiagnostic[];
}

export function createPetRuntimeProjection({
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

  const availableActionGroupModes = Array.from(
    new Set(
      runtimeActionGroups.map((actionGroup) => actionGroup.slot),
    ),
  );
  const availableActionGroupIds = new Set(
    runtimeActionGroups.map((actionGroup) => actionGroup.id),
  );
  const existingActionGroupIds = new Set(
    actionEditorModel.actionGroups.map((actionGroup) => actionGroup.id),
  );
  const actionGroupModeById = new Map(
    runtimeActionGroups.map((actionGroup) => [
      actionGroup.id,
      actionGroup.slot as PetRuntimeActionGroupMode,
    ]),
  );

  const resolvedActionRoutes = resolvePetActionRoutesForRuntime({
    actionRoutes,
    runtimeActiveActionGroupIds: availableActionGroupIds,
    existingActionGroupIds,
  });

  return {
    actionGroups: runtimeActionGroups,
    freeActivityActionGroups: runtimeActionGroups.filter(
      (actionGroup) => actionGroup.summary.stateGroupId === "free-activity",
    ),
    runtimeActionGroups: compilePetRuntimeActionGroups(runtimeActionGroups),
    runtimeFreeActivityActionGroups: compilePetRuntimeActionGroups(
      runtimeActionGroups.filter(
        (actionGroup) => actionGroup.summary.stateGroupId === "free-activity",
      ),
    ),
    availableActionGroupModes,
    selectedAppliedActionIds: runtimeActionGroups.reduce<
      Partial<Record<PetVisualSlot, string | null>>
    >((selectedAppliedActionIds, actionGroup) => {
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
    actionRouteDiagnostics: resolvedActionRoutes.map(
      (target) => target.diagnostic,
    ),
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
  const runtimeTokens = [
    "pet-click.head",
    "pet-click.body",
    "context-menu.feedback",
    "scheduler.free-activity",
    "ai.action.expression",
    "ai.action.expression-singing",
    "ai.action.expression-crying",
    "ai.action.expression-angry",
    "ai.action.expression-happy",
    "ai.action.expression-sleepy",
    "ai.action.expression-smug",
    "ai.action.expression-confused",
    "ai.expression.happy",
    "ai.expression.shy",
    "ai.presence.thinking",
    "ai.presence.working",
  ] as const satisfies readonly PetRuntimeTriggerToken[];

  return runtimeTokens.reduce<PetRuntimeTriggerBindings>(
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
  const fallbackBindings = {
    "pet-click.head": "feedback-head-pat",
    "pet-click.body": "feedback-shy",
    "context-menu.feedback": "feedback-phone-call",
    "scheduler.free-activity": SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
    "ai.action.expression": "expression",
    "ai.action.expression-singing": "expression-singing",
    "ai.action.expression-crying": "expression-crying",
    "ai.action.expression-angry": "expression-angry",
    "ai.action.expression-happy": "expression-happy",
    "ai.action.expression-sleepy": "expression-sleepy",
    "ai.action.expression-smug": "expression-smug",
    "ai.action.expression-confused": "expression-confused",
    "ai.expression.happy": "expression-happy",
    "ai.expression.shy": "feedback-shy",
    "ai.presence.thinking": "feedback-thinking",
    "ai.presence.working": "working",
  } satisfies Partial<Record<PetTriggerToken, string | null>>;
  const bindings = triggerBindings ?? (fallbackBindings as PetTriggerBindings);

  return {
    "pet-click.head": resolveRuntimeTriggerBinding(
      bindings["pet-click.head"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "pet-click.body": resolveRuntimeTriggerBinding(
      bindings["pet-click.body"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "context-menu.feedback": resolveRuntimeTriggerBinding(
      bindings["context-menu.feedback"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "scheduler.free-activity": resolveRuntimeTriggerBinding(
      bindings["scheduler.free-activity"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.action.expression": resolveRuntimeTriggerBinding(
      bindings["ai.action.expression"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.action.expression-singing": resolveRuntimeTriggerBinding(
      bindings["ai.action.expression-singing"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.action.expression-crying": resolveRuntimeTriggerBinding(
      bindings["ai.action.expression-crying"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.action.expression-angry": resolveRuntimeTriggerBinding(
      bindings["ai.action.expression-angry"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.action.expression-happy": resolveRuntimeTriggerBinding(
      bindings["ai.action.expression-happy"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.action.expression-sleepy": resolveRuntimeTriggerBinding(
      bindings["ai.action.expression-sleepy"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.action.expression-smug": resolveRuntimeTriggerBinding(
      bindings["ai.action.expression-smug"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.action.expression-confused": resolveRuntimeTriggerBinding(
      bindings["ai.action.expression-confused"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.expression.happy": resolveRuntimeTriggerBinding(
      bindings["ai.expression.happy"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.expression.shy": resolveRuntimeTriggerBinding(
      bindings["ai.expression.shy"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.presence.thinking": resolveRuntimeTriggerBinding(
      bindings["ai.presence.thinking"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
    "ai.presence.working": resolveRuntimeTriggerBinding(
      bindings["ai.presence.working"] === undefined
        ? fallbackBindings["ai.presence.working"]
        : bindings["ai.presence.working"],
      availableActionGroupIds,
      actionGroupModeById,
    ),
  };
}

function resolveRuntimeTriggerBinding(
  actionGroupId: string | null | undefined,
  availableActionGroupIds: ReadonlySet<string>,
  actionGroupModeById: ReadonlyMap<string, PetRuntimeActionGroupMode>,
): PetRuntimeTriggerBindingTarget | null {
  if (actionGroupId === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID) {
    return {
      actionGroupId: "",
      actionToken: "rest-phone",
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
  const allowsSystemDefaultMaterialPools = isTemplateSeededSuite(activeSuite);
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

  return createPetRuntimeProjection({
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
}

const REST_DURATION_OVERRIDE_SLOTS = [
  "rest-phone",
  "rest-tiptoe",
  "rest-popsicle",
  "rest-looking",
] as const satisfies readonly PetMode[];

const CLICK_FEEDBACK_DURATION_OVERRIDE_SLOTS = [
  "feedback-head-pat",
  "feedback-shy",
] as const satisfies readonly PetMode[];

export function resolveRestDurationOverrides(
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetMode, number>> {
  return REST_DURATION_OVERRIDE_SLOTS.reduce<Partial<Record<PetMode, number>>>(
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
