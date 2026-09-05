// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from "../state/pet-system-suite-template";
import { DEFAULT_PET_TRIGGER_BINDINGS } from "../state/pet-trigger-bindings";
import { createDesktopPetActionEditorModel } from "../suite/pet-action-editor-model";
import { resolveSuiteAppearanceSources } from "../suite/pet-suite-asset-resolver";
import { renderActionWorkflowPanel } from "./action-workflow-panel";

describe("action-workflow-panel", () => {
	it("projects the active suite into a console workflow overview", () => {
		const suite = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
		const model = createDesktopPetActionEditorModel({
			appearanceSources: resolveSuiteAppearanceSources(suite),
			actionGroupSettings: suite.actionEditorActionGroupSettings,
		});
		const markup = renderActionWorkflowPanel({
			suiteName: suite.name,
			appearanceSources: resolveSuiteAppearanceSources(suite),
			actionEditorActionGroupSettings: suite.actionEditorActionGroupSettings,
			createdActionGroups: [],
			removedActionEditorActionGroupIds: [],
			triggerBindings: suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS,
		});

		document.body.innerHTML = markup;
		expect(model.actionGroups.length).toBeGreaterThan(0);
		expect(document.querySelector("[data-action-workflow-console-root]")).not.toBeNull();
		expect(document.querySelectorAll("[data-action-workflow-console-canvas]").length).toBe(1);
		expect(document.querySelectorAll("[data-action-workflow-console-canvas] svg").length).toBe(1);
		expect(document.querySelectorAll(".pet-action-workflow-console__node").length).toBeGreaterThan(0);
		expect(document.querySelectorAll("[data-action-workflow-console-group]").length).toBeGreaterThan(0);
		expect(document.body.textContent).toContain(suite.name);
		expect(document.querySelector('a[href="?view=console&section=action-editor"]')).not.toBeNull();
	});
});
