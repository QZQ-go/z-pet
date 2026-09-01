import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import { isWindowsTauriRuntime } from "../pet-app/runtime-environment";
import {
	DEFAULT_PET_IDLE_ANIMATION_POLICY,
	type PetIdleAnimationPolicy,
} from "../runtime/pet-performance-profile";
import { PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import type { PetWindowController } from "./pet-window";

export interface NativePetSurfaceSpikeSnapshot {
	supported: boolean;
	visible: boolean;
	frameCount: number;
	width: number;
	height: number;
	x: number;
	y: number;
	currentFrameIndex: number;
	rightClickCount: number;
	frontOpaquePixelCount?: number;
	backOpaquePixelCount?: number;
	lastError: string | null;
}

interface NativePetDcompSurfaceInputDiagnostics {
	frontOpaquePixelCount: number;
	backOpaquePixelCount: number;
}

export interface NativePetSurfaceSpikeFrame {
	width: number;
	height: number;
	durationMs: number;
	rgbaBase64: string;
}

type NativePetSurfacePlaybackMode = "loop" | "once-hold-last";

export interface NativePetSurfaceIdleFramePose {
	translateY: number;
	rotateDeg: number;
	scale: number;
}

export interface NativePetSurfaceIdleFramePlan {
	width: number;
	height: number;
	drawWidth: number;
	drawHeight: number;
	centerX: number;
	centerY: number;
	poses: NativePetSurfaceIdleFramePose[];
}

export interface NativePetSurfaceFlipFramePose {
	rotationDeg: number;
	scaleX: number;
	perspectiveOffsetX: number;
	shadeOpacity: number;
	highlightOpacity: number;
	translateY: number;
	rotateDeg: number;
	scale: number;
	image: "front" | "back";
}

export interface NativePetSurfaceFlipFramePlan {
	width: number;
	height: number;
	drawWidth: number;
	drawHeight: number;
	centerX: number;
	centerY: number;
	poses: NativePetSurfaceFlipFramePose[];
}

interface NativePetSurfaceFlipImageSource {
	canvas: HTMLCanvasElement;
	width: number;
	height: number;
}

export interface NativePetSurfaceSpikeOpenRequest {
	x: number;
	y: number;
	alphaHitTestThreshold: number;
	frames: NativePetSurfaceSpikeFrame[];
	playbackMode?: NativePetSurfacePlaybackMode;
}

interface NativePetDcompSurfaceSpikeOpenRequest {
	x: number;
	y: number;
	width: number;
	height: number;
	frontRgbaBase64: string;
	backRgbaBase64: string;
	flipDurationMs: number;
	diagnostics?: NativePetDcompSurfaceInputDiagnostics;
}

export interface NativePetSurfaceFrameProjectionInput {
	visualSrc: string;
	sampleSize?: number;
	frameDurationMs?: number;
	frameCount?: number;
	alphaHitTestThreshold?: number;
}

export interface NativePetSurfaceFlipFrameProjectionInput
	extends NativePetSurfaceFrameProjectionInput {
	fromVisualSrc: string;
}

interface NativePetSurfaceFlipMotionOptions {
	motionStartFrameIndex?: number;
	motionFrameCount?: number;
	motionFrameStep?: number;
}

interface AttachNativePetSurfaceSpikeOptions {
	root: HTMLElement;
	windowController: PetWindowController;
	sampleSize?: number;
	frameDurationMs?: number;
	suppressHostWindow?: boolean;
	frameProjection?: NativePetSurfaceFrameProjectionInput | null;
	mode?: NativePetSurfaceSpikeMode;
}

interface NativePetSurfacePositionInput {
	hostPosition: { x: number; y: number } | null | undefined;
	hostSize?: { width: number; height: number } | null;
	scaleFactor: number;
	surfaceSize: { width: number; height: number };
}

const QUERY_KEY = "nativePetSurface";
const FPS_QUERY_KEY = "nativePetSurfaceFps";
const SIZE_QUERY_KEY = "nativePetSurfaceSize";
const ENV_FLAG = "VITE_ZPET_NATIVE_SURFACE_SPIKE";
const FPS_ENV_FLAG = "VITE_ZPET_NATIVE_SURFACE_FPS";
const SIZE_ENV_FLAG = "VITE_ZPET_NATIVE_SURFACE_SIZE";
const DEFAULT_SAMPLE_SIZE = 320;
const DEFAULT_FRAME_DURATION_MS = 67;

export function resolveNativePetSurfacePosition({
	hostPosition,
	hostSize,
	scaleFactor,
	surfaceSize,
}: NativePetSurfacePositionInput): { x: number; y: number } {
	const x = hostPosition?.x ?? 128;
	const y = hostPosition?.y ?? 128;

	if (!hostSize) {
		return { x, y };
	}

	return {
		x: Math.round(x + ((hostSize.width * scaleFactor) - surfaceSize.width) / 2),
		y: Math.round(y + ((hostSize.height * scaleFactor) - surfaceSize.height) / 2),
	};
}
const DEFAULT_ALPHA_HIT_TEST_THRESHOLD = 24;
const DEFAULT_IDLE_FRAME_COUNT = 36;
const DEFAULT_FLIP_FRAME_COUNT = 36;
const DEFAULT_FLIP_FRAME_DURATION_MS = 19;
const DEFAULT_DCOMP_FLIP_DURATION_MS = 900;
const FRAME_PADDING_PX = 4;
const FLIP_EXTRA_PADDING_PX = 18;
const FLIP_SLICE_COUNT = 56;
const FLIP_MIN_SCALE_X = 0.085;
const FLIP_PERSPECTIVE_OFFSET_RATIO = 0;
const FLIP_MAX_SHADE_OPACITY = 0.38;
const FLIP_MAX_HIGHLIGHT_OPACITY = 0.26;
const FLIP_ALPHA_BOUNDS_THRESHOLD = 12;

type NativePetSurfaceSpikeMode = "idle" | "flip" | "dcomp";

export function shouldEnableNativePetSurfaceSpike(): boolean {
	return resolveNativePetSurfaceSpikeMode() !== null;
}

export function shouldOwnHostVisibilityForNativePetSurfaceSpike(): boolean {
	const spikeMode = resolveNativePetSurfaceSpikeMode();
	return spikeMode === "idle" || spikeMode === "flip";
}

function resolveNativePetSurfaceSpikeMode(): NativePetSurfaceSpikeMode | null {
	if (!import.meta.env.DEV || !isWindowsTauriRuntime()) {
		return null;
	}

	const envValue = import.meta.env[ENV_FLAG];
	if (envValue === "1" || envValue === "idle") {
		return "idle";
	}
	if (envValue === "flip") {
		return "flip";
	}
	if (envValue === "dcomp") {
		return "dcomp";
	}

	try {
		const queryValue = new URLSearchParams(window.location.search).get(QUERY_KEY);
		if (queryValue === "1" || queryValue === "idle") {
			return "idle";
		}
		if (queryValue === "flip") {
			return "flip";
		}
		if (queryValue === "dcomp") {
			return "dcomp";
		}
	} catch {
		return null;
	}

	return null;
}

export async function attachNativePetSurfaceSpike({
	root,
	windowController,
	sampleSize = DEFAULT_SAMPLE_SIZE,
	frameDurationMs = DEFAULT_FRAME_DURATION_MS,
	suppressHostWindow = true,
	frameProjection,
	mode,
}: AttachNativePetSurfaceSpikeOptions): Promise<NativePetSurfaceSpikeSnapshot | null> {
	const spikeMode = mode ?? resolveNativePetSurfaceSpikeMode();
	if (!spikeMode) {
		return null;
	}
	const resolvedSampleSize = resolveNativePetSurfaceSampleSize(
		frameProjection?.sampleSize ?? sampleSize,
	);
	const resolvedFrameDurationMs = resolveNativePetSurfaceFrameDurationMs(
		frameProjection?.frameDurationMs ?? frameDurationMs,
	);
	const projectedImage = spikeMode === "idle" && frameProjection?.visualSrc.trim()
		? await loadImageElement(frameProjection.visualSrc)
		: null;

	const image = projectedImage ?? resolveVisiblePetImage(root);
	if (!image) {
		return null;
	}

	const frontSrc =
		projectedImage
			? frameProjection?.visualSrc ?? DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle
			: image.currentSrc || image.src || DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle;
	const backSrc = DEFAULT_BUNDLED_PET_ASSET_SOURCES["feedback-head-pat"];
	const surfaceSize = spikeMode === "dcomp"
		? await createNativePetDcompSurfaceFlipInput({
			frontSrc,
			backSrc,
			sampleSize: resolvedSampleSize,
			flipDurationMs: DEFAULT_DCOMP_FLIP_DURATION_MS,
		})
		: null;
	const frames = surfaceSize
		? []
		: spikeMode === "flip"
			? await createNativePetSurfaceFlipFrames({
				frontSrc,
				backSrc,
				sampleSize: resolvedSampleSize,
				durationMs: resolvedFrameDurationMs,
			})
			: await createNativePetSurfaceFrames(
				image,
				resolvedSampleSize,
				resolvedFrameDurationMs,
				frameProjection?.frameCount,
			);
	const position = await windowController.getWindowOuterPosition();
	const scaleFactor = await windowController.getScaleFactor();
	const windowSize = await windowController.getWindowOuterSize?.();
	const nativeWidth = surfaceSize?.width ?? frames[0].width;
	const nativeHeight = surfaceSize?.height ?? frames[0].height;
	const nativePosition = resolveNativePetSurfacePosition({
		hostPosition: position,
		hostSize: windowSize,
		scaleFactor,
		surfaceSize: {
			width: nativeWidth,
			height: nativeHeight,
		},
	});
	const snapshot = surfaceSize
		? await openNativePetDcompSurfaceSpike({
			...surfaceSize,
			x: nativePosition.x,
			y: nativePosition.y,
		})
		: await openNativePetSurfaceSpike({
			x: nativePosition.x,
			y: nativePosition.y,
			alphaHitTestThreshold: resolveNativePetSurfaceAlphaHitTestThreshold(
				frameProjection?.alphaHitTestThreshold,
			),
			frames,
		});

	if (suppressHostWindow && snapshot.supported && snapshot.visible) {
		await windowController.hideWindowTransient?.();
	}

	window.addEventListener("beforeunload", () => {
		void (surfaceSize
			? closeNativePetDcompSurfaceSpike()
			: closeNativePetSurfaceSpike());
	}, { once: true });

	return snapshot;
}

export async function submitNativePetSurfaceFrameProjection({
	windowController,
	frameProjection,
}: {
	windowController: PetWindowController;
	frameProjection: NativePetSurfaceFrameProjectionInput;
}): Promise<NativePetSurfaceSpikeSnapshot> {
	const resolvedSampleSize = resolveNativePetSurfaceSampleSize(
		frameProjection.sampleSize,
	);
	const resolvedFrameDurationMs = resolveNativePetSurfaceFrameDurationMs(
		frameProjection.frameDurationMs,
	);
	const image = await loadImageElement(frameProjection.visualSrc);
	const frames = await createNativePetSurfaceFrames(
		image,
		resolvedSampleSize,
		resolvedFrameDurationMs,
		frameProjection.frameCount,
	);
	const position = await windowController.getWindowOuterPosition();
	const scaleFactor = await windowController.getScaleFactor();
	const windowSize = await windowController.getWindowOuterSize?.();
	const nativePosition = resolveNativePetSurfacePosition({
		hostPosition: position,
		hostSize: windowSize,
		scaleFactor,
		surfaceSize: frames[0],
	});

	return openNativePetSurfaceSpike({
		x: nativePosition.x,
		y: nativePosition.y,
		alphaHitTestThreshold: resolveNativePetSurfaceAlphaHitTestThreshold(
			frameProjection.alphaHitTestThreshold,
		),
		frames,
	});
}

export async function submitNativePetSurfaceFlipFrameProjection({
	windowController,
	frameProjection,
}: {
	windowController: PetWindowController;
	frameProjection: NativePetSurfaceFlipFrameProjectionInput;
}): Promise<NativePetSurfaceSpikeSnapshot> {
	const resolvedSampleSize = resolveNativePetSurfaceSampleSize(
		frameProjection.sampleSize,
	);
	const resolvedFrameDurationMs = resolveNativePetSurfaceFlipFrameDurationMs({
		frameDurationMs: frameProjection.frameDurationMs,
		frameCount: frameProjection.frameCount,
	});
	const activeSurfaceSnapshot = await readNativePetSurfaceSpikeSnapshot().catch(
		() => null,
	);
	const sourceFrameDurationMs = resolveNativePetSurfaceFrameDurationMs();
	const frames = await createNativePetSurfaceFlipFrames({
		frontSrc: frameProjection.fromVisualSrc,
		backSrc: frameProjection.visualSrc,
		sampleSize: resolvedSampleSize,
		durationMs: resolvedFrameDurationMs,
		frameCount: frameProjection.frameCount,
		motionStartFrameIndex: activeSurfaceSnapshot?.currentFrameIndex,
		motionFrameCount: activeSurfaceSnapshot?.frameCount,
		motionFrameStep: resolvedFrameDurationMs / sourceFrameDurationMs,
	});
	const position = await windowController.getWindowOuterPosition();
	const scaleFactor = await windowController.getScaleFactor();
	const windowSize = await windowController.getWindowOuterSize?.();
	const nativePosition = resolveNativePetSurfacePosition({
		hostPosition: position,
		hostSize: windowSize,
		scaleFactor,
		surfaceSize: frames[0],
	});

	return openNativePetSurfaceSpike({
		x: nativePosition.x,
		y: nativePosition.y,
		alphaHitTestThreshold: resolveNativePetSurfaceAlphaHitTestThreshold(
			frameProjection.alphaHitTestThreshold,
		),
		frames,
		playbackMode: "once-hold-last",
	});
}

export async function closeNativePetSurfaceSpike(): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("close_native_pet_surface_spike");
}

