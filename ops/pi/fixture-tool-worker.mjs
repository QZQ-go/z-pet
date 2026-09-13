// Native protocol tests only. The application never starts this worker.
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const emit = (event) => process.stdout.write(`${JSON.stringify({ version: 2, event })}\n`);
emit({ type: "ready", sdk: "0.85.1" });
const { mode, args } = JSON.parse((await lines.next()).value);
if (mode === "cancel-before-tool") {
  emit({ type: "text-delta", delta: "Preparing a file." });
  // Allow the receiver to request cancellation before the tool frame exists.
  await pause(100);
}
emit({ type: "tool-call", id: mode === "wrong-id" ? "tool-2" : "tool-1", name: mode === "wrong-tool" ? "shell" : "create_text_file", arguments: args });
const result = JSON.parse((await lines.next()).value);
if (result.version !== 2 || result.type !== "tool-result" || result.id !== "tool-1") process.exit(1);
if (mode === "replay") emit({ type: "tool-call", id: "tool-1", name: "create_text_file", arguments: args });
emit({ type: "text-delta", delta: JSON.stringify(result.result) });
emit({ type: "completed" });
process.stdin.destroy();
