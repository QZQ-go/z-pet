// Protocol fault injection for Rust tests. The application never launches this entrypoint.
import { createInterface } from "node:readline";
import { PROTOCOL_VERSION } from "./agent.mjs";
const emit = ({ version = PROTOCOL_VERSION, ...event }) => process.stdout.write(`${JSON.stringify({ version, event })}\n`);
emit({ type: "ready", sdk: "1.3.0", node: "24.0.0" });
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const mode = JSON.parse((await lines.next()).value).mode;
if (mode === "oversized") process.stdout.write("x".repeat(65537));
else if (mode === "wrong-version") emit({ version: 2, type: "text-delta", delta: "no" });
else if (mode === "invalid-kind") emit({ type: "error", kind: "private-key-or-body" });
else if (mode === "extra-field") emit({ type: "text-delta", delta: "no", secret: "private" });
else if (mode === "empty") emit({ type: "completed" });
else if (mode === "error") emit({ type: "error", kind: "rate-limited", status: 429 });
else if (mode === "error-stall") emit({ type: "error", kind: "provider-unavailable" });
else if (mode === "tool" || mode === "tool-stall") {
  emit({ type: "tool-call", id: "tool-1", name: "create_text_file", arguments: { path: "fixture.txt", content: "fixture" } });
  if (mode === "tool-stall") await new Promise(() => setInterval(() => {}, 1000));
  else {
    const result = JSON.parse((await lines.next()).value);
    emit({ type: "text-delta", delta: result.result.ok ? "created" : result.result.code });
    emit({ type: "completed" });
  }
}
else {
  emit({ type: "text-delta", delta: "OK" });
  if (mode === "stall") setInterval(() => {}, 1000);
  else if (mode !== "truncated") {
    emit({ type: "completed" });
    if (mode === "extra") emit({ type: "text-delta", delta: "late" });
    if (mode === "crash") process.exitCode = 1;
    if (mode === "complete-stall") setInterval(() => {}, 1000);
  }
}
if (mode === "error-stall") setInterval(() => {}, 1000);
if (mode !== "stall" && mode !== "error-stall") process.stdin.destroy();
