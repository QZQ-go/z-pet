import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, runTurn } from "./pi/agent.mjs";
import {
  PI_IMAGE_TOKEN, PI_IMAGE_MAIN, PI_IMAGE_VISION, PI_IMAGE_MESSAGES,
  PI_IMAGE_REPLIES, PI_IMAGE_ANALYSIS, startPiImageWebviewFixture,
  createPiImageObservationChecks,
} from "./pi-image-webview-fixture.mjs";

// A real 1 x 1 PNG. It is deliberately synthetic and never a user's image.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4o6z8HwAFIwIiBNSSngAAAABJRU5ErkJggg==";
const IMAGE_HASH = createHash("sha256").update(Buffer.from(PNG, "base64")).digest("hex");
const EXTERNAL = "/outside/验收 外部图片.png";
const PRIVATE = '/private/私有 样本.png';
const WORKSPACE = "/workspace/assistant/suite/workspace";
const ATTACHMENT_REF = "zpet-attachment:session-test/image-test";
const servers = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((server) => server.close())); });
async function fixture() {
  const server = await startPiImageWebviewFixture({ externalPath: EXTERNAL, privatePath: PRIVATE, workspacePath: WORKSPACE, imageHash: IMAGE_HASH });
  servers.push(server);
  return server;
}
function input(server, scenario, patch = {}) {
  const direct = scenario === "direct";
  return {
    version: PROTOCOL_VERSION,
    providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", apiFormat: "openai-chat-completions", credentialPolicy: "required",
    model: direct ? PI_IMAGE_VISION : PI_IMAGE_MAIN, apiKey: PI_IMAGE_TOKEN, baseUrl: `${server.origin}/v1`,
    assistantContext: "Workspace: /workspace",
    fileTools: true, imageTools: direct, imageAnalysis: !direct,
    webSearch: false, petFeedback: false, appTools: false,
    messages: [{ role: "user", content: PI_IMAGE_MESSAGES[scenario] }],
    ...patch,
  };
}
function result(path, analysis) {
  return {
    ok: true, code: analysis ? "analyzed" : "viewed", path,
    mimeType: "image/png", hash: IMAGE_HASH, bytes: Buffer.from(PNG, "base64").length, width: 1, height: 1,
    ...(analysis ? { analysis } : {}),
  };
}
function executor(server, scenario, signal) {
  return async (name, args) => {
    if (scenario === "direct") {
      expect(name).toBe("view_image");
      expect(args).toEqual({ path: "验收 样本.png" });
      return { result: result(args.path), image: { mimeType: "image/png", data: PNG } };
    }
    expect(name).toBe("analyze_image");
    expect(args).toEqual({
      path: scenario === "external" ? EXTERNAL : scenario === "private" ? PRIVATE : scenario === "attachment" ? ATTACHMENT_REF : "验收 样本.png",
      prompt: `请分析 ${PI_IMAGE_MESSAGES[scenario]}`,
    });
    if (scenario === "private") return { result: { ok: false, code: "private-app-data" } };
    const events = [];
    const terminal = await runTurn(input(server, scenario, {
      model: PI_IMAGE_VISION, fileTools: false, imageTools: false, imageAnalysis: false,
      messages: [{ role: "user", content: args.prompt, parts: [{ type: "text", text: args.prompt }, { type: "image", mimeType: "image/png", data: PNG }] }],
    }), (event) => events.push(event), { signal });
    if (terminal.type === "error") return { result: { ok: false, code: "cancelled" } };
    const analysis = events.map((event) => event.delta ?? "").join("");
    expect(analysis).toBe(PI_IMAGE_ANALYSIS);
    return { result: result(args.path, analysis) };
  };
}

