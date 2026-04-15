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
        'rest-phone': { durationMs: 6500, actionType: 'sway' },
      },
    });

    const idleGroup = model.stateGroups.find((group) => group.id === 'idle');
    const freeActivityGroup = model.stateGroups.find((group) => group.id === 'free-activity');

    expect(idleGroup?.actionGroupCount).toBe(1);
    expect(freeActivityGroup?.actionGroupCount).toBe(4);
    expect(freeActivityGroup?.resourceOverrideCount).toBe(1);
    expect(freeActivityGroup?.ruleSummary).toContain('随机');
  });
});
