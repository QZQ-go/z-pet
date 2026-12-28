import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPetHover } from './pet-hover';

const hit = { x: 40, y: 80, inside: true, eligible: true };
const miss = { ...hit, inside: false };

function setup() {
	const onEnter = vi.fn();
	const onLeave = vi.fn();
	return { ...createPetHover({ onEnter, onLeave }), onEnter, onLeave };
}

describe('pet hover', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('requires 120 ms of continuous hits and fires only once even with repeated probes', () => {
		const hover = setup();
		hover.sample(hit);
		vi.advanceTimersByTime(100);
		hover.sample(miss);
		vi.advanceTimersByTime(50);
		hover.sample(hit);
		vi.advanceTimersByTime(119);
		hover.sample({ ...hit, y: 82 });
		expect(hover.isActive()).toBe(false);
		expect(hover.onEnter).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(hover.isActive()).toBe(true);
		hover.sample(hit);
		vi.advanceTimersByTime(1_000);
		expect(hover.onEnter).toHaveBeenCalledTimes(1);
		expect(hover.onLeave).not.toHaveBeenCalled();
	});

	it('tolerates brief misses and exits after 150 ms despite continuing outside probes', () => {
		const hover = setup();
		hover.sample(hit);
		vi.advanceTimersByTime(120);
		hover.sample(miss);
		vi.advanceTimersByTime(149);
		hover.sample(hit);
		vi.advanceTimersByTime(200);
		hover.sample({ ...miss, x: 100 });
		vi.advanceTimersByTime(149);
		hover.sample({ ...miss, x: 110 });
		expect(hover.isActive()).toBe(true);
		expect(hover.onLeave).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(hover.isActive()).toBe(false);
		expect(hover.onLeave).toHaveBeenCalledTimes(1);
		expect(hover.onEnter).toHaveBeenCalledTimes(1);
	});

	it('does not cycle when changing poses moves the alpha edge under the pointer', () => {
		const hover = setup();
		hover.sample(hit);
		vi.advanceTimersByTime(120);
		hover.sample(miss);
		vi.advanceTimersByTime(150);
		hover.sample(hit);
		hover.sample({ ...hit, x: 41 });
		vi.advanceTimersByTime(500);
		expect(hover.onEnter).toHaveBeenCalledTimes(1);
		hover.sample({ ...hit, x: 42 });
		vi.advanceTimersByTime(120);
		expect(hover.onEnter).toHaveBeenCalledTimes(2);
	});

	it.each(['cancel', 'ineligible'])('%s clears pending timers and immediately ends active hover', (reason) => {
		const hover = setup();
		const stop = () => reason === 'cancel' ? hover.cancel() : hover.sample({ ...hit, eligible: false });
		hover.sample(hit);
		vi.advanceTimersByTime(119);
		stop();
		hover.sample(hit);
		vi.advanceTimersByTime(500);
		expect(hover.onEnter).not.toHaveBeenCalled();
		expect(hover.onLeave).not.toHaveBeenCalled();

		hover.sample({ ...miss, y: 10 });
		hover.sample(hit);
		vi.advanceTimersByTime(120);
		hover.sample(miss);
		stop();
		expect(hover.isActive()).toBe(false);
		expect(hover.onLeave).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);
		stop();
		hover.sample(hit);
		vi.advanceTimersByTime(500);
		expect(hover.onEnter).toHaveBeenCalledTimes(1);
		expect(hover.onLeave).toHaveBeenCalledTimes(1);
	});
});
