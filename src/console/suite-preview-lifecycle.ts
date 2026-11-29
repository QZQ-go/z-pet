import {
	createPetIdleAnimationDriver,
	type PetIdleAnimationDriver,
} from "../runtime/pet-idle-animation-driver";
import type {
	PetIdleAnimationPolicy,
	PetPerformancePowerMode,
} from "../runtime/pet-performance-profile";
import { normalizePetIdleMotionStyle, resolvePetIdleAnimationPolicy } from "../runtime/pet-idle-motion-style";
import type { PetAssetGeometrySnapshot } from "../asset-store/pet-asset-geometry";
import type { PetImageSize, PetVisualGeometry } from "../asset-store/pet-geometry";
import { resolveSuitePreviewImageRect } from "./suite-preview-projection";

/** 套组卡片预览舞台；值是该卡片的稳定套组身份。 */
export const SUITE_PREVIEW_STAGE_ATTRIBUTE = "data-suite-preview-stage";
/** 舞台当前的播放判定结果：默认静止，由 controller 明确启用。 */
export const SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE = "data-suite-preview-motion";
export const SUITE_PREVIEW_MOTION_STYLE_ATTRIBUTE = "data-suite-preview-motion-style";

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
	idleAnimationPolicy: PetIdleAnimationPolicy;
	documentRef?: VisibilityDocument;
	resolveGeometry?: (src: string, imageSize: PetImageSize) => Promise<PetAssetGeometrySnapshot>;
}

export interface SuitePreviewMotionController {
	disconnect(): void;
}

interface SuitePreviewStageState {
	stage: HTMLElement;
	image: HTMLImageElement | null;
	driver: PetIdleAnimationDriver;
	idlePolicy: PetIdleAnimationPolicy;
	imageReady: boolean;
	geometryRequested: boolean;
	geometry: PetVisualGeometry | null;
	intersecting: boolean;
	playing: boolean;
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

function activatePreview(state: SuitePreviewStageState): void {
	state.driver.setRenderingActive(true);
	state.driver.attach();
	state.stage.setAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE, PLAYING_STATE);
}

function deactivatePreview(state: SuitePreviewStageState): void {
	state.driver.setRenderingActive(false);
	state.stage.setAttribute(SUITE_PREVIEW_MOTION_STATE_ATTRIBUTE, PAUSED_STATE);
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
	idleAnimationPolicy: PetIdleAnimationPolicy,
	signal: AbortSignal,
): SuitePreviewStageState | null {
	const suiteId = stage.getAttribute(SUITE_PREVIEW_STAGE_ATTRIBUTE);
	if (!suiteId) {
		return null;
	}
	const idlePolicy = resolvePetIdleAnimationPolicy(
		idleAnimationPolicy,
		normalizePetIdleMotionStyle(stage.getAttribute(SUITE_PREVIEW_MOTION_STYLE_ATTRIBUTE)),
	);
	const driver = createPetIdleAnimationDriver({
		stage,
		policy: idlePolicy,
		phaseOffset: resolveSuitePreviewPhase(suiteId),
	});
	driver.sync({ mode: "idle", appliedAction: null });

	const state: SuitePreviewStageState = {
		stage,
		image: stage.querySelector("img"),
		driver,
		idlePolicy,
		imageReady: false,
		geometryRequested: false,
		geometry: null,
		intersecting: false,
		playing: false,
	};

	// 图片尚未可用时不播放：加载失败保持空态静止，也不阻塞其他套组操作。
	const { image } = state;
	state.imageReady = Boolean(image?.complete && image.naturalWidth > 0);
	if (image && !image.complete) {
		image.addEventListener(
			"load",
			() => {
				state.imageReady = image.naturalWidth > 0;
				requestSync();
			},
			{ once: true, signal },
		);
		image.addEventListener(
			"error",
			() => {
				state.imageReady = false;
				requestSync();
			},
			{ once: true, signal },
		);
	}

	return state;
}

