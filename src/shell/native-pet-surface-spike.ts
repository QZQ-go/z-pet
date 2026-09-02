import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import { isWindowsTauriRuntime } from "../pet-app/runtime-environment";
import type { PetControlSurface } from "../pet-app/control-surface";
import {
	PET_FLIP_TRANSITION_MS,
	type PetRuntimeAnimationProjection,
} from "../runtime/pet-runtime-contract";
import type { PetRuntime } from "../runtime/pet-runtime";
import type { PetWindowController } from "./pet-window";

export interface NativePetDcompFrameStatistics {
	lastFrameTime: number;
	compositionRateNumerator: number;
	compositionRateDenominator: number;
	currentTime: number;
	timeFrequency: number;
	nextEstimatedFrameTime: number;
}

export interface NativePetSurfaceSpikeSnapshot {
	supported: boolean;
	visible: boolean;
	frameCount: number;
	attachedVisualCount: number;
	width: number;
	height: number;
	x: number;
	y: number;
	currentFrameIndex: number;
	rightClickCount: number;
	lastAppliedGeneration: number;
	timerTickCount: number;
	commitCount: number;
	surfaceSwapCount: number;
	engineRecoveryCount: number;
	staleUpdateDropCount: number;
	commitErrorCount: number;
	topmostEnforced: boolean;
	topmostWatchdogReassertCount: number;
	measurementElapsedMs: number;
	lastCommitIntervalMicros?: number;
	frontOpaquePixelCount?: number;
	backOpaquePixelCount?: number;
	frameStatistics?: NativePetDcompFrameStatistics;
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
	rendererSessionId: string;
	generation: number;
	x: number;
	y: number;
	width: number;
	height: number;
	frontRgbaBase64: string;
	backRgbaBase64: string;
	flipDurationMs: number;
	flipMode: NativePetDcompFlipMode;
	contentKey?: string;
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


interface NativePetDcompDisplayedFrameSize {
	width: number;
	height: number;
}

interface NativePetDcompRasterizedSurfaceInput {
	width: number;
	height: number;
	frontRgbaBase64: string;
	backRgbaBase64: string;
	diagnostics: NativePetDcompSurfaceInputDiagnostics;
}

export interface BoundedPromiseCache<T> {
	getOrCreate(key: string, create: () => Promise<T>): Promise<T>;
	clear(): void;
}

export function createBoundedPromiseCache<T>(limit: number): BoundedPromiseCache<T> {
	const entries = new Map<string, Promise<T>>();
	const capacity = Math.max(1, Math.floor(limit));

	return {
		getOrCreate(key, create): Promise<T> {
			const cached = entries.get(key);
			if (cached) {
				entries.delete(key);
				entries.set(key, cached);
				return cached;
			}

			let pending!: Promise<T>;
			pending = Promise.resolve()
				.then(create)
				.catch((error) => {
					if (entries.get(key) === pending) {
						entries.delete(key);
					}
					throw error;
				});
			entries.set(key, pending);
			while (entries.size > capacity) {
				const oldestKey = entries.keys().next().value;
				if (oldestKey === undefined) {
					break;
				}
				entries.delete(oldestKey);
			}
			return pending;
		},
		clear(): void {
			entries.clear();
		},
	};
}

interface AttachNativePetSurfaceSpikeOptions {
	root: HTMLElement;
	windowController: PetWindowController;
	runtime: PetRuntime;
	controlSurface: PetControlSurface;
	projection?: PetRuntimeAnimationProjection;
}



interface NativePetSurfacePositionInput {
	hostPosition: { x: number; y: number } | null | undefined;
	hostSize?: { width: number; height: number } | null;
	scaleFactor: number;
	surfaceSize: { width: number; height: number };
}

export interface LatestWinsProjectionCoordinator {
	enqueue(projection: PetRuntimeAnimationProjection): void;
	refresh(projection: PetRuntimeAnimationProjection): void;
	dispose(): void;
	waitForIdle(): Promise<void>;
}

interface PendingProjectionWork {
	projection: PetRuntimeAnimationProjection;
	revision: number;
}

export function createLatestWinsProjectionCoordinator(
	initialGeneration: number,
	process: (
		projection: PetRuntimeAnimationProjection,
		isCurrent: () => boolean,
	) => Promise<void>,
	onError: (error: unknown) => void = () => {},
): LatestWinsProjectionCoordinator {
	let latestGeneration = initialGeneration;
	let latestRevision = 0;
	let pending: PendingProjectionWork | null = null;
	let draining = false;
	let disposed = false;
	let idleResolvers: Array<() => void> = [];

	const finishIdle = (): void => {
		if (draining || pending) {
			return;
		}
		const resolvers = idleResolvers;
		idleResolvers = [];
		for (const resolve of resolvers) {
			resolve();
		}
	};

	const drain = async (): Promise<void> => {
		if (draining || disposed) {
			return;
		}
		draining = true;
		try {
			while (!disposed && pending) {
				const work = pending;
				pending = null;
				await process(
					work.projection,
					() =>
						!disposed &&
						work.projection.generation === latestGeneration &&
						work.revision === latestRevision,
				);
			}
		} catch (error) {
			onError(error);
		} finally {
			draining = false;
			if (!disposed && pending) {
				void drain();
			} else {
				finishIdle();
			}
		}
	};

	const schedule = (projection: PetRuntimeAnimationProjection): void => {
		latestRevision += 1;
		pending = { projection, revision: latestRevision };
		void drain();
	};

	return {
		enqueue(projection): void {
			if (disposed || projection.generation <= latestGeneration) {
				return;
			}
			latestGeneration = projection.generation;
			schedule(projection);
		},
		refresh(projection): void {
			if (disposed || projection.generation !== latestGeneration) {
				return;
			}
			schedule(projection);
		},
		dispose(): void {
			disposed = true;
			latestRevision += 1;
			pending = null;
			finishIdle();
		},
		waitForIdle(): Promise<void> {
			if (!draining && !pending) {
				return Promise.resolve();
			}
			return new Promise((resolve) => idleResolvers.push(resolve));
		},
	};
}

const QUERY_KEY = "nativePetSurface";
const ENV_FLAG = "VITE_ZPET_NATIVE_SURFACE_SPIKE";
const DCOMP_RENDERER_SESSION_ID =
	globalThis.crypto?.randomUUID?.() ??
	`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function resolveNativePetSurfacePosition({
	hostPosition,
	hostSize,
	scaleFactor,
	surfaceSize,
}: NativePetSurfacePositionInput): { x: number; y: number } {
	const x = hostPosition?.x ?? 128;
	const y = hostPosition?.y ?? 128;

	if (!hostSize) {
		return { x, y: y - BREATHING_HEADROOM_PX };
	}

	return {
		x: Math.round(x + ((hostSize.width * scaleFactor) - surfaceSize.width) / 2),
		y: Math.round(y + ((hostSize.height * scaleFactor) - surfaceSize.height) / 2),
	};
}
export const DEFAULT_DCOMP_FLIP_DURATION_MS = PET_FLIP_TRANSITION_MS;
const FRAME_HORIZONTAL_PADDING_PX = 4;
const BREATHING_HEADROOM_PX = 10;
const FRAME_VERTICAL_PADDING_PX = FRAME_HORIZONTAL_PADDING_PX + BREATHING_HEADROOM_PX;
const DCOMP_SURFACE_CACHE_LIMIT = 4;
// native 侧内容缓存容量与 src-tauri 的 SURFACE_CONTENT_CACHE_LIMIT 保持一致：
// JS 只记录“已上传过”的 key，native 真正持有解码后的像素内容。
const DCOMP_UPLOADED_CONTENT_KEY_LIMIT = 8;
const DCOMP_CONTENT_CACHE_MISS_MESSAGE = "content cache miss";
const dcompSurfaceCache = createBoundedPromiseCache<NativePetDcompRasterizedSurfaceInput>(
	DCOMP_SURFACE_CACHE_LIMIT,
);
const dcompUploadedContentKeys = new Set<string>();

function rememberUploadedDcompContentKey(key: string): void {
	dcompUploadedContentKeys.delete(key);
	dcompUploadedContentKeys.add(key);
	while (dcompUploadedContentKeys.size > DCOMP_UPLOADED_CONTENT_KEY_LIMIT) {
		const oldest = dcompUploadedContentKeys.values().next().value;
		if (oldest === undefined) {
			break;
		}
		dcompUploadedContentKeys.delete(oldest);
	}
}

// FNV-1a 64-bit：给每次像素载荷一个稳定且紧凑的内容标识，native 据此缓存
// 解码后的纹理数据，相同素材对的重复 projection 不再重传约 6MB base64。
function hashDcompSurfaceContentKey(input: string): string {
	let hash = 0xcbf29ce484222325n;
	const prime = 0x100000001b3n;
	const mask = 0xffffffffffffffffn;
	for (let index = 0; index < input.length; index += 1) {
		hash = ((hash ^ BigInt(input.charCodeAt(index))) * prime) & mask;
	}
	return hash.toString(16);
}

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
	controlSurface,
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
	const subjectFrame = root.querySelector<HTMLElement>("[data-pet-subject-frame]") ?? image;
	const displayedFrameSize = resolveDcompDisplayedFrameSize(subjectFrame);
	const surfaceSize = await createNativePetDcompSurfaceFlipInput({
		frontSrc: initialFrontSrc,
		backSrc: initialBackSrc,
		sampleSize: Math.max(displayedFrameSize.width, displayedFrameSize.height),
		frameWidth: displayedFrameSize.width,
		frameHeight: displayedFrameSize.height,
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
		rendererSessionId: DCOMP_RENDERER_SESSION_ID,
		generation: projection.generation,
		x: nativePosition.x,
		y: nativePosition.y,
	});

	let detachDcompInteractions: (() => void) | null = null;
	if (snapshot.supported) {
			detachDcompInteractions = attachNativePetDcompSurfaceInteractions({
				root,
				windowController,
				runtime,
				controlSurface,
				petImage: image,
			projection: runtime.getAnimationProjection(),
			appliedGeneration: snapshot.lastAppliedGeneration,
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
	controlSurface,
	petImage,
	projection,
	appliedGeneration,
	flipDurationMs,
}: {
	root: HTMLElement;
	windowController: PetWindowController;
	runtime: PetRuntime;
	controlSurface: PetControlSurface;
	petImage: HTMLImageElement;
	projection: PetRuntimeAnimationProjection;
	appliedGeneration: number;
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
	const projectionCoordinator = createLatestWinsProjectionCoordinator(
		appliedGeneration,
		async (nextProjection, isCurrent) => {
				const subjectFrame =
					root.querySelector<HTMLElement>("[data-pet-subject-frame]") ?? petImage;
				const displayedFrameSize = resolveDcompDisplayedFrameSize(subjectFrame);
				const [input, [hostPosition, scaleFactor, windowSize]] = await Promise.all([
					createNativePetDcompSurfaceFlipInput({
						frontSrc: nextProjection.frontSrc,
						backSrc: nextProjection.backSrc,
						sampleSize: Math.max(displayedFrameSize.width, displayedFrameSize.height),
						frameWidth: displayedFrameSize.width,
						frameHeight: displayedFrameSize.height,
					flipDurationMs,
					flipMode: resolveDcompFlipModeForProjection(nextProjection),
				}),
				Promise.all([
					windowController.getWindowOuterPosition(),
					windowController.getScaleFactor(),
					windowController.getWindowOuterSize?.() ?? Promise.resolve(null),
				]),
			]);
			if (!isCurrent()) {
				return;
			}
			const nativePosition = resolveNativePetSurfacePosition({
				hostPosition,
				hostSize: windowSize,
				scaleFactor,
				surfaceSize: { width: input.width, height: input.height },
			});
			if (!isCurrent()) {
				return;
			}
			await openNativePetDcompSurfaceSpike({
				...input,
				rendererSessionId: DCOMP_RENDERER_SESSION_ID,
				generation: nextProjection.generation,
				x: nativePosition.x,
				y: nativePosition.y,
			});
		},
	);
	disposers.push(() => projectionCoordinator.dispose());
	projectionCoordinator.enqueue(projection);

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
			if (
				!nextProjection ||
				typeof nextProjection.generation !== "number" ||
				nextProjection.generation <= latestProjection.generation
			) {
				return;
			}
			latestProjection = nextProjection;
			projectionCoordinator.enqueue(nextProjection);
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



	// DComp 右键只转发坐标；菜单仍由 WebView 宿主渲染，保证视觉与 action model
	// 完全一致。打开期间 DComp 降到 HWND_NOTOPMOST，让宿主窗口（及菜单）盖到
	// 桌宠上方；菜单关闭后恢复锁定。置顶锁暂停期间桌宠输入会被宿主遮住，因此
	// 暂停会话绝不允许泄漏：关闭事件丢失或打开流程中途失败时由安全网定时器
	// 强制恢复，避免出现“桌宠无法点击/拖拽/右键”的卡死态。
		const CONTEXT_MENU_Z_ORDER_LEAK_GUARD_MS = 30_000;
		let contextMenuZOrderSuspended = false;
		let contextMenuZOrderLeakGuardTimer: number | null = null;
		let contextMenuZOrderOperation: Promise<void> = Promise.resolve();
		let contextMenuOpenRequestId = 0;
		const enqueueContextMenuZOrder = (topmost: boolean): Promise<void> => {
			const operation = contextMenuZOrderOperation
				.catch(() => {})
				.then(async () => {
					await setNativePetDcompSurfaceZOrder(topmost);
				});
			contextMenuZOrderOperation = operation.catch(() => {});
			return operation;
		};
		const clearContextMenuZOrderLeakGuard = (): void => {
			if (contextMenuZOrderLeakGuardTimer !== null) {
				window.clearTimeout(contextMenuZOrderLeakGuardTimer);
				contextMenuZOrderLeakGuardTimer = null;
			}
		};
		const armContextMenuZOrderLeakGuard = (): void => {
			clearContextMenuZOrderLeakGuard();
			contextMenuZOrderLeakGuardTimer = window.setTimeout(() => {
				contextMenuZOrderLeakGuardTimer = null;
				if (contextMenuZOrderSuspended) {
					armContextMenuZOrderLeakGuard();
				}
			}, CONTEXT_MENU_Z_ORDER_LEAK_GUARD_MS);
		};
		const restoreContextMenuZOrder = (): void => {
			contextMenuOpenRequestId += 1;
			clearContextMenuZOrderLeakGuard();
			if (!contextMenuZOrderSuspended) {
				return;
			}
			contextMenuZOrderSuspended = false;
			void enqueueContextMenuZOrder(true);
		};
		disposers.push(
			controlSurface.onContextMenuVisibilityChange((isOpen) => {
				if (!isOpen) {
					restoreContextMenuZOrder();
				}
			}),
		);
		disposers.push(() => {
			clearContextMenuZOrderLeakGuard();
			restoreContextMenuZOrder();
		});
		void listen<{ x: number; y: number }>(
			"native-pet-dcomp-surface:right-click",
			(event) => {
				void (async () => {
					const requestId = ++contextMenuOpenRequestId;
					try {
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
						if (!contextMenuZOrderSuspended) {
							contextMenuZOrderSuspended = true;
							armContextMenuZOrderLeakGuard();
							await enqueueContextMenuZOrder(false);
						}
						if (requestId !== contextMenuOpenRequestId || !contextMenuZOrderSuspended) {
							return;
						}
						await windowController.raiseWindow?.();
						await windowController.focusWindow();
						if (requestId !== contextMenuOpenRequestId || !contextMenuZOrderSuspended) {
							return;
						}
						controlSurface.openContextMenuAt({
							x: Math.round(clientX),
							y: Math.round(clientY),
						});
					} catch (error) {
						// 打开流程失败时关闭事件可能永远不会到来；同时取消本次
						// 请求，保证下一次右键可以重新建立完整会话。
						if (requestId === contextMenuOpenRequestId) {
							restoreContextMenuZOrder();
						}
						if (import.meta.env.DEV) {
							console.debug("[native-pet-dcomp] context menu open failed", error);
						}
					}
				})();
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
			projectionCoordinator.refresh(latestProjection);
		}, 250);
	});
		resizeObserver.observe(
			root.querySelector<HTMLElement>("[data-pet-subject-frame]") ?? petImage,
		);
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

export async function setNativePetDcompSurfaceZOrder(
	topmost: boolean,
): Promise<NativePetSurfaceSpikeSnapshot> {
	return invoke<NativePetSurfaceSpikeSnapshot>("set_native_pet_dcomp_surface_zorder", {
		topmost,
	});
}

// 导出供回归测试直接验证内容缓存行为；生产路径由 attach/coordinator 调用。
export async function openNativePetDcompSurfaceSpike(
	request: NativePetDcompSurfaceSpikeOpenRequest,
): Promise<NativePetSurfaceSpikeSnapshot> {
	const contentKey = request.contentKey;
	if (contentKey && dcompUploadedContentKeys.has(contentKey)) {
		try {
			return await invoke<NativePetSurfaceSpikeSnapshot>(
				"open_native_pet_dcomp_surface_spike",
				{
					request: { ...request, frontRgbaBase64: "", backRgbaBase64: "" },
				},
			);
		} catch (error) {
			if (!String(error).includes(DCOMP_CONTENT_CACHE_MISS_MESSAGE)) {
				throw error;
			}
			// native 内容缓存被淘汰（例如 Vite 热更新后 JS 仍记得旧 key）：
			// 忘记该 key，下面携带完整像素重传。
			dcompUploadedContentKeys.delete(contentKey);
		}
	}

	const snapshot = await invoke<NativePetSurfaceSpikeSnapshot>(
		"open_native_pet_dcomp_surface_spike",
		{ request },
	);
	if (contentKey) {
		rememberUploadedDcompContentKey(contentKey);
	}
	return snapshot;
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
	frameWidth,
	frameHeight,
	flipDurationMs,
	flipMode,
}: {
	frontSrc: string;
	backSrc: string;
	sampleSize: number;
	frameWidth: number;
	frameHeight: number;
	flipDurationMs: number;
	flipMode: NativePetDcompFlipMode;
}): Promise<
	Omit<
		NativePetDcompSurfaceSpikeOpenRequest,
		"rendererSessionId" | "generation" | "x" | "y"
	>
> {
	const flipSmoke = import.meta.env.VITE_ZPET_DCOMP_FLIP_SMOKE === "1";
	const flipEnabled = flipMode !== "static" || flipSmoke;
	const cacheKey = JSON.stringify([
		frontSrc,
		backSrc,
		sampleSize,
		frameWidth,
		frameHeight,
		flipEnabled,
	]);
	const surfaceInput = await dcompSurfaceCache.getOrCreate(cacheKey, async () => {
		const [frontImage, backImage] = await Promise.all([
			loadImageElement(frontSrc),
			loadImageElement(backSrc),
		]);
			// Keep the complete source image here. The native surface is a stable subject-frame
			// sized viewport; cropping transparent pixels would make each asset redefine the
			// viewport and cause visible size jumps when the action changes.
			const frontSource = createFlipImageSource(frontImage);
			const backSource = createFlipImageSource(backImage);
			const plan = createNativePetDcompSurfacePlan({
				frontWidth: frontSource.width,
				frontHeight: frontSource.height,
				backWidth: backSource.width,
				backHeight: backSource.height,
				sampleSize,
				frameWidth,
				frameHeight,
				flip: flipEnabled,
			});
		const frontSurface = rasterizeDcompFlipSurface(frontSource, plan);
		const backSurface = rasterizeDcompFlipSurface(backSource, plan);

		return {
			width: frontSurface.width,
			height: frontSurface.height,
			frontRgbaBase64: uint8ArrayToBase64(frontSurface.rgba),
			backRgbaBase64: uint8ArrayToBase64(backSurface.rgba),
			diagnostics: {
				frontOpaquePixelCount: frontSurface.opaquePixelCount,
				backOpaquePixelCount: backSurface.opaquePixelCount,
			},
		};
	});

	return {
		...surfaceInput,
		flipDurationMs,
		flipMode,
		contentKey: hashDcompSurfaceContentKey(cacheKey),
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
// DComp 表面采样框取稳定 subject frame 的实际显示尺寸（物理像素）：动作层
// transform 与素材透明边界都不参与尺寸决策，避免投影刷新时伴随窗被重设大小。
export function resolveDcompDisplayedFrameSize(
	frame: { getBoundingClientRect(): DOMRect },
): NativePetDcompDisplayedFrameSize {
	const rect = frame.getBoundingClientRect();
	const dpr = window.devicePixelRatio || 1;
	return {
		width: Math.max(64, Math.min(1024, Math.round(rect.width * dpr))),
		height: Math.max(64, Math.min(1024, Math.round(rect.height * dpr))),
	};
}

// DComp 专用表面画布尺寸：窗口透明区域是点击死区（HTTRANSPARENT 只对同线程
// 下层窗口生效），所以 surface 始终贴紧绘制框。翻牌只绕 Y 轴旋转，投影宽度不会达到
// 二维对角线；透视产生的少量外扩由固定 padding 与原生侧的深度约束吸收。
export function createNativePetDcompSurfacePlan({
	frontWidth,
	frontHeight,
	backWidth,
	backHeight,
	sampleSize,
	frameWidth,
	frameHeight,
	flip,
}: {
	frontWidth: number;
	frontHeight: number;
	backWidth: number;
	backHeight: number;
	sampleSize: number;
	frameWidth?: number;
	frameHeight?: number;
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
	const hasFixedFrame =
		typeof frameWidth === "number" &&
		typeof frameHeight === "number" &&
		Number.isFinite(frameWidth) &&
		Number.isFinite(frameHeight);
	const frameW = hasFixedFrame
		? Math.max(64, Math.min(1024, Math.round(frameWidth)))
		: 0;
	const frameH = hasFixedFrame
		? Math.max(64, Math.min(1024, Math.round(frameHeight)))
		: 0;
	const scale = hasFixedFrame
		? Math.min(1, frameW / unionW, frameH / unionH)
		: Math.min(1, sampleSize / Math.max(unionW, unionH));
	const drawWidth = Math.max(1, Math.round((flip ? unionW : frontW) * scale));
	const drawHeight = Math.max(1, Math.round((flip ? unionH : frontH) * scale));
	const width = (hasFixedFrame ? frameW : drawWidth) + FRAME_HORIZONTAL_PADDING_PX * 2;
	const height = (hasFixedFrame ? frameH : drawHeight) + FRAME_VERTICAL_PADDING_PX * 2;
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




function createFlipImageSource(
	image: HTMLImageElement,
): NativePetSurfaceFlipImageSource {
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

	return {
		canvas,
		width,
		height,
	};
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
