import { MAX_REQUEST_BYTES, MAX_TOOL_CALLS, PROTOCOL_VERSION, TOOL_NAME, validateRequest, validateToolResult } from "./agent.mjs";

const MAX_RESULT_BYTES = 1024;

// The native parent owns authorization and filesystem access. This channel carries only one outstanding tool RPC.
export function createWorkerInput(input, controller, emit) {
  let buffer = Buffer.alloc(0);
  let bytes = 0;
  let request;
  let pending;
  let sequence = 0;
  let ended = false;
  let failure;
  let resolveRequest;
  let rejectRequest;
  const firstRequest = new Promise((resolve, reject) => { resolveRequest = resolve; rejectRequest = reject; });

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
    if (!request.fileTools || !pending || value?.version !== PROTOCOL_VERSION || value.type !== "tool-result"
      || value.id !== pending.id || Object.keys(value).length !== 4) throw new Error("worker-input");
    const result = validateToolResult(value.result);
    const completion = pending;
    pending = undefined;
    completion.resolve(result);
  }

  const onData = (chunk) => {
    if (failure) return;
    try {
      bytes += chunk.length;
      if (bytes > MAX_REQUEST_BYTES + MAX_TOOL_CALLS * MAX_RESULT_BYTES + MAX_TOOL_CALLS + 1) throw new Error("input-budget");
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const newline = buffer.indexOf(10);
        const limit = request ? MAX_RESULT_BYTES : MAX_REQUEST_BYTES;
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
    if (!request || buffer.length || request.fileTools) fail();
  };
  const onAbort = () => fail();
  input.on("data", onData);
  input.once("end", onEnd);
  input.once("error", fail);
  controller.signal.addEventListener("abort", onAbort, { once: true });

  return {
    readRequest: () => firstRequest,
    executeTool: async (args, signal) => {
      if (!request?.fileTools || failure || ended || pending || signal?.aborted || sequence >= MAX_TOOL_CALLS) throw new Error("tool-unavailable");
      const id = `tool-${++sequence}`;
      const result = new Promise((resolve, reject) => { pending = { id, resolve, reject }; });
      // Attach the rejection handler before writing, because the parent may close stdin immediately.
      const settled = result.then((value) => ({ value }), () => ({ error: true }));
      const abort = () => fail();
      signal?.addEventListener("abort", abort, { once: true });
      try {
        await emit({ type: "tool-call", id, name: TOOL_NAME, arguments: args });
        const outcome = await settled;
        if (outcome.error || failure || signal?.aborted) throw new Error("tool-unavailable");
        return outcome.value;
      } catch {
        fail();
        throw new Error("tool-unavailable");
      } finally {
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
