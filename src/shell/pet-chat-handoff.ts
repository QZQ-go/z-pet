import type { UnlistenFn } from "@tauri-apps/api/event";
import { cancelChatRuntimeHandoff, emitAuthenticatedChatEvent, listenAuthenticatedChatEvent } from './pet-chat-event-relay';
import { LogicalPosition, LogicalSize } from "@tauri-apps/api/dpi";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import {
	PET_CHAT_MAIN_WINDOW_LABEL,
	PET_CHAT_WINDOW_LABEL,
	type PetChatTransportWindowLabel,
} from "../chat/pet-chat-action-transport";
import type { LocalDiagnosticPayload } from "../diagnostics/local-diagnostics";
import {
	tauriPetVisibilityReasonController,
	type PetVisibilityReasonController,
} from "./pet-visibility-reason";
import { isPetChatWindowVisibilityPayload, PET_CHAT_WINDOW_HIDDEN_EVENT } from "./pet-chat-window-visibility";

export const PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT =
	"z-pet://chat/companion-stage-requested";
export const PET_CHAT_COMPANION_STAGE_READY_EVENT =
	"z-pet://chat/companion-stage-ready";
export const PET_CHAT_COMPANION_STAGE_FAILED_EVENT =
	"z-pet://chat/companion-stage-failed";
export const PET_CHAT_COMPANION_STAGE_CLOSING_EVENT =
	"z-pet://chat/companion-stage-closing";
export const PET_CHAT_COMPANION_STAGE_READY_TIMEOUT_MS = 8_000;

export type PetChatHandoffState =
	| "desktop"
	| "chatDocking"
	| "chatDocked"
	| "chatUndocking";

export interface PetChatCompanionStageEventPayload {
	handoffId: string;
	sourceWindow?: PetChatTransportWindowLabel;
	targetWindow?: PetChatTransportWindowLabel;
	reason?: string;
}

export function isPetChatCompanionStageRequestPayload(
	value: unknown,
): value is PetChatCompanionStageRequestPayload {
	return (
		typeof value === "object"
		&& value !== null
		&& (value as Partial<PetChatCompanionStageRequestPayload>).sourceWindow === PET_CHAT_MAIN_WINDOW_LABEL
		&& (value as Partial<PetChatCompanionStageRequestPayload>).targetWindow === PET_CHAT_WINDOW_LABEL
		&& typeof (value as Partial<PetChatCompanionStageRequestPayload>).handoffId === "string"
		&& typeof (value as Partial<PetChatCompanionStageRequestPayload>).createdAt === "string"
	);
}

export interface PetChatCompanionStageReadyPayload
	extends PetChatCompanionStageEventPayload {
	stage: "companion";
	supports: Array<"idle" | "thinking" | "emotion" | "action" | "error">;
}

export interface PetChatCompanionStageRequestPayload {
	handoffId: string;
	sourceWindow: typeof PET_CHAT_MAIN_WINDOW_LABEL;
	targetWindow: typeof PET_CHAT_WINDOW_LABEL;
	createdAt: string;
}

export type PetChatHandoffListen = (
	eventName: string,
	handler: (event: { payload: unknown }) => void,
) => Promise<UnlistenFn>;

export type PetChatHandoffEmit = (
	eventName: string,
	payload: unknown,
) => Promise<void>;

export interface PetChatHandoffMainWindow {
	hide(): Promise<void>;
	show(): Promise<void>;
	isVisible?(): Promise<boolean>;
	outerPosition?(): Promise<{ x: number; y: number }>;
	outerSize?(): Promise<{ width: number; height: number }>;
	scaleFactor?(): Promise<number>;
	setPosition?(position: LogicalPosition): Promise<void>;
	setSize?(size: LogicalSize): Promise<void>;
}

export interface PetChatHandoffChatWindow {
	once(eventName: string, handler: (event?: unknown) => void): Promise<UnlistenFn>;
	isVisible?(): Promise<boolean>;
}

export interface PetChatHandoffBeginOptions {
	handoffId: string;
	chatWindow?: PetChatHandoffChatWindow | null;
	revealRetainedWindow?: () => Promise<void>;
}

export interface PetChatHandoffBeginResult {
	handoffId: string;
	state: PetChatHandoffState;
}

