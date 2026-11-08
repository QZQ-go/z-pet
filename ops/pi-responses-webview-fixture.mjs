// Deterministic, loopback-only input to the real bundled Pi Responses SDK.
// Never retain request bodies, authorization values, or provider response text.
import { createServer } from "node:http";
import { responsesTextStream } from "./pi/responses-fixture.mjs";

export const PI_RESPONSES_FIXTURE_TOKEN = "zpet-pi-responses-e2e-token";
export const PI_RESPONSES_FIXTURE_MODEL = "pi-responses-model";
export const PI_RESPONSES_FIXTURE_MESSAGES = Object.freeze({
  chat: "Pi Responses WebView hello",
  cancel: "Pi Responses WebView cancel",
  failure: "Pi Responses WebView failure",
});
export const PI_RESPONSES_FIXTURE_REPLY = "链路已接通 😊";
export const PI_RESPONSES_FIXTURE_TITLE = "Responses 链路验收";
export const PI_RESPONSES_FIXTURE_PARTIAL = "取消前的部分回复";
const PROBE_PROMPT = "Reply with a short confirmation.";
const TITLE_PROMPT = "请为下面这段聊天生成一个短标题。";
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_OBSERVATIONS = 64;

function itemText(item) {
  if (typeof item?.content === "string") return item.content;
  return Array.isArray(item?.content)
    ? item.content.filter((part) => typeof part?.text === "string").map((part) => part.text).join("") : "";
}

export function classifyPiResponsesRequest(body) {
  const input = Array.isArray(body?.input) ? body.input : [];
  if (input.some((item) => ["system", "developer"].includes(item?.role) && itemText(item).startsWith(TITLE_PROMPT))) return "title";
  if (input.length === 1 && input[0]?.role === "user" && itemText(input[0]) === PROBE_PROMPT) return "probe";
  const userText = itemText(input.findLast((item) => item?.role === "user"));
  return Object.entries(PI_RESPONSES_FIXTURE_MESSAGES).find(([, text]) => text === userText)?.[0] ?? "unknown";
}

function safeFact(value, limit = 256) {
  return typeof value === "string" ? value.replaceAll(PI_RESPONSES_FIXTURE_TOKEN, "[redacted]").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, limit) : null;
}

export async function startPiResponsesWebviewFixture() {
  const observations = [];
  const sockets = new Set();
  let droppedObservations = 0;
  let lifecycleSequence = 0;
  let closed = false;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const observation = {
      sequence: observations.length + droppedObservations + 1,
      requestStartOrder: ++lifecycleSequence, requestStartedAtMs: Date.now(),
      method: safeFact(request.method, 16), path: safeFact(url.pathname), queryPresent: Boolean(url.search),
      scenario: "unknown", modelId: null, stream: null, store: null, maxOutputTokens: null,
      authorization: request.headers.authorization ? "present" : "absent",
      authorizationValid: request.headers.authorization === `Bearer ${PI_RESPONSES_FIXTURE_TOKEN}`,
      inputCount: null, toolCount: null, minimalProbeInput: false,
      status: null, termination: "pending", aborted: false,
    };
    if (observations.length < MAX_OBSERVATIONS) observations.push(observation);
    else droppedObservations++;
    response.on("close", () => {
      if (!response.writableEnded) {
        observation.aborted = true; observation.termination = "client-aborted";
        observation.abortOrder = ++lifecycleSequence; observation.abortedAtMs = Date.now();
      }
    });
    const finishJson = (status, code) => {
      observation.status = status; observation.termination = "http-error";
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { type: "fixture_error", code, message: "Synthetic fixture rejection" } }));
    };
    try {
      if (request.method !== "POST" || url.pathname !== "/v1/responses" || url.search) {
        request.resume(); finishJson(404, "unexpected-route"); return;
      }
      const bodyChunks = [];
      let bytes = 0;
      for await (const chunk of request) {
        bytes += chunk.length;
        if (bytes > MAX_BODY_BYTES) { finishJson(413, "body-too-large"); request.destroy(); return; }
        bodyChunks.push(chunk);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(bodyChunks).toString("utf8")); } catch { finishJson(400, "invalid-json"); return; }
      observation.scenario = classifyPiResponsesRequest(body);
      observation.modelId = safeFact(body?.model);
      observation.stream = typeof body?.stream === "boolean" ? body.stream : null;
      observation.store = typeof body?.store === "boolean" ? body.store : null;
      observation.maxOutputTokens = Number.isSafeInteger(body?.max_output_tokens) ? body.max_output_tokens : null;
      observation.inputCount = Array.isArray(body?.input) ? body.input.length : null;
      observation.toolCount = body?.tools === undefined ? 0 : Array.isArray(body.tools) ? body.tools.length : null;
      observation.minimalProbeInput = observation.scenario === "probe" && observation.inputCount === 1;
      if (!observation.authorizationValid) { finishJson(401, "invalid-credential"); return; }
      if (observation.modelId !== PI_RESPONSES_FIXTURE_MODEL || observation.stream !== true || observation.store !== false
        || !Number.isSafeInteger(observation.maxOutputTokens) || observation.maxOutputTokens < 16 || observation.maxOutputTokens > 8192
        || observation.scenario === "unknown"
        || (["probe", "title"].includes(observation.scenario) && observation.toolCount !== 0)
        || (observation.scenario === "probe" && observation.maxOutputTokens !== 16)) {
        finishJson(400, "unexpected-request-contract"); return;
      }
      if (observation.scenario === "failure") { finishJson(503, "provider-unavailable"); return; }
      observation.status = 200;
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      if (observation.scenario === "cancel") {
        observation.termination = "stream-hung";
        response.write(responsesTextStream(PI_RESPONSES_FIXTURE_PARTIAL, { omitTerminal: true }));
        return;
      }
      observation.termination = "completed";
      const text = observation.scenario === "title" ? PI_RESPONSES_FIXTURE_TITLE
        : observation.scenario === "probe" ? "ok" : PI_RESPONSES_FIXTURE_REPLY;
      response.end(responsesTextStream(text));
    } catch {
      if (!response.headersSent && !response.destroyed) finishJson(400, "request-read-failed");
    }
  });
  server.on("connection", (socket) => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
  await new Promise((resolve, reject) => {
    server.once("error", reject); server.listen(0, "127.0.0.1", () => { server.removeListener("error", reject); resolve(); });
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    getObservations: () => observations.map((entry) => ({ ...entry })),
    getDroppedObservationCount: () => droppedObservations,
    async close() {
      if (closed) return; closed = true;
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        for (const socket of sockets) socket.destroy();
      });
    },
  };
}
