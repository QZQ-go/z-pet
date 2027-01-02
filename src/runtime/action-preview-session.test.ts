// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActionWorkflowPreviewData } from '../action-authoring/pet-action-workflow-preview';
import { createPetRuntimeProjection } from '../pet-app/runtime-projection';
import { createPetImageManager } from '../asset-store/pet-image-manager';
import { getBuiltInPetActionTemplateEntries } from './pet-action-template-registry';
import { createPetPerformanceProfile, type PetPerformanceProfile } from './pet-performance-profile';
import { createPetRuntime } from './pet-runtime';
import * as clipResolver from './pet-clip-resolver';
import * as petRuntimeModule from './pet-runtime';
import { createPetState } from './pet-state';
import { renderPetSubjectStage } from './pet-stage';
import {
	PET_FLIP_TRANSITION_MS,
	PET_PRESENCE_HEARTBEAT_INTERVAL_MS,
	PET_PRESENCE_LEASE_TIMEOUT_MS,
	type PetRuntimeActionGroup,
	type PetRuntimePlaybackEvent,
} from './pet-runtime-contract';
import {
	createActionPreviewSession,
	type ActionPreviewRequest,
	type ActionPreviewSessionState,
} from './action-preview-session';

let destroy: (() => void) | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	destroy?.();
	destroy = undefined;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function mountSession() {
	const data = createActionWorkflowPreviewData();
	const host = document.createElement('div');
	const states: ActionPreviewSessionState<ActionPreviewRequest>[] = [];
	const session = createActionPreviewSession<ActionPreviewRequest>({
		host,
		appearance: data.appearance,
		projection: data.projection,
		label: '动作模板试演',
		onStateChange: (next) => { states.push(next); },
	});
	destroy = session.destroy;
	const groupBySlot = (slot: string) => data.projection.actionGroups.find((group) => group.slot === slot)!;
	return {
		host, session, states,
		state: () => states[states.length - 1]!,
		groupBySlot,
		holdMs: (slot: string) => groupBySlot(slot).editable.durationMs,
	};
}

