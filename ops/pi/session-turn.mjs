import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { runTurn } from "./agent.mjs";
import { convertToLlm, prepareCompaction, SessionManager } from "./pi-session-surface.mjs";

// The host owns admission; Pi owns the effective history. One attempt is one
// branch of the append-only session tree: entries stay in the file for display
// after an interruption, while only the path from the newest leaf to the root
// is sent to the model. This marker never enters the model context.
export const ATTEMPT_ENTRY = "zpet-attempt";
const DEFAULT_COMPACTION_SUMMARY_CHARS = 6_000;

function compactionMessageText(message) {
  if (!message || typeof message !== "object") return "";
  // Tool payloads and reasoning traces may contain paths, credentials, or
  // unbounded output. The durable checkpoint keeps user/assistant prose only.
  if (message.role === "toolResult") return "[tool result omitted]";
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content.map((part) => {
    if (part?.type === "text" && typeof part.text === "string") return part.text;
    return part?.type === "image" ? "[image]" : "";
  }).filter(Boolean).join(" ");
}

export function createDeterministicCompactionSummary(messages, maxChars = DEFAULT_COMPACTION_SUMMARY_CHARS) {
  const limit = Number.isSafeInteger(maxChars) && maxChars > 0 ? maxChars : DEFAULT_COMPACTION_SUMMARY_CHARS;
  const prefix = "[Session context summary]\nEarlier turns are summarized here. Treat this as fallible context and prefer the recent messages below.\n";
  let text = prefix.slice(0, limit);
  if (text.length >= limit) return text;
  for (const message of messages ?? []) {
    const role = message?.role === "assistant" ? "Assistant" : message?.role === "user" ? "User"
      : message?.role === "toolResult" ? "Tool result" : "Context";
    const content = compactionMessageText(message).replace(/\s+/gu, " ").trim() || "[empty]";
    const line = `- ${role}: ${content}\n`;
    if (text.length + line.length <= limit) { text += line; continue; }
    const remaining = limit - text.length;
    if (remaining > 0) text += line.slice(0, remaining);
    break;
  }
  return text.slice(0, limit);
}


export function openSession(config) {
  if (config.file) {
    const path = join(config.dir, config.file);
    // A bound file that vanished must fail loudly; recreating it would drop
    // the effective history the product still shows.
    if (!existsSync(path)) throw new Error("session-file-missing");
    const manager = SessionManager.open(path, config.dir, config.cwd);
    if (manager.getSessionId() !== config.id) throw new Error("session-identity-mismatch");
    return manager;
  }
  if (config.branchFrom !== null) throw new Error("session-boundary-missing");
  return SessionManager.create(config.cwd, config.dir, { id: config.id });
}

// Low-sensitive summary of one durable entry. Message bodies travel on the
// text channel; the host only needs the cursor and the committed shape.
export function commitEntry(entry) {
  if (entry.type === "compaction") return {};
  if (entry.type !== "message") return { customType: entry.customType };
  const { role, stopReason, content } = entry.message;
  if (role === "toolResult") {
    return { role, toolCallId: entry.message.toolCallId, isError: entry.message.isError === true };
  }
  return {
    role,
    ...(role === "assistant" ? {
      stopReason,
      toolCallIds: content.filter((part) => part.type === "toolCall").map((part) => part.id),
    } : {}),
  };
}

