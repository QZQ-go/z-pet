import { isDeepStrictEqual } from "node:util";
import { IMAGE_TOOL_NAMES, MAX_IMAGE_TOOL_CALLS, MAX_TOOL_CALLS } from "./file-tools.mjs";
import { WEB_SEARCH_TOOL_NAME, MAX_SEARCH_CALLS, WEB_FETCH_TOOL_NAME, MAX_WEB_FETCH_CALLS } from "./web-tools.mjs";
import { APP_TOOL_NAMES, MAX_APP_TOOL_CALLS } from "./app-tools.mjs";
import { isPositiveSafeInteger } from "./context-budget.mjs";
import { PET_ACTION_TOOL_NAME } from "./pet-action-tool.mjs";
import { MAX_RESPONSE_BYTES } from "./provider-request.mjs";
import { MAX_MODEL_TURNS, isWorkTool, validateTurnToolArguments } from "./turn-tool-policy.mjs";

export async function inspectObservedResponse(stream, api, tools, readTurnProgress, signal) {
  const message = await stream.result();
  if (signal?.aborted || message.errorMessage
    || (api === "openai-responses" && !["completed", "incomplete.max_output_tokens"].includes(message.rawStopReason))) {
    throw new Error("invalid-observation-response");
  }
  const calls = message.content.filter((part) => part.type === "toolCall");
  if (!calls.length && ["stop", "length"].includes(message.stopReason)) return "text";
  if (message.stopReason !== "toolUse" || !calls.length
    || (api === "openai-responses" && message.rawStopReason !== "completed")
    || calls.some((call) => !tools.some((tool) => tool.name === call.name))) {
    throw new Error("invalid-observation-response");
  }
  // Reuse the same byte, call-count and raw JSON checks before spending a
  // second request. No event, failure detail or message escapes this validator.
  const ignore = () => {};
  const guard = createTurnEventForwarder({ hasTools: true, emit: ignore, diagnose: ignore, signal });
  for await (const update of stream) {
    if (signal?.aborted || guard.hasFailed()) throw new Error("invalid-observation-response");
    await guard.forward({ type: "message_update", assistantMessageEvent: update }, readTurnProgress, ignore);
  }
  await guard.forward({ type: "message_end", message }, readTurnProgress, ignore);
  if (guard.hasFailed()) throw new Error("invalid-observation-response");
  return "toolUse";
}

