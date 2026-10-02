// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PET_FLIP_TRANSITION_MS } from '../runtime/pet-runtime-contract';
import { createActionWorkflowPreviewData, mountActionWorkflowPreview, type WorkflowPreviewState } from './pet-action-workflow-preview';

let dispose: (() => void) | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	dispose?.();
	dispose = undefined;
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function mountPreview() {
	const data = createActionWorkflowPreviewData();
	const host = document.createElement('div');
	let snapshot: WorkflowPreviewState;
	let emissions = 0;
	const preview = mountActionWorkflowPreview(host, data, (next) => { snapshot = next; emissions += 1; });
	dispose = preview.destroy;
	const chain = (id: string) => data.viewModel.stateGroups.flatMap(group => group.chains)
		.find(candidate => candidate.id === id)!;
	return { host, preview, chain, state: () => snapshot, emissions: () => emissions };
}

describe('action workflow preview session', () => {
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

	it('plays a feedback action once and returns to idle', () => {
		const { host, preview, chain, state } = mountPreview();
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(host.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('once');
		expect(state().phase).toBe('action');
		vi.advanceTimersByTime(5_000);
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
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS + 5_000 + PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		expect(state().chain).toBeNull();
		preview.replay();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		expect(state().chain?.action.id).toBe('feedback-head-pat');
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
