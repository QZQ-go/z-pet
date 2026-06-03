import {
	emit as tauriEmit,
	listen as tauriListen,
	type UnlistenFn,
} from "@tauri-apps/api/event";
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
	| "handoffPending"
	| "chatStageActive"
	| "recovering";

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
}

export interface PetChatHandoffChatWindow {
	once(eventName: string, handler: (event?: unknown) => void): Promise<UnlistenFn>;
}

export interface PetChatHandoffBeginOptions {
	handoffId: string;
	chatWindow?: PetChatHandoffChatWindow | null;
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
	return (
		typeof value === "object"
		&& value !== null
		&& (value as Partial<PetChatCompanionStageEventPayload>).handoffId === handoffId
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
	await (options.emit ?? tauriEmit)(PET_CHAT_COMPANION_STAGE_READY_EVENT, payload);
}

export async function emitPetChatCompanionStageFailed(
	payload: PetChatCompanionStageEventPayload,
	options: { emit?: PetChatHandoffEmit } = {},
): Promise<void> {
	await (options.emit ?? tauriEmit)(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, payload);
}

export async function emitPetChatCompanionStageClosing(
	payload: PetChatCompanionStageEventPayload,
	options: { emit?: PetChatHandoffEmit } = {},
): Promise<void> {
	await (options.emit ?? tauriEmit)(PET_CHAT_COMPANION_STAGE_CLOSING_EVENT, payload);
}

export function createPetChatHandoffController(
	options: CreatePetChatHandoffControllerOptions = {},
): PetChatHandoffController {
	const getMainWindow = options.getMainWindow ?? defaultGetMainWindow;
	const listen = options.listen ?? tauriListen;
	const emit = options.emit ?? tauriEmit;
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
	let mainWasVisible = true;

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

	async function recover(reason = "recover"): Promise<void> {
		if (state === "desktop" || state === "recovering") {
			return;
		}

		const handoffId = currentHandoffId ?? "unknown";
		setState("recovering");
		clearReadyTimer();
		cleanupListeners();

		try {
			if (mainWasVisible) {
				const reason = await visibilityReasonController.readReason().catch(() => "visible" as const);
				if (reason !== "hidden-by-user") {
					const mainWindow = await getMainWindow();
					await mainWindow?.show();
					await visibilityReasonController.clearChatHandoffReason().catch(() => undefined);
				}
			}
			trace("chat-companion-handoff-restored", "info", handoffId, reason);
		} catch (error) {
			trace("chat-companion-handoff-restore-failed", "warn", handoffId, reason, error);
		} finally {
			currentHandoffId = null;
			mainWasVisible = true;
			setState("desktop");
		}
	}

	async function activateChatStage(handoffId: string): Promise<void> {
		if (state !== "handoffPending" || currentHandoffId !== handoffId) {
			return;
		}

		clearReadyTimer();

		try {
			const mainWindow = await getMainWindow();
			if (!mainWindow) {
				throw new Error("main-window-unavailable");
			}

			await visibilityReasonController.markHiddenByChatHandoff().catch(() => undefined);
			await mainWindow.hide();
			setState("chatStageActive");
			trace("chat-companion-handoff-active", "info", handoffId);
		} catch (error) {
			trace("chat-companion-handoff-hide-failed", "warn", handoffId, undefined, error);
			await recover("main-hide-failed");
		}
	}

	async function registerGlobalListeners(handoffId: string): Promise<void> {
		const readyUnlisten = await listen(PET_CHAT_COMPANION_STAGE_READY_EVENT, (event) => {
			if (!isCompanionStageReadyPayload(event.payload, handoffId)) {
				return;
			}

			void activateChatStage(handoffId);
		});
		const failedUnlisten = await listen(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, (event) => {
			if (!isCompanionStagePayload(event.payload, handoffId)) {
				return;
			}

			void recover(event.payload.reason ?? "stage-failed");
		});
		const closingUnlisten = await listen(PET_CHAT_COMPANION_STAGE_CLOSING_EVENT, (event) => {
			if (!isCompanionStagePayload(event.payload, handoffId)) {
				return;
			}

			void recover(event.payload.reason ?? "stage-closing");
		});
		unlistenEvents.push(readyUnlisten, failedUnlisten, closingUnlisten);
	}

	return {
		getState() {
			return state;
		},
		async beginHandoff({
			handoffId,
			chatWindow,
		}: PetChatHandoffBeginOptions): Promise<PetChatHandoffBeginResult> {
			if (state === "handoffPending" || state === "chatStageActive") {
				return {
					handoffId: currentHandoffId ?? handoffId,
					state,
				};
			}

			currentHandoffId = handoffId;
			setState("handoffPending");
			cleanupListeners();
			clearReadyTimer();

			try {
				const mainWindow = await getMainWindow();
				mainWasVisible = mainWindow?.isVisible
					? await mainWindow.isVisible()
					: true;
			} catch {
				mainWasVisible = true;
			}

			try {
				await registerGlobalListeners(handoffId);
			} catch (error) {
				trace("chat-companion-handoff-listen-failed", "warn", handoffId, undefined, error);
				await recover("listen-failed");
				return {
					handoffId,
					state,
				};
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

			return {
				handoffId,
				state,
			};
		},
		recover,
		dispose() {
			clearReadyTimer();
			cleanupListeners();
			currentHandoffId = null;
			state = "desktop";
			mainWasVisible = true;
		},
	};
}

export const defaultPetChatHandoffController = createPetChatHandoffController();