interface CreatePetChatHandoffControllerOptions {
	getMainWindow?: () => Promise<PetChatHandoffMainWindow | null>;
	listen?: PetChatHandoffListen;
	emit?: PetChatHandoffEmit;
	readyTimeoutMs?: number;
	setTimer?: (handler: () => void, timeoutMs: number) => ReturnType<typeof setTimeout>;
	clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
	now?: () => Date;
	visibilityReasonController?: PetVisibilityReasonController;
}

export interface PetChatHandoffController {
	getState(): PetChatHandoffState;
	beginHandoff(options: PetChatHandoffBeginOptions): Promise<PetChatHandoffBeginResult>;
	recover(reason?: string): Promise<void>;
	dispose(): void;
}

function isCompanionStagePayload(
	value: unknown,
	handoffId: string,
): value is PetChatCompanionStageEventPayload {
	const valid = (
		typeof value === "object"
		&& value !== null
		&& (value as Partial<PetChatCompanionStageEventPayload>).handoffId === handoffId
	);
	if (!valid) return false;
	const candidate = value as Partial<PetChatCompanionStageEventPayload>;
	return (
		(candidate.sourceWindow === undefined || candidate.sourceWindow === PET_CHAT_WINDOW_LABEL)
		&& (candidate.targetWindow === undefined || candidate.targetWindow === PET_CHAT_MAIN_WINDOW_LABEL)
	);
}

function isCompanionStageReadyPayload(
	value: unknown,
	handoffId: string,
): value is PetChatCompanionStageReadyPayload {
	if (!isCompanionStagePayload(value, handoffId)) {
		return false;
	}

	const candidate = value as Partial<PetChatCompanionStageReadyPayload>;
	const supports = candidate.supports;

	return (
		candidate.stage === "companion"
		&& Array.isArray(supports)
		&& supports.includes("idle")
		&& supports.includes("thinking")
	);
}

function createHandoffDiagnosticPayload(
	handoffId: string,
	state: PetChatHandoffState,
	reason?: string,
): LocalDiagnosticPayload {
	return {
		handoffId,
		state,
		reason: reason ?? null,
		sourceWindow: PET_CHAT_MAIN_WINDOW_LABEL,
		targetWindow: PET_CHAT_WINDOW_LABEL,
	};
}

async function defaultGetMainWindow(): Promise<PetChatHandoffMainWindow | null> {
	return await WebviewWindow.getByLabel(PET_CHAT_MAIN_WINDOW_LABEL);
}

export async function emitPetChatCompanionStageReady(
	payload: PetChatCompanionStageReadyPayload,
	options: { emit?: PetChatHandoffEmit } = {},
): Promise<void> {
	await (options.emit ?? emitAuthenticatedChatEvent)(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
		...payload, sourceWindow: PET_CHAT_WINDOW_LABEL, targetWindow: PET_CHAT_MAIN_WINDOW_LABEL,
	});
}

export async function emitPetChatCompanionStageFailed(
	payload: PetChatCompanionStageEventPayload,
	options: { emit?: PetChatHandoffEmit } = {},
): Promise<void> {
	await (options.emit ?? emitAuthenticatedChatEvent)(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, {
		...payload, sourceWindow: PET_CHAT_WINDOW_LABEL, targetWindow: PET_CHAT_MAIN_WINDOW_LABEL,
	});
}

export async function emitPetChatCompanionStageClosing(
	payload: PetChatCompanionStageEventPayload,
	options: { emit?: PetChatHandoffEmit } = {},
): Promise<void> {
	await (options.emit ?? emitAuthenticatedChatEvent)(PET_CHAT_COMPANION_STAGE_CLOSING_EVENT, {
		...payload, sourceWindow: PET_CHAT_WINDOW_LABEL, targetWindow: PET_CHAT_MAIN_WINDOW_LABEL,
	});
}

