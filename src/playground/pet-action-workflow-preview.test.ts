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
	const preview = mountActionWorkflowPreview(host, data, (next) => { snapshot = next; });
	dispose = preview.destroy;
	const chain = (id: string) => data.viewModel.stateGroups.flatMap(group => group.chains)
		.find(candidate => candidate.id === id)!;
	return { host, preview, chain, state: () => snapshot };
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

	it('pauses an active preview without consuming its action duration', () => {
		const { preview, chain, state } = mountPreview();
		preview.play(chain('chain-pet-click.head-feedback-head-pat'));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS + 500);
		preview.togglePause();
		expect(state().paused).toBe(true);
		vi.advanceTimersByTime(10_000);
		expect(state().phase).toBe('action');
		preview.togglePause();
		expect(state().paused).toBe(false);
		vi.advanceTimersByTime(1_500);
		expect(state().phase).toBe('action');
		vi.advanceTimersByTime(3_000);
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
});
