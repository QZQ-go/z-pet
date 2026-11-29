import { beforeEach, describe, expect, it, vi } from "vitest";

const {
	recordRendererDiagnosticMock,
	getByLabelMock,
	tauriEmitMock,
	tauriListenMock,
	tauriInvokeMock,
	setPetVisibilityReason,
} = vi.hoisted(() => ({
	recordRendererDiagnosticMock: vi.fn(),
	getByLabelMock: vi.fn(),
	tauriEmitMock: vi.fn(async () => undefined),
	tauriListenMock: vi.fn(),
	...(() => {
		let petVisibilityReason: "visible" | "hidden-by-user" | "hidden-by-chat-handoff" = "visible";
		return {
			setPetVisibilityReason(reason: typeof petVisibilityReason) {
				petVisibilityReason = reason;
			},
			tauriInvokeMock: vi.fn(async (command: string, args?: { reason?: typeof petVisibilityReason }) => {
				switch (command) {
					case "read_pet_visibility_reason":
						return petVisibilityReason;
					case "write_pet_visibility_reason":
						petVisibilityReason = args?.reason ?? "visible";
						return undefined;
					case "mark_pet_hidden_by_chat_handoff":
						petVisibilityReason = "hidden-by-chat-handoff";
						return undefined;
					case "clear_pet_chat_handoff_visibility_reason":
						if (petVisibilityReason === "hidden-by-chat-handoff") {
							petVisibilityReason = "visible";
						}
						return undefined;
					default:
						return undefined;
				}
			}),
		};
	})(),
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
	WebviewWindow: {
		getByLabel: getByLabelMock,
	},
}));

vi.mock("@tauri-apps/api/dpi", () => ({
	LogicalPosition: class LogicalPosition {
		constructor(
			public x: number,
			public y: number,
		) {}
	},
	LogicalSize: class LogicalSize {
		constructor(
			public width: number,
			public height: number,
		) {}
	},
}));

vi.mock("@tauri-apps/api/event", () => ({
	emit: tauriEmitMock,
	listen: tauriListenMock,
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: tauriInvokeMock,
}));

import {
	createPetChatHandoffController,
	PET_CHAT_COMPANION_STAGE_CLOSING_EVENT,
	PET_CHAT_COMPANION_STAGE_FAILED_EVENT,
	PET_CHAT_COMPANION_STAGE_READY_EVENT,
	PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT,
} from "./pet-chat-handoff";
import type { PetPresenceSnapshot } from "./pet-visibility-reason";
import { PET_CHAT_WINDOW_HIDDEN_EVENT } from "./pet-chat-window-visibility";

function createListenerHarness() {
	const listeners = new Map<string, (event: { payload: unknown }) => void>();
	const listen = vi.fn(async (
		eventName: string,
		handler: (event: { payload: unknown }) => void,
	) => {
		listeners.set(eventName, handler);
		return vi.fn(() => {
			listeners.delete(eventName);
		});
	});
	const emit = vi.fn(async () => undefined);

	return {
		listen,
		emit,
		dispatch(eventName: string, payload: unknown): void {
			listeners.get(eventName)?.({ payload });
		},
	};
}

function createTimerHarness() {
	let timerHandler: (() => void) | null = null;
	const setTimer = vi.fn((handler: () => void) => {
		timerHandler = handler;
		return 1 as unknown as ReturnType<typeof setTimeout>;
	});
	const clearTimer = vi.fn(() => {
		timerHandler = null;
	});

	return {
		setTimer,
		clearTimer,
		fire(): void {
			timerHandler?.();
		},
	};
}

function createVisibilityReasonController(initialReason: "visible" | "hidden-by-user" | "hidden-by-chat-handoff" = "visible") {
	let reason = initialReason;

	return {
		readReason: vi.fn(async () => reason),
		readPresenceSnapshot: vi.fn(async (): Promise<PetPresenceSnapshot> => {
			const activePresence: PetPresenceSnapshot["activePresence"] =
				reason === "hidden-by-chat-handoff" ? "chatDocked" : "desktop";

			return {
				activePresence,
				visibilityReason: reason,
				mainWindowVisible: reason === "visible",
				chatWindowOpen: reason === "hidden-by-chat-handoff",
				chatPresenceFolded: false,
			};
		}),
		writeReason: vi.fn(async (nextReason: typeof reason) => {
			reason = nextReason;
		}),
		markHiddenByChatHandoff: vi.fn(async () => {
			reason = "hidden-by-chat-handoff";
		}),
		clearChatHandoffReason: vi.fn(async () => {
			if (reason === "hidden-by-chat-handoff") {
				reason = "visible";
			}
		}),
		showMainPet: vi.fn(async () => {
			reason = "visible";
		}),
		writeNativeDesktopRendererPresence: vi.fn(async () => undefined),
		setReason(nextReason: typeof reason): void {
			reason = nextReason;
		},
	};
}

