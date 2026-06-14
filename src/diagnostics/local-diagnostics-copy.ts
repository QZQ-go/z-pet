import {
	clearNativeLocalDiagnosticEvents,
	createLocalDiagnosticCopy,
	defaultLocalDiagnosticStore,
	type LocalDiagnosticSurface,
	type LocalDiagnosticStore,
} from "./local-diagnostics";
import {
	defaultAiChatTraceStore,
	type AiChatTraceStore,
} from "../chat/pet-chat-observability";

export interface ConsoleLocalDiagnosticSummary {
	copyText: string;
	eventCount: number;
	nativeStatus: "unknown";
	databaseStatus: "unknown";
}

export async function createConsoleLocalDiagnosticCopy(
	surface: LocalDiagnosticSurface = "console",
	{
		chatTraceStore = defaultAiChatTraceStore,
	}: {
		chatTraceStore?: AiChatTraceStore;
	} = {},
): Promise<string> {
	const baseDiagnosticText = await createLocalDiagnosticCopy({ surface });
	let baseDiagnostic: unknown;

	try {
		baseDiagnostic = JSON.parse(baseDiagnosticText);
	} catch {
		baseDiagnostic = {
			kind: "z-pet-local-diagnostic",
			surface,
			baseDiagnosticStatus: "unparseable",
			baseDiagnosticText,
		};
	}
	const chatTraceEvents = chatTraceStore.listRecent(50);

	return JSON.stringify(
		{
			...(typeof baseDiagnostic === "object" && baseDiagnostic !== null
				? baseDiagnostic
				: { kind: "z-pet-local-diagnostic", surface }),
			aiChatTrace: {
				status: "ok",
				eventCount: chatTraceEvents.length,
				events: chatTraceEvents,
			},
			retention: {
				rendererRecentLimit: 100,
				nativeRecentLimit: 100,
				aiChatTraceRecentLimit: 50,
				nativePersistence:
					(baseDiagnostic as { diagnosticsDatabase?: { status?: string } })
						.diagnosticsDatabase?.status === "ok"
						? "diagnostics-sqlite"
						: "process-ring-buffer-fallback",
				rendererPersistence: "localStorage-best-effort",
			},
		},
		null,
		2,
	);
}

export async function clearConsoleLocalDiagnostics({
	localDiagnosticStore = defaultLocalDiagnosticStore,
	chatTraceStore = defaultAiChatTraceStore,
	clearNative = clearNativeLocalDiagnosticEvents,
}: {
	localDiagnosticStore?: LocalDiagnosticStore;
	chatTraceStore?: AiChatTraceStore;
	clearNative?: () => Promise<void>;
} = {}): Promise<"ok" | "native-unavailable"> {
	localDiagnosticStore.clear();
	chatTraceStore.clear();

	try {
		await clearNative();
		return "ok";
	} catch {
		return "native-unavailable";
	}
}

export function createConsoleLocalDiagnosticSummary({
	traceStore = defaultLocalDiagnosticStore,
}: {
	traceStore?: LocalDiagnosticStore;
} = {}): ConsoleLocalDiagnosticSummary {
	const eventCount = traceStore.listRecent(50).length;

	return {
		copyText: "",
		eventCount,
		nativeStatus: "unknown",
		databaseStatus: "unknown",
	};
}
