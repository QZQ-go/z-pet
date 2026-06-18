import { describe, expect, it } from "vitest";
import {
	collectPetStageCssVariables,
	createPetStageDiagnosticsStore,
	createPetStageDiagnosticsCopy,
	createPetStageFitTraceEntry,
	createPetStageLayoutHealthSnapshot,
	isPetStageDebugEnabled,
} from "./pet-stage-diagnostics";
import type { PetStageViewportLayout } from "./pet-stage-viewport";

const fittingLayout = {
	availableRect: { x: 0, y: 0, width: 240, height: 240 },
	scale: 0.75,
	subjectFrameWidth: 240,
	subjectFrameHeight: 330,
	offsetX: 0,
	offsetY: -90,
	visualRect: { x: 30, y: 0, width: 180, height: 240 },
	fits: true,
	overflow: { x: false, y: false },
	isConstrainedBy: "height",
	visualGeometryStatus: "ready",
} satisfies PetStageViewportLayout;

describe("pet stage diagnostics", () => {
	it("keeps a bounded stage fit trace ring buffer", () => {
		const store = createPetStageDiagnosticsStore({ capacity: 2 });

		store.append(createPetStageFitTraceEntry({
			timestamp: 1,
			surface: "chat-rail-stage",
			reason: "mount",
			viewportRect: fittingLayout.availableRect,
			layout: fittingLayout,
		}));
		store.append(createPetStageFitTraceEntry({
			timestamp: 2,
			surface: "chat-rail-stage",
			reason: "resize-observer",
			viewportRect: fittingLayout.availableRect,
			layout: fittingLayout,
		}));
		store.append(createPetStageFitTraceEntry({
			timestamp: 3,
			surface: "chat-rail-stage",
			reason: "window-resize",
			viewportRect: fittingLayout.availableRect,
			layout: fittingLayout,
		}));

		expect(store.listRecent().map((entry) => entry.timestamp)).toEqual([2, 3]);
		expect(store.listRecent(1).map((entry) => entry.timestamp)).toEqual([3]);
	});

	it("builds low-sensitivity trace entries from layout facts", () => {
		const entry = createPetStageFitTraceEntry({
			timestamp: 42,
			surface: "chat-rail-stage",
			reason: "sidebar-drag",
			viewportRect: { x: 0, y: 0, width: 240, height: 240 },
			runtimeRect: { x: 0, y: 0, width: 240, height: 240 },
			subjectFrameRect: { x: 0, y: -90, width: 240, height: 330 },
			imageRect: { x: 30, y: 0, width: 180, height: 240 },
			previousScale: 1,
			layout: fittingLayout,
		});

		expect(entry).toMatchObject({
			timestamp: 42,
			surface: "chat-rail-stage",
			reason: "sidebar-drag",
			previousScale: 1,
			nextScale: 0.75,
			fits: true,
			constrainedBy: "height",
			visualGeometryStatus: "ready",
			isBelowMinScale: false,
			clipContainerRect: { x: 0, y: 0, width: 240, height: 240 },
			overflow: {
				subjectFrame: true,
				image: false,
				visual: false,
			},
			finalClipOverflow: {
				subjectFrame: true,
				image: false,
				visual: false,
			},
		});
		expect(JSON.stringify(entry)).not.toContain("asset://");
		expect(JSON.stringify(entry)).not.toContain("data:image");
		expect(JSON.stringify(entry)).not.toContain("/Users/");
		expect(JSON.stringify(entry)).not.toContain("sk-secret");
	});

	it("translates layout visual rect into DOM coordinates for overflow checks", () => {
		const entry = createPetStageFitTraceEntry({
			timestamp: 43,
			surface: "chat-rail-stage",
			reason: "resize-observer",
			viewportRect: { x: 100, y: 50, width: 240, height: 240 },
			runtimeRect: { x: 100, y: 50, width: 240, height: 240 },
			layout: fittingLayout,
		});

		expect(entry.visualRect).toEqual({
			x: 130,
			y: 50,
			width: 180,
			height: 240,
		});
		expect(entry.overflow.visual).toBe(false);
	});

	it("records post-transform clipping and chat core availability without sensitive content", () => {
		const entry = createPetStageFitTraceEntry({
			timestamp: 44,
			surface: "chat-rail-stage",
			reason: "window-resize",
			viewportRect: { x: 0, y: 0, width: 240, height: 240 },
			runtimeRect: { x: 0, y: 0, width: 240, height: 240 },
			postTransformVisualRect: { x: 20, y: 210, width: 200, height: 60 },
			stageMode: "compact",
			composerRect: { x: 260, y: 420, width: 500, height: 96 },
			messagesRect: { x: 260, y: 72, width: 500, height: 320 },
			messagesScrollHeight: 640,
			messagesClientHeight: 320,
			viewportHeight: 560,
			layout: {
				...fittingLayout,
				isBelowMinScale: true,
			},
		});

		expect(entry).toMatchObject({
			stageMode: "compact",
			isBelowMinScale: true,
			postTransformVisualRect: { x: 20, y: 210, width: 200, height: 60 },
			finalClipOverflow: {
				subjectFrame: false,
				image: false,
				visual: true,
			},
			chatCore: {
				composerInViewport: true,
				messagesScrollable: true,
			},
		});
		expect(JSON.stringify(entry)).not.toContain("今天想聊什么");
		expect(JSON.stringify(entry)).not.toContain("sk-secret");
	});

	it("creates a bounded diagnostic copy without asset URLs or secrets", () => {
		const store = createPetStageDiagnosticsStore({ capacity: 4 });
		store.append(createPetStageFitTraceEntry({
			timestamp: 12,
			surface: "chat-rail-stage",
			reason: "manual-debug",
			viewportRect: { x: 0, y: 0, width: 240, height: 240 },
			layout: fittingLayout,
		}));

		const copy = createPetStageDiagnosticsCopy({
			store,
			surface: "chat-rail-stage",
		});
		const parsed = JSON.parse(copy);

		expect(parsed.kind).toBe("pet-stage-diagnostics");
		expect(parsed.surface).toBe("chat-rail-stage");
		expect(parsed.entries).toHaveLength(1);
		expect(parsed.entries[0].reason).toBe("manual-debug");
		expect(copy).not.toContain("asset://");
		expect(copy).not.toContain("data:image");
		expect(copy).not.toContain("/Users/");
		expect(copy).not.toContain("sk-secret");
	});

	it("creates health snapshots that detect runtime and visual overflow", () => {
		const snapshot = createPetStageLayoutHealthSnapshot({
			containerRect: { x: 0, y: 0, width: 260, height: 220 },
			runtimeRect: { x: -2, y: 0, width: 270, height: 220 },
			subjectFrameRect: { x: 0, y: -80, width: 240, height: 330 },
			imageRect: { x: 30, y: 0, width: 180, height: 220 },
			visualRect: { x: 20, y: 10, width: 260, height: 230 },
			scale: 0.8,
			cssVariables: {
				"--pet-scale": "0.8",
				"--pet-subject-frame-width": "256px",
			},
			documentWidth: 500,
			documentClientWidth: 480,
		});

		expect(snapshot.overflow).toEqual({
			documentX: true,
			runtimeX: true,
			runtimeY: false,
			visualX: true,
			visualY: true,
		});
	});

	it("copies only whitelisted CSS variables", () => {
		const variables = collectPetStageCssVariables({
			"--pet-scale": " 0.75 ",
			"--pet-subject-frame-width": "240px",
			"--pet-chat-companion-fit-scale": "0.75",
			"--pet-chat-companion-floor-x": "130px",
			"--pet-chat-companion-floor-y": "320px",
			"--pet-chat-companion-floor-height": "42px",
			"--pet-chat-companion-visual-bottom": "335px",
			"--asset-url": "asset://local/private.webp",
			"--provider-payload": "sk-secret-value",
			"background-image": "url(data:image/png;base64,secret)",
		});

		expect(variables).toEqual({
			"--pet-scale": "0.75",
			"--pet-subject-frame-width": "240px",
			"--pet-chat-companion-fit-scale": "0.75",
			"--pet-chat-companion-floor-x": "130px",
			"--pet-chat-companion-floor-y": "320px",
			"--pet-chat-companion-floor-height": "42px",
			"--pet-chat-companion-visual-bottom": "335px",
		});
		expect(JSON.stringify(variables)).not.toContain("asset://");
		expect(JSON.stringify(variables)).not.toContain("data:image");
		expect(JSON.stringify(variables)).not.toContain("sk-secret");
	});

	it("resolves the debug flag from query params or local storage", () => {
		expect(isPetStageDebugEnabled({ search: "?debugStage=1" })).toBe(true);
		expect(isPetStageDebugEnabled({
			search: "?debugStage=0",
			storage: { getItem: () => "1" },
		})).toBe(true);
		expect(isPetStageDebugEnabled({
			search: "?debugStage=0",
			storage: { getItem: () => "0" },
		})).toBe(false);
	});
});
