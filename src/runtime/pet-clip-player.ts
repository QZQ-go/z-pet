import { unzlibSync } from 'fflate';

/** Bundled 24 fps clip. Each WebP page contains six frames in row-major order. */
export interface PetClip {
	id: string;
	width: number;
	height: number;
	pages: readonly string[];
	/** Zlib-compressed, one bit per pixel, most significant bit first. */
	hitUrl: string;
}

export interface PetActivityClip extends PetClip {
  /** Flip to this pose first. Otherwise the clip shares the idle pose. */
  poseSrc?: string;
  /** Flip back to the idle pose from the last frame although the clip starts on it. */
  flipOut?: boolean;
}

const COLUMNS = 3;
const ROWS = 2;
const PAGE_FRAMES = COLUMNS * ROWS;
const FPS = 24;
const LOAD_TIMEOUT_MS = 2_000;

async function readAsset(url: string, signal: AbortSignal): Promise<Response> {
	const response = await fetch(url, { signal });
	if (!response.ok) throw new Error('Clip asset unavailable');
	return response;
}

/** The caller owns the canvas. Cancellation is silent, including during decode. */
export function playPetClip(
	clip: PetClip,
	canvas: HTMLCanvasElement,
	onFrame: (mask: Uint8Array, frame: number) => void,
	onEnd: (reason: 'ended' | 'failed') => void,
): () => void {
	const { width, height } = clip;
	const frameCount = clip.pages.length * PAGE_FRAMES;
	const maskBytes = width * height / 8;
	const duration = frameCount * 1_000 / FPS;
	const ctx = canvas.getContext('2d');
	const controller = new AbortController();
	const pages = new Map<number, ImageBitmap | null>();
	let masks: Uint8Array | undefined;
	let started: number | undefined;
	let shown = -1;
	let animation = 0;
	let timeout = setTimeout(fail, LOAD_TIMEOUT_MS);

	function finish(reason?: 'ended' | 'failed') {
		if (controller.signal.aborted) return;
		controller.abort();
		cancelAnimationFrame(animation);
		clearTimeout(timeout);
		for (const image of pages.values()) image?.close();
		pages.clear();
		masks = undefined;
		if (reason) onEnd(reason);
	}

	function fail() {
		finish('failed');
	}

	function preparePage(index: number) {
		if (pages.has(index) || index >= clip.pages.length) return;
		pages.set(index, null);
		void readAsset(clip.pages[index], controller.signal)
			.then(response => response.blob())
			.then(blob => createImageBitmap(blob))
			.then(image => {
				// createImageBitmap can settle after cancellation or a skipped page.
				if (!pages.has(index)) return image.close();
				if (image.width !== width * COLUMNS || image.height !== height * ROWS) {
					image.close();
					return fail();
				}
				pages.set(index, image);
			})
			.catch(() => { if (pages.has(index)) fail(); });
	}

	function tick(now: number) {
		if (controller.signal.aborted) return;
		const elapsed = now - (started ?? now);
		// Even when a late tick skips to the last frame, let it paint before handoff.
		if (elapsed >= duration && shown === frameCount - 1) return finish('ended');
		const frame = Math.min(frameCount - 1, Math.floor(elapsed * FPS / 1_000));
		const page = Math.floor(frame / PAGE_FRAMES);
		for (const [index, image] of pages) {
			if (index < page) {
				image?.close();
				pages.delete(index);
			}
		}
		preparePage(page);
		preparePage(page + 1);
		const image = pages.get(page);
		if (image && masks && frame !== shown) {
			try {
				if (started === undefined) {
					started = now;
					clearTimeout(timeout);
					timeout = setTimeout(fail, duration + LOAD_TIMEOUT_MS);
					canvas.width = width;
					canvas.height = height;
				}
				if (!ctx) return fail();
				const cell = frame % PAGE_FRAMES;
				ctx.clearRect(0, 0, width, height);
				ctx.drawImage(image, cell % COLUMNS * width, Math.floor(cell / COLUMNS) * height,
					width, height, 0, 0, width, height);
				shown = frame;
				onFrame(masks.subarray(frame * maskBytes, (frame + 1) * maskBytes), frame);
			} catch {
				return fail();
			}
		}
		if (!controller.signal.aborted) animation = requestAnimationFrame(tick);
	}

	async function start() {
		if (!frameCount || !Number.isInteger(maskBytes) || maskBytes <= 0) throw new Error('Invalid clip size');
		preparePage(0);
		const response = await readAsset(clip.hitUrl, controller.signal);
		const bytes = await response.arrayBuffer();
		if (controller.signal.aborted) return;
		// unzlibSync truncates to the supplied buffer. Reserve one extra byte to detect oversized data.
		const expected = frameCount * maskBytes;
		const decoded = unzlibSync(new Uint8Array(bytes), { out: new Uint8Array(expected + 1) });
		if (decoded.length !== expected) return fail();
		masks = decoded;
		animation = requestAnimationFrame(tick);
	}

	void start().catch(fail);
	return () => finish();
}
