import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, runTurn } from "./pi/agent.mjs";
import { runProbe } from "./pi/probe-worker.mjs";
import { startPiResponsesWebviewFixture, PI_RESPONSES_FIXTURE_CHAT_OUTPUT_TOKENS, PI_RESPONSES_FIXTURE_MODEL, PI_RESPONSES_FIXTURE_TOKEN, PI_RESPONSES_FIXTURE_MESSAGES, PI_RESPONSES_FIXTURE_REPLY, PI_RESPONSES_FIXTURE_TITLE, PI_RESPONSES_FIXTURE_PARTIAL } from "./pi-responses-webview-fixture.mjs";
import { createPiResponsesObservationChecks } from "./run-pi-responses-webview-e2e.mjs";

const fixtures = [];
afterEach(async () => { await Promise.all(fixtures.splice(0).map((fixture) => fixture.close())); });
async function fixture() { const server = await startPiResponsesWebviewFixture(); fixtures.push(server); return server; }
function input(server, text, patch = {}) {
  return { version: PROTOCOL_VERSION, providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", apiFormat: "openai-responses", credentialPolicy: "required",
    model: PI_RESPONSES_FIXTURE_MODEL, apiKey: PI_RESPONSES_FIXTURE_TOKEN, baseUrl: `${server.origin}/v1`, assistantContext: "",
    fileTools: false, webSearch: false, petFeedback: false, appTools: false, messages: [{ role: "user", content: text }], ...patch };
}

describe("Pi Responses WebView loopback fixture", () => {
  it("drives the real Pi SDK through probe, chat, title, cancel and 503 once each", async () => {
    const server = await fixture();
    expect(new URL(server.origin).hostname).toBe("127.0.0.1");
    const probe = { version: 7, requestId: "fixture-probe", operation: "probe", providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", apiFormat: "openai-responses",
      credentialPolicy: "required", baseURL: `${server.origin}/v1`, model: PI_RESPONSES_FIXTURE_MODEL, apiKey: PI_RESPONSES_FIXTURE_TOKEN };
    await expect(runProbe(probe)).resolves.toEqual({ status: "completed", hasAssistantText: true });
    const events = [];
    expect(await runTurn(input(server, PI_RESPONSES_FIXTURE_MESSAGES.chat), (event) => events.push(event))).toEqual({ type: "completed" });
    expect(events.map((event) => event.delta).join("")).toBe(PI_RESPONSES_FIXTURE_REPLY);
    const titleEvents = [];
    expect(await runTurn(input(server, "", { messages: [{ role: "system", content: "请为下面这段聊天生成一个短标题。\n要求：一行输出" }, { role: "user", content: "聊天内容: synthetic" }] }), (event) => titleEvents.push(event))).toEqual({ type: "completed" });
    expect(titleEvents.map((event) => event.delta).join("")).toBe(PI_RESPONSES_FIXTURE_TITLE);
    const controller = new AbortController();
    const partials = [];
    const cancelled = await runTurn(input(server, PI_RESPONSES_FIXTURE_MESSAGES.cancel), (event) => { partials.push(event.delta); controller.abort(); }, { signal: controller.signal });
    expect(cancelled.type).toBe("error");
    expect(partials.join("")).toBe(PI_RESPONSES_FIXTURE_PARTIAL);
    await expect.poll(() => server.getObservations().find((entry) => entry.scenario === "cancel")?.aborted).toBe(true);
    expect((await runTurn(input(server, PI_RESPONSES_FIXTURE_MESSAGES.failure), () => {})).type).toBe("error");
    expect(createPiResponsesObservationChecks("pi-responses-run", server.getObservations()).filter((entry) => !entry.ok)).toEqual([]);
    expect(server.getDroppedObservationCount()).toBe(0);
    const serialized = JSON.stringify(server.getObservations());
    for (const value of [PI_RESPONSES_FIXTURE_TOKEN, ...Object.values(PI_RESPONSES_FIXTURE_MESSAGES), PI_RESPONSES_FIXTURE_REPLY, PI_RESPONSES_FIXTURE_TITLE, PI_RESPONSES_FIXTURE_PARTIAL]) expect(serialized).not.toContain(value);
  }, 20_000);

  it("rejects Chat, discovery, missing credentials and malformed contracts without echoing input", async () => {
    const server = await fixture();
    for (const path of ["/v1/chat/completions", "/v1/models"]) expect((await fetch(`${server.origin}${path}`, { method: "POST", body: "{}" })).status).toBe(404);
    const body = { model: PI_RESPONSES_FIXTURE_MODEL, input: [{ role: "user", content: PI_RESPONSES_FIXTURE_MESSAGES.chat }], stream: true, store: false, max_output_tokens: 16 };
    expect((await fetch(`${server.origin}/v1/responses`, { method: "POST", body: JSON.stringify(body) })).status).toBe(401);
    expect((await fetch(`${server.origin}/v1/responses`, { method: "POST", headers: { authorization: `Bearer ${PI_RESPONSES_FIXTURE_TOKEN}` }, body: JSON.stringify({ ...body, store: true }) })).status).toBe(400);
    expect(createPiResponsesObservationChecks("pi-responses-run", server.getObservations()).every((entry) => entry.ok)).toBe(false);
  });

  it("records a delayed abort as after the next request instead of accepting teardown cleanup", async () => {
    const server = await fixture();
    const controller = new AbortController();
    const send = (text, signal) => fetch(`${server.origin}/v1/responses`, {
      method: "POST", headers: { authorization: `Bearer ${PI_RESPONSES_FIXTURE_TOKEN}` }, signal,
      body: JSON.stringify({ model: PI_RESPONSES_FIXTURE_MODEL, input: [{ role: "user", content: text }], stream: true, store: false, max_output_tokens: PI_RESPONSES_FIXTURE_CHAT_OUTPUT_TOKENS }),
    });
    const cancelled = await send(PI_RESPONSES_FIXTURE_MESSAGES.cancel, controller.signal);
    await cancelled.body.getReader().read();
    expect((await send(PI_RESPONSES_FIXTURE_MESSAGES.failure)).status).toBe(503);
    controller.abort();
    await expect.poll(() => server.getObservations()[0].aborted).toBe(true);
    const entries = server.getObservations();
    expect(entries[0].abortOrder).toBeGreaterThan(entries[1].requestStartOrder);
    expect(createPiResponsesObservationChecks("pi-responses-run", entries).find((entry) => entry.id === "fixture:cancel-released-before-next-request").ok).toBe(false);
  });
});
