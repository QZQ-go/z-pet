import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { runTurn } from "./agent.mjs";
import { convertToLlm, SessionManager } from "./pi-session-surface.mjs";

// The host owns admission; Pi owns the effective history. One attempt is one
// branch of the append-only session tree: entries stay in the file for display
// after an interruption, while only the path from the newest leaf to the root
// is sent to the model. This marker never enters the model context.
export const ATTEMPT_ENTRY = "zpet-attempt";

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

  const session = {
    messages: manager.buildSessionContext().messages,
    convertToLlm,
    appendMessage: async (message) => {
      const entry = manager.getEntry(manager.appendMessage(message));
      await commit(entry);
    },
  };
  return runTurn(request, emit, { ...options, session });
}
