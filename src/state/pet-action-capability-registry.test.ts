import {
  compilePetActionCapabilityRegistry,
  getPetActionCapabilityLabel,
  isPetActionCapabilityToken,
  PET_ACTION_CAPABILITY_TOKENS,
  PET_ACTION_FALLBACK_TOKENS_BY_EMOTION,
  resolvePetActionCapabilityTriggerToken,
} from "./pet-action-capability-registry";
import { describe, expect, it } from "vitest";

describe("pet action capability registry", () => {
  it("owns the stable AI action vocabulary and labels", () => {
    expect(PET_ACTION_CAPABILITY_TOKENS).toContain("expression-happy");
    expect(getPetActionCapabilityLabel("expression-happy")).toBe("开心表情");
    expect(PET_ACTION_CAPABILITY_TOKENS).toContain("free-activity");
    expect(getPetActionCapabilityLabel("free-activity")).toBe("随机自由活动");
    expect(isPetActionCapabilityToken("rest-phone")).toBe(false);
    expect(isPetActionCapabilityToken("rest-popsicle")).toBe(false);
    expect(isPetActionCapabilityToken("tauri:move-window")).toBe(false);
  });

  it("compiles action trigger aliases without widening unknown tokens", () => {
    expect(resolvePetActionCapabilityTriggerToken("expression-happy")).toBe(
      "ai.action.expression-happy",
    );
    expect(resolvePetActionCapabilityTriggerToken("free-activity")).toBe(
      "scheduler.free-activity",
    );
    expect(resolvePetActionCapabilityTriggerToken("feedback-head-pat")).toBeNull();
    expect(
      compilePetActionCapabilityRegistry([
        { token: "expression-happy", status: "available" },
        { token: "feedback-head-pat", status: "unavailable", reason: "inactive-action-group" },
        { token: "unknown", status: "available" } as never,
      ]).size,
    ).toBe(2);
  });

  it("keeps fallback order in the same registry", () => {
    expect(PET_ACTION_FALLBACK_TOKENS_BY_EMOTION.happy[0]).toBe("expression-happy");
    expect(PET_ACTION_FALLBACK_TOKENS_BY_EMOTION.sleepy).toEqual(["expression-sleepy"]);
  });
});
