import type { PetVisualSlot } from './pet-appearance';
import { getAppliedPetActionsForMode } from './pet-applied-actions';

export interface PetActionGroupSetting {
  durationMs: number;
  selectedAppliedActionId: string | null;
}

export interface PetTerminalModelInput {
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
}

const TERMINAL_STATE_GROUP_IDS = ['idle', 'free-activity', 'user-feedback', 'working'] as const;

export type PetTerminalStateGroupId = (typeof TERMINAL_STATE_GROUP_IDS)[number];
export type PetTerminalActionGroupId = PetVisualSlot;

export interface PetTerminalActionGroupDefinition {
  id: PetTerminalActionGroupId;
  behaviorState: PetTerminalStateGroupId;
  visualSlot: PetVisualSlot;
  name: string;
  description: string;
  stateGroupName: string;
  stateGroupTag: string;
  stateGroupRuleSummary: string;
}

export interface PetTerminalActionGroupEditableProjection {
  durationMs: number;
  selectedAppliedActionId: string | null;
  isCustomized: boolean;
}

export interface PetTerminalActionGroupSummary {
  availableAppliedActions: Array<{ id: string; label: string }>;
  defaultAppliedActionId: string | null;
  selectedAppliedActionId: string | null;
  selectedAppliedActionLabel: string | null;
  runtimeActionLabels: string[];
  runtimeActionSummary: string;
  canSwitchAction: boolean;
  selectedAppliedActionPlaybackMode: 'once' | 'loop' | null;
  selectedAppliedActionEffectPresets: string;
  hasRuntimeAction: boolean;
  stateGroupId: PetTerminalStateGroupId;
  stateGroupName: string;
  stateGroupTag: string;
  stateGroupRuleSummary: string;
}

export interface PetTerminalActionGroup {
  id: PetTerminalActionGroupId;
  slot: PetVisualSlot;
  definition: PetTerminalActionGroupDefinition;
  editable: PetTerminalActionGroupEditableProjection;
  summary: PetTerminalActionGroupSummary;
}

export interface PetTerminalModel {
  actionGroups: PetTerminalActionGroup[];
}

const DEFAULT_ACTION_DURATION_MS = 5_000;

const TERMINAL_ACTION_GROUP_DEFINITIONS = [
  {
    id: 'idle',
    behaviorState: 'idle',
    visualSlot: 'idle',
    name: '默认动作组',
    description: '静息状态的默认展示动作。',
    stateGroupName: '静息状态组',
    stateGroupTag: '静息',
    stateGroupRuleSummary: '其他状态结束后默认回到这里。',
  },
  {
    id: 'rest-phone',
    behaviorState: 'free-activity',
    visualSlot: 'rest-phone',
    name: '手机动作组',
    description: '自由活动中的拿手机表现。',
    stateGroupName: '自由活动状态组',
    stateGroupTag: '自由活动',
    stateGroupRuleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
  },
  {
    id: 'rest-tiptoe',
    behaviorState: 'free-activity',
    visualSlot: 'rest-tiptoe',
    name: '踮脚动作组',
    description: '自由活动中的踮脚表现。',
    stateGroupName: '自由活动状态组',
    stateGroupTag: '自由活动',
    stateGroupRuleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
  },
  {
    id: 'rest-popsicle',
    behaviorState: 'free-activity',
    visualSlot: 'rest-popsicle',
    name: '冰棍动作组',
    description: '自由活动中的吃冰棍表现。',
    stateGroupName: '自由活动状态组',
    stateGroupTag: '自由活动',
    stateGroupRuleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
  },
  {
    id: 'rest-looking',
    behaviorState: 'free-activity',
    visualSlot: 'rest-looking',
    name: '张望动作组',
    description: '自由活动中的四处张望表现。',
    stateGroupName: '自由活动状态组',
    stateGroupTag: '自由活动',
    stateGroupRuleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
  },
  {
    id: 'feedback-head-pat',
    behaviorState: 'user-feedback',
    visualSlot: 'feedback-head-pat',
    name: '摸头反馈组',
    description: '用户触发摸头反馈时使用的动作。',
    stateGroupName: '用户反馈状态组',
    stateGroupTag: '用户反馈',
    stateGroupRuleSummary: '可打断当前状态，结束后回到原状态。',
  },
  {
    id: 'feedback-shy',
    behaviorState: 'user-feedback',
    visualSlot: 'feedback-shy',
    name: '害羞反馈组',
    description: '用户触发害羞反馈时使用的动作。',
    stateGroupName: '用户反馈状态组',
    stateGroupTag: '用户反馈',
    stateGroupRuleSummary: '可打断当前状态，结束后回到原状态。',
  },
  {
    id: 'feedback-phone-call',
    behaviorState: 'user-feedback',
    visualSlot: 'feedback-phone-call',
    name: '电话反馈组',
    description: '用户触发电话反馈时使用的动作。',
    stateGroupName: '用户反馈状态组',
    stateGroupTag: '用户反馈',
    stateGroupRuleSummary: '可打断当前状态，结束后回到原状态。',
  },
  {
    id: 'working',
    behaviorState: 'working',
    visualSlot: 'working',
    name: '工作动作组',
    description: '桌宠进入工作状态时使用的展示动作。',
    stateGroupName: '工作状态组',
    stateGroupTag: '工作',
    stateGroupRuleSummary: '由外部工作信号驱动。',
  },
] as const satisfies readonly PetTerminalActionGroupDefinition[];

