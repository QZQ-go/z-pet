import { describe, expect, it } from 'vitest';

import {
	getAppliedPetActionsForMode,
	PET_APPLIED_PET_ACTIONS,
} from './pet-applied-actions';

describe('pet-applied-actions', () => {
	it('maps the reviewed applied actions onto existing runtime modes', () => {
		expect(getAppliedPetActionsForMode('rest-phone').map((action) => action.reviewActionId)).toEqual([
			'paw-tap',
		]);
		expect(getAppliedPetActionsForMode('rest-tiptoe').map((action) => action.reviewActionId)).toEqual([
			'stretch-pop',
		]);
		expect(getAppliedPetActionsForMode('rest-popsicle').map((action) => action.reviewActionId)).toEqual([
			'sleepy-float',
		]);
		expect(getAppliedPetActionsForMode('rest-looking').map((action) => action.reviewActionId)).toEqual([
			'drowsy-drop',
			'follow-look',
			'edge-peek',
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
		expect(getAppliedPetActionsForMode('working').map((action) => action.reviewActionId)).toEqual([
			'stumble-bounce',
			'thinking-tilt',
		]);
	});

	it('keeps every applied action aligned to the reviewed base slot', () => {
		for (const action of PET_APPLIED_PET_ACTIONS) {
			expect(action.definition.baseSlot).toBe(action.mode);
		}
	});
});
