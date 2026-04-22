import { describe, expect, it } from 'vitest';

import {
	getAppliedPetActionsForMode,
	PET_APPLIED_PET_ACTIONS,
} from './pet-applied-actions';

describe('pet-applied-actions', () => {
	it('maps the reviewed applied actions onto existing runtime modes', () => {
		expect(getAppliedPetActionsForMode('rest-phone').map((action) => action.reviewActionId)).toEqual([
			'paw-tap',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('rest-tiptoe').map((action) => action.reviewActionId)).toEqual([
			'stretch-pop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('rest-popsicle').map((action) => action.reviewActionId)).toEqual([
			'sleepy-float',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('rest-looking').map((action) => action.reviewActionId)).toEqual([
			'drowsy-drop',
			'follow-look',
			'edge-peek',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('feedback-head-pat').map((action) => action.reviewActionId)).toEqual([
			'peek-out',
			'notice-pop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('feedback-phone-call').map((action) => action.reviewActionId)).toEqual([
			'double-take',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('feedback-shy').map((action) => action.reviewActionId)).toEqual([
			'smug-tilt',
			'panic-shake',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('working').map((action) => action.reviewActionId)).toEqual([
			'stumble-bounce',
			'thinking-tilt',
			'soft-breath',
		]);
	});

	it('keeps every applied action aligned to the reviewed base slot', () => {
		for (const action of PET_APPLIED_PET_ACTIONS) {
			expect(action.definition.baseSlot).toBe(action.mode);
		}
	});

	it('keeps the idle breathing action loopable and animated for preview consumers', () => {
		const idleActions = getAppliedPetActionsForMode('idle');
		const softBreath = idleActions.find((action) => action.reviewActionId === 'soft-breath');

		expect(softBreath).toBeDefined();
		expect(softBreath?.playbackMode).toBe('loop');
		expect(softBreath?.effectPresets).toEqual(['translate-y-bob', 'micro-tilt']);
	});
});
