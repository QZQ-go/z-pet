import { PROTOCOL_VERSION, runTurn } from "./agent.mjs";
import { createWorkerInput } from "./worker-input.mjs";

function emit(event) {
  return new Promise((resolve, reject) => {
    const line = `${JSON.stringify({ version: PROTOCOL_VERSION, event })}\n`;
    if (Buffer.byteLength(line) > 65536) { reject(new Error("frame-budget")); return; }
    process.stdout.write(line, (error) => error ? reject(error) : resolve());
  });
}

const controller = new AbortController();
const input = createWorkerInput(process.stdin, controller, emit);
const deadline = setTimeout(() => process.exit(1), 120000);
process.once("SIGTERM", () => controller.abort());
try {
  await emit({ type: "ready", sdk: "0.85.1" });
  const request = await input.readRequest();
  await emit(await runTurn(request, emit, { signal: controller.signal, executeTool: input.executeTool }));
} catch {
  // Never print SDK errors, request payloads, credentials, or provider bodies.
  await emit({ type: "error", kind: "provider-unavailable" }).catch(() => {});
  process.exitCode = 1;
} finally {
  input.dispose();
  clearTimeout(deadline);
}
