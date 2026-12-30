import { PROTOCOL_VERSION, runTurn } from "./agent.mjs";
import { createWorkerInput } from "./worker-input.mjs";
import { createDiagnosticWriter } from "./diagnostics.mjs";
import { MAX_TOOL_CALL_FRAME_BYTES } from "./file-tools.mjs";
import { PI_SDK_VERSION } from "./sdk-version.mjs";

const MAX_TEXT_BATCH_CHARS = 4096;
const TEXT_BATCH_DELAY_MS = 16;

export async function runWorker({ run = runTurn, deadlineMs = 120000, shutdownMs = 1000 } = {}) {
  const controller = new AbortController();
  const diagnostic = createDiagnosticWriter();
  let metadataOnly = false;
  // The diagnostic pipe is optional and cannot abort the model request.
  process.stderr.on("error", () => {});
  // The SDK prints malformed provider stream fragments through console.error.
  // This dedicated worker keeps all console output inside the same redaction
  // boundary and protects stdout's protocol in both detailed and quiet modes.
  for (const method of ["debug", "error", "info", "log", "warn", "dir", "trace"]) {
    console[method] = (...values) => {
      if (!metadataOnly) diagnostic("worker.console." + method, { values });
    };
  }
  let shutdown;
  let bufferedText = "";
  let textTimer;
  let textWrite;
  const abort = () => controller.abort();
  const onAbort = () => {
    clearTimeout(textTimer);
    bufferedText = "";
    process.exitCode = 1;
    // A provider or pipe that ignores cancellation must not outlive the request owner.
    shutdown ??= setTimeout(() => process.exit(1), shutdownMs);
  };
  controller.signal.addEventListener("abort", onAbort, { once: true });
  process.once("SIGTERM", abort);
  process.once("SIGINT", abort);
  process.stdout.on("error", abort);

  function writeFrame(event) {
    return new Promise((resolve, reject) => {
      if (controller.signal.aborted) { reject(new Error("worker-closed")); return; }
      const line = `${JSON.stringify({ version: PROTOCOL_VERSION, event })}\n`;
      const limit = event.type === "tool-call" ? MAX_TOOL_CALL_FRAME_BYTES : 65536;
      if (Buffer.byteLength(line) > limit) { reject(new Error("frame-budget")); return; }
      process.stdout.write(line, (error) => error ? reject(error) : resolve());
    });
  }

  function flushText() {
    clearTimeout(textTimer);
    textTimer = undefined;
    if (!bufferedText) return textWrite;
    const delta = bufferedText;
    bufferedText = "";
    textWrite = writeFrame({ type: "text-delta", delta }).finally(() => { textWrite = undefined; });
    return textWrite;
  }

  async function emit(event) {
    if (event.type !== "text-delta") {
      await flushText();
      return writeFrame(event);
    }
    // Once a timer starts a write, wait for the pipe before buffering more text.
    if (textWrite) await textWrite;
    if (bufferedText.length + event.delta.length > MAX_TEXT_BATCH_CHARS) await flushText();
    if (controller.signal.aborted) throw new Error("worker-closed");
    if (event.delta.length >= MAX_TEXT_BATCH_CHARS) return writeFrame(event);
    bufferedText += event.delta;
    if (bufferedText.length === MAX_TEXT_BATCH_CHARS) return flushText();
    textTimer ??= setTimeout(() => flushText()?.catch(abort), TEXT_BATCH_DELAY_MS);
  }

  // Time spent in the native tool RPC does not count toward the active model/worker budget.
  const deadline = createActiveDeadline(abort, deadlineMs);
  const input = createWorkerInput(process.stdin, controller, emit, (pending) => pending ? deadline.pause() : deadline.resume());
  try {
    await emit({ type: "ready", sdk: PI_SDK_VERSION, node: process.versions.node });
    const request = await input.readRequest();
    metadataOnly = Boolean(request.desktopObservation || request.touchReply);
    diagnostic.registerSecret(request.apiKey);
    const imagePartCount = request.messages.reduce((count, message) =>
      count + (Array.isArray(message.parts) ? message.parts.filter((part) => part?.type === "image").length : 0), 0);
    if (!metadataOnly) diagnostic("worker.request", { model: request.model, servicePresetId: request.servicePresetId, messageCount: request.messages.length, imagePartCount, fileTools: request.fileTools, webSearch: request.webSearch, petFeedback: request.petFeedback, appTools: request.appTools, dailyTools: request.dailyTools === true });
    await emit(await run(request, emit, {
      signal: controller.signal,
      executeTool: input.executeTool,
      diagnostic,
      ...(request.reasoning === undefined ? {} : { reasoning: request.reasoning }),
    }));
  } catch (error) {
    diagnostic("worker.exception", metadataOnly ? {} : { error });
    await emit({ type: "error", kind: "provider-unavailable" }).catch(() => {});
    process.exitCode = 1;
  } finally {
    clearTimeout(textTimer);
    input.dispose();
    deadline.dispose();
    process.removeListener("SIGTERM", abort);
    process.removeListener("SIGINT", abort);
    controller.signal.removeEventListener("abort", onAbort);
    // Keep the bounded exit after cancellation even if a dependency leaks an active handle.
    shutdown?.unref();
  }
}

export function createActiveDeadline(abort, deadlineMs) {
  let remaining = deadlineMs;
  let since;
  let timer;
  let disposed = false;
  const pause = () => {
    if (since === undefined) return;
    remaining = Math.max(0, remaining - (performance.now() - since));
    clearTimeout(timer);
    since = undefined;
  };
  const resume = () => {
    if (disposed || since !== undefined) return;
    since = performance.now();
    timer = setTimeout(abort, remaining);
  };
  resume();
  return { pause, resume, dispose() { pause(); disposed = true; } };
}
