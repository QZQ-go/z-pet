import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareClip } from './pet-clip-player';
import type { DecodedPetClipPage, PetClipDescription } from './pet-runtime-contract';

function setup(frameCount = 49) {
	vi.useFakeTimers();
	let pending: FrameRequestCallback | undefined;
	vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { pending = callback; return 1; });
	vi.stubGlobal('cancelAnimationFrame', () => { pending = undefined; });
	const stride = 25; // 13 × 15 pixels: each frame starts at a new byte.
	const pages = Array.from({ length: Math.ceil(frameCount / 6) },
		() => ({ width: 39, height: 30, close: vi.fn() }));
	function decoded(index: number): DecodedPetClipPage {
		const valid = Math.min(6, frameCount - index * 6);
		return {
			image: pages[index] as unknown as ImageBitmap,
			masks: Uint8Array.from({ length: valid * stride }, (_, i) => index * 6 + Math.floor(i / stride)),
		};
	}
	const decode = vi.fn(async (index: number, _signal: AbortSignal) => decoded(index));
	const ctx = { drawImage: vi.fn() };
	const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
	const onFrame = vi.fn<(mask: Uint8Array, frame: number) => void>();
	const controller = new AbortController();
	const description: PetClipDescription = {
		kind: 'idle', width: 13, height: 15, fps: 24, frameCount, columns: 3, rows: 2,
		pageCount: pages.length, alignment: { centerX: 6.5, baselineY: 14, scale: 1 },
		readPage: vi.fn(), decodePage: decode,
	};
	const prepare = (startAtMs?: number) => prepareClip(description, canvas, controller.signal, onFrame, startAtMs);
	async function step(time: number) {
		await vi.advanceTimersByTimeAsync(0);
		const callback = pending;
		pending = undefined;
		callback?.(time);
		await vi.advanceTimersByTimeAsync(0);
	}
	return { prepare, step, onFrame, ctx, canvas, pages, decode, decoded, controller };
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('prepareClip', () => {
	it.each([7, 49, 120, 240])('draws the first frame before start and counts exactly %i cells after entry', async count => {
		const p = setup(count);
		const player = await p.prepare();
		expect(p.onFrame).toHaveBeenCalledExactlyOnceWith(new Uint8Array(25), 0);
		expect(p.canvas).toMatchObject({ width: 13, height: 15 });
		await vi.advanceTimersByTimeAsync(680);
		expect(p.decode).toHaveBeenCalledTimes(1);
		const done = player.start();
		expect(player.start()).toBe(done);
		const end = vi.fn();
		void done.then(end);
		for (let i = 0; i < count; i++) {
			await p.step(680 + Math.ceil(i * 1000 / 24));
			const page = Math.floor(i / 6);
			expect(p.decode).toHaveBeenCalledTimes(Math.min(page + 2, p.pages.length));
			if (page) expect(p.pages[page - 1].close).toHaveBeenCalledOnce();
			expect(p.ctx.drawImage).toHaveBeenLastCalledWith(p.pages[page],
				i % 3 * 13, Math.floor(i % 6 / 3) * 15, 13, 15, 0, 0, 13, 15);
			expect(p.onFrame).toHaveBeenLastCalledWith(new Uint8Array(25).fill(i), i);
		}
		expect(p.ctx.drawImage).toHaveBeenCalledTimes(count);
		expect(end).not.toHaveBeenCalled();
		await p.step(680 + Math.ceil(count * 1000 / 24));
		p.controller.abort();
		expect(end).toHaveBeenCalledExactlyOnceWith('ended');
		for (const image of p.pages) expect(image.close).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('starts at the selected millisecond, ignoring an early animation timestamp until a deliberate seek', async () => {
		const p = setup(240);
		const player = await p.prepare(7_334);
		expect(p.decode.mock.calls.map(([page]) => page)).toEqual([29]);
		expect(p.onFrame.mock.lastCall?.[1]).toBe(176);
		await vi.advanceTimersByTimeAsync(680);
		const progress = vi.fn();
		const done = player.start(progress);
		await p.step(678);
		expect(progress).not.toHaveBeenCalled();
		await p.step(680 + 250);
		await p.step(680 + 500);
		expect(progress).toHaveBeenLastCalledWith(7_834);
		player.seek(2_800);
		await p.step(1_200);
		await p.step(1_216);
		expect(p.onFrame.mock.lastCall?.[1]).toBe(67);
		expect(progress).toHaveBeenLastCalledWith(2_800);
		p.controller.abort();
		await expect(done).resolves.toBe('cancelled');
	});

	it('publishes the final time of a single frame after entry and respects an exact seek within it', async () => {
		const p = setup(1);
		const player = await p.prepare();
		const progress = vi.fn();
		const done = player.start(progress);
		expect(progress).not.toHaveBeenCalled();
		await p.step(16);
		await p.step(32);
		expect(progress.mock.calls).toEqual([[41]]);
		player.seek(12);
		await p.step(48);
		expect(progress.mock.calls).toEqual([[41], [12]]);
		player.resume();
		await p.step(64);
		await p.step(80);
		expect(progress.mock.calls).toEqual([[41], [12], [41]]);
		expect(p.ctx.drawImage).toHaveBeenCalledOnce();
		await expect(done).resolves.toBe('ended');
	});

	it('returns to the painted frame when a fractional frame boundary becomes a timeline mark', async () => {
		const p = setup();
		const player = await p.prepare();
		const progress = vi.fn();
		const done = player.start(progress);
		await p.step(299);
		player.pause();
		expect(progress).toHaveBeenLastCalledWith(292);
		player.seek(progress.mock.lastCall![0]);
		await p.step(349);
		expect(p.onFrame).toHaveBeenLastCalledWith(new Uint8Array(25).fill(7), 7);
		p.controller.abort();
		expect(await done).toBe('cancelled');
	});

	it('starts a cold 240-page clip after one decode and discards a skipped prefetch', async () => {
		const p = setup(1440);
		// A full scan at 50 ms per page would exceed the 2 s first-frame budget.
		p.decode.mockImplementation(index => new Promise(resolve => {
			setTimeout(() => resolve(p.decoded(index)), 50);
		}));
		const ready = p.prepare();
		await vi.advanceTimersByTimeAsync(50);
		const player = await ready;
		expect(p.decode).toHaveBeenCalledTimes(1);
		const done = player.start();
		await p.step(59_900);
		expect(p.decode.mock.calls.map(([index]) => index)).toEqual([0, 1, 239]);
		expect(p.decode.mock.calls[1][1].aborted).toBe(true);
		expect(p.onFrame).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(50);
		expect(p.pages[1].close).toHaveBeenCalledOnce();
		await p.step(60_050);
		expect(p.ctx.drawImage.mock.lastCall?.[0]).toBe(p.pages[239]);
		expect(p.onFrame).toHaveBeenLastCalledWith(new Uint8Array(25).fill(1439), 1439);
		await p.step(60_070);
		await expect(done).resolves.toBe('ended');
		expect(p.pages[239].close).toHaveBeenCalledOnce();
	});

	it('drops missed pages and keeps the last frame for one paint on a late callback', async () => {
		const p = setup(120);
		const progress = vi.fn();
		const done = (await p.prepare()).start(progress);
		const end = vi.fn();
		void done.then(end);
		await p.step(2000);
		expect(progress).not.toHaveBeenCalled();
		await p.step(2020);
		await p.step(5100);
		await p.step(5130);
		expect(p.onFrame.mock.calls.map(([, frame]) => frame)).toEqual([0, 48, 119]);
		expect(progress.mock.calls).toEqual([[2000], [4999]]);
		expect(end).not.toHaveBeenCalled();
		await p.step(5160);
		expect(end).toHaveBeenCalledExactlyOnceWith('ended');
	});

	it('holds the exact decoded frame across a long pause, scrubs back and resumes from that position', async () => {
		const p = setup(240);
		const player = await p.prepare();
		const progress = vi.fn();
		const done = player.start(progress);
		player.pause();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(p.onFrame).toHaveBeenCalledOnce();
		player.seek(8_000);
		await p.step(60_000);
		expect(progress).not.toHaveBeenCalled();
		await p.step(60_017);
		expect(progress).toHaveBeenLastCalledWith(8_000);
		expect(p.onFrame.mock.lastCall?.[1]).toBe(192);
		player.seek(2_200);
		await p.step(60_040);
		await p.step(60_060);
		expect(p.onFrame.mock.lastCall?.[1]).toBe(52);
		expect(progress).toHaveBeenLastCalledWith(2_200);
		player.seek(2_201);
		await p.step(60_080);
		expect(progress).toHaveBeenLastCalledWith(2_201);
		expect(p.pages[32].close).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(10_000);
		player.resume();
		await p.step(70_024);
		expect(p.onFrame.mock.lastCall?.[1]).toBe(53);
		p.controller.abort();
		await expect(done).resolves.toBe('cancelled');
		expect(vi.getTimerCount()).toBe(0);
	});

	it('discards an obsolete seek and resumes only once the new target is painted', async () => {
		const p = setup(240);
		const player = await p.prepare();
		const progress = vi.fn();
		const done = player.start(progress);
		await p.step(0);
		let release!: (page: DecodedPetClipPage) => void;
		p.decode.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
		player.seek(1_000);
		await p.step(16);
		player.seek(8_000);
		player.resume();
		await p.step(32);
		release(p.decoded(4));
		await p.step(48);
		expect(p.pages[4].close).toHaveBeenCalledOnce();
		expect(progress.mock.calls).toEqual([[8_000]]);
		p.controller.abort();
		await expect(done).resolves.toBe('cancelled');
	});

	it('aborts an in-flight preparation and closes the late decoded bitmap', async () => {
		const p = setup();
		let resolve!: (page: DecodedPetClipPage) => void;
		p.decode.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
		const ready = p.prepare();
		await p.step(0);
		p.controller.abort();
		await expect(ready).rejects.toThrow();
		expect(p.decode.mock.calls[0][1].aborted).toBe(true);
		resolve(p.decoded(0));
		await p.step(300);
		expect(p.pages[0].close).toHaveBeenCalledOnce();
		expect(p.onFrame).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each(['short mask', 'long mask', 'size', 'decode', 'timeout'])('fails once before presentation on %s', async problem => {
		const p = setup();
		if (problem.endsWith('mask')) p.decode.mockResolvedValue({
			...p.decoded(0), masks: new Uint8Array(problem === 'short mask' ? 149 : 151),
		});
		if (problem === 'size') p.pages[0].width = 10;
		if (problem === 'decode') p.decode.mockRejectedValueOnce(new Error('decode failed'));
		if (problem === 'timeout') p.decode.mockImplementationOnce(() => new Promise(() => {}));
		const rejection = expect(p.prepare()).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(10_000);
		await rejection;
		expect(p.onFrame).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each(['page', 'mask', 'timeout', 'abort'])('releases both pages when playback stops due to %s', async problem => {
		const p = setup(7);
		const player = await p.prepare();
		if (problem === 'page') p.decode.mockRejectedValueOnce(new Error('missing'));
		if (problem === 'mask') p.decode.mockResolvedValueOnce({ ...p.decoded(1), masks: new Uint8Array(150) });
		const done = player.start();
		await p.step(10);
		if (problem === 'abort') p.controller.abort();
		await vi.advanceTimersByTimeAsync(10_000);
		await expect(done).resolves.toEqual(problem === 'abort' ? 'cancelled' : 'failed');
		expect(p.pages[0].close).toHaveBeenCalledOnce();
		if (problem !== 'page') expect(p.pages[1].close).toHaveBeenCalledOnce();
		expect(p.onFrame).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});
});
