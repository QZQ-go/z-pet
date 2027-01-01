import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import { createPetClipReaders } from '../asset-store/pet-clip-assets';
import { loadPetImageForCanvas, loadPetVisualGeometry } from '../asset-store/pet-geometry';
import { prepareClip, type PreparedPetClip } from '../runtime/pet-clip-player';
import { createSystemSuiteClips } from '../suite/pet-system-suite-clips';

export const scenes = {
	ice: '吃冰棍', phone: '玩手机', butterfly: '扑蝴蝶',
	sleep: '打瞌睡', stretch: '伸懒腰', look: '左右张望',
	idle: '静息立绘', 'feedback-head-pat': '摸头立绘',
};

// Use the exact still and the same foot baseline as the bundled animation pages.
async function drawStill(canvas: HTMLCanvasElement, src: string, signal: AbortSignal) {
	const [image, geometry] = await Promise.all([loadPetImageForCanvas(src), loadPetVisualGeometry(src, 96)]);
	signal.throwIfAborted();
	const ctx = canvas.getContext('2d');
	if (!geometry || !ctx) throw new Error('Still unavailable');
	const { bounds } = geometry;
	const height = 572 / (bounds.bottom - bounds.top);
	const width = height * image.naturalWidth / image.naturalHeight;
	ctx.globalCompositeOperation = 'copy';
	ctx.drawImage(image, 229.5 - width * (bounds.left + bounds.right) / 2, 592 - height * bounds.bottom, width, height);
	const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
	return (index: number) => pixels[index * 4 + 3] >= 128;
}

/** The clip owns the pixels and the clock. A touch only transforms the canvas. */
export function mountBounceScene(root: HTMLElement, canvas: HTMLCanvasElement, reset: () => void) {
	const select = root.querySelector('select')!;
	const pause = root.querySelector<HTMLButtonElement>('[data-pause]')!;
	const replay = root.querySelector<HTMLButtonElement>('[data-replay]')!;
	const seek = root.querySelector<HTMLInputElement>('[data-seek]')!;
	const time = root.querySelector<HTMLElement>('[data-time]')!;
	const message = root.querySelector<HTMLElement>('[data-message]')!;
	const clips = createSystemSuiteClips();
	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
	let session = new AbortController();
	let player: PreparedPetClip | undefined;
	let paused = reduced.matches;
	let hit: ((index: number) => boolean) | undefined;

	function syncPlayback() {
		pause.textContent = paused ? '播放' : '暂停';
		if (paused || document.hidden) player?.pause();
		else player?.resume();
	}

	async function load() {
		session.abort();
		session = new AbortController();
		const { signal } = session;
		const id = select.value as keyof typeof scenes;
		const still = id === 'idle' || id === 'feedback-head-pat';
		reset();
		hit = player = undefined;
		pause.disabled = seek.disabled = true;
		seek.value = '0';
		time.textContent = still ? '静图' : '';
		message.textContent = '准备画面…';
		canvas.style.visibility = 'hidden';
		try {
			if (still) {
				hit = await drawStill(canvas, DEFAULT_BUNDLED_PET_ASSET_SOURCES[id], signal);
				message.textContent = '';
				canvas.style.visibility = '';
				return;
			}
			const clip = clips[id];
			const readers = createPetClipReaders(clip);
			if (!readers) throw new Error('Clip unavailable');
			const duration = clip.frameCount * 1000 / clip.fps;
			seek.max = String(duration - 1);
			function progress(ms: number) {
				seek.value = String(ms);
				time.textContent = `${(ms / 1000).toFixed(1)} / ${duration / 1000} s`;
			}
			do {
				const next = await prepareClip({ ...clip, ...readers, pageCount: clip.pages.length }, canvas, signal, mask => {
					hit = index => (mask[index >> 3] & (0x80 >> (index % 8))) !== 0;
				});
				if (signal.aborted) return;
				player = next;
				message.textContent = '';
				canvas.style.visibility = '';
				pause.disabled = seek.disabled = false;
				progress(0);
				const done = player.start(progress);
				syncPlayback();
				if (await done === 'failed') throw new Error('Clip playback failed');
			} while (!signal.aborted);
		} catch {
			if (signal.aborted) return;
			hit = player = undefined;
			pause.disabled = seek.disabled = true;
			message.textContent = '画面加载失败，请点重播重试';
		}
	}

	select.onchange = () => void load();
	replay.onclick = () => { paused = false; void load(); };
	pause.onclick = () => { paused = !paused; syncPlayback(); };
	seek.oninput = () => {
		paused = true;
		syncPlayback();
		player?.seek(seek.valueAsNumber);
	};
	function reduceMotion() {
		if (reduced.matches) {
			paused = true;
			reset();
			syncPlayback();
		}
	}
	reduced.addEventListener('change', reduceMotion);
	document.addEventListener('visibilitychange', syncPlayback);
	void load();
	return {
		hit(x: number, y: number) {
			if (x < 0 || x >= 1 || y < 0 || y >= 1) return false;
			return !!hit?.(Math.floor(y * canvas.height) * canvas.width + Math.floor(x * canvas.width));
		},
		destroy() {
			session.abort();
			reduced.removeEventListener('change', reduceMotion);
			document.removeEventListener('visibilitychange', syncPlayback);
		},
	};
}
