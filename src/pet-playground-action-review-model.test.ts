import { describe, expect, it } from 'vitest';

import { PET_ACTION_REVIEW_DEFINITIONS } from './pet-playground-action-review-model';

function getActionLabel(actionId: string): string | undefined {
	return PET_ACTION_REVIEW_DEFINITIONS.find((action) => action.id === actionId)?.label;
}

describe('PET_ACTION_REVIEW_DEFINITIONS', () => {
	it('uses the latest requested labels for renamed actions', () => {
		expect(getActionLabel('stretch-pop')).toBe('跳一跳');
		expect(getActionLabel('peek-out')).toBe('快乐摇摆');
		expect(getActionLabel('double-take')).toBe('嘿！');
		expect(getActionLabel('panic-shake')).toBe('害羞抖动');
	});
});
