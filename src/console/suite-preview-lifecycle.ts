import {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_MOTION_PRESET_LAYERS,
	PET_MOTION_PRESET_LOOP_DURATIONS_MS,
	type PetActionEffectPreset,
} from "../runtime/pet-motion-contract";
import type { PetPerformancePowerMode } from "../runtime/pet-performance-profile";

/** 套组卡片预览舞台；值是该卡片的稳定套组身份。 */
export const SUITE_PREVIEW_STAGE_ATTRIBUTE = "data-suite-preview-stage";
/** 渲染期声明的静息展示参数，controller 激活时才复制成 runtime 播放属性。 */
export const SUITE_PREVIEW_MOTION_PRESETS_ATTRIBUTE =
	"data-suite-preview-motion-presets";
export const SUITE_PREVIEW_MOTION_PLAYBACK_ATTRIBUTE =
	"data-suite-preview-motion-playback";
/** 舞台当前的播放判定结果：默认静止，由 controller 明确启用。 */
export const SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE = "data-suite-preview-motion";

const PLAYING_STATE = "active";
const PAUSED_STATE = "paused";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const PHASE_HASH_MODULUS = 997;

type VisibilityDocument = Pick<
	Document,
	"visibilityState" | "addEventListener" | "removeEventListener"
>;

interface PreviewObserver {
	observe(target: Element): void;
	disconnect(): void;
}

export interface SuitePreviewMotionOptions {
	root: HTMLElement;
	signal: AbortSignal;
	performancePowerMode: PetPerformancePowerMode;
	documentRef?: VisibilityDocument;
}

export interface SuitePreviewMotionController {
	disconnect(): void;
}

interface SuitePreviewStageState {
	stage: HTMLElement;
	suiteId: string;
	presets: readonly PetActionEffectPreset[];
	playbackMode: "loop" | "once";
	imageReady: boolean;
	intersecting: boolean;
	playing: boolean;
	phaseElements: HTMLElement[];
}

function parsePreviewPresets(value: string | null | undefined): PetActionEffectPreset[] {
	return (value ?? "")
		.split(/\s+/u)
		.filter(
			(token): token is PetActionEffectPreset =>
				token in PET_ACTION_EFFECT_PRESET_SEMANTICS,
		);
}

/**
 * 用稳定套组身份派生起始相位；同一套组重复渲染得到同一相位，不同套组自然错开。
 */
export function resolveSuitePreviewPhase(suiteId: string): number {
	let hash = 0x811c9dc5;

	for (let index = 0; index < suiteId.length; index += 1) {
		hash ^= suiteId.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}

	return (hash % PHASE_HASH_MODULUS) / PHASE_HASH_MODULUS;
}

/** 解析每个 preset 实际承载动画的图层；图层归属沿用动作契约，不复制节奏定义。 */
function resolvePresetMotionElement(
	stage: HTMLElement,
	preset: PetActionEffectPreset,
): HTMLElement | null {
	const layer = PET_MOTION_PRESET_LAYERS[preset];

	if (layer === "frame") {
		return stage.querySelector<HTMLElement>(
			`[data-pet-motion-sublayer="${preset}"]`,
		);
	}

	if (layer === "image") {
		return stage.querySelector<HTMLElement>(".pet-image");
	}

	return stage.querySelector<HTMLElement>(`[data-pet-motion-layer="${layer}"]`);
}

/**
 * 每个效果按自己的循环周期取负延迟；同一相位在不同周期上是不同绝对偏移，
 * 既错开整排卡片，也错开同一张卡片里的多个效果。
 */
function applyPreviewPhase(state: SuitePreviewStageState): void {
	if (state.playbackMode !== "loop") {
		return;
	}

	const phase = resolveSuitePreviewPhase(state.suiteId);
	if (phase <= 0) {
		return;
	}

	for (const preset of state.presets) {
		const element = resolvePresetMotionElement(state.stage, preset);
		if (!element || state.phaseElements.includes(element)) {
			continue;
		}

		const offsetMs = Number(
			(phase * PET_MOTION_PRESET_LOOP_DURATIONS_MS[preset]).toFixed(1),
		);
		if (!(offsetMs > 0)) {
			continue;
		}

		element.style.setProperty("animation-delay", `-${offsetMs}ms`);
		state.phaseElements.push(element);
	}
}

function clearPreviewPhase(state: SuitePreviewStageState): void {
	state.phaseElements.forEach((element) => {
		element.style.removeProperty("animation-delay");
	});
	state.phaseElements.length = 0;
}

/**
 * 只切 runtime 播放属性：CSS 既有关键帧和 preset 节奏仍是唯一动画来源，
 * 生成中的静态标记不参与动画，暂停时也不会残留合成层提示。
 */
function activatePreview(state: SuitePreviewStageState): void {
	state.stage.dataset.petEffectPresets = state.presets.join(" ");
	state.stage.dataset.petPlaybackMode = state.playbackMode;
	state.stage.setAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE, PLAYING_STATE);
	applyPreviewPhase(state);
}

function deactivatePreview(state: SuitePreviewStageState): void {
	delete state.stage.dataset.petEffectPresets;
	delete state.stage.dataset.petPlaybackMode;
	state.stage.setAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE, PAUSED_STATE);
	clearPreviewPhase(state);
}

