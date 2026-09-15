import { PROTOCOL_VERSION, runTurn } from "./agent.mjs";
import { createWorkerInput } from "./worker-input.mjs";

export async function runWorker({ run = runTurn, deadlineMs = 120000, shutdownMs = 1000 } = {}) {
  const controller = new AbortController();
  let shutdown;
  const abort = () => controller.abort();
  const onAbort = () => {
    process.exitCode = 1;
    // A provider or pipe that ignores cancellation must not outlive the request owner.
    shutdown ??= setTimeout(() => process.exit(1), shutdownMs);
  };
  controller.signal.addEventListener("abort", onAbort, { once: true });
  process.once("SIGTERM", abort);
  process.once("SIGINT", abort);
  process.stdout.on("error", abort);

  function emit(event) {
    return new Promise((resolve, reject) => {
      if (controller.signal.aborted) { reject(new Error("worker-closed")); return; }
      const line = `${JSON.stringify({ version: PROTOCOL_VERSION, event })}\n`;
      if (Buffer.byteLength(line) > 65536) { reject(new Error("frame-budget")); return; }
      process.stdout.write(line, (error) => error ? reject(error) : resolve());
    });
  }

  // Native authorization can remain pending indefinitely; only active model/worker time consumes this budget.
  const deadline = createActiveDeadline(abort, deadlineMs);
  const input = createWorkerInput(process.stdin, controller, emit, (pending) => pending ? deadline.pause() : deadline.resume());
  try {
    await emit({ type: "ready", sdk: "0.85.1", node: process.versions.node });
    const request = await input.readRequest();
    await emit(await run(request, emit, { signal: controller.signal, executeTool: input.executeTool }));
  } catch {
    // Never print SDK errors, request payloads, credentials, or provider bodies.
    await emit({ type: "error", kind: "provider-unavailable" }).catch(() => {});
    process.exitCode = 1;
  } finally {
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
