import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPetHoverQuickActions } from './pet-hover-quick-actions';

const overPet = { x: 40, y: 80, insidePet: true, insideActions: false, eligible: true };
const outside = { x: 10, y: 10, insidePet: false, insideActions: false, eligible: true };

function setup() {
	const onShow = vi.fn();
	const onBeginLeave = vi.fn();
	const onHide = vi.fn();
	const actions = createPetHoverQuickActions({ onShow, onBeginLeave, onHide });
	return { ...actions, onShow, onBeginLeave, onHide };
}

describe('pet hover quick actions', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('shows after 400 ms of continuous pet hits', () => {
		const actions = setup();
		actions.sample(overPet);
		vi.advanceTimersByTime(399);
		expect(actions.isVisible()).toBe(false);
		expect(actions.onShow).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(actions.isVisible()).toBe(true);
		expect(actions.onShow).toHaveBeenCalledTimes(1);
	});

	it('clears the enter delay when the pointer leaves before the threshold', () => {
		const actions = setup();
		actions.sample(overPet);
		vi.advanceTimersByTime(399);
		actions.sample(outside);
		vi.advanceTimersByTime(1_000);
		expect(actions.onShow).not.toHaveBeenCalled();
		actions.sample(overPet);
		vi.advanceTimersByTime(400);
		expect(actions.onShow).toHaveBeenCalledTimes(1);
	});

	it('holds while the pointer is on an action or keyboard focus remains inside', () => {
		const actions = setup();
		actions.sample(overPet);
		vi.advanceTimersByTime(400);
		actions.sample({ ...outside, insideActions: true });
		vi.advanceTimersByTime(900);
		expect(actions.onBeginLeave).not.toHaveBeenCalled();
		actions.sample(outside);
		actions.setFocused(true);
		vi.advanceTimersByTime(900);
		expect(actions.onBeginLeave).not.toHaveBeenCalled();
		actions.setFocused(false);
		vi.advanceTimersByTime(799);
		expect(actions.onBeginLeave).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(actions.onBeginLeave).toHaveBeenCalledTimes(1);
	});

	it('reverses an active exit from the same visible state', () => {
		const actions = setup();
		actions.sample(overPet);
		vi.advanceTimersByTime(400);
		actions.sample(outside);
		vi.advanceTimersByTime(800);
		expect(actions.isLeaving()).toBe(true);
		actions.sample(overPet);
		expect(actions.isVisible()).toBe(true);
		expect(actions.isLeaving()).toBe(false);
		expect(actions.onShow).toHaveBeenCalledTimes(2);
		vi.advanceTimersByTime(200);
		expect(actions.onHide).not.toHaveBeenCalled();
	});

	it('cancels immediately and can require a pointer exit before rearming', () => {
		const actions = setup();
		actions.sample(overPet);
		vi.advanceTimersByTime(400);
		actions.cancel({ blockUntilPointerExit: true });
		expect(actions.onHide).toHaveBeenCalledTimes(1);
		actions.sample(overPet);
		vi.advanceTimersByTime(500);
		expect(actions.onShow).toHaveBeenCalledTimes(1);
		actions.sample(outside);
		actions.sample(overPet);
		vi.advanceTimersByTime(400);
		expect(actions.onShow).toHaveBeenCalledTimes(2);
	});

	it('ignores a temporary miss under a stationary pointer when the menu pose ends', () => {
		const actions = setup();
		actions.sample(overPet);
		actions.cancel({ blockUntilPointerExit: true });
		actions.sample({ ...overPet, eligible: false });
		actions.sample({ ...overPet, insidePet: false });
		actions.sample(overPet);
		actions.sample({ ...overPet, x: 45 });
		vi.advanceTimersByTime(500);
		expect(actions.onShow).not.toHaveBeenCalled();

		actions.sample(outside);
		actions.sample(overPet);
		vi.advanceTimersByTime(400);
		expect(actions.onShow).toHaveBeenCalledOnce();
	});

	it('clears pending entry as soon as the surface becomes ineligible', () => {
		const actions = setup();
		actions.sample(overPet);
		vi.advanceTimersByTime(399);
		actions.sample({ ...overPet, eligible: false });
		vi.advanceTimersByTime(1_000);
		expect(actions.onShow).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('dispose clears pending callbacks and never shows after teardown', () => {
		const actions = setup();
		actions.sample(overPet);
		actions.dispose();
		expect(vi.getTimerCount()).toBe(0);
		vi.advanceTimersByTime(1_000);
		expect(actions.onShow).not.toHaveBeenCalled();
		actions.sample(overPet);
		expect(vi.getTimerCount()).toBe(0);
	});
});
