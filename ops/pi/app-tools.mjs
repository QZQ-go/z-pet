// Application tools expose host-owned app operations. The native broker validates,
// authorizes and executes them; the worker only declares the contract.
export const APP_TOOL_NAMES = [
  "app.list_capabilities",
  "app.explain_workflow",
  "suite.list",
  "ai.connection.list",
  "inbox.status",
  "suite.package.select",
  "suite.package.inspect",
  "suite.package.preview_install",
  "suite.package.install",
  "suite.activate",
  "skills.list",
  "skills.set_invocation",
  "skills.set_external_discovery",
  "pet.hatch.start",
  "pet.hatch.status",
  "pet.hatch.cancel",
  "pet.hatch.prepare_install",
];
export const MAX_APP_TOOL_CALLS = 16;
export const APP_TOOL_CONTRACT_VERSION = 1;
export const MAX_APP_TOOL_RESULT_BYTES = 64 * 1024;

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;
// Skill ids carry source prefixes (`builtin/`, `import/`, `global:<eco>/`).
const SKILL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/_-]{0,191}$/;
// Hatch task ids are opaque `hatch-<hex>` tokens from the facade.
const HATCH_TASK_ID_PATTERN = /^hatch-[0-9a-f]{1,90}$/;
const HEX64_PATTERN = /^[a-f0-9]{64}$/;
const WORKFLOWS = new Set(["import-pet-package", "activate-suite"]);
// Bounded role-aware interaction profile vocabulary (ZP-2026-0083); must
// mirror the Rust broker and tools/z-pet-tool validation.
const HATCH_INTERACTION_ROUTE_CHOICES = new Set(["greet", "observe", "head-pat", "shy", "phone-call", "angry", "confused", "smug", "none"]);
const HATCH_INTERACTION_FREE_ACTIVITY_CHOICES = new Set(["rest-phone", "rest-tiptoe", "rest-popsicle", "rest-looking"]);
const HATCH_INTERACTION_FORBIDDEN_STATE_CHOICES = new Set(["shy", "star-eyes", "singing", "crying", "angry", "happy", "sleepy", "smug", "confused"]);
const HATCH_INTERACTION_ROUTE_STATE_CONFLICTS = new Map([["shy", "shy"], ["angry", "angry"], ["confused", "confused"], ["smug", "smug"]]);

const argumentFields = {
  "app.list_capabilities": new Set(),
  "app.explain_workflow": new Set(["workflow"]),
  "suite.list": new Set(),
  "ai.connection.list": new Set(),
  "inbox.status": new Set(),
  "skills.list": new Set(),
  "suite.package.select": new Set(["path"]),
  "suite.package.inspect": new Set(["requestId"]),
  "suite.package.preview_install": new Set(["requestId"]),
  "suite.package.install": new Set(["requestId", "previewFingerprint"]),
  "suite.activate": new Set(["suiteId"]),
  "skills.set_invocation": new Set(["skillId", "invocation"]),
  "skills.set_external_discovery": new Set(["enabled"]),
  "pet.hatch.start": new Set(["petName", "description", "style", "referencePath", "interactionProfile"]),
  "pet.hatch.status": new Set(["taskId"]),
  "pet.hatch.cancel": new Set(["taskId"]),
  "pet.hatch.prepare_install": new Set(["taskId"]),
};

