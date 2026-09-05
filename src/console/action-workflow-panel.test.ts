// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from "../state/pet-system-suite-template";
import { DEFAULT_PET_TRIGGER_BINDINGS } from "../state/pet-trigger-bindings";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import { resolveSuiteAppearanceSources } from "../suite/pet-suite-asset-resolver";
import {
	createActionWorkflowConsoleViewModel,
	mountActionWorkflowPanelInteractions,
	renderActionWorkflowPanel,
} from "./action-workflow-panel";

function createPanelOptions() {
	const suite = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
	return {
		suite,
		options: {
			suiteName: suite.name,
			appearanceSources: resolveSuiteAppearanceSources(suite),
			actionEditorActionGroupSettings: suite.actionEditorActionGroupSettings,
			createdActionGroups: [],
			removedActionEditorActionGroupIds: [],
			triggerBindings: suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS,
		},
	};
}

function mountPanel() {
	const { options } = createPanelOptions();
	const viewModel = createActionWorkflowConsoleViewModel(options);
	const root = document.createElement("div");
	root.innerHTML = renderActionWorkflowPanel(options);
	document.body.replaceChildren(root);
	const cleanup = mountActionWorkflowPanelInteractions({
		root,
		createViewModel: () => viewModel,
		idleImageSrc: options.appearanceSources.idle ?? null,
	});
	return { root, viewModel, cleanup };
}

afterEach(() => {
	document.body.replaceChildren();
});

describe("action-workflow-panel", () => {
	it("projects the active suite into tabs, a canvas and an inspector", () => {
		const { suite, options } = createPanelOptions();
		const model = createDesktopPetActionEditorModel({
			appearanceSources: resolveSuiteAppearanceSources(suite),
			actionGroupSettings: suite.actionEditorActionGroupSettings,
		});
		const viewModel = createActionWorkflowConsoleViewModel(options);

		document.body.innerHTML = renderActionWorkflowPanel(options);

		expect(model.actionGroups.length).toBeGreaterThan(0);
		expect(document.querySelector("[data-action-workflow-console-root]")).not.toBeNull();

		const tabs = Array.from(
			document.querySelectorAll<HTMLElement>("[data-action-workflow-console-tab]"),
		);
		expect(tabs.length).toBe(viewModel.stateGroups.length);
		expect(
			tabs.filter((tab) => tab.getAttribute("aria-pressed") === "true"),
		).toHaveLength(1);

		expect(document.querySelectorAll("[data-action-workflow-console-canvas]").length).toBe(1);
		expect(document.querySelectorAll("[data-action-workflow-console-canvas] svg").length).toBe(1);
		expect(document.querySelector("[data-action-workflow-console-hub]")).not.toBeNull();
		expect(document.querySelectorAll("[data-action-workflow-console-node]").length).toBeGreaterThan(0);
		expect(document.querySelector("[data-action-workflow-console-inspector]")).not.toBeNull();
		expect(document.querySelector('a[href="?view=console&section=action-editor"]')).not.toBeNull();

		// 迁移第一波的冗余结构已被移除：介绍卡、状态条、摘要列表和重复链路列表不再渲染。
		expect(document.querySelector(".pet-action-workflow-console__intro")).toBeNull();
		expect(document.querySelector("[data-action-workflow-console-groups]")).toBeNull();
		expect(document.querySelectorAll(".pet-action-workflow-console__chain").length).toBe(0);
		expect(document.querySelectorAll(".pet-action-workflow-console__summary-row").length).toBe(0);
	});

	it("switches the canvas and inspector when a state group tab is clicked", () => {
		const { root, viewModel, cleanup } = mountPanel();
		const targetGroup = viewModel.stateGroups.find((group) => group.id !== "user-feedback")!;
		const initialNodeCount = root.querySelectorAll("[data-action-workflow-console-node]").length;

		root.querySelector<HTMLElement>(`[data-action-workflow-console-tab="${targetGroup.id}"]`)?.click();

		const tab = root.querySelector<HTMLElement>(`[data-action-workflow-console-tab="${targetGroup.id}"]`);
		expect(tab?.getAttribute("aria-pressed")).toBe("true");
		expect(root.querySelectorAll("[data-action-workflow-console-node]").length).toBe(
			targetGroup.chains.length,
		);
		expect(root.querySelectorAll("[data-action-workflow-console-node]").length).not.toBe(initialNodeCount);

		const firstChain = targetGroup.chains[0];
		const inspector = root.querySelector("[data-action-workflow-console-inspector]");
		expect(inspector?.textContent).toContain(firstChain.action.name);
		expect(inspector?.textContent).toContain(firstChain.trigger.name);
		expect(inspector?.textContent).toContain(firstChain.fallback);

		cleanup();
	});

	it("selects an action node and syncs the inspector without triggering navigation", () => {
		const { root, cleanup } = mountPanel();
		const nodes = Array.from(
			root.querySelectorAll<HTMLElement>("[data-action-workflow-console-node]"),
		);
		expect(nodes.length).toBeGreaterThan(1);
		const target = nodes[1];
		const targetId = target.dataset.actionWorkflowConsoleNode ?? "";
		const targetName = target.querySelector("strong")?.textContent ?? "";

		target.click();

		const selected = root.querySelector<HTMLElement>(
			`[data-action-workflow-console-node="${targetId}"]`,
		);
		expect(selected?.getAttribute("aria-pressed")).toBe("true");
		const inspector = root.querySelector("[data-action-workflow-console-inspector]");
		expect(inspector?.querySelector("h3")?.textContent).toBe(targetName);
		expect(inspector?.textContent).toContain("触发摘要");
		expect(inspector?.textContent).toContain("动作素材");
		expect(inspector?.textContent).toContain("行为参数");

		cleanup();
	});

	it("supports manual zoom and returns to auto-fit on reset", () => {
		const { root, cleanup } = mountPanel();
		const zoomLabel = () =>
			root.querySelector<HTMLElement>("[data-action-workflow-console-zoom]")?.textContent;
		const graphTransform = () =>
			root.querySelector<HTMLElement>("[data-action-workflow-console-graph]")?.style.transform;

		expect(zoomLabel()).toBe("100%");

		root.querySelector<HTMLElement>("[data-action-workflow-console-zoom-in]")?.click();
		expect(zoomLabel()).toBe("110%");
		expect(graphTransform()).toBe("scale(1.1)");

		root.querySelector<HTMLElement>("[data-action-workflow-console-zoom-out]")?.click();
		root.querySelector<HTMLElement>("[data-action-workflow-console-zoom-out]")?.click();
		expect(zoomLabel()).toBe("90%");
		expect(graphTransform()).toBe("scale(0.9)");

		root.querySelector<HTMLElement>("[data-action-workflow-console-zoom-reset]")?.click();
		// jsdom 无法测量视口宽度，auto-fit 回落到 100%。
		expect(zoomLabel()).toBe("100%");
		expect(graphTransform()).toBe("scale(1)");

		cleanup();
	});
});