export function createPetChatHandoffController(
	options: CreatePetChatHandoffControllerOptions = {},
): PetChatHandoffController {
	const getMainWindow = options.getMainWindow ?? defaultGetMainWindow;
	const listen = options.listen ?? listenAuthenticatedChatEvent;
	const emit = options.emit ?? emitAuthenticatedChatEvent;
	const readyTimeoutMs = options.readyTimeoutMs ?? PET_CHAT_COMPANION_STAGE_READY_TIMEOUT_MS;
	const setTimer = options.setTimer ?? ((handler, timeoutMs) => setTimeout(handler, timeoutMs));
	const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer));
	const now = options.now ?? (() => new Date());
	const visibilityReasonController =
		options.visibilityReasonController ?? tauriPetVisibilityReasonController;
	let state: PetChatHandoffState = "desktop";
	let currentHandoffId: string | null = null;
	let readyTimer: ReturnType<typeof setTimeout> | null = null;
	let unlistenEvents: UnlistenFn[] = [];
	let recovery: Promise<void> | undefined;
	let activation: Promise<void> | undefined;
	let revealRetainedWindow: (() => Promise<void>) | undefined;
	let retainedWindowOpened: Promise<void> | undefined;
	let completeRetainedWindowOpen: (() => void) | undefined;
	let lastHiddenRevision = 0;
	let mainWasVisible = true;
	let mainFrameSnapshot: {
		position: { x: number; y: number };
		size: { width: number; height: number };
		scaleFactor: number;
	} | null = null;
	// Handoff IDs are generated per transition and act as one-time nonces for
	// global event delivery. A duplicate ready/failed event cannot replay a
	// completed transition.
	const consumedHandoffIds = new Set<string>();

	function setState(nextState: PetChatHandoffState): void {
		state = nextState;
	}

	function clearReadyTimer(): void {
		if (!readyTimer) {
			return;
		}

		clearTimer(readyTimer);
		readyTimer = null;
	}

	function cleanupListeners(): void {
		for (const unlisten of unlistenEvents.splice(0)) {
			unlisten();
		}
	}

	function trace(
		category: string,
		severity: "info" | "warn",
		handoffId: string,
		reason?: string,
		error?: unknown,
	): void {
		recordRendererDiagnostic({
			surface: "main",
			category,
			severity,
			message: category,
			error,
			payload: createHandoffDiagnosticPayload(handoffId, state, reason),
		});
	}

	function sanitizeFiniteDimension(value: number): number | null {
		return Number.isFinite(value) && value > 0 && value < 100_000
			? Math.round(value)
			: null;
	}

	function sanitizeScaleFactor(value: number): number {
		return Number.isFinite(value) && value > 0 && value < 100
			? value
			: 1;
	}

	function sanitizeFiniteCoordinate(value: number): number | null {
		return Number.isFinite(value) && Math.abs(value) < 100_000
			? Math.round(value)
			: null;
	}

	async function captureMainFrameSnapshot(
		mainWindow: PetChatHandoffMainWindow | null,
		handoffId: string,
	): Promise<void> {
		mainFrameSnapshot = null;
		if (
			!mainWindow?.outerPosition
			|| !mainWindow.outerSize
			|| !mainWindow.scaleFactor
		) {
			trace("chat-companion-handoff-frame-snapshot-unavailable", "warn", handoffId);
			return;
		}

		try {
			const [position, size, scaleFactor] = await Promise.all([
				mainWindow.outerPosition(),
				mainWindow.outerSize(),
				mainWindow.scaleFactor(),
			]);
			const safeScaleFactor = sanitizeScaleFactor(scaleFactor);
			const x = sanitizeFiniteCoordinate(position.x / safeScaleFactor);
			const y = sanitizeFiniteCoordinate(position.y / safeScaleFactor);
			const width = sanitizeFiniteDimension(size.width / safeScaleFactor);
			const height = sanitizeFiniteDimension(size.height / safeScaleFactor);
			if (x === null || y === null || width === null || height === null) {
				throw new Error("invalid-main-frame-snapshot");
			}

			mainFrameSnapshot = {
				position: { x, y },
				size: { width, height },
				scaleFactor: safeScaleFactor,
			};
			trace("chat-companion-handoff-frame-snapshot", "info", handoffId);
		} catch (error) {
			trace("chat-companion-handoff-frame-snapshot-failed", "warn", handoffId, undefined, error);
		}
	}

	async function restoreMainFrame(
		mainWindow: PetChatHandoffMainWindow,
		handoffId: string,
	): Promise<void> {
		if (!mainFrameSnapshot) {
			return;
		}
		if (!mainWindow.setPosition || !mainWindow.setSize) {
			trace("chat-companion-handoff-frame-restore-unavailable", "warn", handoffId);
			return;
		}

		await mainWindow.setSize(new LogicalSize(
			mainFrameSnapshot.size.width,
			mainFrameSnapshot.size.height,
		));
		await mainWindow.setPosition(new LogicalPosition(
			mainFrameSnapshot.position.x,
			mainFrameSnapshot.position.y,
		));
		trace("chat-companion-handoff-frame-restored", "info", handoffId);
	}

	function recover(reason = "recover"): Promise<void> {
		return recovery ??= restoreDesktop(reason).finally(() => { recovery = undefined; });
	}

	async function settleRetainedWindow(reveal: boolean): Promise<void> {
		const show = revealRetainedWindow;
		const complete = completeRetainedWindowOpen;
		revealRetainedWindow = undefined;
		completeRetainedWindowOpen = undefined;
		try {
			if (reveal) await show?.();
		} finally {
			complete?.();
		}
	}

	async function restoreDesktop(reason: string): Promise<void> {
		if (state === "desktop" || state === "chatUndocking") {
			return;
		}

		const handoffId = currentHandoffId ?? "unknown";
		void cancelChatRuntimeHandoff(handoffId).catch(() => undefined);
		setState("chatUndocking");
		clearReadyTimer();
		cleanupListeners();

		try {
			if (activation) await activation;
			if (mainWasVisible) {
				const reason = await visibilityReasonController.readReason().catch(() => "visible" as const);
				if (reason !== "hidden-by-user") {
					const mainWindow = await getMainWindow();
					if (mainWindow) {
						await restoreMainFrame(mainWindow, handoffId);
						await mainWindow.show();
					}
					await visibilityReasonController.clearChatHandoffReason().catch(() => undefined);
				}
			}
			trace("chat-companion-handoff-restored", "info", handoffId, reason);
		} catch (error) {
			trace("chat-companion-handoff-restore-failed", "warn", handoffId, reason, error);
		} finally {
			currentHandoffId = null;
			mainFrameSnapshot = null;
			mainWasVisible = true;
			setState("desktop");
		}
		if (revealRetainedWindow) {
			try {
				await settleRetainedWindow(!["chat-window-hidden", "chat-window-destroyed", "chat-window-error"].includes(reason));
			} catch (error) {
				trace("chat-companion-handoff-window-reveal-failed", "warn", handoffId, reason, error);
			}
		}
		retainedWindowOpened = undefined;
	}

	async function activateChatStage(handoffId: string): Promise<void> {
		if (state !== "chatDocking" || currentHandoffId !== handoffId) {
			return;
		}

		clearReadyTimer();

		try {
			const mainWindow = await getMainWindow();
			if (!mainWindow) {
				throw new Error("main-window-unavailable");
			}
			if (state !== "chatDocking" || currentHandoffId !== handoffId) return;
			const visibilityReason = await visibilityReasonController.readReason().catch(() => "visible" as const);
			if (visibilityReason === "hidden-by-user") {
				void recover("main-hidden-by-user");
				return;
			}

			await visibilityReasonController.markHiddenByChatHandoff().catch(() => undefined);
			if (state !== "chatDocking" || currentHandoffId !== handoffId) return;
			await mainWindow.hide();
			if (state !== "chatDocking" || currentHandoffId !== handoffId) return;
			setState("chatDocked");
			if (revealRetainedWindow) await settleRetainedWindow(true);
			trace("chat-companion-handoff-active", "info", handoffId);
		} catch (error) {
			trace("chat-companion-handoff-hide-failed", "warn", handoffId, undefined, error);
			void recover("main-hide-failed");
		}
	}

	async function registerGlobalListeners(handoffId: string, chatWindow: PetChatHandoffChatWindow | null | undefined): Promise<void> {
		unlistenEvents.push(await listen(PET_CHAT_COMPANION_STAGE_READY_EVENT, (event) => {
			if (!isCompanionStageReadyPayload(event.payload, handoffId)) {
				return;
			}
			if (consumedHandoffIds.has(handoffId)) return;
			if (consumedHandoffIds.size >= 64) {
				const oldest = consumedHandoffIds.values().next().value;
				if (oldest) consumedHandoffIds.delete(oldest);
			}
			consumedHandoffIds.add(handoffId);

			activation = activateChatStage(handoffId).finally(() => { activation = undefined; });
		}));
		unlistenEvents.push(await listen(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, (event) => {
			if (!isCompanionStagePayload(event.payload, handoffId)) {
				return;
			}

			void recover(event.payload.reason ?? "stage-failed");
		}));
		unlistenEvents.push(await listen(PET_CHAT_COMPANION_STAGE_CLOSING_EVENT, (event) => {
			if (!isCompanionStagePayload(event.payload, handoffId)) {
				return;
			}

			void recover(event.payload.reason ?? "stage-closing");
		}));
		unlistenEvents.push(await listen(PET_CHAT_WINDOW_HIDDEN_EVENT, (event) => {
			if (!isPetChatWindowVisibilityPayload(event.payload)) return;
			if (event.payload.revision <= lastHiddenRevision) return;
			lastHiddenRevision = event.payload.revision;
			void (async () => {
				const visible = await chatWindow?.isVisible?.().catch(() => false);
				if (visible || currentHandoffId !== handoffId || retainedWindowOpened) return;
				await recover("chat-window-hidden");
			})();
		}));
	}

	return {
		getState() {
			return state;
		},
		async beginHandoff({
			handoffId,
			chatWindow,
			revealRetainedWindow: reveal,
		}: PetChatHandoffBeginOptions): Promise<PetChatHandoffBeginResult> {
			if (recovery) await recovery;
			if (reveal && !retainedWindowOpened && state !== "desktop") await recover("chat-window-hidden");
			if (state === "chatDocking" || state === "chatDocked") {
				if (retainedWindowOpened) await retainedWindowOpened;
				return {
					handoffId: currentHandoffId ?? handoffId,
					state,
				};
			}

			currentHandoffId = handoffId;
			revealRetainedWindow = reveal;
			retainedWindowOpened = reveal
				? new Promise<void>((resolve) => { completeRetainedWindowOpen = resolve; })
				: undefined;
			state = "chatDocking";
			cleanupListeners();
			clearReadyTimer();

			try {
				const mainWindow = await getMainWindow();
				mainWasVisible = mainWindow?.isVisible
					? await mainWindow.isVisible()
					: true;
				await captureMainFrameSnapshot(mainWindow, handoffId);
			} catch {
				mainWasVisible = true;
				mainFrameSnapshot = null;
			}

			try {
				await registerGlobalListeners(handoffId, chatWindow);
			} catch (error) {
				trace("chat-companion-handoff-listen-failed", "warn", handoffId, undefined, error);
				await recover("listen-failed");
				return {
					handoffId,
					state,
				};
			}
			if (currentHandoffId !== handoffId || state !== "chatDocking") {
				return { handoffId, state };
			}

			try {
				const destroyedUnlisten = await chatWindow?.once("tauri://destroyed", () => {
					void recover("chat-window-destroyed");
				});
				const errorUnlisten = await chatWindow?.once("tauri://error", () => {
					void recover("chat-window-error");
				});
				if (destroyedUnlisten) {
					unlistenEvents.push(destroyedUnlisten);
				}
				if (errorUnlisten) {
					unlistenEvents.push(errorUnlisten);
				}
			} catch (error) {
				trace("chat-companion-handoff-window-listen-failed", "warn", handoffId, undefined, error);
				await recover("window-listen-failed");
				return {
					handoffId,
					state,
				};
			}
			if (currentHandoffId !== handoffId || state !== "chatDocking") {
				return { handoffId, state };
			}

			readyTimer = setTimer(() => {
				void recover("stage-ready-timeout");
			}, readyTimeoutMs);

			await emit(PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT, {
				handoffId,
				sourceWindow: PET_CHAT_MAIN_WINDOW_LABEL,
				targetWindow: PET_CHAT_WINDOW_LABEL,
				createdAt: now().toISOString(),
			} satisfies PetChatCompanionStageRequestPayload).catch((error) => {
				trace("chat-companion-handoff-request-failed", "warn", handoffId, undefined, error);
			});

			trace("chat-companion-handoff-pending", "info", handoffId);
			if (retainedWindowOpened) await retainedWindowOpened;
			retainedWindowOpened = undefined;

			return {
				handoffId,
				state,
			};
		},
		recover,
		dispose() {
			if (currentHandoffId) void cancelChatRuntimeHandoff(currentHandoffId).catch(() => undefined);
			clearReadyTimer();
			cleanupListeners();
			currentHandoffId = null;
			state = "desktop";
			mainWasVisible = true;
			mainFrameSnapshot = null;
			void settleRetainedWindow(false);
			retainedWindowOpened = undefined;
		},
	};
}

export const defaultPetChatHandoffController = createPetChatHandoffController();
