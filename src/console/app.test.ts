// @vitest-environment jsdom

import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { afterEach, describe, expect, it, vi } from "vitest";
import packageMetadata from "../../package.json";
import { createMemoryAiCredentialStore, type AiCredentialStore } from "../ai/ai-credential-store";
import { bootstrapAiPersistence } from "../ai/ai-persistence-bootstrap";
import { createMemoryAiSettingsStore, type AiSettingsStore } from "../ai/ai-settings-store";
import { mountPetConsoleApp } from "./app";
import { ACTION_WORKFLOW_BEHAVIOR_EVENT, ACTION_WORKFLOW_NAVIGATE_EVENT } from "../action-authoring/pet-action-workflow-events";
import { PREFERENCES_SANDBOX_STORAGE_KEY } from "../state/pet-preferences-sandbox-keys";
import { createAppUpdateService, type AppUpdateInfo } from "../update/app-update-service";
import { createDefaultGlobalShortcuts, loadPetPreferences } from "../state/pet-preferences";
import { updateActiveSuite } from "../state/pet-preferences-service-state";
import { resolveActivePetSuite } from "./panels";
import { derivePetActionRoutesFromLegacy } from "../suite/pet-action-routes";
import { petInteractionHost } from "../shell/pet-interaction";
import { FIRST_MEETING_REPLAY_EVENT, FIRST_MEETING_REPLAY_RESULT_EVENT } from "../shell/pet-first-meeting";
import {
	createStorageStub,
	seedEditableSuitePreferences,
	createTestAppearance,
	openDividerPanel,
	seedTwoSuitePreferences,
} from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks, seedSandboxPreferences } from "../pet-app/test-helpers";
import {
	DEFAULT_PET_REST_CONFIG,
	PET_FLIP_TRANSITION_MS,
} from "../runtime/pet-runtime-contract";
import * as runtimeEnvironment from "../pet-app/runtime-environment";

const {
	createConsoleDiagnosticReportMock,
	tauriInvokeMock,
	toastControllerShowMock,
	createPetConsoleToastControllerMock,
	toastControllerDestroyMock,
} = vi.hoisted(() => {
	const createConsoleDiagnosticReportMock = vi.fn(() =>
		Promise.resolve("{}"),
	);
	const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");
	const toastControllerDestroyMock = vi.fn();

	return {
		createConsoleDiagnosticReportMock,
		tauriInvokeMock: vi.fn(),
		toastControllerShowMock,
		createPetConsoleToastControllerMock: vi.fn(() => ({
			show: toastControllerShowMock,
			dismiss: vi.fn(),
			clear: vi.fn(),
			destroy: toastControllerDestroyMock,
		})),
		toastControllerDestroyMock,
	};
});

vi.mock("@tauri-apps/api/core", () => ({ invoke: tauriInvokeMock }));

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

vi.mock("../diagnostics/local-diagnostics-report", () => ({
	createConsoleDiagnosticReport: createConsoleDiagnosticReportMock,
}));

function selectBlueprintStateGroup(root: HTMLElement, stateGroupId = "user-feedback"): void {
	const tab = root.querySelector<HTMLButtonElement>(`[data-action-workflow-state-option="${stateGroupId}"]`);
	expect(tab).not.toBeNull();
	tab!.click();
}

