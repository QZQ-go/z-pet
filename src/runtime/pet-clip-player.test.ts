import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareClip } from './pet-clip-player';
import type { PetClipDescription } from './pet-runtime-contract';

function setup(frameCount = 49) {
	vi.useFakeTimers();
	let pending: FrameRequestCallback | undefined;
	vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { pending = callback; return 1; });
	vi.stubGlobal('cancelAnimationFrame', () => { pending = undefined; });
	const stride = 25; // 13 × 15 pixels: each frame starts at a new byte.
	const pages = Array.from({ length: Math.ceil(frameCount / 6) },
		() => ({ width: 39, height: 30, close: vi.fn() }));
	const decode = vi.fn(async (blob: Blob) => pages[Number(await blob.text())]);
	vi.stubGlobal('createImageBitmap', decode);
	const ctx = { drawImage: vi.fn() };
	const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
	const onFrame = vi.fn<(mask: Uint8Array, frame: number) => void>();
	const controller = new AbortController();
	const readPage = vi.fn(async (index: number, _signal: AbortSignal) => new Blob([String(index)]));
	const readMasks = vi.fn(async () => Uint8Array.from({length: frameCount * stride}, (_, i) => Math.floor(i / stride)));
	const description: PetClipDescription = {
		kind: 'idle', width: 13, height: 15, fps: 24, frameCount, columns: 3, rows: 2,
		pageCount: pages.length, alignment: { centerX: 6.5, baselineY: 14, scale: 1 },
		readPage, readMasks,
	};
	const prepare = () => prepareClip(description, canvas, controller.signal, onFrame);
	async function step(time: number) {
		await vi.advanceTimersByTimeAsync(0);
		const callback = pending;
		pending = undefined;
		callback?.(time);
		await vi.advanceTimersByTimeAsync(0);
	}
	return { prepare, step, onFrame, ctx, canvas, pages, decode, readPage, readMasks, controller };
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('prepareClip', () => {
	it.each([7, 49, 120])('draws the first frame before start and counts exactly %i cells after entry', async count => {
		const p = setup(count);
		const player = await p.prepare();
		expect(p.onFrame).toHaveBeenCalledExactlyOnceWith(new Uint8Array(25), 0);
		expect(p.canvas).toMatchObject({ width: 13, height: 15 });
		await vi.advanceTimersByTimeAsync(680);
		expect(p.readPage).toHaveBeenCalledTimes(1);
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

	it('drops missed pages and keeps the last frame for one paint on a late callback', async () => {
		const p = setup(120);
		const done = (await p.prepare()).start();
		const end = vi.fn();
		void done.then(end);
		await p.step(2000);
		await p.step(2020);
		await p.step(5100);
		await p.step(5130);
		expect(p.onFrame.mock.calls.map(([, frame]) => frame)).toEqual([0, 48, 119]);
		expect(end).not.toHaveBeenCalled();
		await p.step(5160);
		expect(end).toHaveBeenCalledExactlyOnceWith('ended');
	});

	it('aborts an in-flight preparation and closes the late decoded bitmap', async () => {
		const p = setup();
		let resolve!: (image: typeof p.pages[number]) => void;
		p.decode.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
		const ready = p.prepare();
		await p.step(0);
		p.controller.abort();
		await expect(ready).rejects.toThrow();
		expect(p.readPage.mock.calls[0][1].aborted).toBe(true);
		resolve(p.pages[0]);
		await p.step(300);
		expect(p.pages[0].close).toHaveBeenCalledOnce();
		expect(p.onFrame).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each(['short mask', 'long mask', 'size', 'decode', 'timeout'])('fails once before presentation on %s', async problem => {
		const p = setup();
		if (problem.endsWith('mask')) p.readMasks.mockResolvedValue(new Uint8Array(problem === 'short mask' ? 1224 : 1226));
		if (problem === 'size') p.pages[0].width = 10;
		if (problem === 'decode') p.decode.mockRejectedValueOnce(new Error('decode failed'));
		if (problem === 'timeout') p.decode.mockImplementationOnce(() => new Promise(() => {}));
		const rejection = expect(p.prepare()).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(10_000);
		await rejection;
		expect(p.onFrame).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each(['page', 'timeout', 'abort'])('releases both pages when playback stops due to %s', async problem => {
		const p = setup();
		const player = await p.prepare();
		if (problem === 'page') p.readPage.mockRejectedValueOnce(new Error('missing'));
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
