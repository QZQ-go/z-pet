import { invoke } from "@tauri-apps/api/core";
import { isWindowsTauriRuntime } from "../pet-app/runtime-environment";
import {
	DEFAULT_PET_IDLE_ANIMATION_POLICY,
	type PetIdleAnimationPolicy,
} from "../runtime/pet-performance-profile";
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
	lastError: string | null;
}

export interface NativePetSurfaceSpikeFrame {
	width: number;
	height: number;
	durationMs: number;
	rgbaBase64: string;
}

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

interface NativePetSurfaceSpikeOpenRequest {
	x: number;
	y: number;
	alphaHitTestThreshold: number;
	frames: NativePetSurfaceSpikeFrame[];
}

interface AttachNativePetSurfaceSpikeOptions {
	root: HTMLElement;
	windowController: PetWindowController;
	sampleSize?: number;
	frameDurationMs?: number;
}

const QUERY_KEY = "nativePetSurface";
const ENV_FLAG = "VITE_ZPET_NATIVE_SURFACE_SPIKE";
const DEFAULT_SAMPLE_SIZE = 320;
const DEFAULT_FRAME_DURATION_MS = 67;
const DEFAULT_IDLE_FRAME_COUNT = 36;
const FRAME_PADDING_PX = 4;

export function shouldEnableNativePetSurfaceSpike(): boolean {
	if (!import.meta.env.DEV || !isWindowsTauriRuntime()) {
		return false;
	}

	if (import.meta.env[ENV_FLAG] === "1") {
		return true;
	}

	try {
		return new URLSearchParams(window.location.search).get(QUERY_KEY) === "1";
	} catch {
		return false;
	}
}

export async function attachNativePetSurfaceSpike({
	root,
	windowController,
	sampleSize = DEFAULT_SAMPLE_SIZE,
	frameDurationMs = DEFAULT_FRAME_DURATION_MS,
}: AttachNativePetSurfaceSpikeOptions): Promise<NativePetSurfaceSpikeSnapshot | null> {
	if (!shouldEnableNativePetSurfaceSpike()) {
		return null;
	}

	const image = resolveVisiblePetImage(root);
	if (!image) {
		return null;
	}

	const frames = await createNativePetSurfaceFrames(
		image,
		sampleSize,
		frameDurationMs,
	);
	const position = await windowController.getWindowOuterPosition();
	const scaleFactor = await windowController.getScaleFactor();
	const windowSize = await windowController.getWindowOuterSize?.();
	const x = position?.x ?? 128;
	const y = position?.y ?? 128;
	const centeredX = windowSize
		? Math.round(x + ((windowSize.width * scaleFactor) - frames[0].width) / 2)
		: x;
	const centeredY = windowSize
		? Math.round(y + ((windowSize.height * scaleFactor) - frames[0].height) / 2)
		: y;
	const snapshot = await openNativePetSurfaceSpike({
		x: centeredX,
		y: centeredY,
		alphaHitTestThreshold: 24,
		frames,
	});

	if (snapshot.supported && snapshot.visible) {
		await windowController.hideWindowTransient?.();
	}

	window.addEventListener("beforeunload", () => {
		void closeNativePetSurfaceSpike();
	}, { once: true });

	return snapshot;
}

export async function closeNativePetSurfaceSpike(): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("close_native_pet_surface_spike");
}

export async function readNativePetSurfaceSpikeSnapshot(): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("read_native_pet_surface_spike_snapshot");
}

async function openNativePetSurfaceSpike(
	request: NativePetSurfaceSpikeOpenRequest,
): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("open_native_pet_surface_spike", {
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

export async function createNativePetSurfaceFrames(
	image: HTMLImageElement,
	sampleSize: number,
	durationMs: number,
): Promise<NativePetSurfaceSpikeFrame[]> {
	await ensureImageDecoded(image);
	const plan = createNativePetSurfaceIdleFramePlan({
		naturalWidth: image.naturalWidth || sampleSize,
		naturalHeight: image.naturalHeight || sampleSize,
		sampleSize,
		frameCount: DEFAULT_IDLE_FRAME_COUNT,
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

function uint8ArrayToBase64(bytes: Uint8ClampedArray): string {
	let binary = "";
	const chunkSize = 0x8000;
	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		const chunk = bytes.subarray(offset, offset + chunkSize);
		binary += String.fromCharCode(...chunk);
	}

	return btoa(binary);
}
