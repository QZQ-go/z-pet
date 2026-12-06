import { createAssistantMessageEventStream, createProvider, fauxAssistantMessage, fauxToolCall, getCurrentTools, getSystemMessageText } from "@earendil-works/pi-ai";

export const providerId = "zpet-session-spike";
export const model = {
  id: "synthetic", name: "Session spike", api: providerId, provider: providerId,
  baseUrl: "https://session-spike.invalid", reasoning: false, input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 32768, maxTokens: 1024,
};

export function syntheticProvider(stream) {
  return createProvider({
    id: providerId,
    auth: { apiKey: { name: "Synthetic", resolve: async () => ({ auth: {} }) } },
    models: [model],
    api: { stream, streamSimple: stream },
  });
}

export function messageText(message) {
  if (message?.role === "system") return getSystemMessageText(message);
  if (typeof message?.content === "string") return message.content;
  return message?.content?.filter((part) => part.type === "text").map((part) => part.text).join("") ?? "";
}

export function inspectMessages(messages) {
  return messages.map((message) => ({
    role: message.role,
    text: messageText(message),
    ...(message.errorMessage ? { errorMessage: message.errorMessage } : {}),
    ...(message.stopReason ? { stopReason: message.stopReason } : {}),
    ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
    ...(message.content?.some?.((part) => part.type === "toolCall")
      ? { toolCalls: message.content.filter((part) => part.type === "toolCall").map((part) => part.id) }
      : {}),
  }));
}

async function waitForControl(turn, signal, event, fields = {}) {
  const gate = Promise.withResolvers();
  turn.release = gate.resolve;
  turn.control = event === "tool-approval-requested" ? "approve" : "resume";
  const stop = () => gate.resolve(false);
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
  turn.emit(event, fields);
  try {
    return await gate.promise;
  } finally {
    turn.release = undefined;
    turn.control = undefined;
    signal?.removeEventListener("abort", stop);
  }
}

export function waitForApproval(turn, signal, toolCallId) {
  return waitForControl(turn, signal, "tool-approval-requested", { toolCallId });
}

export function runSyntheticModel(turn, selectedModel, context, { signal, maxRetries } = {}) {
  const stream = createAssistantMessageEventStream();
  void run().catch((error) => {
    const message = { ...fauxAssistantMessage("", { stopReason: "error", errorMessage: error.message }),
      api: selectedModel.api, provider: selectedModel.provider, model: selectedModel.id };
    stream.push({ type: "error", reason: "error", error: message });
  });
  return stream;

  async function run() {
    turn.modelCalls++;
    const messages = inspectMessages(context.messages);
    turn.emit("model-started", {
      messages, maxRetries, call: turn.modelCalls,
      tools: getCurrentTools(context.messages).map((tool) => tool.name),
    });

    const message = {
      ...fauxAssistantMessage(""),
      content: [], api: selectedModel.api, provider: selectedModel.provider, model: selectedModel.id,
    };
    const send = (event) => stream.push({ ...event, partial: structuredClone(message) });
    const finish = (reason, description) => {
      message.stopReason = reason;
      if (reason === "aborted" || reason === "error") {
        message.errorMessage = description;
        stream.push({ type: "error", reason, error: message });
      } else {
        stream.push({ type: "done", reason, message });
      }
    };

    send({ type: "start" });
    if (turn.scenario === "retry") {
      finish("error", "429 rate limit exceeded");
      return;
    }
    if (turn.scenario === "crash" && turn.modelCalls === 1) {
      const toolCall = fauxToolCall("increment_counter", {}, { id: "spike-counter-call" });
      message.content.push(toolCall);
      send({ type: "toolcall_start", contentIndex: 0 });
      send({ type: "toolcall_end", contentIndex: 0, toolCall });
      finish("toolUse");
      return;
    }

    const blocks = {
      first: ["remembered amber"],
      second: [messages.some((entry) => entry.role === "assistant" && entry.text === "remembered amber")
        ? "recalled amber"
        : "missing first turn"],
      paused: ["first fragment", " second fragment"],
      crash: ["unsaved final fragment"],
    };
    message.content.push({ type: "text", text: "" });
    send({ type: "text_start", contentIndex: 0 });
    for (const delta of blocks[turn.scenario]) {
      message.content[0].text += delta;
      send({ type: "text_delta", contentIndex: 0, delta });
      if (["paused", "crash"].includes(turn.scenario)) {
        // The host receives the SDK text_delta before this control barrier.
        await new Promise(setImmediate);
        if (!(await waitForControl(turn, signal, "stream-paused", { call: turn.modelCalls }))) {
          finish("aborted", "Stopped by spike host");
          return;
        }
      }
    }
    send({ type: "text_end", contentIndex: 0, content: message.content[0].text });
    finish("stop");
  }
}