describe("console app", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createConsoleDiagnosticReportMock.mockClear();
		tauriInvokeMock.mockReset();
		toastControllerShowMock.mockClear();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerDestroyMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("ignores the removed nav active style demo query and renders the normal console shell", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&demo=nav-active-styles",
		);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root.querySelector('[data-console-demo="nav-active-styles"]'),
		).toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(root.querySelector('[data-console-summary="hero"]')).toBeNull();
		expect(root.querySelectorAll("[data-console-nav]")).toHaveLength(9);
		expect(root.querySelector("[data-console-sidebar-toggle]")).not.toBeNull();
		expect(
			root.querySelector("[data-console-main-scroll]")?.tagName,
		).toBe("MAIN");
		expect(root.querySelector('[data-console-workspace="general"]')).not.toBeNull();
		expect(root.querySelector("[data-console-workspace-header]")).not.toBeNull();
		expect(root.querySelector("[data-console-workspace-status]")).not.toBeNull();
		expect(root.querySelector("[data-console-workspace-body]")).not.toBeNull();
		expect(
			Array.from(root.querySelectorAll("[data-console-nav-group]")).map(
				(group) => group.textContent?.trim(),
			),
		).toEqual([
			expect.stringContaining("常规"),
			expect.stringContaining("动作创作"),
			expect.stringContaining("维护"),
		]);
		expect(
			root.querySelector(".pet-console-shell > .pet-shell-titlebar-drag-region")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(
			root.querySelector(".pet-console-sidebar__intro")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(
			root
				.querySelector('[data-console-nav="general"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="general"]')).not.toBeNull();
		expect(root.querySelector("[data-console-current-suite]")).not.toBeNull();
	});

	it("renders the unified workspace scaffold and sidebar navigation for every section", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=ai",
		);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(root.querySelector("[data-console-main-scroll]")).not.toBeNull();
		expect(root.querySelector('[data-console-workspace="ai"]')).not.toBeNull();
		expect(root.querySelector("[data-console-workspace-header]")?.textContent).toContain(
			"AI 设置",
		);
		expect(root.querySelector("[data-console-workspace-status]")).not.toBeNull();
		expect(root.querySelector("[data-console-workspace-body] [data-console-panel='ai']")).not.toBeNull();
		expect(root.querySelector("[data-ai-model-overview]")).not.toBeNull();
		root.querySelector<HTMLButtonElement>('[data-ai-settings-page-open="connections"]')?.click();
		expect(
			root.querySelector("[data-console-workspace-header] [data-console-workspace-actions] [data-ai-settings-form-open=\"create\"]"),
		).not.toBeNull();
		expect(
			root.querySelector("[data-console-workspace-header] [data-ai-settings-form-open=\"create\"].pet-console-workspace-actions__button"),
		).not.toBeNull();
		// ZP-2026-0097.3：页头文字操作消费共享 ghost + header-pill 具名变体。
		expect(
			root
				.querySelector("[data-console-workspace-header] [data-ai-settings-form-open=\"create\"]")
				?.classList.contains("pet-ui-button--header-pill"),
		).toBe(true);
		expect(root.querySelector("[data-ai-settings-summary]")).toBeNull();
		expect(root.querySelector('[data-console-nav="ai"]')?.getAttribute("aria-current")).toBe("page");
		expect(root.querySelectorAll("[data-console-nav]")).toHaveLength(9);

		root
			.querySelector<HTMLElement>("[data-console-nav='suite']")
			?.click();

		expect(root.querySelector('[data-console-workspace="suite"]')).not.toBeNull();
		expect(root.querySelector('[data-console-nav="suite"]')?.getAttribute("aria-current")).toBe("page");
		expect(root.querySelector("[data-console-workspace-body] [data-console-panel='suite']")).not.toBeNull();
		expect(root.querySelector('[data-hub-tab="mine"]')?.getAttribute("aria-selected")).toBe("true");
		expect(root.querySelector('[data-hub-tab="discover"]')?.textContent).toBe("发现桌宠");
		expect(root.querySelector("[data-suite-repository-link]")).toBeNull();
		const suiteImportTrigger = root.querySelector<HTMLButtonElement>(
			"[data-console-workspace-header] [data-suite-import]",
		);
		expect(suiteImportTrigger).not.toBeNull();
		expect(suiteImportTrigger?.textContent?.trim()).toBe("导入桌宠包");
		expect(suiteImportTrigger?.classList.contains("pet-ui-button--header-pill")).toBe(true);
		expect(root.querySelector("[data-suite-toolbar-menu-trigger]")).toBeNull();

		root
			.querySelector<HTMLElement>("[data-console-nav='traits']")
			?.click();
		expect(root.querySelector("[data-hub-tab]")).toBeNull();
		expect(
			root.querySelector("[data-console-workspace-header] .pet-console-traits-actions.pet-console-workspace-actions"),
		).not.toBeNull();
		expect(
			root.querySelector("[data-console-workspace-header] [data-traits-save-status]"),
		).not.toBeNull();
		expect(
			root.querySelector("[data-console-workspace-header] [data-traits-mode-action]"),
		).toBeNull();

		root
			.querySelector<HTMLElement>("[data-console-nav='gallery']")
			?.click();

		expect(root.querySelector('[data-console-workspace="gallery"]')).not.toBeNull();
		// ZP-2026-0119：图库页头一级入口为「批量选择」+ 主色「上传图片」，不再走三点菜单。
		expect(
			root.querySelector("[data-gallery-toolbar-menu-trigger]"),
		).toBeNull();
		expect(
			root.querySelector("[data-console-workspace-header] [data-console-workspace-actions] [data-gallery-selection-action=\"enter\"]"),
		).not.toBeNull();
		expect(
			root.querySelector("[data-console-workspace-header] [data-gallery-selection-action=\"enter\"]")?.textContent?.trim(),
		).toBe("批量选择");
		expect(
			root
				.querySelector("[data-console-workspace-header] [data-gallery-selection-action=\"enter\"]")
				?.classList.contains("pet-ui-button--header-pill"),
		).toBe(true);
		const galleryUploadTrigger = root.querySelector<HTMLButtonElement>(
			"[data-console-workspace-header] [data-gallery-upload-trigger]",
		);
		expect(galleryUploadTrigger).not.toBeNull();
		expect(galleryUploadTrigger?.textContent?.trim()).toBe("上传图片");
		expect(galleryUploadTrigger?.className).toBe(
			"pet-ui-button pet-ui-button--primary pet-ui-button--header-pill pet-console-button pet-console-button--primary pet-console-workspace-actions__button",
		);
	});

	it.each(["assets", "action-editor", "action-create"])("redirects %s to the official pet’s read-only blueprint", async (section) => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		window.history.replaceState({}, "", `http://localhost:3000/?view=console&section=${section}`);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const before = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical);
		expect(before).not.toBeNull();
		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		selectBlueprintStateGroup(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!.click();
		expect(root.querySelector("[data-action-workflow-create-action], [data-action-workflow-create-action-float]")).toBeNull();
		expect(root.querySelector("[data-action-workflow-display-save], [data-action-workflow-edit-assets]")).toBeNull();
		expect(root.querySelector("[data-action-workflow-duration], [data-action-workflow-trigger], [data-action-workflow-delete]")).toBeNull();
		const blueprint = root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")!;
		blueprint.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_NAVIGATE_EVENT, {
			bubbles: true, detail: { section: "assets", actionGroupId: "feedback-head-pat" },
		}));
		blueprint.dispatchEvent(new CustomEvent(ACTION_WORKFLOW_BEHAVIOR_EVENT, {
			bubbles: true,
			detail: { actionGroupId: "feedback-head-pat", kind: "display", phase: "commit", patch: { name: "改名" } },
		}));
		await flushMicrotasks(12);
		expect(root.querySelector("[data-action-editor-material-manager-modal]")).toBeNull();
		const trial = root.querySelector<HTMLButtonElement>('[data-action-workflow-preview-action="feedback-head-pat"]')!;
		expect(trial.disabled).toBe(false);
		trial.click();
		expect(root.querySelector("[data-action-workflow-runtime] .pet-stage")).not.toBeNull();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-view-template="feedback-head-pat"]')!.click();
		expect(root.querySelector('[data-console-workspace="action-templates"]')).not.toBeNull();
		expect(storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical)).toBe(before);
		cleanup();
	});

	it("renders action assets with a single workspace title", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=assets",
		);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const workspace = root.querySelector<HTMLElement>(
			'[data-console-workspace="assets"]',
		);
		const workspaceHeader = workspace?.querySelector<HTMLElement>(
			"[data-console-workspace-header]",
		);
		const panel = workspace?.querySelector<HTMLElement>(
			'[data-console-panel="assets"]',
		);

		expect(workspace).not.toBeNull();
		expect(workspaceHeader?.textContent).toContain("动作素材");
		expect(workspace?.querySelectorAll("h1")).toHaveLength(1);
		expect(workspace?.querySelectorAll("h2")).toHaveLength(0);
		expect(panel?.querySelector(".pet-console-section__header")).toBeNull();
		expect(panel?.textContent).not.toContain(
			"给现有动作组添加多张素材；运行时会从启用素材中选择一张表现。",
		);
		expect(panel?.querySelector("[data-action-editor-workspace]")).not.toBeNull();
	});

	it("mounts one persistent toast host outside the rerendered console markup", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const toastHost = root.querySelector<HTMLElement>(
			"[data-console-toast-host]",
		);

		expect(toastHost).not.toBeNull();
		expect(createPetConsoleToastControllerMock).toHaveBeenCalledTimes(1);

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		root.querySelector<HTMLButtonElement>(
			"[data-action-workflow-edit-assets]",
		)?.click();

		expect(root.querySelector("[data-console-toast-host]")).toBe(toastHost);
		expect(createPetConsoleToastControllerMock).toHaveBeenCalledTimes(1);
	});

	it("defaults to the general settings panel and exposes the interaction blueprint as the primary action workspace", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const navItems = Array.from(
			root.querySelectorAll<HTMLElement>("[data-console-nav]"),
		);

		expect(navItems).toHaveLength(9);
		expect(
			navItems.map((item) =>
				item.querySelector("[data-console-nav-label]")?.textContent?.trim(),
			),
		).toEqual([
			"通用",
			"桌宠属性",
			"我的桌宠",
			"AI 设置",
			"助理 Skill",
			"媒体库",
			"动作模板",
			"交互蓝图",
			"高级",
		]);
		expect(root.querySelector('[data-console-nav="assets"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="action-editor"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="action-create"]')).toBeNull();
		expect(root.querySelector(".pet-console-shell")).not.toBeNull();
		expect(root.querySelector("[data-console-shell-layout]")).toBeNull();
		expect(root.querySelector(".pet-console-shell--overview")).toBeNull();
		expect(
			root
				.querySelector('[data-console-nav="traits"]')
				?.getAttribute("aria-current"),
		).toBe("false");
		expect(root.querySelector('[data-console-nav="general"]')?.getAttribute("aria-current")).toBe("page");
		expect(root.querySelector('[data-console-nav="overview"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="workflow"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="workflow"]')).toBeNull();
		expect(root.textContent).not.toContain("动作总览");
		expect(root.querySelector('[data-console-panel="general"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="assets"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="advanced"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="parameters"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="parameters"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="divider"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="divider"]')).toBeNull();
		expect(root.querySelector('[data-console-summary="hero"]')).toBeNull();
		expect(root.querySelector("[data-local-diagnostic-summary]")).toBeNull();
		expect(root.querySelector("[data-console-overview-grid]")).toBeNull();
		expect(root.querySelector("[data-console-current-suite]")).not.toBeNull();
	});

	it("opens the interaction blueprint directly from the action editor navigation", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=blueprint",
		);

		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(
			root
				.querySelector('[data-console-workspace="blueprint"]')
				?.getAttribute("data-console-workspace-mode"),
		).toBe("immersive");
		expect(root.querySelector('[data-console-nav="blueprint"]')?.getAttribute("aria-current")).toBe("page");
		expect(root.querySelector("[data-action-workflow-blueprint-root]")).not.toBeNull();
		expect(root.querySelector("[data-action-workflow-runtime]")).not.toBeNull();
		expect(root.querySelector("[data-action-workflow-open-assets-overview]")).toBeNull();
		expect(root.querySelector('[data-console-nav="workflow"]')).toBeNull();

		cleanup();
	});

	it("renders the action templates viewer as an independent visible entry without blueprint coupling", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root
			.querySelector<HTMLElement>('[data-console-nav="action-templates"]')
			?.click();

		const workspace = root.querySelector<HTMLElement>(
			'[data-console-workspace="action-templates"]',
		);

		expect(workspace).not.toBeNull();
		// 独立可见入口：自身高亮，不伪装成交互蓝图，也不进入 immersive / 折叠布局。
		expect(
			root
				.querySelector('[data-console-nav="action-templates"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(
			root
				.querySelector('[data-console-nav="blueprint"]')
				?.getAttribute("aria-current"),
		).toBe("false");
		expect(workspace?.getAttribute("data-console-workspace-mode")).toBeNull();
		expect(
			root
				.querySelector(".pet-console-shell")
				?.getAttribute("data-console-sidebar-collapsed"),
		).toBe("false");
		expect(
			workspace?.querySelector('[data-console-panel="action-templates"]'),
		).not.toBeNull();
		expect(workspace?.querySelector("[data-action-templates-page]")).not.toBeNull();
		expect(
			workspace?.querySelector("[data-action-templates-preview-host] .pet-stage"),
		).not.toBeNull();
		// 直接 sidebar 进入没有返回蓝图关系。
		expect(
			root.querySelector(
				"[data-console-workspace-header] [data-console-target='blueprint']",
			),
		).toBeNull();

		cleanup();
	});

	it("mounts and plays a suite-owned template through the real viewer route", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			actionTemplates: [{
				schemaVersion: 1,
				id: "user/viewer-bob",
				display: { label: "套组轻晃" },
				baseSlot: "free-activity",
				motion: { effectPresets: ["translate-y-bob"], playbackType: "once", motionCycleMs: 3000 },
			}],
		});
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		vi.useFakeTimers();
		try {
			root.querySelector<HTMLElement>('[data-console-nav="action-templates"]')!.click();
			// 直接导航默认落在“当前桌宠动作”，模板卡片需先切到“模板库”。
			root.querySelector<HTMLElement>('[data-action-templates-view="all"]')!.click();
			vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
			const card = root.querySelector<HTMLElement>('[data-action-templates-template="user/viewer-bob"]');
			expect(card?.textContent).toContain("套组轻晃");
			card!.click();
			// 先前页签自动起播的预览需要先回落，再进入新模板的动作。
			vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS * 2);
			expect(root.querySelector("[data-action-templates-page]")?.getAttribute("data-action-templates-phase")).toBe("action");
			expect(root.querySelector("[data-action-templates-preview-host] .pet-stage")?.getAttribute("data-pet-effect-presets")).toBe("translate-y-bob");
		} finally {
			cleanup();
			vi.useRealTimers();
		}
	});

	it("uses the updated power preference when returning to a shared preview", async () => {
		vi.spyOn(runtimeEnvironment, "resolvePlatformOs").mockReturnValue("mac");
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		vi.useFakeTimers();
		try {
			const playHeadPat = () => {
				root.querySelector<HTMLElement>('[data-console-nav="action-templates"]')!.click();
				// 直接导航默认落在“当前桌宠动作”，模板卡片需先切到“模板库”。
				root.querySelector<HTMLElement>('[data-action-templates-view="all"]')!.click();
				root.querySelector<HTMLButtonElement>('[data-action-templates-template="happy-sway"]')!.click();
				vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
				return root.querySelector<HTMLElement>("[data-action-templates-preview-host] .pet-stage")!;
			};
			const initialStage = playHeadPat();
			expect(initialStage.dataset.petPlaybackMode).toBe("loop");
			expect(initialStage.dataset.petEffectPresets).toBe("peek-hide-reveal micro-tilt");
			root.querySelector<HTMLElement>('[data-console-nav="advanced"]')!.click();
			root.querySelector<HTMLButtonElement>("[data-performance-power-mode-toggle]")!.click();
			await flushMicrotasks(12);
			expect(readSandboxPreferences(storage).performancePowerMode).toBe("low-power");
			const reducedStage = playHeadPat();
			expect(reducedStage).not.toBe(initialStage);
			expect(reducedStage.dataset.petPlaybackMode).toBe("loop");
			expect(reducedStage.dataset.petEffectPresets).toBe("micro-tilt");
		} finally {
			cleanup();
			vi.useRealTimers();
		}
	});

	it.each(["default", "low-power"] as const)("uses the saved %s profile for the initial advanced action card preview", async (performancePowerMode) => {
		vi.spyOn(runtimeEnvironment, "resolvePlatformOs").mockReturnValue("mac");
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1, appearanceSources: {}, dividerPercent: 50, performancePowerMode,
			actionTemplates: [{
				schemaVersion: 1, id: "user/initial-card-loop", display: { label: "Initial card loop" }, baseSlot: "free-activity",
				motion: { effectPresets: ["micro-tilt", "alert-pop"], playbackType: "loop", motionCycleMs: 3400 },
			}],
			actionEditorActionGroupSettings: {
				"free-activity": { durationMs: 5000, selectedAppliedActionId: "user/initial-card-loop" },
			},
		});
		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=action-editor");
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		try {
			const preview = root.querySelector<HTMLElement>("[data-action-editor-advanced-workspace] .pet-stage")!;
			expect(preview.dataset.petAppliedActionId).toBe("user/initial-card-loop");
			expect(preview.dataset.petPlaybackMode).toBe("loop");
			expect(preview.dataset.petEffectPresets).toBe(performancePowerMode === "low-power" ? "micro-tilt" : "micro-tilt alert-pop");
			expect(preview.dataset.petMotionCycleMs).toBe("3400");
			expect(preview.style.getPropertyValue("--pet-action-motion-cycle")).toBe("3400ms");
		} finally {
			cleanup();
		}
	});

	it("keeps the blueprint command menu floating inside the canvas workspace across routes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		expect(root.querySelector("[data-console-blueprint-toolbar]")).toBeNull();
		expect(root.querySelector(".pet-console-blueprint-titlebar")).toBeNull();
		expect(root.querySelectorAll("[data-action-workflow-menu-container]")).toHaveLength(1);
		expect(root.querySelector("[data-action-workflow-workspace] [data-action-workflow-menu-container]")).not.toBeNull();
		expect(root.querySelector("[data-action-workflow-menu-trigger] svg")).not.toBeNull();
		expect(root.querySelector("[data-action-workflow-inspector]")).toBeNull();
		const stateSelect = root.querySelector<HTMLSelectElement>("[data-action-workflow-canvas-toolbar] [data-action-workflow-state-select]")!;
		stateSelect.value = "expression";
		stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-action-workflow-create-action]")!.click();
		expect(root.querySelector('[data-console-workspace="action-create"]')).not.toBeNull();
		expect(root.querySelector<HTMLSelectElement>("[data-action-editor-create-group-state-group]")!.value).toBe("expression");
		expect(root.querySelector("[data-action-workflow-menu-container]")).toBeNull();

		root.querySelector<HTMLButtonElement>('[data-console-workspace-header] [data-console-target="blueprint"]')!.click();
		expect(root.querySelectorAll("[data-action-workflow-menu-container]")).toHaveLength(1);
		expect(root.querySelector<HTMLSelectElement>("[data-action-workflow-state-select]")!.value).toBe("expression");
		expect(root.querySelector("[data-action-workflow-inspector]")).toBeNull();
		root.querySelector<HTMLElement>('[data-console-nav="advanced"]')!.click();
		expect(root.querySelector("[data-action-workflow-menu-container]")).toBeNull();
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		expect(root.querySelectorAll("[data-action-workflow-menu-container]")).toHaveLength(1);
		const navigate = vi.fn();
		root.addEventListener("pet-action-workflow:navigate-editor", navigate);
		root.querySelector<HTMLButtonElement>("[data-action-workflow-menu-trigger]")!.click();
		root.querySelector<HTMLButtonElement>("[data-action-workflow-menu-container] [data-action-workflow-create-action]")!.click();
		expect(navigate).toHaveBeenCalledTimes(1);
		cleanup();
	});

	it("serializes rapid line edits under the selected groups even if the inspector is replaced before the receipts", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		selectBlueprintStateGroup(root);
		function select(group: string) {
			root.querySelector<HTMLButtonElement>('[data-action-workflow-node="' + group + '"]')!.click();
			root.querySelector<HTMLDetailsElement>('[data-action-line-editor]')!.open = true;
		}
		function edit(value: string) {
			const input = root.querySelector<HTMLTextAreaElement>('[data-action-line-text="0"]')!;
			input.value = value;
			input.dispatchEvent(new Event("change", { bubbles: true }));
		}
		select("feedback-head-pat");
		edit("第一版。");
		edit("第二版。");
		select("feedback-shy");
		root.querySelector<HTMLButtonElement>('[data-action-line-add]')!.click();
		edit("有点痒！");
		select("feedback-head-pat");
		expect(root.querySelector<HTMLTextAreaElement>('[data-action-line-text="0"]')!.value).toBe("第二版。");
		edit("最终版。");
		await vi.waitFor(() => {
			const { groups } = resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary).actionGroupsV2!;
			expect(groups.find(group => group.id === "feedback-head-pat")?.lines?.[0]).toMatchObject({ trigger: "pet-click.head", text: "最终版。" });
			expect(groups.find(group => group.id === "feedback-shy")?.lines).toEqual([{ trigger: "pet-click.body", text: "有点痒！" }]);
		});
		cleanup();
	});

	it("preserves authored single-line bindings, clip cues and material descriptions across a failed write and reopening", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const read = () => resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
		await seedEditableSuitePreferences(storage);
		const readIce = () => read().actionGroupsV2!.groups.find(group => group.id === "rest-popsicle")!;
		const open = async (stateGroupId: string, groupId: string) => {
			const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
			root.querySelector<HTMLButtonElement>('[data-console-nav="blueprint"]')!.click();
			selectBlueprintStateGroup(root, stateGroupId);
			root.querySelector<HTMLButtonElement>('[data-action-workflow-node="' + groupId + '"]')!.click();
			root.querySelector<HTMLDetailsElement>('[data-action-line-editor]')!.open = true;
			return cleanup;
		};
		const cleanup = await open("user-feedback", "feedback-head-pat");
		const { actionGroupsV2, actionRoutes, triggerBindings } = read();
		const routes = actionRoutes ?? derivePetActionRoutesFromLegacy({ actionGroupsV2: actionGroupsV2!, triggerBindings });
		const before = readIce();
		const headPatBefore = read().actionGroupsV2!.groups.find(group => group.id === "feedback-head-pat")!;
		const text = root.querySelector<HTMLTextAreaElement>('[data-action-line-text="0"]')!;
		const save = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("quota"); });
		text.value = "再摸就要睡着啦。";
		text.dispatchEvent(new Event("change", { bubbles: true }));
		const retry = root.querySelector<HTMLButtonElement>('[data-action-line-save]')!;
		await vi.waitFor(() => expect(retry.hidden).toBe(false));
		expect(readIce()).toEqual(before);
		expect(text.value).toBe("再摸就要睡着啦。");
		save.mockRestore();
		retry.click();
		await vi.waitFor(() => expect(read().actionGroupsV2!.groups.find(group => group.id === "feedback-head-pat")?.lines?.[0])
			.toEqual({ ...headPatBefore.lines![0], text: text.value }));
		cleanup();
		const close = await open("free-activity", "rest-popsicle");
		root.querySelector<HTMLButtonElement>('[data-action-description-add]')!.click();
		const descriptionInput = root.querySelector<HTMLTextAreaElement>('[data-action-description-text="1"]')!;
		descriptionInput.value = "小 Z 手里拿着最后一支冰棍。";
		descriptionInput.dispatchEvent(new Event("change", { bubbles: true }));
		const addedDescription = { materialId: before.descriptions![0].materialId, description: descriptionInput.value };
		await vi.waitFor(() => expect(readIce().descriptions?.[1]).toEqual(addedDescription));
		expect(readIce().descriptions?.[0]).toEqual(before.descriptions![0]);
		expect(readIce().lines).toEqual(before.lines);
		expect(readIce().visual).toEqual(before.visual);
		expect(read().actionRoutes).toEqual(routes);
		expect(read().triggerBindings).toEqual(triggerBindings);
		close();
		const reopen = await open("free-activity", "rest-popsicle");
		expect(root.querySelector<HTMLTextAreaElement>('[data-action-description-text="1"]')!.value).toBe(descriptionInput.value);
		root.querySelector<HTMLButtonElement>('[data-clip-edit-material]')!.click();
		await vi.waitFor(() => expect(root.querySelector('[data-clip-timeline]')).not.toBeNull());
		expect(root.querySelector<HTMLInputElement>('[data-clip-cue-text="0"]')!.value).toBe("好冷……喵");
		expect(root.querySelector('[data-clip-bubble-position="0"]')).not.toBeNull();
		root.querySelector<HTMLButtonElement>('[data-clip-cancel]')!.click();
		expect(readIce().lines).toEqual(before.lines);
		reopen();
	});

	it("returns focus to the action line summary after removing its clip in the blueprint", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		try {
			root.querySelector<HTMLButtonElement>('[data-console-nav="blueprint"]')!.click();
			selectBlueprintStateGroup(root, "free-activity");
			root.querySelector<HTMLButtonElement>('[data-action-workflow-node="rest-popsicle"]')!.click();
			root.querySelector<HTMLDetailsElement>('[data-action-line-editor]')!.open = true;
			root.querySelector<HTMLButtonElement>('[data-clip-edit-material]')!.click();
			await vi.waitFor(() => expect(root.querySelector('[data-clip-unbind]')).not.toBeNull());
			root.querySelector<HTMLButtonElement>('[data-clip-unbind]')!.click();
			root.querySelector<HTMLButtonElement>('[data-clip-confirm]')!.click();
			root.querySelector<HTMLButtonElement>('[data-clip-save]')!.click();
			await vi.waitFor(() => expect(root.querySelector('.pet-clip-panel')).toBeNull());
			const editor = root.querySelector<HTMLDetailsElement>('[data-action-line-editor="rest-popsicle"]')!;
			expect(editor.open).toBe(true);
			expect(editor.querySelector('[data-clip-edit-material]')).toBeNull();
			expect(document.activeElement).toBe(editor.querySelector('summary'));
		} finally {
			cleanup();
			root.remove();
		}
	});

	it("opens the official pet's timing as a read-only trial with the same markers and restores focus", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		root.querySelector<HTMLButtonElement>('[data-console-nav="blueprint"]')!.click();
		selectBlueprintStateGroup(root, "free-activity");
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="rest-popsicle"]')!.click();
		root.querySelector<HTMLDetailsElement>('[data-action-line-editor]')!.open = true;
		const before = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical);
		const opener = root.querySelector<HTMLButtonElement>('[data-clip-edit-material]')!;
		opener.click();
		const dialog = root.querySelector<HTMLElement>(".pet-clip-panel")!;
		expect(document.activeElement).toBe(dialog);
		dialog.querySelector<HTMLButtonElement>("[data-clip-align]")!.click();
		expect(dialog.querySelector("[data-clip-save], [data-clip-unbind], [data-clip-add-line-at], [data-clip-point-move], [data-clip-point-remove]")).toBeNull();
		expect(dialog.querySelector("input:not([type=range]), textarea, select")).toBeNull();
		expect(dialog.querySelector("[data-clip-bubble-position], [data-clip-bubble-reset], [data-clip-bubble-handle]")).toBeNull();
		dialog.querySelector<HTMLButtonElement>("[data-clip-point-marker]")!.click();
		expect(dialog.querySelector<HTMLInputElement>("[data-clip-timeline-range]")!.value).toBe("3000");
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(document.activeElement).toBe(opener);
		expect(storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical)).toBe(before);
		cleanup();
		root.remove();
	});

	it("opens the selected material pool in a blueprint secondary window", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		selectBlueprintStateGroup(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!.click();
		root.querySelector<HTMLButtonElement>(
			'[data-action-workflow-edit-assets="feedback-head-pat"]',
		)?.click();

		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(root.querySelector('[data-action-editor-material-manager-modal="feedback-head-pat"]')).not.toBeNull();
		expect(
			root.querySelector('[data-console-nav="blueprint"]')?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-action-editor-material-manager="feedback-head-pat"]')).not.toBeNull();
		expect(root.querySelector('[data-action-editor-state-filter]')).toBeNull();
		expect(root.querySelector('[data-action-editor-material-back]')).toBeNull();

		root.querySelector<HTMLButtonElement>(
			'[data-action-editor-material-manager-modal] [data-action-editor-material-manager-close]',
		)?.click();
		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute('aria-pressed')).toBe('true');

		root.querySelector<HTMLButtonElement>(
			'[data-action-workflow-edit-assets="feedback-head-pat"]',
		)?.click();
		root.querySelector<HTMLElement>('[data-action-editor-material-manager-modal]')?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		expect(root.querySelector('[data-action-editor-material-manager-modal]')).toBeNull();

		cleanup();
	});

	it("persists a context-menu unbind without deleting the action or its other trigger", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		selectBlueprintStateGroup(root);
		const before = resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
		root.querySelector('path[data-action-workflow-edge-context-chain="chain-ai.expression.shy-feedback-shy"]')!.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]')!.click();
		await flushMicrotasks(12);
		const after = resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
		expect(after.triggerBindings?.['ai.expression.shy']).toBeNull();
		expect(after.triggerBindings?.['pet-click.body']).toBe('feedback-shy');
		expect(after.actionGroupsV2).toEqual(before.actionGroupsV2);
		expect(root.querySelector('[data-action-workflow-edge="chain-ai.expression.shy-feedback-shy"]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-shy"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-edge="chain-pet-click.body-feedback-shy"]')).not.toBeNull();
		cleanup();
		const remountedRoot = document.createElement('div');
		const cleanupRemount = await mountPetConsoleApp(remountedRoot, { appearance: createTestAppearance(), storage });
		remountedRoot.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		selectBlueprintStateGroup(remountedRoot);
		expect(remountedRoot.querySelector('[data-action-workflow-edge="chain-ai.expression.shy-feedback-shy"]')).toBeNull();
		expect(remountedRoot.querySelector('[data-action-workflow-node="feedback-shy"]')).not.toBeNull();
		cleanupRemount();
	});

	it("persists speech pool membership and frequency from the blueprint inspector", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const readActiveSuite = () => resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		selectBlueprintStateGroup(root);
		expect(readActiveSuite().speechPose).toBeUndefined();
		expect(root.querySelector('[data-action-workflow-edge^="chain-speech-"]')).toBeNull();

		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!.click();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pool="feedback-head-pat"][data-member="false"]')!.click();
		await flushMicrotasks(12);
		expect(readActiveSuite().speechPose).toEqual({ version: 1, actionGroupIds: ["feedback-head-pat"], frequency: "reply" });
		expect(root.querySelector('[data-action-workflow-speech-pool="feedback-head-pat"]')?.getAttribute("data-member")).toBe("true");
		expect(root.querySelector('[data-action-workflow-edge="chain-speech-feedback-head-pat"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-speech-pose-frequency]')?.getAttribute("disabled")).toBeNull();
		expect(toastControllerShowMock).toHaveBeenLastCalledWith(expect.objectContaining({
			title: "说话姿态已保存",
			message: "已加入快捷回复说话池",
		}));

		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-shy"]')!.click();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pool="feedback-shy"]')!.click();
		await flushMicrotasks(12);
		expect(readActiveSuite().speechPose?.actionGroupIds).toEqual(["feedback-head-pat", "feedback-shy"]);
		expect(Array.from(root.querySelectorAll('[data-action-workflow-speech-pool-section] .pet-ui-list-row__title')).map((row) => row.textContent))
			.toEqual(["摸头反馈组", "害羞反馈组"]);

		const frequencySelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-speech-pose-frequency]')!;
		frequencySelect.value = "paragraph";
		frequencySelect.dispatchEvent(new Event("change", { bubbles: true }));
		await flushMicrotasks(12);
		expect(readActiveSuite().speechPose).toEqual({ version: 1, actionGroupIds: ["feedback-head-pat", "feedback-shy"], frequency: "paragraph" });
		expect(toastControllerShowMock).toHaveBeenLastCalledWith(expect.objectContaining({ message: "每个自然段重新选" }));

		// Editing another route keeps the speech pose: the two are independent suite fields.
		root.querySelector('path[data-action-workflow-edge-context-chain="chain-ai.expression.shy-feedback-shy"]')!.dispatchEvent(
			new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
		);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]')!.click();
		await flushMicrotasks(12);
		expect(readActiveSuite().triggerBindings?.["ai.expression.shy"]).toBeNull();
		expect(readActiveSuite().speechPose?.actionGroupIds).toEqual(["feedback-head-pat", "feedback-shy"]);

		// The speech line's context menu removes the member instead of touching trigger bindings.
		root.querySelector('path[data-action-workflow-edge-context-chain="chain-speech-feedback-shy"]')!.dispatchEvent(
			new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
		);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]')!.click();
		await flushMicrotasks(12);
		expect(readActiveSuite().speechPose?.actionGroupIds).toEqual(["feedback-head-pat"]);
		expect(readActiveSuite().triggerBindings?.["pet-click.body"]).toBe("feedback-shy");

		// Removing the last member keeps the explicit unbound config rather than dropping the field.
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!.click();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pool="feedback-head-pat"][data-member="true"]')!.click();
		await flushMicrotasks(12);
		expect(readActiveSuite().speechPose).toEqual({ version: 1, actionGroupIds: [], frequency: "paragraph" });
		expect(root.querySelector('[data-action-workflow-edge^="chain-speech-"]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-speech-pool="feedback-head-pat"]')?.getAttribute("data-member")).toBe("false");
		expect(root.querySelector('[data-action-workflow-speech-pose-frequency]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute("data-action-workflow-connected")).toBe("true");
		cleanup();
	});

	it("restores the saved speech frequency and keyboard focus when storage fails", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		try {
			root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
			selectBlueprintStateGroup(root);
			root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!.click();
			const toggle = () => root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pool]')!;
			toggle().focus();
			toggle().click();
			await flushMicrotasks(12);
			expect(document.activeElement).toBe(toggle());

			const frequencyMenu = () => root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pose-frequency-menu] [data-select-menu-trigger]')!;
			vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("quota"); });
			frequencyMenu().focus();
			frequencyMenu().click();
			root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pose-frequency-menu] [data-select-menu-value="paragraph"]')!.click();
			await flushMicrotasks(12);

			expect(toastControllerShowMock).toHaveBeenLastCalledWith(expect.objectContaining({ title: "保存失败" }));
			expect(resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary).speechPose?.frequency).toBe("reply");
			expect(root.querySelector<HTMLSelectElement>('[data-action-workflow-speech-pose-frequency]')!.value).toBe("reply");
			expect(frequencyMenu().textContent?.trim()).toBe("每次回复选一次");
			expect(document.activeElement).toBe(frequencyMenu());
		} finally {
			cleanup();
			root.remove();
		}
	});

	it("ignores a speech pose frequency change when the suite has no speech pose config", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const revisionBefore = readSandboxPreferences(storage);
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		selectBlueprintStateGroup(root);
		root.querySelector<HTMLElement>("[data-action-workflow-blueprint-root]")!.dispatchEvent(
			new CustomEvent("pet-action-workflow:update-speech-pose", { bubbles: true, detail: { frequency: "paragraph" } }),
		);
		await flushMicrotasks(12);
		expect(resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary).speechPose).toBeUndefined();
		expect(readSandboxPreferences(storage)).toEqual(revisionBefore);
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(expect.objectContaining({ title: "保存失败" }));
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(expect.objectContaining({ title: "说话姿态已保存" }));
		cleanup();
	});

	it("keeps the action after unlinking, preserves its other trigger, and deletes it from the blueprint", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		selectBlueprintStateGroup(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-shy"]')!.click();
		const bodyBinding = root.querySelector<HTMLSelectElement>('[data-action-workflow-trigger-current="pet-click.body"]')!;
		bodyBinding.value = '';
		bodyBinding.dispatchEvent(new Event('change', { bubbles: true }));
		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).triggerBindings['pet-click.body']).toBeNull();
		expect(readSandboxPreferences(storage).triggerBindings['ai.expression.shy']).toBe('feedback-shy');
		const aiBinding = root.querySelector<HTMLSelectElement>('[data-action-workflow-trigger-current="ai.expression.shy"]')!;
		aiBinding.value = '';
		aiBinding.dispatchEvent(new Event('change', { bubbles: true }));
		await flushMicrotasks(12);
		expect(root.querySelector('[data-action-workflow-node="feedback-shy"]')?.getAttribute('data-action-workflow-connected')).toBe('false');
		expect(root.querySelector('[data-action-workflow-node="feedback-shy"]')?.getAttribute('aria-pressed')).toBe('true');
		root.querySelector<HTMLButtonElement>('[data-action-workflow-delete="feedback-shy"]')!.click();
		await flushMicrotasks(12);
		expect(root.querySelector('[data-action-workflow-node="feedback-shy"]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-node][aria-pressed="true"]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-inspector]')).toBeNull();
		await flushMicrotasks(12);
		expect(resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary).actionGroupsV2?.groups.find((action) => action.id === 'feedback-shy')?.lifecycle.state).toBe('removed');
		cleanup();
		const remountedRoot = document.createElement('div');
		const cleanupRemount = await mountPetConsoleApp(remountedRoot, { appearance: createTestAppearance(), storage });
		remountedRoot.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		expect(remountedRoot.querySelector('[data-action-workflow-node="feedback-shy"]')).toBeNull();
		cleanupRemount();
	});

	it("creates an unconnected action and returns with the new node selected", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-create-action]')!.click();
		const name = root.querySelector<HTMLInputElement>('[data-action-editor-create-group-name]')!;
		name.value = '备用 <动作>';
		name.dispatchEvent(new Event('input', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-action-editor-create-group-submit]')!.click();
		await flushMicrotasks(12);
		const created = readSandboxPreferences(storage).createdActionGroups.find((action) => action.name === '备用 <动作>')!;
		expect(created).toBeDefined();
		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		const node = root.querySelector(`[data-action-workflow-node="${created.id}"]`);
		expect(node?.getAttribute('aria-pressed')).toBe('true');
		expect(node?.getAttribute('data-action-workflow-connected')).toBe('false');
		expect(node?.textContent).toContain('备用 <动作>');
		expect(root.querySelector('[data-action-workflow-inspector] h3')?.textContent).toBe('备用 <动作>');
		cleanup();
	});

	it("restores the blueprint selection, zoom, pan, and inspector scroll after visiting a child editor", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		const stateSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-workflow-state-select]",
		);
		if (!stateSelect) {
			throw new Error("Expected blueprint state selector to mount");
		}
		stateSelect.value = "expression";
		stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>(
			'[data-action-workflow-node="expression-crying"]',
		)?.click();
		root.querySelector<HTMLButtonElement>("[data-action-workflow-zoom-in]")?.click();
		const viewport = root.querySelector<HTMLElement>(
			"[data-action-workflow-graph-viewport]",
		);
		const inspector = root.querySelector<HTMLElement>(
			"[data-action-workflow-inspector-host]",
		);
		if (!viewport || !inspector) {
			throw new Error("Expected blueprint scroll surfaces to mount");
		}
		viewport.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 100, button: 0 }));
		window.dispatchEvent(new MouseEvent("pointermove", { clientX: 63, clientY: 81, buttons: 1 }));
		window.dispatchEvent(new MouseEvent("pointerup", { clientX: 63, clientY: 81 }));
		inspector.scrollTop = 23;
		root.querySelector<HTMLButtonElement>(
			'[data-action-workflow-edit-assets="expression-crying"]',
		)?.click();

		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(root.querySelector('[data-action-editor-material-manager-modal="expression-crying"]')).not.toBeNull();
		expect(root.querySelector('[data-console-nav="blueprint"]')?.getAttribute("aria-current")).toBe("page");
		root.querySelector<HTMLButtonElement>(
			'[data-action-editor-material-manager-modal] [data-action-editor-material-manager-close]',
		)?.click();

		expect(
			root.querySelector<HTMLSelectElement>("[data-action-workflow-state-select]")?.value,
		).toBe("expression");
		expect(
			root.querySelector(
				'.pet-action-workflow__node--selected[data-action-workflow-node="expression-crying"]',
			),
		).not.toBeNull();
		expect(root.querySelector("[data-action-workflow-zoom]")?.textContent).toBe("110%");
		expect(
			root.querySelector<HTMLElement>(".pet-action-workflow__graph-size")?.style.transform,
		).toBe("translate(-37px, -19px)");
		expect(
			root.querySelector<HTMLElement>("[data-action-workflow-inspector-host]")
				?.scrollTop,
		).toBe(23);

		cleanup();
	});

	it("opens suite management from the current suite and refreshes its identity after switching", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(root.querySelector("[data-console-current-suite]")?.textContent).toContain("棉花兔");
		expect(root.querySelectorAll("h1")).toHaveLength(1);
		expect(root.querySelector("[data-general-workspace]")).not.toBeNull();
		const replayButton = root.querySelector<HTMLButtonElement>("[data-first-meeting-replay]");
		expect(replayButton?.textContent).toContain("重看初次见面");
		replayButton?.click();
		expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ message: "请先切回内置小 Z。" }));
		root.querySelector<HTMLButtonElement>("[data-console-current-suite]")?.click();
		expect(root.querySelector('[data-console-workspace="suite"]')).not.toBeNull();

		root.querySelector<HTMLButtonElement>('[data-suite-switch="default-suite"]')?.click();
		await vi.waitFor(() => {
			expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe("default-suite");
			expect(root.querySelector("[data-console-current-suite]")?.textContent).toContain(
				resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary).name,
			);
		});
		cleanup();
	});

	it("projects the active suite into the primary interaction blueprint", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");

		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(root.querySelector('[data-console-workspace="general"]')).not.toBeNull();
		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		selectBlueprintStateGroup(root);

		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node-kind="action"] .pet-action-workflow__node-title')?.textContent).toContain("摸头反馈组");

		cleanup();
	});

	it("opens a focused action editor from the blueprint inspector", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		selectBlueprintStateGroup(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!.click();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-edit-assets="feedback-head-pat"]')?.click();

		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(root.querySelector('[data-action-editor-material-manager-modal="feedback-head-pat"]')).not.toBeNull();
		expect(root.querySelector('[data-action-editor-material-manager="feedback-head-pat"]')).not.toBeNull();
		expect(
			root.querySelector('[data-action-editor-material-empty="feedback-head-pat"]'),
		).toBeNull();
		expect(
			root.querySelectorAll('[data-action-editor-material-item^="system:default-pet/feedback-head-pat"]').length,
		).toBe(1);
		expect(
			root.querySelector('[data-action-editor-material-enabled-count="feedback-head-pat"]')?.textContent,
		).toContain("1 张启用");

		root.querySelector<HTMLButtonElement>('[data-console-workspace-header] [data-console-target="blueprint"]')?.click();
		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(root.querySelector('[data-console-workspace-header] [data-console-target="blueprint"]')).toBeNull();

		cleanup();
	});

	it("opens the read-only action template viewer from the blueprint inspector and returns with context", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		selectBlueprintStateGroup(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!.click();
		root.querySelector<HTMLButtonElement>("[data-action-workflow-zoom-in]")?.click();
		const viewport = root.querySelector<HTMLElement>("[data-action-workflow-graph-viewport]");
		const inspector = root.querySelector<HTMLElement>("[data-action-workflow-inspector-host]");
		if (!viewport || !inspector) {
			throw new Error("Expected blueprint context surfaces to mount");
		}
		viewport.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 100, button: 0 }));
		window.dispatchEvent(new MouseEvent("pointermove", { clientX: 63, clientY: 81, buttons: 1 }));
		window.dispatchEvent(new MouseEvent("pointerup", { clientX: 63, clientY: 81 }));
		inspector.scrollTop = 23;
		root.querySelector<HTMLButtonElement>('[data-action-workflow-view-template="feedback-head-pat"]')!.click();

		expect(root.querySelector('[data-console-workspace="action-templates"]')).not.toBeNull();
		expect(root.querySelector('[data-action-templates-page]')).not.toBeNull();
		expect(root.querySelector('[data-action-templates-preview-host] .pet-stage')).not.toBeNull();
		expect(root.querySelector('[data-console-workspace-header] [data-console-target="blueprint"]')).not.toBeNull();
		expect(root.querySelector('[data-console-nav="action-templates"]')?.getAttribute("aria-current")).toBe("page");
		expect(root.querySelector('[data-console-nav="blueprint"]')?.getAttribute("aria-current")).toBe("false");

		root.querySelector<HTMLButtonElement>('[data-console-workspace-header] [data-console-target="blueprint"]')!.click();
		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute("aria-pressed")).toBe("true");
		expect(root.querySelector("[data-action-workflow-zoom]")?.textContent).toBe("110%");
		expect(root.querySelector<HTMLElement>(".pet-action-workflow__graph-size")?.style.transform).toBe("translate(-37px, -19px)");
		expect(root.querySelector<HTMLElement>("[data-action-workflow-inspector-host]")?.scrollTop).toBe(23);
		cleanup();
	});

	it("binds an unavailable trigger inline without leaving the blueprint", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const preferences = createEditablePetPreferences();
		await seedSandboxPreferences(
			storage,
			updateActiveSuite(preferences, {
				triggerBindings: {
					...preferences.triggerBindings,
					"pet-click.head": null,
				},
			}),
		);
		document.body.append(root);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		selectBlueprintStateGroup(root);
		const unavailableLine = root.querySelector<HTMLButtonElement>(
			'[data-action-workflow-edge-unavailable][aria-label*="点击上半身"]',
		);
		if (!unavailableLine) {
			throw new Error("Expected the unbound head-pat line to expose a repair action");
		}
		unavailableLine.click();

		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		const bindTarget = root.querySelector<HTMLSelectElement>(
			"[data-action-workflow-bind-target]",
		);
		expect(bindTarget).not.toBeNull();
		expect(bindTarget?.value).toBe("feedback-head-pat");
		root.querySelector<HTMLButtonElement>(
			'[data-action-workflow-bind-trigger="pet-click.head"]',
		)?.click();

		await flushMicrotasks(12);
		const nextPreferences = readSandboxPreferences(storage);
		expect(
			resolveActivePetSuite(nextPreferences.suiteLibrary).triggerBindings?.["pet-click.head"],
		).toBe("feedback-head-pat");
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "触发映射已保存" }),
		);
		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();
		expect(
			root.querySelector(
				'[data-action-workflow-edge-unavailable][aria-label*="点击上半身"]',
			),
		).toBeNull();
		expect(root.textContent).toContain("摸头反馈组");

		cleanup();
	});

	it("edits behavior settings inline from the blueprint inspector", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		selectBlueprintStateGroup(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!.click();
		const durationInput = root.querySelector<HTMLInputElement>(
			'[data-action-workflow-duration="feedback-head-pat"]',
		);
		if (!durationInput) {
			throw new Error("Expected the blueprint inspector duration control to mount");
		}
		durationInput.value = "8000";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));

		await flushMicrotasks(12);
		let nextPreferences = readSandboxPreferences(storage);
		expect(
			resolveActivePetSuite(nextPreferences.suiteLibrary).actionEditorActionGroupSettings?.[
				"feedback-head-pat"
			]?.durationMs,
		).toBe(8000);
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "停留时长已保存" }),
		);
		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();

		const templateSelect = root.querySelector<HTMLSelectElement>(
			'[data-action-workflow-template="feedback-head-pat"]',
		);
		if (!templateSelect) {
			throw new Error("Expected the blueprint inspector template control to mount");
		}
		const nextTemplateOption = Array.from(templateSelect.options).find(
			(option) => option.value !== "" && option.value !== templateSelect.value,
		);
		if (!nextTemplateOption) {
			throw new Error("Expected an alternative template option");
		}
		templateSelect.value = nextTemplateOption.value;
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));

		await flushMicrotasks(12);
		nextPreferences = readSandboxPreferences(storage);
		expect(
			resolveActivePetSuite(nextPreferences.suiteLibrary).actionEditorActionGroupSettings?.[
				"feedback-head-pat"
			]?.selectedAppliedActionId,
		).toBe(nextTemplateOption.value);
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "动作模板已保存" }),
		);

		const triggerSelect = root.querySelector<HTMLSelectElement>(
			'[data-action-workflow-trigger="feedback-head-pat"]',
		);
		if (!triggerSelect) {
			throw new Error("Expected the blueprint inspector trigger control to mount");
		}
		expect(triggerSelect.value).toBe("pet-click.head");
		triggerSelect.value = "";
		triggerSelect.dispatchEvent(new Event("change", { bubbles: true }));

		await flushMicrotasks(12);
		nextPreferences = readSandboxPreferences(storage);
		expect(
			resolveActivePetSuite(nextPreferences.suiteLibrary).triggerBindings?.["pet-click.head"],
		).toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "触发映射已保存", message: "触发映射已解除" }),
		);
		expect(root.querySelector('[data-console-workspace="blueprint"]')).not.toBeNull();

		const addTrigger = root.querySelector<HTMLSelectElement>(
			'[data-action-workflow-trigger="feedback-head-pat"][data-action-workflow-trigger-current=""]',
		)!;
		addTrigger.value = "pet-click.head";
		addTrigger.dispatchEvent(new Event("change", { bubbles: true }));
		await flushMicrotasks(12);
		const reboundSuite = resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
		expect(reboundSuite.triggerBindings?.["pet-click.head"]).toBe("feedback-head-pat");
		expect(reboundSuite.actionRoutes?.routes.find(
			(route) => route.trigger.token === "pet-click.head",
		)?.completion).toEqual({ type: "return", target: "previous" });

		cleanup();
	});

	it("enables interactions with a model from the pool before the first main-chat message", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		document.body.append(root);
		const status = vi.spyOn(petInteractionHost, "status").mockResolvedValue({
			available: true,
			providerName: "本机服务",
			modelName: "模型 <A>",
			modelSource: "model-pool",
		});
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const lines = root.querySelector<HTMLButtonElement>('[data-pet-interaction="actionLinesEnabled"]')!;
		const touch = root.querySelector<HTMLButtonElement>('[data-pet-interaction="touchAi"]')!;
		const activity = root.querySelector<HTMLButtonElement>('[data-pet-interaction="activityContext"]')!;
		const details = root.querySelector<HTMLElement>("#interaction-model")!;
		await vi.waitFor(() => expect(details.textContent).toContain("本机服务 · 模型 <A>"));
		expect(details.textContent).toContain("模型池中第一个可用模型");
		expect(details.textContent).toContain("首条正式消息受理时建立");
		expect(details.textContent).not.toContain("先与当前桌宠建立主聊天");
		expect(touch.disabled).toBe(false);
		expect(activity.disabled).toBe(false);
		expect(touch.getAttribute("aria-describedby")).toContain(details.id);
		expect(root.textContent).toContain("可能产生费用");
		expect(lines.disabled).toBe(false);
		expect(lines.getAttribute("aria-checked")).toBe("true");
		lines.click();
		await vi.waitFor(() => expect(lines.getAttribute("aria-checked")).toBe("false"));
		expect(readSandboxPreferences(storage).actionLinesEnabled).toBe(false);
		touch.focus();
		touch.click();
		expect(touch.disabled).toBe(true);
		expect(touch.getAttribute("aria-checked")).toBe("false");
		await vi.waitFor(() => expect(touch.getAttribute("aria-checked")).toBe("true"));
		expect(document.activeElement).toBe(touch);
		activity.focus();
		activity.click();
		await vi.waitFor(() => expect(activity.getAttribute("aria-checked")).toBe("true"));
		expect(readSandboxPreferences(storage).petInteractions?.["default-suite"]).toEqual({ touchAi: true, activityContext: true });
		status.mockResolvedValue({ available: false, reason: "model-unavailable" });
		window.dispatchEvent(new Event("focus"));
		await vi.waitFor(() => expect(details.textContent).toContain("停用"));
		expect(activity.disabled).toBe(false);
		expect(touch.disabled).toBe(false);
		touch.click();
		await vi.waitFor(() => expect(touch.getAttribute("aria-checked")).toBe("false"));
		activity.click();
		await vi.waitFor(() => expect(activity.getAttribute("aria-checked")).toBe("false"));
		expect(touch.disabled).toBe(true);
		expect(activity.disabled).toBe(true);
		status.mockResolvedValue({ available: false, reason: "model-not-selected" });
		window.dispatchEvent(new Event("focus"));
		await vi.waitFor(() => expect(details.textContent).toContain("选择模型"));
		status.mockResolvedValue({ available: false, reason: "empty-model-pool" });
		window.dispatchEvent(new Event("focus"));
		await vi.waitFor(() => expect(details.textContent).toContain("添加并启用模型"));
		status.mockResolvedValue({ available: false, reason: "missing-credential" });
		window.dispatchEvent(new Event("focus"));
		await vi.waitFor(() => expect(details.textContent).toContain("API Key"));
		storage.setItem = () => { throw new Error("quota exceeded"); };
		lines.click();
		await vi.waitFor(() => expect(lines.disabled).toBe(false));
		expect(lines.getAttribute("aria-checked")).toBe("false");
		expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: "保存失败" }));
		cleanup();
		status.mockRestore();
		root.remove();
	});

	it("saves the activity line frequency independently of AI and restores the confirmed option on failure", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		document.body.append(root);
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		const menu = root.querySelector<HTMLElement>("[data-free-activity-line-menu]")!;
		const trigger = menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!;
		const lines = root.querySelector<HTMLButtonElement>('[data-pet-interaction="actionLinesEnabled"]')!;
		expect(trigger.textContent).toContain("25%");
		trigger.click();
		menu.querySelector<HTMLButtonElement>('[data-select-menu-value="100"]')!.click();
		expect(trigger.disabled).toBe(true);
		expect(trigger.textContent).toContain("25%");
		await vi.waitFor(() => expect(trigger.textContent).toContain("100%"));
		expect(document.activeElement).toBe(trigger);
		expect(readSandboxPreferences(storage).freeActivityLineChancePercent).toBe(100);

		const failedWrite = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("quota exceeded"); });
		trigger.click();
		menu.querySelector<HTMLButtonElement>('[data-select-menu-value="10"]')!.click();
		await vi.waitFor(() => expect(trigger.disabled).toBe(false));
		expect(trigger.textContent).toContain("100%");
		expect(readSandboxPreferences(storage).freeActivityLineChancePercent).toBe(100);
		expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: "保存失败" }));
		failedWrite.mockRestore();

		lines.click();
		await vi.waitFor(() => expect(lines.getAttribute("aria-checked")).toBe("false"));
		expect(trigger.disabled).toBe(true);
		lines.click();
		await vi.waitFor(() => expect(trigger.disabled).toBe(false));
		expect(trigger.textContent).toContain("100%");
		cleanup();
		root.remove();
	});

	it("opens the shared activity interval from the blueprint and saves it apart from the suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		document.body.append(root);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		const openSettings = root.querySelector<HTMLButtonElement>("[data-action-workflow-general-settings]")!;
		expect(openSettings.hidden).toBe(true);
		selectBlueprintStateGroup(root, "free-activity");
		expect(openSettings.hidden).toBe(false);
		openSettings.click();

		const slider = root.querySelector<HTMLInputElement>("[data-free-activity-interval]")!;
		const value = root.querySelector<HTMLOutputElement>("[data-free-activity-interval-value]")!;
		expect(root.querySelector('[data-console-workspace="general"]')).not.toBeNull();
		expect(document.activeElement).toBe(slider);
		expect([slider.min, slider.max, slider.step]).toEqual(["5", "60", "1"]);
		const originalSuite = resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
		for (const seconds of [5, 60]) {
			slider.value = String(seconds);
			slider.dispatchEvent(new Event("input", { bubbles: true }));
			expect(value.value).toBe(`${seconds} 秒`);
			slider.dispatchEvent(new Event("change", { bubbles: true }));
			await vi.waitFor(() => {
				const preferences = readSandboxPreferences(storage);
				expect(preferences.freeActivityIntervalSeconds).toBe(seconds);
				expect(resolveActivePetSuite(preferences.suiteLibrary)).toEqual(originalSuite);
				expect(slider.disabled).toBe(false);
			});
		}

		cleanup();
		root.remove();
	});

	it("persists removal of the random activity pool from the blueprint inspector", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		stateSelect.value = "free-activity";
		stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="rest-phone"]')!.click();
		const poolTrigger = root.querySelector<HTMLSelectElement>(
			'[data-action-workflow-trigger-current="scheduler.free-activity"]',
		)!;
		poolTrigger.value = "";
		poolTrigger.dispatchEvent(new Event("change", { bubbles: true }));
		await flushMicrotasks(12);

		const suite = resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
		expect(suite.triggerBindings?.["scheduler.free-activity"]).toBeNull();
		expect(suite.actionRoutes?.routes.some(
			(route) => route.trigger.token === "scheduler.free-activity",
		)).toBe(false);
		expect(suite.actionRoutes?.routes.find(
			(route) => route.trigger.token === "pet-click.head",
		)?.completion).toEqual({ type: "return", target: "previous" });
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "触发映射已保存", message: "触发映射已解除" }),
		);
		cleanup();
	});

	it("saves, cancels, clears, and reloads an action group's author description without changing its behavior", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const openFreeActivityGroup = (): void => {
			root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
			const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
			stateSelect.value = "free-activity";
			stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
			root.querySelector<HTMLButtonElement>('[data-action-workflow-node="rest-phone"]')!.click();
		};
		const openDisplayEditor = (): HTMLDetailsElement => {
			const editor = root.querySelector<HTMLDetailsElement>("[data-action-workflow-display-editor]")!;
			editor.open = true;
			return editor;
		};
		const readCanonicalGroup = () => {
			const suite = resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
			return suite.actionGroupsV2!.groups.find((group) => group.id === "rest-phone")!;
		};

		openFreeActivityGroup();
		const original = structuredClone(readCanonicalGroup());
		const editor = openDisplayEditor();
		const nameInput = editor.querySelector<HTMLInputElement>('[data-action-workflow-display-name="rest-phone"]')!;
		const descriptionInput = editor.querySelector<HTMLTextAreaElement>('[data-action-workflow-display-description="rest-phone"]')!;
		const originalName = nameInput.value;
		const originalDescription = descriptionInput.value;
		nameInput.value = "未提交名称";
		descriptionInput.value = "未提交描述";
		editor.querySelector<HTMLButtonElement>("[data-action-workflow-display-cancel]")!.click();
		await flushMicrotasks(12);
		expect(readCanonicalGroup()).toEqual(original);
		expect(nameInput.value).toBe(originalName);
		expect(descriptionInput.value).toBe(originalDescription);

		openDisplayEditor();
		nameInput.value = "猫咪理毛";
		descriptionInput.value = "用爪子整理脸侧的毛。";
		editor.querySelector<HTMLButtonElement>('[data-action-workflow-display-save="rest-phone"]')!.click();
		await flushMicrotasks(16);
		const saved = readCanonicalGroup();
		expect(saved.display).toEqual({ name: "猫咪理毛", description: "用爪子整理脸侧的毛。" });
		expect(saved.id).toBe(original.id);
		expect(saved.behavior).toEqual(original.behavior);
		expect(saved.visual).toEqual(original.visual);
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "动作组资料已保存", message: "猫咪理毛" }),
		);

		cleanup();
		const reopenedRoot = document.createElement("div");
		await mountPetConsoleApp(reopenedRoot, { appearance: createTestAppearance(), storage });
		reopenedRoot.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		const reopenedState = reopenedRoot.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		reopenedState.value = "free-activity";
		reopenedState.dispatchEvent(new Event("change", { bubbles: true }));
		reopenedRoot.querySelector<HTMLButtonElement>('[data-action-workflow-node="rest-phone"]')!.click();
		const reopenedEditor = reopenedRoot.querySelector<HTMLDetailsElement>("[data-action-workflow-display-editor]")!;
		expect(reopenedEditor.querySelector<HTMLInputElement>('[data-action-workflow-display-name="rest-phone"]')?.value).toBe("猫咪理毛");
		expect(reopenedEditor.querySelector<HTMLTextAreaElement>('[data-action-workflow-display-description="rest-phone"]')?.value).toBe("用爪子整理脸侧的毛。");
	});

	it("saves and clears a created action group's author description through the blueprint", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [{
				id: "user-free-activity-description",
				name: "旧名称",
				description: "旧描述",
				stateGroupId: "free-activity",
				visualSlot: "free-activity",
				imageSrc: "/custom.webp",
				durationMs: 5_000,
				selectedAppliedActionId: null,
			}],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		stateSelect.value = "free-activity";
		stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="user-free-activity-description"]')!.click();
		const readCreatedGroup = () => {
			const suite = resolveActivePetSuite(readSandboxPreferences(storage).suiteLibrary);
			return suite.actionGroupsV2!.groups.find((group) => group.id === "user-free-activity-description")!;
		};
		const original = structuredClone(readCreatedGroup());
		const editor = root.querySelector<HTMLDetailsElement>("[data-action-workflow-display-editor]")!;
		editor.open = true;
		const nameInput = editor.querySelector<HTMLInputElement>('[data-action-workflow-display-name="user-free-activity-description"]')!;
		const descriptionInput = editor.querySelector<HTMLTextAreaElement>('[data-action-workflow-display-description="user-free-activity-description"]')!;
		nameInput.value = "猫咪伸展";
		descriptionInput.value = "趴低前身，再缓缓抬起。";
		editor.querySelector<HTMLButtonElement>('[data-action-workflow-display-save="user-free-activity-description"]')!.click();
		await flushMicrotasks(16);

		const saved = readCreatedGroup();
		expect(saved.display).toEqual({ name: "猫咪伸展", description: "趴低前身，再缓缓抬起。" });
		expect(saved.behavior).toEqual(original.behavior);
		expect(saved.visual).toEqual(original.visual);

		cleanup();
		const reopenedRoot = document.createElement("div");
		const reopenedCleanup = await mountPetConsoleApp(reopenedRoot, {
			appearance: createTestAppearance(),
			storage,
		});
		reopenedRoot.querySelector<HTMLElement>('[data-console-nav="blueprint"]')!.click();
		const reopenedStateSelect = reopenedRoot.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		reopenedStateSelect.value = "free-activity";
		reopenedStateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		reopenedRoot.querySelector<HTMLButtonElement>('[data-action-workflow-node="user-free-activity-description"]')!.click();
		const currentEditor = reopenedRoot.querySelector<HTMLDetailsElement>("[data-action-workflow-display-editor]")!;
		currentEditor.open = true;
		expect(currentEditor.querySelector<HTMLInputElement>('[data-action-workflow-display-name="user-free-activity-description"]')?.value).toBe("猫咪伸展");
		currentEditor.querySelector<HTMLTextAreaElement>('[data-action-workflow-display-description="user-free-activity-description"]')!.value = "";
		currentEditor.querySelector<HTMLButtonElement>('[data-action-workflow-display-save="user-free-activity-description"]')!.click();
		await flushMicrotasks(16);
		expect(readCreatedGroup().display).toEqual({ name: "猫咪伸展" });
		reopenedCleanup();
	});

	it("opens contextual action creation from the blueprint state group", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="blueprint"]')?.click();
		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]');
		if (!stateSelect) {
			throw new Error("Expected blueprint state selector to mount");
		}
		stateSelect.value = "expression";
		stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-action-workflow-create-action]")?.click();

		expect(root.querySelector('[data-console-workspace="action-create"]')).not.toBeNull();
		expect(root.querySelector<HTMLSelectElement>("[data-action-editor-create-group-state-group]")?.value).toBe("expression");

		cleanup();
	});

	it("falls back to the default section for the frozen lab route", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=lab",
		);

		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="general"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-nav="lab"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="lab"]')).toBeNull();
		expect(root.querySelector("[data-console-lab-host]")).toBeNull();
		expect(root.querySelector(".pet-lab-shell--embedded")).toBeNull();
		expect(root.querySelector('[data-console-panel="general"]')).not.toBeNull();
		expect(root.textContent).not.toContain("桌宠实验室");

		cleanup();
	});

	it("re-reads AI settings when the user enters the AI section (ZP-2026-0139)", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const refresh = vi.fn(async () => undefined);
		const aiSettingsStore: AiSettingsStore = {
			...createMemoryAiSettingsStore(),
			refresh,
		};

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=suite",
		);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
		});
		refresh.mockClear();

		root.querySelector<HTMLElement>("[data-console-nav='ai']")?.click();

		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it("exports one unified diagnostic report from the advanced section", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const saveReport = vi.fn(async () => ({ status: "saved" as const, path: "/tmp/report.json" }));
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			serviceName: "Local endpoint",
			modelId: "local-model",
			baseURL: "https://api.example.com/v1?api_key=secret",
		});
		const savedConfiguration = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			serviceName: "Local endpoint",
			modelId: "local-model",
			baseURL: "https://api.example.com/v1?api_key=secret",
		});
		aiSettingsStore.activateConfiguration(savedConfiguration.id);
		const aiCredentialStore = createMemoryAiCredentialStore();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=advanced",
		);

		let aiFailureDiagnosticsRequestCount = 0;
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
			diagnosticReportSaver: saveReport,
			aiFailureDiagnosticsProvider: async () => {
				aiFailureDiagnosticsRequestCount += 1;
				return [
					{
						errorCode: "model-unavailable",
						providerId: "openai-compatible",
						modelId: "local-model",
						apiFormat: "openai-chat-completions",
						endpointKind: "chat-completions",
						baseURLOrigin: "https://api.example.com/v1",
						credentialSource: "stored",
						statusCode: 404,
						failureStage: "chat-request",
						count: 2,
						latestCreatedAt: "2026-06-02T01:02:03.000Z",
					},
					{
						errorCode: "provider-unavailable",
						providerId: "openai-compatible",
						modelId: "backup-model",
						apiFormat: "openai-chat-completions",
						endpointKind: "chat-completions",
						baseURLOrigin: "https://api.example.com/v1",
						credentialSource: "stored",
						statusCode: 503,
						failureStage: "chat-request",
						count: 1,
						latestCreatedAt: "2026-06-02T01:01:03.000Z",
					},
				];
			},
			});

			const advancedWorkspace = root.querySelector<HTMLElement>(
				"[data-advanced-workspace]",
			);
			expect(advancedWorkspace?.querySelectorAll(".pet-console-advanced-group")).toHaveLength(5);
			expect(advancedWorkspace?.querySelectorAll(".pet-console-advanced-row")).toHaveLength(11);
			// ZP-2026-0097.2/.3：设置分组 / 块 / 行接线共享 pet-ui-settings-* 组合，业务 class 保留语义钩子。
			expect(advancedWorkspace?.querySelectorAll(".pet-ui-settings-group")).toHaveLength(5);
			expect(advancedWorkspace?.querySelectorAll(".pet-ui-settings-block")).toHaveLength(5);
			expect(advancedWorkspace?.querySelectorAll(".pet-ui-settings-row")).toHaveLength(11);
			expect(advancedWorkspace?.querySelectorAll(".pet-ui-settings-row--standalone")).toHaveLength(0);
			expect(advancedWorkspace?.querySelector("[data-legacy-recovery-workspace]")).toBeNull();
			// 设置行操作按钮消费 ghost + compact 具名变体。
			const advancedActions = Array.from(
				advancedWorkspace?.querySelectorAll<HTMLButtonElement>(
					".pet-console-advanced-row__actions > button.pet-console-button",
				) ?? [],
			);
			expect(advancedActions.length).toBeGreaterThan(0);
			for (const action of advancedActions) {
				expect(action.classList.contains("pet-ui-button--ghost")).toBe(true);
				expect(action.classList.contains("pet-ui-button--compact")).toBe(true);
			}
			const performancePowerModeToggle = root.querySelector<HTMLButtonElement>(
				"[data-performance-power-mode-toggle]",
			);
			expect(performancePowerModeToggle?.getAttribute("aria-checked")).toBe("false");
			expect(performancePowerModeToggle?.getAttribute("aria-label")).toBe("省电模式");
			expect(performancePowerModeToggle?.textContent?.trim()).toBe("已关闭");
			performancePowerModeToggle?.click();
			await flushMicrotasks(12);
			expect(readSandboxPreferences(storage).performancePowerMode).toBe("low-power");
			expect(
				root.querySelector<HTMLButtonElement>("[data-performance-power-mode-toggle]")
					?.getAttribute("aria-checked"),
			).toBe("true");
			expect(root.querySelector("[data-renderer-preference-workspace]")).toBeNull();
			expect(root.querySelector("[data-renderer-preference-toggle]")).toBeNull();
			expect(root.textContent).not.toContain("Windows 原生低功耗渲染");
			expect(root.textContent).not.toContain("windows-native-layered-experimental");
			expect(root.textContent).not.toContain("实验性原生 renderer");

			expect(aiFailureDiagnosticsRequestCount).toBe(0);

		const diagnosticButtons = advancedWorkspace?.querySelectorAll<HTMLButtonElement>(
			"[data-local-diagnostic-copy], [data-local-diagnostic-save], [data-local-diagnostic-export]",
		);
		expect(diagnosticButtons).toHaveLength(1);
		const exportButton = diagnosticButtons?.[0];
		expect(exportButton?.textContent?.trim()).toBe("导出诊断报告");
		expect(advancedWorkspace?.textContent).toContain("导出本机诊断摘要，用于排查问题；不会自动上传。");
		expect(advancedWorkspace?.querySelector("[role=dialog]")).toBeNull();
		expect(advancedWorkspace?.textContent).not.toContain("复制诊断报告");
		expect(advancedWorkspace?.textContent).not.toContain("保存诊断报告");
		exportButton?.click();
		expect(exportButton?.disabled).toBe(true);
		await vi.waitFor(() => {
			expect(createConsoleDiagnosticReportMock).toHaveBeenCalledTimes(1);
		});
		await vi.waitFor(() => expect(saveReport).toHaveBeenCalledTimes(1));

		expect(createConsoleDiagnosticReportMock).toHaveBeenCalledWith(
			"console",
			expect.objectContaining({
				aiFailureDiagnostics: [
					expect.objectContaining({
						errorCode: "model-unavailable",
						count: 2,
					}),
					expect.objectContaining({
						errorCode: "provider-unavailable",
						count: 1,
					}),
				],
				savedConfigurationDiagnostics: expect.objectContaining({
					status: "ok",
					items: [
						expect.objectContaining({
							serviceName: "Local endpoint",
							providerId: "openai-compatible",
							modelId: "local-model",
							baseURL: "https://api.example.com/v1",
							status: "configured",
						}),
					],
				}),
				aiFailureDiagnosticsStatus: "ok",
			}),
		);
		expect(aiFailureDiagnosticsRequestCount).toBe(1);
		expect(saveReport).toHaveBeenCalledWith("{}");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "诊断报告已导出",
			message: "文件已保存到所选位置。",
			tone: "success",
		});
		expect(exportButton?.disabled).toBe(false);
	});

	it("uses the read-only Tauri AI summary command without initializing chat storage", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		tauriInvokeMock.mockImplementation(async (command: string) => {
			if (command === "diagnostics_get_ai_failure_summaries") {
				return [{ errorCode: "model-unavailable", count: 1, latestCreatedAt: "2026-11-03T00:00:00Z" }];
			}
			if (command === "diagnostics_get_runtime_summary") return { previousRun: null };
			return undefined;
		});
		const saveReport = vi.fn(async () => ({ status: "cancelled" as const }));

		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=advanced");
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			diagnosticReportSaver: saveReport,
		});

		vi.stubGlobal("__TAURI_INTERNALS__", {});
		root.querySelector<HTMLButtonElement>("[data-local-diagnostic-export]")?.click();
		await vi.waitFor(() => expect(saveReport).toHaveBeenCalledTimes(1));
		expect(tauriInvokeMock).toHaveBeenCalledWith("diagnostics_get_ai_failure_summaries");
		expect(tauriInvokeMock).not.toHaveBeenCalledWith("initialize_chat_database");
		expect(tauriInvokeMock).not.toHaveBeenCalledWith("chat_get_ai_failure_diagnostics", expect.anything());
		expect(createConsoleDiagnosticReportMock).toHaveBeenCalledWith(
			"console",
			expect.objectContaining({
				aiFailureDiagnostics: [expect.objectContaining({ errorCode: "model-unavailable" })],
				aiFailureDiagnosticsStatus: "ok",
			}),
		);
		expect(toastControllerShowMock).not.toHaveBeenCalled();
	});

	it("surfaces a previous abnormal run as a single inline reminder in the diagnostic report row", async () => {
		const mountWithNotice = async (classification: string) => {
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			tauriInvokeMock.mockImplementation(async (command: string) => {
				if (command === "diagnostics_get_runtime_summary") {
					return {
						previousRun: {
							classification,
							runId: `run-${classification}`,
							panicDigest: null,
						},
					};
				}
				return undefined;
			});
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=advanced");
			await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			await vi.waitFor(() => {
				expect(
					root.querySelector<HTMLElement>("[data-previous-run-notice]")?.hidden,
				).toBe(false);
			});
			return root;
		};

		const uncleanRoot = await mountWithNotice("unclean");
		const uncleanNotice = uncleanRoot.querySelector<HTMLElement>(
			"[data-previous-run-notice]",
		)!;
		expect(uncleanNotice.textContent).toBe(
			"上次未正常关闭，原因未确定；详情见导出的诊断报告。",
		);
		const copy = uncleanNotice.closest(".pet-ui-settings-row__copy");
		expect(copy?.querySelector("strong")?.textContent).toBe("诊断报告");

		const panicRoot = await mountWithNotice("panic-evidence");
		expect(
			panicRoot.querySelector<HTMLElement>("[data-previous-run-notice]")
				?.textContent,
		).toBe("上次运行记录到 panic 并未正常退出；详情见导出的诊断报告。");
	});

	it("keeps export retryable after cancellation and save failure", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const saveReport = vi.fn()
			.mockResolvedValueOnce({ status: "cancelled" as const })
			.mockResolvedValueOnce({ status: "failed" as const, reason: "save-rename-failed" });

		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=advanced");
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			diagnosticReportSaver: saveReport,
			aiFailureDiagnosticsProvider: async () => {
				throw new Error("private failure detail");
			},
		});

		const exportButton = root.querySelector<HTMLButtonElement>("[data-local-diagnostic-export]")!;
		exportButton.click();
		await vi.waitFor(() => expect(saveReport).toHaveBeenCalledTimes(1));
		expect(toastControllerShowMock).not.toHaveBeenCalled();
		expect(exportButton.disabled).toBe(false);
		expect(createConsoleDiagnosticReportMock).toHaveBeenCalledWith(
			"console",
			expect.objectContaining({ aiFailureDiagnostics: [], aiFailureDiagnosticsStatus: "unavailable" }),
		);

		exportButton.click();
		await vi.waitFor(() => expect(saveReport).toHaveBeenCalledTimes(2));
		expect(exportButton.disabled).toBe(false);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "诊断报告导出失败",
			message: "无法生成或保存报告，请重试。",
			tone: "neutral",
		});
	});

	it("explains when browser mode has no system save dialog", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=advanced");
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			diagnosticReportSaver: async () => ({ status: "failed", reason: "save-dialog-unavailable" }),
		});

		root.querySelector<HTMLButtonElement>("[data-local-diagnostic-export]")?.click();
		await vi.waitFor(() => expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "系统保存不可用",
			message: "当前环境无法使用系统保存对话框。请在桌面应用中导出。",
			tone: "neutral",
		}));
	});

	it("keeps desktop system dialog failures retryable without browser guidance", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=advanced");
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			diagnosticReportSaver: async () => ({ status: "failed", reason: "save-dialog-unavailable" }),
		});

		vi.stubGlobal("__TAURI_INTERNALS__", {});
		root.querySelector<HTMLButtonElement>("[data-local-diagnostic-export]")?.click();
		await vi.waitFor(() => expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "诊断报告导出失败",
			message: "无法生成或保存报告，请重试。",
			tone: "neutral",
		}));
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(expect.objectContaining({
			title: "系统保存不可用",
		}));
	});

	it("shows release licensing and reveals the bundled notice from the advanced section", async () => {
		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=advanced");
		const root = document.createElement("div");
		const revealLicenseNotices = vi.fn(() => Promise.resolve());

		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			licenseNoticesRevealer: revealLicenseNotices,
		});

		const workspace = root.querySelector<HTMLElement>("[data-license-notices-workspace]");
		expect(workspace?.textContent).toContain(`版本 ${packageMetadata.version}`);
		expect(workspace?.textContent).toContain("MIT");
		expect(workspace?.textContent).toContain("CC BY-NC-SA 4.0");
		expect(workspace?.textContent).toContain("qzq / z-pet");
		expect(workspace?.textContent).toContain("浏览器预览不提供应用内更新");
		expect(workspace?.querySelector("[data-app-update-check]")).toBeNull();

		root.querySelector<HTMLButtonElement>("[data-license-notices-reveal]")?.click();
		await vi.waitFor(() => expect(revealLicenseNotices).toHaveBeenCalledOnce());
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "许可证目录已打开",
			message: "已定位分发声明，完整授权文本位于同一目录。",
			tone: "success",
		});
	});

	describe("app update settings (ZP-2026-0112)", () => {
		function createUpdateHarness() {
			let resolveCheck: ((value: { version: string } | null) => void) | undefined;
			let progressSink:
				| ((progress: { downloaded: number; total?: number }) => void)
				| undefined;
			let finishDownload: (() => void) | undefined;
			const install = vi.fn(async () => undefined);
			const check = vi.fn(() => new Promise<{
				status: "available";
				available: { version: string };
			} | null>((resolve) => {
				resolveCheck = (available) => resolve(available && { status: "available", available });
			}));
			const download = vi.fn((_update: AppUpdateInfo, onProgress: NonNullable<typeof progressSink>) =>
				new Promise<void>((resolve) => {
					progressSink = onProgress;
					finishDownload = resolve;
				}),
			);
			const service = createAppUpdateService({
				currentVersion: "0.2.1",
				adapter: {
					supported: true,
					loadSnapshot: async () => ({ autoCheckEnabled: true }),
					check,
					download,
					install,
				},
			});
			return {
				service,
				install,
				check,
				download,
				resolveCheck: (value: { version: string } | null) => resolveCheck?.(value),
				emitProgress: (progress: { downloaded: number; total?: number }) =>
					progressSink?.(progress),
				finishDownload: () => finishDownload?.(),
			};
		}

		it("refreshes the update rows in place so the advanced page keeps its scroll position", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=advanced");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const harness = createUpdateHarness();

			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
				appUpdateService: harness.service,
			});

			const main = root.querySelector<HTMLElement>("[data-console-main-scroll]")!;
			const updateRow = root.querySelector<HTMLElement>("[data-app-update-workspace]")!;
			const autoCheckAction = root.querySelector<HTMLButtonElement>("[data-app-update-auto-check]")!;
			main.scrollTop = 480;
			expect(updateRow.querySelector("[data-app-update-status]")?.textContent).toBe("尚未检查更新");
			expect(root.querySelector("[data-app-update-check]")?.textContent).toBe("检查更新");

			root.querySelector<HTMLButtonElement>("[data-app-update-check]")!.click();
			expect(harness.service.getSnapshot().status).toBe("checking");
			expect(root.querySelector("[data-app-update-workspace]")).toBe(updateRow);
			expect(main.scrollTop).toBe(480);
			expect(updateRow.querySelector("[data-app-update-status]")?.textContent).toBe("正在检查更新");
			expect(updateRow.querySelector("[data-app-update-actions]")?.childElementCount).toBe(0);

			harness.resolveCheck({ version: "0.2.2" });
			await flushMicrotasks();
			expect(harness.service.getSnapshot().status).toBe("available");
			expect(root.querySelector("[data-console-main-scroll]")).toBe(main);
			expect(main.scrollTop).toBe(480);
			expect(updateRow.querySelector("[data-app-update-status]")?.textContent).toBe("可更新至 0.2.2");
			root.querySelector<HTMLButtonElement>("[data-app-update-download]")!.click();
			await flushMicrotasks();
			expect(harness.service.getSnapshot().status).toBe("downloading");

			main.scrollTop = 320;
			for (let index = 1; index <= 4; index += 1) {
				harness.emitProgress({ downloaded: index * 45, total: 180 });
				await flushMicrotasks();
			}
			expect(root.querySelector("[data-console-main-scroll]")).toBe(main);
			expect(main.scrollTop).toBe(320);
			expect(updateRow.querySelector("[data-app-update-status]")?.textContent).toBe("正在下载 100%");
			expect(root.querySelector("[data-app-update-auto-check]")).toBe(autoCheckAction);

			harness.finishDownload();
			await flushMicrotasks();
			expect(harness.service.getSnapshot().status).toBe("ready");
			expect(main.scrollTop).toBe(320);
			const installAction = root.querySelector<HTMLButtonElement>("[data-app-update-install]")!;
			expect(installAction.textContent).toBe("重启更新");
			installAction.click();
			await flushMicrotasks();
			expect(harness.install).toHaveBeenCalledOnce();
			expect(main.scrollTop).toBe(320);

			autoCheckAction.click();
			expect(harness.service.getSnapshot().autoCheckEnabled).toBe(false);
			expect(root.querySelector("[data-app-update-auto-check]")).toBe(autoCheckAction);
			expect(autoCheckAction.getAttribute("aria-checked")).toBe("false");
			expect(autoCheckAction.textContent).toBe("已关闭");

			cleanup();
		});

		it("retries a deferred install without checking or downloading again", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=advanced");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const harness = createUpdateHarness();
			harness.install.mockRejectedValueOnce(JSON.stringify({
				code: "update-busy",
				message: "Chat is still running",
				retryable: true,
			}));
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
				appUpdateService: harness.service,
			});

			root.querySelector<HTMLButtonElement>("[data-app-update-check]")!.click();
			harness.resolveCheck({ version: "0.2.2" });
			await flushMicrotasks();
			root.querySelector<HTMLButtonElement>("[data-app-update-download]")!.click();
			harness.finishDownload();
			await flushMicrotasks();
			root.querySelector<HTMLButtonElement>("[data-app-update-install]")!.click();
			await flushMicrotasks();

			expect(root.querySelector("[data-app-update-status]")?.textContent).toBe("有任务正在运行，安装已暂缓");
			const retry = root.querySelector<HTMLButtonElement>("[data-app-update-install]")!;
			expect(retry.textContent).toBe("重试安装");
			retry.click();
			await flushMicrotasks();

			expect(harness.service.getSnapshot()).toMatchObject({ status: "installing", error: undefined });
			expect(harness.install).toHaveBeenCalledTimes(2);
			expect(harness.check).toHaveBeenCalledOnce();
			expect(harness.download).toHaveBeenCalledOnce();
			cleanup();
		});

		it("leaves other sections untouched and applies the latest state when advanced opens", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=traits");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const harness = createUpdateHarness();

			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
				appUpdateService: harness.service,
			});

			const main = root.querySelector<HTMLElement>("[data-console-main-scroll]")!;
			const workspaceMarkup = root.querySelector("[data-console-workspace]")?.innerHTML;

			void harness.service.checkForUpdates({ force: true });
			await flushMicrotasks();
			expect(harness.service.getSnapshot().status).toBe("checking");
			harness.resolveCheck({ version: "0.2.2" });
			await flushMicrotasks();
			expect(root.querySelector("[data-console-workspace]")?.innerHTML).toBe(workspaceMarkup);
			expect(root.querySelector("[data-console-main-scroll]")).toBe(main);

			root.querySelector<HTMLElement>('[data-console-nav="advanced"]')!.click();
			expect(
				root.querySelector("[data-app-update-workspace] [data-app-update-status]")?.textContent,
			).toBe("可更新至 0.2.2");
			expect(root.querySelector("[data-app-update-download]")).not.toBeNull();

			cleanup();
		});
	});

	describe("first meeting replay", () => {
		async function mountReplayConsole(failingCommand?: string) {
			const root = document.createElement("div");
			const storage = createStorageStub();
			const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
			const presence = {
				activePresence: "desktop",
				visibilityReason: "visible",
				mainWindowVisible: true,
				chatWindowOpen: false,
			};
			type ReceiveResult = (event: { payload: { requestId: string; started: boolean } }) => void;
			let receiveResult: ReceiveResult;
			vi.stubGlobal("__TAURI_INTERNALS__", {
				invoke: tauriInvokeMock,
				metadata: { currentWindow: { label: "pet-console" } },
				transformCallback(callback: ReceiveResult) {
					receiveResult = callback;
					return 1;
				},
			});
			vi.stubGlobal("__TAURI_EVENT_PLUGIN_INTERNALS__", { unregisterListener: vi.fn() });
			tauriInvokeMock.mockImplementation(async (command: string) => {
				if (command === failingCommand) throw new Error("IPC failed");
				if (command === "read_pet_presence_snapshot") return presence;
				if (command === "plugin:event|listen") return 1;
				return undefined;
			});
			const requests = () => tauriInvokeMock.mock.calls.filter(([command]) => command === "plugin:event|emit_to");
			const closeRequests = () => tauriInvokeMock.mock.calls.filter(([command]) => command === "plugin:window|close");
			const reply = (started: boolean) => {
				const sent = requests();
				const { requestId } = sent[sent.length - 1][1].payload;
				receiveResult({ payload: { requestId, started } });
			};
			const replay = root.querySelector<HTMLButtonElement>("[data-first-meeting-replay]")!;
			return { cleanup, presence, replay, requests, closeRequests, reply };
		}

		it("keeps the console open while the desktop pet is hidden or chatting", async () => {
			const { cleanup, presence, replay, requests, closeRequests } = await mountReplayConsole();
			presence.mainWindowVisible = false;
			replay.click();
			await vi.waitFor(() => {
				expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ message: "请先显示桌面上的小 Z。" }));
			});
			presence.mainWindowVisible = true;
			presence.chatWindowOpen = true;
			replay.click();
			await vi.waitFor(() => {
				expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ message: "请先收起聊天窗口。" }));
			});
			expect(requests()).toHaveLength(0);
			expect(closeRequests()).toHaveLength(0);
			cleanup();
		});

		it("closes the console only after the desktop pet accepts replay", async () => {
			const { cleanup, replay, requests, closeRequests, reply } = await mountReplayConsole();
			replay.click();
			replay.click();
			await vi.waitFor(() => expect(requests()).toHaveLength(1));
			expect(requests()[0][1]).toMatchObject({
				target: { kind: "AnyLabel", label: "main" },
				event: FIRST_MEETING_REPLAY_EVENT,
				payload: { requestId: expect.any(String) },
			});
			expect(tauriInvokeMock).toHaveBeenCalledWith("plugin:event|listen", expect.objectContaining({
				target: { kind: "AnyLabel", label: "pet-console" },
				event: FIRST_MEETING_REPLAY_RESULT_EVENT,
			}), undefined);
			expect(closeRequests()).toHaveLength(0);
			reply(false);
			await vi.waitFor(() => {
				expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ message: "请等小 Z 空闲后再试。" }));
			});
			expect(closeRequests()).toHaveLength(0);

			replay.click();
			await vi.waitFor(() => expect(requests()).toHaveLength(2));
			reply(true);
			await vi.waitFor(() => expect(closeRequests()).toEqual([["plugin:window|close", { label: "pet-console" }, undefined]]));
			cleanup();
		});

		it("preserves the console and shows a retry message if the request could not be sent", async () => {
			const { cleanup, replay, closeRequests } = await mountReplayConsole("plugin:event|emit_to");
			replay.click();
			await vi.waitFor(() => expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({
				message: "无法连接桌宠，请稍后重试。",
			})));
			expect(closeRequests()).toHaveLength(0);
			expect(replay.hasAttribute("aria-busy")).toBe(false);
			cleanup();
		});

		it("tells the user how to return to the pet if closing the console fails", async () => {
			const { cleanup, replay, requests, reply } = await mountReplayConsole("plugin:window|close");
			replay.click();
			await vi.waitFor(() => expect(requests()).toHaveLength(1));
			reply(true);
			await vi.waitFor(() => expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({
				message: "请手动关闭控制台，回到桌面查看小 Z。",
			})));
			expect(replay.hasAttribute("aria-busy")).toBe(false);
			cleanup();
		});
	});

	describe("general quick reply bubble duration", () => {
		it("persists a whole-second duration within the supported range", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});

			const input = root.querySelector<HTMLInputElement>("[data-reply-bubble-duration]");
			expect(input?.value).toBe("5");
			expect(input?.min).toBe("3");
			expect(input?.max).toBe("15");
			expect(input?.step).toBe("1");

			input!.value = "11";
			input!.dispatchEvent(new Event("change", { bubbles: true }));
			await vi.waitFor(() => {
				expect(readSandboxPreferences(storage).replyBubbleDurationSeconds).toBe(11);
			});

			const currentInput = root.querySelector<HTMLInputElement>("[data-reply-bubble-duration]");
			if (currentInput) {
				currentInput.value = "16";
				currentInput.dispatchEvent(new Event("change", { bubbles: true }));
				expect(currentInput.value).toBe("11");
			}
			expect(readSandboxPreferences(storage).replyBubbleDurationSeconds).toBe(11);
			cleanup();
		});
	});

	describe("general appearance theme preference (ZP-2026-0097.4)", () => {
		function getThemePreferenceSelect(root: HTMLElement): HTMLSelectElement {
			const select = root.querySelector<HTMLSelectElement>(
				"[data-theme-preference-select]",
			);

			if (!select) {
				throw new Error("Expected the theme preference select to mount");
			}

			return select;
		}

		function getThemePreferenceTrigger(root: HTMLElement): HTMLButtonElement {
			const trigger = root.querySelector<HTMLButtonElement>(
				"[data-theme-preference-menu] [data-select-menu-trigger]",
			);

			if (!trigger) {
				throw new Error("Expected the theme preference menu trigger to mount");
			}

			return trigger;
		}

		afterEach(() => {
			delete document.documentElement.dataset.petTheme;
		});

		it("places appearance after desktop interactions with a hidden select proxy and a visible shared menu trigger", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});

			const generalWorkspace = root.querySelector<HTMLElement>(
				"[data-general-workspace]",
			);
			const groups = Array.from(
				generalWorkspace?.querySelectorAll<HTMLElement>(".pet-console-general-group") ?? [],
			);
			expect(groups[2]?.hasAttribute("data-pet-interactions")).toBe(true);
			expect(groups[3]?.hasAttribute("data-theme-preference-workspace")).toBe(true);
			expect(groups[3]?.textContent).toContain("外观与提示");
			// 外观分组只有一个原生 select，承接浅色和深色的状态代理。
			expect(groups[3]?.querySelectorAll("select")).toHaveLength(1);
			expect(root.querySelectorAll("[data-theme-preference-select]")).toHaveLength(1);

			const select = getThemePreferenceSelect(root);
			expect(select.tagName).toBe("SELECT");
			expect(select.value).toBe("light");
			expect(
				Array.from(select.options).map((option) => [option.value, option.textContent?.trim()]),
			).toEqual([
				["light", "浅色"],
				["dark", "深色"],
			]);
			// 原生 select 保留行 label 关联，但作为隐藏代理不参与可见交互与 Tab 序。
			const label = generalWorkspace?.querySelector<HTMLLabelElement>(
				`label[for="${select.id}"]`,
			);
			expect(label?.textContent).toContain("界面主题");
			expect(select.classList.contains("pet-ui-native-select-proxy")).toBe(true);
			expect(select.getAttribute("aria-hidden")).toBe("true");
			expect(select.getAttribute("tabindex")).toBe("-1");
			// 可见控件是共享紧凑菜单触发器：携带可访问名称、弹层语义与当前值。
			const menu = root.querySelector<HTMLElement>("[data-theme-preference-menu]");
			expect(menu).not.toBeNull();
			const trigger = getThemePreferenceTrigger(root);
			expect(trigger.id).toBe("pet-console-theme-preference-trigger");
			expect(trigger.getAttribute("aria-label")).toBe("界面主题: 浅色");
			expect(trigger.getAttribute("aria-haspopup")).toBe("listbox");
			expect(trigger.getAttribute("aria-expanded")).toBe("false");
			expect(trigger.textContent).toContain("浅色");
			expect(menu?.querySelectorAll("[data-select-menu-option]")).toHaveLength(2);
			expect(
				select.closest(".pet-ui-settings-row")?.textContent,
			).toContain("应用于所有窗口");
			expect(root.textContent).not.toContain("跟随系统");
			expect(document.documentElement.dataset.petTheme).toBe("light");

			cleanup();
		});

		it("reads the persisted dark preference into the proxy select, the menu trigger, and the document theme", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			await seedSandboxPreferences(storage, { ...loadPetPreferences(storage), themePreference: "dark" });
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});

			expect(getThemePreferenceSelect(root).value).toBe("dark");
			const trigger = getThemePreferenceTrigger(root);
			expect(trigger.textContent).toContain("深色");
			expect(trigger.getAttribute("aria-label")).toBe("界面主题: 深色");
			expect(document.documentElement.dataset.petTheme).toBe("dark");

			cleanup();
		});

		it("persists theme changes, follows the committed document theme, and restores trigger focus", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			document.body.append(root);

			const select = getThemePreferenceSelect(root);
			const trigger = getThemePreferenceTrigger(root);
			trigger.focus();
			select.value = "dark";
			select.dispatchEvent(new Event("change", { bubbles: true }));
			// 提交 pending 时禁用代理与可见触发器，避免并行值错序。
			expect(select.disabled).toBe(true);
			expect(trigger.disabled).toBe(true);

			await flushMicrotasks(12);

			expect(readSandboxPreferences(storage).themePreference).toBe("dark");
			expect(document.documentElement.dataset.petTheme).toBe("dark");
			const nextSelect = getThemePreferenceSelect(root);
			expect(nextSelect).toBe(select);
			expect(nextSelect.value).toBe("dark");
			expect(nextSelect.disabled).toBe(false);
			const nextTrigger = getThemePreferenceTrigger(root);
			expect(nextTrigger).toBe(trigger);
			expect(nextTrigger.disabled).toBe(false);
			expect(nextTrigger.textContent).toContain("深色");
			// 选择器保留原节点，重新启用后把键盘焦点还给可见触发器。
			expect(document.activeElement).toBe(nextTrigger);
			expect(toastControllerShowMock).not.toHaveBeenCalled();

			cleanup();
			root.remove();
		});

		it("keeps the last confirmed theme, restores the old value, and toasts when the commit fails", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			await seedSandboxPreferences(storage, { ...loadPetPreferences(storage), themePreference: "dark" });
			storage.setItem = () => {
				throw new Error("quota exceeded");
			};
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			document.body.append(root);

			const select = getThemePreferenceSelect(root);
			select.value = "light";
			select.dispatchEvent(new Event("change", { bubbles: true }));
			await flushMicrotasks(12);

			// 失败保留旧 snapshot：存储、界面与 document 主题都不乐观切换。
			expect(readSandboxPreferences(storage).themePreference).toBe("dark");
			const restoredSelect = getThemePreferenceSelect(root);
			expect(restoredSelect.value).toBe("dark");
			expect(restoredSelect.disabled).toBe(false);
			const restoredTrigger = getThemePreferenceTrigger(root);
			expect(restoredTrigger.textContent).toContain("深色");
			expect(restoredTrigger.getAttribute("aria-label")).toBe("界面主题: 深色");
			expect(restoredTrigger.disabled).toBe(false);
			expect(document.documentElement.dataset.petTheme).toBe("dark");
			expect(toastControllerShowMock).toHaveBeenCalledTimes(1);
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "保存失败",
				message: "界面主题未更改，请重试。",
			});

			cleanup();
			root.remove();
		});

		it("rejects unexpected option values without submitting them", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});

			const select = getThemePreferenceSelect(root);
			const rogueOption = document.createElement("option");
			rogueOption.value = "neon";
			rogueOption.textContent = "霓虹";
			select.append(rogueOption);
			select.value = "neon";
			select.dispatchEvent(new Event("change", { bubbles: true }));
			await flushMicrotasks(12);

			expect(select.value).toBe("light");
			expect(readSandboxPreferences(storage).themePreference).toBe("light");
			expect(document.documentElement.dataset.petTheme).toBe("light");
			// 非法值回退后可见触发器同步回当前主题，不残留非法选项文案。
			expect(getThemePreferenceTrigger(root).textContent).toContain("浅色");
			expect(getThemePreferenceTrigger(root).textContent).not.toContain("霓虹");
			expect(toastControllerShowMock).not.toHaveBeenCalled();

			cleanup();
		});

		it("stays on the new section when navigation interrupts a pending theme submit", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});

			const select = getThemePreferenceSelect(root);
			select.value = "dark";
			select.dispatchEvent(new Event("change", { bubbles: true }));
			// repo 提交在回调 resolve 前已确认，但 UI 侧 outcome 仍 pending。
			expect(select.disabled).toBe(true);
			expect(getThemePreferenceTrigger(root).disabled).toBe(true);
			expect(readSandboxPreferences(storage).themePreference).toBe("dark");

			root.querySelector<HTMLElement>('[data-console-nav="gallery"]')!.click();
			const galleryWorkspace = root.querySelector<HTMLElement>(
				'[data-console-workspace="gallery"]',
			);
			expect(galleryWorkspace).not.toBeNull();

			await flushMicrotasks(12);

			// 过期回调不重绘、不抢新页焦点、不弹反馈；页面留在导航后的 section。
			expect(
				root.querySelector('[data-console-workspace="gallery"]'),
			).toBe(galleryWorkspace);
			expect(root.querySelector("[data-theme-preference-select]")).toBeNull();
			expect(toastControllerShowMock).not.toHaveBeenCalled();
			expect(document.documentElement.dataset.petTheme).toBe("dark");

			cleanup();
		});

		it("has no DOM or focus side effects after the console unmounts mid-submit", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			document.body.append(root);

			const select = getThemePreferenceSelect(root);
			select.value = "dark";
			select.dispatchEvent(new Event("change", { bubbles: true }));
			expect(select.disabled).toBe(true);

			const outsideFocusTarget = document.createElement("button");
			document.body.append(outsideFocusTarget);
			outsideFocusTarget.focus();
			cleanup();
			root.remove();

			await flushMicrotasks(12);

			// 卸载后的过期回调不重绘 markup、不抢焦点、不弹反馈。
			expect(root.querySelector("[data-theme-preference-select]")).toBe(select);
			expect(document.activeElement).toBe(outsideFocusTarget);
			expect(toastControllerShowMock).not.toHaveBeenCalled();
			expect(readSandboxPreferences(storage).themePreference).toBe("dark");

			outsideFocusTarget.remove();
		});

		it("does not reclaim focus the user moved to another control while pending", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			document.body.append(root);

			const select = getThemePreferenceSelect(root);
			select.value = "dark";
			select.dispatchEvent(new Event("change", { bubbles: true }));
			const otherControl =
				root.querySelector<HTMLInputElement>("[data-reply-bubble-duration]");
			if (!otherControl) {
				throw new Error("Expected the reply bubble duration input to mount");
			}
			otherControl.focus();

			await flushMicrotasks(12);

			const nextSelect = getThemePreferenceSelect(root);
			expect(nextSelect).toBe(select);
			expect(nextSelect.value).toBe("dark");
			expect(readSandboxPreferences(storage).themePreference).toBe("dark");
			// 就地同步选择值，不重建页面，也不丢失用户移动后的焦点。
			expect(document.activeElement).toBe(otherControl);

			cleanup();
			root.remove();
		});

		it("opens the shared menu from the visible trigger and applies dark on option click", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			document.body.append(root);

			const select = getThemePreferenceSelect(root);
			const menu = root.querySelector<HTMLElement>("[data-theme-preference-menu]");
			const list = menu?.querySelector<HTMLElement>("[role=listbox]");
			const trigger = getThemePreferenceTrigger(root);
			expect(list?.hidden).toBe(true);

			trigger.click();
			expect(trigger.getAttribute("aria-expanded")).toBe("true");
			expect(list?.hidden).toBe(false);
			// 打开时焦点落在当前选中项（浅色）上。
			expect(document.activeElement).toBe(
				menu?.querySelector('[data-select-menu-option][aria-selected="true"]'),
			);

			const darkOption = menu?.querySelector<HTMLButtonElement>(
				'[data-select-menu-option][data-select-menu-value="dark"]',
			);
			expect(darkOption).not.toBeNull();
			darkOption!.click();
			// 选项点击驱动隐藏代理派发 change，保存链路不变；提交期间触发器同步禁用。
			expect(select.value).toBe("dark");
			expect(select.disabled).toBe(true);
			expect(trigger.disabled).toBe(true);
			expect(list?.hidden).toBe(true);

			await flushMicrotasks(12);

			expect(readSandboxPreferences(storage).themePreference).toBe("dark");
			expect(document.documentElement.dataset.petTheme).toBe("dark");
			expect(trigger.disabled).toBe(false);
			expect(trigger.textContent).toContain("深色");
			expect(document.activeElement).toBe(trigger);
			expect(toastControllerShowMock).not.toHaveBeenCalled();

			cleanup();
			root.remove();
		});

		it("closes the menu on Escape and restores focus to the trigger without changing the theme", async () => {
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
			const root = document.createElement("div");
			const storage = createStorageStub();
			vi.stubGlobal("localStorage", storage);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			document.body.append(root);

			const select = getThemePreferenceSelect(root);
			const menu = root.querySelector<HTMLElement>("[data-theme-preference-menu]");
			const list = menu?.querySelector<HTMLElement>("[role=listbox]");
			const trigger = getThemePreferenceTrigger(root);

			trigger.click();
			expect(list?.hidden).toBe(false);
			const selectedOption = menu?.querySelector<HTMLElement>(
				'[data-select-menu-option][aria-selected="true"]',
			);
			expect(document.activeElement).toBe(selectedOption);

			selectedOption?.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
			);

			expect(list?.hidden).toBe(true);
			expect(trigger.getAttribute("aria-expanded")).toBe("false");
			expect(document.activeElement).toBe(trigger);
			expect(select.value).toBe("light");
			expect(readSandboxPreferences(storage).themePreference).toBe("light");
			expect(document.documentElement.dataset.petTheme).toBe("light");
			expect(toastControllerShowMock).not.toHaveBeenCalled();

			cleanup();
			root.remove();
		});
	});

	it.each([
		{ platform: "MacIntel", userAgent: "", keys: ["⌘", "⌥", "P"], label: "Command + Option + P", quickKeys: ["⌘", "⇧", "Space"], quickLabel: "Command + Shift + Space" },
		{ platform: "", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", keys: ["⌘", "⌥", "P"], label: "Command + Option + P", quickKeys: ["⌘", "⇧", "Space"], quickLabel: "Command + Shift + Space" },
		{ platform: "Win32", userAgent: "", keys: ["Ctrl", "Alt", "P"], label: "Ctrl + Alt + P", quickKeys: ["Ctrl", "Alt", "Space"], quickLabel: "Ctrl + Alt + Space" },
		{ platform: "", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86", keys: ["Ctrl", "Alt", "P"], label: "Ctrl + Alt + P", quickKeys: ["Ctrl", "Alt", "Space"], quickLabel: "Ctrl + Alt + Space" },
		{ platform: "Linux x86_64", userAgent: "", keys: ["Ctrl", "Alt", "P"], label: "Ctrl + Alt + P", quickKeys: ["Ctrl", "Shift", "Space"], quickLabel: "Ctrl + Shift + Space" },
	])("shows only the local shortcut for $platform / $userAgent", async ({ platform, userAgent, keys, label, quickKeys, quickLabel }) => {
		vi.stubGlobal("navigator", { platform, userAgent });
		window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=general");
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const shortcut = root.querySelector("[data-shortcut-row='togglePet'] [data-shortcut-keys]");
		expect(shortcut?.getAttribute("aria-label")).toBe(label);
		expect(Array.from(shortcut?.querySelectorAll("kbd") ?? [], (key) => key.textContent)).toEqual(keys);

		const quickInput = root.querySelector("[data-shortcut-row='quickInput'] [data-shortcut-keys]");
		expect(quickInput?.getAttribute("aria-label")).toBe(quickLabel);
		expect(Array.from(quickInput?.querySelectorAll("kbd") ?? [], (key) => key.textContent)).toEqual(quickKeys);
		cleanup();
	});

	describe("general shortcut recording", () => {
		async function mountShortcutPreview(storage = createStorageStub()) {
			const root = document.createElement("div");
			vi.stubGlobal("navigator", { platform: "Win32", userAgent: "" });
			vi.stubGlobal("localStorage", storage);
			document.body.append(root);
			const unmount = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			const row = root.querySelector<HTMLElement>('[data-shortcut-row="quickInput"]')!;
			return {
				storage,
				record: row.querySelector<HTMLButtonElement>("[data-shortcut-record]")!,
				reset: row.querySelector<HTMLButtonElement>("[data-shortcut-reset]")!,
				keys: row.querySelector<HTMLElement>("[data-shortcut-keys]")!,
				status: row.querySelector<HTMLElement>("[data-shortcut-status]")!,
				cleanup() {
					unmount();
					root.remove();
				},
			};
		}

		function press(button: HTMLButtonElement, key: string, options: KeyboardEventInit = {}) {
			button.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
		}

		it("records a combination, returns focus, and restores the platform default", async () => {
			const preview = await mountShortcutPreview();
			try {
				preview.record.click();
				expect(document.activeElement).toBe(preview.record);
				press(preview.record, "i", { code: "KeyI", ctrlKey: true, altKey: true });
				await vi.waitFor(() => {
					expect(preview.keys.getAttribute("aria-label")).toBe("Ctrl + Alt + I");
					expect(document.activeElement).toBe(preview.record);
				});
				expect(readSandboxPreferences(preview.storage).globalShortcuts).toEqual({ quickInput: "Ctrl+Alt+KeyI", togglePet: "Ctrl+Alt+P" });
				preview.reset.click();
				await vi.waitFor(() => expect(preview.keys.getAttribute("aria-label")).toBe("Ctrl + Alt + Space"));
				expect(readSandboxPreferences(preview.storage).globalShortcuts).toEqual(createDefaultGlobalShortcuts());
			} finally {
				preview.cleanup();
			}
		});

		it("cancels recording with Escape and reports a duplicate combination on its row", async () => {
			const preview = await mountShortcutPreview();
			try {
				preview.record.click();
				press(preview.record, "Escape");
				expect(preview.record.hasAttribute("aria-pressed")).toBe(false);
				expect(preview.status.textContent).toBe("");
				preview.record.click();
				press(preview.record, "p", { code: "KeyP", ctrlKey: true, altKey: true });
				expect(preview.status.textContent).toContain("另一项快捷键");
				expect(preview.keys.getAttribute("aria-label")).toBe("Ctrl + Alt + Space");
				expect(readSandboxPreferences(preview.storage).globalShortcuts).toEqual(createDefaultGlobalShortcuts());
			} finally {
				preview.cleanup();
			}
		});

		it("keeps the previous keycaps and stored combination when saving fails", async () => {
			const preview = await mountShortcutPreview();
			try {
				preview.storage.setItem = () => { throw new Error("quota exceeded"); };
				preview.record.click();
				press(preview.record, "i", { code: "KeyI", ctrlKey: true, altKey: true });
				await vi.waitFor(() => expect(preview.status.textContent).toContain("保存失败"));
				expect(preview.keys.getAttribute("aria-label")).toBe("Ctrl + Alt + Space");
				expect(readSandboxPreferences(preview.storage).globalShortcuts).toEqual(createDefaultGlobalShortcuts());
				expect(preview.record.disabled).toBe(false);
			} finally {
				preview.cleanup();
			}
		});
	});

	it("honors the requested console section from the url", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=gallery",
		);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="gallery"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="gallery"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it("keeps the legacy action editor route as an internal blueprint child page", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=action-editor",
		);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="blueprint"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-workspace="action-editor"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="action-editor"]')).not.toBeNull();
		expect(root.querySelector<HTMLButtonElement>('[data-console-workspace-header] [data-console-target="blueprint"]')?.getAttribute("aria-label")).toBe("返回交互蓝图");
		expect(root.querySelector("[data-action-editor-advanced-strip]")).not.toBeNull();
		expect(root.querySelector("[data-action-editor-create-group-open]")).toBeNull();
		expect(root.querySelector('[data-console-nav="assets"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="action-editor"]')).toBeNull();
		expect(root.querySelector('[data-console-nav="action-create"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="assets"]')).toBeNull();
		expect(root.querySelector("[data-action-editor-advanced-open]")).toBeNull();
	});

	it("returns a cleanup function that unregisters the storage listener", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const addEventListenerSpy = vi.spyOn(window, "addEventListener");
		const removeEventListenerSpy = vi.spyOn(window, "removeEventListener");

		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(typeof cleanup).toBe("function");

		cleanup?.();

		const storageListener = addEventListenerSpy.mock.calls.find(
			([type]) => type === "storage",
		)?.[1];
		expect(storageListener).toBeTypeOf("function");
		expect(removeEventListenerSpy).toHaveBeenCalledWith(
			"storage",
			storageListener,
		);
		expect(toastControllerDestroyMock).toHaveBeenCalledTimes(1);
	});

	it("cleans up divider drag listeners when switching sections", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const removeEventListenerSpy = vi.spyOn(window, "removeEventListener");

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openDividerPanel(root);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!dividerHandle) {
			throw new Error("Expected divider handle to mount");
		}

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientY: 20,
			}),
		);
		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const removedListenerTypes = removeEventListenerSpy.mock.calls.map(
			([type]) => type,
		);
		expect(removedListenerTypes).toContain("mousemove");
		expect(removedListenerTypes).toContain("mouseup");
	});

	it("honors the requested pet-suite section from the url", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=suite",
		);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="suite"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="suite"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	describe("AI persistence bootstrap consistency (ZP-2026-0084)", () => {
		function createDeferredCanonicalStores() {
			let resolveSettings!: (value: ReturnType<typeof createMemoryAiSettingsStore>) => void;
			let resolveCredentials!: (value: ReturnType<typeof createMemoryAiCredentialStore>) => void;
			let rejectSettings!: (reason?: unknown) => void;
			const settings = new Promise<ReturnType<typeof createMemoryAiSettingsStore>>((resolve, reject) => {
				resolveSettings = resolve;
				rejectSettings = reject;
			});
			const credentials = new Promise<ReturnType<typeof createMemoryAiCredentialStore>>((resolve) => {
				resolveCredentials = resolve;
			});
			return {
				promise: { settings, credentials },
				resolveSettings,
				resolveCredentials,
				rejectSettings,
			};
		}

		async function mountDegradedConsole(createCanonicalStores: () => { settings: Promise<AiSettingsStore>; credentials: Promise<AiCredentialStore> }, firstRunSetup = false) {
			vi.stubGlobal("localStorage", createStorageStub());
			const handle = bootstrapAiPersistence({
				isTauri: () => true,
				createCanonicalStores,
				timeoutMs: 60_000,
			});
			await handle.whenSettled();
			expect(handle.getOutcome()).toMatchObject({ status: "degraded" });

			const root = document.createElement("div");
			window.history.replaceState({}, "", `http://localhost:3000/?view=console&section=ai${firstRunSetup ? "&aiSetup=first-run" : ""}`);
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				aiPersistenceBootstrap: handle,
			});
			return { handle, root, cleanup };
		}

		it("renders a read-only AI failure surface instead of silently falling back", async () => {
			const stores = createDeferredCanonicalStores();
			stores.rejectSettings(new Error("canonical read failed"));
			const { root, cleanup } = await mountDegradedConsole(() => stores.promise);

			const failureSurface = root.querySelector("[data-ai-persistence-failure]");
			expect(failureSurface).not.toBeNull();
			expect(failureSurface?.getAttribute("data-ai-persistence-failure-reason")).toBe("load-failed");
			// 降级状态下没有配置列表、表单入口或隐式 memory store 的“正常空面板”。
			expect(root.querySelector("[data-ai-configuration-list]")).toBeNull();
			expect(root.querySelector('[data-ai-settings-form-open="create"]')).toBeNull();

			cleanup();
		});

		it("keeps AI settings actions mounted when the production bootstrap is ready", async () => {
			vi.stubGlobal("localStorage", createStorageStub());
			const settingsStore = createMemoryAiSettingsStore();
			const credentialStore = createMemoryAiCredentialStore();
			const handle = bootstrapAiPersistence({
				isTauri: () => true,
				createCanonicalStores: () => ({
					settings: Promise.resolve(settingsStore),
					credentials: Promise.resolve(credentialStore),
				}),
			});
			await expect(handle.whenSettled()).resolves.toMatchObject({ status: "ready" });

			const root = document.createElement("div");
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=ai");
			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				aiPersistenceBootstrap: handle,
			});

			const openButton = root.querySelector<HTMLButtonElement>(
				'[data-ai-settings-form-open="create"]',
			);
			expect(openButton).not.toBeNull();
			openButton?.click();
			expect(root.querySelector("[data-ai-service-preset-chooser]")).not.toBeNull();

			cleanup();
		});

		it("recovers the full AI panel when the retry succeeds", async () => {
			const failing = createDeferredCanonicalStores();
			failing.rejectSettings(new Error("canonical read failed"));
			const createCanonicalStores = vi.fn(() => failing.promise);
			const { root, cleanup } = await mountDegradedConsole(createCanonicalStores);
			expect(root.querySelector("[data-ai-persistence-failure]")).not.toBeNull();

			const retry = root.querySelector<HTMLButtonElement>("[data-ai-persistence-retry]")!;
			const retrying = createDeferredCanonicalStores();
			createCanonicalStores.mockReturnValue(retrying.promise);
			document.body.append(root);
			retry.focus();
			retry.click();
			expect(retry.getAttribute("aria-busy")).toBe("true");
			expect(retry.getAttribute("aria-disabled")).toBe("true");
			expect(document.activeElement).toBe(retry);
			expect(root.querySelector('[data-ai-persistence-retry-status][role="status"]')?.textContent).toContain("正在重新加载");
			retry.click();
			expect(createCanonicalStores).toHaveBeenCalledTimes(2);

			retrying.rejectSettings(new Error("canonical read still failed"));
			await flushMicrotasks(10);
			expect(retry.getAttribute("aria-busy")).toBe("false");
			expect(retry.getAttribute("aria-disabled")).toBe("false");
			expect(root.querySelector("[data-ai-persistence-retry-status]")?.textContent).toContain("重试后仍无法读取");

			const settingsStore = createMemoryAiSettingsStore({
				providerId: "openai-compatible",
				serviceName: "Recovered endpoint",
				modelId: "recovered-model",
				baseURL: "http://localhost:11434/v1",
			});
			settingsStore.saveConfiguration({
				providerId: "openai-compatible",
				serviceName: "Recovered endpoint",
				modelId: "recovered-model",
				baseURL: "http://localhost:11434/v1",
			});
			createCanonicalStores.mockReturnValue({
				settings: Promise.resolve(settingsStore),
				credentials: Promise.resolve(createMemoryAiCredentialStore()),
			});

			retry.click();
			await flushMicrotasks(10);

			expect(root.querySelector("[data-ai-persistence-failure]")).toBeNull();
			expect(root.querySelector("[data-ai-model-list]")).not.toBeNull();
			expect(root.querySelector("[data-ai-model-list]")?.textContent).toContain(
				"Recovered endpoint",
			);
			expect(document.activeElement).toBe(root.querySelector("[data-ai-add-model]"));

			cleanup();
			root.remove();
		});

		it("waits for persistence recovery before opening the requested model setup", async () => {
			const failing = createDeferredCanonicalStores();
			failing.rejectSettings(new Error("canonical read failed"));
			const createCanonicalStores = vi.fn(() => failing.promise);
			const { root, cleanup } = await mountDegradedConsole(createCanonicalStores, true);
			expect(root.querySelector("[data-ai-persistence-failure]")).not.toBeNull();
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
			const settings = createMemoryAiSettingsStore();
			settings.saveConfiguration({ providerId: "openai", modelId: "stale", models: [] });
			createCanonicalStores.mockReturnValue({
				settings: Promise.resolve(settings),
				credentials: Promise.resolve(createMemoryAiCredentialStore()),
			});
			root.querySelector<HTMLButtonElement>("[data-ai-persistence-retry]")?.click();
			await flushMicrotasks(10);
			expect(root.querySelector("[data-ai-persistence-failure]")).toBeNull();
			expect(root.querySelector("[data-ai-service-preset-chooser]")).not.toBeNull();
			expect(root.querySelector("[data-ai-first-run-setup]")).toBeNull();
			cleanup();
		});

		it("keeps AI settings read-only when no store, storage, or bootstrap is provided", async () => {
			vi.stubGlobal("localStorage", createStorageStub());
			const root = document.createElement("div");
			window.history.replaceState({}, "", "http://localhost:3000/?view=console&section=ai");

			const cleanup = await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
			});

			// 无隐式 memory fallback：缺注入时 AI 面板只读降级，控制台其余部分正常。
			expect(root.querySelector("[data-ai-persistence-failure]")).not.toBeNull();
			expect(root.querySelector("[data-ai-configuration-list]")).toBeNull();
			expect(root.querySelector('[data-console-nav="traits"]')).not.toBeNull();

			cleanup();
		});
	});

});