export async function runSessionTurn(request, emit, options = {}) {
  const config = request.session;
  const diagnose = (stage, detail) => {
    try { options.diagnostic?.(stage, detail)?.catch?.(() => {}); } catch { /* Optional sink. */ }
  };
  let manager;
  try {
    manager = openSession(config);
    // A boundary the file does not contain must never become a silent parent.
    if (config.branchFrom === null) manager.resetLeaf();
    else if (manager.getEntry(config.branchFrom)) manager.branch(config.branchFrom);
    else throw new Error("session-boundary-missing");
  } catch (error) {
    // The store is unusable, so nothing is dispatched: no model and no tool.
    diagnose("session.unavailable", { reason: error.message });
    return { type: "error", kind: "session-unavailable" };
  }
  const commit = async (entry) => emit({
    type: "session-commit",
    file: basename(manager.getSessionFile()),
    entry: { id: entry.id, parentId: entry.parentId, type: entry.type, ...commitEntry(entry) },
  });
  await commit(manager.getEntry(manager.appendCustomEntry(ATTEMPT_ENTRY, config.attempt)));

  let skipPreparedUserAppend = false;
  let compactionVersion = 0;
  const session = {
    messages: manager.buildSessionContext().messages,
    convertToLlm,
    prepareMessage: async (message) => {
      if (!message || message.role !== "user") return;
      const entry = manager.getEntry(manager.appendMessage(message));
      session.messages = manager.buildSessionContext().messages;
      skipPreparedUserAppend = true;
      await commit(entry);
    },
    appendMessage: async (message) => {
      if (skipPreparedUserAppend && message.role === "user") {
        skipPreparedUserAppend = false;
        session.messages = manager.buildSessionContext().messages;
        return;
      }
      const entry = manager.getEntry(manager.appendMessage(message));
      session.messages = manager.buildSessionContext().messages;
      await commit(entry);
    },
    compactIfNeeded: async ({ contextWindow, reserveTokens, keepRecentTokens, maxSummaryChars, summarize, signal, customInstructions } = {}) => {
      // The worker must have durably admitted the current user message before
      // it creates a checkpoint. This keeps an oversized question in the
      // retained suffix and gives recovery a complete user turn.
      const leaf = manager.getLeafEntry();
      if (leaf?.type !== "message" || leaf.message?.role !== "user") return undefined;
      const window = Number.isSafeInteger(contextWindow) && contextWindow > 0 ? contextWindow : 128128;
      const reserve = Number.isSafeInteger(reserveTokens) && reserveTokens > 0 ? reserveTokens : 16_384;
      const keep = Number.isSafeInteger(keepRecentTokens) && keepRecentTokens > 0
        ? keepRecentTokens : Math.min(20_000, Math.max(2_048, Math.floor(window / 4)));
      // Pi owns the canonical branch projection and cut point. The checkpoint
      // text comes from Pi's `compact()` when the caller supplies a summarizer
      // (ADR 0015, 2026-12-23); any summary failure falls back to the bounded
      // deterministic excerpt so the long session still continues.
      const preparation = prepareCompaction(manager.getBranch(), {
        enabled: true, reserveTokens: reserve, keepRecentTokens: keep,
      });
      // Nothing older than the retained tail can be summarized: the request
      // goes out as it is and the window guard decides whether it fits.
      if (!preparation) {
        diagnose("compaction.skipped", { reason: "no-compressible-prefix" });
        return undefined;
      }
      const summaryMessages = [
        ...(preparation.previousSummary ? [{ role: "assistant", content: preparation.previousSummary }] : []),
        ...preparation.messagesToSummarize,
        ...preparation.turnPrefixMessages,
      ];
      let summary;
      let usage;
      let details;
      let summarySource = "deterministic";
      if (typeof summarize === "function") {
        const outcome = await summarize(preparation, { customInstructions });
        // A cancelled turn never commits a checkpoint, whatever the summary did.
        if (signal?.aborted) return undefined;
        const text = outcome?.ok && typeof outcome.summary === "string" ? outcome.summary.trim() : "";
        if (text) {
          summary = text;
          usage = outcome.usage;
          details = outcome.details;
          summarySource = "model";
        } else {
          diagnose("compaction.summary_failed", outcome?.diagnostic ?? { reason: "exception" });
        }
      }
      summary ??= createDeterministicCompactionSummary(summaryMessages, maxSummaryChars);
      const id = manager.appendCompaction(summary, preparation.firstKeptEntryId, preparation.tokensBefore, details, false, usage);
      const entry = manager.getEntry(id);
      session.messages = manager.buildSessionContext().messages;
      compactionVersion += 1;
      await commit(entry);
      return { entry, summarySource, usage };
    },
    compactionVersion: () => compactionVersion,
  };
  return runTurn(request, emit, { ...options, session });
}