export async function readNativePetSurfaceSpikeSnapshot(): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("read_native_pet_surface_spike_snapshot");
}

export async function closeNativePetDcompSurfaceSpike(): Promise<NativePetSurfaceSpikeSnapshot> {
	// dev-only 逃生门：VITE_ZPET_DCOMP_PERSIST=1 时忽略关闭调用（含启动期
	// user-show-intent 回退触发的释放），让伴随诊断窗在整个会话存活；进程退出
	// 自然回收窗口。用于绕开共享控制器未区分 companion 模式的启动竞态。
	if (import.meta.env.VITE_ZPET_DCOMP_PERSIST === "1") {
		return readNativePetDcompSurfaceSpikeSnapshot();
	}
	return invoke<NativePetSurfaceSpikeSnapshot>("close_native_pet_dcomp_surface_spike");
}

export async function readNativePetDcompSurfaceSpikeSnapshot(): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("read_native_pet_dcomp_surface_spike_snapshot");
}

export async function openNativePetSurfaceSpike(
	request: NativePetSurfaceSpikeOpenRequest,
): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("open_native_pet_surface_spike", {
		request,
	});
}

async function openNativePetDcompSurfaceSpike(
	request: NativePetDcompSurfaceSpikeOpenRequest,
): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("open_native_pet_dcomp_surface_spike", {
		request,
	});
}

