import { describe, expect, it } from 'vitest';
import { createDesktopPetTerminalModel } from './pet-terminal-model';

describe('pet-terminal-model', () => {
  function getActionGroup(slot: string) {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });
    const actionGroup = model.actionGroups.find((group) => group.slot === slot);

    expect(actionGroup).toBeDefined();

    if (!actionGroup) {
      throw new Error(`Expected action group for ${slot}`);
    }

    return actionGroup;
  }

  it('returns flat action groups with attached state-group metadata', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });

    expect(model.actionGroups.map((group) => group.slot)).toEqual([
      'idle',
      'rest-phone',
      'rest-tiptoe',
      'rest-popsicle',
      'rest-looking',
      'feedback-head-pat',
      'feedback-shy',
      'feedback-phone-call',
      'working',
    ]);

    expect(getActionGroup('rest-phone')).toMatchObject({
      stateGroupId: 'free-activity',
      stateGroupName: '自由活动状态组',
      stateGroupTag: '自由活动',
      stateGroupRuleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
    });

    expect(getActionGroup('feedback-shy')).toMatchObject({
      stateGroupId: 'user-feedback',
      stateGroupName: '用户反馈状态组',
      stateGroupTag: '用户反馈',
    });
  });

  it('derives duration, customization status, and runtime summaries per flat action group', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {
        idle: 'data:image/png;base64,idle',
        'rest-phone': 'data:image/png;base64,phone',
      },
      actionGroupSettings: {
        'rest-phone': { durationMs: 6500, selectedAppliedActionId: null },
      },
    });
    const restPhone = model.actionGroups.find((group) => group.slot === 'rest-phone');
    const idle = model.actionGroups.find((group) => group.slot === 'idle');

    expect(restPhone).toMatchObject({
      durationMs: 6500,
      isCustomized: true,
      runtimeActionSummary: '当前没有已应用的运行时动作映射',
    });
    expect(restPhone?.stateGroupRuleSummary).toContain('随机选择动作组');

    expect(idle).toMatchObject({
      isCustomized: true,
      runtimeActionSummary: '当前没有已应用的运行时动作映射',
    });
    expect(idle?.stateGroupRuleSummary).toContain('默认回到这里');
  });

  it('includes applied action labels and selects the current runtime action for remapped slots', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {
        'feedback-shy': { durationMs: 7000, selectedAppliedActionId: 'smug-tilt' },
      },
    });
    const shyGroup = model.actionGroups.find((group) => group.slot === 'feedback-shy');
    const tiptoeGroup = model.actionGroups.find((group) => group.slot === 'rest-tiptoe');

    expect(tiptoeGroup).toMatchObject({
      runtimeActionLabels: ['跳一跳'],
      runtimeActionSummary: '当前动作：跳一跳',
      selectedAppliedActionId: 'stretch-pop',
      selectedAppliedActionLabel: '跳一跳',
      selectedAppliedActionPlaybackMode: 'once',
    });
    expect(tiptoeGroup?.selectedAppliedActionEffectPresets).toContain('overshoot-bounce');

    expect(shyGroup).toMatchObject({
      availableAppliedActions: [
        { id: 'smug-tilt', label: '得意歪头' },
        { id: 'panic-shake', label: '害羞抖动' },
      ],
      runtimeActionLabels: ['得意歪头', '害羞抖动'],
      runtimeActionSummary: '当前动作：得意歪头',
      selectedAppliedActionId: 'smug-tilt',
      selectedAppliedActionLabel: '得意歪头',
      selectedAppliedActionPlaybackMode: 'loop',
    });
    expect(shyGroup?.selectedAppliedActionEffectPresets).toContain('micro-tilt');
  });

  it('keeps runtime-applied facts separate from the removed legacy actionType field', () => {
    const shyGroup = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {
        'feedback-shy': { durationMs: 7000, selectedAppliedActionId: 'panic-shake' },
      },
    }).actionGroups.find((group) => group.slot === 'feedback-shy');

    expect(shyGroup?.runtimeActionSummary).toBe('当前动作：害羞抖动');
    expect(shyGroup?.selectedAppliedActionId).toBe('panic-shake');
    expect(shyGroup).not.toHaveProperty('actionType');
  });
});
