import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { emitPetChatPresenceFeedback } from "../chat/pet-chat-action-events";
import {
	createRedactedAiChatDiagnosticCopy,
	defaultAiChatTraceStore,
	type AiChatTraceEvent,
} from "../chat/pet-chat-observability";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { mountPetApp } from "../pet-app";

const REQUIRED_SMOKE_STEPS = [
	"event-emit",
	"event-listen",
	"adapter-dispatch",
	"runtime-command",
	"render-snapshot",
] as const;

const SMOKE_CONVERSATION_ID = "smoke-conversation";
const SMOKE_MESSAGE_ID = "smoke-message";
const SMOKE_TRACE_ID = `chat:${SMOKE_CONVERSATION_ID}:${SMOKE_MESSAGE_ID}`;

function getSmokeTraceEvents(): AiChatTraceEvent[] {
	return defaultAiChatTraceStore
		.listRecent(50)
		.filter((event) => event.traceId === SMOKE_TRACE_ID);
}

function hasRequiredTrace(events: readonly AiChatTraceEvent[]): boolean {
	return REQUIRED_SMOKE_STEPS.every((step) =>
		events.some((event) => event.step === step && event.result === "ok"),
	);
}

function hasMainRuntimeTrace(events: readonly AiChatTraceEvent[]): boolean {
	return REQUIRED_SMOKE_STEPS
		.filter((step) => step !== "event-emit")
		.every((step) =>
			events.some((event) => event.step === step && event.result === "ok"),
		);
}

function renderSmokeResult(root: HTMLElement, status: "running" | "passed" | "failed", copyText: string): void {
	root.innerHTML = `
		<main data-chat-transport-smoke="${status}" style="font: 13px/1.5 var(--pet-ui-font-mono); padding: 16px; color: var(--pet-ui-content-primary); background: var(--pet-ui-bg); min-height: 100vh;">
			<h1 style="font-size: 16px; margin: 0 0 10px;">AI chat transport smoke: ${status}</h1>
			<pre data-chat-transport-smoke-json style="white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px; border: 1px solid var(--pet-ui-border-strong); background: var(--pet-ui-surface-raised);">${copyText}</pre>
		</main>
	`;
}

async function waitForSmokeTrace(timeoutMs = 3_000): Promise<AiChatTraceEvent[]> {
	const startedAt = Date.now();

	while (Date.now() - startedAt < timeoutMs) {
		const events = getSmokeTraceEvents();

		if (hasRequiredTrace(events)) {
			return events;
		}

		await new Promise((resolve) => window.setTimeout(resolve, 50));
	}

	return getSmokeTraceEvents();
}

async function waitForMainRuntimeTrace(timeoutMs = 3_000): Promise<AiChatTraceEvent[]> {
	const startedAt = Date.now();

	while (Date.now() - startedAt < timeoutMs) {
		const events = getSmokeTraceEvents();

		if (hasMainRuntimeTrace(events)) {
			return events;
		}

		await new Promise((resolve) => window.setTimeout(resolve, 50));
	}

	return getSmokeTraceEvents();
}

async function runChatEmitterSmoke(root: HTMLElement): Promise<void> {
	defaultAiChatTraceStore.clear();
	renderSmokeResult(root, "running", "waiting for smoke trace...");

	const signal = {
		type: "presence-started",
		slot: "thinking",
		conversationId: SMOKE_CONVERSATION_ID,
		messageId: SMOKE_MESSAGE_ID,
	} as const;
	const emitResult = await emitPetChatPresenceFeedback(signal);

	await waitForMainRuntimeTrace();

	defaultAiChatTraceStore.append({
		traceId: SMOKE_TRACE_ID,
		sourceWindow: "chat",
		step: "event-emit",
		conversationId: SMOKE_CONVERSATION_ID,
		messageId: SMOKE_MESSAGE_ID,
		payloadSummary: {
			eventType: signal.type,
			slot: signal.slot,
			transportId: emitResult.transportId,
			targetWindow: emitResult.targetWindow,
			ackStatus: emitResult.ack?.status ?? null,
		},
		result: "ok",
	});

	const events = await waitForSmokeTrace();
	const copyText = createRedactedAiChatDiagnosticCopy({
		appSurface: "chat-transport-smoke",
		appMode: "smoke",
		traceEvents: events,
	});

	renderSmokeResult(root, hasRequiredTrace(events) ? "passed" : "failed", copyText);
}

async function runMainRuntimeSmoke(root: HTMLElement): Promise<void> {
	const context = await createDefaultPetBootstrapContext();

	await mountPetApp(root, {
		appearance: context.appearance,
		installedAssetRegistry: context.installedAssetRegistry,
	});

	const smokeUrl = new URL(window.location.href);
	smokeUrl.searchParams.set("view", "chat-transport-smoke");
	smokeUrl.searchParams.set("role", "chat");

	new WebviewWindow("pet-chat", {
		url: smokeUrl.toString(),
		title: "z-pet Chat Transport Smoke",
		width: 780,
		height: 560,
		center: true,
		resizable: true,
		decorations: true,
		transparent: false,
		focus: true,
	});
}

export async function mountChatTransportSmokeView(root: HTMLElement): Promise<void> {
	const role = new URL(window.location.href).searchParams.get("role");

	if (role === "chat") {
		await runChatEmitterSmoke(root);
		return;
	}

	await runMainRuntimeSmoke(root);
}
