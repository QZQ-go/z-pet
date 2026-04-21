import { describe, expect, it } from 'vitest';

import {
	getAppliedPetActionGroups,
	getAppliedPetActionsForMode,
	PET_APPLIED_PET_ACTIONS,
} from './pet-applied-actions';

describe('pet-applied-actions', () => {
	it('maps the reviewed applied actions onto existing runtime modes', () => {
		expect(getAppliedPetActionsForMode('rest-tiptoe').map((action) => action.reviewActionId)).toEqual([
			'stretch-pop',
		]);
		expect(getAppliedPetActionsForMode('feedback-head-pat').map((action) => action.reviewActionId)).toEqual([
			'peek-out',
		]);
		expect(getAppliedPetActionsForMode('feedback-phone-call').map((action) => action.reviewActionId)).toEqual([
			'double-take',
		]);
		expect(getAppliedPetActionsForMode('feedback-shy').map((action) => action.reviewActionId)).toEqual([
			'smug-tilt',
			'panic-shake',
		]);
	});

	it('exposes grouped applied actions for the playground section', () => {
		expect(getAppliedPetActionGroups()).toEqual([
			{
				id: 'automatic',
				label: '自动切换动作',
				description: '保留原来的自动休息触发，只替换成已落地的动作表现。',
				entries: [
					expect.objectContaining({ reviewActionId: 'stretch-pop', mode: 'rest-tiptoe' }),
				],
			},
			{
				id: 'manual',
				label: '手动触发动作',
				description: '保留原来的手动反馈入口，只替换成已落地的动作表现。',
				entries: [
					expect.objectContaining({ reviewActionId: 'peek-out', mode: 'feedback-head-pat' }),
					expect.objectContaining({ reviewActionId: 'double-take', mode: 'feedback-phone-call' }),
					expect.objectContaining({ reviewActionId: 'smug-tilt', mode: 'feedback-shy' }),
					expect.objectContaining({ reviewActionId: 'panic-shake', mode: 'feedback-shy' }),
				],
			},
		]);
	});

	it('keeps every applied action aligned to the reviewed base slot', () => {
		for (const action of PET_APPLIED_PET_ACTIONS) {
			expect(action.definition.baseSlot).toBe(action.mode);
		}
	});
});