async function flushPromises(): Promise<void> {
	await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe("pet-chat-handoff", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		setPetVisibilityReason("visible");
	});

	it("enters chatDocking and requests companion stage readiness without hiding main", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
			now: () => new Date("2026-06-02T06:30:00.000Z"),
		});

		await expect(controller.beginHandoff({ handoffId: "handoff-1" })).resolves.toEqual({
			handoffId: "handoff-1",
			state: "chatDocking",
		});

		expect(controller.getState()).toBe("chatDocking");
		expect(mainWindow.hide).not.toHaveBeenCalled();
		expect(harness.emit).toHaveBeenCalledWith(PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT, {
			handoffId: "handoff-1",
			sourceWindow: "main",
			targetWindow: "pet-chat",
			createdAt: "2026-06-02T06:30:00.000Z",
		});
	});

	it("hides main only after a matching companion-stage-ready payload", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const visibilityReason = createVisibilityReasonController();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
			visibilityReasonController: visibilityReason,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
			handoffId: "handoff-1",
			stage: "companion",
			supports: ["idle", "thinking"],
		});
		await flushPromises();

		expect(mainWindow.hide).toHaveBeenCalledOnce();
		expect(mainWindow.show).not.toHaveBeenCalled();
		expect(controller.getState()).toBe("chatDocked");
	});

	it("keeps main visible when ready payload lacks required idle/thinking support", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const visibilityReason = createVisibilityReasonController();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
			visibilityReasonController: visibilityReason,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
			handoffId: "handoff-1",
			stage: "companion",
			supports: ["idle"],
		});
		await flushPromises();

		expect(mainWindow.hide).not.toHaveBeenCalled();
		expect(controller.getState()).toBe("chatDocking");
	});

	it("restores main after stage failure or ready timeout", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const visibilityReason = createVisibilityReasonController();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
			visibilityReasonController: visibilityReason,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, {
			handoffId: "handoff-1",
			reason: "snapshot-missing",
		});
		await flushPromises();

		expect(mainWindow.show).toHaveBeenCalledOnce();
		expect(controller.getState()).toBe("desktop");

		await controller.beginHandoff({ handoffId: "handoff-2" });
		timers.fire();
		await flushPromises();

		expect(mainWindow.show).toHaveBeenCalledTimes(2);
		expect(controller.getState()).toBe("desktop");
	});

	it("restores main after a companion-stage-closing event", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
			handoffId: "handoff-1",
			stage: "companion",
			supports: ["idle", "thinking"],
		});
		await flushPromises();
		harness.dispatch(PET_CHAT_COMPANION_STAGE_CLOSING_EVENT, {
			handoffId: "handoff-1",
			reason: "user-closed-chat",
		});
		await flushPromises();

		expect(mainWindow.hide).toHaveBeenCalledOnce();
		expect(mainWindow.show).toHaveBeenCalledOnce();
		expect(controller.getState()).toBe("desktop");
	});

	it("restores main on hide and waits for the new stage before revealing retained chat", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
			visibilityReasonController: createVisibilityReasonController(),
		});
		const ready = (handoffId: string) => harness.dispatch(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
			handoffId,
			stage: "companion",
			supports: ["idle", "thinking"],
		});

		await controller.beginHandoff({ handoffId: "old" });
		ready("old");
		await flushPromises();
		harness.dispatch(PET_CHAT_WINDOW_HIDDEN_EVENT, { revision: 1 });
		await flushPromises();
		expect(mainWindow.show).toHaveBeenCalledOnce();
		expect(controller.getState()).toBe("desktop");

		const revealRetainedWindow = vi.fn(async () => undefined);
		const reopening = controller.beginHandoff({ handoffId: "new", revealRetainedWindow });
		await flushPromises();
		ready("old");
		await flushPromises();
		expect(revealRetainedWindow).not.toHaveBeenCalled();
		ready("new");
		await expect(reopening).resolves.toMatchObject({ state: "chatDocked" });
		expect(mainWindow.hide).toHaveBeenCalledTimes(2);
		expect(mainWindow.hide.mock.invocationCallOrder[1]).toBeLessThan(revealRetainedWindow.mock.invocationCallOrder[0]);

		harness.dispatch(PET_CHAT_WINDOW_HIDDEN_EVENT, { revision: 1 });
		await flushPromises();
		expect(controller.getState()).toBe("chatDocked");
		expect(mainWindow.show).toHaveBeenCalledOnce();
	});

	it("restores the main frame captured before chat docking", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
			outerPosition: vi.fn(async () => ({ x: 200, y: 320 })),
			outerSize: vi.fn(async () => ({ width: 720, height: 960 })),
			scaleFactor: vi.fn(async () => 2),
			setPosition: vi.fn(async () => undefined),
			setSize: vi.fn(async () => undefined),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
			handoffId: "handoff-1",
			stage: "companion",
			supports: ["idle", "thinking"],
		});
		await flushPromises();
		harness.dispatch(PET_CHAT_COMPANION_STAGE_CLOSING_EVENT, {
			handoffId: "handoff-1",
			reason: "user-closed-chat",
		});
		await flushPromises();

		expect(mainWindow.setSize).toHaveBeenCalledWith(expect.objectContaining({
			width: 360,
			height: 480,
		}));
		expect(mainWindow.setPosition).toHaveBeenCalledWith(expect.objectContaining({
			x: 100,
			y: 160,
		}));
		expect(mainWindow.show).toHaveBeenCalledOnce();
	});

	it("still restores main visibility when frame snapshot is unavailable", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, {
			handoffId: "handoff-1",
			reason: "stage-failed",
		});
		await flushPromises();

		expect(mainWindow.show).toHaveBeenCalledOnce();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(expect.objectContaining({
			category: "chat-companion-handoff-frame-snapshot-unavailable",
			severity: "warn",
		}));
	});

	it("restores main after the chat window is destroyed", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		let destroyedHandler: (() => void) | undefined;
		const chatWindow = {
			once: vi.fn(async (eventName: string, handler: () => void) => {
				if (eventName === "tauri://destroyed") {
					destroyedHandler = handler;
				}
				return vi.fn();
			}),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
		});

		await controller.beginHandoff({ handoffId: "handoff-1", chatWindow });
		if (!destroyedHandler) {
			throw new Error("Expected destroyed handler to be registered");
		}
		destroyedHandler();
		await flushPromises();

		expect(mainWindow.show).toHaveBeenCalledOnce();
		expect(controller.getState()).toBe("desktop");
	});

	it("recovers when chat window lifecycle listener registration fails", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const chatWindow = {
			once: vi.fn(async () => {
				throw new Error("listen failed");
			}),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
		});

		await controller.beginHandoff({ handoffId: "handoff-1", chatWindow });
		await flushPromises();

		expect(mainWindow.hide).not.toHaveBeenCalled();
		expect(mainWindow.show).toHaveBeenCalledOnce();
		expect(controller.getState()).toBe("desktop");
	});

	it("does not show main during recovery when it was not visible before handoff", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => false),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, {
			handoffId: "handoff-1",
			reason: "stage-failed",
		});
		await flushPromises();

		expect(mainWindow.show).not.toHaveBeenCalled();
		expect(controller.getState()).toBe("desktop");
	});

	it("does not override user-hidden visibility during recovery", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => undefined),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const visibilityReason = createVisibilityReasonController();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
			visibilityReasonController: visibilityReason,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
			handoffId: "handoff-1",
			stage: "companion",
			supports: ["idle", "thinking"],
		});
		await flushPromises();
		visibilityReason.setReason("hidden-by-user");
		harness.dispatch(PET_CHAT_COMPANION_STAGE_CLOSING_EVENT, {
			handoffId: "handoff-1",
			reason: "user-closed-chat",
		});
		await flushPromises();

		expect(mainWindow.hide).toHaveBeenCalledOnce();
		expect(mainWindow.show).not.toHaveBeenCalled();
		expect(controller.getState()).toBe("desktop");
	});

	it("records a low-sensitive warning diagnostic when main restore fails", async () => {
		const mainWindow = {
			hide: vi.fn(async () => undefined),
			show: vi.fn(async () => {
				throw new Error("restore failed");
			}),
			isVisible: vi.fn(async () => true),
		};
		const harness = createListenerHarness();
		const timers = createTimerHarness();
		const controller = createPetChatHandoffController({
			getMainWindow: async () => mainWindow,
			listen: harness.listen,
			emit: harness.emit,
			setTimer: timers.setTimer,
			clearTimer: timers.clearTimer,
		});

		await controller.beginHandoff({ handoffId: "handoff-1" });
		harness.dispatch(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, {
			handoffId: "handoff-1",
			reason: "stage-failed",
		});
		await flushPromises();

		expect(controller.getState()).toBe("desktop");
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(expect.objectContaining({
			category: "chat-companion-handoff-restore-failed",
			severity: "warn",
			payload: expect.objectContaining({
				handoffId: "handoff-1",
				reason: "stage-failed",
				sourceWindow: "main",
				targetWindow: "pet-chat",
			}),
		}));
	});
});
