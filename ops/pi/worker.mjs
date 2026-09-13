import { MAX_REQUEST_BYTES, PROTOCOL_VERSION, runTurn } from "./agent.mjs";

function emit(event) {
  return new Promise((resolve, reject) => {
    process.stdout.write(`${JSON.stringify({ version: PROTOCOL_VERSION, event })}\n`, (error) => error ? reject(error) : resolve());
  });
}

async function readRequest() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > MAX_REQUEST_BYTES) throw new Error("request-budget");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const controller = new AbortController();
const deadline = setTimeout(() => process.exit(1), 120000);
process.once("SIGTERM", () => controller.abort());
try {
  await emit({ type: "ready", sdk: "0.85.1" });
  const request = await readRequest();
  await emit(await runTurn(request, emit, { signal: controller.signal }));
} catch {
  // Never print SDK errors, request payloads, credentials, or provider bodies.
  await emit({ type: "error", kind: "provider-unavailable" }).catch(() => {});
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
}
