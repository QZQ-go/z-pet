import {
	emitPetChatActionSuggested,
	emitPetChatPresenceFeedback,
} from "../chat/pet-chat-action-events";
import {
	PET_CHAT_FOCUS_COMPOSER_EVENT,
	PET_CHAT_LOCATE_MESSAGE_EVENT,
	type PetChatFocusTarget,
} from "../shell/pet-chat-window";
import {
	isPetChatWindowVisibilityPayload,
	PET_CHAT_WINDOW_HIDDEN_EVENT,
	PET_CHAT_WINDOW_SHOWN_EVENT,
} from "../shell/pet-chat-window-visibility";
import { listenAuthenticatedChatEvent } from "../shell/pet-chat-event-relay";
import {
	PET_CHAT_CONNECTION_INTENT_EVENT,
	PET_CHAT_CONNECTION_READY_EVENT,
	PET_CHAT_CONNECTION_RECEIVED_EVENT,
	PET_CHAT_CONNECTION_CONFIGURATION_ID_QUERY_PARAM,
	PET_CHAT_CONNECTION_INTENT_ID_QUERY_PARAM,
	PET_CHAT_CONNECTION_MODEL_ID_QUERY_PARAM,
	parsePetChatConnectionIntent,
	parsePetChatConnectionIntentFromUrl,
	type PetChatConnectionIntent,
} from "../chat/pet-chat-connection-intent";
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
import { createAppDataAssetGeometryResolver } from "../asset-store/pet-app-data-asset-geometry";
import { refreshInstalledAssetRegistry } from "../asset-store/pet-app-data-asset-store";