export function createTurnEventForwarder({ appendSessionMessage, emit, signal, diagnose, hasTools, api, appliedReasoning, touchReply }) {
  let finalText = false;
  let failed = false;
  let failureReason;
  let bytes = 0;
  let emittedText = false;
  let separateText = false;
  const rawArguments = new Map();

  async function forward(event, readTurnProgress, abort) {
    if (appendSessionMessage && event.type === "message_end" && event.message.role !== "system") {
      await appendSessionMessage(event.message);
    }
    const {
      modelTurns, lastEstimatedInputTokens,
      workToolCalls, searchToolCalls, webFetchCalls, petActionToolCalls, appToolCalls, imageToolCalls,
    } = readTurnProgress();
    if (event.type === "message_start" && event.message.role === "assistant") {
      rawArguments.clear();
      finalText = false;
      separateText = emittedText;
    }
    if (event.type === "message_update") {
      const update = event.assistantMessageEvent;
      if (update.type === "text_delta" || update.type === "thinking_delta" || update.type === "toolcall_delta") {
        bytes += Buffer.byteLength(update.delta);
        if (bytes > MAX_RESPONSE_BYTES || (update.type === "toolcall_delta" && !hasTools)) {
          failed = true;
          failureReason = bytes > MAX_RESPONSE_BYTES ? "response-budget" : "unsolicited-tool";
          diagnose("agent.guard", { reason: failureReason, modelTurn: modelTurns });
          abort(); return;
        }
        if (update.type === "toolcall_delta") rawArguments.set(update.contentIndex, (rawArguments.get(update.contentIndex) ?? "") + update.delta);
      }
      if (update.type === "text_delta" && update.delta && !signal?.aborted) {
        if (separateText) { await emit({ type: "text-delta", delta: "\n\n" }); separateText = false; }
        emittedText = true;
        // Bound individual JSONL frames even if a provider sends one very large delta.
        for (let offset = 0; offset < update.delta.length;) {
          let end = Math.min(offset + 4096, update.delta.length);
          const last = update.delta.charCodeAt(end - 1);
          if (end < update.delta.length && last >= 0xd800 && last <= 0xdbff) end--;
          await emit({ type: "text-delta", delta: update.delta.slice(offset, end) });
          offset = end;
        }
      }
    }
    if (event.type === "message_end" && event.message.role === "assistant") {
      const usage = event.message.usage;
      const hasUsage = [usage?.input, usage?.output, usage?.cacheRead, usage?.cacheWrite, usage?.totalTokens].some(isPositiveSafeInteger);
      if (isPositiveSafeInteger(usage?.input)) {
        diagnose("agent.context_usage", {
          modelTurn: modelTurns,
          estimatedInputTokens: lastEstimatedInputTokens,
          actualInputTokens: usage.input + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0),
        });
      }
      diagnose("agent.message_end", {
        modelTurn: modelTurns,
        stopReason: event.message.stopReason,
        rawStopReason: event.message.rawStopReason,
        hasAssistantText: event.message.content.some((part) => part.type === "text" && part.text.trim()),
        reasoningApplied: appliedReasoning,
        ...(hasUsage ? { usage: {
          input: usage.input + usage.cacheRead + usage.cacheWrite,
          output: usage.output,
          total: usage.totalTokens,
          ...(isPositiveSafeInteger(usage.cacheRead) ? { cacheRead: usage.cacheRead } : {}),
          ...(isPositiveSafeInteger(usage.cacheWrite) ? { cacheWrite: usage.cacheWrite } : {}),
          ...(Number.isSafeInteger(usage.reasoning) ? { reasoning: usage.reasoning } : {}),
        } } : {}),
      });
      // Pi 1.3 maps missing/queued/in_progress Responses status to stop. The
      // desktop contract accepts only a completed response or budget truncation.
      if (api === "openai-responses"
        && !["completed", "incomplete.max_output_tokens"].includes(event.message.rawStopReason)) {
        failed = true;
        failureReason = "invalid-responses-terminal";
      }
      const calls = event.message.content.filter((part) => part.type === "toolCall");
      if (touchReply && (event.message.stopReason !== "stop" || calls.length)) {
        failed = true;
        failureReason = "invalid-touch-terminal";
      }
      if (calls.length) {
        const workCalls = calls.filter((part) => isWorkTool(part.name)).length;
        const fetchCalls = calls.filter((part) => part.name === WEB_FETCH_TOOL_NAME).length;
        const searchCalls = calls.filter((part) => part.name === WEB_SEARCH_TOOL_NAME).length;
        const actionCalls = calls.filter((part) => part.name === PET_ACTION_TOOL_NAME).length;
        const appCalls = calls.filter((part) => APP_TOOL_NAMES.includes(part.name)).length;
        const imageCalls = calls.filter((part) => IMAGE_TOOL_NAMES.includes(part.name)).length;
        failed ||= event.message.stopReason !== "toolUse"
          || workToolCalls + workCalls > MAX_TOOL_CALLS
          || imageToolCalls + imageCalls > MAX_IMAGE_TOOL_CALLS
          || searchToolCalls + searchCalls > MAX_SEARCH_CALLS
          || webFetchCalls + fetchCalls > MAX_WEB_FETCH_CALLS
          || petActionToolCalls + actionCalls > 1
          || appToolCalls + appCalls > MAX_APP_TOOL_CALLS
          || workCalls + actionCalls + appCalls !== calls.length
          || modelTurns >= MAX_MODEL_TURNS;
        if (failed) failureReason ??= "invalid-tool-call-or-budget";
        // Pi salvages incomplete JSON while streaming. Never execute a salvaged call.
        for (const [index, part] of event.message.content.entries()) {
          if (part.type !== "toolCall") continue;
          try {
            const parsedArguments = JSON.parse(rawArguments.get(index));
            const completeArguments = validateTurnToolArguments(part.name, parsedArguments);
            // Compare the original values here. Tool preparation may add validated defaults.
            failed ||= completeArguments === undefined || !isDeepStrictEqual(parsedArguments, part.arguments);
          } catch (error) { failed = true; failureReason = "invalid-tool-arguments"; diagnose("agent.guard", { reason: failureReason, modelTurn: modelTurns, error }); }
        }
      } else {
        failed ||= !["stop", "length"].includes(event.message.stopReason);
        finalText = event.message.content.some((part) => part.type === "text" && part.text.trim());
      }
      if (failed) {
        failureReason ??= `assistant-stop-${event.message.stopReason}`;
        diagnose("agent.message_error", { reason: failureReason, modelTurn: modelTurns, stopReason: event.message.stopReason, errorMessage: event.message.errorMessage });
        abort();
      }
    }
  }

  return {
    forward,
    hasFailed: () => failed,
    isComplete: () => !failed && finalText,
    failureReason: () => failureReason,
  };
}