function resolveVisiblePetImage(root: HTMLElement): HTMLImageElement | null {
	const card = root.querySelector<HTMLElement>(".pet-card");
	if (!card) {
		return null;
	}

	const faceSelector = card.classList.contains("pet-card--back-visible")
		? ".pet-card__face--back"
		: ".pet-card__face--front";
	return root.querySelector<HTMLImageElement>(`${faceSelector} .pet-image`);
}

export function resolveNativePetSurfaceFrameDurationMs(
	fallbackDurationMs = DEFAULT_FRAME_DURATION_MS,
): number {
	const fps = resolveNativePetSurfaceFps();
	if (!fps) {
		return fallbackDurationMs;
	}

	return Math.round(1000 / fps);
}

export function resolveNativePetSurfaceFlipFrameDurationMs({
	frameDurationMs,
	frameCount = DEFAULT_FLIP_FRAME_COUNT,
}: {
	frameDurationMs?: number;
	frameCount?: number;
} = {}): number {
	if (typeof frameDurationMs === "number" && Number.isFinite(frameDurationMs)) {
		return Math.max(16, Math.min(1000, Math.round(frameDurationMs)));
	}

	const safeFrameCount = Math.max(2, Math.min(72, Math.round(frameCount)));
	return Math.max(16, Math.round(PET_FLIP_TRANSITION_MS / safeFrameCount));
}

