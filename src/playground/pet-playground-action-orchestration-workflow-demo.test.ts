import { describe, expect, it } from "vitest";
import * as legacyEntry from "./pet-playground-action-orchestration-workflow-demo";
import * as featureOwner from "../action-authoring/action-workflow-workspace";
import { getPetPlaygroundDemoById } from "./pet-playground-registry";

describe("playground action workflow compatibility entry", () => {
	it("routes the standalone demo through the shared action-authoring owner", () => {
		expect(legacyEntry.renderActionWorkflowWorkspace)
			.toBe(featureOwner.renderActionWorkflowWorkspace);
		expect(legacyEntry.mountActionWorkflowWorkspace)
			.toBe(featureOwner.mountActionWorkflowWorkspace);
		expect(getPetPlaygroundDemoById("action-orchestration-workflow")).toBe(
			legacyEntry.petPlaygroundActionOrchestrationWorkflowDemo,
		);
	});
});
