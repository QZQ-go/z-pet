import { describe, expect, it } from "vitest";
import * as legacyEntry from "./pet-action-orchestration-workflow-view-model";
import * as featureOwner from "../action-authoring/pet-action-orchestration-workflow-view-model";

describe("playground action workflow model compatibility entry", () => {
	it("re-exports the action-authoring view model API", () => {
		expect(legacyEntry.createPetActionOrchestrationWorkflowViewModel)
			.toBe(featureOwner.createPetActionOrchestrationWorkflowViewModel);
		expect(legacyEntry.PET_ACTION_WORKFLOW_TRIGGER_OPTIONS)
			.toBe(featureOwner.PET_ACTION_WORKFLOW_TRIGGER_OPTIONS);
	});
});
