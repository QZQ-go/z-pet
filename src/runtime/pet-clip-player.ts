import type { PetClipDescription } from './pet-runtime-contract';

const LOAD_TIMEOUT_MS = 2_000;

export interface PreparedPetClip {
	/** Single-use clock. The painted first frame can wait for a flip indefinitely. */
	start(): Promise<'ended' | 'failed' | 'cancelled'>;
}

/** Decode only the current and next page. The canvas outlives the bitmaps so the
 * outgoing face can retain the last painted frame through its return flip. */
export async function prepareClip(
	clip: PetClipDescription,
	canvas: HTMLCanvasElement,
	signal: AbortSignal,
	onFrame: (mask: Uint8Array, frame: number) => void,
): Promise<PreparedPetClip> {
	signal.throwIfAborted();
	const { width, height, columns, rows, fps, frameCount, pageCount } = clip;
	const cells = columns * rows;
	const stride = Math.ceil(width * height / 8);
	if (![width, height, frameCount].every(value => Number.isSafeInteger(value) && value > 0)
		|| columns !== 3 || rows !== 2 || fps !== 24 || pageCount !== Math.ceil(frameCount / cells)
		|| !Number.isSafeInteger(stride * frameCount)) throw new Error('Invalid clip geometry');
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Missing clip canvas context');
	const duration = frameCount * 1_000 / fps;
	const controller = new AbortController();
	const pages = new Map<number, ImageBitmap | null>();
	let masks: Uint8Array | undefined;
	let animation = 0;
	let shown = -1;
	let started: number | undefined;
	let resolveEnd!: (reason: 'ended' | 'failed' | 'cancelled') => void;
	const done = new Promise<'ended' | 'failed' | 'cancelled'>(resolve => { resolveEnd = resolve; });
	let timeout = setTimeout(fail, LOAD_TIMEOUT_MS);
	signal.addEventListener('abort', cancel, { once: true });

	function finish(reason: 'ended' | 'failed' | 'cancelled') {
		if (controller.signal.aborted) return;
		signal.removeEventListener('abort', cancel);
		controller.abort();
		clearTimeout(timeout);
		if (animation) cancelAnimationFrame(animation);
		for (const image of pages.values()) image?.close();
		pages.clear();
		masks = undefined;
		resolveEnd(reason);
	}
	function fail() { finish('failed'); }
	function cancel() { finish('cancelled'); }

	async function load(index: number) {
		if (pages.has(index) || index >= pageCount) return;
		pages.set(index, null);
		try {
			const blob = await clip.readPage(index, controller.signal);
			if (!pages.has(index)) return;
			const image = await createImageBitmap(blob);
			if (!pages.has(index)) return image.close();
			if (image.width !== width * columns || image.height !== height * rows) {
				image.close();
				return fail();
			}
			pages.set(index, image);
		} catch {
			// A skipped page no longer owns the timeline.
			if (pages.has(index)) fail();
		}
	}

	function paint(frame: number) {
		const image = pages.get(Math.floor(frame / cells));
		if (!image || !masks || !ctx || shown === frame) return;
		const cell = frame % cells;
		// Replace translucent pixels in one operation. A failed draw leaves the
		// previous frame intact for handoff, unlike clearRect + drawImage.
		ctx.drawImage(image, cell % columns * width, Math.floor(cell / columns) * height,
			width, height, 0, 0, width, height);
		shown = frame;
		onFrame(masks.subarray(frame * stride, (frame + 1) * stride), frame);
	}

	function tick(now: number) {
		if (controller.signal.aborted || started === undefined) return;
		const elapsed = Math.max(0, now - started);
		// Always leave the last frame on screen for at least one paint.
		if (elapsed >= duration && shown === frameCount - 1) return finish('ended');
		const frame = Math.min(frameCount - 1, Math.floor(elapsed * fps / 1_000));
		const page = Math.floor(frame / cells);
		for (const [index, image] of pages) {
			if (index >= page) continue;
			image?.close();
			pages.delete(index);
		}
		void load(page);
		void load(page + 1);
		try {
			paint(frame);
			if (!controller.signal.aborted) animation = requestAnimationFrame(tick);
		} catch { fail(); }
	}

	try {
		// Race the clock against uninterruptible bitmap decode as well as I/O.
		const ready = await Promise.race([
			Promise.all([load(0), clip.readMasks(controller.signal)]),
			done.then(() => undefined),
		]);
		controller.signal.throwIfAborted();
		if (!ready || ready[1].byteLength !== stride * frameCount) throw new Error('Invalid clip mask size');
		masks = ready[1];
		canvas.width = width;
		canvas.height = height;
		ctx.globalCompositeOperation = 'copy';
		paint(0);
		controller.signal.throwIfAborted();
		clearTimeout(timeout);
	} catch (error) {
		fail();
		throw error;
	}

	return {
		start() {
			if (started !== undefined || controller.signal.aborted) return done;
			started = performance.now();
			timeout = setTimeout(fail, duration + LOAD_TIMEOUT_MS);
			void load(1);
			animation = requestAnimationFrame(tick);
			return done;
		},
	};
}
