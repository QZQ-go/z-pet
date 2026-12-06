// Deterministic, loopback-only Chat Completions fixture for the ZP-2026-0159
// image WebView acceptance.  The fixture deliberately keeps provider bodies
// out of its public observations: only wire shape and bounded hashes cross the
// runner boundary.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

// Assemble the synthetic token so a literal cannot be found in a bundled
// WebView cache.  It is a fixture switch, never a real provider credential.
export const PI_IMAGE_TOKEN = ["zpet", "pi", "images", "e2e", "token"].join("-");
export const PI_IMAGE_MAIN = "pi-image-main";
export const PI_IMAGE_VISION = "pi-image-vision";
export const PI_IMAGE_MESSAGES = Object.freeze({
  direct: "Pi image WebView direct",
  delegate: "Pi image WebView delegate",
  external: "Pi image WebView external",
  private: "Pi image WebView private",
  cancel: "Pi image WebView cancel",
  attachment: "Pi image WebView attachment",
});
export const PI_IMAGE_REPLIES = Object.freeze({
  direct: "图片内容已读取。",
  delegate: "委托模型已完成图片分析。",
  external: "已完成外部图片分析。",
  private: "应用私有图片无法访问。",
  cancel: "图片分析已停止。",
  attachment: "附件图片分析已完成。",
});
export const PI_IMAGE_ANALYSIS = "图像分析完成：测试图像可读。";
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_OBSERVATIONS = 96;

