import { describe, expect, it } from 'vitest';
import { createDesktopPetTerminalModel } from './pet-terminal-model';

describe('pet-terminal-model', () => {
  it('groups the current visual slots into the approved state groups', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });

    expect(model.stateGroups.map((group) => group.id)).toEqual([
      'idle',
      'free-activity',
      'user-feedback',
      'working',
    ]);

    expect(
      model.stateGroups
        .find((group) => group.id === 'idle')
        ?.actionGroups.map((group) => group.slot),
    ).toEqual(['idle']);

    expect(
      model.stateGroups
        .find((group) => group.id === 'free-activity')
        ?.actionGroups.map((group) => group.slot),
    ).toEqual(['rest-phone', 'rest-tiptoe', 'rest-popsicle', 'rest-looking']);

    expect(
      model.stateGroups
        .find((group) => group.id === 'user-feedback')
        ?.actionGroups.map((group) => group.slot),
    ).toEqual(['feedback-head-pat', 'feedback-shy', 'feedback-phone-call']);

    expect(
      model.stateGroups
        .find((group) => group.id === 'working')
        ?.actionGroups.map((group) => group.slot),
    ).toEqual(['working']);
  });

  it('derives overview summaries for each state group', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {
        idle: 'data:image/png;base64,idle',
        'rest-phone': 'data:image/png;base64,phone',
      },
      actionGroupSettings: {
        'rest-phone': { durationMs: 6500, selectedAppliedActionId: null },
      },
    });

    const idleGroup = model.stateGroups.find((group) => group.id === 'idle');
    const freeActivityGroup = model.stateGroups.find((group) => group.id === 'free-activity');

    expect(idleGroup?.actionGroupCount).toBe(1);
    expect(freeActivityGroup?.actionGroupCount).toBe(4);
    expect(freeActivityGroup?.resourceOverrideCount).toBe(1);
    expect(freeActivityGroup?.ruleSummary).toContain('随机');
    expect(freeActivityGroup?.runtimeActionSummary).toBe('当前动作：跳一跳');
  });

  it('includes applied action labels for slots that runtime has remapped', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });

    const restTiptoeGroup = model.stateGroups
      .find((group) => group.id === 'free-activity')
      ?.actionGroups.find((group) => group.slot === 'rest-tiptoe');

    expect(restTiptoeGroup?.name).toBe('踮脚动作组');
    expect(restTiptoeGroup?.runtimeActionLabels).toEqual(['跳一跳']);
    expect(restTiptoeGroup?.runtimeActionSummary).toBe('当前动作：跳一跳');
  });

  it('keeps runtime-applied facts separate from the legacy action type field', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {
        'feedback-shy': { durationMs: 7000, selectedAppliedActionId: 'smug-tilt' },
      },
    });

    const shyGroup = model.stateGroups
      .find((group) => group.id === 'user-feedback')
      ?.actionGroups.find((group) => group.slot === 'feedback-shy');

    expect(shyGroup?.runtimeActionLabels).toEqual(['得意歪头', '害羞抖动']);
    expect(shyGroup?.runtimeActionSummary).toBe('当前动作：得意歪头');
    expect(shyGroup?.selectedAppliedActionId).toBe('smug-tilt');
  });

  it('aggregates runtime action information at the state-group level for overview projection', () => {
    const model = createDesktopPetTerminalModel({
      appearanceSources: {},
      actionGroupSettings: {},
    });

    const userFeedbackGroup = model.stateGroups.find((group) => group.id === 'user-feedback');

    expect(userFeedbackGroup?.runtimeActionLabels).toEqual(['快乐摇摆', '得意歪头', '害羞抖动', '嘿！']);
    expect(userFeedbackGroup?.runtimeActionSummary).toBe('当前动作：快乐摇摆 / 得意歪头 / 嘿！');
  });

	it('projects available applied actions and the selected action for a slot', () => {
		const model = createDesktopPetTerminalModel({
			appearanceSources: {},
			actionGroupSettings: {
				'feedback-shy': {
					durationMs: 7000,
					selectedAppliedActionId: 'panic-shake',
				},
			},
		});

		const shyGroup = model.stateGroups
			.find((group) => group.id === 'user-feedback')
			?.actionGroups.find((group) => group.slot === 'feedback-shy');

		expect(shyGroup?.availableAppliedActions).toEqual([
			{ id: 'smug-tilt', label: '得意歪头' },
			{ id: 'panic-shake', label: '害羞抖动' },
		]);
		expect(shyGroup?.selectedAppliedActionId).toBe('panic-shake');
		expect(shyGroup?.selectedAppliedActionLabel).toBe('害羞抖动');
	});
});
