import { describe, expect, it } from "vitest";
import { APP_TOOL_NAMES, MAX_APP_TOOL_CALLS, appTools, validateAppToolArguments, validateAppToolResult } from "./app-tools.mjs";

const HEX64 = "a".repeat(64);

describe("app tool arguments", () => {
  it("accepts the documented shapes for every tool", () => {
    expect(validateAppToolArguments("app.list_capabilities", {})).toEqual({});
    expect(validateAppToolArguments("app.explain_workflow", { workflow: "import-pet-package" })).toEqual({ workflow: "import-pet-package" });
    expect(validateAppToolArguments("suite.list", {})).toEqual({});
    expect(validateAppToolArguments("ai.connection.list", {})).toEqual({});
    expect(validateAppToolArguments("inbox.status", {})).toEqual({});
    expect(validateAppToolArguments("suite.package.select", {})).toEqual({});
    expect(validateAppToolArguments("suite.package.select", { path: "/Downloads/foo.zpet" })).toEqual({ path: "/Downloads/foo.zpet" });
    expect(validateAppToolArguments("suite.package.inspect", { requestId: "req-1" })).toEqual({ requestId: "req-1" });
    expect(validateAppToolArguments("suite.package.preview_install", { requestId: "req-1" })).toEqual({ requestId: "req-1" });
    expect(validateAppToolArguments("suite.package.install", { requestId: "req-1", previewFingerprint: HEX64 })).toEqual({ requestId: "req-1", previewFingerprint: HEX64 });
    expect(validateAppToolArguments("suite.activate", { suiteId: "firefly" })).toEqual({ suiteId: "firefly" });
    expect(validateAppToolArguments("skills.list", {})).toEqual({});
    expect(validateAppToolArguments("skills.set_invocation", { skillId: "builtin/hatch-pet", invocation: "auto" })).toEqual({ skillId: "builtin/hatch-pet", invocation: "auto" });
    expect(validateAppToolArguments("skills.set_external_discovery", { enabled: true })).toEqual({ enabled: true });
    expect(validateAppToolArguments("pet.hatch.start", { petName: "小宠", referencePath: "/tmp/ref.png" })).toEqual({ petName: "小宠", referencePath: "/tmp/ref.png" });
    expect(validateAppToolArguments("pet.hatch.start", { petName: "小宠", description: "温柔", style: "Q版", referencePath: "/tmp/ref.png" })).toMatchObject({ petName: "小宠" });
    expect(validateAppToolArguments("pet.hatch.start", {
      petName: "守夜人", referencePath: "/tmp/ref.png",
      interactionProfile: { relationship: "高冷同事", upperBodyClick: "observe", lowerBodyClick: "none", freeActivity: ["rest-tiptoe"], forbiddenStates: ["shy"] },
    })).toMatchObject({ interactionProfile: { upperBodyClick: "observe" } });
    expect(validateAppToolArguments("pet.hatch.status", { taskId: "hatch-abc123" })).toEqual({ taskId: "hatch-abc123" });
    expect(validateAppToolArguments("pet.hatch.prepare_install", { taskId: "hatch-abc123" })).toEqual({ taskId: "hatch-abc123" });
  });

  it.each([
    ["unknown tool", "app.restart", {}],
    ["unknown field", "suite.list", { includeSecrets: true }],
    ["empty request id", "suite.package.inspect", { requestId: "" }],
    ["oversized request id", "suite.package.inspect", { requestId: "x".repeat(161) }],
    ["bad fingerprint", "suite.package.install", { requestId: "req-1", previewFingerprint: "XYZ" }],
    ["empty path", "suite.package.select", { path: "  " }],
    ["nul in path", "suite.package.select", { path: "/tmp/\0.zpet" }],
    ["null args", "suite.list", null],
    ["array args", "suite.list", []],
    ["bad workflow", "app.explain_workflow", { workflow: "reinstall" }],
    ["bad invocation mode", "skills.set_invocation", { skillId: "builtin/x", invocation: "always" }],
    ["missing skill id", "skills.set_invocation", { invocation: "auto" }],
    ["missing enabled flag", "skills.set_external_discovery", {}],
    ["string enabled flag", "skills.set_external_discovery", { enabled: "yes" }],
    ["hatch start without name", "pet.hatch.start", { referencePath: "/tmp/a.png" }],
    ["hatch start with relative path only", "pet.hatch.start", { petName: "x" }],
    ["hatch profile with unknown field", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { salute: "always" } }],
    ["hatch profile with empty object", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: {} }],
    ["hatch profile with unknown route", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { upperBodyClick: "flirt" } }],
    ["hatch profile with overlong relationship", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { relationship: "长".repeat(201) } }],
    ["hatch profile with duplicated forbidden state", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { forbiddenStates: ["shy", "shy"] } }],
    ["hatch profile with empty forbidden states", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { forbiddenStates: [] } }],
    ["hatch profile with unknown free activity", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { freeActivity: ["rest-dance"] } }],
    ["hatch profile with conflicting route and forbidden state", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { lowerBodyClick: "shy", forbiddenStates: ["shy"] } }],
    ["hatch profile as array", "pet.hatch.start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: ["shy"] }],
    ["hatch status with non-hatch id", "pet.hatch.status", { taskId: "task-1" }],
    ["hatch status without id", "pet.hatch.status", {}],
    ["hatch prepare with bad id", "pet.hatch.prepare_install", { taskId: "hatch-XYZ" }],
  ])("rejects %s", (_label, name, value) => {
    expect(() => validateAppToolArguments(name, value)).toThrow("invalid-arguments");
  });
});