export function resolveNativePetSurfaceSampleSize(
	fallbackSampleSize = DEFAULT_SAMPLE_SIZE,
): number {
	const sampleSize = resolveNativePetSurfaceSizeOverride();
	return sampleSize ?? fallbackSampleSize;
}

function resolveNativePetSurfaceFps(): number | null {
	const envValue = parseNativePetSurfaceFpsValue(import.meta.env[FPS_ENV_FLAG]);
	if (envValue !== null) {
		return envValue;
	}

	try {
		const queryValue = new URLSearchParams(window.location.search).get(FPS_QUERY_KEY);
		return parseNativePetSurfaceFpsValue(queryValue);
	} catch {
		return null;
	}
}

function parseNativePetSurfaceFpsValue(value: unknown): number | null {
	if (typeof value !== "string" || value.trim() === "") {
		return null;
	}

	const parsed = Number(value);
	if (!Number.isFinite(parsed)) {
		return null;
	}

	return Math.max(10, Math.min(60, Math.round(parsed)));
}

function resolveNativePetSurfaceSizeOverride(): number | null {
	const envValue = parseNativePetSurfaceSizeValue(import.meta.env[SIZE_ENV_FLAG]);
	if (envValue !== null) {
		return envValue;
	}

	try {
		const queryValue = new URLSearchParams(window.location.search).get(SIZE_QUERY_KEY);
		return parseNativePetSurfaceSizeValue(queryValue);
	} catch {
		return null;
	}
}

function parseNativePetSurfaceSizeValue(value: unknown): number | null {
	if (typeof value !== "string" || value.trim() === "") {
		return null;
	}

	const parsed = Number(value);
	if (!Number.isFinite(parsed)) {
		return null;
	}

	return Math.max(160, Math.min(1024, Math.round(parsed)));
}

function resolveNativePetSurfaceAlphaHitTestThreshold(
	alphaHitTestThreshold = DEFAULT_ALPHA_HIT_TEST_THRESHOLD,
): number {
	if (!Number.isFinite(alphaHitTestThreshold)) {
		return DEFAULT_ALPHA_HIT_TEST_THRESHOLD;
	}

	return Math.max(0, Math.min(255, Math.round(alphaHitTestThreshold)));
}

export async function createNativePetSurfaceFrames(
	image: HTMLImageElement,
	sampleSize: number,
	durationMs: number,
	frameCount = DEFAULT_IDLE_FRAME_COUNT,
): Promise<NativePetSurfaceSpikeFrame[]> {
	await ensureImageDecoded(image);
	const plan = createNativePetSurfaceIdleFramePlan({
		naturalWidth: image.naturalWidth || sampleSize,
		naturalHeight: image.naturalHeight || sampleSize,
		sampleSize,
		frameCount,
		policy: DEFAULT_PET_IDLE_ANIMATION_POLICY,
	});

	return plan.poses.map((pose) => ({
		...rasterizeImageFrame(image, plan, pose),
		durationMs,
	}));
}

export function createNativePetSurfaceIdleFramePlan({
	naturalWidth,
	naturalHeight,
	sampleSize,
	frameCount = DEFAULT_IDLE_FRAME_COUNT,
	policy = DEFAULT_PET_IDLE_ANIMATION_POLICY,
}: {
	naturalWidth: number;
	naturalHeight: number;
	sampleSize: number;
	frameCount?: number;
	policy?: PetIdleAnimationPolicy;
}): NativePetSurfaceIdleFramePlan {
	const safeNaturalWidth = Math.max(1, naturalWidth);
	const safeNaturalHeight = Math.max(1, naturalHeight);
	const safeSampleSize = Math.max(1, sampleSize);
	const safeFrameCount = Math.max(2, Math.min(72, Math.round(frameCount)));
	const imageScale = Math.min(
		1,
		safeSampleSize / Math.max(safeNaturalWidth, safeNaturalHeight),
	);
	const drawWidth = Math.max(1, Math.round(safeNaturalWidth * imageScale));
	const drawHeight = Math.max(1, Math.round(safeNaturalHeight * imageScale));
	const maxScale = 1 + Math.max(0, policy.scaleAmplitude);
	const maxRotateRad = Math.abs(policy.rotateDeg) * Math.PI / 180;
	const rotatedWidth =
		Math.abs(drawWidth * maxScale * Math.cos(maxRotateRad)) +
		Math.abs(drawHeight * maxScale * Math.sin(maxRotateRad));
	const rotatedHeight =
		Math.abs(drawWidth * maxScale * Math.sin(maxRotateRad)) +
		Math.abs(drawHeight * maxScale * Math.cos(maxRotateRad));
	const verticalTravel = Math.max(0, policy.translateYPx);
	const width = Math.ceil(rotatedWidth + FRAME_PADDING_PX * 2);
	const height = Math.ceil(rotatedHeight + verticalTravel + FRAME_PADDING_PX * 2);
	const poses: NativePetSurfaceIdleFramePose[] = [];

	for (let index = 0; index < safeFrameCount; index += 1) {
		const phase = index / safeFrameCount;
		const breathe = Math.sin((phase * Math.PI * 2) - (Math.PI / 2));
		const sway = Math.sin(phase * Math.PI * 2);
		const intensity = (breathe + 1) / 2;

		poses.push({
			translateY: -verticalTravel * intensity,
			rotateDeg: policy.rotateDeg * sway,
			scale: 1 + Math.max(0, policy.scaleAmplitude) * intensity,
		});
	}

	return {
		width,
		height,
		drawWidth,
		drawHeight,
		centerX: width / 2,
		centerY: (height / 2) + (verticalTravel / 2),
		poses,
	};
}

