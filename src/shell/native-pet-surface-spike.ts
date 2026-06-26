import { invoke } from "@tauri-apps/api/core";
import { isWindowsTauriRuntime } from "../pet-app/runtime-environment";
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

interface NativePetSurfaceSpikeFrame {
	width: number;
	height: number;
	durationMs: number;
	rgbaBase64: string;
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
const DEFAULT_FRAME_DURATION_MS = 100;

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

	const [frameA, frameB] = await createNativePetSurfaceFrames(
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
		? Math.round(x + ((windowSize.width * scaleFactor) - frameA.width) / 2)
		: x;
	const centeredY = windowSize
		? Math.round(y + ((windowSize.height * scaleFactor) - frameA.height) / 2)
		: y;
	const snapshot = await openNativePetSurfaceSpike({
		x: centeredX,
		y: centeredY,
		alphaHitTestThreshold: 24,
		frames: [frameA, frameB],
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

async function createNativePetSurfaceFrames(
	image: HTMLImageElement,
	sampleSize: number,
	durationMs: number,
): Promise<[NativePetSurfaceSpikeFrame, NativePetSurfaceSpikeFrame]> {
	await ensureImageDecoded(image);
	const baseFrame = rasterizeImage(image, sampleSize, 0);
	const liftedFrame = rasterizeImage(image, sampleSize, -4);

	return [
		{ ...baseFrame, durationMs },
		{ ...liftedFrame, durationMs },
	];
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

function rasterizeImage(
	image: HTMLImageElement,
	maxSize: number,
	offsetY: number,
): Omit<NativePetSurfaceSpikeFrame, "durationMs"> {
	const naturalWidth = image.naturalWidth || maxSize;
	const naturalHeight = image.naturalHeight || maxSize;
	const scale = Math.min(1, maxSize / Math.max(naturalWidth, naturalHeight));
	const width = Math.max(1, Math.round(naturalWidth * scale));
	const height = Math.max(1, Math.round(naturalHeight * scale));
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		throw new Error("Canvas 2D context is not available");
	}

	context.clearRect(0, 0, width, height);
	context.drawImage(image, 0, offsetY, width, height);
	const rgba = context.getImageData(0, 0, width, height).data;

	return {
		width,
		height,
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
