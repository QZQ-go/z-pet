// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWindowsNativeLayeredRendererAdapter } from "./windows-native-layered-renderer-adapter";
import type { PetWindowController } from "../shell/pet-window";
import type { NativeRendererFrameProjectionPlan } from "./native-renderer-frame-projection";

const {
	attachNativePetSurfaceSpikeMock,
	closeNativePetSurfaceSpikeMock,
	closeNativePetDcompSurfaceSpikeMock,
	readNativePetSurfaceSpikeSnapshotMock,
	submitNativePetSurfaceFrameProjectionMock,
	submitNativePetSurfaceFlipFrameProjectionMock,
	shouldOwnHostVisibilityForNativePetSurfaceSpikeMock,
} = vi.hoisted(() => ({
	attachNativePetSurfaceSpikeMock: vi.fn(async () => ({
		supported: true,
		visible: true,
		frameCount: 1,
		width: 160,
		height: 220,
		x: 20,
		y: 30,
		currentFrameIndex: 0,
		rightClickCount: 0,
		lastError: null,
	})),
	closeNativePetSurfaceSpikeMock: vi.fn(async () => ({})),
	closeNativePetDcompSurfaceSpikeMock: vi.fn(async () => ({})),
	readNativePetSurfaceSpikeSnapshotMock: vi.fn(async () => ({
		supported: true,
		visible: true,
		frameCount: 1,
		width: 160,
		height: 220,
		x: 420,
		y: 260,
		currentFrameIndex: 0,
		rightClickCount: 0,
		lastError: null,
	})),
	submitNativePetSurfaceFrameProjectionMock: vi.fn(async () => ({
		supported: true,
		visible: true,
		frameCount: 36,
		width: 160,
		height: 220,
		x: 20,
		y: 30,
		currentFrameIndex: 0,
		rightClickCount: 0,
		lastError: null,
	})),
	submitNativePetSurfaceFlipFrameProjectionMock: vi.fn(async () => ({
		supported: true,
		visible: true,
		frameCount: 36,
		width: 160,
		height: 220,
		x: 20,
		y: 30,
		currentFrameIndex: 0,
		rightClickCount: 0,
		lastError: null,
	})),
	shouldOwnHostVisibilityForNativePetSurfaceSpikeMock: vi.fn(() => true),
}));

vi.mock("../shell/native-pet-surface-spike", () => ({
	attachNativePetSurfaceSpike: attachNativePetSurfaceSpikeMock,
	closeNativePetSurfaceSpike: closeNativePetSurfaceSpikeMock,
	closeNativePetDcompSurfaceSpike: closeNativePetDcompSurfaceSpikeMock,
	readNativePetSurfaceSpikeSnapshot: readNativePetSurfaceSpikeSnapshotMock,
	submitNativePetSurfaceFrameProjection: submitNativePetSurfaceFrameProjectionMock,
	submitNativePetSurfaceFlipFrameProjection:
		submitNativePetSurfaceFlipFrameProjectionMock,
	shouldOwnHostVisibilityForNativePetSurfaceSpike:
		shouldOwnHostVisibilityForNativePetSurfaceSpikeMock,
}));

function createProjectionPlan(
	overrides: {
		id: string;
		playbackKind: NativeRendererFrameProjectionPlan["manifest"]["playbackKind"];
		submitOn: NativeRendererFrameProjectionPlan["cacheCommit"]["submitOn"];
		actionToken: NativeRendererFrameProjectionPlan["manifest"]["actionToken"];
		actionGroupId: string;
		visualSrc?: string;
		fromVisualSrc?: string;
		transitionFromActionToken?: NativeRendererFrameProjectionPlan["manifest"]["transitionFromActionToken"];
		transitionToActionToken?: NativeRendererFrameProjectionPlan["manifest"]["transitionToActionToken"];
	} = {
		id: "idle:idle-loop",
		playbackKind: "idle-loop",
		submitOn: "open",
		actionToken: "idle",
		actionGroupId: "idle",
	},
): NativeRendererFrameProjectionPlan {
	return {
		id: overrides.id,
		visualSource: {
			src: overrides.visualSrc ?? `asset://suite/${overrides.id}.webp`,
			hitTestSrc: `asset://suite/${overrides.id}-hit.webp`,
			diagnosticSourceKind: "image-manager",
		},
		manifest: {
			mode: overrides.actionToken === "idle" ? "idle" : "action",
			actionToken: overrides.actionToken,
			actionGroupId: overrides.actionGroupId,
			playbackKind: overrides.playbackKind,
			frameCount: 36,
			durationMs: overrides.playbackKind === "idle-loop" ? 0 : 2_000,
			logicalSize: { maxEdgePx: 384 },
			alphaHitTestThreshold: 18,
			diagnosticSourceKind: "image-manager",
			assetSrcKind: "app-data",
			selectedAppliedActionId: null,
			effectPresets: [],
			returnToActionToken: overrides.playbackKind === "idle-loop" ? null : "idle",
			transitionFromActionToken: overrides.transitionFromActionToken ?? null,
			transitionToActionToken: overrides.transitionToActionToken ?? null,
		},
		...(overrides.fromVisualSrc
			? {
					transitionFromVisualSource: {
						src: overrides.fromVisualSrc,
						hitTestSrc: overrides.fromVisualSrc,
						diagnosticSourceKind: "image-manager" as const,
					},
				}
			: {}),
		cacheCommit: {
			submitOn: overrides.submitOn,
			hotPathFrameTransfer: false,
		},
	};
}