export async function mountChatView(root: HTMLElement): Promise<void> {
	const chatUrl = new URL(window.location.href);
	const initialConnectionIntent = parsePetChatConnectionIntentFromUrl(chatUrl);
	const handoffId = chatUrl.searchParams.get("handoffId") ?? undefined;
	const focusSessionId = chatUrl.searchParams.get("focusSessionId") ?? undefined;
	const focusMessageId = chatUrl.searchParams.get("focusMessageId") ?? undefined;
	const requestDemoMode = chatUrl.searchParams.get("demo") === "1";
	const selectModel = chatUrl.searchParams.get("selectCompanionModel") === "1";
	const initialFocusTarget = focusSessionId
		? { suiteId: chatUrl.searchParams.get("focusSuiteId") ?? undefined, sessionId: focusSessionId, messageId: focusMessageId }
		: undefined;
	if (typeof window.history?.replaceState === "function") {
		chatUrl.searchParams.delete(PET_CHAT_CONNECTION_INTENT_ID_QUERY_PARAM);
		chatUrl.searchParams.delete(PET_CHAT_CONNECTION_CONFIGURATION_ID_QUERY_PARAM);
		chatUrl.searchParams.delete(PET_CHAT_CONNECTION_MODEL_ID_QUERY_PARAM);
		for (const key of ["handoffId", "focusSessionId", "focusMessageId", "focusSuiteId", "selectCompanionModel"]) {
			chatUrl.searchParams.delete(key);
		}
		window.history.replaceState(window.history.state, "", chatUrl.toString());
	}

	// Register the handoff listener before any persistence/bootstrap work. A
	// window can already exist while its asynchronous mount is still pending.
	let pendingConnectionIntent: PetChatConnectionIntent | undefined;
	type Navigation = { target: PetChatFocusTarget } | { focus: boolean; selectModel: boolean };
	let pendingNavigation: Navigation | undefined = selectModel && !initialFocusTarget ? { focus: false, selectModel } : undefined;
	const handled = new Set<string>(handoffId ? [handoffId] : []);
	let mountedChatController: {
		locateMessage(target: PetChatFocusTarget): Promise<void>;
		openCompanion?(options: { focus: boolean; selectModel: boolean }): Promise<void>;
		applyConnectionIntent?: (intent: PetChatConnectionIntent) => Promise<unknown>;
		setWindowHidden(hidden: boolean): void;
	} | undefined;
	function navigate(intent: Navigation, requestId?: string): void {
		if (requestId) {
			if (handled.has(requestId)) return;
			handled.add(requestId);
			if (handled.size > 128) handled.delete(handled.values().next().value!);
		}
		if (!mountedChatController) {
			pendingConnectionIntent = undefined;
			pendingNavigation = intent;
		} else if ("target" in intent) {
			void mountedChatController.locateMessage(intent.target);
		} else {
			// Prevent typing into the previous work composer during an async switch.
			if (intent.focus) root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.blur();
			void mountedChatController.openCompanion?.(intent);
		}
	}

	let unlistenConnectionIntent: (() => void) | undefined;
	const unlistenVisibility: Array<() => void> = [];
	let visibilityRevision = 0;
	let windowHidden = false;
	if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
		const handleVisibility = (hidden: boolean) => ({ payload }: { payload: unknown }) => {
			if (!isPetChatWindowVisibilityPayload(payload) || payload.revision <= visibilityRevision) return;
			visibilityRevision = payload.revision;
			windowHidden = hidden;
			mountedChatController?.setWindowHidden(hidden);
		};
		await Promise.all(([
			[PET_CHAT_WINDOW_HIDDEN_EVENT, true],
			[PET_CHAT_WINDOW_SHOWN_EVENT, false],
		] as const).map(async ([eventName, hidden]) => {
			try {
				unlistenVisibility.push(await listenAuthenticatedChatEvent(eventName, handleVisibility(hidden)));
			} catch (error) {
				defaultAiChatTraceStore.append({
					traceId: "chat-window-visibility",
					step: "event-listen",
					result: "failed",
					reason: error instanceof Error ? error.message : "chat-window-visibility-listen-failed",
				});
			}
		}));
		const { listen, emit } = await import("@tauri-apps/api/event");
		unlistenVisibility.push(...await Promise.all([
			listen<{ focus?: boolean; selectModel?: boolean; requestId?: string } | null>(PET_CHAT_FOCUS_COMPOSER_EVENT, ({ payload }) => {
				navigate({ focus: payload?.focus !== false, selectModel: payload?.selectModel === true }, payload?.requestId);
			}),
			listen<PetChatFocusTarget & { requestId?: string }>(PET_CHAT_LOCATE_MESSAGE_EVENT, ({ payload }) => {
				if (!payload || typeof payload.sessionId !== "string" || !payload.sessionId) return;
				navigate({ target: {
					sessionId: payload.sessionId,
					suiteId: typeof payload.suiteId === "string" ? payload.suiteId : undefined,
					messageId: typeof payload.messageId === "string" ? payload.messageId : undefined,
				} }, payload.requestId);
			}),
		]));
		unlistenConnectionIntent = await listen<unknown>(PET_CHAT_CONNECTION_INTENT_EVENT, (event) => {
			const intent = parsePetChatConnectionIntent(event.payload);
			if (!intent) {
				return;
			}
			void emit(PET_CHAT_CONNECTION_RECEIVED_EVENT, { intentId: intent.intentId }).catch(() => {});
			if (mountedChatController) {
				void mountedChatController.applyConnectionIntent?.(intent);
			} else {
				pendingConnectionIntent = intent;
				pendingNavigation = undefined;
			}
		});
		await emit(PET_CHAT_CONNECTION_READY_EVENT, { windowLabel: "pet-chat" });
	}

	const { mountDefaultPetChatApp } = await import("../chat/pet-chat-bootstrap");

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
					assetGeometryResolver: createAppDataAssetGeometryResolver(context.appDataAssetStoreDriver),
					refreshInstalledAssetRegistry: () => refreshInstalledAssetRegistry(
						context.installedAssetRegistry,
						context.appDataAssetStoreDriver,
					),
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
	const usedInitialConnectionIntent = pendingConnectionIntent ?? (pendingNavigation ? undefined : initialConnectionIntent);
	const usedNavigation = pendingNavigation as Navigation | undefined;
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
		initialFocusTarget: usedNavigation && "target" in usedNavigation ? usedNavigation.target
			: usedNavigation || usedInitialConnectionIntent ? undefined : initialFocusTarget,
		initialMode: handoffId || selectModel ? "companion" : undefined,
		initialConnectionIntent: usedInitialConnectionIntent,
		readPendingConnectionIntent: () => pendingConnectionIntent,
		requestDemoMode,
	});
	mountedChatController = mounted.controller;
	mountedChatController?.setWindowHidden(windowHidden);
	if (pendingNavigation && (pendingNavigation !== usedNavigation || !("target" in pendingNavigation))) {
		navigate(pendingNavigation);
	}
	pendingNavigation = undefined;
	const bufferedConnectionIntent = pendingConnectionIntent;
	pendingConnectionIntent = undefined;
	if (bufferedConnectionIntent && bufferedConnectionIntent.intentId !== usedInitialConnectionIntent?.intentId) {
		void mounted.controller?.applyConnectionIntent?.(bufferedConnectionIntent);
	}

	window.addEventListener(
		"beforeunload",
		() => {
			unlistenConnectionIntent?.();
			unlistenVisibility.forEach((unlisten) => unlisten());
			mounted.controller?.dispose();
			preferencesRepositoryService?.unmount();
		},
		{ once: true },
	);

	if (["connection-entry", "model-pool-verify-chat", "model-pool-empty-readd"].includes(chatUrl.searchParams.get("action") ?? "") && chatUrl.searchParams.has("fixture")) {
		const { mountConnectionEntryE2eObserver } = await import("./e2e-ai-persistence-view");
		await mountConnectionEntryE2eObserver(root, mounted.controller);
	}
	if (chatUrl.searchParams.get("action") === "chat-history" && chatUrl.searchParams.has("historyConnection")) {
		const { mountChatHistoryE2eObserver } = await import("./e2e-chat-history-view");
		await mountChatHistoryE2eObserver(root, mounted.controller);
	}
	if (["pi-responses-run", "pi-responses-reopen"].includes(chatUrl.searchParams.get("action") ?? "") && chatUrl.searchParams.has("fixture")) {
		const { mountPiResponsesChatE2eObserver } = await import("./e2e-pi-responses-chat");
		await mountPiResponsesChatE2eObserver(root, mounted.controller);
	}
	if (["pi-responses-images-run", "pi-responses-images-reopen"].includes(chatUrl.searchParams.get("action") ?? "") && chatUrl.searchParams.has("fixture")) {
		const { mountPiImagesChatE2eObserver } = await import("./e2e-pi-images-chat");
		await mountPiImagesChatE2eObserver(root, mounted.controller);
	}
	if (["pi-responses-images-authoring-run", "pi-responses-images-authoring-reopen", "pi-responses-images-authoring-new-pet", "pi-responses-images-authoring-generated"].includes(chatUrl.searchParams.get("action") ?? "") && chatUrl.searchParams.has("fixture")) {
		const { mountAuthoringChatE2eObserver } = await import("./e2e-authoring-chat");
		await mountAuthoringChatE2eObserver(root, mounted.controller);
	}
	if (chatUrl.searchParams.get("liveAuthoring") === "1" && ["pi-live-run", "pi-live-reopen"].includes(chatUrl.searchParams.get("action") ?? "")) {
		const { mountAuthoringLiveChatE2eObserver } = await import("./e2e-authoring-live-chat");
		await mountAuthoringLiveChatE2eObserver(root, mounted.controller);
	} else if (chatUrl.searchParams.get("liveMemory") === "1" && ["pi-live-run", "pi-live-reopen"].includes(chatUrl.searchParams.get("action") ?? "")) {
    const { mountCompanionMemoryChatE2eObserver } = await import("./e2e-companion-memory-chat");
    await mountCompanionMemoryChatE2eObserver(root, mounted.controller);
  } else if (chatUrl.searchParams.get("action") === "pi-live-run" && chatUrl.searchParams.has("liveModel")) {
		const { mountPiLiveChatE2eObserver } = await import("./e2e-pi-live-chat");
		await mountPiLiveChatE2eObserver(root, mounted.controller);
	}
}
