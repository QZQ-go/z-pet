import { compact, formatFileOperations } from "./pi-session-surface.mjs";

// A compaction checkpoint is a bounded handoff, not a reply: cap its output
// well below the reply budget and give the request its own timeout so a slow
// summary still leaves the turn time to answer.
const MAX_SUMMARY_OUTPUT_TOKENS = 8_192;
const SUMMARY_REQUEST_TIMEOUT_MS = 60_000;
// Pi appends this as "Additional focus" to its own summarization prompt for
// every summary of a main chat: the first, an incremental update and a
// mid-turn prefix alike. It steers the content, not the format.
export const COMPANION_SUMMARY_INSTRUCTIONS = "这是一段用户与桌宠的长期主聊天，不是一次性任务。保留尚未结束的话题、用户最新的决定和纠正、明确限制、双方约定以及未兑现的承诺；简短记录最近的情绪和交流语气，保留必要的原话。已结束的事情只留结论和可核对的成果位置，省略重复过程。区分用户说过的话、桌宠的建议和未确认的猜测。普通闲聊无需列成待办。";

// The model text inside Pi's merged summary: the appended file-operation list
// and the split-turn scaffold do not count as a checkpoint on their own.
export function summaryModelText(summary, details) {
  let text = String(summary ?? "").trim();
  const fileOps = formatFileOperations(details?.readFiles ?? [], details?.modifiedFiles ?? []).trim();
  if (fileOps && text.endsWith(fileOps)) text = text.slice(0, -fileOps.length);
  return text.replace(/\n*---\n\n\*\*Turn Context \(split turn\):\*\*\n*/gu, "\n\n").trim();
}

// Pi supplies the system prompt and declares no tools. The summary shares
// the model registry, fetch wrapper, headers and reasoning dispatch with the
// assistant loop, but has its own timeout, output cap and diagnostic purpose.
export function createCompactionSummarizer(provider, model, outputBudget, signal) {
  // One summary attempt, no SDK retry: a failed summary falls back to the
  // deterministic excerpt instead of extending the wait. The outcome never
  // throws, and a failed request must not reclassify the assistant turn.
  // `customInstructions` rides Pi's own prompt as an additional focus; a main
  // chat passes the companion summary focus for every kind of summary.
  const outputLimit = Math.min(outputBudget, MAX_SUMMARY_OUTPUT_TOKENS);
  return (preparation, { customInstructions } = {}) => provider.withSummaryRequest(outputLimit, async (stream, failureDetails) => {
    const summaryStreamFn = (selected, context, options) => stream(selected, context, {
      ...options, env: {}, maxTokens: outputLimit, maxRetries: 0, timeoutMs: SUMMARY_REQUEST_TIMEOUT_MS,
    });
    try {
      // No explicit apiKey: like the assistant loop, the registered Models
      // runtime resolves credentials from the connection store, and a keyless
      // route must not be overridden by an empty string.
      const result = await compact(preparation, model, undefined, undefined, customInstructions, signal, undefined,
        summaryStreamFn, {}, undefined, undefined, undefined);
      // Pi treats an aborted summary response as a non-failure and returns the
      // merged scaffold; like Pi's own caller, refuse it once the host stopped.
      if (signal?.aborted) return { ok: false, diagnostic: { reason: "cancelled" } };
      const summary = typeof result?.summary === "string" ? result.summary.trim() : "";
      // Pi appends the file-operation list and, for a split turn, a scaffold
      // around two model texts; a checkpoint needs at least one model text.
      const modelText = summaryModelText(summary, result?.details);
      return modelText ? { ok: true, summary, usage: result.usage, details: result.details }
        : { ok: false, diagnostic: { reason: "empty-summary" } };
    } catch (error) {
      const message = String(error?.message ?? "");
      return { ok: false, diagnostic: {
        reason: message.includes("attempted to call a tool") ? "tool-call"
          : message.includes("token cap") ? "token-cap"
          : /summarization failed/iu.test(message) ? "provider-error"
          : signal?.aborted ? "cancelled" : "exception",
        ...failureDetails(),
        ...(typeof error?.name === "string" && error.name !== "Error" ? { errorName: error.name } : {}),
      } };
    }
  });
}
