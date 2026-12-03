import type { UnlistenFn } from "@tauri-apps/api/event";
import { emitAuthenticatedChatEvent, listenAuthenticatedChatEvent } from '../shell/pet-chat-event-relay';

export const PET_CHAT_TRANSPORT_PROTOCOL_VERSION = 1;
export const PET_CHAT_MAIN_WINDOW_LABEL = "main";
export const PET_CHAT_WINDOW_LABEL = "pet-chat";
export const PET_CHAT_TRANSPORT_ACK_TIMEOUT_MS = 750;

export type PetChatTransportWindowLabel = typeof PET_CHAT_MAIN_WINDOW_LABEL | typeof PET_CHAT_WINDOW_LABEL | string;
export type PetChatTransportEmit = (eventName: string, payload: unknown) => Promise<void>;
export type PetChatTransportListen = (
	eventName: string,
	handler: (event: { payload: unknown }) => void,
) => Promise<UnlistenFn>;

export interface PetChatTransportEnvelope<TPayload> {
	kind: "pet-chat-action-transport";
	version: typeof PET_CHAT_TRANSPORT_PROTOCOL_VERSION;
	eventName: string;
	transportId: string;
	sourceWindow: PetChatTransportWindowLabel;
	targetWindow: PetChatTransportWindowLabel;
	createdAt: string;
	payload: TPayload;
}

export interface PetChatTransportAck {
	kind: "pet-chat-action-transport-ack";
	version: typeof PET_CHAT_TRANSPORT_PROTOCOL_VERSION;
	eventName: string;
	transportId: string;
	sourceWindow: PetChatTransportWindowLabel;
	targetWindow: PetChatTransportWindowLabel;
	status: "received" | "duplicate";
	receivedAt: string;
}

export interface PetChatTransportEmitResult {
	transportId: string;
	targetWindow: PetChatTransportWindowLabel;
	ack: PetChatTransportAck | null;
}

export interface PetChatTransportReceipt<TPayload = unknown> {
	transportId?: string;
	sourceWindow?: PetChatTransportWindowLabel;
	targetWindow?: PetChatTransportWindowLabel;
	eventName: string;
	status: "received" | "duplicate" | "target-mismatch" | "source-mismatch" | "invalid-envelope" | "ack-failed";
	reason?: string;
	payload: TPayload;
}

export interface EmitPetChatTransportEventOptions<TPayload> {
	eventName: string;
	ackEventName: string;
	payload: TPayload;
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	sourceWindow?: PetChatTransportWindowLabel;
	targetWindow?: PetChatTransportWindowLabel;
	ackTimeoutMs?: number;
	createTransportId?: () => string;
	now?: () => Date;
}

export interface ListenToPetChatTransportEventOptions<TPayload> {
	eventName: string;
	ackEventName: string;
	handler: (payload: TPayload, receipt: PetChatTransportReceipt<TPayload>) => void;
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	currentWindow?: PetChatTransportWindowLabel;
	sourceWindows: readonly PetChatTransportWindowLabel[];
	seenTransportIdLimit?: number;
	now?: () => Date;
	onReceipt?: (receipt: PetChatTransportReceipt<TPayload>) => void;
}

