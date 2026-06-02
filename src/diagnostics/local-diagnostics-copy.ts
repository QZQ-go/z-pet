import {
	createLocalDiagnosticCopy,
	defaultLocalDiagnosticStore,
	type LocalDiagnosticSurface,
	type LocalDiagnosticStore,
} from "./local-diagnostics";

export interface ConsoleLocalDiagnosticSummary {
	copyText: string;
	eventCount: number;
	nativeStatus: "unknown";
}

export async function createConsoleLocalDiagnosticCopy(
	surface: LocalDiagnosticSurface = "console",
): Promise<string> {
	return createLocalDiagnosticCopy({ surface });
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
	};
}