describe("windows native layered renderer adapter", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		attachNativePetSurfaceSpikeMock.mockClear();
		closeNativePetSurfaceSpikeMock.mockClear();
		closeNativePetDcompSurfaceSpikeMock.mockClear();
		readNativePetSurfaceSpikeSnapshotMock.mockClear();
		submitNativePetSurfaceFrameProjectionMock.mockClear();
		submitNativePetSurfaceFlipFrameProjectionMock.mockClear();
		shouldOwnHostVisibilityForNativePetSurfaceSpikeMock.mockClear();
	});

	it("wraps the current native surface spike helpers behind the renderer adapter contract", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();
		const root = document.createElement("div");
		const windowController = {} as PetWindowController;

		expect(adapter.backend).toBe("windows-native-layered");
		expect(adapter.ownsHostVisibility).toBe(true);

		const snapshot = await adapter.attach({
			root,
			windowController,
			suppressHostWindow: false,
		});

		expect(attachNativePetSurfaceSpikeMock).toHaveBeenCalledWith({
			root,
			windowController,
			suppressHostWindow: false,
			frameProjection: null,
			mode: undefined,
		});
		expect(snapshot).toEqual(expect.objectContaining({
			supported: true,
			visible: true,
			frameCount: 1,
		}));

		await adapter.close();

		expect(closeNativePetSurfaceSpikeMock).toHaveBeenCalledOnce();
		expect(closeNativePetDcompSurfaceSpikeMock).toHaveBeenCalledOnce();
	});

	it("reads the latest native surface snapshot through the adapter", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();

		await expect(adapter.readSnapshot?.()).resolves.toEqual(expect.objectContaining({
			visible: true,
			x: 420,
			y: 260,
		}));
		expect(readNativePetSurfaceSpikeSnapshotMock).toHaveBeenCalledOnce();
	});

	it("passes the open idle projection into the native surface helper", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();
		const root = document.createElement("div");
		const windowController = {} as PetWindowController;

		await adapter.attach({
			root,
			windowController,
			suppressHostWindow: true,
			frameProjectionPlans: [
				createProjectionPlan({
					id: "idle:idle-loop",
					playbackKind: "idle-loop",
					submitOn: "open",
					actionToken: "idle",
					actionGroupId: "idle",
					visualSrc: "asset://suite/idle.webp",
				}),
			],
		});

		expect(attachNativePetSurfaceSpikeMock).toHaveBeenLastCalledWith({
			root,
			windowController,
			suppressHostWindow: true,
			frameProjection: {
				visualSrc: "asset://suite/idle.webp",
				sampleSize: 384,
				frameCount: 36,
				alphaHitTestThreshold: 18,
			},
			mode: undefined,
		});
	});

	it("can force idle mode for packaged experimental renderer preference", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter({
			mode: "idle",
			ownsHostVisibility: true,
		});
		const root = document.createElement("div");
		const windowController = {} as PetWindowController;

		expect(adapter.ownsHostVisibility).toBe(true);

		await adapter.attach({
			root,
			windowController,
			suppressHostWindow: false,
		});

		expect(attachNativePetSurfaceSpikeMock).toHaveBeenCalledWith({
			root,
			windowController,
			suppressHostWindow: false,
			frameProjection: null,
			mode: "idle",
		});
	});

	it("caches action-switch projection manifests without exposing visual sources", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();

		await adapter.attach({
			root: document.createElement("div"),
			windowController: {} as PetWindowController,
			suppressHostWindow: true,
			frameProjectionPlans: [
				createProjectionPlan(),
				createProjectionPlan({
					id: "feedback-head-pat:once-then-idle",
					playbackKind: "once-then-idle",
					submitOn: "action-switch",
					actionToken: "feedback-head-pat",
					actionGroupId: "feedback-head-pat",
					visualSrc: "asset://suite/private-head-pat.webp",
				}),
				createProjectionPlan({
					id: "rest-phone:loop",
					playbackKind: "loop",
					submitOn: "action-switch",
					actionToken: "rest-phone",
					actionGroupId: "rest-phone",
					visualSrc: "data:image/png;base64,secret",
				}),
			],
		});

		const cacheSnapshot = adapter.getFrameCacheSnapshot?.() ?? [];

		expect(cacheSnapshot.map((entry) => ({
			id: entry.id,
			submitOn: entry.submitOn,
			playbackKind: entry.manifest.playbackKind,
			actionToken: entry.manifest.actionToken,
			hasVisualSource: entry.hasVisualSource,
		}))).toEqual([
			{
				id: "idle:idle-loop",
				submitOn: "open",
				playbackKind: "idle-loop",
				actionToken: "idle",
				hasVisualSource: true,
			},
			{
				id: "feedback-head-pat:once-then-idle",
				submitOn: "action-switch",
				playbackKind: "once-then-idle",
				actionToken: "feedback-head-pat",
				hasVisualSource: true,
			},
			{
				id: "rest-phone:loop",
				submitOn: "action-switch",
				playbackKind: "loop",
				actionToken: "rest-phone",
				hasVisualSource: true,
			},
		]);
		expect(JSON.stringify(cacheSnapshot)).not.toContain("private-head-pat");
		expect(JSON.stringify(cacheSnapshot)).not.toContain("data:image");

		await adapter.close();

		expect(adapter.getFrameCacheSnapshot?.()).toEqual([]);
	});

	it("resolves accepted runtime action transitions from cached projection manifests", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();
		const windowController = {} as PetWindowController;

		await adapter.attach({
			root: document.createElement("div"),
			windowController,
			suppressHostWindow: true,
			frameProjectionPlans: [
				createProjectionPlan(),
				createProjectionPlan({
					id: "feedback-head-pat:once-then-idle",
					playbackKind: "once-then-idle",
					submitOn: "action-switch",
					actionToken: "feedback-head-pat",
					actionGroupId: "feedback-head-pat",
					visualSrc: "asset://suite/head-pat.webp",
				}),
			],
		});

		const transitionPromise = adapter.submitRuntimeActionTransition?.({
			status: "accepted",
			mode: "feedback-head-pat",
			actionToken: "feedback-head-pat",
			actionGroupId: "feedback-head-pat",
			snapshot: {
				mode: "feedback-head-pat",
				visualSlot: "feedback-head-pat",
				actionToken: "feedback-head-pat",
				actionGroupId: "feedback-head-pat",
				updatedAt: "2026-06-28T00:00:00.000Z",
			},
		});

		expect(submitNativePetSurfaceFlipFrameProjectionMock).toHaveBeenCalledWith({
			windowController,
			frameProjection: {
				visualSrc: "asset://suite/head-pat.webp",
				fromVisualSrc: "asset://suite/idle:idle-loop.webp",
				sampleSize: 384,
				frameCount: 36,
				alphaHitTestThreshold: 18,
			},
		});
		expect(submitNativePetSurfaceFrameProjectionMock).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(680);

		await expect(transitionPromise).resolves.toEqual({
			status: "accepted",
			cachePlanId: "feedback-head-pat:once-then-idle",
			actionToken: "feedback-head-pat",
			actionGroupId: "feedback-head-pat",
			playbackKind: "once-then-idle",
		});
		expect(submitNativePetSurfaceFrameProjectionMock).toHaveBeenCalledWith({
			windowController,
			frameProjection: {
				visualSrc: "asset://suite/head-pat.webp",
				sampleSize: 384,
				frameCount: 36,
				alphaHitTestThreshold: 18,
			},
		});
		expect(closeNativePetSurfaceSpikeMock).not.toHaveBeenCalled();
	});

	it("submits cached flip handoff frames for working toggle transitions", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();
		const windowController = {} as PetWindowController;

		await adapter.attach({
			root: document.createElement("div"),
			windowController,
			suppressHostWindow: true,
			frameProjectionPlans: [
				createProjectionPlan(),
				createProjectionPlan({
					id: "idle-to-working:flip-handoff",
					playbackKind: "flip-handoff",
					submitOn: "action-switch",
					actionToken: "working",
					actionGroupId: "working",
					visualSrc: "asset://suite/working.webp",
					fromVisualSrc: "asset://suite/idle.webp",
					transitionFromActionToken: "idle",
					transitionToActionToken: "working",
				}),
			],
		});

		await expect(adapter.submitRuntimeActionTransition?.({
			status: "accepted",
			mode: "working",
			snapshot: {
				mode: "working",
				visualSlot: "working",
				updatedAt: "2026-07-03T00:00:00.000Z",
			},
		})).resolves.toEqual({
			status: "accepted",
			cachePlanId: "idle-to-working:flip-handoff",
			actionToken: "working",
			actionGroupId: "working",
			playbackKind: "flip-handoff",
		});
		expect(submitNativePetSurfaceFlipFrameProjectionMock).toHaveBeenCalledWith({
			windowController,
			frameProjection: {
				visualSrc: "asset://suite/working.webp",
				fromVisualSrc: "asset://suite/idle.webp",
				sampleSize: 384,
				frameCount: 36,
				alphaHitTestThreshold: 18,
			},
		});
		expect(submitNativePetSurfaceFrameProjectionMock).not.toHaveBeenCalled();
	});

	it("flips before submitting cached loop action frames", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();
		const windowController = {} as PetWindowController;

		await adapter.attach({
			root: document.createElement("div"),
			windowController,
			suppressHostWindow: true,
			frameProjectionPlans: [
				createProjectionPlan(),
				createProjectionPlan({
					id: "rest-phone:loop",
					playbackKind: "loop",
					submitOn: "action-switch",
					actionToken: "rest-phone",
					actionGroupId: "rest-phone",
					visualSrc: "asset://suite/rest-phone.webp",
				}),
			],
		});

		const transitionPromise = adapter.submitRuntimeActionTransition?.({
			status: "accepted",
			mode: "rest-phone",
			actionToken: "rest-phone",
			actionGroupId: "rest-phone",
			snapshot: {
				mode: "rest-phone",
				visualSlot: "rest-phone",
				actionToken: "rest-phone",
				actionGroupId: "rest-phone",
				updatedAt: "2026-07-03T00:00:00.000Z",
			},
		});

		expect(submitNativePetSurfaceFlipFrameProjectionMock).toHaveBeenCalledWith({
			windowController,
			frameProjection: {
				visualSrc: "asset://suite/rest-phone.webp",
				fromVisualSrc: "asset://suite/idle:idle-loop.webp",
				sampleSize: 384,
				frameCount: 36,
				alphaHitTestThreshold: 18,
			},
		});
		expect(submitNativePetSurfaceFrameProjectionMock).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(680);

		await expect(transitionPromise).resolves.toEqual({
			status: "accepted",
			cachePlanId: "rest-phone:loop",
			actionToken: "rest-phone",
			actionGroupId: "rest-phone",
			playbackKind: "loop",
		});
		expect(submitNativePetSurfaceFrameProjectionMock).toHaveBeenCalledWith({
			windowController,
			frameProjection: {
				visualSrc: "asset://suite/rest-phone.webp",
				sampleSize: 384,
				frameCount: 36,
				alphaHitTestThreshold: 18,
			},
		});
	});

	it("ignores runtime action transitions without a cached projection plan", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();

		await adapter.attach({
			root: document.createElement("div"),
			windowController: {} as PetWindowController,
			suppressHostWindow: true,
			frameProjectionPlans: [createProjectionPlan()],
		});

		await expect(adapter.submitRuntimeActionTransition?.({
			status: "accepted",
			mode: "feedback-shy",
			actionToken: "feedback-shy",
			actionGroupId: "feedback-shy",
			snapshot: {
				mode: "feedback-shy",
				visualSlot: "feedback-shy",
				actionToken: "feedback-shy",
				actionGroupId: "feedback-shy",
				updatedAt: "2026-06-28T00:00:00.000Z",
			},
		})).resolves.toEqual({
			status: "ignored",
			reason: "missing-cache-plan",
			actionToken: "feedback-shy",
			actionGroupId: "feedback-shy",
		});
		expect(submitNativePetSurfaceFrameProjectionMock).not.toHaveBeenCalled();
	});
});