function defaultCreateTransportId(): string {
	const randomId = globalThis.crypto?.randomUUID?.();

	if (randomId) {
		return randomId;
	}

	return `transport-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

export function isPetChatTransportEnvelope<TPayload = unknown>(
	value: unknown,
): value is PetChatTransportEnvelope<TPayload> {
	return (
		isRecord(value)
		&& value.kind === "pet-chat-action-transport"
		&& value.version === PET_CHAT_TRANSPORT_PROTOCOL_VERSION
		&& typeof value.eventName === "string"
		&& typeof value.transportId === "string"
		&& typeof value.sourceWindow === "string"
		&& typeof value.targetWindow === "string"
		&& typeof value.createdAt === "string"
		&& "payload" in value
	);
}

function isPetChatTransportAck(value: unknown): value is PetChatTransportAck {
	return (
		isRecord(value)
		&& value.kind === "pet-chat-action-transport-ack"
		&& value.version === PET_CHAT_TRANSPORT_PROTOCOL_VERSION
		&& typeof value.eventName === "string"
		&& typeof value.transportId === "string"
		&& typeof value.sourceWindow === "string"
		&& typeof value.targetWindow === "string"
		&& (value.status === "received" || value.status === "duplicate")
		&& typeof value.receivedAt === "string"
	);
}

function createEnvelope<TPayload>({
	eventName,
	payload,
	sourceWindow,
	targetWindow,
	transportId,
	now,
}: {
	eventName: string;
	payload: TPayload;
	sourceWindow: PetChatTransportWindowLabel;
	targetWindow: PetChatTransportWindowLabel;
	transportId: string;
	now: () => Date;
}): PetChatTransportEnvelope<TPayload> {
	return {
		kind: "pet-chat-action-transport",
		version: PET_CHAT_TRANSPORT_PROTOCOL_VERSION,
		eventName,
		transportId,
		sourceWindow,
		targetWindow,
		createdAt: now().toISOString(),
		payload,
	};
}

function createAck({
	eventName,
	transportId,
	sourceWindow,
	targetWindow,
	status,
	now,
}: {
	eventName: string;
	transportId: string;
	sourceWindow: PetChatTransportWindowLabel;
	targetWindow: PetChatTransportWindowLabel;
	status: PetChatTransportAck["status"];
	now: () => Date;
}): PetChatTransportAck {
	return {
		kind: "pet-chat-action-transport-ack",
		version: PET_CHAT_TRANSPORT_PROTOCOL_VERSION,
		eventName,
		transportId,
		sourceWindow,
		targetWindow,
		status,
		receivedAt: now().toISOString(),
	};
}

function trackSeenTransportId(
	seenTransportIds: string[],
	transportId: string,
	limit: number,
): boolean {
	if (seenTransportIds.includes(transportId)) {
		return false;
	}

	seenTransportIds.push(transportId);
	if (seenTransportIds.length > limit) {
		seenTransportIds.splice(0, seenTransportIds.length - limit);
	}

	return true;
}

const TRANSPORT_ACK_TIMEOUT_MESSAGE = "transport-ack-timeout";

function createAckTimeoutError(): Error {
	return new Error(TRANSPORT_ACK_TIMEOUT_MESSAGE);
}

/** The event was emitted but the target did not confirm receipt in time. */
export function isPetChatTransportAckTimeoutError(error: unknown): boolean {
	return error instanceof Error && error.message === TRANSPORT_ACK_TIMEOUT_MESSAGE;
}

export async function emitPetChatTransportEvent<TPayload>({
	eventName,
	ackEventName,
	payload,
	emit = emitAuthenticatedChatEvent,
	listen = listenAuthenticatedChatEvent,
	sourceWindow = PET_CHAT_WINDOW_LABEL,
	targetWindow = PET_CHAT_MAIN_WINDOW_LABEL,
	ackTimeoutMs = PET_CHAT_TRANSPORT_ACK_TIMEOUT_MS,
	createTransportId = defaultCreateTransportId,
	now = () => new Date(),
}: EmitPetChatTransportEventOptions<TPayload>): Promise<PetChatTransportEmitResult> {
	const transportId = createTransportId();
	const envelope = createEnvelope({
		eventName,
		payload,
		sourceWindow,
		targetWindow,
		transportId,
		now,
	});

	let unlistenAck: UnlistenFn | undefined;
	let timeoutId: ReturnType<typeof setTimeout> | undefined;
	let ackListenerReady: Promise<void> = Promise.resolve();

	const ackPromise = ackTimeoutMs > 0
		? new Promise<PetChatTransportAck>((resolve, reject) => {
				ackListenerReady = listen(ackEventName, (event) => {
					const ack = event.payload;

					if (
						isPetChatTransportAck(ack)
						&& ack.eventName === eventName
						&& ack.transportId === transportId
						&& ack.sourceWindow === targetWindow
						&& ack.targetWindow === sourceWindow
					) {
						resolve(ack);
					}
				})
					.then((unlisten) => {
						unlistenAck = unlisten;
					})
					.catch((error) => {
						reject(error instanceof Error ? error : new Error("transport-ack-listen-failed"));
					});

				timeoutId = setTimeout(() => {
					reject(createAckTimeoutError());
				}, ackTimeoutMs);
			})
		: Promise.resolve(null);

	try {
		await ackListenerReady;
		await emit(eventName, envelope);
		const ack = await ackPromise;

		return {
			transportId,
			targetWindow,
			ack,
		};
	} finally {
		if (timeoutId) {
			clearTimeout(timeoutId);
		}
		unlistenAck?.();
		// A synchronous emit/listen failure rejects the ack promise before it
		// is ever awaited. Attach a no-op handler so the failure surfaces only
		// through the thrown error instead of an unhandled rejection.
		void ackPromise?.catch(() => undefined);
	}
}

export async function listenToPetChatTransportEvent<TPayload>({
	eventName,
	ackEventName,
	handler,
	emit = emitAuthenticatedChatEvent,
	listen = listenAuthenticatedChatEvent,
	currentWindow = PET_CHAT_MAIN_WINDOW_LABEL,
	sourceWindows,
	seenTransportIdLimit = 200,
	now = () => new Date(),
	onReceipt,
}: ListenToPetChatTransportEventOptions<TPayload>): Promise<UnlistenFn> {
	const seenTransportIds: string[] = [];

	return listen(eventName, (event) => {
		const maybeEnvelope = event.payload;

		if (!isPetChatTransportEnvelope<TPayload>(maybeEnvelope)) {
			onReceipt?.({
				eventName,
				status: "invalid-envelope",
				reason: "invalid-transport-envelope",
				payload: maybeEnvelope as TPayload,
			});
			return;
		}

		const receiptBase = {
			transportId: maybeEnvelope.transportId,
			sourceWindow: maybeEnvelope.sourceWindow,
			targetWindow: maybeEnvelope.targetWindow,
			eventName,
			payload: maybeEnvelope.payload,
		} satisfies Omit<PetChatTransportReceipt<TPayload>, "status" | "reason">;

		if (maybeEnvelope.eventName !== eventName || maybeEnvelope.targetWindow !== currentWindow) {
			onReceipt?.({
				...receiptBase,
				status: "target-mismatch",
				reason: "transport-target-mismatch",
			});
			return;
		}
		if (!sourceWindows.includes(maybeEnvelope.sourceWindow)) {
			onReceipt?.({ ...receiptBase, status: "source-mismatch", reason: "transport-source-mismatch" });
			return;
		}

		const isNewTransportId = trackSeenTransportId(
			seenTransportIds,
			maybeEnvelope.transportId,
			seenTransportIdLimit,
		);
		const ack = createAck({
			eventName,
			transportId: maybeEnvelope.transportId,
			sourceWindow: currentWindow,
			targetWindow: maybeEnvelope.sourceWindow,
			status: isNewTransportId ? "received" : "duplicate",
			now,
		});

		void emit(ackEventName, ack).catch((error) => {
			onReceipt?.({
				...receiptBase,
				status: "ack-failed",
				reason: error instanceof Error ? error.message : "transport-ack-emit-failed",
			});
		});

		const receipt: PetChatTransportReceipt<TPayload> = {
			...receiptBase,
			status: isNewTransportId ? "received" : "duplicate",
			reason: isNewTransportId ? undefined : "duplicate-transport-event",
		};
		onReceipt?.(receipt);

		if (!isNewTransportId) {
			return;
		}

		handler(maybeEnvelope.payload, receipt);
	});
}
