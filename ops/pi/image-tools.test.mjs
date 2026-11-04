// ZP-2026-0159 B: view_image tool results must reach the next provider
// request as real pixel payloads on every supported wire format. These tests
// capture the second provider call and assert the projected image content.
import { describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION, runTurn } from "./agent.mjs";
import { responsesTextStream, responsesToolStream } from "./responses-fixture.mjs";

const ANTHROPIC_BASE = "https://api.anthropic.com/v1";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const IMAGE_DATA = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yNH8AAAAASUVORK5CYII=";
const VIEW_ARGS = { path: "图片 (1).png" };
const VIEW_RESULT = {
  ok: true, code: "viewed", path: "/tmp/图片 (1).png", mimeType: "image/png",
  hash: "a".repeat(64), bytes: 2048, width: 64, height: 48,
};
const executeViewImage = async (name) => {
  expect(name).toBe("view_image");
  return { result: { ...VIEW_RESULT }, image: { mimeType: "image/png", data: IMAGE_DATA } };
};
const response = (body) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const input = (patch = {}) => ({
  version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
  model: "vision-fixture", apiKey: "fixture-key", baseUrl: "https://provider.example/v1",
  assistantContext: "Workspace: /pet-space; permission: approval",
  fileTools: true, imageTools: true, webSearch: false, petFeedback: false, appTools: false,
  messages: [{ role: "user", content: "看看这张图" }], ...patch,
});

const completionsToolCall = () => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-vision", type: "function", function: { name: "view_image", arguments: JSON.stringify(VIEW_ARGS) } }] }, finish_reason: null }] })}\n\n`
  + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
const completionsText = (text = "看过了") => `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\n`
  + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
