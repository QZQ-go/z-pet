import { describe, expect, it } from 'vitest';

import {
	adaptAppliedPetActionForMode,
	adaptAppliedPetActionForModeResult,
	getAppliedPetActionsForMode,
	getAppliedPetActionForMode,
	getFreeActivityActionTemplateCatalog,
	getRuntimeActionTemplateCatalogEntries,
	getRuntimeActionTemplateCatalog,
	PET_APPLIED_PET_ACTIONS,
	resolveDefaultAppliedActionIdForMode,
} from './pet-applied-actions';
import { copyPetActionTemplateDefinition, createPetActionTemplateRegistry, getBuiltInPetActionTemplateDefinitions, getBuiltInPetActionTemplateEntries } from './pet-action-template-registry';
import { resolveAppliedActionLivePlaybackMode, resolveAppliedActionMotionDurationMs } from './pet-motion-lifecycle';
import type { PetMode } from './pet-state';

const USER_TEMPLATE = {
	schemaVersion: 1 as const,
	id: 'user/tiny-cheer',
	display: { label: '小小欢呼', englishName: 'Tiny cheer' },
	baseSlot: 'working' as const,
	motion: {
		effectPresets: ['scale-pulse'] as const,
		playbackType: 'once' as const,
		motionCycleMs: 900,
	},
};