function sse(payload) { return `data: ${JSON.stringify(payload)}\n\n`; }
function textStream(text, { omitTerminal = false } = {}) {
  return sse({ choices: [{ delta: { content: text }, finish_reason: null }] })
    + (omitTerminal ? "" : sse({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "data: [DONE]\n\n");
}
function toolStream(name, args) {
  const call = { index: 0, id: `call-${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } };
  return sse({ choices: [{ delta: { tool_calls: [call] }, finish_reason: null }] })
    + sse({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }) + "data: [DONE]\n\n";
}

function bodyText(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(bodyText).join(" ");
  if (value && typeof value === "object") return bodyText(value.content ?? value.text ?? value.input ?? "");
  return "";
}

function requestText(body) {
  return bodyText((Array.isArray(body?.messages) ? body.messages : []).map((message) => message?.content ?? ""));
}

function scenarioForText(text) {
  const found = Object.entries(PI_IMAGE_MESSAGES)
    .map(([scenario, message]) => ({ scenario, offset: text.lastIndexOf(message) }))
    .filter((entry) => entry.offset >= 0)
    .sort((a, b) => b.offset - a.offset);
  return found[0]?.scenario ?? null;
}

function imageBytes(body) {
  let count = 0;
  let digest = null;
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (value.type === "image_url" && typeof value.image_url?.url === "string") {
      const match = value.image_url.url.match(/^data:[^;]+;base64,(.+)$/);
      if (match) {
        count += 1;
        try { digest = createHash("sha256").update(Buffer.from(match[1], "base64")).digest("hex"); } catch { /* bounded fact only */ }
      }
    }
    if (Array.isArray(value)) value.forEach(walk);
    else Object.values(value).forEach(walk);
  };
  walk(body?.messages);
  return { count, digest };
}

function toolResults(body) {
  return (Array.isArray(body?.messages) ? body.messages : [])
    .filter((message) => message?.role === "tool")
    .map((message) => {
      const raw = typeof message.content === "string" ? message.content : bodyText(message.content);
      try { return JSON.parse(raw); } catch { return { ok: false, code: raw.includes("private-app-data") ? "private-app-data" : "malformed" }; }
    });
}

function scenarioFromBody(body) {
  const direct = scenarioForText(requestText(body));
  if (direct) return direct;
  const results = toolResults(body);
  if (results.some((result) => result?.code === "private-app-data")) return "private";
  return null;
}

function controlledAttachmentReference(text) {
  return text.match(/zpet-attachment:[A-Za-z0-9._-]{1,128}\/[A-Za-z0-9._-]{1,128}/)?.[0] ?? null;
}

function safeModel(model) { return [PI_IMAGE_MAIN, PI_IMAGE_VISION].includes(model) ? model : "unknown"; }

/**
 * Start a deterministic provider. `externalPath` is only used in the tool
 * call arguments; it is intentionally absent from observations and reports.
 */
export async function startPiImageWebviewFixture({ externalPath = "/outside/验收 样本.png", privatePath = "/private/私有 样本.png", workspacePath = "/workspace" } = {}) {
  const observations = [];
  const sockets = new Set();
  let dropped = 0;
  let sequence = 0;
  let cancelVisionStarted = false;
  let closed = false;
  const status = () => ({
    cancelVisionStarted,
    cancelVisionAborted: observations.some((entry) => entry.scenario === "cancel" && entry.modelId === PI_IMAGE_VISION && entry.aborted),
  });
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method === "GET" && ["/e2e-control/external-path", "/e2e-control/status"].includes(url.pathname) && !url.search) {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" });
      response.end(JSON.stringify(url.pathname.endsWith("external-path")
        ? { path: externalPath, privatePath, workspacePath }
        : status()));
      return;
    }
    const observation = {
      sequence: observations.length + dropped + 1,
      requestStartOrder: ++sequence,
      requestStartedAtMs: Date.now(),
      method: request.method === "POST" ? "POST" : "other",
      path: url.pathname === "/v1/chat/completions" ? "/v1/chat/completions" : "other",
      queryPresent: Boolean(url.search),
      scenario: "unknown",
      modelId: null,
      authorization: request.headers.authorization ? "present" : "absent",
      authorizationValid: request.headers.authorization === `Bearer ${PI_IMAGE_TOKEN}`,
      roleCount: null,
      toolCount: null,
      analyzeImageToolPresent: false,
      viewImageToolPresent: false,
      imageCount: null,
      imageSha256: null,
      attachmentReferencePresent: false,
      toolResultOk: null,
      toolResultCode: null,
      analysisMarker: false,
      status: null,
      termination: "pending",
      aborted: false,
    };
    if (observations.length < MAX_OBSERVATIONS) observations.push(observation); else dropped += 1;
    response.on("close", () => {
      if (!response.writableEnded) {
        observation.aborted = true;
        observation.termination = "client-aborted";
        observation.abortOrder = ++sequence;
        observation.abortedAtMs = Date.now();
      }
    });
    const error = (status, code) => {
      observation.status = status;
      observation.termination = "http-error";
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { type: "fixture_error", code, message: "Synthetic fixture rejection" } }));
    };
    try {
      if (request.method !== "POST" || url.pathname !== "/v1/chat/completions" || url.search) {
        request.resume(); error(404, "unexpected-route"); return;
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of request) {
        bytes += chunk.length;
        if (bytes > MAX_BODY_BYTES) { error(413, "body-too-large"); request.destroy(); return; }
        chunks.push(chunk);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { error(400, "invalid-json"); return; }
      const text = requestText(body);
      const bodyScenario = scenarioFromBody(body);
      const image = imageBytes(body);
      observation.modelId = safeModel(body?.model);
      observation.roleCount = Array.isArray(body?.messages) ? body.messages.length : null;
      observation.toolCount = Array.isArray(body?.tools) ? body.tools.length : (body?.tools === undefined ? 0 : null);
      const toolNames = Array.isArray(body?.tools) ? body.tools.map((tool) => tool?.function?.name) : [];
      observation.analyzeImageToolPresent = toolNames.includes("analyze_image");
      observation.viewImageToolPresent = toolNames.includes("view_image");
      observation.imageCount = image.count;
      observation.imageSha256 = image.digest;
      observation.attachmentReferencePresent = controlledAttachmentReference(text) !== null;
      const results = toolResults(body);
      const latestResult = results.at(-1);
      if (latestResult && typeof latestResult.ok === "boolean") observation.toolResultOk = latestResult.ok;
      if (["viewed", "analyzed", "private-app-data"].includes(latestResult?.code)) observation.toolResultCode = latestResult.code;
      else if (latestResult) observation.toolResultCode = "unexpected";
      observation.analysisMarker = text.includes(PI_IMAGE_ANALYSIS) || results.some((result) => typeof result?.analysis === "string");
      if (!observation.authorizationValid) { error(401, "invalid-credential"); return; }
      if (observation.modelId !== PI_IMAGE_MAIN && observation.modelId !== PI_IMAGE_VISION) { error(400, "unexpected-model"); return; }
      if (typeof body?.stream !== "boolean" || body.stream !== true) { error(400, "stream-required"); return; }
      if (observation.modelId === PI_IMAGE_VISION && observation.toolCount === 0) {
        const visionScenario = bodyScenario;
        if (!["delegate", "external", "cancel", "attachment"].includes(visionScenario) || image.count !== 1) { error(400, "unexpected-analysis-request"); return; }
        observation.scenario = visionScenario;
        observation.status = 200;
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        if (visionScenario === "cancel") {
          cancelVisionStarted = true;
          observation.termination = "stream-hung";
          response.write(textStream("分析进行中", { omitTerminal: true }));
          return;
        }
        observation.termination = "completed";
        response.end(textStream(PI_IMAGE_ANALYSIS));
        return;
      }
      const scenario = bodyScenario ?? (results.length ? "delegate" : null);
      observation.scenario = scenario ?? "unknown";
      if (!scenario) { error(400, "unknown-scenario"); return; }
      if (scenario === "direct" ? observation.modelId !== PI_IMAGE_VISION || !observation.viewImageToolPresent
        : observation.modelId !== PI_IMAGE_MAIN || !observation.analyzeImageToolPresent || observation.viewImageToolPresent || image.count !== 0) {
        error(400, "unexpected-route-contract"); return;
      }
      if (scenario === "direct" && results.length === 0) {
        observation.status = 200; observation.termination = "completed";
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        response.end(toolStream("view_image", { path: "验收 样本.png" }));
        return;
      }
      if (["delegate", "external", "private", "cancel", "attachment"].includes(scenario) && results.length === 0) {
        const path = scenario === "external" ? externalPath : scenario === "private" ? privatePath
          : scenario === "attachment" ? controlledAttachmentReference(text) : "验收 样本.png";
        if (!path) { error(400, "attachment-reference-required"); return; }
        observation.status = 200; observation.termination = "completed";
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        response.end(toolStream("analyze_image", { path, prompt: `请分析 ${PI_IMAGE_MESSAGES[scenario]}` }));
        return;
      }
      observation.status = 200; observation.termination = "completed";
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      response.end(textStream(PI_IMAGE_REPLIES[scenario]));
    } catch {
      if (!response.headersSent && !response.destroyed) error(400, "request-read-failed");
    }
  });
  server.on("connection", (socket) => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => { server.removeListener("error", reject); resolve(); });
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    getObservations: () => observations.map((entry) => ({ ...entry })),
    getDroppedObservationCount: () => dropped,
    getStatus: status,
    async close() {
      if (closed) return;
      closed = true;
      await new Promise((resolve, reject) => {
        server.close((err) => err ? reject(err) : resolve());
        for (const socket of sockets) socket.destroy();
      });
    },
  };
}

function check(id, ok, expected, actual) {
  return { id, ok, ...(expected === undefined ? {} : { expected }), ...(actual === undefined ? {} : { actual }) };
}

/** Runner-side structural checks; values contain no request body or path. */
export function createPiImageObservationChecks(action, entries) {
  if (action === "pi-responses-images-reopen") return [check("fixture:no-generated-requests", entries.length === 0, 0, entries.length)];
  const checks = [
    check("fixture:exact-request-count", entries.length === 15, 15, entries.length),
    check("fixture:loopback-chat-completions-only", entries.length > 0 && entries.every((entry) => entry.method === "POST" && entry.path === "/v1/chat/completions" && !entry.queryPresent), true),
    check("fixture:auth-present-and-valid", entries.length > 0 && entries.every((entry) => entry.authorizationValid === true), true),
  ];
  for (const scenario of Object.keys(PI_IMAGE_MESSAGES)) {
    const found = entries.filter((entry) => entry.scenario === scenario);
    checks.push(check(`fixture:${scenario}-observed`, found.length >= 1, true, found.length));
    if (!found.length) continue;
    const main = found.filter((entry) => entry.modelId === PI_IMAGE_MAIN);
    const vision = found.filter((entry) => entry.modelId === PI_IMAGE_VISION);
    if (scenario === "direct") {
      checks.push(check("fixture:direct-second-request-carries-pixels", found.length === 2 && found[0].imageCount === 0
        && found[1].imageCount === 1 && /^[a-f0-9]{64}$/.test(found[1].imageSha256 ?? "") && found[1].toolResultCode === "viewed", true));
      checks.push(check("fixture:direct-main-is-vision-route", vision.length === 2 && main.length === 0 && vision.every((entry) => entry.toolCount > 0 && entry.viewImageToolPresent), true));
    } else if (scenario === "private") {
      checks.push(check("fixture:private-no-vision-request", vision.length === 0 && main.length === 2 && main.every((entry) => entry.analyzeImageToolPresent), true));
      checks.push(check("fixture:private-path-error", found.some((entry) => entry.toolResultCode === "private-app-data" && entry.toolResultOk === false), true));
    } else if (scenario === "cancel") {
      checks.push(check("fixture:cancel-client-aborted", main.length === 1 && main[0].analyzeImageToolPresent && vision.length === 1 && vision[0].aborted === true
        && vision[0].termination === "client-aborted" && Number.isSafeInteger(vision[0].abortOrder), true));
    } else {
      checks.push(check(`fixture:${scenario}-vision-route`, vision.length === 1 && main.length === 2 && vision[0].toolCount === 0
        && main.every((entry) => entry.analyzeImageToolPresent), true));
      checks.push(check(`fixture:${scenario}-vision-carries-pixels`, Boolean(vision[0]?.imageCount === 1 && /^[a-f0-9]{64}$/.test(vision[0].imageSha256 ?? "")), true));
      checks.push(check(`fixture:${scenario}-main-second-request-text-only`, main.length === 2 && main.every((entry) => entry.imageCount === 0)
        && main[1].toolResultOk === true && main[1].toolResultCode === "analyzed" && main[1].analysisMarker === true, true));
      if (scenario === "attachment") checks.push(check("fixture:attachment-controlled-reference", main[0]?.attachmentReferencePresent === true
        && vision[0]?.attachmentReferencePresent === false && main.every((entry) => entry.imageCount === 0), true));
    }
  }
  checks.push(check("fixture:all-requests-expected-lifecycle", entries.every((entry) => entry.status === 200
    && (entry.scenario === "cancel" && entry.modelId === PI_IMAGE_VISION ? entry.termination === "client-aborted" : entry.termination === "completed")), true));
  return checks;
}
