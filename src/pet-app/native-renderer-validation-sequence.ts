import type { PetRuntimeCommand } from "../runtime/pet-runtime-contract";

export interface NativeRendererValidationStep {
	delayMs: number;
	command: Extract<
		PetRuntimeCommand,
		{ type: "play-action-group" } | { type: "stop-action-group" }
	>;
}

export interface NativeRendererValidationSequence {
	id: "idle-once-loop-idle";
	steps: readonly NativeRendererValidationStep[];
}

const ENV_FLAG = "VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE";
const QUERY_KEY = "nativeRendererValidationSequence";
const DEFAULT_VISIBILITY_POLL_INTERVAL_MS = 250;
const DEFAULT_VISIBILITY_TIMEOUT_MS = 10_000;

const IDLE_ONCE_LOOP_IDLE_SEQUENCE: NativeRendererValidationSequence = {
	id: "idle-once-loop-idle",
	steps: [
		{
			delayMs: 1_500,
			command: {
				type: "play-action-group",
				actionToken: "feedback-head-pat",
				actionGroupId: "feedback-head-pat",
			},
		},
		{
			delayMs: 4_000,
			command: {
				type: "play-action-group",
				actionToken: "rest-phone",
				actionGroupId: "rest-phone",
			},
		},
		{
			delayMs: 7_000,
			command: {
				type: "stop-action-group",
				actionToken: "rest-phone",
				actionGroupId: "rest-phone",
			},
		},
	],
};

export function resolveNativeRendererValidationSequence(): NativeRendererValidationSequence | null {
	if (!import.meta.env.DEV) {
		return null;
	}

	const value = resolveValidationSequenceToken();
	if (value === "idle-once-loop-idle") {
		return IDLE_ONCE_LOOP_IDLE_SEQUENCE;
	}

	return null;
}

function resolveValidationSequenceToken(): string | null {
	const envValue = import.meta.env[ENV_FLAG];
	if (typeof envValue === "string" && envValue.trim()) {
		return envValue.trim();
	}

	try {
		const queryValue = new URLSearchParams(window.location.search).get(QUERY_KEY);
		return queryValue?.trim() || null;
	} catch {
		return null;
	}
}

export function startNativeRendererValidationSequence({
	sequence,
	isNativeRendererVisible,
	dispatchRuntimeCommand,
	setTimeoutFn = window.setTimeout.bind(window),
	visibilityPollIntervalMs = DEFAULT_VISIBILITY_POLL_INTERVAL_MS,
	visibilityTimeoutMs = DEFAULT_VISIBILITY_TIMEOUT_MS,
}: {
	sequence: NativeRendererValidationSequence | null;
	isNativeRendererVisible: () => boolean;
	dispatchRuntimeCommand: (command: PetRuntimeCommand) => unknown | Promise<unknown>;
	setTimeoutFn?: (handler: () => void, timeout?: number) => number;
	visibilityPollIntervalMs?: number;
	visibilityTimeoutMs?: number;
}): void {
	if (!sequence) {
		return;
	}

	const startSequence = () => {
		for (const step of sequence.steps) {
			setTimeoutFn(() => {
				if (!isNativeRendererVisible()) {
					return;
				}
				void dispatchRuntimeCommand(step.command);
			}, step.delayMs);
		}
	};

	if (isNativeRendererVisible()) {
		startSequence();
		return;
	}

	let elapsedMs = 0;
	const pollForVisibility = () => {
		if (isNativeRendererVisible()) {
			startSequence();
			return;
		}
		elapsedMs += visibilityPollIntervalMs;
		if (elapsedMs >= visibilityTimeoutMs) {
			return;
		}
		setTimeoutFn(pollForVisibility, visibilityPollIntervalMs);
	};

	setTimeoutFn(pollForVisibility, visibilityPollIntervalMs);
}
