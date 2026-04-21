import { describe, expect, it } from 'vitest';

import {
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
			'notice-pop',
		]);
		expect(getAppliedPetActionsForMode('feedback-phone-call').map((action) => action.reviewActionId)).toEqual([
			'double-take',
		]);
		expect(getAppliedPetActionsForMode('feedback-shy').map((action) => action.reviewActionId)).toEqual([
			'smug-tilt',
			'panic-shake',
		]);
	});

	it('keeps every applied action aligned to the reviewed base slot', () => {
		for (const action of PET_APPLIED_PET_ACTIONS) {
			expect(action.definition.baseSlot).toBe(action.mode);
		}
	});
});