function createPreviewObserver(
	handleEntries: (entries: readonly { target: Element; isIntersecting: boolean }[]) => void,
	scrollRoot: Element | null,
): PreviewObserver | null {
	if (typeof IntersectionObserver !== "function") {
		return null;
	}

	try {
		const observer = new IntersectionObserver(
			(entries) => {
				handleEntries(entries);
			},
			{ root: scrollRoot, threshold: 0 },
		);

		return {
			observe: (target) => observer.observe(target),
			disconnect: () => observer.disconnect(),
		};
	} catch {
		return null;
	}
}

function createStageState(
	stage: HTMLElement,
	requestSync: () => void,
): SuitePreviewStageState | null {
	const suiteId = stage.getAttribute(SUITE_PREVIEW_STAGE_ATTRIBUTE);
	const presets = parsePreviewPresets(
		stage.getAttribute(SUITE_PREVIEW_MOTION_PRESETS_ATTRIBUTE),
	);
	if (!suiteId || presets.length === 0) {
		return null;
	}

	const state: SuitePreviewStageState = {
		stage,
		suiteId,
		presets,
		playbackMode:
			stage.getAttribute(SUITE_PREVIEW_MOTION_PLAYBACK_ATTRIBUTE) === "once"
				? "once"
				: "loop",
		imageReady: false,
		intersecting: false,
		playing: false,
		phaseElements: [],
	};

	// 图片尚未可用时不播放：加载失败保持空态静止，也不阻塞其他套组操作。
	const image = stage.querySelector("img");
	state.imageReady = Boolean(image?.complete && image.naturalWidth > 0);
	if (image && !image.complete) {
		image.addEventListener(
			"load",
			() => {
				state.imageReady = image.naturalWidth > 0;
				requestSync();
			},
			{ once: true },
		);
		image.addEventListener(
			"error",
			() => {
				state.imageReady = false;
				requestSync();
			},
			{ once: true },
		);
	}

	return state;
}

/**
 * 套组卡片静息预览的生命周期：可见即动，离开可见域、切页、窗口隐藏、
 * 省电或系统减少动态效果时回到静态。只管理播放开关，不承载套组切换等交互。
 */
export function mountSuitePreviewMotion({
	root,
	signal,
	performancePowerMode,
	documentRef = typeof document === "undefined" ? undefined : document,
}: SuitePreviewMotionOptions): SuitePreviewMotionController {
	const states: SuitePreviewStageState[] = [];
	let observer: PreviewObserver | null = null;
	let disposed = signal.aborted;
	const motionQuery =
		typeof window !== "undefined" && typeof window.matchMedia === "function"
			? window.matchMedia(REDUCED_MOTION_QUERY)
			: null;

	const sync = (): void => {
		if (disposed) {
			return;
		}

		const globallyPaused =
			performancePowerMode === "low-power" ||
			motionQuery?.matches === true ||
			documentRef?.visibilityState === "hidden";

		states.forEach((state) => {
			const shouldPlay =
				!globallyPaused &&
				state.imageReady &&
				state.intersecting &&
				state.stage.isConnected;

			if (shouldPlay === state.playing) {
				return;
			}

			state.playing = shouldPlay;
			if (shouldPlay) {
				activatePreview(state);
				return;
			}

			deactivatePreview(state);
		});
	};

	const handleMotionPreferenceChange = (): void => {
		sync();
	};

	const disconnect = (): void => {
		if (disposed) {
			return;
		}

		disposed = true;
		observer?.disconnect();
		observer = null;
		documentRef?.removeEventListener("visibilitychange", sync);
		motionQuery?.removeEventListener?.("change", handleMotionPreferenceChange);
		states.forEach((state) => {
			if (state.stage.isConnected) {
				deactivatePreview(state);
			}
		});
		states.length = 0;
	};

	if (disposed) {
		return { disconnect: () => undefined };
	}

	Array.from(
		root.querySelectorAll<HTMLElement>(`[${SUITE_PREVIEW_STAGE_ATTRIBUTE}]`),
	).forEach((stage) => {
		const state = createStageState(stage, sync);
		if (state) {
			states.push(state);
		}
	});

	if (states.length === 0) {
		return { disconnect: () => undefined };
	}

	signal.addEventListener("abort", disconnect, { once: true });
	documentRef?.addEventListener("visibilitychange", sync);
	motionQuery?.addEventListener?.("change", handleMotionPreferenceChange);

	// 观察能力缺失时保留静态预览，其他套组操作照常可用。
	observer = createPreviewObserver((entries) => {
		entries.forEach((entry) => {
			const state = states.find((candidate) => candidate.stage === entry.target);
			if (state) {
				state.intersecting = entry.isIntersecting;
			}
		});
		sync();
	}, root.querySelector("[data-console-main-scroll]"));

	states.forEach((state) => {
		state.stage.setAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE, PAUSED_STATE);
	});

	if (!observer) {
		return { disconnect };
	}

	states.forEach((state) => observer?.observe(state.stage));
	sync();

	return { disconnect };
}
