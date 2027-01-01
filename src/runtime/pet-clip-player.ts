import type { DecodedPetClipPage, PetClipDescription } from './pet-runtime-contract';

const LOAD_TIMEOUT_MS = 2_000;

export interface PreparedPetClip {
	/** Exact time painted while the face is still hidden, including a cue trial. */
	readonly startAtMs: number;
	/** Single-use clock. The painted first frame can wait for a flip indefinitely. */
	start(onProgress?: (atMs: number) => void): Promise<'ended' | 'failed' | 'cancelled'>;
	/** Used by the isolated authoring session only. Seek holds the requested frame. */
	seek(atMs: number): void;
	pause(): void;
	resume(): void;
}

/** Decode only the current and next page. The canvas outlives the bitmaps so the
 * outgoing face can retain the last painted frame through its return flip. */
export async function prepareClip(
	clip: PetClipDescription,
	canvas: HTMLCanvasElement,
	signal: AbortSignal,
	onFrame: (mask: Uint8Array, frame: number) => void,
	startAtMs = 0,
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
	const lastMs = Math.ceil(duration) - 1;
	const clampTime = (ms: number) => Math.min(lastMs, Math.max(0, Math.floor(ms)));
	const firstMs = Number.isFinite(startAtMs) ? clampTime(startAtMs) : 0;
	const firstFrame = Math.floor(firstMs * fps / 1_000);
	const firstPage = Math.floor(firstFrame / cells);
	const controller = new AbortController();
	const pages = new Map<number, { controller: AbortController; decoded?: DecodedPetClipPage }>();
	let animation = 0;
	let shown = -1;
	let shownAtMs = 0;
	let seekMs: number | undefined;
	let paused = false;
	let started: number | undefined;
	let onProgress: ((atMs: number) => void) | undefined;
	let resolveEnd!: (reason: 'ended' | 'failed' | 'cancelled') => void;
	const done = new Promise<'ended' | 'failed' | 'cancelled'>(resolve => { resolveEnd = resolve; });
	let timeout = setTimeout(fail, LOAD_TIMEOUT_MS);
	signal.addEventListener('abort', cancel, { once: true });

	function release(index: number) {
		const page = pages.get(index);
		pages.delete(index);
		page?.controller.abort();
		page?.decoded?.image.close();
	}

	function finish(reason: 'ended' | 'failed' | 'cancelled') {
		if (controller.signal.aborted) return;
		signal.removeEventListener('abort', cancel);
		controller.abort();
		clearTimeout(timeout);
		if (animation) cancelAnimationFrame(animation);
		for (const index of pages.keys()) release(index);
		resolveEnd(reason);
	}
	function fail() { finish('failed'); }
	function cancel() { finish('cancelled'); }

	async function load(index: number) {
		if (pages.has(index) || index >= pageCount) return;
		const pageController = new AbortController();
		pages.set(index, { controller: pageController });
		try {
			const decoded = await clip.decodePage(index, pageController.signal);
			if (pageController.signal.aborted) return decoded.image.close();
			pages.set(index, { controller: pageController, decoded });
			const valid = Math.min(cells, frameCount - index * cells);
			if (decoded.image.width !== width * columns || decoded.image.height !== height * rows
				|| decoded.masks.byteLength !== valid * stride) fail();
		} catch {
			// A skipped page no longer owns the timeline.
			if (!pageController.signal.aborted) fail();
		}
	}

	function paint(frame: number, targetMs?: number) {
		const page = pages.get(Math.floor(frame / cells))?.decoded;
		if (!page || !ctx || (shown === frame && targetMs === undefined)) return;
		if (shown !== frame) {
			const cell = frame % cells;
			// A failed draw leaves the previous frame intact for handoff.
			ctx.drawImage(page.image, cell % columns * width, Math.floor(cell / columns) * height,
				width, height, 0, 0, width, height);
			shown = frame;
			onFrame(page.masks.subarray(cell * stride, (cell + 1) * stride), frame);
		}
		// All valid times in the final cell belong to the last visible frame.
		// Round up to the first integer time that seeks back to this frame.
		// A deliberate seek can also land within a cell already on screen.
		shownAtMs = targetMs ?? (frame === frameCount - 1 ? lastMs : Math.ceil(frame * 1_000 / fps));
		onProgress?.(shownAtMs);
	}

	function requestTick() {
		if (!animation && !controller.signal.aborted) animation = requestAnimationFrame(tick);
	}

	function restartClock(atMs: number) {
		started = performance.now() - atMs;
		clearTimeout(timeout);
		timeout = setTimeout(fail, duration - atMs + LOAD_TIMEOUT_MS);
		requestTick();
	}

	function tick(now: number) {
		animation = 0;
		if (controller.signal.aborted || started === undefined) return;
		const target = seekMs;
		// The animation timestamp can precede the clock sample taken on entry.
		// Only a deliberate scrub may go back before the last painted position.
		const elapsed = target ?? Math.max(shownAtMs, now - started);
		// A one-frame clip was painted before start. A seek can also have
		// stopped inside the last cell. Report its remaining cues once, only
		// after the face is visible, and allow a paint before returning idle.
		if (target === undefined && shown === frameCount - 1) {
			if (shownAtMs < lastMs) {
				paint(shown, lastMs);
				return requestTick();
			}
			if (elapsed >= duration) return finish('ended');
		}
		const frame = Math.min(frameCount - 1, Math.floor(elapsed * fps / 1_000));
		const page = Math.floor(frame / cells);
		for (const index of pages.keys()) if (index < page || index > page + 1) release(index);
		void load(page);
		if (!paused) void load(page + 1);
		try {
			if (target !== undefined && pages.get(page)?.decoded) {
				seekMs = undefined;
				clearTimeout(timeout);
				if (!paused) restartClock(target);
			}
			paint(frame, target);
			if (!paused || seekMs !== undefined) requestTick();
		} catch { fail(); }
	}

	try {
		// Race the clock against uninterruptible bitmap decode as well as I/O.
		await Promise.race([load(firstPage), done]);
		controller.signal.throwIfAborted();
		canvas.width = width;
		canvas.height = height;
		ctx.globalCompositeOperation = 'copy';
		paint(firstFrame, firstMs);
		controller.signal.throwIfAborted();
		clearTimeout(timeout);
	} catch (error) {
		fail();
		throw error;
	}

	return {
		startAtMs: firstMs,
		start(progress) {
			if (started !== undefined || controller.signal.aborted) return done;
			onProgress = progress;
			restartClock(firstMs);
			void load(firstPage + 1);
			return done;
		},
		seek(atMs) {
			if (started === undefined || controller.signal.aborted || !Number.isFinite(atMs)) return;
			paused = true;
			seekMs = clampTime(atMs);
			clearTimeout(timeout);
			timeout = setTimeout(fail, LOAD_TIMEOUT_MS);
			requestTick();
		},
		pause() {
			if (started === undefined || controller.signal.aborted || paused) return;
			paused = true;
			if (seekMs !== undefined) return;
			clearTimeout(timeout);
			if (animation) cancelAnimationFrame(animation);
			animation = 0;
		},
		resume() {
			if (controller.signal.aborted || !paused) return;
			paused = false;
			// When a seek is decoding, restart from its first successful paint.
			if (seekMs === undefined) restartClock(Math.max(shownAtMs, shown * 1_000 / fps));
		},
	};
}
