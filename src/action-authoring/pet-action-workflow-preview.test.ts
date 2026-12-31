// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PET_FLIP_TRANSITION_MS } from '../runtime/pet-runtime-contract';
import { mockFlipClip } from '../runtime/pet-clip-test-helpers';
import { createPetPerformanceProfile, type PetPerformanceProfile } from '../runtime/pet-performance-profile';
import { createBuiltinPetSuite } from '../state/pet-system-suite-template';
import { createActionWorkflowPreviewData, mountActionWorkflowPreview, type WorkflowPreviewState } from './pet-action-workflow-preview';

let dispose: (() => void) | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	dispose?.();
	dispose = undefined;
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function mountPreview(data = createActionWorkflowPreviewData()) {
	const host = document.createElement('div');
	let snapshot: WorkflowPreviewState;
	let emissions = 0;
	const preview = mountActionWorkflowPreview(host, data, (next) => { snapshot = next; emissions += 1; });
	dispose = preview.destroy;
	const chain = (id: string) => data.viewModel.stateGroups.flatMap(group => group.chains)
		.find(candidate => candidate.id === id)!;
	return { host, preview, chain, data, state: () => snapshot, emissions: () => emissions };
}

function createTemplatePreviewData(templateId: string, performanceProfile?: PetPerformanceProfile, actionGroupId = 'rest-phone') {
	const suite = createBuiltinPetSuite();
	suite.actionGroups = suite.actionGroups!.map((group) => group.id === actionGroupId
		? { ...group, selectedAppliedActionId: templateId }
		: group);
	return createActionWorkflowPreviewData(suite, {}, performanceProfile);
}

