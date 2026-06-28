// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachPetNativeRendererController } from "./native-renderer-controller";
import type { PetRendererBackend } from "./pet-renderer-backend";
import type {
	NativeRendererAdapter,
	NativeRendererSnapshot,
} from "./windows-native-layered-renderer-adapter";
import { createWindowControllerSpy, flushMicrotasks } from "./test-helpers";

const {
	invokeMock,
	listenMock,
	presenceCommandHandlers,
	recordRendererDiagnosticMock,
} = vi.hoisted(() => ({
	invokeMock: vi.fn(async () => undefined),
	listenMock: vi.fn(async (
		eventName: string,
		handler: (event: { payload: unknown }) => void,
	) => {
		if (eventName === "z-pet://presence/command") {
			presenceCommandHandlers.push(handler);
		}
		return vi.fn();
	}),
	presenceCommandHandlers: [] as Array<(event: { payload: unknown }) => void>,
	recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: invokeMock,
}));

vi.mock("@tauri-apps/api/event", () => ({
	emit: vi.fn(async () => undefined),
	listen: listenMock,
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

function createSnapshot(
	overrides: Partial<NativeRendererSnapshot> = {},
): NativeRendererSnapshot {
	return {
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
		...overrides,
	};
}

function createDeferred<T>(): {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (error: unknown) => void;
} {
	let resolve: (value: T) => void = () => {};
	let reject: (error: unknown) => void = () => {};
	const promise = new Promise<T>((promiseResolve, promiseReject) => {
		resolve = promiseResolve;
		reject = promiseReject;
	});

	return { promise, resolve, reject };
}

function createAdapter(options: {
	backend?: PetRendererBackend;
	ownsHostVisibility?: boolean;
	attach?: NativeRendererAdapter["attach"];
	submitRuntimeActionTransition?: NativeRendererAdapter["submitRuntimeActionTransition"];
	readSnapshot?: NativeRendererAdapter["readSnapshot"];
} = {}): NativeRendererAdapter & {
	attachMock: ReturnType<typeof vi.fn<NativeRendererAdapter["attach"]>>;
	closeMock: ReturnType<typeof vi.fn<NativeRendererAdapter["close"]>>;
	readSnapshotMock: ReturnType<
		typeof vi.fn<NonNullable<NativeRendererAdapter["readSnapshot"]>>
	>;
	submitRuntimeActionTransitionMock: ReturnType<
		typeof vi.fn<NonNullable<NativeRendererAdapter["submitRuntimeActionTransition"]>>
	>;
} {
	const attachMock = vi.fn<NativeRendererAdapter["attach"]>(
		options.attach ??
			(async () => createSnapshot()),
	);
	const closeMock = vi.fn<NativeRendererAdapter["close"]>(async () => undefined);
	const readSnapshotMock = vi.fn<
		NonNullable<NativeRendererAdapter["readSnapshot"]>
	>(options.readSnapshot ?? (async () => createSnapshot({ x: 120, y: 180 })));
	const submitRuntimeActionTransitionMock = vi.fn<
		NonNullable<NativeRendererAdapter["submitRuntimeActionTransition"]>
	>(
		options.submitRuntimeActionTransition ??
			(async () => ({
				status: "accepted",
				cachePlanId: "feedback-head-pat:once-then-idle",
				actionToken: "feedback-head-pat",
				actionGroupId: "feedback-head-pat",
				playbackKind: "once-then-idle",
			})),
	);

	return {
		backend: options.backend ?? "windows-native-layered",
		ownsHostVisibility: options.ownsHostVisibility ?? true,
		attach: attachMock,
		submitRuntimeActionTransition: submitRuntimeActionTransitionMock,
		readSnapshot: readSnapshotMock,
		close: closeMock,
		attachMock,
		closeMock,
		readSnapshotMock,
		submitRuntimeActionTransitionMock,
	};
}

describe("native renderer controller", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		invokeMock.mockClear();
		listenMock.mockClear();
		presenceCommandHandlers.length = 0;
		recordRendererDiagnosticMock.mockClear();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("leaves the WebView host alone when no native adapter is selected", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();

		attachPetNativeRendererController({
			root,
			windowController,
			adapter: null,
		});
		await flushMicrotasks(4);

		expect(windowController.windowOperationCalls).toEqual([]);
		expect(recordRendererDiagnosticMock).not.toHaveBeenCalled();
	});

	it("keeps the host hidden after a native renderer attaches", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const adapter = createAdapter();
		const setWebViewRenderingActive = vi.fn();

		attachPetNativeRendererController({
			root,
			windowController,
			adapter,
			setWebViewRenderingActive,
		});
		await flushMicrotasks(4);

		expect(adapter.attachMock).toHaveBeenCalledWith({
			root,
			windowController,
			suppressHostWindow: false,
			frameProjectionPlans: undefined,
		});
		expect(setWebViewRenderingActive).toHaveBeenCalledWith(false);
		expect(windowController.showWindowCalls).toBe(0);

		await windowController.triggerVisibilityChange(true);
		await flushMicrotasks(4);

		expect(windowController.windowOperationCalls).toContain("hide-window-transient");
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer",
				severity: "info",
				payload: expect.objectContaining({
					backend: "windows-native-layered",
					ownsHostVisibility: true,
					supported: true,
					visible: true,
				}),
			}),
		);
	});

	it("syncs native renderer position into the saved WebView window state", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const adapter = createAdapter({
			readSnapshot: async () => createSnapshot({ x: 420, y: 260 }),
		});

		attachPetNativeRendererController({ root, windowController, adapter });
		await flushMicrotasks(4);

		await vi.advanceTimersByTimeAsync(1000);
		await flushMicrotasks(4);

		expect(adapter.readSnapshotMock).toHaveBeenCalledOnce();
		expect(windowController.saveWindowOuterPositionCalls).toContainEqual({
			x: 420,
			y: 260,
		});
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer-position-sync",
				severity: "info",
				payload: expect.objectContaining({
					reason: "interval",
					x: 420,
					y: 260,
				}),
			}),
		);
	});

	it("submits accepted runtime action transitions only after native visibility is active", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const adapter = createAdapter();
		const commandResult = {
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
		} as const;

		const controller = attachPetNativeRendererController({
			root,
			windowController,
			adapter,
		});

		await controller?.submitRuntimeCommandResult(commandResult);
		expect(adapter.submitRuntimeActionTransitionMock).not.toHaveBeenCalled();

		await flushMicrotasks(4);
		await controller?.submitRuntimeCommandResult(commandResult);

		expect(adapter.submitRuntimeActionTransitionMock).toHaveBeenCalledWith(commandResult);
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer-action-transition",
				severity: "info",
				payload: expect.objectContaining({
					actionToken: "feedback-head-pat",
					cachePlanId: "feedback-head-pat:once-then-idle",
					playbackKind: "once-then-idle",
				}),
			}),
		);
	});

	it("restores the WebView host when attach returns unsupported", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const setWebViewRenderingActive = vi.fn();
		const adapter = createAdapter({
			attach: async () => createSnapshot({ supported: false, visible: false }),
		});

		attachPetNativeRendererController({
			root,
			windowController,
			adapter,
			setWebViewRenderingActive,
		});
		await flushMicrotasks(4);

		expect(setWebViewRenderingActive).toHaveBeenCalledWith(true);
		expect(windowController.windowOperationCalls).toContain("show-window");
		expect(adapter.closeMock).toHaveBeenCalledOnce();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer-fallback",
				severity: "warn",
				payload: expect.objectContaining({
					fallbackReason: "unsupported",
					supported: false,
					visible: false,
				}),
			}),
		);
	});

	it("restores the WebView host when attach throws", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const error = new Error("native attach failed");
		const adapter = createAdapter({
			attach: async () => {
				throw error;
			},
		});

		attachPetNativeRendererController({ root, windowController, adapter });
		await flushMicrotasks(4);

		expect(windowController.windowOperationCalls).toContain("show-window");
		expect(adapter.closeMock).toHaveBeenCalledOnce();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer-fallback",
				severity: "warn",
				payload: expect.objectContaining({
					fallbackReason: "attach-failed",
					supported: false,
					visible: false,
				}),
			}),
		);
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer",
				severity: "warn",
				error,
				payload: expect.objectContaining({
					backend: "windows-native-layered",
				}),
			}),
		);
	});

	it("restores the WebView host without attaching when frame projection fails", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const adapter = createAdapter();

		attachPetNativeRendererController({
			root,
			windowController,
			adapter,
			frameProjection: {
				ok: false,
				fallbackReason: "missing-once-action-visual",
				diagnostics: {
					mode: "action",
					actionToken: "feedback-head-pat",
					actionGroupId: "feedback-head-pat",
				},
			},
		});
		await flushMicrotasks(4);

		expect(adapter.attachMock).not.toHaveBeenCalled();
		expect(adapter.closeMock).toHaveBeenCalledOnce();
		expect(windowController.windowOperationCalls).toContain("show-window");
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer-fallback",
				payload: expect.objectContaining({
					fallbackReason: "projection-failed",
				}),
			}),
		);
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer-projection",
				severity: "warn",
				payload: expect.objectContaining({
					fallbackReason: "missing-once-action-visual",
					actionToken: "feedback-head-pat",
				}),
			}),
		);
	});

	it("releases native visibility when the user explicitly shows the WebView pet", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const adapter = createAdapter();
		const setWebViewRenderingActive = vi.fn();

		attachPetNativeRendererController({
			root,
			windowController,
			adapter,
			setWebViewRenderingActive,
		});
		await flushMicrotasks(4);

		await windowController.triggerVisibilityChange(true, { reason: "visible" });
		await flushMicrotasks(4);

		expect(setWebViewRenderingActive).toHaveBeenNthCalledWith(1, false);
		expect(setWebViewRenderingActive).toHaveBeenNthCalledWith(2, true);
		expect(windowController.saveWindowOuterPositionCalls).toContainEqual({
			x: 120,
			y: 180,
		});
		expect(adapter.closeMock).toHaveBeenCalledOnce();
		expect(invokeMock).toHaveBeenCalledWith(
			"write_native_desktop_renderer_presence",
			{ visible: true },
		);
		expect(invokeMock).toHaveBeenCalledWith(
			"write_native_desktop_renderer_presence",
			{ visible: false },
		);
		const hideCallsBefore = windowController.windowOperationCalls.filter(
			(operation) => operation === "hide-window-transient",
		).length;

		await windowController.triggerVisibilityChange(true);
		await flushMicrotasks(4);

		expect(windowController.windowOperationCalls.filter(
			(operation) => operation === "hide-window-transient",
		)).toHaveLength(hideCallsBefore);
	});

	it("hides native visibility from a system presence desktop command", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const adapter = createAdapter();
		const setWebViewRenderingActive = vi.fn();

		attachPetNativeRendererController({
			root,
			windowController,
			adapter,
			setWebViewRenderingActive,
		});
		await flushMicrotasks(4);

		expect(presenceCommandHandlers).toHaveLength(1);
		presenceCommandHandlers[0]?.({
			payload: {
				command: "hide",
				targetPresence: "desktop",
				source: "system-presence",
			},
		});
		await flushMicrotasks(4);

		expect(adapter.closeMock).toHaveBeenCalledOnce();
		expect(setWebViewRenderingActive).toHaveBeenLastCalledWith(false);
		expect(windowController.windowOperationCalls).not.toContain("show-window");
		expect(windowController.saveWindowOuterPositionCalls).toContainEqual({
			x: 120,
			y: 180,
		});
		expect(invokeMock).toHaveBeenCalledWith(
			"write_native_desktop_renderer_presence",
			{ visible: false },
		);
	});

	it("ignores system presence desktop show commands while native visibility is active", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const adapter = createAdapter();

		attachPetNativeRendererController({ root, windowController, adapter });
		await flushMicrotasks(4);
		const hideCallsBeforeCommand = windowController.windowOperationCalls.filter(
			(operation) => operation === "hide-window-transient",
		).length;

		presenceCommandHandlers[0]?.({
			payload: {
				command: "show",
				targetPresence: "desktop",
				source: "system-presence",
			},
		});
		await flushMicrotasks(4);

		expect(adapter.closeMock).not.toHaveBeenCalled();
		expect(windowController.windowOperationCalls).not.toContain("show-window");
		expect(windowController.windowOperationCalls.filter(
			(operation) => operation === "hide-window-transient",
		)).toHaveLength(hideCallsBeforeCommand);
	});

	it("honors user show intent while attach is still pending", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const deferredAttach = createDeferred<NativeRendererSnapshot | null>();
		const adapter = createAdapter({
			attach: async () => deferredAttach.promise,
		});

		attachPetNativeRendererController({ root, windowController, adapter });
		await flushMicrotasks(2);

		await windowController.triggerVisibilityChange(true, { reason: "visible" });
		deferredAttach.resolve(createSnapshot());
		await flushMicrotasks(6);

		expect(adapter.closeMock).toHaveBeenCalledOnce();
		expect(windowController.windowOperationCalls).toContain("show-window");
		expect(windowController.windowOperationCalls).not.toContain("hide-window-transient");
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "native-pet-renderer-fallback",
				payload: expect.objectContaining({
					fallbackReason: "user-show-intent",
				}),
			}),
		);
	});

	it("does not hide the WebView host for non-owning diagnostics", async () => {
		const root = document.createElement("div");
		const windowController = createWindowControllerSpy();
		const adapter = createAdapter({ ownsHostVisibility: false });

		attachPetNativeRendererController({ root, windowController, adapter });
		await flushMicrotasks(4);
		await windowController.triggerVisibilityChange(true);
		await flushMicrotasks(4);

		expect(adapter.attachMock).toHaveBeenCalledWith(
			expect.objectContaining({ suppressHostWindow: false }),
		);
		expect(windowController.windowOperationCalls).not.toContain("hide-window-transient");
		expect(windowController.showWindowCalls).toBe(0);
	});
});
