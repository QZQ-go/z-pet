import { describe, expect, it } from "vitest";
import * as legacyEntry from "./pet-action-workflow-preview";
import * as featureOwner from "../action-authoring/pet-action-workflow-preview";

describe("playground preview compatibility entry", () => {
	it("re-exports the action-authoring preview API", () => {
		expect(legacyEntry.createActionWorkflowPreviewData).toBe(featureOwner.createActionWorkflowPreviewData);
		expect(legacyEntry.mountActionWorkflowPreview).toBe(featureOwner.mountActionWorkflowPreview);
	});
});