function validateHatchInteractionProfile(value) {
  if (value === undefined || value === null) return;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("invalid-arguments");
  const keys = Object.keys(value);
  const allowed = new Set(["relationship", "upperBodyClick", "lowerBodyClick", "freeActivity", "forbiddenStates"]);
  if (keys.length === 0 || keys.some((key) => !allowed.has(key))) throw new Error("invalid-arguments");

  const forbiddenStates = value.forbiddenStates;
  if (forbiddenStates !== undefined) {
    if (!Array.isArray(forbiddenStates) || forbiddenStates.length === 0
      || new Set(forbiddenStates).size !== forbiddenStates.length
      || forbiddenStates.some((state) => typeof state !== "string" || !HATCH_INTERACTION_FORBIDDEN_STATE_CHOICES.has(state))) throw new Error("invalid-arguments");
  }
  if (value.relationship !== undefined
    && (typeof value.relationship !== "string" || Buffer.byteLength(value.relationship) > 200
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value.relationship))) throw new Error("invalid-arguments");
  for (const field of ["upperBodyClick", "lowerBodyClick"]) {
    if (value[field] === undefined) continue;
    if (typeof value[field] !== "string" || !HATCH_INTERACTION_ROUTE_CHOICES.has(value[field])) throw new Error("invalid-arguments");
    const conflictState = HATCH_INTERACTION_ROUTE_STATE_CONFLICTS.get(value[field]);
    if (conflictState !== undefined && Array.isArray(forbiddenStates) && forbiddenStates.includes(conflictState)) throw new Error("invalid-arguments");
  }
  if (value.freeActivity !== undefined) {
    if (!Array.isArray(value.freeActivity) || value.freeActivity.length === 0
      || new Set(value.freeActivity).size !== value.freeActivity.length
      || value.freeActivity.some((behavior) => typeof behavior !== "string" || !HATCH_INTERACTION_FREE_ACTIVITY_CHOICES.has(behavior))) throw new Error("invalid-arguments");
  }
}

export function validateAppToolArguments(name, value) {
  if (!APP_TOOL_NAMES.includes(name) || !value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid-arguments");
  const keys = Object.keys(value);
  if (keys.some((key) => !argumentFields[name].has(key))) throw new Error("invalid-arguments");
  if (name === "app.explain_workflow" && (!WORKFLOWS.has(value.workflow))) throw new Error("invalid-arguments");
  if (name === "suite.package.select" && value.path !== undefined
    && (typeof value.path !== "string" || !value.path.trim() || value.path.includes("\0") || Buffer.byteLength(value.path) > 4096)) throw new Error("invalid-arguments");
  if (["suite.package.inspect", "suite.package.preview_install", "suite.package.install"].includes(name)
    && (typeof value.requestId !== "string" || !ID_PATTERN.test(value.requestId))) throw new Error("invalid-arguments");
  if (name === "suite.package.install" && (typeof value.previewFingerprint !== "string" || !HEX64_PATTERN.test(value.previewFingerprint))) throw new Error("invalid-arguments");
  if (name === "suite.activate" && (typeof value.suiteId !== "string" || !ID_PATTERN.test(value.suiteId))) throw new Error("invalid-arguments");
  if (name === "skills.set_invocation"
    && (typeof value.skillId !== "string" || !SKILL_ID_PATTERN.test(value.skillId) || !["off", "explicit", "auto"].includes(value.invocation))) throw new Error("invalid-arguments");
  if (name === "skills.set_external_discovery" && typeof value.enabled !== "boolean") throw new Error("invalid-arguments");
  if (name === "pet.hatch.start") {
    if (typeof value.petName !== "string" || !value.petName.trim() || Buffer.byteLength(value.petName) > 80
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value.petName)) throw new Error("invalid-arguments");
    for (const field of ["description", "style"]) {
      if (value[field] !== undefined
        && (typeof value[field] !== "string" || Buffer.byteLength(value[field]) > (field === "description" ? 500 : 240)
          || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value[field]))) throw new Error("invalid-arguments");
    }
    if (typeof value.referencePath !== "string" || !value.referencePath.trim() || value.referencePath.includes("\0") || Buffer.byteLength(value.referencePath) > 4096) throw new Error("invalid-arguments");
    validateHatchInteractionProfile(value.interactionProfile);
  }
  if (["pet.hatch.status", "pet.hatch.cancel", "pet.hatch.prepare_install"].includes(name)
    && (typeof value.taskId !== "string" || !HATCH_TASK_ID_PATTERN.test(value.taskId))) throw new Error("invalid-arguments");
  return value;
}

function boundedString(value, maxBytes) {
  return typeof value === "string" && value.length > 0 && Buffer.byteLength(value) <= maxBytes && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);
}

function boundedArray(value, maxItems) {
  return Array.isArray(value) && value.length <= maxItems;
}

function objectWithFields(value, allowed) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === allowed.size
    && Object.keys(value).every((key) => allowed.has(key));
}