export async function createNativePetSurfaceFlipFrames({
	frontSrc,
	backSrc,
	sampleSize,
	durationMs = DEFAULT_FLIP_FRAME_DURATION_MS,
	frameCount = DEFAULT_FLIP_FRAME_COUNT,
	motionStartFrameIndex,
	motionFrameCount,
	motionFrameStep,
}: {
	frontSrc: string;
	backSrc: string;
	sampleSize: number;
	durationMs?: number;
	frameCount?: number;
} & NativePetSurfaceFlipMotionOptions): Promise<NativePetSurfaceSpikeFrame[]> {
	const [frontImage, backImage] = await Promise.all([
		loadImageElement(frontSrc),
		loadImageElement(backSrc),
	]);
	const frontSource = createFlipImageSource(frontImage);
	const backSource = createFlipImageSource(backImage);
	const naturalWidth = Math.max(frontSource.width, backSource.width, 1);
	const naturalHeight = Math.max(frontSource.height, backSource.height, 1);
	const plan = createNativePetSurfaceFlipFramePlan({
		naturalWidth,
		naturalHeight,
		sampleSize,
		frameCount,
		motionStartFrameIndex,
		motionFrameCount,
		motionFrameStep,
	});

	return plan.poses.map((pose) => ({
		...rasterizeFlipFrame(
			pose.image === "front" ? frontSource : backSource,
			plan,
			pose,
		),
		durationMs,
	}));
}

async function createNativePetDcompSurfaceFlipInput({
	frontSrc,
	backSrc,
	sampleSize,
	flipDurationMs,
}: {
	frontSrc: string;
	backSrc: string;
	sampleSize: number;
	flipDurationMs: number;
}): Promise<Omit<NativePetDcompSurfaceSpikeOpenRequest, "x" | "y">> {
	const [frontImage, backImage] = await Promise.all([
		loadImageElement(frontSrc),
		loadImageElement(backSrc),
	]);
	const frontSource = createFlipImageSource(frontImage);
	const backSource = createFlipImageSource(backImage);
	const flipSmoke = import.meta.env.VITE_ZPET_DCOMP_FLIP_SMOKE === "1";
	const plan = createNativePetDcompSurfacePlan({
		frontWidth: frontSource.width,
		frontHeight: frontSource.height,
		backWidth: backSource.width,
		backHeight: backSource.height,
		sampleSize,
		flip: flipSmoke,
	});

	const frontSurface = rasterizeDcompFlipSurface(frontSource, plan);
	const backSurface = rasterizeDcompFlipSurface(backSource, plan);

	return {
		width: frontSurface.width,
		height: frontSurface.height,
		frontRgbaBase64: uint8ArrayToBase64(frontSurface.rgba),
		backRgbaBase64: uint8ArrayToBase64(backSurface.rgba),
		flipDurationMs,
		diagnostics: {
			frontOpaquePixelCount: frontSurface.opaquePixelCount,
			backOpaquePixelCount: backSurface.opaquePixelCount,
		},
	};
}

export function createNativePetSurfaceFlipFramePlan({
	naturalWidth,
	naturalHeight,
	sampleSize,
	frameCount = DEFAULT_FLIP_FRAME_COUNT,
	policy = DEFAULT_PET_IDLE_ANIMATION_POLICY,
	motionStartFrameIndex = 0,
	motionFrameCount,
	motionFrameStep = 1,
}: {
	naturalWidth: number;
	naturalHeight: number;
	sampleSize: number;
	frameCount?: number;
	policy?: PetIdleAnimationPolicy;
} & NativePetSurfaceFlipMotionOptions): NativePetSurfaceFlipFramePlan {
	const safeNaturalWidth = Math.max(1, naturalWidth);
	const safeNaturalHeight = Math.max(1, naturalHeight);
	const safeSampleSize = Math.max(1, sampleSize);
	const safeFrameCount = Math.max(2, Math.min(72, Math.round(frameCount)));
	const safeMotionFrameCount = Math.max(
		2,
		Math.min(120, Math.round(motionFrameCount ?? safeFrameCount)),
	);
	const safeMotionStartFrameIndex = Number.isFinite(motionStartFrameIndex)
		? motionStartFrameIndex
		: 0;
	const safeMotionFrameStep = Number.isFinite(motionFrameStep)
		? Math.max(0, motionFrameStep)
		: 1;
	const imageScale = Math.min(
		1,
		safeSampleSize / Math.max(safeNaturalWidth, safeNaturalHeight),
	);
	const drawWidth = Math.max(1, Math.round(safeNaturalWidth * imageScale));
	const drawHeight = Math.max(1, Math.round(safeNaturalHeight * imageScale));
	const maxScale = 1 + Math.max(0, policy.scaleAmplitude);
	const maxRotateRad = Math.abs(policy.rotateDeg) * Math.PI / 180;
	const rotatedWidth =
		Math.abs(drawWidth * maxScale * Math.cos(maxRotateRad)) +
		Math.abs(drawHeight * maxScale * Math.sin(maxRotateRad));
	const rotatedHeight =
		Math.abs(drawWidth * maxScale * Math.sin(maxRotateRad)) +
		Math.abs(drawHeight * maxScale * Math.cos(maxRotateRad));
	const verticalTravel = Math.max(0, policy.translateYPx);
	const width = Math.ceil(rotatedWidth + (FRAME_PADDING_PX + FLIP_EXTRA_PADDING_PX) * 2);
	const height = Math.ceil(rotatedHeight + verticalTravel + FRAME_PADDING_PX * 2);
	const poses: NativePetSurfaceFlipFramePose[] = [];

	for (let index = 0; index < safeFrameCount; index += 1) {
		const progress = safeFrameCount === 1
			? 1
			: index === Math.floor(safeFrameCount / 2)
				? 0.5
				: index / (safeFrameCount - 1);
		const eased = easeNativePetFlipProgress(progress);
		const rotationDeg = eased * 180;
		const rotationRad = (rotationDeg * Math.PI) / 180;
		const rawScaleX = Math.abs(Math.cos(rotationRad));
		const edgeIntensity = Math.pow(Math.sin(rotationRad), 0.82);
		const highlightIntensity = Math.pow(edgeIntensity, 1.35);
		const facing = rotationDeg < 90 ? 1 : -1;
		const motionPhase =
			positiveModulo(
				safeMotionStartFrameIndex + (index * safeMotionFrameStep),
				safeMotionFrameCount,
			) / safeMotionFrameCount;
		const breathe = Math.sin((motionPhase * Math.PI * 2) - (Math.PI / 2));
		const sway = Math.sin(motionPhase * Math.PI * 2);
		const motionIntensity = (breathe + 1) / 2;

		poses.push({
			rotationDeg,
			scaleX: Math.max(FLIP_MIN_SCALE_X, rawScaleX),
			perspectiveOffsetX:
				Math.sin(rotationRad) * drawWidth * FLIP_PERSPECTIVE_OFFSET_RATIO * facing,
			shadeOpacity: FLIP_MAX_SHADE_OPACITY * edgeIntensity,
			highlightOpacity: FLIP_MAX_HIGHLIGHT_OPACITY * highlightIntensity,
			translateY: -verticalTravel * motionIntensity,
			rotateDeg: policy.rotateDeg * sway,
			scale: 1 + Math.max(0, policy.scaleAmplitude) * motionIntensity,
			image: rotationDeg < 90 ? "front" : "back",
		});
	}

	return {
		width,
		height,
		drawWidth,
		drawHeight,
		centerX: width / 2,
		centerY: (height / 2) + (verticalTravel / 2),
		poses,
	};
}

