// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
	resolveNativeRendererValidationSequence,
	startNativeRendererValidationSequence,
} from "./native-renderer-validation-sequence";
import type { PetRuntimeCommand } from "../runtime/pet-runtime-contract";

describe("native renderer validation sequence", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		window.history.replaceState({}, "", "/");
	});

	it("resolves the dev-only idle once loop sequence from env", () => {
		vi.stubEnv("DEV", true);
		vi.stubEnv(
			"VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE",
			"idle-once-loop-idle",
		);

		expect(resolveNativeRendererValidationSequence()).toMatchObject({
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
		});
	});

	it("resolves the validation sequence from query params", () => {
		vi.stubEnv("DEV", true);
		window.history.replaceState(
			{},
			"",
			"/?nativeRendererValidationSequence=idle-once-loop-idle",
		);

		expect(resolveNativeRendererValidationSequence()?.id).toBe(
			"idle-once-loop-idle",
		);
	});

	it("resolves the repeated action-switch soak sequence from env", () => {
		vi.stubEnv("DEV", true);
		vi.stubEnv(
			"VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE",
			"idle-once-loop-idle-repeat",
		);

		const sequence = resolveNativeRendererValidationSequence();

		expect(sequence?.id).toBe("idle-once-loop-idle-repeat");
		expect(sequence?.steps).toHaveLength(18);
		expect(sequence?.steps[0]).toMatchObject({
			delayMs: 1_500,
			command: {
				type: "play-action-group",
				actionToken: "feedback-head-pat",
			},
		});
		expect(sequence?.steps[sequence.steps.length - 1]).toMatchObject({
			delayMs: 49_500,
			command: {
				type: "stop-action-group",
				actionToken: "rest-phone",
			},
		});
	});

	it("resolves the flip parity sequence with working toggles before action handoffs", () => {
		vi.stubEnv("DEV", true);
		vi.stubEnv(
			"VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE",
			"idle-working-idle-once-loop-idle",
		);

		expect(resolveNativeRendererValidationSequence()).toMatchObject({
			id: "idle-working-idle-once-loop-idle",
			steps: [
				{
					delayMs: 1_200,
					command: { type: "toggle-working" },
				},
				{
					delayMs: 3_000,
					command: { type: "toggle-working" },
				},
				{
					delayMs: 5_000,
					command: {
						type: "play-action-group",
						actionToken: "feedback-head-pat",
						actionGroupId: "feedback-head-pat",
					},
				},
				{
					delayMs: 8_000,
					command: {
						type: "play-action-group",
						actionToken: "rest-phone",
						actionGroupId: "rest-phone",
					},
				},
				{
					delayMs: 11_000,
					command: {
						type: "stop-action-group",
						actionToken: "rest-phone",
						actionGroupId: "rest-phone",
					},
				},
			],
		});
	});

	it("resolves the repeated flip parity soak sequence from env", () => {
		vi.stubEnv("DEV", true);
		vi.stubEnv(
			"VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE",
			"idle-working-idle-once-loop-idle-repeat",
		);

		const sequence = resolveNativeRendererValidationSequence();

		expect(sequence?.id).toBe("idle-working-idle-once-loop-idle-repeat");
		expect(sequence?.steps).toHaveLength(20);
		expect(sequence?.steps[0]).toMatchObject({
			delayMs: 1_200,
			command: { type: "toggle-working" },
		});
		expect(sequence?.steps[sequence.steps.length - 1]).toMatchObject({
			delayMs: 48_500,
			command: {
				type: "stop-action-group",
				actionToken: "rest-phone",
			},
		});
	});

	it("does not resolve outside dev", () => {
		vi.stubEnv("DEV", false);
		vi.stubEnv(
			"VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE",
			"idle-once-loop-idle",
		);

		expect(resolveNativeRendererValidationSequence()).toBeNull();
	});

	it("dispatches steps only while the native renderer is visible", () => {
		const dispatchRuntimeCommand = vi.fn();
		const timers: Array<() => void> = [];
		const sequence = {
			id: "idle-once-loop-idle" as const,
			steps: [
				{
					delayMs: 1,
					command: {
						type: "play-action-group",
						actionToken: "feedback-head-pat",
						actionGroupId: "feedback-head-pat",
					} satisfies PetRuntimeCommand,
				},
				{
					delayMs: 2,
					command: {
						type: "play-action-group",
						actionToken: "rest-phone",
						actionGroupId: "rest-phone",
					} satisfies PetRuntimeCommand,
				},
			],
		};
		let visible = true;

		startNativeRendererValidationSequence({
			sequence,
			isNativeRendererVisible: () => visible,
			dispatchRuntimeCommand,
			setTimeoutFn(handler) {
				timers.push(handler);
				return timers.length;
			},
		});

		expect(timers).toHaveLength(2);
		timers[0]();
		visible = false;
		timers[1]();

		expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(1);
		expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
			type: "play-action-group",
			actionToken: "feedback-head-pat",
			actionGroupId: "feedback-head-pat",
		});
	});

	it("starts the sequence after the native renderer becomes visible", () => {
		const dispatchRuntimeCommand = vi.fn();
		const timers: Array<() => void> = [];
		const timeouts: number[] = [];
		const sequence = {
			id: "idle-once-loop-idle" as const,
			steps: [
				{
					delayMs: 1,
					command: {
						type: "play-action-group",
						actionToken: "feedback-head-pat",
						actionGroupId: "feedback-head-pat",
					} satisfies PetRuntimeCommand,
				},
			],
		};
		let visible = false;

		startNativeRendererValidationSequence({
			sequence,
			isNativeRendererVisible: () => visible,
			dispatchRuntimeCommand,
			visibilityPollIntervalMs: 10,
			visibilityTimeoutMs: 50,
			setTimeoutFn(handler, timeout) {
				timers.push(handler);
				timeouts.push(timeout ?? 0);
				return timers.length;
			},
		});

		expect(timeouts).toEqual([10]);
		visible = true;
		timers[0]();

		expect(timeouts).toEqual([10, 1]);
		timers[1]();
		expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
			type: "play-action-group",
			actionToken: "feedback-head-pat",
			actionGroupId: "feedback-head-pat",
		});
	});
});