const CAPABILITY_ENTRY = new Set(["name", "available", "reason", "permissions", "sideEffects", "userChoice", "reversible"]);
const WORKFLOW_STEP = new Set(["name", "description", "userAction"]);
const SUITE_ENTRY = new Set(["suiteId", "name", "active", "source", "assetCount"]);
const CONNECTION_ENTRY = new Set(["connectionId", "name", "provider", "defaultModel", "credentialPresent", "available", "reason"]);
const INBOX_ENTRY = new Set(["requestId", "sourceKind", "payloadBytes", "ready", "status"]);
const SKILL_ENTRY = new Set(["skillId", "name", "description", "sourceKind", "diagnostic", "invocation", "hasScripts"]);
const SKILL_SOURCE_ENTRY = new Set(["sourceId", "label", "kind", "path", "enabled", "state"]);
const INTERACTION_ROUTE_ENTRY = new Set(["token", "actionGroupId"]);

function validInteractionRoutes(value) {
  return boundedArray(value, 16) && value.every((entry) => objectWithFields(entry, INTERACTION_ROUTE_ENTRY)
    && boundedString(entry.token, 32)
    && (entry.actionGroupId === null || boundedString(entry.actionGroupId, 128)));
}

function validResultPayload(name, value) {
  if (!boundedString(value.code, 64) || value.code !== "ok") return false;
  if (name === "app.list_capabilities") {
    return Number.isSafeInteger(value.toolVersion) && value.toolVersion > 0
      && boundedString(value.appVersion, 64) && boundedString(value.platform, 32)
      && boundedArray(value.capabilities, 32) && value.capabilities.every((entry) => objectWithFields(entry, CAPABILITY_ENTRY)
        && boundedString(entry.name, 64) && typeof entry.available === "boolean"
        && (entry.reason === null || boundedString(entry.reason, 64))
        && boundedString(entry.permissions, 32) && boundedString(entry.sideEffects, 32)
        && typeof entry.userChoice === "boolean" && typeof entry.reversible === "boolean");
  }
  if (name === "app.explain_workflow") {
    return WORKFLOWS.has(value.workflow) && boundedArray(value.steps, 16)
      && value.steps.every((step) => objectWithFields(step, WORKFLOW_STEP)
        && boundedString(step.name, 64) && boundedString(step.description, 500)
        && (step.userAction === null || boundedString(step.userAction, 200)));
  }
  if (name === "suite.list") {
    return boundedArray(value.suites, 128) && value.suites.every((suite) => objectWithFields(suite, SUITE_ENTRY)
      && boundedString(suite.suiteId, 160) && boundedString(suite.name, 200)
      && typeof suite.active === "boolean" && boundedString(suite.source, 32)
      && Number.isSafeInteger(suite.assetCount) && suite.assetCount >= 0);
  }
  if (name === "ai.connection.list") {
    return boundedArray(value.connections, 32) && value.connections.every((connection) => objectWithFields(connection, CONNECTION_ENTRY)
      && boundedString(connection.connectionId, 160) && boundedString(connection.name, 200)
      && boundedString(connection.provider, 64)
      && (connection.defaultModel === null || boundedString(connection.defaultModel, 256))
      && typeof connection.credentialPresent === "boolean" && typeof connection.available === "boolean"
      && (connection.reason === null || boundedString(connection.reason, 64)));
  }
  if (name === "inbox.status") {
    return boundedArray(value.requests, 16) && value.requests.every((request) => objectWithFields(request, INBOX_ENTRY)
      && boundedString(request.requestId, 160)
      && ["zpet", "zip", "directory"].includes(request.sourceKind)
      && Number.isSafeInteger(request.payloadBytes) && request.payloadBytes >= 0
      && typeof request.ready === "boolean" && boundedString(request.status, 32));
  }
  if (name === "suite.package.select") {
    return boundedString(value.requestId, 160) && ["zpet", "zip", "directory"].includes(value.sourceKind)
      && Number.isSafeInteger(value.payloadBytes) && value.payloadBytes > 0
      && HEX64_PATTERN.test(value.payloadSha256);
  }
  if (name === "suite.package.inspect") {
    return boundedString(value.requestId, 160)
      && (value.packageName === null || boundedString(value.packageName, 200))
      && boundedString(value.packageId, 160)
      && (value.author === null || boundedString(value.author, 200))
      && (value.version === null || boundedString(value.version, 64))
      && Number.isSafeInteger(value.assetCount) && value.assetCount >= 0
      && Number.isSafeInteger(value.routeCount) && value.routeCount >= 0
      && (value.personaSummary === null || boundedString(value.personaSummary, 1000))
      && (value.interactionOrigin === null || ["hatch-profile", "hatch-default"].includes(value.interactionOrigin))
      && validInteractionRoutes(value.interactionRoutes)
      && boundedArray(value.warnings, 16) && value.warnings.every((warning) => boundedString(warning, 200));
  }
  if (name === "suite.package.preview_install") {
    return boundedString(value.requestId, 160) && boundedString(value.suiteId, 160) && boundedString(value.suiteName, 200)
      && Number.isSafeInteger(value.assetCount) && value.assetCount >= 0
      && Number.isSafeInteger(value.routeCount) && value.routeCount >= 0
      && typeof value.personaImported === "boolean" && typeof value.knowledgeSkillImported === "boolean"
      && (value.interactionOrigin === null || ["hatch-profile", "hatch-default"].includes(value.interactionOrigin))
      && validInteractionRoutes(value.interactionRoutes)
      && boundedArray(value.risks, 16) && value.risks.every((risk) => boundedString(risk, 200))
      && HEX64_PATTERN.test(value.previewFingerprint);
  }
  if (name === "suite.package.install") {
    return boundedString(value.requestId, 160) && boundedString(value.suiteId, 160) && boundedString(value.suiteName, 200)
      && Number.isSafeInteger(value.assetCount) && value.assetCount >= 0;
  }
  if (name === "suite.activate") {
    return boundedString(value.suiteId, 160) && boundedString(value.previousSuiteId, 160);
  }
  if (name === "skills.list") {
    return typeof value.externalDiscovery === "boolean"
      && boundedArray(value.skills, 512) && value.skills.every((entry) => objectWithFields(entry, SKILL_ENTRY)
        && boundedString(entry.skillId, 192) && boundedString(entry.name, 96)
        && boundedString(entry.description, 1024) && boundedString(entry.sourceKind, 16)
        && boundedString(entry.diagnostic, 32) && ["off", "explicit", "auto"].includes(entry.invocation)
        && typeof entry.hasScripts === "boolean")
      && boundedArray(value.sources, 32) && value.sources.every((entry) => objectWithFields(entry, SKILL_SOURCE_ENTRY)
        && boundedString(entry.sourceId, 192) && boundedString(entry.label, 64)
        && boundedString(entry.kind, 16) && (entry.path === "" || boundedString(entry.path, 1024))
        && typeof entry.enabled === "boolean" && boundedString(entry.state, 32));
  }
  if (name === "skills.set_invocation") {
    return boundedString(value.skillId, 192) && ["off", "explicit", "auto"].includes(value.invocation);
  }
  if (name === "skills.set_external_discovery") {
    return typeof value.externalDiscovery === "boolean";
  }
  if (name === "pet.hatch.start") {
    return HATCH_TASK_ID_PATTERN.test(value.taskId)
      && boundedString(value.status, 32) && boundedString(value.phase, 64) && boundedString(value.petName, 80);
  }
  if (name === "pet.hatch.status" || name === "pet.hatch.cancel") {
    return value.task !== null && typeof value.task === "object" && !Array.isArray(value.task)
      && Object.keys(value.task).length <= 8
      && typeof value.task.taskId === "string" && HATCH_TASK_ID_PATTERN.test(value.task.taskId)
      && boundedString(value.task.status, 32) && boundedString(value.task.phase, 64)
      && (value.task.petName === undefined || boundedString(value.task.petName, 80))
      && (value.task.interaction === undefined || value.task.interaction === null
        || (typeof value.task.interaction === "object" && !Array.isArray(value.task.interaction)
          && Object.keys(value.task.interaction).length <= 7
          && ["hatch-profile", "hatch-default"].includes(value.task.interaction.origin)
          && Object.values(value.task.interaction).every((field) => typeof field === "string" || field === null
            || (Array.isArray(field) && field.length <= 20))))
      && (value.task.progress === undefined || (value.task.progress !== null && typeof value.task.progress === "object" && !Array.isArray(value.task.progress)))
      && (value.task.failure === undefined || value.task.failure === null || (typeof value.task.failure === "object" && !Array.isArray(value.task.failure)))
      && (value.task.artifact === undefined || value.task.artifact === null || (typeof value.task.artifact === "object" && !Array.isArray(value.task.artifact)));
  }
  if (name === "pet.hatch.prepare_install") {
    return boundedString(value.requestId, 160) && value.sourceKind === "zpet"
      && Number.isSafeInteger(value.payloadBytes) && value.payloadBytes > 0
      && HEX64_PATTERN.test(value.payloadSha256);
  }
  return false;
}