const anthropicEvent = (type, payload) => `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`;
const anthropicToolCall = () => anthropicEvent("message_start", { message: { id: "msg_fixture", role: "assistant", model: "vision-fixture", usage: { input_tokens: 4, output_tokens: 2 } } })
  + anthropicEvent("content_block_start", { index: 0, content_block: { type: "tool_use", id: "toolu_fixture", name: "view_image", input: {} } })
  + anthropicEvent("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(VIEW_ARGS) } })
  + anthropicEvent("content_block_stop", { index: 0 })
  + anthropicEvent("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 2 } })
  + anthropicEvent("message_stop");
const anthropicText = (text = "看过了") => anthropicEvent("message_start", { message: { id: "msg_fixture", role: "assistant", model: "vision-fixture", usage: { input_tokens: 4, output_tokens: 2 } } })
  + anthropicEvent("content_block_start", { index: 0, content_block: { type: "text", text: "" } })
  + anthropicEvent("content_block_delta", { index: 0, delta: { type: "text_delta", text } })
  + anthropicEvent("content_block_stop", { index: 0 })
  + anthropicEvent("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } })
  + anthropicEvent("message_stop");
const geminiEvent = (payload) => `data: ${JSON.stringify(payload)}\n\n`;
const geminiToolCall = () => geminiEvent({ candidates: [{ content: { parts: [{ functionCall: { name: "view_image", args: VIEW_ARGS } }], role: "model" }, index: 0 }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 } })
  + geminiEvent({ candidates: [{ content: { parts: [], role: "model" }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 } });
const geminiText = (text = "看过了") => geminiEvent({ candidates: [{ content: { parts: [{ text }], role: "model" }, index: 0 }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 } })
  + geminiEvent({ candidates: [{ content: { parts: [], role: "model" }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 } });

function capturingFetch(streams) {
  const bodies = [];
  let call = 0;
  const fetchImpl = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return response(streams[Math.min(call++, streams.length - 1)]);
  };
  return { fetchImpl, bodies };
}

describe("view_image wire projection", () => {
  it.each(["permission-denied", "not-found", "unsupported-image-format"])("returns %s to the model as a failed tool result without pixels", async (code) => {
    const { fetchImpl, bodies } = capturingFetch([completionsToolCall(), completionsText("图片暂时不可用，我会说明原因。")]);
    const failure = { ok: false, code };
    expect(await runTurn(input(), () => {}, { fetchImpl, executeTool: async () => failure })).toEqual({ type: "completed" });
    expect(bodies).toHaveLength(2);
    expect(bodies[1].messages.find((message) => message.role === "tool").content).toBe(JSON.stringify(failure));
    expect(JSON.stringify(bodies[1])).not.toContain("image_url");
  });

  it.each([
    ["openai-chat-completions", input(), [completionsToolCall(), completionsText()], (body) => {
      const toolMessage = body.messages.find((message) => message.role === "tool");
      expect(toolMessage.content).toBe(JSON.stringify(VIEW_RESULT));
      // OpenAI tool messages cannot carry pixels; the adapter attaches the
      // bounded image as a following user turn with a data URL.
      const attached = body.messages.at(-1);
      expect(attached.role).toBe("user");
      const imagePart = attached.content.find((part) => part.type === "image_url");
      expect(imagePart.image_url.url).toBe(`data:image/png;base64,${IMAGE_DATA}`);
      expect(attached.content[0].type).toBe("text");
    }],
    ["openai-responses", input({ providerId: "openai", servicePresetId: "openai", apiFormat: "openai-responses" }), [responsesToolStream("view_image", VIEW_ARGS), responsesTextStream("看过了")], (body) => {
      const output = body.input.find((item) => item.type === "function_call_output");
      expect(Array.isArray(output.output)).toBe(true);
      const imagePart = output.output.find((part) => part.type === "input_image");
      expect(imagePart.image_url).toBe(`data:image/png;base64,${IMAGE_DATA}`);
      expect(output.output.some((part) => part.type === "input_text" && part.text === JSON.stringify(VIEW_RESULT))).toBe(true);
    }],
    ["anthropic-messages", input({ providerId: "anthropic", servicePresetId: "anthropic", apiFormat: "anthropic-messages", model: "claude-fixture", baseUrl: ANTHROPIC_BASE }), [anthropicToolCall(), anthropicText()], (body) => {
      const toolResult = body.messages.at(-1).content.find((block) => block.type === "tool_result");
      expect(toolResult.tool_use_id).toBe("toolu_fixture");
      const imageBlock = toolResult.content.find((block) => block.type === "image");
      expect(imageBlock.source).toEqual({ type: "base64", media_type: "image/png", data: IMAGE_DATA });
      expect(toolResult.content.some((block) => block.type === "text" && block.text === JSON.stringify(VIEW_RESULT))).toBe(true);
    }],
    ["gemini-generate-content", input({ providerId: "gemini", servicePresetId: "gemini", apiFormat: "gemini-generate-content", model: "gemini-fixture", baseUrl: GEMINI_BASE, apiKey: "goog-fixture-key" }), [geminiToolCall(), geminiText()], (body) => {
      // An unrecognized Gemini version defaults to the multimodal
      // functionResponse projection: pixels nest inside parts.inlineData.
      const functionResponse = body.contents.flatMap((content) => content.parts ?? []).find((part) => part.functionResponse?.name === "view_image");
      expect(functionResponse).toBeTruthy();
      expect(functionResponse.functionResponse.response.output).toBe(JSON.stringify(VIEW_RESULT));
      const inline = functionResponse.functionResponse.parts?.find((part) => part.inlineData);
      expect(inline.inlineData).toEqual({ mimeType: "image/png", data: IMAGE_DATA });
    }],
  ])("projects the bounded image into the next %s request", async (_name, request, streams, assertBody) => {
    const { fetchImpl, bodies } = capturingFetch(streams);
    const events = [];
    expect(await runTurn(request, (event) => events.push(event), { fetchImpl, executeTool: executeViewImage })).toEqual({ type: "completed" });
    expect(bodies).toHaveLength(2);
    expect(events.at(-1)).toEqual({ type: "text-delta", delta: "看过了" });
    // The first request declared view_image; the second carries real pixels.
    const declared = (body) => body.tools?.some((tool) => tool.function?.name === "view_image"
      || tool.name === "view_image"
      || tool.functionDeclarations?.some((declaration) => declaration.name === "view_image"));
    expect(declared(bodies[0])).toBe(true);
    assertBody(bodies[1]);
  });

  it("declares view_image only when the host confirms the image-capable route", async () => {
    const { fetchImpl, bodies } = capturingFetch([completionsText("没有图片工具")]);
    await runTurn(input({ imageTools: false }), () => {}, { fetchImpl, executeTool: executeViewImage });
    expect(bodies[0].tools.some((tool) => tool.function?.name === "view_image")).toBe(false);
    expect(bodies[0].tools.some((tool) => tool.function?.name === "read")).toBe(true);
  });

  it("keeps image bytes out of the wire when the result JSON carries unexpected fields", async () => {
    const { fetchImpl, bodies } = capturingFetch([completionsToolCall(), completionsText("工具结果无效")]);
    const execute = async () => ({
      result: { ...VIEW_RESULT, data: IMAGE_DATA },
      image: { mimeType: "image/png", data: IMAGE_DATA },
    });
    expect(await runTurn(input(), () => {}, { fetchImpl, executeTool: execute })).toEqual({ type: "completed" });
    // The rejected envelope never leaks pixels: no provider request body
    // contains the image data or an image part.
    for (const body of bodies) {
      expect(JSON.stringify(body)).not.toContain(IMAGE_DATA);
      expect(JSON.stringify(body)).not.toContain("image_url");
    }
  });
});

// ZP-2026-0159 C: delegated analysis runs on text-only chat routes. The worker
// declares analyze_image when the host confirms the frozen analysis route
// (imageAnalysis); the result is bounded metadata plus one analysis text
// field, with no image channel on the frame.
describe("analyze_image delegation", () => {
  const ANALYZE_ARGS = { path: "截图.png", prompt: "图里写了什么" };
  const ANALYZED_RESULT = {
    ok: true, code: "analyzed", path: "/tmp/截图.png", mimeType: "image/png",
    hash: "b".repeat(64), bytes: 2048, width: 64, height: 48, analysis: "图中写着「你好，世界」。",
  };
  const executeAnalyze = async (name) => {
    expect(name).toBe("analyze_image");
    return { result: { ...ANALYZED_RESULT } };
  };
  const analyzeToolCall = () => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-analysis", type: "function", function: { name: "analyze_image", arguments: JSON.stringify(ANALYZE_ARGS) } }] }, finish_reason: null }] })}\n\n`
    + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;

  it("declares analyze_image on a text-only route and returns text analysis to the model", async () => {
    const { fetchImpl, bodies } = capturingFetch([analyzeToolCall(), completionsText("图里写着你好，世界")]);
    const events = [];
    expect(await runTurn(
      input({ imageTools: false, imageAnalysis: true }),
      (event) => events.push(event),
      { fetchImpl, executeTool: executeAnalyze },
    )).toEqual({ type: "completed" });
    expect(bodies).toHaveLength(2);
    const declared = bodies[0].tools.map((tool) => tool.function?.name);
    expect(declared).toContain("analyze_image");
    expect(declared).not.toContain("view_image");
    // The tool result rides as JSON text; no image part ever joins the wire.
    const toolMessage = bodies[1].messages.find((message) => message.role === "tool");
    expect(toolMessage.content).toBe(JSON.stringify(ANALYZED_RESULT));
    expect(JSON.stringify(bodies[1])).not.toContain("image_url");
    expect(events.at(-1)).toEqual({ type: "text-delta", delta: "图里写着你好，世界" });
  });

  it("never declares analyze_image without the host's analysis confirmation", async () => {
    const { fetchImpl, bodies } = capturingFetch([completionsText("没有分析工具")]);
    await runTurn(input({ imageTools: true, imageAnalysis: false }), () => {}, { fetchImpl, executeTool: executeAnalyze });
    const declared = bodies[0].tools.map((tool) => tool.function?.name);
    expect(declared).toContain("view_image");
    expect(declared).not.toContain("analyze_image");
  });
});