// plan.drawWidth/drawHeight 是正反两图联合外接框的尺寸；两张图宽高比不同，
// 直接拉伸到联合框会把较高（或较宽）的一张压扁。按各自宽高比 contain 居中。
export function resolveDcompSurfaceContainDraw(
	image: { width: number; height: number },
	plan: {
		drawWidth: number;
		drawHeight: number;
		centerX: number;
		centerY: number;
	},
): { width: number; height: number; x: number; y: number } {
	const containScale = Math.min(
		plan.drawWidth / Math.max(1, image.width),
		plan.drawHeight / Math.max(1, image.height),
	);
	const width = Math.max(1, image.width * containScale);
	const height = Math.max(1, image.height * containScale);
	return {
		width,
		height,
		x: plan.centerX - (width / 2),
		y: plan.centerY - (height / 2),
	};
}

function rasterizeDcompFlipSurface(
	image: NativePetSurfaceFlipImageSource,
	plan: {
		width: number;
		height: number;
		drawWidth: number;
		drawHeight: number;
		centerX: number;
		centerY: number;
	},
): { rgba: Uint8ClampedArray; width: number; height: number; opaquePixelCount: number } {
	const canvas = document.createElement("canvas");
	canvas.width = plan.width;
	canvas.height = plan.height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		throw new Error("Canvas 2D context is not available");
	}

	context.clearRect(0, 0, plan.width, plan.height);
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = "high";
	const contain = resolveDcompSurfaceContainDraw(image, plan);
	context.drawImage(
		image.canvas,
		contain.x,
		contain.y,
		contain.width,
		contain.height,
	);

	const imageData = context.getImageData(0, 0, plan.width, plan.height);
	return {
		rgba: imageData.data,
		width: plan.width,
		height: plan.height,
		opaquePixelCount: countOpaquePixels(imageData.data),
	};
}

// DComp 专用表面画布尺寸：窗口透明区域是点击死区（HTTRANSPARENT 只对同线程
// 下层窗口生效），静态模式必须贴紧正面 sprite；翻面模式下绕 Y 轴旋转的卡片在中段
// 投影宽度达到对角线长度，宽度需按对角线扩展（留 15% 透视余量），否则旋转中会被
// 窗口边界切角。
export function createNativePetDcompSurfacePlan({
	frontWidth,
	frontHeight,
	backWidth,
	backHeight,
	sampleSize,
	flip,
}: {
	frontWidth: number;
	frontHeight: number;
	backWidth: number;
	backHeight: number;
	sampleSize: number;
	flip: boolean;
}): {
	width: number;
	height: number;
	drawWidth: number;
	drawHeight: number;
	centerX: number;
	centerY: number;
} {
	const frontW = Math.max(1, frontWidth);
	const frontH = Math.max(1, frontHeight);
	const unionW = Math.max(frontW, Math.max(1, backWidth));
	const unionH = Math.max(frontH, Math.max(1, backHeight));
	const scale = Math.min(1, sampleSize / Math.max(unionW, unionH));
	const drawWidth = Math.max(1, Math.round((flip ? unionW : frontW) * scale));
	const drawHeight = Math.max(1, Math.round((flip ? unionH : frontH) * scale));
	const margin = FRAME_PADDING_PX;
	const width = flip
		? Math.ceil(Math.hypot(unionW, unionH) * scale * 1.15) + margin * 2
		: drawWidth + margin * 2;
	const height = drawHeight + margin * 2;
	return {
		width,
		height,
		drawWidth,
		drawHeight,
		centerX: width / 2,
		centerY: height / 2,
	};
}