describe('action workflow preview session', () => {
	it('shows the clip length during preparation and switches to the actual portrait on restricted playback', async () => {
		const profile = createPetPerformanceProfile('mac', { powerMode: 'low-power' });
		const { preview, state, data, host } = mountPreview(createActionWorkflowPreviewData(createBuiltinPetSuite(), {}, profile));
		const action = data.viewModel.stateGroups.flatMap(group => group.actions).find(group => group.id === 'xiaoz-butterfly')!;
		const line = action.lines!.find(entry => 'cues' in entry)!;
		preview.playLine(action, line, 1);
		expect(state().clipDurationMs).toBe(10_000);
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(state().message).toBe('本机限制动态播放，改用代表图');
		expect(state().clipDurationMs).toBeUndefined();
		expect(host.querySelector('[data-action-preview-line], canvas.pet-clip')).toBeNull();
	});

	it('opens and replays the selected cue on the landing frame without flashing the clip start', async () => {
		const decode = mockFlipClip(240);
		const { preview, state, data, host } = mountPreview();
		const action = data.viewModel.stateGroups.flatMap(group => group.actions).find(group => group.id === 'xiaoz-butterfly')!;
		const line = action.lines!.find(entry => 'cues' in entry)!;
		const frame = () => host.querySelector<HTMLCanvasElement>('canvas.pet-clip')?.dataset.frame;
		const caption = () => host.querySelector('[data-action-preview-line]')?.textContent;
		for (const play of [() => preview.playLine(action, line, 1), preview.replay]) {
			decode.mockClear();
			play();
			await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
			expect(decode.mock.calls[0][0]).toBe(29);
			expect(frame()).toBe('176');
			expect(caption()).toBe('喵');
			await vi.advanceTimersByTimeAsync(520);
			expect(caption()).toBe('喵呜');
			await vi.advanceTimersByTimeAsync(3_000);
			expect(state().phase).toBe('idle');
			expect(caption()).toBeUndefined();
		}
		preview.playLine(action, line);
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(frame()).toBe('0');
		expect(caption()).toBeUndefined();
	});

	it('keeps a once action pose until its group duration ends', () => {
		const { host, preview, chain, state } = mountPreview();
		preview.play(chain('chain-context-menu.feedback-feedback-phone-call'));
		vi.advanceTimersByTime(4999);
		expect(state().phase).toBe('hold');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--feedback-phone-call')).toBe(true);
		expect(host.querySelector('.pet-stage')?.hasAttribute('data-pet-applied-action-id')).toBe(false);
		vi.advanceTimersByTime(1);
		expect(state().phase).toBe('fallback');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
	});

	it('rejects an unavailable line without playing a fallback action', () => {
		const { host, preview, chain, state } = mountPreview();
		const unavailable = structuredClone(chain('chain-pet-click.head-feedback-head-pat'));
		unavailable.action.id = 'missing-group';
		preview.play(unavailable);
		expect(state().phase).toBe('error');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
		expect(state().chain).toBeNull();
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
	});

	it('stops hidden previews and stays idle after the document is visible again', () => {
		const { preview, chain, state } = mountPreview();
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		vi.advanceTimersByTime(1000);
		const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		document.dispatchEvent(new Event('visibilitychange'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		visibility.mockReturnValue('visible');
		document.dispatchEvent(new Event('visibilitychange'));
		vi.advanceTimersByTime(60_000);
		expect(state().phase).toBe('idle');
	});

	it('returns a looping head-pat to idle at the action group hold', () => {
		const { host, preview, data, chain, state } = mountPreview();
		const holdMs = data.projection.actionGroups.find((group) => group.slot === 'feedback-head-pat')!.editable.durationMs;
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const stage = host.querySelector<HTMLElement>('.pet-stage')!;
		expect(stage.dataset.petAppliedActionId).toBe('happy-sway');
		expect(stage.dataset.petPlaybackMode).toBe('loop');
		expect(state().phase).toBe('action');
		vi.advanceTimersByTime(holdMs - PET_FLIP_TRANSITION_MS - 1);
		expect(state().phase).toBe('action');
		vi.advanceTimersByTime(1);
		expect(state().phase).toBe('fallback');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
	});

	it.each(['happy-sway', 'sleepy-float', 'smug-tilt', 'soft-breath', 'thinking-tilt'])('preserves %s loop motion on an adapted action group', (templateId) => {
		const { host, preview, data, state } = mountPreview(createTemplatePreviewData(templateId));
		const action = data.viewModel.stateGroups.flatMap((group) => group.chains)
			.find((chain) => chain.action.id === 'rest-phone')!.action;
		preview.playAction(action);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const stage = host.querySelector<HTMLElement>('.pet-stage')!;
		expect(stage.classList.contains('pet--free-activity')).toBe(true);
		expect(stage.dataset.petAppliedActionId).toBe(templateId);
		expect(stage.dataset.petPlaybackMode).toBe('loop');
		if (templateId === 'sleepy-float' || templateId === 'thinking-tilt') {
			expect(stage.dataset.petEffectPresets).toContain('soft-opacity-breath');
		}
		const holdMs = data.projection.actionGroups.find((group) => group.id === 'rest-phone')!.editable.durationMs;
		vi.advanceTimersByTime(holdMs - PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('fallback');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
	});

	it('uses the host low-power profile when rendering a loop preview', () => {
		const data = createTemplatePreviewData('sleepy-float', createPetPerformanceProfile('mac', { powerMode: 'low-power' }));
		const { host, preview, state } = mountPreview(data);
		const action = data.viewModel.stateGroups.flatMap((group) => group.chains)
			.find((chain) => chain.action.id === 'rest-phone')!.action;
		preview.playAction(action);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const stage = host.querySelector<HTMLElement>('.pet-stage')!;
		expect(stage.dataset.petPlaybackMode).toBe('loop');
		expect(stage.dataset.petEffectPresets).toBe('translate-y-bob');
		expect(state().phase).toBe('action');
	});

	it.each([
		{ templateId: 'expression-singing-pop', playback: 'once' },
		{ templateId: 'happy-sway', playback: 'loop' },
	].flatMap((template) => ['feedback-head-pat', 'expression-crying', 'rest-phone'].map((actionGroupId) => ({
		...template, actionGroupId,
	}))))('uses $templateId playback unchanged on $actionGroupId', ({ templateId, playback, actionGroupId }) => {
		const { host, preview, data, state } = mountPreview(createTemplatePreviewData(templateId, undefined, actionGroupId));
		const action = data.viewModel.stateGroups.flatMap((group) => group.actions)
			.find((candidate) => candidate.id === actionGroupId)!;
		preview.playAction(action);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const stage = host.querySelector<HTMLElement>('.pet-stage')!;
		expect(stage.dataset.petAppliedActionId).toBe(templateId);
		expect(stage.dataset.petPlaybackMode).toBe(playback);
		expect(stage.dataset.petEffectPresets).toBe(templateId === 'expression-singing-pop' ? 'scale-pulse micro-tilt' : 'peek-hide-reveal micro-tilt');
		vi.advanceTimersByTime(1800);
		expect(state().phase).toBe(playback === 'loop' ? 'action' : 'hold');
		const holdMs = data.projection.actionGroups.find((group) => group.id === actionGroupId)!.editable.durationMs;
		vi.advanceTimersByTime(holdMs - PET_FLIP_TRANSITION_MS - 1800);
		expect(state().phase).toBe('fallback');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
	});

	it('reports image loading failures and clears the current action', () => {
		const { host, preview, chain, state } = mountPreview();
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		host.querySelector('img')!.dispatchEvent(new Event('error'));
		vi.advanceTimersByTime(10_000);
		expect(state().phase).toBe('error');
		expect(state().message).toBe('素材加载失败');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
	});

	it('lands repeated chain requests on the latest chain after stopping the previous one', () => {
		const { host, preview, chain, state } = mountPreview();
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		vi.advanceTimersByTime(1_000);
		expect(state().chain?.action.id).toBe('feedback-head-pat');
		preview.play(chain('chain-pet-click.body-feedback-shy'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(state().phase).toBe('action');
		expect(state().chain?.action.id).toBe('feedback-shy');
		expect(state().lastChain?.action.id).toBe('feedback-shy');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--feedback-shy')).toBe(true);
	});

	it('replays the last chain after a once playback settles back to idle', () => {
		const { preview, chain, state } = mountPreview();
		preview.play(chain('chain-context-menu.feedback-feedback-phone-call'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS + 5_000 + PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		expect(state().chain).toBeNull();
		preview.replay();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		expect(state().chain?.action.id).toBe('feedback-phone-call');
	});

	it('clears the stage and freezes emissions after destroy', () => {
		const { host, preview, chain, state, emissions } = mountPreview();
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		preview.destroy();
		dispose = undefined;
		expect(host.querySelector('.pet-stage')).toBeNull();
		const frozen = emissions();
		vi.advanceTimersByTime(60_000);
		expect(emissions()).toBe(frozen);
		preview.play(chain('chain-pet-click.body-feedback-shy'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
		expect(emissions()).toBe(frozen);
		expect(state().phase).toBe('action');
	});
});
