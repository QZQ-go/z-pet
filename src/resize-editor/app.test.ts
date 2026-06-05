// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	PET_RESIZE_EDITOR_APPLY_EVENT,
	PET_RESIZE_EDITOR_CANCEL_EVENT,
	PET_RESIZE_EDITOR_INIT_EVENT,
	PET_RESIZE_EDITOR_READY_EVENT,
	type PetResizeEditorInitPayload,
} from "./events";

const {
	emitMock,
	listenMock,
	closeMock,
	listenersByEvent,
} = vi.hoisted(() => {
	const eventListeners = new Map<string, Array<(event: { payload: unknown }) => void>>();

	return {
		emitMock: vi.fn(async () => undefined),
		listenMock: vi.fn((eventName: string, handler: (event: { payload: unknown }) => void) => {
			const listeners = eventListeners.get(eventName) ?? [];
			listeners.push(handler);
			eventListeners.set(eventName, listeners);
			return Promise.resolve(() => {
				eventListeners.set(
					eventName,
					(eventListeners.get(eventName) ?? []).filter((item) => item !== handler),
				);
			});
		}),
		closeMock: vi.fn(async () => undefined),
		listenersByEvent: eventListeners,
	};
});

vi.mock("@tauri-apps/api/event", () => ({
	emit: emitMock,
	listen: listenMock,
}));

vi.mock("@tauri-apps/api/window", () => ({
	getCurrentWindow: () => ({
		close: closeMock,
	}),
}));

import { mountPetResizeEditorApp } from "./app";

function dispatchTauriEvent(eventName: string, payload: unknown): void {
	for (const listener of listenersByEvent.get(eventName) ?? []) {
		listener({ payload });
	}
}

function createInitPayload(): PetResizeEditorInitPayload {
	return {
		handoffId: "handoff-1",
		petScale: 1,
		maxPetScale: 1.5,
		visualSnapshot: {
			mode: "idle",
			frontAssetSrc: "/idle.webp",
			backAssetSrc: "/working.webp",
		},
		mainWindow: {
			outerPositionPhysicalPx: { x: 200, y: 300 },
			outerSizePhysicalPx: { width: 464, height: 584 },
			outerSizeLogicalPx: { width: 464, height: 584 },
			scaleFactor: 1,
		},
		overlay: {
			originPhysicalPx: { x: 0, y: 0 },
			sizePhysicalPx: { width: 1920, height: 1080 },
			sizeLogicalPx: { width: 1920, height: 1080 },
			scaleFactor: 1,
			boundsKind: "work-area",
		},
	};
}

describe("pet resize editor app", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		listenersByEvent.clear();
		vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
			callback(0);
			return 1;
		});
	});

	it("announces boot readiness, renders the idle preview, then announces preview readiness", async () => {
		const root = document.createElement("div");
		const payload = createInitPayload();

		await mountPetResizeEditorApp(root);
		dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, payload);

		expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_READY_EVENT, {
			phase: "boot",
			handoffId: undefined,
		});
		expect(root.querySelector<HTMLImageElement>(".pet-card__image--front")?.src).toContain("/idle.webp");
		expect(root.querySelector("[data-resize-scale-label-value]")?.textContent).toBe("53%");
		expect(root.querySelector("[data-resize-editor-slider]")).toBeNull();
		expect(root.querySelectorAll("[data-resize-corner]")).toHaveLength(4);
		expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_READY_EVENT, {
			phase: "preview",
			handoffId: "handoff-1",
		});
	});

	it("emits apply with the draft scale from a resize handle drag", async () => {
		const root = document.createElement("div");

		await mountPetResizeEditorApp(root);
		dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());

		const handle = root.querySelector<HTMLElement>('[data-resize-corner="bottom-right"]');
		if (!handle) {
			throw new Error("Expected resize handle");
		}

		handle.dispatchEvent(new MouseEvent("mousedown", {
			bubbles: true,
			button: 0,
			screenX: 100,
			screenY: 100,
		}));
		window.dispatchEvent(new MouseEvent("mousemove", {
			screenX: 280,
			screenY: 100,
		}));
		window.dispatchEvent(new MouseEvent("mouseup"));
		root
			.querySelector<HTMLElement>("[data-resize-editor-action='apply']")
			?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

		expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_APPLY_EVENT, {
			handoffId: "handoff-1",
			petScale: 1.5,
		});
	});

	it("treats Escape as cancel", async () => {
		const root = document.createElement("div");

		await mountPetResizeEditorApp(root);
		dispatchTauriEvent(PET_RESIZE_EDITOR_INIT_EVENT, createInitPayload());
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

		expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_CANCEL_EVENT, {
			handoffId: "handoff-1",
		});
	});
});
