import { createDiagnosticWriter } from "./diagnostics.mjs";
import { PI_SDK_VERSION } from "./sdk-version.mjs";
import { OPERATION_PROTOCOL_VERSION } from "./protocol-versions.mjs";

export { OPERATION_PROTOCOL_VERSION };
export { PI_SDK_VERSION };
export const MAX_OPERATION_REQUEST_BYTES = 64 * 1024;
export const MAX_OPERATION_FRAME_BYTES = 64 * 1024;
export const DEFAULT_OPERATION_DEADLINE_MS = 5_000;
export const OPERATION_ERROR_KINDS = new Set([
  "missing-credential", "missing-base-url", "invalid-credential", "provider-unavailable", "model-unavailable",
  "rate-limited", "request-timeout", "unsupported-capability", "pi-node-missing", "pi-node-invalid",
  "pi-node-version", "pi-runtime-invalid", "pi-config-invalid", "unknown",
]);

export function operationWorkerIsMain(filename, executable = process.argv[1]) {
  return typeof executable === "string" && executable.split(/[\\/]/).at(-1) === filename;
}

export function operationReadyFrame(node = process.versions.node) {
  return {
    version: OPERATION_PROTOCOL_VERSION,
    event: { type: "ready", sdk: PI_SDK_VERSION, node },
  };
}

export function operationResultFrame(requestId, operation, result) {
  return {
    version: OPERATION_PROTOCOL_VERSION,
    event: { type: "operation-result", requestId, operation, result },
  };
}

export function operationErrorFrame(requestId, operation, error) {
  const kind = normalizeOperationErrorKind(error);
  const status = Number.isInteger(error?.statusCode)
    ? error.statusCode
    : Number.isInteger(error?.status)
      ? error.status
      : undefined;
  return {
    version: OPERATION_PROTOCOL_VERSION,
    event: {
      type: "error", requestId, operation, kind,
      ...(status >= 100 && status <= 599 ? { status } : {}),
    },
  };
}

export function normalizeOperationErrorKind(error) {
  const candidate = error instanceof Error ? error.message : error?.kind ?? error;
  if (candidate === "operation-timeout") return "request-timeout";
  return typeof candidate === "string" && OPERATION_ERROR_KINDS.has(candidate) ? candidate : "provider-unavailable";
}

/**
 * Run one bounded, single-request operation over stdin/stdout JSONL.
 * Operation workers never expose a general RPC channel or accept a second request.
 */
export async function runOperationWorker({
  operation,
  validate,
  execute,
  input = process.stdin,
  output = process.stdout,
  signal: externalSignal,
  deadlineMs = DEFAULT_OPERATION_DEADLINE_MS,
  requestByteLimit = MAX_OPERATION_REQUEST_BYTES,
  frameByteLimit = MAX_OPERATION_FRAME_BYTES,
  diagnostic = createDiagnosticWriter(),
  captureConsole = input === process.stdin && output === process.stdout,
} = {}) {
  if (typeof operation !== "string" || !operation || typeof validate !== "function" || typeof execute !== "function") {
    throw new Error("invalid-operation-worker");
  }
  if (!Number.isFinite(deadlineMs) || deadlineMs <= 0) throw new Error("invalid-operation-deadline");
  const diagnose = (stage, detail) => {
    try { diagnostic?.(stage, detail)?.catch?.(() => {}); } catch { /* Diagnostics remain optional. */ }
  };
  if (captureConsole) {
    process.stderr.on("error", () => {});
    // Provider SDK console output must not corrupt stdout or bypass redaction.
    // This is a dedicated one-request child: keep the boundary through shutdown,
    // including a dependency that resolves after cancellation.
    for (const method of ["debug", "error", "info", "log", "warn", "dir", "trace"]) {
      console[method] = (...values) => diagnose(`worker.console.${method}`, { values });
    }
  }
  const controller = new AbortController();
  const abort = () => controller.abort(externalSignal?.reason ?? new Error("operation-cancelled"));
  if (externalSignal?.aborted) abort();
  else externalSignal?.addEventListener("abort", abort, { once: true });
  const deadline = setTimeout(() => controller.abort(new Error("operation-timeout")), deadlineMs);
  const failIfAborted = () => {
    if (!controller.signal.aborted) return;
    const reason = controller.signal.reason;
    throw reason instanceof Error ? reason : new Error("operation-cancelled");
  };
  let acceptedRequest;
  let terminalStarted = false;
  const run = (async () => {
    failIfAborted();
    await writeFrame(output, operationReadyFrame());
    failIfAborted();
    const request = validate(await readSingleRequest(input, requestByteLimit));
    failIfAborted();
    if (request.operation !== operation) throw new Error("invalid-operation");
    acceptedRequest = request;
    try { diagnostic?.registerSecret?.(request.apiKey); } catch { /* Optional sink. */ }
    diagnose("operation.request", { operation, requestId: request.requestId, providerId: request.providerId, servicePresetId: request.servicePresetId, apiFormat: request.apiFormat, model: request.model ?? request.modelId });
    const result = await execute(request, { signal: controller.signal, diagnostic });
    failIfAborted();
    const frame = operationResultFrame(request.requestId, operation, result);
    terminalStarted = true;
    await writeFrame(output, frame, frameByteLimit);
    diagnose("operation.completed", { operation, requestId: request.requestId, status: result?.status });
    return frame;
  })();
  // A blocked input/provider must observe cancellation even if it never resolves.
  const cancelled = new Promise((_, reject) => {
    controller.signal.addEventListener("abort", () => {
      const reason = controller.signal.reason;
      reject(reason instanceof Error ? reason : new Error("operation-cancelled"));
    }, { once: true });
  });
  run.catch(() => {});
  try {
    return await Promise.race([run, cancelled]);
  } catch (error) {
    diagnose("operation.exception", { operation, requestId: acceptedRequest?.requestId, error });
    if (acceptedRequest && !terminalStarted) {
      terminalStarted = true;
      await writeFrame(output, operationErrorFrame(acceptedRequest.requestId, operation, error)).catch(() => {});
    }
    throw error;
  } finally {
    clearTimeout(deadline);
    externalSignal?.removeEventListener("abort", abort);
    input.destroy?.();
  }
}

export async function readSingleRequest(input, byteLimit = MAX_OPERATION_REQUEST_BYTES) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of input) {
    const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += value.length;
    if (bytes > byteLimit) throw new Error("operation-request-budget");
    chunks.push(value);
  }
  let source;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new Error("operation-request-utf8");
  }
  const lines = source.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length !== 1) throw new Error("operation-request-count");
  try {
    return JSON.parse(lines[0]);
  } catch {
    throw new Error("operation-request-json");
  }
}

export function writeFrame(output, frame, byteLimit = MAX_OPERATION_FRAME_BYTES) {
  const line = `${JSON.stringify(frame)}\n`;
  if (Buffer.byteLength(line) > byteLimit) throw new Error("operation-frame-budget");
  return new Promise((resolve, reject) => output.write(line, (error) => error ? reject(error) : resolve()));
}