const successFields = {
  "app.list_capabilities": new Set(["ok", "code", "toolVersion", "appVersion", "platform", "capabilities"]),
  "app.explain_workflow": new Set(["ok", "code", "workflow", "steps"]),
  "suite.list": new Set(["ok", "code", "suites"]),
  "ai.connection.list": new Set(["ok", "code", "connections"]),
  "inbox.status": new Set(["ok", "code", "requests"]),
  "suite.package.select": new Set(["ok", "code", "requestId", "sourceKind", "payloadBytes", "payloadSha256"]),
  "suite.package.inspect": new Set(["ok", "code", "requestId", "packageName", "packageId", "author", "version", "assetCount", "routeCount", "personaSummary", "interactionOrigin", "interactionRoutes", "warnings"]),
  "suite.package.preview_install": new Set(["ok", "code", "requestId", "suiteId", "suiteName", "assetCount", "routeCount", "personaImported", "knowledgeSkillImported", "interactionOrigin", "interactionRoutes", "risks", "previewFingerprint"]),
  "suite.package.install": new Set(["ok", "code", "requestId", "suiteId", "suiteName", "assetCount"]),
  "suite.activate": new Set(["ok", "code", "suiteId", "previousSuiteId"]),
  "skills.list": new Set(["ok", "code", "externalDiscovery", "skills", "sources"]),
  "skills.set_invocation": new Set(["ok", "code", "skillId", "invocation"]),
  "skills.set_external_discovery": new Set(["ok", "code", "externalDiscovery"]),
  "pet.hatch.start": new Set(["ok", "code", "taskId", "status", "phase", "petName"]),
  "pet.hatch.status": new Set(["ok", "code", "task"]),
  "pet.hatch.cancel": new Set(["ok", "code", "task"]),
  "pet.hatch.prepare_install": new Set(["ok", "code", "requestId", "sourceKind", "payloadBytes", "payloadSha256"]),
};

