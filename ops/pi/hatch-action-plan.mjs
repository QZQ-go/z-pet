// App-owned bounded input for z-pet-tool's z-pet-action-plan v1. Prompts stay
// inside the native run folder; status snapshots never return this object.
export const HATCH_ACTION_PLAN_TRIGGER_TOKENS = [
  "pet-click.head", "pet-click.body", "context-menu.feedback", "scheduler.free-activity",
  "ai.action.expression", "ai.action.expression-singing", "ai.action.expression-crying",
  "ai.action.expression-angry", "ai.action.expression-happy", "ai.action.expression-sleepy",
  "ai.action.expression-smug", "ai.action.expression-confused", "ai.expression.happy",
  "ai.expression.shy", "ai.presence.thinking", "ai.presence.working",
];
const MAX_PLAN_MATERIALS = 128;
const SLOT_FAMILIES = {
  idle: ["idle"],
  "free-activity": ["free-activity"],
  working: ["working"],
  "user-feedback": ["feedback-head-pat", "feedback-shy", "feedback-phone-call"],
  expression: ["expression", "expression-singing", "expression-crying", "expression-angry", "expression-happy", "expression-sleepy", "expression-smug", "expression-confused"],
};
const assetId = (value) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/.test(value);
const routeId = (value) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const fail = () => { throw new Error("invalid-arguments"); };
const object = (value, keys) => {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !keys.includes(key))) fail();
  return value;
};
const text = (value, maxBytes, required = false) => {
  if (typeof value !== "string" || Buffer.byteLength(value) > maxBytes || value.includes("\0")
    || [...value].some((char) => /[\u0000-\u001f\u007f-\u009f]/u.test(char) && char !== "\n" && char !== "\t")
    || (required && !value.trim())) fail();
  return value.trim();
};

