import {
	appendLocalDiagnosticEventToNative,
	defaultLocalDiagnosticStore,
	withHostRuntimeContext,
	type AppendLocalDiagnosticEventInput,
	type LocalDiagnosticPayload,
	type LocalDiagnosticSeverity,
	type LocalDiagnosticSurface,
	type LocalDiagnosticStore,
} from "./local-diagnostics";

interface RecordRendererDiagnosticOptions {
	surface: LocalDiagnosticSurface;
	category: string;
	severity?: LocalDiagnosticSeverity;
	message: string;
	error?: unknown;
	payload?: LocalDiagnosticPayload;
	store?: LocalDiagnosticStore;
	appendNative?: typeof appendLocalDiagnosticEventToNative;
}

function summarizeUnknownError(error: unknown): Pick<
	AppendLocalDiagnosticEventInput,
	"reason" | "stack"
> {
	if (error instanceof Error) {
		// Keep the original message (sanitization happens in the store);
		// name/stack alone would hide the actual failure cause.
		return {
			reason: error.message || error.name || undefined,
			stack: error.stack,
		};
	}

	if (typeof error === "string") {
		return { reason: error };
	}

	return {};
}

export function recordRendererDiagnostic({
	surface,
	category,
	severity = "warn",
	message,
	error,
	payload,
	store = defaultLocalDiagnosticStore,
	appendNative = appendLocalDiagnosticEventToNative,
}: RecordRendererDiagnosticOptions): void {
	try {
		const event = store.append(
			withHostRuntimeContext({
				source: "renderer",
				surface,
				category,
				severity,
				message,
				...summarizeUnknownError(error),
				payload,
			}),
		);
		void appendNative(event).catch(() => {});
	} catch {
		// Diagnostics producers must never interrupt product flows.
	}
}