export function validateAppToolResult(name, value) {
  const fields = Object.hasOwn(successFields, name) ? successFields[name] : undefined;
  if (!fields || !value || typeof value !== "object" || Array.isArray(value)
    || typeof value.ok !== "boolean"
    || !boundedString(value.code, 64) || !/^[a-z][a-z0-9-]{0,63}$/.test(value.code)
    || Buffer.byteLength(JSON.stringify(value)) > MAX_APP_TOOL_RESULT_BYTES
    || (value.recordWarning !== undefined && value.recordWarning !== "state-write-failed")) throw new Error("invalid-tool-result");
  const keys = Object.keys(value).filter((key) => key !== "recordWarning");
  if (value.ok) {
    if (keys.length !== fields.size || keys.some((key) => !fields.has(key)) || !validResultPayload(name, value)) throw new Error("invalid-tool-result");
  } else if (keys.length !== 2) throw new Error("invalid-tool-result");
  return value;
}

export const APP_CAPABILITY = `Application tools (version ${APP_TOOL_CONTRACT_VERSION}) let you operate this z-pet app through the host instead of guessing UI or writing app-private data. Discovery: app.list_capabilities reports what this instance supports and why something is unavailable; app.explain_workflow returns the steps of import-pet-package or activate-suite. State: suite.list lists installed pet suites; ai.connection.list lists configured AI connections with credential presence only (never keys); inbox.status summarizes this pet's pending package delivery requests under the workspace inbox directory. Package import: suite.package.select delivers a .zpet/.zip file or package directory into the pet inbox (the user picks a file in a host dialog, or approves a path you supply); suite.package.inspect returns a low-sensitive package summary; suite.package.preview_install produces the install plan and previewFingerprint; suite.package.install requires that fingerprint plus a separate user confirmation in the host UI and imports a NEW suite without switching the active pet. suite.activate switches the active pet and also needs its own user confirmation. Skills: skills.list reports agent skills with their per-suite invocation state (off / explicit / auto); skills.set_invocation and skills.set_external_discovery change those settings only after the user confirms a host card — never claim a setting changed unless the tool result says ok, and never edit skill state files directly. Pet hatching: pet.hatch.start launches a new pet generation from one user-approved reference image (separate confirmation, real provider quota) and accepts an optional bounded interactionProfile (click routes, free-activity pool, forbidden AI states) that is structurally applied to the package routes — never claim a role decision changed bindings unless the profile was passed here; pet.hatch.status polls the low-sensitive task snapshot; pet.hatch.cancel stops a task; pet.hatch.prepare_install delivers a finished .zpet into the inbox so the normal suite.package preview/install flow applies. Never claim an install, activation, delivery, setting change or generation happened unless the tool result says ok; a denied or missing confirmation is user-declined, not a failure to retry silently. Install and activate are never merged. Do not write app state files directly; the host owns preferences, asset stores and credentials.`;

