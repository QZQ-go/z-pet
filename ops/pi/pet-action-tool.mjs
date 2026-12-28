export const PET_ACTION_TOOL_NAME = "suggest_pet_action";
export const PET_ACTION_CAPABILITY = "Pet feedback capability for this request: suggest_pet_action may suggest one allowlisted visible pet action, including a neutral free-activity request that the host resolves through the active suite. It cannot directly control the pet, inspect suites, access files, or run work. Call it at most once, then give a final textual response. Do not claim it ran unless the host result is accepted.";
const PET_ACTION_TOKENS = new Set(["feedback-head-pat", "feedback-shy", "free-activity", "expression", "expression-singing", "expression-crying", "expression-angry", "expression-happy", "expression-sleepy", "expression-smug", "expression-confused"]);
const PET_EMOTIONS = new Set(["happy", "sad", "shy", "confused", "sleepy", "neutral"]);
const PET_INTENSITIES = new Set(["low", "medium", "high"]);
const PET_INTERRUPT_POLICIES = new Set(["never", "if-idle", "if-lower-priority"]);

export function validatePetActionArguments(value) {
  const keys = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
  const allowed = new Set(["actionToken", "emotion", "intensity", "durationHintMs", "interruptPolicy", "fallbackEmotion", "confidence"]);
  if (!value || typeof value !== "object" || Array.isArray(value)
    || keys.some((key) => !allowed.has(key)) || !PET_ACTION_TOKENS.has(value.actionToken)
    || (value.emotion !== undefined && !PET_EMOTIONS.has(value.emotion))
    || (value.intensity !== undefined && !PET_INTENSITIES.has(value.intensity))
    || (value.durationHintMs !== undefined && (!Number.isInteger(value.durationHintMs) || value.durationHintMs < 250 || value.durationHintMs > 10000))
    || (value.interruptPolicy !== undefined && !PET_INTERRUPT_POLICIES.has(value.interruptPolicy))
    || (value.fallbackEmotion !== undefined && !PET_EMOTIONS.has(value.fallbackEmotion))
    || (value.confidence !== undefined && (typeof value.confidence !== "number" || !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1))) {
    throw new Error("invalid-pet-action");
  }
  return value;
}

export function validatePetActionResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== 2 || typeof value.ok !== "boolean"
    || (value.ok ? value.code !== "accepted" : value.code !== "rejected")) {
    throw new Error("invalid-pet-action-result");
  }
  return value;
}

export function petActionTool(execute) {
  return {
    name: PET_ACTION_TOOL_NAME, label: "Suggest pet action", executionMode: "sequential", replay: "never",
    description: "Suggest one allowlisted visible pet reaction or a neutral free-activity request resolved by the active suite. This does not execute external work.",
    parameters: {
      type: "object",
      properties: {
        actionToken: { type: "string", enum: [...PET_ACTION_TOKENS] },
        emotion: { type: "string", enum: [...PET_EMOTIONS] },
        intensity: { type: "string", enum: [...PET_INTENSITIES] },
        durationHintMs: { type: "integer", minimum: 250, maximum: 10000 },
        interruptPolicy: { type: "string", enum: [...PET_INTERRUPT_POLICIES] },
        fallbackEmotion: { type: "string", enum: [...PET_EMOTIONS] },
        confidence: { type: "number", minimum: 0, maximum: 1 },
      },
      required: ["actionToken"], additionalProperties: false,
    },
    prepareArguments: validatePetActionArguments,
    execute,
  };
}