describe('action preview session', () => {
	it.each(getBuiltInPetActionTemplateEntries().filter((entry) => entry.runtimeRegistered && entry.definition.baseSlot !== 'idle'))(
		'matches normal runtime motion and completion for $definition.id', async ({ definition }) => {
			const data = createActionWorkflowPreviewData();
			// Looking templates are adapted to an authorable free-activity group.
			const targetSlot = definition.baseSlot === 'free-activity' ? 'free-activity' : definition.baseSlot;
			const projection = createPetRuntimeProjection({
				appearanceSources: { [targetSlot]: '/matched-material.webp' },
				actionEditorActionGroupSettings: { [targetSlot]: { durationMs: 5_000, selectedAppliedActionId: definition.id } },
			});
			const group = projection.actionGroups.find((candidate) => candidate.slot === targetSlot)!;
			if (group.slot === 'idle') throw new Error('Idle is a fallback anchor');
			const performanceProfile = createPetPerformanceProfile('browser');
			const { host, session, runtime, normalStage } = mountRuntimeComparison(data, projection, performanceProfile);
			session.play({ id: definition.id, actionGroupId: group.id });
			await runtime.dispatch({ type: 'play-action-group', actionToken: group.slot, actionGroupId: group.id });
			vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
			const previewStage = host.querySelector<HTMLElement>('.pet-stage')!;
			expect(motionSnapshot(previewStage)).toEqual(motionSnapshot(normalStage));
			expect(previewStage.dataset.petPlaybackMode).toBe(definition.motion.playbackType);
			vi.advanceTimersByTime(1_800);
			expect(motionSnapshot(previewStage)).toEqual(motionSnapshot(normalStage));
		},
	);

	it('inherits the host low-power profile and filters the same loop layers as normal runtime', async () => {
		const data = createActionWorkflowPreviewData();
		const projection = createPetRuntimeProjection({
			appearanceSources: { 'feedback-head-pat': '/head.webp' },
			actionEditorActionGroupSettings: { 'feedback-head-pat': { durationMs: 5_000, selectedAppliedActionId: 'happy-sway' } },
		});
		const profile = createPetPerformanceProfile('mac', { powerMode: 'low-power' });
		const { host, session, runtime, normalStage } = mountRuntimeComparison(data, projection, profile);
		session.play({ id: 'low-power', actionGroupId: 'feedback-head-pat' });
		await runtime.dispatch({ type: 'play-action-group', actionToken: 'feedback-head-pat', actionGroupId: 'feedback-head-pat' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS + 1_800);
		const previewStage = host.querySelector<HTMLElement>('.pet-stage')!;
		expect(previewStage.dataset.petPlaybackMode).toBe('loop');
		expect(previewStage.dataset.petEffectPresets).toBe('micro-tilt');
		expect(motionSnapshot(previewStage)).toEqual(motionSnapshot(normalStage));
	});

	it.each([
		{ templateId: 'expression-singing-pop', playback: 'once' },
		{ templateId: 'happy-sway', playback: 'loop' },
	].flatMap((template) => ['feedback-head-pat', 'expression-crying', 'free-activity'].map((targetSlot) => ({
		...template, targetSlot,
	}))))('matches normal runtime for $templateId on $targetSlot without slot playback overrides', async ({ templateId, playback, targetSlot }) => {
		const data = createActionWorkflowPreviewData();
		const projection = createPetRuntimeProjection({
			appearanceSources: { [targetSlot]: '/matched-material.webp' },
			actionEditorActionGroupSettings: { [targetSlot]: { durationMs: 5_000, selectedAppliedActionId: templateId } },
		});
		const group = projection.actionGroups.find((candidate) => candidate.slot === targetSlot)!;
		if (group.slot === 'idle') throw new Error('Idle is a fallback anchor');
		const { host, session, runtime, normalStage } = mountRuntimeComparison(data, projection, createPetPerformanceProfile('browser'));
		session.play({ id: templateId, actionGroupId: group.id, loopHold: 'group-duration' });
		await runtime.dispatch({ type: 'play-action-group', actionToken: group.slot, actionGroupId: group.id });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const previewStage = host.querySelector<HTMLElement>('.pet-stage')!;
		expect(previewStage.dataset.petAppliedActionId).toBe(templateId);
		expect(previewStage.dataset.petPlaybackMode).toBe(playback);
		expect(previewStage.dataset.petEffectPresets).toBe(templateId === 'expression-singing-pop' ? 'scale-pulse micro-tilt' : 'peek-hide-reveal micro-tilt');
		expect(motionSnapshot(previewStage)).toEqual(motionSnapshot(normalStage));
		vi.advanceTimersByTime(1800);
		expect(session.getState().phase).toBe(playback === 'loop' ? 'action' : 'hold');
		expect(motionSnapshot(previewStage)).toEqual(motionSnapshot(normalStage));
		vi.advanceTimersByTime(5_000 - PET_FLIP_TRANSITION_MS - 1800);
		expect(session.getState().phase).toBe('fallback');
		expect(motionSnapshot(previewStage)).toEqual(motionSnapshot(normalStage));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(session.getState().phase).toBe('idle');
	});

	it('uses each concrete group template when two groups share a slot', async () => {
		const data = createActionWorkflowPreviewData();
		const projection = createPetRuntimeProjection({
			appearanceSources: {}, actionEditorActionGroupSettings: {},
			actionGroups: [
				{ id: 'phone-first', stateGroupId: 'free-activity', visualSlot: 'free-activity', durationMs: 5_000, selectedAppliedActionId: 'expression-angry-pop', imageSrc: '/first.webp', source: 'user' },
				{ id: 'phone-second', stateGroupId: 'free-activity', visualSlot: 'free-activity', durationMs: 7_000, selectedAppliedActionId: 'smug-tilt', imageSrc: '/second.webp', source: 'user' },
			],
		});
		const { host, session, runtime, normalStage } = mountRuntimeComparison(data, projection, createPetPerformanceProfile('browser'));
		await runtime.dispatch({ type: 'update-selected-applied-actions', selectedAppliedActionIds: { 'free-activity': 'smug-tilt' } });
		for (const [groupId, templateId, playback] of [['phone-first', 'expression-angry-pop', 'once'], ['phone-second', 'smug-tilt', 'loop']] as const) {
			session.play({ id: groupId, actionGroupId: groupId });
			await runtime.dispatch({ type: 'play-action-group', actionToken: 'free-activity', actionGroupId: groupId });
			vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
			const previewStage = host.querySelector<HTMLElement>('.pet-stage')!;
			expect(normalStage.dataset.petAppliedActionId).toBe(templateId);
			expect(normalStage.dataset.petPlaybackMode).toBe(playback);
			expect(motionSnapshot(previewStage)).toEqual(motionSnapshot(normalStage));
			session.stop();
			await runtime.dispatch({ type: 'stop-action-group', actionToken: 'free-activity', actionGroupId: groupId });
			vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		}
		await runtime.dispatch({
			type: 'update-trigger-bindings',
			triggerBindings: { ...projection.triggerBindings, 'context-menu.feedback': { actionGroupId: 'phone-first', actionToken: 'free-activity' } },
		});
		expect(await runtime.dispatch({ type: 'open-context-menu-pose' })).toMatchObject({ status: 'accepted', actionGroupId: 'phone-first' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(normalStage.dataset.petAppliedActionId).toBe('expression-angry-pop');
		expect(normalStage.dataset.petPlaybackMode).toBe('once');
	});

	it.each(['soft-breath', 'user/idle-tilt'])('rejects idle template %s instead of reporting a no-op action', (templateId) => {
		const data = createActionWorkflowPreviewData();
		const projection = createPetRuntimeProjection({
			appearanceSources: {},
			actionEditorActionGroupSettings: { idle: { durationMs: 5_000, selectedAppliedActionId: templateId } },
			actionTemplates: [{
				schemaVersion: 1, id: 'user/idle-tilt', display: { label: 'Idle tilt' }, baseSlot: 'idle',
				motion: { effectPresets: ['micro-tilt'], playbackType: 'loop', motionCycleMs: 3_400 },
			}],
		});
		const host = document.createElement('div');
		const session = createActionPreviewSession({ host, appearance: data.appearance, projection });
		destroy = session.destroy;
		session.play({ id: templateId, actionGroupId: 'idle' });
		vi.advanceTimersByTime(5_000);
		expect(session.getState()).toMatchObject({ phase: 'error', request: null, lastRequest: null, message: '待机模板暂不支持试演' });
		expect(host.querySelector<HTMLElement>('.pet-stage')!.dataset.petAppliedActionId).toBeUndefined();
	});

	it.each(['once', 'loop'] as const)('uses a custom template cycle in the shared working preview (%s)', (playbackMode) => {
		const host = document.createElement('div');
		const data = createActionWorkflowPreviewData();
		const projection = createPetRuntimeProjection({
			appearanceSources: { working: '/working.webp' },
			actionEditorActionGroupSettings: { working: { durationMs: 5_000, selectedAppliedActionId: 'user/slow-tilt' } },
			actionTemplates: [{
				schemaVersion: 1, id: 'user/slow-tilt', display: { label: 'Slow tilt' }, baseSlot: 'idle',
				motion: { effectPresets: ['micro-tilt'], playbackType: 'once', motionCycleMs: 3_400 },
			}],
		});
		const session = createActionPreviewSession({ host, appearance: data.appearance, projection });
		destroy = session.destroy;
		session.play({ id: 'custom', actionGroupId: 'working', playbackMode });
		vi.advanceTimersByTime(3_399);
		const stage = host.querySelector<HTMLElement>('.pet-stage')!;
		expect(session.getState().phase).toBe('action');
		expect(stage.dataset.petPlaybackMode).toBe(playbackMode);
		expect(stage.style.getPropertyValue('--pet-action-motion-cycle')).toBe('3400ms');
		vi.advanceTimersByTime(1);
		expect(session.getState().phase).toBe(playbackMode === 'once' ? 'hold' : 'action');
		expect(stage.dataset.petAppliedActionId).toBe(playbackMode === 'once' ? undefined : 'user/slow-tilt');
		expect(projection.actionGroups.find((group) => group.id === 'working')?.editable.durationMs).toBe(5_000);
	});

	it("cancels a pending gift before the same still is pinned, then replays only seven frames", async () => {
		const host = document.createElement('div');
		const data = createActionWorkflowPreviewData();
		const projection = createPetRuntimeProjection({
			suiteId: 'pixel-cat', appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [{id: 'break', stateGroupId: 'free-activity', visualSlot: 'free-activity',
				durationMs: 15_000, imageSrc: '/gift.webp', selectedAppliedActionId: 'soft-breath'}],
			actionGroupMaterialPools: [{
				actionGroupId: 'break', coverAssetRef: {type: 'user', assetId: 'gift'},
				materialRefs: ['open-gift', 'hold-gift'].map((materialId, i) => ({
					materialId, assetRef: {type: 'user', assetId: 'gift'}, enabled: true,
					...(i ? {} : {clipRef: {id: 'gift', enabled: true}}),
				})),
				resolvedMaterialSources: {gift: '/gift.webp'},
			}],
		});
		const close = vi.fn();
		const image = {width: 39, height: 30, close} as unknown as ImageBitmap;
		const page = (index: number) => ({image, masks: new Uint8Array(index === 0 ? 150 : 25)});
		let release!: (decoded: ReturnType<typeof page>) => void;
		const decodePage = vi.fn(async (index: number, _signal: AbortSignal) => page(index))
			.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
		projection.clipSource = {
			revision: 'cat1', idleSrc: '/idle.webp', suiteId: 'pixel-cat', bindings: [], clips: [],
		};
		vi.spyOn(clipResolver, 'resolveClip').mockImplementation(async () => {
				return {ok: true, description: {
					kind: 'flip', width: 13, height: 15, fps: 24, frameCount: 7, pageCount: 2, columns: 3, rows: 2,
					alignment: {centerX: 6.5, baselineY: 14, scale: 1},
					readPage: async () => new Blob(), decodePage,
				}};
		});
		const drawImage = vi.fn();
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage} as unknown as CanvasRenderingContext2D);
		const events: PetRuntimePlaybackEvent[] = [];
		const session = createActionPreviewSession({
			host, projection, appearance: data.appearance, onPlaybackEvent: event => {events.push(event);},
		});
		destroy = session.destroy;
		const gift = {id: 'open', actionGroupId: 'break', materialId: 'open-gift', presentation: 'clip' as const, clipId: 'gift'};
		session.play(gift);
		await vi.advanceTimersByTimeAsync(20);
		expect(session.getState().phase).toBe('trigger');
		expect(decodePage).toHaveBeenCalledOnce();
		expect(previewImageSources(host)).not.toContain('/gift.webp');
		session.play({id: 'hold', actionGroupId: 'break', materialId: 'hold-gift'});
		expect(decodePage.mock.calls[0][1].aborted).toBe(true);
		release(page(0));
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(close).toHaveBeenCalledOnce();
		close.mockClear();
		expect(drawImage).not.toHaveBeenCalled();
		expect(events).toMatchObject([
			{type: 'started', playbackId: 1}, {type: 'finished', playbackId: 1, outcome: 'cancelled'},
			{type: 'started', playbackId: 2}, {type: 'visible', playbackId: 2, presentation: 'static'},
		]);
		expect(previewImageSources(host)).toContain('/gift.webp');
		session.play(gift);
		await vi.advanceTimersByTimeAsync(2 * PET_FLIP_TRANSITION_MS);
		expect(session.getState()).toMatchObject({phase: 'action', request: gift});
		expect(previewImageSources(host)).not.toContain('/gift.webp');
		expect(events[events.length - 1]).toMatchObject({type: 'visible', playbackId: 3, presentation: 'clip'});
		expect(drawImage).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(290);
		expect(host.querySelector('.pet-clip')?.getAttribute('data-frame')).toBe('6');
		expect(session.getState().phase).toBe('action');
		await vi.advanceTimersByTimeAsync(20);
		expect(session.getState().phase).toBe('fallback');
		expect(drawImage).toHaveBeenCalledTimes(7);
		expect(close).toHaveBeenCalledTimes(2);
		expect(previewImageSources(host)).not.toContain('/gift.webp');
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(session.getState().phase).toBe('idle');
		expect(events[events.length - 1]).toMatchObject({type: 'finished', playbackId: 3, outcome: 'completed'});
		session.replay();
		session.seek(140);
		await vi.advanceTimersByTimeAsync(1);
		expect(events[events.length - 1]).toMatchObject({type: 'started', playbackId: 4});
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS + 4_000);
		expect(session.isPaused()).toBe(true);
		expect(host.querySelector('.pet-clip')?.getAttribute('data-frame')).toBe('3');
		expect(events[events.length - 1]).toMatchObject({ type: 'progress', playbackId: 4, atMs: 140 });
		session.seek(0);
		await vi.advanceTimersByTimeAsync(20);
		expect(host.querySelector('.pet-clip')?.getAttribute('data-frame')).toBe('0');
		session.resume();
		await vi.advanceTimersByTimeAsync(100);
		session.pause();
		expect(host.querySelector('.pet-clip')?.getAttribute('data-frame')).toBe('2');
		session.destroy();
		destroy = undefined;
		expect(events[events.length - 1]).toMatchObject({type: 'finished', playbackId: 4, outcome: 'cancelled'});
		expect(close).toHaveBeenCalledTimes(4);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('completes a once request through the runtime hold and returns to idle', () => {
		const { host, session, state, groupBySlot, holdMs } = mountSession();
		session.play({ id: 'once-head-pat', actionGroupId: groupBySlot('feedback-head-pat').id, playbackMode: 'once' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		expect(state().request?.id).toBe('once-head-pat');
		expect(host.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('once');
		vi.advanceTimersByTime(holdMs('feedback-head-pat') - PET_FLIP_TRANSITION_MS - 1);
		expect(state().phase).toBe('hold');
		vi.advanceTimersByTime(1);
		expect(state().phase).toBe('fallback');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		expect(state().request).toBeNull();
		expect(state().lastRequest?.id).toBe('once-head-pat');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
	});

	it('keeps a loop request looping across presence-lease windows until an explicit stop', () => {
		const { host, session, state, groupBySlot } = mountSession();
		const group = groupBySlot('feedback-head-pat');
		const projectedHoldMs = group.editable.durationMs;
		expect(projectedHoldMs).toBeLessThan(PET_PRESENCE_LEASE_TIMEOUT_MS);
		session.play({ id: 'loop-head-pat', actionGroupId: group.id, playbackMode: 'loop' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		expect(state().request?.id).toBe('loop-head-pat');
		expect(host.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('loop');
		// True loop semantics: the projected action group hold is never
		// rewritten into a fake 24h duration.
		expect(group.editable.durationMs).toBe(projectedHoldMs);
		// The loop must survive the projected hold and several presence-lease
		// windows; only the heartbeat renewals keep the runtime lease alive.
		expect(PET_PRESENCE_LEASE_TIMEOUT_MS).toBeGreaterThan(PET_PRESENCE_HEARTBEAT_INTERVAL_MS * 2);
		vi.advanceTimersByTime(PET_PRESENCE_LEASE_TIMEOUT_MS * 3);
		expect(state().phase).toBe('action');
		expect(state().request?.id).toBe('loop-head-pat');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--feedback-head-pat')).toBe(true);
		// No 24h ceiling either: renewals carry the loop past the old hack.
		vi.advanceTimersByTime(25 * 3_600_000);
		expect(state().phase).toBe('action');
		expect(state().request?.id).toBe('loop-head-pat');
		session.stop();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		expect(state().request).toBeNull();
		expect(state().lastRequest?.id).toBe('loop-head-pat');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
	});

	it('ends a bounded loop at the action group hold instead of holding the lease open', () => {
		const { host, session, state, groupBySlot, holdMs } = mountSession();
		const group = groupBySlot('feedback-head-pat');
		session.play({ id: 'bounded-loop', actionGroupId: group.id, playbackMode: 'loop', loopHold: 'group-duration' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		expect(host.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('loop');
		// The loop motion still runs for the whole hold; only the hold ends it,
		// so the preview cannot outlive the action group it is previewing.
		vi.advanceTimersByTime(holdMs('feedback-head-pat') - PET_FLIP_TRANSITION_MS - 1);
		expect(state().phase).toBe('action');
		vi.advanceTimersByTime(1);
		expect(state().phase).toBe('fallback');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		expect(state().request).toBeNull();
		expect(state().lastRequest?.id).toBe('bounded-loop');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
	});

	it('restarts a loop from a fresh playback origin on replay', () => {
		const { host, session, state, groupBySlot } = mountSession();
		session.play({ id: 'loop-head-pat', actionGroupId: groupBySlot('feedback-head-pat').id, playbackMode: 'loop' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		session.replay();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(state().phase).toBe('action');
		expect(state().request?.id).toBe('loop-head-pat');
		expect(host.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('loop');
		session.stop();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
	});

	it('keeps a working-slot request active until it is stopped explicitly', () => {
		const { host, session, state, groupBySlot } = mountSession();
		session.play({ id: 'working-signal', actionGroupId: groupBySlot('working').id });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(['action', 'hold']).toContain(state().phase);
		vi.advanceTimersByTime(60_000);
		expect(['action', 'hold']).toContain(state().phase);
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--working')).toBe(true);
		session.stop();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
	});

	it('lands repeated requests on the latest one after stopping the previous playback', () => {
		const { host, session, state, groupBySlot } = mountSession();
		session.play({ id: 'first', actionGroupId: groupBySlot('feedback-head-pat').id });
		vi.advanceTimersByTime(1_000);
		expect(state().request?.id).toBe('first');
		session.play({ id: 'second', actionGroupId: groupBySlot('feedback-shy').id });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(state().phase).toBe('action');
		expect(state().request?.id).toBe('second');
		expect(state().lastRequest?.id).toBe('second');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--feedback-shy')).toBe(true);
	});

	it('fails unavailable requests without leaving the idle stage', () => {
		const { host, session, state } = mountSession();
		session.play({ id: 'missing', actionGroupId: 'missing-action-group' });
		expect(state().phase).toBe('error');
		expect(state().message).toBe('该动作暂无可用素材，无法试演');
		expect(state().request).toBeNull();
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
	});

	it.each(['once', 'loop'] as const)('pins a %s preview and rejects stale IDs without stopping the current request', (playbackMode) => {
		const data = createActionWorkflowPreviewData();
		const group = data.projection.actionGroups.find(candidate => candidate.id === 'feedback-head-pat')!;
		const materials = ['a', 'b', 'disabled'].map(id => ({
			...group.materialPool.materials[0]!, id, src: `/${id}.webp`, enabled: id !== 'disabled', isLegacySingleMaterial: false, clipRef: undefined,
		}));
		group.materialPool = {
			...group.materialPool, usesLegacySingleMaterial: false, materials, enabledMaterials: materials.slice(0, 2),
			coverMaterial: materials[0],
		};
		const createRuntime = vi.spyOn(petRuntimeModule, 'createPetRuntime');
		const session = createActionPreviewSession({
			host: document.createElement('div'), appearance: data.appearance, projection: data.projection,
		});
		destroy = session.destroy;
		const runtime = createRuntime.mock.results[0]!.value as ReturnType<typeof createPetRuntime>;
		const dispatch = vi.spyOn(runtime, 'dispatch');
		const request = { id: 'pinned', actionGroupId: group.id, materialId: 'b', playbackMode };
		session.play({ ...request, materialId: 'disabled' });
		expect(session.getState()).toMatchObject({ phase: 'error', message: '指定的动作素材不可用，无法试演', lastRequest: null });
		session.play(request);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(runtime.getAnimationProjection()).toMatchObject({
			backSrc: '/b.webp', selection: { source: 'preview', materialId: 'b' },
		});
		dispatch.mockClear();
		session.play({ ...request, materialId: 'missing' });
		expect(session.getState()).toMatchObject({
			phase: 'action', message: '指定的动作素材不可用，无法试演', request, lastRequest: request,
		});
		expect(dispatch).not.toHaveBeenCalled();
		if (playbackMode === 'loop') {
			vi.advanceTimersByTime(PET_PRESENCE_LEASE_TIMEOUT_MS * 2);
			expect(session.getState().request).toBe(request);
		}
		session.replay();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(session.getState()).toMatchObject({ request, message: null });
		expect(runtime.getAnimationProjection().selection?.materialId).toBe('b');
	});

	it('lets the host gate requests behind its own availability rules', () => {
		const data = createActionWorkflowPreviewData();
		const host = document.createElement('div');
		interface GatedRequest extends ActionPreviewRequest { unlocked: boolean }
		const session = createActionPreviewSession<GatedRequest>({
			host,
			appearance: data.appearance,
			projection: data.projection,
			isRequestPlayable: (request) => request.unlocked,
		});
		destroy = session.destroy;
		const groupId = data.projection.actionGroups.find((group) => group.slot === 'feedback-head-pat')!.id;
		session.play({ id: 'locked', actionGroupId: groupId, unlocked: false });
		expect(session.getState().phase).toBe('error');
		expect(session.getState().message).toBe('该动作暂无可用素材，无法试演');
		session.play({ id: 'unlocked', actionGroupId: groupId, unlocked: true });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(session.getState().phase).toBe('action');
		expect(host.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('loop');
	});

	it('previews an in-memory example action group without touching the host projection', () => {
		const data = createActionWorkflowPreviewData();
		const host = document.createElement('div');
		const exampleSrc = 'data:image/png;base64,EXAMPLE-MATERIAL';
		const session = createActionPreviewSession({
			host,
			appearance: data.appearance,
			projection: data.projection,
			resolveActionGroup: (_request, actionGroup) => ({
				...actionGroup,
				materialPool: { ...actionGroup.materialPool, usesLegacySingleMaterial: true },
				resolvedVisual: { src: exampleSrc, hitTestSrc: exampleSrc, assetKey: `${actionGroup.id}:example` },
			}),
		});
		destroy = session.destroy;
		const group = data.projection.actionGroups.find((candidate) => candidate.slot === 'feedback-head-pat')!;
		session.play({ id: 'example', actionGroupId: group.id });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(session.getState().phase).toBe('action');
		expect(Array.from(host.querySelectorAll('img')).some((image) => image.getAttribute('src') === exampleSrc)).toBe(true);
		expect(data.projection.actionGroups.every((candidate) => candidate.resolvedVisual?.src !== exampleSrc)).toBe(true);
		expect(group.resolvedVisual?.src ?? '').not.toBe(exampleSrc);
	});

	it('previews a resolver-substituted sample material when the projected pool is empty', async () => {
		const data = createActionWorkflowPreviewData();
		const host = document.createElement('div');
		const sampleSrc = 'data:image/png;base64,SAMPLE-MATERIAL';
		const sampleMaterial = {
			id: 'sample-material',
			assetRef: null,
			src: sampleSrc,
			enabled: true,
			isLegacySingleMaterial: true,
			label: '示例素材',
		};
		const projection = {
			...data.projection,
			actionGroups: data.projection.actionGroups.map((group) => group.slot === 'free-activity'
				? {
						...group,
						resolvedVisual: undefined,
						materialPool: { ...group.materialPool, materials: [], enabledMaterials: [], coverMaterial: null },
					}
				: group),
		};
		const session = createActionPreviewSession({
			host,
			appearance: data.appearance,
			projection,
			resolveActionGroup: (_request, actionGroup) => ({
				...actionGroup,
				materialPool: {
					...actionGroup.materialPool,
					usesLegacySingleMaterial: true,
					materials: [sampleMaterial],
					enabledMaterials: [sampleMaterial],
					coverMaterial: sampleMaterial,
				},
				resolvedVisual: { src: sampleSrc, hitTestSrc: sampleSrc, assetKey: sampleMaterial.id },
			}),
		});
		destroy = session.destroy;
		const group = projection.actionGroups.find((candidate) => candidate.slot === 'free-activity')!;
		session.play({ id: 'sample-free-activity', actionGroupId: group.id });
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(session.getState().phase).toBe('action');
		expect(Array.from(host.querySelectorAll('img')).some((image) => image.getAttribute('src') === sampleSrc)).toBe(true);
		// The host projection keeps reporting the empty pool it actually has.
		expect(group.materialPool.enabledMaterials).toHaveLength(0);
		expect(group.resolvedVisual).toBeUndefined();
	});

	it('isolates a disabled material override from another session and the host projection', () => {
		const { host, session, projection, appearance, request, originalProjection } = mountMaterialPreviewSession();
		const normalHost = document.createElement('div');
		const normalSession = createActionPreviewSession({ host: normalHost, appearance, projection });
		destroy = () => { session.destroy(); normalSession.destroy(); };
		session.play(request('feedback-head-pat', 'disabled'));
		normalSession.play({ id: 'normal', actionGroupId: 'feedback-head-pat' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(previewImageSources(host)).toContain('/feedback-head-pat-disabled.webp');
		expect(previewImageSources(normalHost)).toContain('/feedback-head-pat-enabled.webp');
		expect(previewImageSources(normalHost)).not.toContain('/feedback-head-pat-disabled.webp');
		expect(JSON.stringify(projection)).toBe(originalProjection);
	});

	it.each(['stop', 'natural-idle', 'hidden', 'image-error'] as const)(
		'restores the original material pool after %s', async (ending) => {
			const { host, session, runtime, dispatch, projection, request, originalProjection } = mountMaterialPreviewSession();
			session.play({ ...request('feedback-head-pat', 'disabled'), loopHold: 'group-duration' });
			vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
			expect(previewImageSources(host)).toContain('/feedback-head-pat-disabled.webp');
			if (ending === 'natural-idle') {
				vi.advanceTimersByTime(5_000 + PET_FLIP_TRANSITION_MS);
			} else {
				if (ending === 'hidden') {
					const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
					document.dispatchEvent(new Event('visibilitychange'));
					visibility.mockReturnValue('visible');
					document.dispatchEvent(new Event('visibilitychange'));
				} else if (ending === 'image-error') {
					host.querySelector('img')!.dispatchEvent(new Event('error'));
				} else {
					session.stop();
				}
				vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
			}
			expect(session.getState().phase).toBe(ending === 'image-error' ? 'error' : 'idle');
			expectRestoredMaterialPool(dispatch, projection, 'feedback-head-pat');
			// Bypass the page resolver to prove that the isolated runtime itself
			// has the real pool again, rather than merely preserving host data.
			await runtime.dispatch({ type: 'play-action-group', actionToken: 'feedback-head-pat', actionGroupId: 'feedback-head-pat' });
			vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
			expect(previewImageSources(host)).toContain('/feedback-head-pat-enabled.webp');
			expect(previewImageSources(host)).not.toContain('/feedback-head-pat-disabled.webp');
			expect(JSON.stringify(projection)).toBe(originalProjection);
		},
	);

	it('resolves replay from the original group while retaining the selected disabled material', () => {
		const { host, session, resolveActionGroup, request } = mountMaterialPreviewSession();
		const selected = request('feedback-head-pat', 'disabled');
		session.play(selected);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		session.replay();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(session.getState()).toMatchObject({ phase: 'action', request: selected, lastRequest: selected });
		expect(previewImageSources(host)).toContain('/feedback-head-pat-disabled.webp');
		expect(resolveActionGroup).toHaveBeenCalledTimes(2);
		for (const [, group] of resolveActionGroup.mock.calls) {
			expect(group.materialPool.enabledMaterials.map((material) => material.src)).toEqual(['/feedback-head-pat-enabled.webp']);
			expect(group.materialPool.materials.find((material) => material.src === '/feedback-head-pat-disabled.webp')?.enabled).toBe(false);
		}
	});

	it('restarts the same template for each concrete usage and material request', () => {
		const { host, session, request } = mountMaterialPreviewSession();
		for (const [groupId, material] of [
			['feedback-head-pat', 'disabled'],
			['feedback-shy', 'disabled'],
			['feedback-shy', 'enabled'],
		] as const) {
			const next = request(groupId, material);
			session.play(next);
			vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
			expect(session.getState()).toMatchObject({ phase: 'action', request: next, lastRequest: next });
			expect(previewImageSources(host)).toContain(`/${groupId}-${material}.webp`);
			expect(host.querySelector<HTMLElement>('.pet-stage')!.dataset.petAppliedActionId).toBe('happy-sway');
		}
	});

	it('retains the current override when a new pin fails to resolve and restores it on stop', () => {
		const { host, session, dispatch, resolveActionGroup, projection, request, originalProjection } = mountMaterialPreviewSession();
		session.play(request('feedback-head-pat', 'disabled'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		resolveActionGroup.mockImplementationOnce(() => { throw new Error('Material selection expired'); });
		session.play(request('feedback-shy', 'disabled'));
		expect(() => vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2)).not.toThrow();
		expect(session.getState()).toMatchObject({
			phase: 'action', request: request('feedback-head-pat', 'disabled'), message: '动作试演失败',
		});
		expect(previewImageSources(host)).toContain('/feedback-head-pat-disabled.webp');
		session.stop();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expectRestoredMaterialPool(dispatch, projection, 'feedback-head-pat');
		expect(previewImageSources(host)).not.toContain('/feedback-head-pat-disabled.webp');
		session.play(request('feedback-shy', 'enabled'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(session.getState().phase).toBe('action');
		expect(previewImageSources(host)).toContain('/feedback-shy-enabled.webp');
		expect(JSON.stringify(projection)).toBe(originalProjection);
	});

	it.each(['rejected', 'failed'] as const)('restores an override when runtime playback is %s', async (failure) => {
		const { session, dispatch, dispatchCommand, projection, resolveActionGroup, request } = mountMaterialPreviewSession();
		if (failure === 'rejected') {
			const resolve = resolveActionGroup.getMockImplementation()!;
			resolveActionGroup.mockImplementationOnce((next, group) => {
				const resolved = resolve(next, group);
				return { ...resolved, summary: { ...resolved.summary, selectedTemplateFailureReason: 'unavailable-template' } };
			});
		} else {
			dispatch.mockImplementation((command) => command.type === 'play-action-group'
				? Promise.reject(new Error('Playback failed'))
				: dispatchCommand(command));
		}
		session.play(request('feedback-head-pat', 'disabled'));
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(session.getState()).toMatchObject({
			phase: 'error', request: null,
			message: failure === 'rejected' ? '该动作暂时无法试演' : '动作试演失败',
		});
		expectRestoredMaterialPool(dispatch, projection, 'feedback-head-pat');
	});

	it('restores a disabled-material override before detaching and ignores further material requests', () => {
		const { host, session, runtime, dispatch, projection, resolveActionGroup, request } = mountMaterialPreviewSession();
		const detach = vi.spyOn(runtime, 'detach');
		session.play(request('feedback-head-pat', 'disabled'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		session.destroy();
		destroy = undefined;
		expectRestoredMaterialPool(dispatch, projection, 'feedback-head-pat');
		expect(dispatch.mock.invocationCallOrder[dispatch.mock.invocationCallOrder.length - 1]).toBeLessThan(detach.mock.invocationCallOrder[0]!);
		expect(host.childElementCount).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
		session.play(request('feedback-shy', 'disabled'));
		session.replay();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(resolveActionGroup).toHaveBeenCalledTimes(1);
	});

	it.each([
		['empty-pool', false],
		['unresolved-asset', false],
		['empty-pool', true],
		['unresolved-asset', true],
	] as const)('fails resolved groups with no previewable material (%s, stale legacy visual: %s)', (materialState, hasStaleLegacyVisual) => {
		const data = createActionWorkflowPreviewData();
		const host = document.createElement('div');
		const projection = {
			...data.projection,
			actionGroups: data.projection.actionGroups.map((group) => group.slot === 'free-activity'
				? {
						...group,
						resolvedVisual: hasStaleLegacyVisual
							? { src: '/stale-legacy.webp', hitTestSrc: '/stale-legacy.webp', assetKey: 'stale-legacy' }
							: undefined,
						materialPool: {
							...group.materialPool, materials: [], coverMaterial: null,
							usesLegacySingleMaterial: false,
							enabledMaterials: materialState === 'unresolved-asset' ? [{
								id: 'missing', assetRef: { type: 'user' as const, assetId: 'missing' },
								src: null, enabled: true, isLegacySingleMaterial: false,
							}] : [],
						},
					}
				: group),
		};
		const session = createActionPreviewSession({ host, appearance: data.appearance, projection });
		destroy = session.destroy;
		const group = projection.actionGroups.find((candidate) => candidate.slot === 'free-activity')!;
		session.play({ id: 'empty', actionGroupId: group.id });
		expect(session.getState().phase).toBe('error');
		expect(session.getState().message).toBe('该动作暂无可用素材，无法试演');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
	});

	it('stops loop previews when the page becomes hidden', () => {
		const { session, state, groupBySlot } = mountSession();
		session.play({ id: 'loop-head-pat', actionGroupId: groupBySlot('feedback-head-pat').id, playbackMode: 'loop' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		document.dispatchEvent(new Event('visibilitychange'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		visibility.mockReturnValue('visible');
		document.dispatchEvent(new Event('visibilitychange'));
		vi.advanceTimersByTime(60_000);
		expect(state().phase).toBe('idle');
	});

	it('clears timers, observers, host content and emissions on destroy', () => {
		const observers: FakePreviewResizeObserver[] = [];
		vi.stubGlobal('ResizeObserver', class FakePreviewResizeObserver {
			readonly observed: Element[] = [];
			disconnectCount = 0;
			constructor(_callback: () => void) {
				observers.push(this);
			}
			observe(target: Element): void { this.observed.push(target); }
			unobserve(): void {}
			disconnect(): void { this.disconnectCount += 1; }
		});
		const { host, session, states, groupBySlot } = mountSession();
		expect(observers).toHaveLength(1);
		expect(observers[0]!.observed).toContain(host);
		session.play({ id: 'once-head-pat', actionGroupId: groupBySlot('feedback-head-pat').id, playbackMode: 'once' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		const emissions = states.length;
		session.destroy();
		destroy = undefined;
		expect(vi.getTimerCount()).toBe(0);
		expect(observers[0]!.disconnectCount).toBe(1);
		expect(host.querySelector('.pet-stage')).toBeNull();
		vi.advanceTimersByTime(60_000);
		expect(states.length).toBe(emissions);
		session.play({ id: 'after-destroy', actionGroupId: groupBySlot('feedback-shy').id });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(states.length).toBe(emissions);
	});

	it('replays the last accepted request after a once playback settles', () => {
		const { session, state, groupBySlot } = mountSession();
		session.play({ id: 'once-head-pat', actionGroupId: groupBySlot('feedback-head-pat').id, playbackMode: 'once' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS + 5_000 + PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		session.replay();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		expect(state().request?.id).toBe('once-head-pat');
	});
});

interface FakePreviewResizeObserver {
	readonly observed: Element[];
	disconnectCount: number;
}

interface MaterialPreviewRequest extends ActionPreviewRequest {
	source: 'current-suite';
	templateId: string;
	materialId: string;
}

function mountMaterialPreviewSession() {
	const data = createActionWorkflowPreviewData();
	const slots = ['feedback-head-pat', 'feedback-shy'] as const;
	const projection = createPetRuntimeProjection({
		appearanceSources: {},
		actionEditorActionGroupSettings: Object.fromEntries(slots.map((slot) => [slot, { durationMs: 5_000, selectedAppliedActionId: 'happy-sway' }])),
		actionGroupMaterialPools: slots.map((slot) => ({
			actionGroupId: slot,
			coverAssetRef: { type: 'user' as const, assetId: `${slot}-enabled` },
			materialRefs: ['enabled', 'disabled'].map((material) => ({
				assetRef: { type: 'user' as const, assetId: `${slot}-${material}` },
				enabled: material === 'enabled',
			})),
			resolvedMaterialSources: {
				[`${slot}-enabled`]: `/${slot}-enabled.webp`,
				[`${slot}-disabled`]: `/${slot}-disabled.webp`,
			},
		})),
	});
	const originalProjection = JSON.stringify(projection);
	const createRuntime = petRuntimeModule.createPetRuntime;
	let runtime!: ReturnType<typeof createPetRuntime>;
	vi.spyOn(petRuntimeModule, 'createPetRuntime').mockImplementation((options) => {
		runtime = createRuntime(options);
		return runtime;
	});
	const resolveActionGroup = vi.fn((request: MaterialPreviewRequest, group: PetRuntimeActionGroup) => {
		const material = group.materialPool.materials.find((candidate) => candidate.id === request.materialId)!;
		const enabledMaterial = { ...material, enabled: true };
		return {
			...group,
			materialPool: { ...group.materialPool, materials: [enabledMaterial], enabledMaterials: [enabledMaterial], coverMaterial: enabledMaterial, usesLegacySingleMaterial: false },
			resolvedVisual: { src: material.src!, hitTestSrc: material.src!, assetKey: material.id },
		};
	});
	const host = document.createElement('div');
	const session = createActionPreviewSession<MaterialPreviewRequest>({ host, appearance: data.appearance, projection, resolveActionGroup });
	const dispatchCommand = runtime.dispatch.bind(runtime);
	const dispatch = vi.spyOn(runtime, 'dispatch');
	destroy = session.destroy;
	const request = (actionGroupId: typeof slots[number], kind: 'enabled' | 'disabled'): MaterialPreviewRequest => ({
		id: 'same-template', source: 'current-suite', templateId: 'happy-sway', actionGroupId,
		materialId: projection.actionGroups.find((group) => group.id === actionGroupId)!.materialPool.materials.find((material) => material.src === `/${actionGroupId}-${kind}.webp`)!.id,
	});
	return { host, session, runtime, dispatch, dispatchCommand, projection, appearance: data.appearance, resolveActionGroup, request, originalProjection };
}

function previewImageSources(host: HTMLElement): (string | null)[] {
	return Array.from(host.querySelectorAll('img')).map((image) => image.getAttribute('src'));
}

function expectRestoredMaterialPool(
	dispatch: ReturnType<typeof mountMaterialPreviewSession>['dispatch'],
	projection: ReturnType<typeof createPetRuntimeProjection>,
	groupId: string,
) {
	const groupUpdates = dispatch.mock.calls.map(([command]) => command).filter((command) => command.type === 'update-action-groups');
	const groupUpdate = groupUpdates[groupUpdates.length - 1];
	expect(groupUpdate?.actionGroups.find((group) => group.id === groupId)?.materialPool).toEqual(projection.actionGroups.find((group) => group.id === groupId)!.materialPool);
}

function mountRuntimeComparison(
	data: ReturnType<typeof createActionWorkflowPreviewData>,
	projection: ReturnType<typeof createPetRuntimeProjection>,
	performanceProfile: PetPerformanceProfile,
) {
	const host = document.createElement('div');
	const session = createActionPreviewSession({ host, appearance: data.appearance, projection, performanceProfile });
	const normalHost = document.createElement('div');
	const imageManager = createPetImageManager({ appearance: data.appearance });
	const idleSrc = imageManager.resolveSnapshot('idle').src;
	normalHost.innerHTML = renderPetSubjectStage({ visualSnapshot: { mode: 'idle', frontAssetSrc: idleSrc, backAssetSrc: idleSrc } });
	const normalStage = normalHost.querySelector<HTMLElement>('.pet-stage')!;
	const runtime = createPetRuntime({
		stage: normalStage,
		card: normalHost.querySelector<HTMLElement>('.pet-card')!,
		frontFace: normalHost.querySelector<HTMLElement>('.pet-card__face--front')!,
		backFace: normalHost.querySelector<HTMLElement>('.pet-card__face--back')!,
		state: createPetState(), imageManager, performanceProfile,
		controlSurface: {
			hasActivePointerGesture: () => false, isContextMenuOpen: () => false,
			isResizeEditing: () => false, consumeSuppressedClick: () => false, syncPointerProtection: () => {},
		},
		hitTester: { isInteractiveAt: async () => false },
		windowController: {
			setInteractive: async () => {}, getCursorPosition: async () => null,
			getWindowOuterPosition: async () => null, getScaleFactor: async () => 1,
		},
		...projection,
		actionGroups: projection.runtimeActionGroups,
		templateDefinitions: projection.actionTemplates,
		freeActivityActionGroups: projection.runtimeFreeActivityActionGroups,
		triggerBindings: { ...projection.triggerBindings, 'scheduler.free-activity': null },
		enableCardClickFeedback: false,
	});
	runtime.attach();
	destroy = () => { session.destroy(); runtime.detach(); };
	return { host, session, runtime, normalStage };
}

function motionSnapshot(stage: HTMLElement) {
	return {
		id: stage.dataset.petAppliedActionId,
		playback: stage.dataset.petPlaybackMode,
		presets: stage.dataset.petEffectPresets,
		cycle: stage.style.getPropertyValue('--pet-action-motion-cycle'),
		mode: Array.from(stage.classList).filter((name) => name.startsWith('pet--')),
		material: Array.from(stage.querySelectorAll('img')).map((image) => image.getAttribute('src')),
	};
}
