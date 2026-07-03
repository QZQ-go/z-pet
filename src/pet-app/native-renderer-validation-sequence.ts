import type { PetRuntimeCommand } from "../runtime/pet-runtime-contract";

export interface NativeRendererValidationStep {
	delayMs: number;
	command: Extract<
		PetRuntimeCommand,
		| { type: "toggle-working" }
		| { type: "play-action-group" }
		| { type: "stop-action-group" }
	>;
}

export interface NativeRendererValidationSequence {
	id:
		| "idle-once-loop-idle"
		| "idle-once-loop-idle-repeat"
		| "idle-working-idle-once-loop-idle"
		| "idle-working-idle-once-loop-idle-repeat";
	steps: readonly NativeRendererValidationStep[];
}

const ENV_FLAG = "VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE";
const QUERY_KEY = "nativeRendererValidationSequence";
const DEFAULT_VISIBILITY_POLL_INTERVAL_MS = 250;
const DEFAULT_VISIBILITY_TIMEOUT_MS = 10_000;

const IDLE_ONCE_LOOP_IDLE_SEQUENCE: NativeRendererValidationSequence = {
	id: "idle-once-loop-idle",
	steps: createIdleOnceLoopIdleSteps({ cycles: 1, cycleMs: 8_500 }),
};

const IDLE_ONCE_LOOP_IDLE_REPEAT_SEQUENCE: NativeRendererValidationSequence = {
	id: "idle-once-loop-idle-repeat",
	steps: createIdleOnceLoopIdleSteps({ cycles: 6, cycleMs: 8_500 }),
};

const IDLE_WORKING_IDLE_ONCE_LOOP_IDLE_SEQUENCE: NativeRendererValidationSequence = {
	id: "idle-working-idle-once-loop-idle",
	steps: createIdleWorkingIdleOnceLoopIdleSteps({ cycles: 1, cycleMs: 12_500 }),
};

const IDLE_WORKING_IDLE_ONCE_LOOP_IDLE_REPEAT_SEQUENCE: NativeRendererValidationSequence = {
	id: "idle-working-idle-once-loop-idle-repeat",
	steps: createIdleWorkingIdleOnceLoopIdleSteps({
		cycles: 4,
		cycleMs: 12_500,
	}),
};

export function resolveNativeRendererValidationSequence(): NativeRendererValidationSequence | null {
	if (!import.meta.env.DEV) {
		return null;
	}

	const value = resolveValidationSequenceToken();
	if (value === "idle-once-loop-idle") {
		return IDLE_ONCE_LOOP_IDLE_SEQUENCE;
	}
	if (value === "idle-once-loop-idle-repeat") {
		return IDLE_ONCE_LOOP_IDLE_REPEAT_SEQUENCE;
	}
	if (value === "idle-working-idle-once-loop-idle") {
		return IDLE_WORKING_IDLE_ONCE_LOOP_IDLE_SEQUENCE;
	}
	if (value === "idle-working-idle-once-loop-idle-repeat") {
		return IDLE_WORKING_IDLE_ONCE_LOOP_IDLE_REPEAT_SEQUENCE;
	}

	return null;
}

function createIdleOnceLoopIdleSteps({
	cycles,
	cycleMs,
}: {
	cycles: number;
	cycleMs: number;
}): NativeRendererValidationStep[] {
	const steps: NativeRendererValidationStep[] = [];
	for (let index = 0; index < cycles; index += 1) {
		const offsetMs = index * cycleMs;
		steps.push(
			{
				delayMs: offsetMs + 1_500,
				command: {
					type: "play-action-group",
					actionToken: "feedback-head-pat",
					actionGroupId: "feedback-head-pat",
				},
			},
			{
				delayMs: offsetMs + 4_000,
				command: {
					type: "play-action-group",
					actionToken: "rest-phone",
					actionGroupId: "rest-phone",
				},
			},
			{
				delayMs: offsetMs + 7_000,
				command: {
					type: "stop-action-group",
					actionToken: "rest-phone",
					actionGroupId: "rest-phone",
				},
			},
		);
	}
	return steps;
}

function createIdleWorkingIdleOnceLoopIdleSteps({
	cycles,
	cycleMs,
}: {
	cycles: number;
	cycleMs: number;
}): NativeRendererValidationStep[] {
	const steps: NativeRendererValidationStep[] = [];
	for (let index = 0; index < cycles; index += 1) {
		const offsetMs = index * cycleMs;
		steps.push(
			{
				delayMs: offsetMs + 1_200,
				command: { type: "toggle-working" },
			},
			{
				delayMs: offsetMs + 3_000,
				command: { type: "toggle-working" },
			},
			{
				delayMs: offsetMs + 5_000,
				command: {
					type: "play-action-group",
					actionToken: "feedback-head-pat",
					actionGroupId: "feedback-head-pat",
				},
			},
			{
				delayMs: offsetMs + 8_000,
				command: {
					type: "play-action-group",
					actionToken: "rest-phone",
					actionGroupId: "rest-phone",
				},
			},
			{
				delayMs: offsetMs + 11_000,
				command: {
					type: "stop-action-group",
					actionToken: "rest-phone",
					actionGroupId: "rest-phone",
				},
			},
		);
	}
	return steps;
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
