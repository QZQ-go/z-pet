// Real Pi SDK stream fixtures. These describe provider input, not production wire code.
const anthropicEvent = (type, payload) => `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`;
const geminiEvent = (payload) => `data: ${JSON.stringify(payload)}\n\n`;

export function anthropicTextStream(text = "Hello", { stopReason = "end_turn" } = {}) {
  return anthropicEvent("message_start", { message: { id: "msg_fixture", role: "assistant", model: "claude-fixture", usage: { input_tokens: 4, output_tokens: 2 } } })
    + anthropicEvent("content_block_start", { index: 0, content_block: { type: "text", text: "" } })
    + anthropicEvent("content_block_delta", { index: 0, delta: { type: "text_delta", text } })
    + anthropicEvent("content_block_stop", { index: 0 })
    + anthropicEvent("message_delta", { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 2 } })
    + anthropicEvent("message_stop");
}

export function anthropicEmptyStopStream() {
  return anthropicEvent("message_start", { message: { id: "msg_fixture", role: "assistant", model: "claude-fixture", usage: { input_tokens: 4, output_tokens: 0 } } })
    + anthropicEvent("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 0 } })
    + anthropicEvent("message_stop");
}

export function geminiTextStream(text = "Hello", { finishReason = "STOP" } = {}) {
  return geminiEvent({ candidates: [{ content: { parts: [{ text }], role: "model" }, index: 0 }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 } })
    + geminiEvent({ candidates: [{ content: { parts: [], role: "model" }, finishReason, index: 0 }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 } });
}

export function geminiEmptyStopStream() {
  return geminiEvent({ candidates: [{ content: { parts: [], role: "model" }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 0, totalTokenCount: 4 } });
}
