import { describe, expect, it } from 'vitest';
import { createDesktopPetTerminalModel } from './pet-terminal-model';

describe('pet-terminal-model', () => {
  it('returns flat action groups with attached state-group metadata', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });
    const actionGroups = model.actionGroups;

    expect(actionGroups).toEqual(expect.any(Array));

    const getActionGroup = (slot: string) => {
      const actionGroup = actionGroups.find((group) => group.slot === slot);

      expect(actionGroup).toBeDefined();

      if (!actionGroup) {
        throw new Error(`Expected action group for ${slot}`);
      }

      return actionGroup;
    };

    expect(actionGroups.map((group) => group.slot)).toEqual([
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
    });

    expect(getActionGroup('feedback-shy')).toMatchObject({
      stateGroupId: 'user-feedback',
      stateGroupName: '用户反馈状态组',
      stateGroupTag: '用户反馈',
    });
  });

  it('derives status and state-group context for each flat action group', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {
        idle: 'data:image/png;base64,idle',
        'rest-phone': 'data:image/png;base64,phone',
      },
      actionGroupSettings: {
        'rest-phone': { durationMs: 6500, actionType: 'sway' },
      },
    });
    const actionGroups = model.actionGroups;

    expect(actionGroups).toEqual(expect.any(Array));

    const getActionGroup = (slot: string) => {
      const actionGroup = actionGroups.find((group) => group.slot === slot);

      expect(actionGroup).toBeDefined();

      if (!actionGroup) {
        throw new Error(`Expected action group for ${slot}`);
      }

      return actionGroup;
    };

    const restPhone = getActionGroup('rest-phone');
    const idle = getActionGroup('idle');

    expect(restPhone).toMatchObject({
      durationMs: 6500,
      actionType: 'sway',
      isCustomized: true,
    });
    expect(restPhone.stateGroupRuleSummary).toContain('空闲后触发');
    expect(restPhone.stateGroupRuleSummary).toContain('随机选择动作组');
    expect(restPhone.stateGroupRuleSummary).toContain('静息态');

    expect(idle).toMatchObject({
      isCustomized: true,
    });
    expect(idle.stateGroupRuleSummary).toContain('默认回到这里');
  });
});
