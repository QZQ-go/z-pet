import { describe, expect, it } from 'vitest';

import {
	adaptAppliedPetActionForMode,
	adaptAppliedPetActionForModeResult,
	getAppliedPetActionsForMode,
	getFreeActivityActionTemplateCatalog,
	getRuntimeActionTemplateCatalogEntries,
	getRuntimeActionTemplateCatalog,
	PET_APPLIED_PET_ACTIONS,
	resolveDefaultAppliedActionIdForMode,
} from './pet-applied-actions';
import { PET_ACTION_REVIEW_CANONICAL_ITEMS } from '../playground/pet-playground-action-review-model';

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
		expect(getAppliedPetActionsForMode('feedback-thinking').map((action) => action.reviewActionId)).toEqual([
			'thinking-tilt',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('feedback-shy').map((action) => action.reviewActionId)).toEqual([
			'smug-tilt',
			'panic-shake',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('working').map((action) => action.reviewActionId)).toEqual([
			'stumble-bounce',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('expression').map((action) => action.reviewActionId)).toEqual([
			'expression-pop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('idle').map((action) => action.reviewActionId)).toEqual(['soft-breath']);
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

	it('derives the runtime registry from canonical action-template items and excludes system baseline items', () => {
		const canonicalActionTemplateIds = PET_ACTION_REVIEW_CANONICAL_ITEMS
			.filter((item) => item.role === 'action-template' && item.runtimeRegistered)
			.map((item) => item.id)
			.sort();
		const runtimeAppliedIds = PET_APPLIED_PET_ACTIONS
			.map((action) => action.reviewActionId)
			.sort();

		expect(runtimeAppliedIds).toEqual(canonicalActionTemplateIds);
		expect(runtimeAppliedIds).not.toContain('idle-baseline');
	});

	it('uses an explicit default selection resolver instead of depending on registry order', () => {
		expect(resolveDefaultAppliedActionIdForMode('idle')).toBe('soft-breath');
		expect(resolveDefaultAppliedActionIdForMode('rest-phone')).toBe('paw-tap');
		expect(resolveDefaultAppliedActionIdForMode('feedback-shy')).toBe('smug-tilt');
		expect(resolveDefaultAppliedActionIdForMode('feedback-thinking')).toBe('thinking-tilt');
		expect(resolveDefaultAppliedActionIdForMode('expression')).toBe('expression-pop');
		expect(resolveDefaultAppliedActionIdForMode('working')).toBe('stumble-bounce');
	});

	it('exposes every runtime action template for action authoring', () => {
		expect(getRuntimeActionTemplateCatalog().map((action) => action.reviewActionId)).toEqual(
			PET_APPLIED_PET_ACTIONS.map((action) => action.reviewActionId),
		);
		expect(getFreeActivityActionTemplateCatalog().map((action) => action.reviewActionId)).toEqual(
			getRuntimeActionTemplateCatalog().map((action) => action.reviewActionId),
		);
		expect(getFreeActivityActionTemplateCatalog().map((action) => action.reviewActionId)).toContain('panic-shake');
		expect(getFreeActivityActionTemplateCatalog().map((action) => action.reviewActionId)).toContain('thinking-tilt');
		expect(getRuntimeActionTemplateCatalogEntries()).toContainEqual(expect.objectContaining({
			id: 'panic-shake',
			baseSlot: 'feedback-shy',
			playbackMode: 'once',
			compatibility: expect.objectContaining({ ok: true }),
		}));
	});

	it('adapts a chosen template onto any non-idle target mode', () => {
		const adaptedAction = adaptAppliedPetActionForMode('panic-shake', 'rest-phone');
		const workingAction = adaptAppliedPetActionForMode('panic-shake', 'working');

		expect(adaptedAction).toMatchObject({
			reviewActionId: 'panic-shake',
			mode: 'rest-phone',
			label: '害羞抖动',
			playbackMode: 'once',
			effectPresets: ['alert-pop', 'micro-tilt'],
		});
		expect(adaptedAction?.definition.baseSlot).toBe('feedback-shy');
		expect(workingAction).toMatchObject({
			reviewActionId: 'panic-shake',
			mode: 'working',
			label: '害羞抖动',
		});
		expect(workingAction?.definition.baseSlot).toBe('feedback-shy');
		expect(adaptAppliedPetActionForMode('missing-template', 'rest-phone')).toBeNull();
		expect(adaptAppliedPetActionForModeResult('missing-template', 'rest-phone')).toMatchObject({
			ok: false,
			reasonCode: 'missing-template',
		});
		expect(adaptAppliedPetActionForModeResult('panic-shake', 'rest-phone')).toMatchObject({
			ok: true,
			adaptedAction: {
				reviewActionId: 'panic-shake',
				mode: 'rest-phone',
			},
			template: {
				id: 'panic-shake',
				baseSlot: 'feedback-shy',
			},
		});
	});
});
