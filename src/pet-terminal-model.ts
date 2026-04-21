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
  runtimeActionLabels: string[];
  runtimeActionSummary: string;
  hasRuntimeAction: boolean;
  durationMs: number;
  selectedAppliedActionId: string | null;
  selectedAppliedActionLabel: string | null;
  selectedAppliedActionPlaybackMode: 'once' | 'loop' | null;
  selectedAppliedActionEffectPresets: string;
  isCustomized: boolean;
}

export interface PetTerminalStateGroup {
  id: 'idle' | 'free-activity' | 'user-feedback' | 'working';
  name: string;
  description: string;
  runtimeActionLabels: string[];
  runtimeActionSummary: string;
  hasRuntimeActions: boolean;
  ruleSummary: string;
  actionGroupCount: number;
  resourceOverrideCount: number;
  actionGroups: PetTerminalActionGroup[];
}

export interface PetTerminalModel {
  stateGroups: PetTerminalStateGroup[];
}

const DEFAULT_ACTION_DURATION_MS = 5_000;

const TERMINAL_ACTION_GROUP_COPY: Record<PetVisualSlot, { name: string; description: string }> = {
  idle: {
    name: '默认动作组',
    description: '静息状态的默认展示动作。',
  },
  working: {
    name: '工作动作组',
    description: '桌宠进入工作状态时使用的展示动作。',
  },
  'rest-phone': {
    name: '手机动作组',
    description: '自由活动中的拿手机表现。',
  },
  'rest-tiptoe': {
    name: '踮脚动作组',
    description: '自由活动中的踮脚表现。',
  },
  'rest-popsicle': {
    name: '冰棍动作组',
    description: '自由活动中的吃冰棍表现。',
  },
  'rest-looking': {
    name: '张望动作组',
    description: '自由活动中的四处张望表现。',
  },
  'feedback-head-pat': {
    name: '摸头反馈组',
    description: '用户触发摸头反馈时使用的动作。',
  },
  'feedback-shy': {
    name: '害羞反馈组',
    description: '用户触发害羞反馈时使用的动作。',
  },
  'feedback-phone-call': {
    name: '电话反馈组',
    description: '用户触发电话反馈时使用的动作。',
  },
};

const TERMINAL_GROUP_DEFINITIONS = [
  {
    id: 'idle',
    name: '静息状态组',
    description: '桌宠的默认归位状态。',
    ruleSummary: '其他状态结束后默认回到这里。',
    slots: ['idle'],
  },
  {
    id: 'free-activity',
    name: '自由活动状态组',
    description: '空闲后随机触发的轻动作集合。',
    ruleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
    slots: ['rest-phone', 'rest-tiptoe', 'rest-popsicle', 'rest-looking'],
  },
  {
    id: 'user-feedback',
    name: '用户反馈状态组',
    description: '由用户交互直接触发的反馈动作集合。',
    ruleSummary: '可打断当前状态，结束后回到原状态。',
    slots: ['feedback-head-pat', 'feedback-shy', 'feedback-phone-call'],
  },
  {
    id: 'working',
    name: '工作状态组',
    description: '预留给工作中的桌宠表现。',
    ruleSummary: '由外部工作信号驱动。',
    slots: ['working'],
  },
] as const;

type TerminalGroupDefinition = (typeof TERMINAL_GROUP_DEFINITIONS)[number];

function createTerminalActionGroup(
  slot: PetVisualSlot,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): PetTerminalActionGroup {
  const setting = actionGroupSettings[slot];
  const presentation = TERMINAL_ACTION_GROUP_COPY[slot];
  const availableAppliedActions = getAppliedPetActionsForMode(slot).map((action) => ({
    id: action.reviewActionId,
    label: action.label,
  }));
  const runtimeActionLabels = availableAppliedActions.map((action) => action.label);
  const selectedAppliedAction =
    availableAppliedActions.find((action) => action.id === setting?.selectedAppliedActionId)
    ?? availableAppliedActions[0]
    ?? null;

  return {
    slot,
    name: presentation.name,
    description: presentation.description,
    availableAppliedActions,
    runtimeActionLabels,
    runtimeActionSummary:
      selectedAppliedAction !== null
        ? `当前动作：${selectedAppliedAction.label}`
        : runtimeActionLabels.length === 0
        ? '当前没有已应用的运行时动作映射'
        : `当前已应用动作：${runtimeActionLabels.join(' / ')}`,
    hasRuntimeAction: runtimeActionLabels.length > 0,
    durationMs: setting?.durationMs ?? DEFAULT_ACTION_DURATION_MS,
    selectedAppliedActionId: selectedAppliedAction?.id ?? null,
    selectedAppliedActionLabel: selectedAppliedAction?.label ?? null,
    selectedAppliedActionPlaybackMode:
      getAppliedPetActionsForMode(slot).find((action) => action.reviewActionId === selectedAppliedAction?.id)
        ?.playbackMode ?? null,
    selectedAppliedActionEffectPresets:
      getAppliedPetActionsForMode(slot)
        .find((action) => action.reviewActionId === selectedAppliedAction?.id)
        ?.effectPresets.join(' ') ?? '',
    isCustomized: typeof appearanceSources[slot] === 'string',
  };
}

function createTerminalStateGroup(
  definition: TerminalGroupDefinition,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): PetTerminalStateGroup {
  const actionGroups = definition.slots.map((slot) =>
    createTerminalActionGroup(slot, appearanceSources, actionGroupSettings),
  );
  const runtimeActionLabels = Array.from(
    new Set(actionGroups.flatMap((group) => group.runtimeActionLabels)),
  );
  const selectedActionLabels = Array.from(
    new Set(
      actionGroups.flatMap((group) =>
        group.selectedAppliedActionLabel === null ? [] : [group.selectedAppliedActionLabel],
      ),
    ),
  );

  return {
    id: definition.id,
    name: definition.name,
    description: definition.description,
    runtimeActionLabels,
    runtimeActionSummary:
      selectedActionLabels.length > 0
        ? `当前动作：${selectedActionLabels.join(' / ')}`
        : runtimeActionLabels.length === 0
        ? '当前没有已应用的运行时动作映射'
        : `当前已应用动作：${runtimeActionLabels.join(' / ')}`,
    hasRuntimeActions: runtimeActionLabels.length > 0,
    ruleSummary: definition.ruleSummary,
    actionGroupCount: actionGroups.length,
    resourceOverrideCount: actionGroups.filter((group) => group.isCustomized).length,
    actionGroups,
  };
}

export function createDesktopPetTerminalModel({
  appearanceSources,
  actionGroupSettings,
}: PetTerminalModelInput): PetTerminalModel {
  return {
    stateGroups: TERMINAL_GROUP_DEFINITIONS.map((definition) =>
      createTerminalStateGroup(definition, appearanceSources, actionGroupSettings),
    ),
  };
}
