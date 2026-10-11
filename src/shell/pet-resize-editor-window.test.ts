// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
	getByLabelMock,
	monitorFromPointMock,
	currentMonitorMock,
	webviewWindowConstructorMock,
	webviewWindowInstances,
	showMock,
	setFocusMock,
	emitMock,
	closeMock,
	recordRendererDiagnosticMock,
} = vi.hoisted(() => ({
	getByLabelMock: vi.fn(),
	monitorFromPointMock: vi.fn(),
	currentMonitorMock: vi.fn(),
	webviewWindowConstructorMock: vi.fn(),
	webviewWindowInstances: [] as Array<{
		once: ReturnType<typeof vi.fn>;
		emit: ReturnType<typeof vi.fn>;
	}>,
	showMock: vi.fn(async () => undefined),
	setFocusMock: vi.fn(async () => undefined),
	emitMock: vi.fn(async (_eventName: string, _payload: unknown) => undefined),
	closeMock: vi.fn(async () => undefined),
	recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/window", () => ({
	monitorFromPoint: monitorFromPointMock,
	currentMonitor: currentMonitorMock,
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
	WebviewWindow: class MockWebviewWindow {
		static getByLabel = getByLabelMock;
		once = vi.fn();
		emit = vi.fn(async () => undefined);

		constructor(label: string, options: unknown) {
			webviewWindowConstructorMock(label, options);
			webviewWindowInstances.push(this);
		}
	},
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

vi.mock("./pet-chat-event-relay", () => ({
  emitAuthenticatedChatEvent: async (eventName: string, envelope: Record<string, unknown>) => {
    const { sourceWindow, targetWindow, transportId, ...payload } = envelope;
    expect(sourceWindow).toBe("main");
    expect(targetWindow).toBe("pet-resize-editor");
    expect(transportId).toEqual(expect.any(String));
    return emitMock(eventName, payload);
  },
}));

import {
	closePetResizeEditorWindow,
	emitPetResizeEditorInitPayload,
	isPetResizeEditorWindowOpen,
	openPetResizeEditorWindow,
	PET_RESIZE_EDITOR_INIT_EVENT,
	PET_RESIZE_EDITOR_WINDOW_LABEL,
	resolveResizeEditorOverlayMetrics,
} from "./pet-resize-editor-window";

const monitor = {
	name: "Display 1",
	position: { x: -1920, y: 0 },
	size: { width: 3840, height: 2160 },
	workArea: {
		position: { x: -1920, y: 40 },
		size: { width: 3840, height: 2040 },
	},
	scaleFactor: 2,
};

describe("pet-resize-editor-window", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		webviewWindowInstances.length = 0;
		window.history.replaceState(null, "", "http://localhost:3000/");
		monitorFromPointMock.mockResolvedValue(monitor);
		currentMonitorMock.mockResolvedValue(null);
		getByLabelMock.mockResolvedValue(null);
	});

	it("resolves overlay metrics from the monitor containing the main window center", async () => {
		await expect(
			resolveResizeEditorOverlayMetrics({
				outerPositionPhysicalPx: { x: -300, y: 500 },
				outerSizePhysicalPx: { width: 400, height: 600 },
			}),
		).resolves.toEqual({
			originPhysicalPx: { x: -1920, y: 40 },
			sizePhysicalPx: { width: 3840, height: 2040 },
			sizeLogicalPx: { width: 1920, height: 1020 },
			scaleFactor: 2,
			boundsKind: "work-area",
		});

		expect(monitorFromPointMock).toHaveBeenCalledWith(-100, 800);
	});

	it("resolves a bounded overlay around the main window when an editor size is provided", async () => {
		await expect(
			resolveResizeEditorOverlayMetrics(
				{
					outerPositionPhysicalPx: { x: -300, y: 500 },
					outerSizePhysicalPx: { width: 400, height: 600 },
					outerSizeLogicalPx: { width: 200, height: 300 },
					scaleFactor: 2,
				},
				"work-area",
				{ width: 624, height: 880 },
			),
		).resolves.toEqual({
			originPhysicalPx: { x: -724, y: 40 },
			sizePhysicalPx: { width: 1248, height: 1760 },
			sizeLogicalPx: { width: 624, height: 880 },
			scaleFactor: 2,
			boundsKind: "work-area",
		});
	});

	it("creates a transparent fixed editor window around the resolved resize surface without sending init before boot", async () => {
		await openPetResizeEditorWindow({
			mainWindow: {
				outerPositionPhysicalPx: { x: -300, y: 500 },
				outerSizePhysicalPx: { width: 400, height: 600 },
				outerSizeLogicalPx: { width: 200, height: 300 },
				scaleFactor: 2,
			},
			initPayload: { petScale: 1.2 },
			editorSizeLogicalPx: { width: 624, height: 880 },
		});

		expect(webviewWindowConstructorMock).toHaveBeenCalledWith(
			PET_RESIZE_EDITOR_WINDOW_LABEL,
			expect.objectContaining({
				url: "http://localhost:3000/?view=pet-resize-editor",
				x: -362,
				y: 20,
				width: 624,
				height: 880,
				resizable: false,
				decorations: false,
				transparent: true,
				alwaysOnTop: true,
				skipTaskbar: true,
				shadow: false,
				focus: true,
			}),
		);

		const createdHandler = webviewWindowInstances[0]?.once.mock.calls.find(
			([eventName]) => eventName === "tauri://created",
		)?.[1];
		await createdHandler?.();

		expect(webviewWindowInstances[0]?.emit).not.toHaveBeenCalled();
	});

	it("emits init payload to an existing resize editor after boot readiness", async () => {
		getByLabelMock.mockResolvedValue({
			emit: emitMock,
		});

		await expect(
			emitPetResizeEditorInitPayload({ petScale: 1.2 }),
		).resolves.toBe(true);

		expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_INIT_EVENT, {
			petScale: 1.2,
		});
	});

	it("focuses an existing resize editor and re-sends init payload", async () => {
		getByLabelMock.mockResolvedValue({
			show: showMock,
			setFocus: setFocusMock,
			emit: emitMock,
			close: closeMock,
		});

		await openPetResizeEditorWindow({
			mainWindow: {
				outerPositionPhysicalPx: { x: 20, y: 30 },
				outerSizePhysicalPx: { width: 320, height: 440 },
			},
			initPayload: { petScale: 0.9 },
		});

		expect(showMock).toHaveBeenCalledOnce();
		expect(setFocusMock).toHaveBeenCalledOnce();
		expect(emitMock).toHaveBeenCalledWith(PET_RESIZE_EDITOR_INIT_EVENT, {
			petScale: 0.9,
		});
		expect(webviewWindowConstructorMock).not.toHaveBeenCalled();
	});

	it("reports whether the resize editor window is still open", async () => {
		getByLabelMock.mockResolvedValueOnce({ close: closeMock });
		await expect(isPetResizeEditorWindowOpen()).resolves.toBe(true);

		getByLabelMock.mockResolvedValueOnce(null);
		await expect(isPetResizeEditorWindowOpen()).resolves.toBe(false);

		getByLabelMock.mockRejectedValueOnce(new Error("bridge unavailable"));
		await expect(isPetResizeEditorWindowOpen()).resolves.toBe(false);
	});

	it("closes an existing resize editor window", async () => {
		getByLabelMock.mockResolvedValue({
			close: closeMock,
		});

		await closePetResizeEditorWindow();

		expect(closeMock).toHaveBeenCalledOnce();
	});

	it("returns null and records diagnostics when no monitor can be resolved", async () => {
		monitorFromPointMock.mockResolvedValue(null);
		currentMonitorMock.mockResolvedValue(null);

		await expect(
			openPetResizeEditorWindow({
				mainWindow: {
					outerPositionPhysicalPx: { x: 20, y: 30 },
					outerSizePhysicalPx: { width: 320, height: 440 },
				},
			}),
		).resolves.toBeNull();

		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "main",
			category: "resize-editor-monitor-unavailable",
			severity: "warn",
			message: "failed to resolve resize editor monitor",
			payload: {
				label: PET_RESIZE_EDITOR_WINDOW_LABEL,
				view: "pet-resize-editor",
			},
		});
	});
});