const toolDescriptions = {
  "app.list_capabilities": "List this app instance's supported agent tools with version, availability and reason codes. Read-only.",
  "app.explain_workflow": "Explain the structured steps, inputs and user actions of import-pet-package or activate-suite. Read-only.",
  "suite.list": "List installed pet suites with ids, names, source and asset counts. Read-only.",
  "ai.connection.list": "List configured AI connections with provider, default model and credential presence; never returns keys. Read-only.",
  "inbox.status": "Summarize pending package delivery requests and receipts in this pet's workspace inbox. Read-only.",
  "suite.package.select": "Deliver a pet package (.zpet/.zip file or directory) into this pet's inbox. Opens a host file dialog, or asks the user to approve a path you supply. Returns a requestId.",
  "suite.package.inspect": "Inspect a delivered inbox package: name, author, version, asset and route counts, persona summary and warning codes. Read-only.",
  "suite.package.preview_install": "Build the install plan for a delivered inbox package: new suite identity, asset scope, persona options, risks and the previewFingerprint required by install. Read-only.",
  "suite.package.install": "Install a previewed inbox package as a NEW suite. Requires the previewFingerprint and an explicit user confirmation in the host UI; never switches the active pet.",
  "suite.activate": "Switch the active pet suite after an explicit user confirmation in the host UI.",
  "skills.list": "List agent skills visible to this pet with source kind, diagnostic state and per-suite invocation mode (off / explicit / auto). Read-only.",
  "skills.set_invocation": "Enable, disable or change a skill's invocation mode for the current pet. Shows a host confirmation card; nothing changes until the user confirms.",
  "skills.set_external_discovery": "Turn the external global skill sources on or off. Shows a host confirmation card; nothing changes until the user confirms.",
  "pet.hatch.start": "Start generating a new pet from one reference image (name, optional description/style, absolute image path, optional bounded interactionProfile with click routes, free-activity pool and forbidden AI states). The user confirms a host card first; generation consumes real provider quota. Returns an opaque taskId.",
  "pet.hatch.status": "Read the low-sensitive snapshot of a hatch generation task: status, phase, progress, failure, package availability and the applied interaction origin. Read-only.",
  "pet.hatch.cancel": "Request cancellation of a running hatch generation task. Stopping is protective; the task snapshot reports the cancelled state.",
  "pet.hatch.prepare_install": "Deliver a finished hatch package (.zpet) into this pet's inbox and get the requestId for suite.package.inspect / preview_install / install. Read-only for user data.",
};