export function validateHatchActionPlan(value) {
  object(value, ["format", "version", "groups", "routes"]);
  if (value.format !== "z-pet-action-plan" || value.version !== 1
    || Buffer.byteLength(JSON.stringify(value)) > 48 * 1024
    || !Array.isArray(value.groups) || value.groups.length < 1 || value.groups.length > 64) fail();
  const groupIds = new Set();
  let materialCount = 0;
  const groups = value.groups.map((group) => {
    object(group, ["id", "display", "behavior", "visual"]);
    const groupId = text(group.id, 80, true);
    if (!assetId(groupId) || groupIds.has(groupId)) fail();
    groupIds.add(groupId);
    const display = group.display === undefined ? {} : object(group.display, ["name", "description"]);
    const behavior = object(group.behavior, ["stateGroupId", "trigger", "motion", "duration", "returnTarget"]);
    const slots = SLOT_FAMILIES[behavior.stateGroupId];
    if (!slots) fail();
    const trigger = behavior.trigger === undefined ? {} : object(behavior.trigger, ["triggerRef"]);
    const triggerRef = trigger.triggerRef === undefined ? null : trigger.triggerRef;
    if (triggerRef !== null && !HATCH_ACTION_PLAN_TRIGGER_TOKENS.includes(triggerRef)) fail();
    const motion = behavior.motion === undefined ? {} : object(behavior.motion, ["selectedAppliedActionId"]);
    const selectedAppliedActionId = motion.selectedAppliedActionId === undefined ? null : motion.selectedAppliedActionId;
    if (selectedAppliedActionId !== null && !routeId(selectedAppliedActionId)) fail();
    const duration = behavior.duration === undefined ? {} : object(behavior.duration, ["type", "durationMs"]);
    const durationMs = duration.durationMs === undefined ? 5000 : duration.durationMs;
    if ((duration.type === undefined ? "fixed" : duration.type) !== "fixed" || !Number.isSafeInteger(durationMs) || durationMs < 0 || durationMs > 300000) fail();
    const returnTarget = behavior.returnTarget === undefined ? {} : object(behavior.returnTarget, ["type"]);
    const target = returnTarget.type === undefined ? "idle" : returnTarget.type;
    if (!["idle", "previous"].includes(target)) fail();
    const visual = object(group.visual, ["slotRef", "materials"]);
    const slotRef = visual.slotRef;
    if (!slots.includes(slotRef) || !Array.isArray(visual.materials)
      || visual.materials.length < 1 || visual.materials.length > MAX_PLAN_MATERIALS) fail();
    const materialIds = new Set();
    const materials = visual.materials.map((material) => {
      object(material, ["id", "promptTitle", "prompt", "required"]);
      const materialId = text(material.id, 80, true);
      if (!assetId(materialId) || materialIds.has(materialId)) fail();
      materialIds.add(materialId);
      if (material.required !== undefined && typeof material.required !== "boolean") fail();
      return {
        id: materialId,
        promptTitle: text(material.promptTitle === undefined ? materialId : material.promptTitle, 240, true),
        prompt: text(material.prompt, 4000, true),
        required: material.required ?? true,
      };
    });
    materialCount += materials.length;
    if (materialCount > MAX_PLAN_MATERIALS || (behavior.stateGroupId === "idle" && !materials.some((material) => material.required))) fail();
    return {
      id: groupId,
      display: {
        name: text(display.name === undefined ? "" : display.name, 240),
        description: text(display.description === undefined ? "" : display.description, 2000),
      },
      behavior: { stateGroupId: behavior.stateGroupId, trigger: { triggerRef }, motion: { selectedAppliedActionId }, duration: { type: "fixed", durationMs }, returnTarget: { type: target } },
      visual: { slotRef, materials },
    };
  });
  if (groups.filter((group) => group.behavior.stateGroupId === "idle").length !== 1) fail();
  if (value.routes !== undefined && (!Array.isArray(value.routes) || value.routes.length > 32)) fail();
  const routeTokens = new Set();
  const routeIds = new Set();
  const routes = (value.routes ?? []).map((route) => {
    object(route, ["id", "trigger", "selection", "completion"]);
    const token = object(route.trigger, ["token"]).token;
    const id = route.id === undefined ? `route:${token}` : text(route.id, 128, true);
    if (!HATCH_ACTION_PLAN_TRIGGER_TOKENS.includes(token) || token === "scheduler.free-activity"
      || routeTokens.has(token) || !routeId(id) || routeIds.has(id)) fail();
    routeTokens.add(token);
    routeIds.add(id);
    const selection = object(route.selection, ["type", "actionGroupId", "actionGroupIds", "policy", "avoidImmediateRepeat"]);
    let normalizedSelection;
    if (selection.type === "single") {
      if (!groupIds.has(selection.actionGroupId) || Object.keys(selection).some((key) => !["type", "actionGroupId"].includes(key))) fail();
      normalizedSelection = { type: "single", actionGroupId: selection.actionGroupId };
    } else if (selection.type === "pool") {
      const targets = selection.actionGroupIds;
      if (!Array.isArray(targets) || !targets.length || targets.length > 64 || new Set(targets).size !== targets.length
        || targets.some((target) => !groupIds.has(target)) || selection.actionGroupId !== undefined
        || (selection.policy !== undefined && selection.policy !== "shuffle-bag")
        || (selection.avoidImmediateRepeat !== undefined && selection.avoidImmediateRepeat !== true)) fail();
      normalizedSelection = { type: "pool", actionGroupIds: [...targets], policy: "shuffle-bag", avoidImmediateRepeat: true };
    } else fail();
    const completion = route.completion === undefined ? {} : object(route.completion, ["type", "target"]);
    const completionType = completion.type === undefined ? "return" : completion.type;
    const completionTarget = completion.target === undefined ? "idle" : completion.target;
    if (completionType !== "return" || !["idle", "previous"].includes(completionTarget)) fail();
    return { id, trigger: { token }, selection: normalizedSelection, completion: { type: "return", target: completionTarget } };
  });
  return { format: "z-pet-action-plan", version: 1, groups, routes };
}