describe("Pi image WebView loopback fixture", () => {
  it("drives the real Pi SDK through image projection, delegation, direct external access, private-path rejection, attachment and cancel", async () => {
    const server = await fixture();
    expect(new URL(server.origin).hostname).toBe("127.0.0.1");
    expect(await (await fetch(`${server.origin}/e2e-control/external-path`)).json()).toEqual({ path: EXTERNAL, privatePath: PRIVATE, workspacePath: WORKSPACE });
    expect(await (await fetch(`${server.origin}/e2e-control/status`)).json()).toEqual({ cancelVisionStarted: false, cancelVisionAborted: false });
    for (const scenario of ["direct", "delegate", "external", "private", "attachment"]) {
      const events = [];
      const request = scenario === "attachment"
        ? input(server, scenario, { messages: [{
            role: "user", content: PI_IMAGE_MESSAGES.attachment,
            parts: [{ type: "text", text: `${PI_IMAGE_MESSAGES.attachment}\n[图片附件 测试图（1x1）: ${ATTACHMENT_REF}]` }],
          }] })
        : input(server, scenario);
      await expect(runTurn(request, (event) => events.push(event), { executeTool: executor(server, scenario) })).resolves.toEqual({ type: "completed" });
      expect(events.map((event) => event.delta ?? "").join("")).toBe(PI_IMAGE_REPLIES[scenario]);
    }
    const controller = new AbortController();
    const pending = runTurn(input(server, "cancel"), () => {}, { signal: controller.signal, executeTool: executor(server, "cancel", controller.signal) });
    await expect.poll(() => server.getStatus().cancelVisionStarted).toBe(true);
    controller.abort();
    expect((await pending).type).toBe("error");
    await expect.poll(() => server.getObservations().find((entry) => entry.scenario === "cancel" && entry.modelId === PI_IMAGE_VISION)?.aborted).toBe(true);
    const observations = server.getObservations();
    expect(createPiImageObservationChecks("pi-responses-images-run", observations).filter((entry) => !entry.ok)).toEqual([]);
    expect((await (await fetch(`${server.origin}/e2e-control/status`)).json()).cancelVisionAborted).toBe(true);
    for (const mutate of [
      (entries) => { entries.find((entry) => entry.scenario === "direct" && entry.imageCount === 1).imageCount = 0; },
      (entries) => { entries.findLast((entry) => entry.scenario === "delegate" && entry.modelId === PI_IMAGE_MAIN).imageCount = 1; },
      (entries) => { entries.find((entry) => entry.scenario === "attachment" && entry.modelId === PI_IMAGE_MAIN).attachmentReferencePresent = false; },
      (entries) => { entries.find((entry) => entry.scenario === "delegate" && entry.modelId === PI_IMAGE_MAIN).analyzeImageToolPresent = false; },
      (entries) => { entries.push({ ...entries.find((entry) => entry.scenario === "external" && entry.modelId === PI_IMAGE_VISION), scenario: "private" }); },
      (entries) => { entries.find((entry) => entry.scenario === "cancel" && entry.modelId === PI_IMAGE_VISION).aborted = false; },
    ]) {
      const altered = structuredClone(observations);
      mutate(altered);
      expect(createPiImageObservationChecks("pi-responses-images-run", altered).some((entry) => !entry.ok)).toBe(true);
    }
    expect(server.getDroppedObservationCount()).toBe(0);
    expect(observations.filter((entry) => entry.imageCount === 1).every((entry) => entry.imageSha256 === IMAGE_HASH)).toBe(true);
    const serialized = JSON.stringify(observations);
    for (const sensitive of [PI_IMAGE_TOKEN, PNG, EXTERNAL, ATTACHMENT_REF, ...Object.values(PI_IMAGE_MESSAGES), ...Object.values(PI_IMAGE_REPLIES), PI_IMAGE_ANALYSIS]) {
      expect(serialized).not.toContain(sensitive);
    }
    expect(observations).toHaveLength(15);
  }, 20_000);

  it("rejects wrong routes, malformed contracts and credentials without reflecting request data", async () => {
    const server = await fixture();
    const send = (body, token = PI_IMAGE_TOKEN, path = "/v1/chat/completions") => fetch(`${server.origin}${path}`, {
      method: "POST", headers: { authorization: `Bearer ${token}` }, body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const body = { model: PI_IMAGE_MAIN, stream: true, messages: [{ role: "user", content: PI_IMAGE_MESSAGES.delegate }], tools: [{ type: "function", function: { name: "analyze_image" } }] };
    expect((await send(body, "not-a-token")).status).toBe(401);
    expect((await send(body, PI_IMAGE_TOKEN, "/v1/responses")).status).toBe(404);
    expect((await send("{" )).status).toBe(400);
    expect((await send({ ...body, model: `other-model-${PI_IMAGE_TOKEN}` })).status).toBe(400);
    expect((await send({ ...body, stream: false })).status).toBe(400);
    expect((await send({ ...body, messages: [{ role: "user", content: PI_IMAGE_MESSAGES.attachment }] })).status).toBe(400);
    expect((await send({ ...body, messages: [{ role: "user", content: "unknown synthetic prompt" }] })).status).toBe(400);
    const serialized = JSON.stringify(server.getObservations());
    expect(serialized).not.toContain(PI_IMAGE_TOKEN);
    expect(serialized).not.toContain("unknown synthetic prompt");
    expect(createPiImageObservationChecks("pi-responses-images-run", server.getObservations()).some((entry) => !entry.ok)).toBe(true);
  });

  it("requires a silent reopen and rejects missing pixels or accidental denial delegation", () => {
    expect(createPiImageObservationChecks("pi-responses-images-reopen", []).every((entry) => entry.ok)).toBe(true);
    expect(createPiImageObservationChecks("pi-responses-images-reopen", [{ scenario: "delegate" }]).every((entry) => entry.ok)).toBe(false);
    expect(createPiImageObservationChecks("pi-responses-images-run", []).every((entry) => entry.ok)).toBe(false);
  });
});
