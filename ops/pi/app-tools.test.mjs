import { describe, expect, it } from "vitest";
import { APP_TOOL_NAMES, APP_TOOL_CONTRACT_VERSION, APP_CAPABILITY, APP_PACKAGE_UPGRADE_CAPABILITY, MAX_APP_TOOL_CALLS, MAX_SKILL_BODY_BYTES, appTools, validateAppToolArguments, validateAppToolResult, validateHatchInteractionProfile } from "./app-tools.mjs";
import interactionFixture from "../../contracts/hatch-interaction-parity.v2.json" with { type: "json" };
import actionPlanFixture from "../../contracts/hatch-action-plan-parity.v1.json" with { type: "json" };
import expressionPoolPlan from "../../contracts/hatch-action-plan-expression-pool.v1.json" with { type: "json" };
import { validateHatchActionPlan } from "./hatch-action-plan.mjs";
import authoringFixture from "../../contracts/authoring-readiness.v4.json" with { type: "json" };

const HEX64 = "a".repeat(64);
const skillLoadResult = (overrides = {}) => ({
  ok: true, code: "ok", skillId: "builtin/zpet-guide", name: "zpet-guide", description: "Explain z-pet.",
  sourceKind: "builtin", diagnostic: "ready", fingerprint: HEX64,
  body: "Guide text.\nThis grants no permissions.", bodyTruncated: false, nextOffset: null, ...overrides,
});

describe("native hatch retry result contract", () => {
  // Match every field emitted by Rust project_hatch_snapshot, including empty retries.
  const result = (retryActions = []) => ({
    ok: true, code: "ok", task: {
      taskId: "hatch-abc123", status: "running", phase: "generate", petName: "小宠",
      interaction: null, progress: { stage: "generate" }, failure: null,
      artifact: { kind: "zpet-package", available: false, hasPreview: false },
      availableImages: [], availableImagesTruncated: false, retryActions,
    },
  });
  const resume = { id: "resume-submission:idle:main", kind: "resume-submission", slotId: "idle:main" };

  it.each(["pet_hatch_status", "pet_hatch_cancel"])("accepts the native eleven-field %s projection", (tool) => {
    const value = result();
    expect(Object.keys(value.task)).toHaveLength(11);
    expect(validateAppToolResult(tool, value)).toEqual(value);
  });

  it("accepts all bounded retry kinds with identities tied to their targets", () => {
    const value = result([
      resume, { id: "retry-slot:idle:main", kind: "retry-slot", slotId: "idle:main" },
      { id: "rerun-qa", kind: "rerun-qa" }, { id: "repackage", kind: "repackage" },
    ]);
    expect(validateAppToolResult("pet_hatch_status", value)).toEqual(value);
    const maximum = result(Array.from({ length: 16 }, (_, i) => ({
      id: `retry-slot:idle:main-${i}`, kind: "retry-slot", slotId: `idle:main-${i}`,
    })));
    expect(validateAppToolResult("pet_hatch_status", maximum)).toEqual(maximum);
  });

  it.each([
    ["null list", null], ["non-array list", {}], ["too many actions", Array(17).fill(resume)],
    ["null action", [null]], ["array action", [[]]],
    ["unknown kind", [{ id: "regenerate", kind: "regenerate" }]],
    ["wrong target", [{ ...resume, id: "resume-submission:idle:other" }]],
    ["wrong kind identity", [{ ...resume, kind: "retry-slot" }]],
    ["missing slot", [{ id: resume.id, kind: resume.kind }]],
    ["null slot", [{ ...resume, slotId: null }]],
    ["invalid slot", [{ ...resume, id: "resume-submission:../secret", slotId: "../secret" }]],
    ["oversized slot", [{ ...resume, id: `resume-submission:${"x".repeat(162)}`, slotId: "x".repeat(162) }]],
    ["extra slot", [{ id: "repackage", kind: "repackage", slotId: "idle:main" }]],
    ["wrong package identity", [{ id: "other", kind: "repackage" }]],
    ["private provider field", [{ ...resume, providerJobId: "private-job" }]],
    ["non-string identity", [{ ...resume, id: 1 }]],
    ["control identity", [{ ...resume, id: `resume-submission:idle:main\n` }]],
  ])("rejects malformed retry actions (%s)", (_name, actions) => {
    for (const tool of ["pet_hatch_status", "pet_hatch_cancel"]) {
      expect(() => validateAppToolResult(tool, result(actions))).toThrow("invalid-tool-result");
    }
  });
});

describe("hatch interaction cross-language fixture v2", () => {
  for (const entry of interactionFixture.cases) {
    it(entry.id, () => {
      const repeated = entry.repeatRelationship;
      const input = repeated ? { relationship: repeated.text.repeat(repeated.count) } : entry.input;
      const expected = entry.expectedRepeat ? input : entry.expected;
      if (expected === null) expect(() => validateHatchInteractionProfile(input)).toThrow("invalid-arguments");
      else expect(validateHatchInteractionProfile(input)).toEqual(expected);
    });
  }
});