describe('pet-applied-actions', () => {
	it('keeps every runtime builtin copy on the same preset cadence and completion rules', () => {
		const definitions = getBuiltInPetActionTemplateDefinitions();
		const runtimeTemplates = getRuntimeActionTemplateCatalog();
		expect(runtimeTemplates).toHaveLength(9);
		for (const original of runtimeTemplates) {
			const source = definitions.find((definition) => definition.id === original.reviewActionId)!;
			const copied = copyPetActionTemplateDefinition(source, { id: `user/${source.id}-copy` })!;
			for (const mode of [original.mode, 'working', 'rest-phone', 'feedback-head-pat', 'expression-crying'] as const) {
				const originalAction = adaptAppliedPetActionForMode(source.id, mode)!;
				const copiedAction = adaptAppliedPetActionForMode(copied.id, mode, [copied])!;
				expect(copiedAction, `${source.id} copied into ${mode}`).toMatchObject({
					effectPresets: originalAction.effectPresets,
					playbackMode: originalAction.playbackMode,
					triggerType: originalAction.triggerType,
				});
				expect(originalAction.motionCycleMs).toBeUndefined();
				expect(copiedAction.motionCycleMs).toBeUndefined();
				expect(resolveAppliedActionLivePlaybackMode(originalAction)).toBe(source.motion.playbackType);
				expect(resolveAppliedActionLivePlaybackMode(copiedAction)).toBe(source.motion.playbackType);
				expect(resolveAppliedActionLivePlaybackMode(copiedAction)).toBe(resolveAppliedActionLivePlaybackMode(originalAction));
				expect(resolveAppliedActionMotionDurationMs(copiedAction)).toBe(resolveAppliedActionMotionDurationMs(originalAction));
			}
		}
	});

	it.each([
		['expression-singing-pop', '探头显现', 'once', ['scale-pulse', 'micro-tilt']],
		['happy-sway', '快乐摇摆', 'loop', ['peek-hide-reveal', 'micro-tilt']],
	] as const)('keeps %s playback and motion presets stable across action groups', (id, label, playbackMode, effectPresets) => {
		for (const mode of ['feedback-head-pat', 'expression-crying', 'rest-looking', 'working'] as const) {
			const action = adaptAppliedPetActionForMode(id, mode)!;
			expect(action).toMatchObject({
				reviewActionId: id,
				mode,
				label,
				playbackMode,
				effectPresets,
			});
			expect(resolveAppliedActionLivePlaybackMode(action)).toBe(playbackMode);
		}
	});

	it('uses timing policy for user actions and retains the omitted-policy uniform cycle', () => {
		for (const timingPolicy of [undefined, 'uniform', 'preset'] as const) {
			const template = { ...USER_TEMPLATE, motion: { ...USER_TEMPLATE.motion, motionCycleMs: 3_400, timingPolicy } };
			const action = adaptAppliedPetActionForMode(template.id, 'working', [template])!;
			expect(action.motionCycleMs).toBe(timingPolicy === 'preset' ? undefined : 3_400);
			expect(resolveAppliedActionMotionDurationMs(action)).toBe(timingPolicy === 'preset' ? 900 : 3_400);
		}
	});

	it('maps the reviewed applied actions onto existing runtime modes', () => {
		expect(getAppliedPetActionsForMode('rest-phone').map((action) => action.reviewActionId)).toEqual([
			'expression-angry-pop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('rest-tiptoe').map((action) => action.reviewActionId)).toEqual([
			'expression-pop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('rest-popsicle').map((action) => action.reviewActionId)).toEqual([
			'sleepy-float',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('rest-looking').map((action) => action.reviewActionId)).toEqual([
			'expression-singing-pop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('feedback-head-pat').map((action) => action.reviewActionId)).toEqual([
			'happy-sway',
			'expression-pop',
			'notice-loop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('feedback-phone-call').map((action) => action.reviewActionId)).toEqual([
			'expression-pop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('feedback-thinking').map((action) => action.reviewActionId)).toEqual([
			'thinking-tilt',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('feedback-shy').map((action) => action.reviewActionId)).toEqual([
			'smug-tilt',
			'expression-angry-pop',
			'soft-breath',
		]);
		expect(getAppliedPetActionsForMode('working').map((action) => action.reviewActionId)).toEqual([
			'expression-angry-pop',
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
		const canonicalActionTemplateIds = getBuiltInPetActionTemplateEntries()
			.filter((entry) => entry.runtimeRegistered && !entry.isFallbackAnchor)
			.map((entry) => entry.definition.id)
			.sort();
		const runtimeAppliedIds = PET_APPLIED_PET_ACTIONS
			.map((action) => action.reviewActionId)
			.sort();

		expect(runtimeAppliedIds).toEqual(canonicalActionTemplateIds);
		expect(runtimeAppliedIds).not.toContain('idle-baseline');
	});

	it('uses an explicit default selection resolver instead of depending on registry order', () => {
		expect(resolveDefaultAppliedActionIdForMode('idle')).toBe('soft-breath');
		expect(resolveDefaultAppliedActionIdForMode('rest-phone')).toBe('expression-angry-pop');
		expect(resolveDefaultAppliedActionIdForMode('feedback-shy')).toBe('smug-tilt');
		expect(resolveDefaultAppliedActionIdForMode('feedback-thinking')).toBe('thinking-tilt');
		expect(resolveDefaultAppliedActionIdForMode('feedback-head-pat')).toBe('happy-sway');
		expect(resolveDefaultAppliedActionIdForMode('feedback-phone-call')).toBe('expression-pop');
		expect(resolveDefaultAppliedActionIdForMode('rest-looking')).toBe('expression-singing-pop');
		expect(resolveDefaultAppliedActionIdForMode('expression')).toBe('expression-pop');
		expect(resolveDefaultAppliedActionIdForMode('working')).toBe('expression-angry-pop');
	});

	it('exposes every runtime action template for action authoring', () => {
		expect(getRuntimeActionTemplateCatalog().map((action) => action.reviewActionId)).toEqual(
			PET_APPLIED_PET_ACTIONS.map((action) => action.reviewActionId),
		);
		expect(getFreeActivityActionTemplateCatalog().map((action) => action.reviewActionId)).toEqual(
			getRuntimeActionTemplateCatalog().map((action) => action.reviewActionId),
		);
		expect(getFreeActivityActionTemplateCatalog().map((action) => action.reviewActionId)).toContain('expression-angry-pop');
		expect(getFreeActivityActionTemplateCatalog().map((action) => action.reviewActionId)).toContain('thinking-tilt');
		expect(getRuntimeActionTemplateCatalogEntries()).toContainEqual(expect.objectContaining({
			id: 'expression-angry-pop',
			baseSlot: 'expression-angry',
			playbackMode: 'once',
			compatibility: expect.objectContaining({ ok: true }),
		}));
	});

	it('adapts a chosen template onto any non-idle target mode', () => {
		const adaptedAction = adaptAppliedPetActionForMode('expression-angry-pop', 'rest-phone');
		const workingAction = adaptAppliedPetActionForMode('expression-angry-pop', 'working');

		expect(adaptedAction).toMatchObject({
			reviewActionId: 'expression-angry-pop',
			mode: 'rest-phone',
			label: '强力回弹歪头',
			playbackMode: 'once',
			effectPresets: ['alert-pop', 'micro-tilt'],
		});
		expect(adaptedAction?.definition.baseSlot).toBe('expression-angry');
		expect(workingAction).toMatchObject({
			reviewActionId: 'expression-angry-pop',
			mode: 'working',
			label: '强力回弹歪头',
		});
		expect(workingAction?.definition.baseSlot).toBe('expression-angry');
		expect(adaptAppliedPetActionForMode('missing-template', 'rest-phone')).toBeNull();
		expect(adaptAppliedPetActionForModeResult('missing-template', 'rest-phone')).toMatchObject({
			ok: false,
			reasonCode: 'missing-template',
		});
		expect(adaptAppliedPetActionForModeResult('expression-angry-pop', 'rest-phone')).toMatchObject({
			ok: true,
			adaptedAction: {
				reviewActionId: 'expression-angry-pop',
				mode: 'rest-phone',
			},
			template: {
				id: 'expression-angry-pop',
				baseSlot: 'expression-angry',
			},
		});
	});

	it('consumes suite-owned templates and adapts them across target slots', () => {
		expect(getRuntimeActionTemplateCatalog([USER_TEMPLATE]).map((action) => action.reviewActionId)).toContain('user/tiny-cheer');
		expect(adaptAppliedPetActionForMode('user/tiny-cheer', 'working', [USER_TEMPLATE])).toMatchObject({
		reviewActionId: 'user/tiny-cheer',
		mode: 'working',
		label: '小小欢呼',
	});
		expect(adaptAppliedPetActionForModeResult('user/tiny-cheer', 'rest-phone', [USER_TEMPLATE])).toMatchObject({
		ok: true,
		adaptedAction: { mode: 'rest-phone' },
		});
	});

	it('does not replace an explicit missing template with a default action', () => {
		expect(getAppliedPetActionForMode('feedback-shy', 'missing-template')).toBeNull();
		expect(adaptAppliedPetActionForMode('double-take', 'feedback-phone-call')).toBeNull();
		expect(adaptAppliedPetActionForMode('notice-pop', 'feedback-head-pat')).toBeNull();
		expect(adaptAppliedPetActionForMode('expression-crying-pop', 'expression-crying')).toBeNull();
	});

	it('uses registry precedence for duplicate and reserved catalog ids', () => {
		const templates = [
			USER_TEMPLATE,
			{ ...USER_TEMPLATE, display: { label: 'Duplicate must not replace the first' } },
			{ ...USER_TEMPLATE, id: 'soft-breath' },
			{ ...USER_TEMPLATE, id: 'slow-blink' },
		];
		const registry = createPetActionTemplateRegistry({ userTemplates: templates });
		const catalog = getRuntimeActionTemplateCatalog(templates);
		expect(catalog.map((entry) => entry.reviewActionId)).toEqual(
			registry.entries.filter((entry) => registry.adapt(entry.definition.id, entry.definition.baseSlot).ok)
				.map((entry) => entry.definition.id),
		);
		expect(catalog.filter((entry) => entry.reviewActionId === USER_TEMPLATE.id)).toHaveLength(1);
		expect(catalog.find((entry) => entry.reviewActionId === USER_TEMPLATE.id)?.label).toBe('小小欢呼');
		expect(adaptAppliedPetActionForMode('soft-breath', 'working', templates)).toMatchObject({ label: '静息', definition: { baseSlot: 'idle' } });
		expect(adaptAppliedPetActionForModeResult('slow-blink', 'working', templates)).toMatchObject({
			ok: false, reasonCode: 'not-runtime-registered',
		});
	});

	it('returns the same structured failures as registry adaptation without hiding invalid templates as missing', () => {
		const templates = [
			{ ...USER_TEMPLATE, display: { label: '' } },
			{ ...USER_TEMPLATE, id: 'user/short', motion: { ...USER_TEMPLATE.motion, motionCycleMs: 700 } },
		];
		const registry = createPetActionTemplateRegistry({ userTemplates: templates });
		for (const id of [USER_TEMPLATE.id, 'user/short', 'missing-template', 'idle-baseline']) {
			const expected = registry.adapt(id, 'rest-phone');
			const actual = adaptAppliedPetActionForModeResult(id, 'rest-phone', templates);
			expect(expected.ok).toBe(false);
			if (!expected.ok) expect(actual).toMatchObject({ ok: false, reasonCode: expected.reasonCode, issues: expected.issues });
			expect(getAppliedPetActionForMode('rest-phone', id, templates)).toBeNull();
		}
	});

	it('validates unknown targets and resolves explicit cross-slot selections through the adapter', () => {
		expect(adaptAppliedPetActionForModeResult(USER_TEMPLATE.id, 'unknown-slot' as PetMode, [USER_TEMPLATE])).toMatchObject({
			ok: false, reasonCode: 'incompatible-target-slot',
		});
		expect(getAppliedPetActionForMode('rest-phone', USER_TEMPLATE.id, [USER_TEMPLATE])).toMatchObject({
			reviewActionId: USER_TEMPLATE.id, mode: 'rest-phone', definition: { baseSlot: 'working' },
		});
	});

	it('runs a validated suite-owned template through the same adapter', () => {
		const template = {
			schemaVersion: 1 as const,
			id: 'user/idle-cheer',
			display: { label: '欢呼' },
			baseSlot: 'idle' as const,
			motion: {
				effectPresets: ['scale-pulse'] as const,
				playbackType: 'once' as const,
				motionCycleMs: 900,
			},
		};
		const action = adaptAppliedPetActionForMode('user/idle-cheer', 'idle', [template]);
		expect(action).toMatchObject({ reviewActionId: 'user/idle-cheer', mode: 'idle', playbackMode: 'once' });
		expect(getRuntimeActionTemplateCatalog([template]).map((entry) => entry.reviewActionId)).toContain('user/idle-cheer');
		expect(adaptAppliedPetActionForMode('missing-user-template', 'idle', [template])).toBeNull();
	});
});