describe("app tool results", () => {
  it("accepts well-formed success payloads and keeps failures two-key", () => {
    expect(validateAppToolResult("suite.list", { ok: true, code: "ok", suites: [] })).toEqual({ ok: true, code: "ok", suites: [] });
    expect(validateAppToolResult("suite.list", { ok: false, code: "private-app-data" })).toEqual({ ok: false, code: "private-app-data" });
    expect(validateAppToolResult("suite.package.select", {
      ok: true, code: "ok", requestId: "req-1", sourceKind: "zpet", payloadBytes: 4096, payloadSha256: HEX64,
    })).toMatchObject({ requestId: "req-1", sourceKind: "zpet" });
    expect(validateAppToolResult("suite.package.preview_install", {
      ok: true, code: "ok", requestId: "req-1", suiteId: "imported-1", suiteName: "Firefly", assetCount: 3, routeCount: 2,
      personaImported: false, knowledgeSkillImported: false, interactionOrigin: "hatch-profile",
      interactionRoutes: [{ token: "pet-click.body", actionGroupId: null }],
      risks: ["new-suite"], previewFingerprint: HEX64,
    })).toMatchObject({ previewFingerprint: HEX64 });
    expect(validateAppToolResult("suite.package.inspect", {
      ok: true, code: "ok", requestId: "req-1", packageName: "Firefly", packageId: "sha256-abc", author: "Z-Pet Hatch", version: null,
      assetCount: 17, routeCount: 14, personaSummary: null, interactionOrigin: "hatch-default", interactionRoutes: [], warnings: [],
    })).toMatchObject({ assetCount: 17 });
    expect(validateAppToolResult("skills.list", {
      ok: true, code: "ok", externalDiscovery: false,
      skills: [{ skillId: "builtin/hatch-pet", name: "hatch-pet", description: "Hatch.", sourceKind: "builtin", diagnostic: "ready", invocation: "explicit", hasScripts: false }],
      sources: [{ sourceId: "builtin", label: "builtin", kind: "builtin", path: "", enabled: true, state: "ready" }],
    })).toMatchObject({ externalDiscovery: false });
    expect(validateAppToolResult("skills.set_invocation", { ok: true, code: "ok", skillId: "builtin/hatch-pet", invocation: "auto" })).toMatchObject({ invocation: "auto" });
    expect(validateAppToolResult("skills.set_external_discovery", { ok: true, code: "ok", externalDiscovery: true })).toMatchObject({ externalDiscovery: true });
    expect(validateAppToolResult("pet.hatch.start", { ok: true, code: "ok", taskId: "hatch-abc123", status: "queued", phase: "prepare", petName: "小宠" })).toMatchObject({ taskId: "hatch-abc123" });
    expect(validateAppToolResult("pet.hatch.status", {
      ok: true, code: "ok",
      task: { taskId: "hatch-abc123", status: "running", phase: "generate", petName: "小宠", interaction: { origin: "hatch-profile", upperBodyClick: "observe", forbiddenStates: ["shy"] }, progress: { stage: "generate" }, failure: null, artifact: { kind: "zpet-package", available: false, hasPreview: false } },
    })).toMatchObject({ ok: true });
    expect(validateAppToolResult("pet.hatch.prepare_install", {
      ok: true, code: "ok", requestId: "req-1", sourceKind: "zpet", payloadBytes: 4096, payloadSha256: HEX64,
    })).toMatchObject({ requestId: "req-1" });
  });

  it.each([
    ["extra success field", "suite.list", { ok: true, code: "ok", suites: [], extra: 1 }],
    ["missing success field", "suite.list", { ok: true, code: "ok" }],
    ["success without ok code", "suite.list", { ok: true, code: "listed", suites: [] }],
    ["failure with payload", "suite.list", { ok: false, code: "io-error", suites: [] }],
    ["bad code charset", "suite.list", { ok: false, code: "IO_Error" }],
    ["unknown tool result", "app.restart", { ok: true, code: "ok" }],
    ["bad entry shape", "suite.list", { ok: true, code: "ok", suites: [{ suiteId: "a" }] }],
    ["bad hash", "suite.package.select", { ok: true, code: "ok", requestId: "req-1", sourceKind: "zpet", payloadBytes: 1, payloadSha256: "zz" }],
    ["non-object", "suite.list", "ok"],
    ["bad skill invocation mode", "skills.list", { ok: true, code: "ok", externalDiscovery: false, skills: [{ skillId: "x", name: "x", description: "d", sourceKind: "builtin", diagnostic: "ready", invocation: "sometimes", hasScripts: false }], sources: [] }],
    ["skill set without boolean flag", "skills.set_external_discovery", { ok: true, code: "ok", externalDiscovery: "yes" }],
    ["hatch start with non-hatch task id", "pet.hatch.start", { ok: true, code: "ok", taskId: "task-1", status: "queued", phase: "prepare", petName: "x" }],
    ["hatch status with thin task", "pet.hatch.status", { ok: true, code: "ok", task: { taskId: "hatch-a" } }],
    ["hatch status with bad interaction origin", "pet.hatch.status", { ok: true, code: "ok", task: { taskId: "hatch-a", status: "running", phase: "qa", interaction: { origin: "user-profile" } } }],
    ["preview without interaction fields", "suite.package.preview_install", { ok: true, code: "ok", requestId: "req-1", suiteId: "imported-1", suiteName: "Firefly", assetCount: 3, routeCount: 2, personaImported: false, knowledgeSkillImported: false, risks: [], previewFingerprint: HEX64 }],
    ["inspect with bad interaction route entry", "suite.package.inspect", { ok: true, code: "ok", requestId: "req-1", packageName: null, packageId: "sha256-abc", author: null, version: null, assetCount: 1, routeCount: 1, personaSummary: null, interactionOrigin: null, interactionRoutes: [{ token: "pet-click.head" }], warnings: [] }],
    ["hatch prepare with wrong kind", "pet.hatch.prepare_install", { ok: true, code: "ok", requestId: "r", sourceKind: "zip", payloadBytes: 1, payloadSha256: HEX64 }],
  ])("rejects %s", (_label, name, value) => {
    expect(() => validateAppToolResult(name, value)).toThrow("invalid-tool-result");
  });
});

describe("app tool declarations", () => {
  it("declares every tool with strict schemas and a shared executor", () => {
    const calls = [];
    const tools = appTools((name, args) => { calls.push([name, args]); return { ok: true, code: "ok", suites: [] }; });
    expect(tools.map((tool) => tool.name)).toEqual(APP_TOOL_NAMES);
    for (const tool of tools) {
      expect(tool.parameters.additionalProperties).toBe(false);
      expect(tool.executionMode).toBe("sequential");
    }
    expect(MAX_APP_TOOL_CALLS).toBeGreaterThan(0);
  });
});
