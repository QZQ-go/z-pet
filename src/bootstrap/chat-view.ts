import {
	emitPetChatActionSuggested,
	emitPetChatPresenceFeedback,
} from "../chat/pet-chat-action-events";
import { PET_CHAT_FOCUS_COMPOSER_EVENT, PET_CHAT_LOCATE_MESSAGE_EVENT } from "../shell/pet-chat-window";
import type { PetChatCompanionStageSnapshot } from "../chat/pet-chat-companion-stage";
import {
	createAiChatRoundTraceId,
	defaultAiChatTraceStore,
} from "../chat/pet-chat-observability";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferences } from "../state/pet-preferences";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";

export async function mountChatView(root: HTMLElement): Promise<void> {
	const { mountDefaultPetChatApp } = await import("../chat/pet-chat-bootstrap");
	const handoffId = new URL(window.location.href).searchParams.get("handoffId") ?? undefined;
	const focusSessionId = new URL(window.location.href).searchParams.get("focusSessionId") ?? undefined;
	const focusMessageId = new URL(window.location.href).searchParams.get("focusMessageId") ?? undefined;
	const requestDemoMode = new URL(window.location.href).searchParams.get("demo") === "1";
	const initialFocusTarget = focusSessionId
		? { sessionId: focusSessionId, messageId: focusMessageId }
		: undefined;

	// ZP-2026-0076 Wave 2: when the quick input shortcut finds the full chat
	// window already open, the host shell focuses it and asks the composer to
	// take over so only one input surface has focus.
	if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
		const { listen } = await import("@tauri-apps/api/event");
		void listen(PET_CHAT_FOCUS_COMPOSER_EVENT, () => {
			const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
			input?.focus({ preventScroll: false });
		});
	}

	let companionStageSnapshot: PetChatCompanionStageSnapshot | undefined;
	let preferencesRepositoryService: PetPreferencesRepositoryService | undefined;
	let preferencesOperations: PetPreferencesOperations | undefined;
	let installedAssetRegistry: InstalledAssetRegistry | undefined;

	try {
		const context = await createDefaultPetBootstrapContext();
		installedAssetRegistry = context.installedAssetRegistry;
		const preferencesBootstrap = await bootstrapPetPreferences({
			installedAssetRegistry: context.installedAssetRegistry,
		});

		if (preferencesBootstrap.status === "ready") {
			preferencesRepositoryService = preferencesBootstrap.service;
			preferencesOperations = preferencesBootstrap.operations;
			const preferences: PetPreferences | null =
				preferencesBootstrap.service.getSnapshot();

			if (preferences) {
				companionStageSnapshot = {
					handoffId,
					appearance: context.appearance,
					preferences,
					installedAssetRegistry: context.installedAssetRegistry,
				};
			}
		} else {
			defaultAiChatTraceStore.append({
				traceId: "chat-companion-stage-bootstrap",
				step: "diagnostic-export",
				result: "failed",
				reason: `preferences-bootstrap-${preferencesBootstrap.status}`,
			});
		}
	} catch (error) {
		defaultAiChatTraceStore.append({
			traceId: "chat-companion-stage-bootstrap",
			step: "diagnostic-export",
			result: "failed",
			reason: error instanceof Error ? error.message : "companion-stage-bootstrap-failed",
		});
	}

	// 主题与 preferences 订阅的唯一 owner 是 chat bootstrap（controller.dispose）；
	// 本入口只在卸载时桥接 dispose，并回收自己 bootstrap 出的 repository service。
	const mounted = await mountDefaultPetChatApp(root, {
		companionStageSnapshot,
		petPreferencesRepositoryService: preferencesRepositoryService,
		petPreferencesOperations: preferencesOperations,
		installedAssetRegistry,
		onPetActionSuggested(event) {
			return emitPetChatActionSuggested(event)
				.then((result) => {
					defaultAiChatTraceStore.append({
						traceId: createAiChatRoundTraceId(event.conversationId, undefined),
						step: "event-emit",
						conversationId: event.conversationId,
						payloadSummary: {
							eventType: event.type,
							actionToken: event.intent.actionToken ?? null,
							emotion: event.intent.emotion ?? null,
							fallbackEmotion: event.intent.fallbackEmotion ?? null,
							transportId: result.transportId,
							targetWindow: result.targetWindow,
							ackStatus: result.ack?.status ?? null,
						},
						result: "ok",
					});
				})
				.catch((error) => {
					defaultAiChatTraceStore.append({
						traceId: createAiChatRoundTraceId(event.conversationId, undefined),
						step: "event-emit",
						conversationId: event.conversationId,
						payloadSummary: {
							eventType: event.type,
							actionToken: event.intent.actionToken ?? null,
						},
						result: "failed",
						reason: error instanceof Error ? error.message : "pet-action-emit-failed",
					});
				});
		},
		onPresenceFeedback(event) {
			return emitPetChatPresenceFeedback(event)
				.then((result) => {
					defaultAiChatTraceStore.append({
						traceId: createAiChatRoundTraceId(event.conversationId, event.messageId),
						step: "event-emit",
						conversationId: event.conversationId,
						messageId: event.messageId,
						payloadSummary: {
							eventType: event.type,
							slot: event.slot,
							reason: event.type === "presence-ended" ? event.reason : null,
							transportId: result.transportId,
							targetWindow: result.targetWindow,
							ackStatus: result.ack?.status ?? null,
						},
						result: "ok",
					});
				})
				.catch((error) => {
					defaultAiChatTraceStore.append({
						traceId: createAiChatRoundTraceId(event.conversationId, event.messageId),
						step: "event-emit",
						conversationId: event.conversationId,
						messageId: event.messageId,
						payloadSummary: {
							eventType: event.type,
							slot: event.slot,
						},
						result: "failed",
						reason: error instanceof Error ? error.message : "presence-feedback-emit-failed",
					});
				});
		},
		initialFocusTarget,
		requestDemoMode,
	});

	window.addEventListener(
		"beforeunload",
		() => {
			mounted.controller?.dispose();
			preferencesRepositoryService?.unmount();
		},
		{ once: true },
	);

	// ZP-2026-0076 Wave 3: an already-open chat window receives locate requests
	// from the quick input bubble entry without recreating turns.
	if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
		const { listen } = await import("@tauri-apps/api/event");
		void listen<{ sessionId?: string; messageId?: string }>(PET_CHAT_LOCATE_MESSAGE_EVENT, (event) => {
			const payload = event.payload;
			if (!payload || typeof payload.sessionId !== "string") {
				return;
			}
			void mounted.controller?.locateMessage({
				sessionId: payload.sessionId,
				messageId: typeof payload.messageId === "string" ? payload.messageId : undefined,
			});
		});
	}
}