const TERMINAL_ACTION_GROUP_DEFINITION_BY_ID = Object.fromEntries(
  TERMINAL_ACTION_GROUP_DEFINITIONS.map((definition) => [definition.id, definition]),
) as Record<PetTerminalActionGroupId, PetTerminalActionGroupDefinition>;

const TERMINAL_ACTION_GROUP_SLOT_BY_ID = Object.fromEntries(
  TERMINAL_ACTION_GROUP_DEFINITIONS.map((definition) => [definition.id, definition.visualSlot]),
) as Record<PetTerminalActionGroupId, PetVisualSlot>;

export function resolvePetTerminalActionGroupSlot(actionGroupId: PetTerminalActionGroupId): PetVisualSlot {
  return TERMINAL_ACTION_GROUP_SLOT_BY_ID[actionGroupId];
}

export function getPetTerminalActionGroupDefinition(
  actionGroupId: PetTerminalActionGroupId,
): PetTerminalActionGroupDefinition {
  return TERMINAL_ACTION_GROUP_DEFINITION_BY_ID[actionGroupId];
}

function createRuntimeActionSummary(
  runtimeActionLabels: string[],
  selectedAppliedActionLabel: string | null,
): string {
  if (selectedAppliedActionLabel !== null) {
    return `当前动作：${selectedAppliedActionLabel}`;
  }

  if (runtimeActionLabels.length === 0) {
    return '当前没有已应用的运行时动作映射';
  }

  return `当前已应用动作：${runtimeActionLabels.join(' / ')}`;
}

function createEditableProjection(
  slot: PetVisualSlot,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): PetTerminalActionGroupEditableProjection {
  const setting = actionGroupSettings[slot];

  return {
    durationMs: setting?.durationMs ?? DEFAULT_ACTION_DURATION_MS,
    selectedAppliedActionId: setting?.selectedAppliedActionId ?? null,
    isCustomized: typeof appearanceSources[slot] === 'string',
  };
}

function createActionGroupSummary(
  slot: PetVisualSlot,
  definition: PetTerminalActionGroupDefinition,
  editable: PetTerminalActionGroupEditableProjection,
): PetTerminalActionGroupSummary {
  const appliedActions = getAppliedPetActionsForMode(slot);
  const availableAppliedActions = appliedActions.map((action) => ({
    id: action.reviewActionId,
    label: action.label,
  }));
  const defaultAppliedAction = appliedActions[0] ?? null;
  const selectedAppliedAction = editable.selectedAppliedActionId
    ? appliedActions.find((action) => action.reviewActionId === editable.selectedAppliedActionId) ?? defaultAppliedAction
    : defaultAppliedAction;
  const runtimeActionLabels = availableAppliedActions.map((action) => action.label);
  const selectedAppliedActionLabel = selectedAppliedAction?.label ?? null;

  return {
    availableAppliedActions,
    defaultAppliedActionId: defaultAppliedAction?.reviewActionId ?? null,
    selectedAppliedActionId: selectedAppliedAction?.reviewActionId ?? null,
    selectedAppliedActionLabel,
    runtimeActionLabels,
    runtimeActionSummary: createRuntimeActionSummary(runtimeActionLabels, selectedAppliedActionLabel),
    canSwitchAction: availableAppliedActions.length > 1,
    selectedAppliedActionPlaybackMode: selectedAppliedAction?.playbackMode ?? null,
    selectedAppliedActionEffectPresets: selectedAppliedAction?.effectPresets.join(' ') ?? '',
    hasRuntimeAction: runtimeActionLabels.length > 0,
    stateGroupId: definition.behaviorState,
    stateGroupName: definition.stateGroupName,
    stateGroupTag: definition.stateGroupTag,
    stateGroupRuleSummary: definition.stateGroupRuleSummary,
  };
}

function createTerminalActionGroup(
  definition: PetTerminalActionGroupDefinition,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): PetTerminalActionGroup {
  const slot = resolvePetTerminalActionGroupSlot(definition.id);
  const editableProjection = createEditableProjection(slot, appearanceSources, actionGroupSettings);
  const summary = createActionGroupSummary(slot, definition, editableProjection);
  const editable = {
    ...editableProjection,
    selectedAppliedActionId: summary.selectedAppliedActionId,
  };

  return {
    id: definition.id,
    slot,
    definition,
    editable,
    summary,
  };
}

export function createDesktopPetTerminalModel({
  appearanceSources,
  actionGroupSettings,
}: PetTerminalModelInput): PetTerminalModel {
  return {
    actionGroups: TERMINAL_ACTION_GROUP_DEFINITIONS.map((definition) =>
      createTerminalActionGroup(definition, appearanceSources, actionGroupSettings),
    ),
  };
}