// 静态模式下把表面裁剪到 alpha 边界：DComp 窗口的透明区域点击既不能命中本窗口
// （HTTRANSPARENT 只对同线程下层窗口生效），也不能穿透到其他线程的 WebView 宿主，
// 形成死区；贴紧 sprite 后死区只剩 margin 发丝线。flip 模式保留动画预留空间，
// 取正反两面的联合边界。
export function resolveDcompSurfaceAlphaCrop(
	surfaces: readonly { rgba: Uint8ClampedArray; width: number; height: number }[],
	margin: number,
	threshold: number,
): { x: number; y: number; width: number; height: number } {
	let left = Number.POSITIVE_INFINITY;
	let top = Number.POSITIVE_INFINITY;
	let right = Number.NEGATIVE_INFINITY;
	let bottom = Number.NEGATIVE_INFINITY;
	for (const surface of surfaces) {
		for (let y = 0; y < surface.height; y += 1) {
			for (let x = 0; x < surface.width; x += 1) {
				if (surface.rgba[(y * surface.width + x) * 4 + 3] > threshold) {
					left = Math.min(left, x);
					top = Math.min(top, y);
					right = Math.max(right, x);
					bottom = Math.max(bottom, y);
				}
			}
		}
	}
	if (right < left || bottom < top) {
		return { x: 0, y: 0, width: 1, height: 1 };
	}
	const surface = surfaces[0];
	const x = Math.max(0, left - margin);
	const y = Math.max(0, top - margin);
	const rightEdge = Math.min(surface.width - 1, right + margin);
	const bottomEdge = Math.min(surface.height - 1, bottom + margin);
	return {
		x,
		y,
		width: Math.max(1, rightEdge - x + 1),
		height: Math.max(1, bottomEdge - y + 1),
	};
}


async function ensureImageDecoded(image: HTMLImageElement): Promise<void> {
	if (image.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
		return;
	}

	if (typeof image.decode === "function") {
		await image.decode();
		return;
	}

	await new Promise<void>((resolve, reject) => {
		image.addEventListener("load", () => resolve(), { once: true });
		image.addEventListener("error", () => reject(new Error("Failed to load pet image")), {
			once: true,
		});
	});
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
	const image = new Image();
	image.decoding = "async";
	// asset.localhost 上的导入套组素材必须以 anonymous 加载，否则 canvas 会被
	// 跨域污染，rasterize 时的 getImageData 直接抛 SecurityError。
	image.crossOrigin = "anonymous";
	image.src = src;

	return ensureImageDecoded(image).then(() => image);
}

function rasterizeImageFrame(
	image: HTMLImageElement,
	plan: NativePetSurfaceIdleFramePlan,
	pose: NativePetSurfaceIdleFramePose,
): Omit<NativePetSurfaceSpikeFrame, "durationMs"> {
	const canvas = document.createElement("canvas");
	canvas.width = plan.width;
	canvas.height = plan.height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		throw new Error("Canvas 2D context is not available");
	}

	context.clearRect(0, 0, plan.width, plan.height);
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = "high";
	context.translate(plan.centerX, plan.centerY + pose.translateY);
	context.rotate((pose.rotateDeg * Math.PI) / 180);
	context.scale(pose.scale, pose.scale);
	context.drawImage(
		image,
		-(plan.drawWidth / 2),
		-(plan.drawHeight / 2),
		plan.drawWidth,
		plan.drawHeight,
	);
	const rgba = context.getImageData(0, 0, plan.width, plan.height).data;

	return {
		width: plan.width,
		height: plan.height,
		rgbaBase64: uint8ArrayToBase64(rgba),
	};
}

function rasterizeFlipFrame(
	image: NativePetSurfaceFlipImageSource,
	plan: NativePetSurfaceFlipFramePlan,
	pose: NativePetSurfaceFlipFramePose,
): Omit<NativePetSurfaceSpikeFrame, "durationMs"> {
	const canvas = document.createElement("canvas");
	canvas.width = plan.width;
	canvas.height = plan.height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		throw new Error("Canvas 2D context is not available");
	}

	context.clearRect(0, 0, plan.width, plan.height);
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = "high";
	context.save();
	context.translate(plan.centerX, plan.centerY + pose.translateY);
	context.rotate((pose.rotateDeg * Math.PI) / 180);
	context.scale(pose.scale, pose.scale);
	context.translate(-plan.centerX, -plan.centerY);
	drawProjectedFlipImage(context, image, plan, pose);
	drawFlipLighting(context, plan, pose);
	context.restore();
	const rgba = context.getImageData(0, 0, plan.width, plan.height).data;

	return {
		width: plan.width,
		height: plan.height,
		rgbaBase64: uint8ArrayToBase64(rgba),
	};
}

function drawProjectedFlipImage(
	context: CanvasRenderingContext2D,
	image: NativePetSurfaceFlipImageSource,
	plan: NativePetSurfaceFlipFramePlan,
	pose: NativePetSurfaceFlipFramePose,
): void {
	const sliceCount = Math.max(8, Math.min(FLIP_SLICE_COUNT, plan.drawWidth));
	const sourceSliceWidth = plan.drawWidth / sliceCount;
	const compressedWidth = plan.drawWidth * pose.scaleX;

	for (let index = 0; index < sliceCount; index += 1) {
		const sourceX = index * sourceSliceWidth;
		const localStart = sourceX / plan.drawWidth;
		const localEnd = (sourceX + sourceSliceWidth) / plan.drawWidth;
		const projectedStart = projectFlipX(localStart, pose);
		const projectedEnd = projectFlipX(localEnd, pose);
		const destinationX =
			plan.centerX - (compressedWidth / 2) + (projectedStart * compressedWidth);
		const destinationWidth = Math.max(
			0.5,
			(projectedEnd - projectedStart) * compressedWidth + 0.75,
		);
		const sourceSampleX = localStart * image.width;
		const sourceSampleWidth = (localEnd - localStart) * image.width;

		context.drawImage(
			image.canvas,
			sourceSampleX,
			0,
			sourceSampleWidth,
			image.height,
			destinationX + pose.perspectiveOffsetX,
			plan.centerY - (plan.drawHeight / 2),
			destinationWidth,
			plan.drawHeight,
		);
	}
}