/** Cross-reference the profile only after both independent values are valid. */
export function validatePlanInteraction(profile, plan) {
  const freeIds = new Set(plan?.groups.filter((group) => group.behavior.stateGroupId === "free-activity").map((group) => group.id) ?? []);
  if (profile?.freeActivity?.some((id) => !freeIds.has(id))) fail();
  return profile;
}

const stringId = { type: "string", maxLength: 80, pattern: "^[A-Za-z0-9][A-Za-z0-9._~-]*$" };
const returnTarget = { type: "object", additionalProperties: false, properties: { type: { type: "string", enum: ["idle", "previous"] } } };
const selection = { type: "object", additionalProperties: false, properties: {
  type: { type: "string", enum: ["single", "pool"] }, actionGroupId: stringId,
  actionGroupIds: { type: "array", minItems: 1, maxItems: 64, uniqueItems: true, items: stringId },
  policy: { type: "string", enum: ["shuffle-bag"] }, avoidImmediateRepeat: { type: "boolean", enum: [true] },
}, required: ["type"] };

export const HATCH_ACTION_PLAN_SCHEMA = {
  type: "object", additionalProperties: false,
  description: `Optional reviewed z-pet-action-plan v1 (max 48 KiB and ${MAX_PLAN_MATERIALS} materials across all groups). Exactly one idle group. Each material creates one job with its explicit prompt. Omit for neutral idle only.`,
  properties: {
    format: { type: "string", enum: ["z-pet-action-plan"] }, version: { type: "integer", enum: [1] },
    groups: { type: "array", minItems: 1, maxItems: 64, items: { type: "object", additionalProperties: false, properties: {
      id: stringId,
      display: { type: "object", additionalProperties: false, properties: { name: { type: "string", maxLength: 240 }, description: { type: "string", maxLength: 2000 } } },
      behavior: { type: "object", additionalProperties: false, properties: {
        stateGroupId: { type: "string", enum: Object.keys(SLOT_FAMILIES) },
        trigger: { type: "object", additionalProperties: false, properties: { triggerRef: { type: ["string", "null"], enum: [...HATCH_ACTION_PLAN_TRIGGER_TOKENS, null] } } },
        motion: { type: "object", additionalProperties: false, properties: { selectedAppliedActionId: { type: ["string", "null"], maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$" } } },
        duration: { type: "object", additionalProperties: false, properties: { type: { type: "string", enum: ["fixed"] }, durationMs: { type: "integer", minimum: 0, maximum: 300000 } } },
        returnTarget,
      }, required: ["stateGroupId"] },
      visual: { type: "object", additionalProperties: false, properties: {
        slotRef: { type: "string", enum: Object.values(SLOT_FAMILIES).flat() },
        materials: { type: "array", minItems: 1, maxItems: MAX_PLAN_MATERIALS, items: { type: "object", additionalProperties: false, properties: {
          id: stringId, promptTitle: { type: "string", maxLength: 240 }, prompt: { type: "string", minLength: 1, maxLength: 4000, description: "Complete generation prompt, at most 4000 UTF-8 bytes." }, required: { type: "boolean" },
        }, required: ["id", "prompt"] } },
      }, required: ["slotRef", "materials"] },
    }, required: ["id", "behavior", "visual"] } },
    routes: { type: "array", maxItems: 32, items: { type: "object", additionalProperties: false, properties: {
      id: { type: "string", maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$" },
      trigger: { type: "object", additionalProperties: false, properties: { token: { type: "string", enum: HATCH_ACTION_PLAN_TRIGGER_TOKENS.filter((token) => token !== "scheduler.free-activity") } }, required: ["token"] },
      selection, completion: { type: "object", additionalProperties: false, properties: { type: { type: "string", enum: ["return"] }, target: { type: "string", enum: ["idle", "previous"] } } },
    }, required: ["trigger", "selection"] } },
  }, required: ["format", "version", "groups"],
};
