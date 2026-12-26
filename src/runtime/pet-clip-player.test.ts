import { zlibSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { playPetClip, type PetClip } from './pet-clip-player';

const clip: PetClip = {
	id: 'test', width: 4, height: 2,
	pages: Array.from({ length: 20 }, (_, index) => String(index)),
	hitUrl: 'mask',
};

function setup(maskLength = 120) {
	vi.useFakeTimers();
	let pending: FrameRequestCallback | undefined;
	vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
		pending = callback;
		return 1;
	});
	vi.stubGlobal('cancelAnimationFrame', () => { pending = undefined; });
	const masks = zlibSync(Uint8Array.from({ length: maskLength }, (_, i) => i));
	const fetch = vi.fn(async (url: string, _options: RequestInit) => ({
		ok: true, arrayBuffer: async () => masks, blob: async () => Number(url),
	}));
	vi.stubGlobal('fetch', fetch);
	const images = clip.pages.map(() => ({ width: 12, height: 4, close: vi.fn() }));
	const decode = vi.fn(async (index: number) => images[index]);
	vi.stubGlobal('createImageBitmap', decode);
	const ctx = { clearRect: vi.fn(), drawImage: vi.fn() };
	const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
	const onFrame = vi.fn<(mask: Uint8Array, frame: number) => void>();
	const onEnd = vi.fn();
	const play = () => playPetClip(clip, canvas, onFrame, onEnd);
	async function step(time: number) {
		await vi.advanceTimersByTimeAsync(0);
		const callback = pending;
		pending = undefined;
		callback?.(time);
		await vi.advanceTimersByTimeAsync(0);
	}
	return { play, step, onFrame, onEnd, ctx, canvas, images, decode, fetch };
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('playPetClip', () => {
	it('presents all 120 frames with their own masks, rolling one page ahead and ending once', async () => {
		const p = setup();
		const cancel = p.play();
		for (let i = 0; i < 120; i++) {
			const now = 10_000 + Math.ceil(i * 1000 / 24);
			await p.step(now);
			await p.step(now + 10);
			const page = Math.floor(i / 6);
			expect(p.decode).toHaveBeenCalledTimes(Math.min(page + 2, 20));
			if (page) expect(p.images[page - 1].close).toHaveBeenCalledOnce();
			expect(p.ctx.drawImage).toHaveBeenLastCalledWith(p.images[page],
				i % 3 * 4, Math.floor(i % 6 / 3) * 2, 4, 2, 0, 0, 4, 2);
			expect(p.onFrame).toHaveBeenLastCalledWith(Uint8Array.of(i), i);
		}
		expect(p.canvas).toMatchObject({ width: 4, height: 2 });
		expect(p.ctx.clearRect).toHaveBeenCalledTimes(120);
		expect(p.onEnd).not.toHaveBeenCalled();
		await p.step(15_000);
		cancel();
		expect(p.onEnd).toHaveBeenCalledExactlyOnceWith('ended');
		for (const image of p.images) expect(image.close).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('skips missed pages using elapsed time and presents the final frame before handoff', async () => {
		const p = setup();
		p.play();
		await p.step(100);
		await p.step(2_100);
		await p.step(2_120);
		await p.step(5_200);
		await p.step(5_230);
		expect(p.onFrame.mock.calls.map(([, frame]) => frame)).toEqual([0, 48, 119]);
		expect(p.onEnd).not.toHaveBeenCalled();
		await p.step(5_260);
		expect(p.onEnd).toHaveBeenCalledExactlyOnceWith('ended');
	});

	it('aborts in-flight requests and releases a late decode without publishing it', async () => {
		const p = setup();
		let resolve!: (image: typeof p.images[number]) => void;
		p.decode.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
		const cancel = p.play();
		await p.step(0);
		cancel();
		expect(p.fetch.mock.calls.every(([, options]) => options.signal?.aborted)).toBe(true);
		resolve(p.images[0]);
		await p.step(300);
		expect(p.images[0].close).toHaveBeenCalledOnce();
		expect(p.onFrame).not.toHaveBeenCalled();
		expect(p.onEnd).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each(['short mask', 'long mask', 'size', 'decode', 'timeout'])('fails once on %s errors', async problem => {
		const p = setup(problem === 'short mask' ? 119 : problem === 'long mask' ? 121 : 120);
		if (problem === 'size') p.images[0].width = 10;
		if (problem === 'decode') p.decode.mockRejectedValueOnce(new Error('decode failed'));
		if (problem === 'timeout') p.decode.mockImplementationOnce(() => new Promise(() => {}));
		p.play();
		await p.step(0);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(p.onEnd).toHaveBeenCalledExactlyOnceWith('failed');
		expect(p.onFrame).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});
});
