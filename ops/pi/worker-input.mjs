import { WEB_SEARCH_TOOL_NAME, MAX_SEARCH_CALLS, validateSearchArguments, validateSearchResult } from "./web-tools.mjs";
import { FILE_TOOL_NAMES, MAX_TOOL_RESULT_FRAME_BYTES, validateFileArguments } from "./file-tools.mjs";
import { APP_TOOL_NAMES, MAX_APP_TOOL_CALLS, validateAppToolArguments, validateAppToolResult } from "./app-tools.mjs";
import {
  FILE_TOOL_NAME,
  MAX_REQUEST_LINE_BYTES,
  MAX_TOOL_CALLS,
  PET_ACTION_TOOL_NAME,
  PROTOCOL_VERSION,
  validatePetActionResult,
  validateRequest,
  validateToolResult,
} from "./agent.mjs";

const MAX_RESULT_BYTES = MAX_TOOL_RESULT_FRAME_BYTES;

// The native parent owns authorization and filesystem access. This channel carries only one outstanding tool RPC.
export function createWorkerInput(input, controller, emit, pendingChanged = () => {}) {
  let buffer = Buffer.alloc(0);
  let bytes = 0;
  let request;
  let pending;
  let sequence = 0;
  let workSequence = 0;
  let searchSequence = 0;
  let actionSequence = 0;
  let appSequence = 0;
  let ended = false;
  let failure;
  let resolveRequest;
  let rejectRequest;
  const firstRequest = new Promise((resolve, reject) => { resolveRequest = resolve; rejectRequest = reject; });
  firstRequest.catch(() => {});

  function fail() {
    failure ??= new Error("worker-input");
    rejectRequest(failure);
    pending?.reject(failure);
    pending = undefined;
    input.pause();
    controller.abort();
  }

  function line(raw) {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    if (!request) {
      request = validateRequest(value);
      resolveRequest(request);
      return;
    }
    if (!pending || value?.version !== PROTOCOL_VERSION || value.type !== "tool-result"
      || value.id !== pending.id || Object.keys(value).length !== 4) throw new Error("worker-input");
    const result = FILE_TOOL_NAMES.includes(pending.name)
      ? validateToolResult(value.result)
      : pending.name === WEB_SEARCH_TOOL_NAME ? validateSearchResult(value.result)
      : APP_TOOL_NAMES.includes(pending.name) ? validateAppToolResult(pending.name, value.result)
      : validatePetActionResult(value.result);
    const completion = pending;
    pending = undefined;
    pendingChanged(false);
    completion.resolve(result);
  }

  const onData = (chunk) => {
    if (failure) return;
    try {
      bytes += chunk.length;
      if (bytes > MAX_REQUEST_LINE_BYTES + (MAX_TOOL_CALLS + 1) * (MAX_RESULT_BYTES + 1) + 1) throw new Error("input-budget");
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const newline = buffer.indexOf(10);
        const limit = request ? MAX_RESULT_BYTES : MAX_REQUEST_LINE_BYTES;
        if (newline === -1) {
          if (buffer.length > limit) throw new Error("input-budget");
          break;
        }
        if (newline > limit) throw new Error("input-budget");
        const current = buffer.subarray(0, newline);
        buffer = buffer.subarray(newline + 1);
        line(current);
      }
    } catch { fail(); }
  };
  const onEnd = () => {
    ended = true;
    // The parent keeps stdin open until completion. EOF always means its request owner is gone.
    fail();
  };
  const onAbort = () => fail();
  input.on("data", onData);
  input.once("end", onEnd);
  input.once("error", fail);
  controller.signal.addEventListener("abort", onAbort, { once: true });

  return {
    readRequest: () => firstRequest,
    executeTool: async (name, args, signal) => {
      const isWork = FILE_TOOL_NAMES.includes(name) || name === WEB_SEARCH_TOOL_NAME;
      const enabled = FILE_TOOL_NAMES.includes(name) ? request?.fileTools : name === WEB_SEARCH_TOOL_NAME ? request?.webSearch : name === PET_ACTION_TOOL_NAME ? request?.petFeedback : APP_TOOL_NAMES.includes(name) ? request?.appTools : false;
      if (!enabled || failure || ended || pending || signal?.aborted
        || (isWork && workSequence >= MAX_TOOL_CALLS)
        || (name === WEB_SEARCH_TOOL_NAME && searchSequence >= MAX_SEARCH_CALLS)
        || (name === PET_ACTION_TOOL_NAME && actionSequence >= 1)
        || (APP_TOOL_NAMES.includes(name) && appSequence >= MAX_APP_TOOL_CALLS)) throw new Error("tool-unavailable");
      if (FILE_TOOL_NAMES.includes(name)) validateFileArguments(name, args);
      if (name === WEB_SEARCH_TOOL_NAME) { validateSearchArguments(args); searchSequence++; }
      if (APP_TOOL_NAMES.includes(name)) { validateAppToolArguments(name, args); appSequence++; }
      if (isWork) workSequence++;
      else actionSequence++;
      const id = `tool-${++sequence}`;
      const result = new Promise((resolve, reject) => { pending = { id, name, resolve, reject }; });
      // Attach the rejection handler before writing, because the parent may close stdin immediately.
      const settled = result.then((value) => ({ value }), () => ({ error: true }));
      const abort = () => fail();
      signal?.addEventListener("abort", abort, { once: true });
      try {
        pendingChanged(true);
        await emit({ type: "tool-call", id, name, arguments: args });
        const outcome = await settled;
        if (outcome.error || failure || signal?.aborted) throw new Error("tool-unavailable");
        return outcome.value;
      } catch {
        fail();
        throw new Error("tool-unavailable");
      } finally {
        pendingChanged(false);
        signal?.removeEventListener("abort", abort);
      }
    },
    dispose: () => {
      controller.signal.removeEventListener("abort", onAbort);
      input.removeListener("data", onData);
      input.removeListener("end", onEnd);
      input.removeListener("error", fail);
      pending?.reject(new Error("worker-closed"));
      pending = undefined;
      buffer = Buffer.alloc(0);
      input.destroy();
    },
  };
}