function createFlipImageSource(image: HTMLImageElement): NativePetSurfaceFlipImageSource {
	const bounds = resolveImageAlphaBounds(image, FLIP_ALPHA_BOUNDS_THRESHOLD);
	const width = bounds.right - bounds.left + 1;
	const height = bounds.bottom - bounds.top + 1;
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		throw new Error("Canvas 2D context is not available");
	}

	context.clearRect(0, 0, width, height);
	context.drawImage(
		image,
		bounds.left,
		bounds.top,
		width,
		height,
		0,
		0,
		width,
		height,
	);

	return {
		canvas,
		width,
		height,
	};
}

function resolveImageAlphaBounds(
	image: HTMLImageElement,
	alphaThreshold: number,
): { left: number; top: number; right: number; bottom: number } {
	const width = Math.max(1, image.naturalWidth);
	const height = Math.max(1, image.naturalHeight);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		throw new Error("Canvas 2D context is not available");
	}

	context.clearRect(0, 0, width, height);
	context.drawImage(image, 0, 0, width, height);
	const pixels = context.getImageData(0, 0, width, height).data;
	let left = width;
	let top = height;
	let right = -1;
	let bottom = -1;

	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			const alpha = pixels[((y * width + x) * 4) + 3];
			if (alpha <= alphaThreshold) {
				continue;
			}

			left = Math.min(left, x);
			top = Math.min(top, y);
			right = Math.max(right, x);
			bottom = Math.max(bottom, y);
		}
	}

	if (right < left || bottom < top) {
		return {
			left: 0,
			top: 0,
			right: width - 1,
			bottom: height - 1,
		};
	}

	return { left, top, right, bottom };
}

function projectFlipX(normalizedX: number, pose: NativePetSurfaceFlipFramePose): number {
	const centered = normalizedX - 0.5;
	const curvature = centered * centered * centered;
	const side = pose.image === "front" ? -1 : 1;
	const warpStrength = (1 - pose.scaleX) * 0.34;
	return normalizedX + (curvature * warpStrength * side);
}

function drawFlipLighting(
	context: CanvasRenderingContext2D,
	plan: NativePetSurfaceFlipFramePlan,
	pose: NativePetSurfaceFlipFramePose,
): void {
	const compressedWidth = plan.drawWidth * pose.scaleX;
	const left = plan.centerX - (compressedWidth / 2) + pose.perspectiveOffsetX;
	const top = plan.centerY - (plan.drawHeight / 2);
	const width = Math.max(1, compressedWidth);
	const gradient = context.createLinearGradient(left, top, left + width, top);
	const shadeSide = pose.image === "front" ? 1 : 0;
	const highlightSide = pose.image === "front" ? 0.22 : 0.78;

	gradient.addColorStop(0, `rgba(0, 0, 0, ${shadeSide === 0 ? pose.shadeOpacity : 0})`);
	gradient.addColorStop(highlightSide, `rgba(255, 255, 255, ${pose.highlightOpacity})`);
	gradient.addColorStop(1, `rgba(0, 0, 0, ${shadeSide === 1 ? pose.shadeOpacity : 0})`);

	context.save();
	context.globalCompositeOperation = "source-atop";
	context.fillStyle = gradient;
	context.fillRect(left - 1, top, width + 2, plan.drawHeight);
	context.restore();
}

function easeNativePetFlipProgress(progress: number): number {
	return cubicBezier(0.65, 0, 0.35, 1, progress);
}

function cubicBezier(
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	progress: number,
): number {
	const x = clamp(progress, 0, 1);
	let t = x;

	for (let iteration = 0; iteration < 8; iteration += 1) {
		const slope = sampleCubicDerivative(x1, x2, t);
		if (Math.abs(slope) < 0.000001) {
			break;
		}
		t = clamp(t - ((sampleCubic(x1, x2, t) - x) / slope), 0, 1);
	}

	return sampleCubic(y1, y2, t);
}

function sampleCubic(a1: number, a2: number, t: number): number {
	const a = 1 - (3 * a2) + (3 * a1);
	const b = (3 * a2) - (6 * a1);
	const c = 3 * a1;
	return ((a * t + b) * t + c) * t;
}

function sampleCubicDerivative(a1: number, a2: number, t: number): number {
	const a = 1 - (3 * a2) + (3 * a1);
	const b = (3 * a2) - (6 * a1);
	const c = 3 * a1;
	return (3 * a * t + 2 * b) * t + c;
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

function positiveModulo(value: number, modulo: number): number {
	return ((value % modulo) + modulo) % modulo;
}

function countOpaquePixels(rgba: Uint8ClampedArray): number {
	let count = 0;
	for (let index = 3; index < rgba.length; index += 4) {
		if (rgba[index] > 12) {
			count += 1;
		}
	}
	return count;
}

function uint8ArrayToBase64(bytes: Uint8ClampedArray): string {
	let binary = "";
	const chunkSize = 0x8000;
	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		const chunk = bytes.subarray(offset, offset + chunkSize);
		binary += String.fromCharCode(...chunk);
	}

	return btoa(binary);
}
