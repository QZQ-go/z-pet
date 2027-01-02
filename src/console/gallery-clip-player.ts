import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { createPetClipReaders } from "../asset-store/pet-clip-assets";
import { prepareClip, type PreparedPetClip } from "../runtime/pet-clip-player";
import type { PetSuiteClip } from "../suite/pet-suite-model";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

/** Inspect the clip itself, including disabled bindings and clips whose idle pose has changed. */
export function mountGalleryClipPlayer(
	host: HTMLElement,
	clip: PetSuiteClip,
	registry: InstalledAssetRegistry,
	signal: AbortSignal,
	autoplay = true,
): void {
	if (signal.aborted) return;
	host.innerHTML = `
		<div class="pet-gallery-clip-player">
			<div class="pet-gallery-clip-player__stage">
				<canvas data-gallery-clip-canvas role="img" aria-label="短片画面"></canvas>
				<span data-gallery-clip-status role="status"></span>
			</div>
			<div class="pet-gallery-clip-player__controls" role="group" aria-label="短片播放控制">
				<div class="pet-gallery-clip-player__readout">
					<span data-gallery-clip-position></span>
					<span data-gallery-clip-time></span>
				</div>
				<input type="range" data-gallery-clip-seek aria-label="播放进度" min="1" step="1" value="1">
				<div class="pet-gallery-clip-player__actions">
					<button type="button" class="${ui.buttonGhostCompact}" data-gallery-clip-previous-frame>上一帧</button>
					<button type="button" class="${ui.buttonPrimary} pet-ui-button--compact" data-gallery-clip-play></button>
					<button type="button" class="${ui.buttonGhostCompact}" data-gallery-clip-next-frame>下一帧</button>
				</div>
			</div>
		</div>`;
	const canvas = host.querySelector<HTMLCanvasElement>("[data-gallery-clip-canvas]")!;
	const status = host.querySelector<HTMLElement>("[data-gallery-clip-status]")!;
	const position = host.querySelector<HTMLElement>("[data-gallery-clip-position]")!;
	const time = host.querySelector<HTMLElement>("[data-gallery-clip-time]")!;
	const range = host.querySelector<HTMLInputElement>("[data-gallery-clip-seek]")!;
	const play = host.querySelector<HTMLButtonElement>("[data-gallery-clip-play]")!;
	const previous = host.querySelector<HTMLButtonElement>("[data-gallery-clip-previous-frame]")!;
	const next = host.querySelector<HTMLButtonElement>("[data-gallery-clip-next-frame]")!;
	const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
	const { fps, frameCount } = clip;
	range.max = String(frameCount);
	let mode: "playing" | "paused" | "ended" | "failed" =
		autoplay && !reducedMotion?.matches && !document.hidden ? "playing" : "paused";
	let player: PreparedPetClip | undefined;
	let frame = 0;

	// The runtime floors integer milliseconds to a frame. Round up to land inside the target cell.
	const frameTime = (index: number) => Math.ceil(index * 1_000 / fps);

	function playLabel() {
		if (mode === "failed") return "重试";
		if (mode === "playing") return "暂停";
		if (mode === "ended" || (frameCount > 1 && frame === frameCount - 1)) return "重播";
		return "播放";
	}

	function syncControls() {
		const last = frame === frameCount - 1;
		const current = ((mode === "ended" ? frameCount : frame) / fps).toFixed(2);
		const failed = mode === "failed";
		position.textContent = `${frame + 1} / ${frameCount} 帧`;
		time.textContent = `${current} / ${(frameCount / fps).toFixed(2)} 秒`;
		range.valueAsNumber = frame + 1;
		range.setAttribute("aria-valuetext", `第 ${frame + 1} 帧，共 ${frameCount} 帧，${current} 秒`);
		const label = playLabel();
		if (play.textContent !== label) play.textContent = label;
		const focused = document.activeElement;
		previous.disabled = failed || frame === 0;
		next.disabled = failed || last;
		range.disabled = failed || frameCount === 1;
		if ((focused === previous || focused === next || focused === range) && focused.matches(":disabled")) {
			(range.disabled ? play : range).focus({ preventScroll: true });
		}
	}

	function fail(message: string) {
		mode = "failed";
		status.textContent = message;
		syncControls();
	}

	async function start() {
		const readers = createPetClipReaders(clip, registry);
		if (!readers) return fail("短片资源缺失，请检查套组。");
		const initialFrame = frame;
		status.textContent = "正在加载短片…";
		try {
			player = await prepareClip({ ...clip, ...readers, pageCount: clip.pages.length }, canvas, signal,
				(_mask, index) => {
					// Preparation paints its first frame before returning. Keep any newer scrub request.
					if (!player) return;
					frame = index;
					syncControls();
				}, frameTime(initialFrame));
			if (signal.aborted) return;
			status.textContent = "";
			const done = player.start();
			if (frame !== initialFrame) {
				player.seek(frameTime(frame));
				if (mode === "playing") player.resume();
			}
			if (mode === "paused") player.pause();
			const outcome = await done;
			player = undefined;
			if (signal.aborted || outcome === "cancelled") return;
			if (outcome === "failed") return fail("无法播放短片，请重试。");
			mode = "ended";
			syncControls();
		} catch {
			if (!signal.aborted) fail("无法读取短片，请重试。");
		}
	}

	function seek(index: number) {
		// An ended player released its pages. Reopen at the requested frame without playing.
		const reopen = mode === "ended";
		mode = "paused";
		frame = index;
		syncControls();
		if (reopen) void start();
		else player?.seek(frameTime(index));
	}

	function pause() {
		if (mode !== "playing") return;
		mode = "paused";
		player?.pause();
		syncControls();
	}

	play.addEventListener("click", () => {
		if (mode === "playing") return pause();
		if (mode === "paused") {
			if (frame === frameCount - 1) seek(0);
			mode = "playing";
			player?.resume();
		} else {
			mode = "playing";
			frame = 0;
			void start();
		}
		syncControls();
	}, { signal });
	previous.addEventListener("click", () => seek(frame - 1), { signal });
	next.addEventListener("click", () => seek(frame + 1), { signal });
	range.addEventListener("input", () => seek(range.valueAsNumber - 1), { signal });
	document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); }, { signal });
	reducedMotion?.addEventListener?.("change", () => { if (reducedMotion.matches) pause(); }, { signal });
	syncControls();
	void start();
}
