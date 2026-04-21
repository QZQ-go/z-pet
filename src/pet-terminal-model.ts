import { getAppliedPetActionsForMode } from './pet-applied-actions';
import type { PetVisualSlot } from './pet-appearance';

export interface PetActionGroupSetting {
  durationMs: number;
  selectedAppliedActionId: string | null;
}

export interface PetTerminalModelInput {
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
}

export interface PetTerminalActionGroup {
  slot: PetVisualSlot;
  name: string;
  description: string;
  availableAppliedActions: Array<{ id: string; label: string }>;
  defaultAppliedActionId: string | null;
  selectedAppliedActionId: string | null;
  selectedAppliedActionLabel: string | null;
  canSwitchAction: boolean;
  runtimeActionLabels: string[];
  runtimeActionSummary: string;
  hasRuntimeAction: boolean;
  durationMs: number;
  selectedAppliedActionPlaybackMode: 'once' | 'loop' | null;
  selectedAppliedActionEffectPresets: string;
  isCustomized: boolean;
  stateGroupId: PetTerminalStateGroupId;
  stateGroupName: string;
  stateGroupTag: string;
  stateGroupRuleSummary: string;
}

export interface PetTerminalModel {
  actionGroups: PetTerminalActionGroup[];
}

const DEFAULT_ACTION_DURATION_MS = 5_000;

const TERMINAL_GROUP_DEFINITIONS = [
  {
    id: 'idle',
    name: '静息状态组',
    tag: '静息',
    ruleSummary: '其他状态结束后默认回到这里。',
    actionGroups: [
      {
        slot: 'idle',
        name: '默认动作组',
        description: '静息状态的默认展示动作。',
      },
    ],
  },
  {
    id: 'free-activity',
    name: '自由活动状态组',
    tag: '自由活动',
    ruleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
    actionGroups: [
      {
        slot: 'rest-phone',
        name: '手机动作组',
        description: '自由活动中的拿手机表现。',
      },
      {
        slot: 'rest-tiptoe',
        name: '踮脚动作组',
        description: '自由活动中的踮脚表现。',
      },
      {
        slot: 'rest-popsicle',
        name: '冰棍动作组',
        description: '自由活动中的吃冰棍表现。',
      },
      {
        slot: 'rest-looking',
        name: '张望动作组',
        description: '自由活动中的四处张望表现。',
      },
    ],
  },
  {
    id: 'user-feedback',
    name: '用户反馈状态组',
    tag: '用户反馈',
    ruleSummary: '可打断当前状态，结束后回到原状态。',
    actionGroups: [
      {
        slot: 'feedback-head-pat',
        name: '摸头反馈组',
        description: '用户触发摸头反馈时使用的动作。',
      },
      {
        slot: 'feedback-shy',
        name: '害羞反馈组',
        description: '用户触发害羞反馈时使用的动作。',
      },
      {
        slot: 'feedback-phone-call',
        name: '电话反馈组',
        description: '用户触发电话反馈时使用的动作。',
      },
    ],
  },
  {
    id: 'working',
    name: '工作状态组',
    tag: '工作',
    ruleSummary: '由外部工作信号驱动。',
    actionGroups: [
      {
        slot: 'working',
        name: '工作动作组',
        description: '桌宠进入工作状态时使用的展示动作。',
      },
    ],
  },
] as const;

export type PetTerminalStateGroupId = (typeof TERMINAL_GROUP_DEFINITIONS)[number]['id'];

type TerminalGroupDefinition = (typeof TERMINAL_GROUP_DEFINITIONS)[number];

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

function createTerminalActionGroup(
  definition: TerminalGroupDefinition,
  actionGroup: TerminalGroupDefinition['actionGroups'][number],
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): PetTerminalActionGroup {
  const setting = actionGroupSettings[actionGroup.slot];
  const appliedActions = getAppliedPetActionsForMode(actionGroup.slot);
  const availableAppliedActions = appliedActions.map((action) => ({
    id: action.reviewActionId,
    label: action.label,
  }));
  const defaultAppliedAction = appliedActions[0] ?? null;
  const storedSelectedAppliedAction =
    setting?.selectedAppliedActionId == null
      ? null
      : appliedActions.find((action) => action.reviewActionId === setting.selectedAppliedActionId) ?? null;
  const selectedAppliedAction = storedSelectedAppliedAction ?? defaultAppliedAction;
  const runtimeActionLabels = availableAppliedActions.map((action) => action.label);

  return {
    slot: actionGroup.slot,
    name: actionGroup.name,
    description: actionGroup.description,
    availableAppliedActions,
    defaultAppliedActionId: defaultAppliedAction?.reviewActionId ?? null,
    selectedAppliedActionId: selectedAppliedAction?.reviewActionId ?? null,
    selectedAppliedActionLabel: selectedAppliedAction?.label ?? null,
    canSwitchAction: availableAppliedActions.length > 1,
    runtimeActionLabels,
    runtimeActionSummary: createRuntimeActionSummary(
      runtimeActionLabels,
      selectedAppliedAction?.label ?? null,
    ),
    hasRuntimeAction: runtimeActionLabels.length > 0,
    durationMs: setting?.durationMs ?? DEFAULT_ACTION_DURATION_MS,
    selectedAppliedActionPlaybackMode: selectedAppliedAction?.playbackMode ?? null,
    selectedAppliedActionEffectPresets:
      selectedAppliedAction?.effectPresets.join(' ') ?? '',
    isCustomized: typeof appearanceSources[actionGroup.slot] === 'string',
    stateGroupId: definition.id,
    stateGroupName: definition.name,
    stateGroupTag: definition.tag,
    stateGroupRuleSummary: definition.ruleSummary,
  };
}

export function createDesktopPetTerminalModel({
  appearanceSources,
  actionGroupSettings,
}: PetTerminalModelInput): PetTerminalModel {
  return {
    actionGroups: TERMINAL_GROUP_DEFINITIONS.flatMap((definition) =>
      definition.actionGroups.map((actionGroup) =>
        createTerminalActionGroup(definition, actionGroup, appearanceSources, actionGroupSettings),
      ),
    ),
  };
}