/**
 * 套组卡片静息预览的生命周期：可见即动，离开可见域、切页、窗口隐藏、
 * 省电或系统减少动态效果时回到静态。复用主桌宠基础 idle driver，不承载
 * 套组切换等交互。
 */
export function mountSuitePreviewMotion({
	root,
	signal,
	performancePowerMode,
	idleAnimationPolicy,
	documentRef = typeof document === "undefined" ? undefined : document,
	resolveGeometry,
}: SuitePreviewMotionOptions): SuitePreviewMotionController {
	const states: SuitePreviewStageState[] = [];
	let observer: PreviewObserver | null = null;
	let resizeObserver: ResizeObserver | null = null;
	let disposed = signal.aborted;
	const motionQuery =
		typeof window !== "undefined" && typeof window.matchMedia === "function"
			? window.matchMedia(REDUCED_MOTION_QUERY)
			: null;

	function applyProjection({ stage, image, geometry, idlePolicy }: SuitePreviewStageState): void {
		if (disposed || !stage.isConnected || !image || !geometry) {
			return;
		}
		const rect = resolveSuitePreviewImageRect(
			// Layout dimensions stay in logical pixels even during idle motion.
			{ width: stage.clientWidth, height: stage.clientHeight },
			geometry,
			idlePolicy,
		);
		if (rect) {
			image.style.setProperty("--pet-suite-preview-x", `${rect.left}px`);
			image.style.setProperty("--pet-suite-preview-y", `${rect.top}px`);
			image.style.setProperty("--pet-suite-preview-width", `${rect.width}px`);
			image.style.setProperty("--pet-suite-preview-height", `${rect.height}px`);
		}
	}

	function requestGeometry(state: SuitePreviewStageState): void {
		const { stage, image } = state;
		const imageSrc = image?.getAttribute("src");
		if (!resolveGeometry || !image || !imageSrc || !state.imageReady || state.geometryRequested) {
			return;
		}
		state.geometryRequested = true;
		void resolveGeometry(imageSrc, { width: image.naturalWidth, height: image.naturalHeight })
			.then((snapshot) => {
				if (
					disposed || !stage.isConnected || image.getAttribute("src") !== imageSrc
					|| snapshot.status !== "ready" || snapshot.imageUrl !== imageSrc
				) {
					return;
				}
				state.geometry = snapshot.geometry;
				applyProjection(state);
				resizeObserver?.observe(stage);
			})
			.catch(() => {
				// Keep the original contained preview if geometry can't be measured.
			});
	}

	const sync = (): void => {
		if (disposed) {
			return;
		}

		const globallyPaused =
			performancePowerMode === "low-power" ||
			motionQuery?.matches === true ||
			documentRef?.visibilityState === "hidden";

		states.forEach((state) => {
			if (state.intersecting || !observer) {
				requestGeometry(state);
			}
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
		resizeObserver?.disconnect();
		resizeObserver = null;
		documentRef?.removeEventListener("visibilitychange", sync);
		motionQuery?.removeEventListener?.("change", handleMotionPreferenceChange);
		states.forEach((state) => {
			if (state.stage.isConnected) {
				deactivatePreview(state);
			}
			state.driver.detach();
		});
		states.length = 0;
	};

	if (disposed) {
		return { disconnect: () => undefined };
	}

	Array.from(
		root.querySelectorAll<HTMLElement>(`[${SUITE_PREVIEW_STAGE_ATTRIBUTE}]`),
	).forEach((stage) => {
		const state = createStageState(stage, sync, idleAnimationPolicy, signal);
		if (state) {
			states.push(state);
		}
	});

	if (states.length === 0) {
		return { disconnect: () => undefined };
	}

	if (resolveGeometry && typeof ResizeObserver === "function") {
		resizeObserver = new ResizeObserver((entries) => {
			entries.forEach(({ target }) => {
				const state = states.find(({ stage }) => stage === target);
				if (state) applyProjection(state);
			});
		});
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

	states.forEach((state) => observer?.observe(state.stage));
	sync();

	return { disconnect };
}