const toolParameters = {
  "app.list_capabilities": { properties: {} },
  "app.explain_workflow": { properties: { workflow: { type: "string", enum: [...WORKFLOWS], description: "Workflow to explain." } }, required: ["workflow"] },
  "suite.list": { properties: {} },
  "ai.connection.list": { properties: {} },
  "inbox.status": { properties: {} },
  "skills.list": { properties: {} },
  "suite.package.select": { properties: { path: { type: "string", maxLength: 4096, description: "Optional absolute package path to deliver instead of opening a file dialog." } } },
  "suite.package.inspect": { properties: { requestId: { type: "string", maxLength: 160, description: "Inbox request id returned by suite.package.select." } }, required: ["requestId"] },
  "suite.package.preview_install": { properties: { requestId: { type: "string", maxLength: 160, description: "Inbox request id to plan." } }, required: ["requestId"] },
  "suite.package.install": { properties: { requestId: { type: "string", maxLength: 160, description: "Inbox request id to install." }, previewFingerprint: { type: "string", maxLength: 64, description: "Fingerprint from suite.package.preview_install." } }, required: ["requestId", "previewFingerprint"] },
  "suite.activate": { properties: { suiteId: { type: "string", maxLength: 160, description: "Installed suite to activate." } }, required: ["suiteId"] },
  "skills.set_invocation": { properties: { skillId: { type: "string", maxLength: 192, description: "Skill id from skills.list." }, invocation: { type: "string", enum: ["off", "explicit", "auto"], description: "New invocation mode for the current pet." } }, required: ["skillId", "invocation"] },
  "skills.set_external_discovery": { properties: { enabled: { type: "boolean", description: "Whether external global skill sources may be scanned." } }, required: ["enabled"] },
  "pet.hatch.start": { properties: { petName: { type: "string", maxLength: 80, description: "Name for the new pet." }, description: { type: "string", maxLength: 500, description: "Optional personality and look description." }, style: { type: "string", maxLength: 240, description: "Optional art style note." }, referencePath: { type: "string", maxLength: 4096, description: "Absolute path of the reference image (PNG/JPG/WebP) the user provided or approved." }, interactionProfile: { type: "object", additionalProperties: false, description: "Optional bounded role-aware interaction decisions the user accepted; applied to the generated package's action routes and install preview.", properties: { relationship: { type: "string", maxLength: 200, description: "Short relationship / boundary summary." }, upperBodyClick: { type: "string", enum: [...HATCH_INTERACTION_ROUTE_CHOICES], description: "Upper-body click reaction: greet, observe, head-pat, shy, phone-call, angry, confused, smug or none. Only choose head-pat/shy when the user explicitly picked them." }, lowerBodyClick: { type: "string", enum: [...HATCH_INTERACTION_ROUTE_CHOICES], description: "Lower-body click reaction; same vocabulary as upperBodyClick. Do not default to shy." }, freeActivity: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", enum: [...HATCH_INTERACTION_FREE_ACTIVITY_CHOICES] }, description: "Idle free-activity pool slots." }, forbiddenStates: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", enum: [...HATCH_INTERACTION_FORBIDDEN_STATE_CHOICES] }, description: "AI emotion states that must stay unbound for this character." } } } }, required: ["petName", "referencePath"] },
  "pet.hatch.status": { properties: { taskId: { type: "string", maxLength: 96, description: "Hatch task id from pet.hatch.start." } }, required: ["taskId"] },
  "pet.hatch.cancel": { properties: { taskId: { type: "string", maxLength: 96, description: "Hatch task id to cancel." } }, required: ["taskId"] },
  "pet.hatch.prepare_install": { properties: { taskId: { type: "string", maxLength: 96, description: "Finished hatch task whose package should be delivered." } }, required: ["taskId"] },
};

export function appTools(execute) {
  return APP_TOOL_NAMES.map((name) => ({
    name, label: name.replaceAll(".", " "), description: toolDescriptions[name], executionMode: "sequential", replay: "never",
    parameters: { type: "object", ...toolParameters[name], additionalProperties: false },
    prepareArguments: (value) => validateAppToolArguments(name, value),
    execute: (_id, args, signal) => execute(name, validateAppToolArguments(name, args), signal),
  }));
}
