// Native protocol tests only. The application never starts this worker.
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const emit = (event) => process.stdout.write(`${JSON.stringify({ version: 6, event })}\n`);
emit({ type: "ready", sdk: "0.85.1", node: "24.0.0" });
const { mode, args } = JSON.parse((await lines.next()).value);
if (mode === "read-then-skills-list") {
  emit({ type: "tool-call", id: "tool-1", name: "read", arguments: args?.read ?? { path: "config" } });
  const first = JSON.parse((await lines.next()).value);
  if (first.version !== 6 || first.type !== "tool-result" || first.id !== "tool-1") process.exit(1);
  emit({ type: "tool-call", id: "tool-2", name: "skills_list", arguments: {} });
  const second = JSON.parse((await lines.next()).value);
  if (second.version !== 6 || second.type !== "tool-result" || second.id !== "tool-2") process.exit(1);
  emit({ type: "text-delta", delta: JSON.stringify(second.result) });
  emit({ type: "completed" });
  process.stdin.destroy();
  process.exit(0);
}
if (mode === "cancel-before-tool") {
  emit({ type: "text-delta", delta: "Preparing a file." });
  // Allow the receiver to request cancellation before the tool frame exists.
  await pause(100);
}
const appToolName = mode.startsWith("app-tool:") ? mode.slice("app-tool:".length) : "app_list_capabilities";
const name = mode === "wrong-tool" ? "shell" : mode.startsWith("pet-action") ? "suggest_pet_action" : mode.startsWith("app-tool") ? appToolName : "create_text_file";
emit({ type: "tool-call", id: mode === "wrong-id" ? "tool-2" : "tool-1", name, arguments: args });
const result = JSON.parse((await lines.next()).value);
if (result.version !== 6 || result.type !== "tool-result" || result.id !== "tool-1") process.exit(1);
if (mode === "replay") emit({ type: "tool-call", id: "tool-1", name: "create_text_file", arguments: args });
emit({ type: "text-delta", delta: JSON.stringify(result.result) });
emit({ type: "completed" });
process.stdin.destroy();
