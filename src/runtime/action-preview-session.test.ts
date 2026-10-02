// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActionWorkflowPreviewData } from '../playground/pet-action-workflow-preview';
import { PET_FLIP_TRANSITION_MS } from './pet-runtime-contract';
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

	it('keeps a loop request playing past the projected hold until an explicit stop', () => {
		const { host, session, state, groupBySlot, holdMs } = mountSession();
		session.play({ id: 'loop-head-pat', actionGroupId: groupBySlot('feedback-head-pat').id, playbackMode: 'loop' });
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('action');
		expect(host.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('loop');
		vi.advanceTimersByTime(holdMs('feedback-head-pat') * 12);
		expect(state().phase).toBe('action');
		expect(state().request?.id).toBe('loop-head-pat');
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--feedback-head-pat')).toBe(true);
		session.stop();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(state().phase).toBe('idle');
		expect(state().request).toBeNull();
		expect(host.querySelector('.pet-stage')?.classList.contains('pet--idle')).toBe(true);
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
		expect(host.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('once');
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
