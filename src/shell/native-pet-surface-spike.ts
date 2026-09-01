import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import { isWindowsTauriRuntime } from "../pet-app/runtime-environment";
import type { PetRuntimeAnimationProjection } from "../runtime/pet-runtime-contract";
import type { PetRuntime } from "../runtime/pet-runtime";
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

type NativePetDcompFlipMode = "static" | "once" | "loop";

interface NativePetDcompSurfaceSpikeOpenRequest {
	x: number;
	y: number;
	width: number;
	height: number;
	frontRgbaBase64: string;
	backRgbaBase64: string;
	flipDurationMs: number;
	flipMode: NativePetDcompFlipMode;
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


interface AttachNativePetSurfaceSpikeOptions {
	root: HTMLElement;
	windowController: PetWindowController;
	runtime: PetRuntime;
	projection?: PetRuntimeAnimationProjection;
}



interface NativePetSurfacePositionInput {
	hostPosition: { x: number; y: number } | null | undefined;
	hostSize?: { width: number; height: number } | null;
	scaleFactor: number;
	surfaceSize: { width: number; height: number };
}

const QUERY_KEY = "nativePetSurface";
const ENV_FLAG = "VITE_ZPET_NATIVE_SURFACE_SPIKE";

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
const DEFAULT_DCOMP_FLIP_DURATION_MS = 900;
const FRAME_PADDING_PX = 4;
const FLIP_ALPHA_BOUNDS_THRESHOLD = 12;

type NativePetSurfaceSpikeMode = "dcomp";

export function isDcompNativePetSurfaceSpikeMode(): boolean {
	return resolveNativePetSurfaceSpikeMode() === "dcomp";
}

export function shouldEnableNativePetSurfaceSpike(): boolean {
	return resolveNativePetSurfaceSpikeMode() !== null;
}


function resolveNativePetSurfaceSpikeMode(): NativePetSurfaceSpikeMode | null {
	if (!import.meta.env.DEV || !isWindowsTauriRuntime()) {
		return null;
	}

	const envValue = import.meta.env[ENV_FLAG];
	if (envValue === "dcomp") {
		return "dcomp";
	}

	try {
		const queryValue = new URLSearchParams(window.location.search).get(QUERY_KEY);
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
	runtime,
}: AttachNativePetSurfaceSpikeOptions): Promise<NativePetSurfaceSpikeSnapshot | null> {
	const spikeMode = resolveNativePetSurfaceSpikeMode();
	if (!spikeMode) {
		return null;
	}
	const image = resolveVisiblePetImage(root);
	if (!image) {
		return null;
	}

	const projection = runtime.getAnimationProjection();
	const initialFrontSrc =
		projection.frontSrc ||
		image.currentSrc ||
		image.src ||
		DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle;
	const initialBackSrc = projection.backSrc || initialFrontSrc;
	const initialFlipMode = resolveDcompFlipModeForProjection(projection);
	const surfaceSize = await createNativePetDcompSurfaceFlipInput({
		frontSrc: initialFrontSrc,
		backSrc: initialBackSrc,
		sampleSize: resolveDcompDisplayedSampleSize(image),
		flipDurationMs: DEFAULT_DCOMP_FLIP_DURATION_MS,
		flipMode: initialFlipMode,
	});
	const position = await windowController.getWindowOuterPosition();
	const scaleFactor = await windowController.getScaleFactor();
	const windowSize = await windowController.getWindowOuterSize?.();
	const nativePosition = resolveNativePetSurfacePosition({
		hostPosition: position,
		hostSize: windowSize,
		scaleFactor,
		surfaceSize: {
			width: surfaceSize.width,
			height: surfaceSize.height,
		},
	});
	const snapshot = await openNativePetDcompSurfaceSpike({
		...surfaceSize,
		x: nativePosition.x,
		y: nativePosition.y,
	});

	let detachDcompInteractions: (() => void) | null = null;
	if (snapshot.supported) {
		detachDcompInteractions = attachNativePetDcompSurfaceInteractions({
			root,
			windowController,
			runtime,
			petImage: image,
			projection,
			flipDurationMs: DEFAULT_DCOMP_FLIP_DURATION_MS,
		});
	}

	window.addEventListener(
		"beforeunload",
		() => {
			detachDcompInteractions?.();
			void closeNativePetDcompSurfaceSpike();
		},
		{ once: true },
	);


	return snapshot;
}

// DComp 伴随窗的 WebView 交互接线：隐藏 WebView 宠物视觉（只留 DComp 那只，
// 带观察者自愈）+ 原生菜单动作转发 + 调整大小跟随（观察 pet 图显示尺寸，
// 按新尺寸重光栅化并居中锚定更新窗口，避免 Route A 预烘焙帧路线的 resize 问题）。
function attachNativePetDcompSurfaceInteractions({
	root,
	windowController,
	runtime,
	petImage,
	projection,
	flipDurationMs,
}: {
	root: HTMLElement;
	windowController: PetWindowController;
	runtime: PetRuntime;
	petImage: HTMLImageElement;
	projection: PetRuntimeAnimationProjection;
	flipDurationMs: number;
}): () => void {
	const disposers: Array<() => void> = [];

	// 只隐藏 WebView 宠物的视觉（保留布局与菜单宿主），屏幕上仅剩 DComp 那只；
	// 运行时可能在套组图加载后重建 pet-card，用观察者持续重应用。
	const applyPetCardHidden = (): void => {
		const card = root.querySelector<HTMLElement>(".pet-card");
		if (card && card.style.visibility !== "hidden") {
			card.style.visibility = "hidden";
		}
	};
	applyPetCardHidden();
	const cardObserver = new MutationObserver(applyPetCardHidden);
	cardObserver.observe(root, { childList: true, subtree: true });
	disposers.push(() => {
		cardObserver.disconnect();
		const card = root.querySelector<HTMLElement>(".pet-card");
		if (card) {
			card.style.visibility = "";
		}
	});

	// 隐藏动作会同时藏起宿主与 DComp 窗；托盘“显示桌宠”只恢复宿主，这里
	// 监听宿主重新可见并同步恢复 DComp 显示窗（DComp 才是可见的宠物层）。
	void windowController.onVisibilityChanged?.((visible) => {
		if (visible) {
			void invoke("show_native_pet_dcomp_surface_spike").catch(() => {});
		}
	}).then((unlisten) => disposers.push(unlisten)).catch(() => {});

	let latestProjection = projection;
	let rasterGeneration = projection.generation;
	const rerasterizeDcompSurface = (
		nextProjection: PetRuntimeAnimationProjection,
	): void => {
		if (nextProjection.generation < rasterGeneration) {
			return;
		}
		rasterGeneration = nextProjection.generation;
		latestProjection = nextProjection;
		void (async () => {
			const rect = petImage.getBoundingClientRect();
			const input = await createNativePetDcompSurfaceFlipInput({
				frontSrc: nextProjection.frontSrc,
				backSrc: nextProjection.backSrc,
					sampleSize: Math.max(
						64,
						Math.min(
							1024,
							Math.round(
								Math.max(rect.width, rect.height) *
									(window.devicePixelRatio || 1),
							),
						),
					),

				flipDurationMs,
				flipMode: resolveDcompFlipModeForProjection(nextProjection),
			});
			if (nextProjection.generation !== rasterGeneration) {
				return;
			}
			const [hostPosition, scaleFactor, windowSize] = await Promise.all([
				windowController.getWindowOuterPosition(),
				windowController.getScaleFactor(),
				windowController.getWindowOuterSize?.() ?? Promise.resolve(null),
			]);
			const nativePosition = resolveNativePetSurfacePosition({
				hostPosition,
				hostSize: windowSize,
				scaleFactor,
				surfaceSize: { width: input.width, height: input.height },
			});
			await openNativePetDcompSurfaceSpike({
				...input,
				x: nativePosition.x,
				y: nativePosition.y,
			});
		})();
	};

	void listen<{ x: number; y: number }>(
		"native-pet-dcomp-surface:left-click",
		(event) => {
			void (async () => {
				const [origin, scaleFactor] = await Promise.all([
					windowController.getWindowOuterPosition(),
					windowController.getScaleFactor(),
				]);
				const scale = scaleFactor || window.devicePixelRatio || 1;
				const clientX = origin
					? (event.payload.x - origin.x) / scale
					: event.payload.x / scale;
				const clientY = origin
					? (event.payload.y - origin.y) / scale
					: event.payload.y / scale;
				await runtime.dispatchClickAtPoint({
					x: Math.round(clientX),
					y: Math.round(clientY),
				});
			})();
		},
	).then((unlisten) => disposers.push(unlisten));

	const projectionListener = (event: Event): void => {
			const nextProjection = (event as CustomEvent<PetRuntimeAnimationProjection>).detail;
			if (!nextProjection || typeof nextProjection.generation !== "number") {
				return;
			}
			rerasterizeDcompSurface(nextProjection);
		};
	window.addEventListener(
		"dcomp-animation-projection-changed",
		projectionListener,
	);
	disposers.push(() =>
		window.removeEventListener(
			"dcomp-animation-projection-changed",
			projectionListener,
		),
	);



	// Rust 侧弹原生菜单（定位精确、独立置顶）；选中后在此点击 WebView 菜单的
	// 对应隐藏按钮，复用应用全部既有动作逻辑（聊天/控制台/省电/调整大小/隐藏/关闭）。
	void listen<{ id: string }>(
		"native-pet-dcomp-surface:menu-action",
		(event) => {
			const action = root.querySelector<HTMLElement>(
				`.pet-context-menu [data-action="${event.payload.id}"]`,
			);
			action?.click();
		},
	).then((unlisten) => disposers.push(unlisten));

	let resizeRefreshTimer: number | null = null;
	let lastObservedDisplayEdge: number | null = null;
	const resizeObserver = new ResizeObserver((entries) => {
		const entry = entries[entries.length - 1];
		if (!entry) {
			return;
		}
		const displayEdge = Math.max(entry.contentRect.width, entry.contentRect.height);
		// 首次回调只是记录基线（attach 已按当前尺寸光栅化）；小于 8px 的
		// 抖动视为噪声，不触发重光栅化。
		if (lastObservedDisplayEdge === null) {
			lastObservedDisplayEdge = displayEdge;
			return;
		}
		if (Math.abs(displayEdge - lastObservedDisplayEdge) < 8) {
			return;
		}
		lastObservedDisplayEdge = displayEdge;
		if (resizeRefreshTimer !== null) {
			window.clearTimeout(resizeRefreshTimer);
		}
		resizeRefreshTimer = window.setTimeout(() => {
			resizeRefreshTimer = null;
			void refreshDcompSurfaceAfterResize({
				projection: latestProjection,
				flipDurationMs,
				displayedRect: entry.contentRect,
			});
		}, 250);
	});
	resizeObserver.observe(petImage);
	disposers.push(() => {
		if (resizeRefreshTimer !== null) {
			window.clearTimeout(resizeRefreshTimer);
		}
		resizeObserver.disconnect();
	});

	return () => {
		for (const dispose of disposers) {
			dispose();
		}
	};
}

async function refreshDcompSurfaceAfterResize({
	projection,
	flipDurationMs,
	displayedRect,
}: {
	projection: PetRuntimeAnimationProjection;
	flipDurationMs: number;
	displayedRect: DOMRectReadOnly;
}): Promise<void> {
	const dpr = window.devicePixelRatio || 1;
	const sampleSize = Math.max(
		64,
		Math.min(
			1024,
			Math.round(
				Math.max(displayedRect.width, displayedRect.height) * dpr,
			),
		),
	);
	const snapshot = await readNativePetDcompSurfaceSpikeSnapshot().catch(() => null);
	if (!snapshot?.supported || !snapshot.visible) {
		return;
	}
	const input = await createNativePetDcompSurfaceFlipInput({
		frontSrc: projection.frontSrc,
		backSrc: projection.backSrc,
		sampleSize,
		flipDurationMs,
		flipMode: resolveDcompFlipModeForProjection(projection),
	});
	await openNativePetDcompSurfaceSpike({
		...input,
		x: snapshot.x + Math.round((snapshot.width - input.width) / 2),
		y: snapshot.y + Math.round((snapshot.height - input.height) / 2),
	});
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












async function createNativePetDcompSurfaceFlipInput({
	frontSrc,
	backSrc,
	sampleSize,
	flipDurationMs,
	flipMode,
}: {
	frontSrc: string;
	backSrc: string;
	sampleSize: number;
	flipDurationMs: number;
	flipMode: NativePetDcompFlipMode;
}): Promise<Omit<NativePetDcompSurfaceSpikeOpenRequest, "x" | "y">> {
	const [frontImage, backImage] = await Promise.all([
		loadImageElement(frontSrc),
		loadImageElement(backSrc),
	]);
	const frontSource = createFlipImageSource(frontImage);
	const backSource = createFlipImageSource(backImage);
	const flipSmoke = import.meta.env.VITE_ZPET_DCOMP_FLIP_SMOKE === "1";
	const flipEnabled = flipMode !== "static" || flipSmoke;
	const plan = createNativePetDcompSurfacePlan({
		frontWidth: frontSource.width,
		frontHeight: frontSource.height,
		backWidth: backSource.width,
		backHeight: backSource.height,
		sampleSize,
		flip: flipEnabled,
	});

	const frontSurface = rasterizeDcompFlipSurface(frontSource, plan);
	const backSurface = rasterizeDcompFlipSurface(backSource, plan);

	return {
		width: frontSurface.width,
		height: frontSurface.height,
		frontRgbaBase64: uint8ArrayToBase64(frontSurface.rgba),
		backRgbaBase64: uint8ArrayToBase64(backSurface.rgba),
		flipDurationMs,
		flipMode,
		diagnostics: {
			frontOpaquePixelCount: frontSurface.opaquePixelCount,
			backOpaquePixelCount: backSurface.opaquePixelCount,
		},
	};
}
export function resolveDcompFlipModeForProjection(
	projection: PetRuntimeAnimationProjection,
): NativePetDcompFlipMode {
	if (import.meta.env.VITE_ZPET_DCOMP_FLIP_SMOKE === "1") {
		return "loop";
	}

	return projection.transition === "flip" ? "once" : "static";
}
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

// DComp 表面采样尺寸取宠物图的实际显示尺寸（物理像素）：让 DComp sprite 与
// WebView 卡片矩形对齐——运行时的光标交互同步按卡片矩形判定窗口可交互性，
// 尺寸错位会在两矩形差集处形成"透明死区"（点击既不命中桌宠也穿不透）。
export function resolveDcompDisplayedSampleSize(
	image: { getBoundingClientRect(): DOMRect },
): number {
	const rect = image.getBoundingClientRect();
	const dpr = window.devicePixelRatio || 1;
	return Math.max(64, Math.min(1024, Math.round(Math.max(rect.width, rect.height) * dpr)));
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