describe("app tool arguments", () => {
  it("hands off an existing native slot without accepting private paths or mixed sources", () => {
    const source = { hatchTaskId: "hatch-abc123", slotId: "idle:idle-image" };
    expect(validateAppToolArguments("authoring_attach_image", source)).toEqual(source);
    expect(validateAppToolArguments("pet_hatch_retry", { taskId: source.hatchTaskId, slotId: source.slotId, retryKind: "retry-slot" })).toMatchObject({ slotId: source.slotId });
    expect(validateAppToolArguments("pet_hatch_retry", { taskId: source.hatchTaskId, slotId: source.slotId, retryKind: "resume-submission" })).toMatchObject({ retryKind: "resume-submission" });
    expect(() => validateAppToolArguments("pet_hatch_retry", { taskId: source.hatchTaskId, retryKind: "resume-submission" })).toThrow("invalid-arguments");
    for (const invalid of [
      { hatchTaskId: "hatch-abc123" }, { slotId: "idle:idle-image" },
      { ...source, hatchTaskId: "/private/hatch-abc123" }, { ...source, hatchTaskId: "unknown" },
      { ...source, slotId: "../../credentials" }, { ...source, path: "/private/a.png" },
      { ...source, attachmentId: "a", storageRef: "chat/attachments/s/a.png" },
      { ...source, storageRef: "chat/attachments/s/a.png" }, { ...source, path: null },
    ]) expect(() => validateAppToolArguments("authoring_attach_image", invalid)).toThrow("invalid-arguments");
  });

  it("bounds native availableImages and generated artifact identities", () => {
    const image = { slotId: "idle:idle-image", stage: "raw", bytes: 123, sha256: HEX64, mediaType: "image/png" };
    const result = { ok: true, code: "ok", task: { taskId: "hatch-abc123", status: "needs-review", phase: "bgremove", availableImages: [image] } };
    expect(validateAppToolResult("pet_hatch_status", result)).toEqual(result);
    for (const invalid of [
      { ...image, path: "/private/run/raw/image.png" }, { ...image, url: "https://provider/raw" },
      { ...image, slotId: "../private" }, { ...image, bytes: 8 * 1024 * 1024 + 1 },
      { ...image, sha256: "bad" }, { ...image, stage: "submitting" },
    ]) expect(() => validateAppToolResult("pet_hatch_status", { ...result, task: { ...result.task, availableImages: [invalid] } })).toThrow("invalid-tool-result");
    expect(() => validateAppToolResult("pet_hatch_status", { ...result, task: { ...result.task, availableImages: Array(17).fill(image) } })).toThrow("invalid-tool-result");
    const artifact = { ok: true, code: "ok", attachmentId: `hatch-${HEX64.slice(0, 32)}`, artifactPath: `authoring/inputs/hatch-${HEX64.slice(0, 32)}.png`, ...image };
    expect(validateAppToolResult("authoring_attach_image", artifact)).toEqual(artifact);
    expect(() => validateAppToolResult("authoring_attach_image", { ...artifact, stage: undefined })).toThrow("invalid-tool-result");
  });

  it("places generation in a creative project", () => {
    const base = { petName: "鲸鱼娘", referencePath: "/tmp/ref.png" };
    expect(validateAppToolArguments("pet_hatch_start", { ...base, projectId: "鲸鱼娘-3f9a2c" })).toMatchObject({ projectId: "鲸鱼娘-3f9a2c" });
    expect(validateAppToolArguments("pet_hatch_start", { ...base, projectPath: "work/试验" })).toMatchObject({ projectPath: "work/试验" });
    expect(validateAppToolArguments("pet_hatch_start", { ...base, projectPath: "/tmp/Documents/鲸鱼娘" })).toMatchObject({ projectPath: "/tmp/Documents/鲸鱼娘" });
    for (const invalid of [
      { projectId: "../escape" }, { projectId: ".hidden" }, { projectId: "a/b" }, { projectId: "x", projectPath: "y" },
      { projectPath: "../outside" }, { projectPath: "/tmp/../x" }, { projectPath: "" }, { projectPath: "a\\b" }, { projectPath: "/tmp/x/" },
    ]) expect(() => validateAppToolArguments("pet_hatch_start", { ...base, ...invalid })).toThrow("invalid-arguments");

    const started = { ok: true, code: "ok", taskId: "hatch-abc123", status: "queued", phase: "prepare", petName: "鲸鱼娘", projectId: "鲸鱼娘-3f9a2c", projectPath: "projects/鲸鱼娘-3f9a2c" };
    expect(validateAppToolResult("pet_hatch_start", started)).toEqual(started);
    const external = { ...started, projectId: "鲸鱼娘", projectPath: "/tmp/Documents/鲸鱼娘" };
    expect(validateAppToolResult("pet_hatch_start", external)).toEqual(external);
    // 经由旧版宿主路线启动的生成任务没有工程字段。
    const legacy = (({ projectId: id, projectPath: location, ...rest }) => { void id; void location; return rest; })(started);
    expect(validateAppToolResult("pet_hatch_start", legacy)).toEqual(legacy);
    for (const invalid of [
      { ...legacy, projectId: started.projectId }, { ...legacy, projectPath: started.projectPath },
      { ...started, projectPath: "projects/别的工程" },
      { ...started, projectId: "../escape" },
    ]) expect(() => validateAppToolResult("pet_hatch_start", invalid)).toThrow("invalid-tool-result");
  });

  it("accepts the optional Hatch idle motion style", () => {
    const base = { petName: "砂金", referencePath: "/tmp/ref.png" };
    expect(validateAppToolArguments("pet_hatch_start", { ...base, idleMotionStyle: "vertical" }))
      .toMatchObject({ idleMotionStyle: "vertical" });
    expect(validateAppToolArguments("pet_hatch_start", { ...base, idleMotionStyle: "sway" }))
      .toMatchObject({ idleMotionStyle: "sway" });
    expect(() => validateAppToolArguments("pet_hatch_start", { ...base, idleMotionStyle: "upright" }))
      .toThrow("invalid-arguments");
    expect(appTools(() => ({ ok: true, code: "ok" }))
      .find((tool) => tool.name === "pet_hatch_start")
      .parameters.properties.idleMotionStyle.enum).toEqual(["sway", "vertical"]);
  });

  it("targets a creative project from skill_run", () => {
    const base = { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/assemble.py" };
    expect(validateAppToolArguments("skill_run", { ...base, project: "鲸鱼娘-3f9a2c", inputs: ["projects/鲸鱼娘-3f9a2c/picture/参考.png", "authoring/inputs/候选.png"] }))
      .toMatchObject({ project: "鲸鱼娘-3f9a2c" });
    expect(validateAppToolArguments("skill_run", { ...base, project: "work/试验" })).toMatchObject({ project: "work/试验" });
    for (const invalid of [
      { project: "../escape" }, { project: "" }, { project: ".hidden" }, { inputs: ["笔记.md"] },
      { project: "鲸鱼娘-3f9a2c", inputs: ["projects/鲸鱼娘-3f9a2c/../x.png"] },
      { project: "鲸鱼娘-3f9a2c", inputs: ["/tmp/Documents/鲸鱼娘/a.png"] },
    ]) expect(() => validateAppToolArguments("skill_run", { ...base, ...invalid })).toThrow("invalid-arguments");
    expect(validateAppToolArguments("skill_run", { ...base, project: "/tmp/Documents/鲸鱼娘", inputs: ["/tmp/Documents/鲸鱼娘/picture/a.png"] }))
      .toMatchObject({ project: "/tmp/Documents/鲸鱼娘" });

    const run = { ok: true, code: "ok", skillId: base.skillId, revision: HEX64, runtime: "python", entrypoint: base.entrypoint,
      runDirectory: "authoring/builtin-zpet-character-production-abcdef12", exitCode: 0, durationMs: 5, content: "{}", truncated: false, resourceCount: 2 };
    expect(validateAppToolResult("skill_run", run)).toEqual(run);
    const inProject = { ...run, projectPath: "projects/鲸鱼娘-3f9a2c" };
    expect(validateAppToolResult("skill_run", inProject)).toEqual(inProject);
    expect(() => validateAppToolResult("skill_run", { ...run, projectPath: "../escape" })).toThrow("invalid-tool-result");
  });

  it("accepts the documented shapes for every tool", () => {
    expect(validateAppToolArguments("app_list_capabilities", {})).toEqual({});
    expect(validateAppToolArguments("app_explain_workflow", { workflow: "import-pet-package" })).toEqual({ workflow: "import-pet-package" });
    expect(validateAppToolArguments("suite_list", {})).toEqual({});
    expect(validateAppToolArguments("ai_connection_list", {})).toEqual({});
    expect(validateAppToolArguments("inbox_status", {})).toEqual({});
    expect(validateAppToolArguments("suite_package_select", {})).toEqual({});
    for (const sourceKind of ["file", "directory"]) {
      expect(validateAppToolArguments("suite_package_select", { sourceKind })).toEqual({ sourceKind });
    }
    expect(validateAppToolArguments("suite_package_select", { path: "/Downloads/foo.zpet" })).toEqual({ path: "/Downloads/foo.zpet" });
    expect(validateAppToolArguments("suite_package_inspect", { requestId: "req-1" })).toEqual({ requestId: "req-1" });
    expect(validateAppToolArguments("suite_package_preview_install", { requestId: "req-1" })).toEqual({ requestId: "req-1" });
    expect(validateAppToolArguments("suite_package_install", { requestId: "req-1" })).toEqual({ requestId: "req-1" });
    expect(validateAppToolArguments("suite_package_install", { path: "/Downloads/foo.zpet" })).toEqual({ path: "/Downloads/foo.zpet" });
    expect(validateAppToolArguments("suite_package_upgrade", { requestId: "req-1", suiteId: "suite-1" })).toEqual({ requestId: "req-1", suiteId: "suite-1" });
    expect(validateAppToolArguments("suite_package_restore", { suiteId: "suite-1" })).toEqual({ suiteId: "suite-1" });
    expect(APP_PACKAGE_UPGRADE_CAPABILITY).toContain("suite_package_install, which always creates a new suite");
    expect(validateAppToolArguments("suite_activate", { suiteId: "firefly" })).toEqual({ suiteId: "firefly" });
    expect(validateAppToolArguments("skills_list", {})).toEqual({});
    expect(validateAppToolArguments("skills_load", { skillId: "builtin/zpet-guide" })).toEqual({ skillId: "builtin/zpet-guide" });
    expect(validateAppToolArguments("skills_load", { skillId: "global:agents/banana-image-gen" })).toEqual({ skillId: "global:agents/banana-image-gen" });
    const continuation = { skillId: "builtin/zpet-guide", offset: 48_000, expectedFingerprint: HEX64 };
    expect(validateAppToolArguments("skills_load", continuation)).toEqual(continuation);
    expect(validateAppToolArguments("skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/app-operations.md" })).toEqual({ skillId: "builtin/zpet-guide", path: "references/app-operations.md" });
    expect(validateAppToolArguments("skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/app-operations.md", offset: 4, limit: 2, expectedHash: HEX64 })).toEqual({ skillId: "builtin/zpet-guide", path: "references/app-operations.md", offset: 4, limit: 2, expectedHash: HEX64 });
    expect(validateAppToolArguments("skills_set_external_discovery", { enabled: true })).toEqual({ enabled: true });
    expect(validateAppToolArguments("pet_hatch_start", { petName: "小宠", referencePath: "/tmp/ref.png" })).toEqual({ petName: "小宠", referencePath: "/tmp/ref.png" });
    expect(validateAppToolArguments("pet_hatch_start", { petName: "小宠", description: "温柔", style: "Q版", referencePath: "/tmp/ref.png" })).toMatchObject({ petName: "小宠" });
    expect(validateAppToolArguments("pet_hatch_start", {
      petName: "守夜人", referencePath: "/tmp/ref.png",
      actionPlan: {
        format: "z-pet-action-plan", version: 1,
        groups: [
          { id: "idle-cat", behavior: { stateGroupId: "idle" }, visual: { slotRef: "idle", materials: [{ id: "idle-image", prompt: "自然静息" }] } },
          { id: "grooming", behavior: { stateGroupId: "free-activity" }, visual: { slotRef: "free-activity", materials: [{ id: "grooming-image", prompt: "整理脸颊" }] } },
        ],
      },
      interactionProfile: { relationship: "高冷同事", upperBodyClick: "observe", lowerBodyClick: "none", freeActivity: ["grooming"], forbiddenStates: ["shy"] },
    })).toMatchObject({ interactionProfile: { upperBodyClick: "observe" } });
    expect(validateAppToolArguments("pet_hatch_status", { taskId: "hatch-abc123" })).toEqual({ taskId: "hatch-abc123" });
    expect(validateAppToolArguments("pet_hatch_prepare_install", { taskId: "hatch-abc123" })).toEqual({ taskId: "hatch-abc123" });
    expect(validateAppToolArguments("authoring_check", {})).toEqual({});
    expect(validateAppToolArguments("suite_package_status", { operationId: "op-1" })).toEqual({ operationId: "op-1" });
    expect(validateAppToolArguments("skill_run", {
      skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs",
      inputs: ["authoring/inputs/attachment-1.png"],
    })).toMatchObject({ inputs: ["authoring/inputs/attachment-1.png"] });
    expect(validateAppToolArguments("authoring_attach_image", {
      attachmentId: "attachment-1", storageRef: "chat/attachments/s1/attachment-1.png",
    })).toEqual({ attachmentId: "attachment-1", storageRef: "chat/attachments/s1/attachment-1.png" });
    expect(validateAppToolArguments("authoring_attach_image", { path: "/tmp/授权 透明图.png" }))
      .toEqual({ path: "/tmp/授权 透明图.png" });
    expect(validateAppToolArguments("skill_run", {
      skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs",
    })).toEqual({ skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs" });
    expect(validateAppToolArguments("skill_run", {
      skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.py",
      args: ["--input", "资料 图.json"], resources: ["assets"], runtime: "python", timeout: 300,
    })).toMatchObject({ runtime: "python", timeout: 300 });
  });

  it("matches the shared hatch action plan parity fixture", () => {
    for (const entry of actionPlanFixture.cases) {
      let actual = null;
      try { actual = validateHatchActionPlan(entry.input); } catch { /* invalid fixture case */ }
      expect(actual, entry.id).toEqual(entry.expected);
    }
  });

  it("accepts one 19-material group and enforces the whole-plan material and byte budgets", () => {
    const tool = appTools(() => {}).find(({ name }) => name === "pet_hatch_start");
    const groupProperties = tool.parameters.properties.actionPlan.properties.groups.items.properties;
    expect(groupProperties.visual.properties.materials.maxItems).toBe(128);
    const start = (actionPlan) => tool.prepareArguments({ petName: "表情宠", referencePath: "/tmp/ref.png", actionPlan });
    const materials = expressionPoolPlan.groups[1].visual.materials;
    expect(start(expressionPoolPlan).actionPlan.groups[1].visual.materials).toEqual(
      materials.map((material) => ({ ...material, required: true })),
    );
    const plan = structuredClone(expressionPoolPlan);
    plan.groups[1].visual.materials = Array.from({ length: 127 }, (_, i) => ({ id: `expression-${i}`, prompt: "Expression" }));
    expect(start(plan).actionPlan.groups[1].visual.materials).toHaveLength(127);
    plan.groups[1].visual.materials.push({ id: "extra", prompt: "Extra" });
    expect(() => start(plan)).toThrow("invalid-arguments");
    plan.groups[1].visual.materials.pop();
    for (const material of plan.groups[1].visual.materials) material.prompt = "a".repeat(400);
    expect(() => start(plan)).toThrow("invalid-arguments");
  });

  it("accepts only free-activity ids declared by the action plan", () => {
    const actionPlan = {
      format: "z-pet-action-plan", version: 1,
      groups: [
        { id: "idle-cat", behavior: { stateGroupId: "idle" }, visual: { slotRef: "idle", materials: [{ id: "idle-image", prompt: "自然静息" }] } },
        { id: "grooming", behavior: { stateGroupId: "free-activity" }, visual: { slotRef: "free-activity", materials: [{ id: "grooming-image", prompt: "四足猫整理脸颊" }] } },
      ],
    };
    const request = { petName: "小宠", referencePath: "/tmp/ref.png", actionPlan, interactionProfile: { freeActivity: ["grooming"] } };
    expect(validateAppToolArguments("pet_hatch_start", request).actionPlan.groups).toHaveLength(2);
    expect(() => validateAppToolArguments("pet_hatch_start", {
      ...request, interactionProfile: { freeActivity: ["unknown-group"] },
    })).toThrow("invalid-arguments");
  });

  it.each([
    ["unknown tool", "app.restart", {}],
    ["unknown field", "suite_list", { includeSecrets: true }],
    ["empty request id", "suite_package_inspect", { requestId: "" }],
    ["oversized request id", "suite_package_inspect", { requestId: "x".repeat(161) }],
    ["install with neither request nor path", "suite_package_install", {}],
    ["install with empty path", "suite_package_install", { path: "  " }],
    ["empty path", "suite_package_select", { path: "  " }],
    ["select with both path and picker type", "suite_package_select", { path: "/tmp/Pet.zpet", sourceKind: "file" }],
    ["unknown picker type", "suite_package_select", { sourceKind: "zip" }],
    ["null picker type", "suite_package_select", { sourceKind: null }],
    ["nul in path", "suite_package_select", { path: "/tmp/\0.zpet" }],
    ["null args", "suite_list", null],
    ["array args", "suite_list", []],
    ["bad workflow", "app_explain_workflow", { workflow: "reinstall" }],
    ["load without skill id", "skills_load", {}],
    ["load by path", "skills_load", { path: "/tmp/SKILL.md" }],
    ["load malformed skill id", "skills_load", { skillId: "global:agents/x?bad" }],
    ["load oversized skill id", "skills_load", { skillId: "x".repeat(193) }],
    ["load offset without fingerprint", "skills_load", { skillId: "builtin/zpet-guide", offset: 3 }],
    ["load fingerprint without offset", "skills_load", { skillId: "builtin/zpet-guide", expectedFingerprint: HEX64 }],
    ["load oversized offset", "skills_load", { skillId: "builtin/zpet-guide", offset: 256 * 1024 + 1, expectedFingerprint: HEX64 }],
    ["load null offset", "skills_load", { skillId: "builtin/zpet-guide", offset: null, expectedFingerprint: HEX64 }],
    ["load uppercase fingerprint", "skills_load", { skillId: "builtin/zpet-guide", offset: 3, expectedFingerprint: HEX64.toUpperCase() }],
    ["reference outside root", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "../SKILL.md" }],
    ["reference absolute path", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "/tmp/reference.md" }],
    ["reference non-text file", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/image.png" }],
    ["reference uppercase root", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "References/guide.md" }],
    ["reference empty stem", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/.md" }],
    ["reference dot segment", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/./guide.md" }],
    ["reference colon path", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/C:/guide.md" }],
    ["reference control path", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/guide\u0007.md" }],
    ["reference continuation without hash", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/app-operations.md", offset: 2 }],
    ["reference null offset", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/app-operations.md", offset: null }],
    ["reference null limit", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/app-operations.md", limit: null }],
    ["reference null hash", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/app-operations.md", expectedHash: null }],
    ["reference uppercase hash", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/app-operations.md", offset: 2, expectedHash: HEX64.toUpperCase() }],
    ["reference bad hash", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/app-operations.md", expectedHash: "bad" }],
    ["missing enabled flag", "skills_set_external_discovery", {}],
    ["string enabled flag", "skills_set_external_discovery", { enabled: "yes" }],
    ["hatch start without name", "pet_hatch_start", { referencePath: "/tmp/a.png" }],
    ["hatch start with relative path only", "pet_hatch_start", { petName: "x" }],
    ["hatch profile with unknown field", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { salute: "always" } }],
    ["hatch profile with empty object", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: {} }],
    ["hatch profile with whitespace only relationship", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { relationship: "   " } }],
    ["hatch profile with unknown route", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { upperBodyClick: "flirt" } }],
    ["hatch profile with overlong relationship", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { relationship: "长".repeat(201) } }],
    ["hatch profile with duplicated forbidden state", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { forbiddenStates: ["shy", "shy"] } }],
    ["hatch profile with empty forbidden states", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { forbiddenStates: [] } }],
    ["hatch profile with unsafe free-activity group id", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { freeActivity: ["../dance"] } }],
    ["hatch profile with conflicting route and forbidden state", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: { lowerBodyClick: "shy", forbiddenStates: ["shy"] } }],
    ["hatch profile as array", "pet_hatch_start", { petName: "x", referencePath: "/tmp/a.png", interactionProfile: ["shy"] }],
    ["hatch status with non-hatch id", "pet_hatch_status", { taskId: "task-1" }],
    ["hatch status without id", "pet_hatch_status", {}],
    ["hatch prepare with bad id", "pet_hatch_prepare_install", { taskId: "hatch-XYZ" }],
    ["authoring check with phase argument", "authoring_check", { phase: "skill" }],
    ["skill run without revision", "skill_run", { skillId: "builtin/zpet-character-production", entrypoint: "scripts/build.mjs" }],
    ["skill run with non-script entrypoint", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.exe" }],
    ["skill run with absolute entrypoint", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "/tmp/build.mjs" }],
    ["skill run with uppercase revision", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64.toUpperCase(), entrypoint: "scripts/build.mjs" }],
    ["skill run with escaping resource", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs", resources: ["../SKILL.md"] }],
    ["skill run with unknown runtime", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs", runtime: "deno" }],
    ["skill run with oversized timeout", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs", timeout: 601 }],
    ["skill run with non-string args", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs", args: [1] }],
    ["install status without operation", "suite_package_status", {}],
    ["install status with bad operation", "suite_package_status", { operationId: "op 1" }],
    ["attach without storage ref", "authoring_attach_image", { attachmentId: "attachment-1" }],
    ["attach with mixed source modes", "authoring_attach_image", { path: "/tmp/image.png", attachmentId: "attachment-1", storageRef: "chat/attachments/s1/attachment-1.png" }],
    ["attach with only storage ref", "authoring_attach_image", { storageRef: "chat/attachments/s1/attachment-1.png" }],
    ["attach empty external path", "authoring_attach_image", { path: "" }],
    ["attach with control chars", "authoring_attach_image", { attachmentId: "attachment-1", storageRef: "chat/attachments/s1/a\u0000.png" }],
    ["skill run with escaping input", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs", inputs: ["authoring/inputs/../x.png"] }],
    ["skill run with foreign input", "skill_run", { skillId: "builtin/zpet-character-production", revision: HEX64, entrypoint: "scripts/build.mjs", inputs: ["assets/x.png"] }],
  ])("rejects %s", (_label, name, value) => {
    expect(() => validateAppToolArguments(name, value)).toThrow("invalid-arguments");
  });
});

describe("app tool results", () => {
  it("accepts well-formed success payloads and keeps failures two-key", () => {
    expect(validateAppToolResult("suite_list", { ok: true, code: "ok", suites: [] })).toEqual({ ok: true, code: "ok", suites: [] });
    expect(validateAppToolResult("suite_list", { ok: false, code: "private-app-data" })).toEqual({ ok: false, code: "private-app-data" });
    expect(validateAppToolResult("suite_package_select", {
      ok: true, code: "ok", requestId: "req-1", sourceKind: "zpet", payloadBytes: 4096, payloadSha256: HEX64,
    })).toMatchObject({ requestId: "req-1", sourceKind: "zpet" });
    expect(validateAppToolResult("suite_package_preview_install", {
      ok: true, code: "ok", requestId: "req-1", suiteId: "imported-1", suiteName: "Firefly", assetCount: 3, routeCount: 2,
      personaImported: false, knowledgeSkillImported: false, interactionOrigin: "hatch-profile",
      interactionRoutes: [{ token: "pet-click.body", actionGroupId: null }],
      risks: ["new-suite"],
    })).toMatchObject({ suiteId: "imported-1" });
    expect(validateAppToolResult("suite_package_install", {
      ok: true, code: "ok", operationId: "op-1", requestId: "req-1", status: "committed",
      suiteId: "imported-1", suiteName: "Firefly", assetCount: 3,
    })).toMatchObject({ status: "committed" });
    expect(validateAppToolResult("suite_package_install", {
      ok: true, code: "ok", operationId: "op-1", requestId: null, status: "pending",
      suiteId: null, suiteName: null, assetCount: null,
    })).toMatchObject({ status: "pending" });
    expect(validateAppToolResult("suite_package_upgrade", {
      ok: true, code: "ok", operationId: "op-up", operationKind: "upgrade", requestId: "req-1", status: "pending",
      suiteId: null, suiteName: null, assetCount: null,
    })).toMatchObject({ operationKind: "upgrade", status: "pending" });
    expect(validateAppToolResult("suite_package_restore", {
      ok: true, code: "ok", operationId: "op-restore", operationKind: "restore", requestId: null, status: "committed",
      suiteId: "suite-1", suiteName: "Pet", assetCount: 0,
    })).toMatchObject({ operationKind: "restore", status: "committed" });
    expect(validateAppToolResult("suite_package_inspect", {
      ok: true, code: "ok", requestId: "req-1", packageName: "Firefly", packageId: "sha256-abc", author: "Z-Pet Hatch", version: null,
      assetCount: 17, routeCount: 14, personaSummary: null, interactionOrigin: "hatch-default", interactionRoutes: [], warnings: [],
    })).toMatchObject({ assetCount: 17 });
    expect(validateAppToolResult("skills_list", {
      ok: true, code: "ok", externalDiscovery: false,
      skills: [{ skillId: "builtin/zpet-character-production", name: "zpet-character-production", description: "Hatch.", sourceKind: "builtin", diagnostic: "ready", hasScripts: false }],
      sources: [{ sourceId: "builtin", label: "builtin", kind: "builtin", path: "", enabled: true, state: "ready" }],
    })).toMatchObject({ externalDiscovery: false });
    expect(validateAppToolResult("skills_load", skillLoadResult())).toMatchObject({ skillId: "builtin/zpet-guide", bodyTruncated: false });
    expect(validateAppToolResult("skills_load", skillLoadResult({ body: "界", bodyTruncated: true, nextOffset: 3 }))).toMatchObject({ body: "界", nextOffset: 3 });
    const largeBody = "界".repeat(16_000);
    expect(validateAppToolResult("skills_load", skillLoadResult({ body: largeBody })).body).toBe(largeBody);
    const oversized = { ok: false, code: "skill-too-large", entryBytes: 270_000, maxEntryBytes: 256 * 1024 };
    expect(validateAppToolResult("skills_load", oversized)).toEqual(oversized);
    expect(validateAppToolResult("skills_load", { ok: false, code: "skill-not-ready" })).toEqual({ ok: false, code: "skill-not-ready" });
    expect(validateAppToolResult("skills_read_reference", {
      ok: true, code: "ok", skillId: "builtin/zpet-guide", path: "references/app-operations.md", fingerprint: HEX64,
      hash: HEX64, content: "# Operations\n", totalLines: 1, nextOffset: null, truncated: false,
    })).toMatchObject({ path: "references/app-operations.md", hash: HEX64 });
    expect(validateAppToolResult("skills_read_reference", { ok: false, code: "reference-changed" })).toEqual({ ok: false, code: "reference-changed" });
    expect(validateAppToolResult("skills_set_external_discovery", { ok: true, code: "ok", externalDiscovery: true })).toMatchObject({ externalDiscovery: true });
    expect(validateAppToolResult("pet_hatch_start", { ok: true, code: "ok", taskId: "hatch-abc123", status: "queued", phase: "prepare", petName: "小宠" })).toMatchObject({ taskId: "hatch-abc123" });
    expect(validateAppToolResult("pet_hatch_status", {
      ok: true, code: "ok",
      task: { taskId: "hatch-abc123", status: "running", phase: "generate", petName: "小宠", interaction: { origin: "hatch-profile", upperBodyClick: "observe", forbiddenStates: ["shy"] }, progress: { stage: "generate" }, failure: null, artifact: { kind: "zpet-package", available: false, hasPreview: false } },
    })).toMatchObject({ ok: true });
    expect(validateAppToolResult("pet_hatch_prepare_install", {
      ok: true, code: "ok", requestId: "req-1", sourceKind: "zpet", payloadBytes: 4096, payloadSha256: HEX64,
    })).toMatchObject({ requestId: "req-1" });
  });

  describe("authoring readiness shared fixture v1", () => {
    it("accepts the contract example result", () => {
      expect(validateAppToolResult("authoring_check", authoringFixture.resultExample))
        .toMatchObject({ readinessVersion: authoringFixture.version });
    });

    it.each(authoringFixture.invalidResults.map((entry) => [entry.id, entry.result]))
      ("rejects %s", (_id, result) => {
        expect(() => validateAppToolResult("authoring_check", result)).toThrow("invalid-tool-result");
      });

    it("keeps the phase order frozen with the contract", () => {
      expect(authoringFixture.resultExample.phases.map((phase) => phase.phase))
        .toEqual(authoringFixture.phases.map((phase) => phase.phase));
    });
  });

  describe("authoring attachment results", () => {
    const attached = (overrides = {}) => ({
      ok: true, code: "ok", attachmentId: "attachment-1",
      artifactPath: "authoring/inputs/attachment-1.png", sha256: "a".repeat(64), bytes: 1024, mediaType: "image/png",
      ...overrides,
    });

    it("accepts a bounded image artifact", () => {
      expect(validateAppToolResult("authoring_attach_image", attached())).toMatchObject({ attachmentId: "attachment-1" });
    });

    it.each([
      ["escaping artifact path", attached({ artifactPath: "authoring/inputs/../secret.png" })],
      ["absolute artifact path", attached({ artifactPath: "/tmp/attachment-1.png" })],
      ["unknown media type", attached({ mediaType: "image/gif" })],
      ["empty bytes", attached({ bytes: 0 })],
      ["short digest", attached({ sha256: "abc" })],
      ["base64 payload field", attached({ data: "iVBORw0KGgo=" })],
    ])("rejects %s", (_label, value) => {
      expect(() => validateAppToolResult("authoring_attach_image", value)).toThrow("invalid-tool-result");
    });
  });

  describe("install job status results", () => {
    const statusResult = (overrides = {}) => ({
      ok: true, code: "ok", operationId: "op-1", status: "pending-family",
      suiteId: null, suiteName: null, assetCount: null, errorCode: null, updatedAt: 1_760_000_000_000,
      ...overrides,
    });

    it("accepts committed, pending-family and failed jobs", () => {
      expect(validateAppToolResult("suite_package_status", statusResult({ status: "queued" }))).toMatchObject({ status: "queued" });
      expect(validateAppToolResult("suite_package_status", statusResult({
        status: "committed", suiteId: "suite-1", suiteName: "小宠", assetCount: 3,
      }))).toMatchObject({ suiteId: "suite-1" });
      expect(validateAppToolResult("suite_package_status", statusResult({ status: "failed", errorCode: "invalid-manifest" })))
        .toMatchObject({ errorCode: "invalid-manifest" });
    });

    it.each([
      ["unknown status", statusResult({ status: "installed" })],
      ["committed without suite facts", statusResult({ status: "committed" })],
      ["pending with suite facts", statusResult({ status: "queued", suiteId: "suite-1", suiteName: "x", assetCount: 1 })],
      ["payload path field", statusResult({ status: "queued", payloadPath: "/tmp/payload.zpet" })],
      ["bad error code charset", statusResult({ status: "failed", errorCode: "Invalid_Manifest" })],
    ])("rejects %s", (_label, value) => {
      expect(() => validateAppToolResult("suite_package_status", value)).toThrow("invalid-tool-result");
    });
  });

  describe("skill run results", () => {
    const skillRunResult = (overrides = {}) => ({
      ok: true, code: "ok", skillId: "builtin/zpet-character-production", revision: HEX64,
      runtime: "node", entrypoint: "scripts/build.mjs", runDirectory: "authoring/zpet-character-production-aaaaaaaa/1",
      exitCode: 0, durationMs: 1200, content: "built 产物.png\n", truncated: false, resourceCount: 2,
      ...overrides,
    });

    it("accepts completed runs and keeps failures two-key", () => {
      expect(validateAppToolResult("skill_run", skillRunResult())).toMatchObject({ exitCode: 0 });
      expect(validateAppToolResult("skill_run", skillRunResult({ exitCode: null }))).toMatchObject({ exitCode: null });
      expect(validateAppToolResult("skill_run", { ok: false, code: "managed-python-missing" }))
        .toEqual({ ok: false, code: "managed-python-missing" });
    });

    it.each([
      ["extra field", skillRunResult({ outputPath: "/tmp/x" })],
      ["system run directory", skillRunResult({ runDirectory: "/tmp/run" })],
      ["bad runtime", skillRunResult({ runtime: "deno" })],
      ["bad revision", skillRunResult({ revision: "zz" })],
      ["out of range exit code", skillRunResult({ exitCode: 300 })],
      ["non-integer duration", skillRunResult({ durationMs: "1200" })],
      ["control characters in content", skillRunResult({ content: "out\u0007" })],
    ])("rejects %s", (_label, value) => {
      expect(() => validateAppToolResult("skill_run", value)).toThrow("invalid-tool-result");
    });
  });

  it.each([
    ["extra success field", "suite_list", { ok: true, code: "ok", suites: [], extra: 1 }],
    ["missing success field", "suite_list", { ok: true, code: "ok" }],
    ["success without ok code", "suite_list", { ok: true, code: "listed", suites: [] }],
    ["failure with payload", "suite_list", { ok: false, code: "io-error", suites: [] }],
    ["bad code charset", "suite_list", { ok: false, code: "IO_Error" }],
    ["unknown tool result", "app.restart", { ok: true, code: "ok" }],
    ["bad entry shape", "suite_list", { ok: true, code: "ok", suites: [{ suiteId: "a" }] }],
    ["bad hash", "suite_package_select", { ok: true, code: "ok", requestId: "req-1", sourceKind: "zpet", payloadBytes: 1, payloadSha256: "zz" }],
    ["non-object", "suite_list", "ok"],
    ["bad skill entry field", "skills_list", { ok: true, code: "ok", externalDiscovery: false, skills: [{ skillId: "x", name: "x", description: "d", sourceKind: "builtin", diagnostic: "ready", hasScripts: false, extra: true }], sources: [] }],
    ["load non-ready skill", "skills_load", skillLoadResult({ diagnostic: "invalid-format" })],
    ["load unknown source", "skills_load", skillLoadResult({ sourceKind: "other" })],
    ["load without fingerprint", "skills_load", skillLoadResult({ fingerprint: null })],
    ["load without name", "skills_load", skillLoadResult({ name: null })],
    ["load oversized body", "skills_load", skillLoadResult({ body: "界".repeat(MAX_SKILL_BODY_BYTES) })],
    ["load decodable body exceeding the serialized limit", "skills_load", skillLoadResult({ body: "\\".repeat(40_000) })],
    ["load cursor before the first page ends", "skills_load", skillLoadResult({ body: "界", bodyTruncated: true, nextOffset: 2 })],
    ["load missing cursor", "skills_load", skillLoadResult({ bodyTruncated: true })],
    ["load entry limit without actual size", "skills_load", { ok: false, code: "skill-too-large", maxEntryBytes: 256 * 1024 }],
    ["load invalid body controls", "skills_load", skillLoadResult({ body: "guide\u0000text" })],
    ["load private path field", "skills_load", skillLoadResult({ directoryPath: "/private/skills/guide" })],
    ["reference result without continuation offset", "skills_read_reference", { ok: true, code: "ok", skillId: "builtin/zpet-guide", path: "references/app-operations.md", fingerprint: HEX64, hash: HEX64, content: "x", totalLines: 1, nextOffset: "2", truncated: true }],
    ["reference result path escape", "skills_read_reference", { ok: true, code: "ok", skillId: "builtin/zpet-guide", path: "references/../SKILL.md", fingerprint: HEX64, hash: HEX64, content: "x", totalLines: 1, nextOffset: null, truncated: false }],
    ["reference result excess lines", "skills_read_reference", { ok: true, code: "ok", skillId: "builtin/zpet-guide", path: "references/guide.md", fingerprint: HEX64, hash: HEX64, content: "x", totalLines: 100_000_001, nextOffset: null, truncated: false }],
    ["reference result uppercase root", "skills_read_reference", { ok: true, code: "ok", skillId: "builtin/zpet-guide", path: "References/guide.md", fingerprint: HEX64, hash: HEX64, content: "x", totalLines: 1, nextOffset: null, truncated: false }],
    ["reference result colon path", "skills_read_reference", { ok: true, code: "ok", skillId: "builtin/zpet-guide", path: "references/C:/guide.md", fingerprint: HEX64, hash: HEX64, content: "x", totalLines: 1, nextOffset: null, truncated: false }],
    ["reference result uppercase hash", "skills_read_reference", { ok: true, code: "ok", skillId: "builtin/zpet-guide", path: "references/guide.md", fingerprint: HEX64.toUpperCase(), hash: HEX64, content: "x", totalLines: 1, nextOffset: null, truncated: false }],
    ["load failure with payload", "skills_load", { ok: false, code: "skill-not-ready", body: "secret" }],
    ["skill set without boolean flag", "skills_set_external_discovery", { ok: true, code: "ok", externalDiscovery: "yes" }],
    ["hatch start with non-hatch task id", "pet_hatch_start", { ok: true, code: "ok", taskId: "task-1", status: "queued", phase: "prepare", petName: "x" }],
    ["hatch status with thin task", "pet_hatch_status", { ok: true, code: "ok", task: { taskId: "hatch-a" } }],
    ["hatch status with bad interaction origin", "pet_hatch_status", { ok: true, code: "ok", task: { taskId: "hatch-a", status: "running", phase: "qa", interaction: { origin: "user-profile" } } }],
    ["preview without interaction fields", "suite_package_preview_install", { ok: true, code: "ok", requestId: "req-1", suiteId: "imported-1", suiteName: "Firefly", assetCount: 3, routeCount: 2, personaImported: false, knowledgeSkillImported: false, risks: [] }],
    ["committed install without suite", "suite_package_install", { ok: true, code: "ok", operationId: "op-1", requestId: "req-1", status: "committed", suiteId: null, suiteName: null, assetCount: null }],
    ["pending install with suite", "suite_package_install", { ok: true, code: "ok", operationId: "op-1", requestId: "req-1", status: "pending", suiteId: "imported-1", suiteName: "Firefly", assetCount: 3 }],
    ["inspect with bad interaction route entry", "suite_package_inspect", { ok: true, code: "ok", requestId: "req-1", packageName: null, packageId: "sha256-abc", author: null, version: null, assetCount: 1, routeCount: 1, personaSummary: null, interactionOrigin: null, interactionRoutes: [{ token: "pet-click.head" }], warnings: [] }],
    ["hatch prepare with wrong kind", "pet_hatch_prepare_install", { ok: true, code: "ok", requestId: "r", sourceKind: "zip", payloadBytes: 1, payloadSha256: HEX64 }],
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
    expect(APP_TOOL_CONTRACT_VERSION).toBe(19);
    expect(tools.find((tool) => tool.name === "suite_package_select").parameters.properties.sourceKind.enum)
      .toEqual(["file", "directory"]);
    expect(tools.find((tool) => tool.name === "pet_hatch_retry").parameters.properties.retryKind.enum)
      .toContain("resume-submission");
    expect(APP_CAPABILITY).toContain("call skills_load directly with the skillId");
    expect(APP_CAPABILITY).toContain("skills_read_reference");
    expect(APP_CAPABILITY).toContain("a $name token is optional");
    expect(APP_CAPABILITY).toContain("authoring_check");
    expect(APP_CAPABILITY).toContain("pinned v2 assembler and canonical validator");
    // v15：切换与外部 Skill 源不再有确认卡，按明确指令直接执行（ZP-2026-0183）。
    expect(APP_CAPABILITY).toContain("suite_activate switches the active pet directly");
    expect(APP_CAPABILITY).toContain("skills_set_external_discovery applies an explicit owner instruction");
    expect(tools.find((tool) => tool.name === "suite_activate").description).not.toContain("confirmation");
    expect(tools.find((tool) => tool.name === "skills_set_external_discovery").description).not.toContain("host card");
  });
});


describe("suite-bound memory tool", () => {
  const success = (content = "") => ({ ok: true, code: "ok", content, revision: 3, used: Array.from(content).length, limit: 4000 });
  it("accepts exactly the fields for each operation and preserves Markdown", () => {
    for (const args of [
      { operation: "read" },
      { operation: "add", expectedRevision: 0, content: "# 偏好\n\n- 喝茶 🫖" },
      { operation: "patch", expectedRevision: 3, target: "喝茶", content: "喝水" },
      { operation: "patch", expectedRevision: 3, target: "喝茶", content: "" },
      { operation: "remove", expectedRevision: 3, target: "喝茶" },
    ]) expect(validateAppToolArguments("memory", args)).toEqual(args);
    expect(validateAppToolResult("memory", success("中文👩‍💻\n\n- 偏好"))).toMatchObject({ revision: 3, used: 11 });
    expect(validateAppToolResult("memory", success("🫖".repeat(4000))).used).toBe(4000);
  });
  it.each([
    { operation: "replace", expectedRevision: 1, content: "x" },
    { operation: "undo", expectedRevision: 1 },
    { operation: "read", suiteId: "other" },
    { operation: "read", path: "MEMORY.md" },
    { operation: "read", expectedRevision: 1 },
    { operation: "read", content: "x" },
    { operation: "add", content: "x" },
    { operation: "add", expectedRevision: -1, content: "x" },
    { operation: "add", expectedRevision: 0.5, content: "x" },
    { operation: "add", expectedRevision: 0, content: "  " },
    { operation: "add", expectedRevision: 0, content: "x", target: "x" },
    { operation: "add", expectedRevision: 0, content: "🫖".repeat(4001) },
    { operation: "add", expectedRevision: 0, content: "\ud800" },
    { operation: "patch", expectedRevision: 0, target: " ", content: "x" },
    { operation: "remove", expectedRevision: 0, target: "x", content: "x" },
    { operation: "remove", expectedRevision: 0, target: "" },
  ])("rejects unsupported or ambiguous memory shape %#", (args) => {
    expect(() => validateAppToolArguments("memory", args)).toThrow("invalid-arguments");
  });
  it("rejects malformed snapshots and does not accept undo/private metadata", () => {
    for (const result of [
      { ...success(), suiteId: "other" }, { ...success(), canUndo: true },
      { ...success("🫖"), used: 2 }, { ...success(), limit: 600 },
      { ...success(), revision: -1 }, { ...success(), content: "\ud800", used: 1 },
      success("x".repeat(4001)), { ok: false, code: "memory-conflict", content: "private" },
    ]) expect(() => validateAppToolResult("memory", result)).toThrow("invalid-tool-result");
  });
  it("shares app tool budgets/executor in text and image rounds", async () => {
    const calls = [];
    const tool = appTools(async (name, args) => { calls.push({ name, args }); return success(); }).find((tool) => tool.name === "memory");
    expect(tool.executionMode).toBe("sequential");
    expect(tool.replay).toBe("never");
    await tool.execute("call-1", { operation: "read" });
    expect(calls).toEqual([{ name: "memory", args: { operation: "read" } }]);
    expect(APP_CAPABILITY).toContain("not chat messages, the last undo copy or existing backups");
  });
});
