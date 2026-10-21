// Test parent for verifying OS pipe closure after an abrupt host exit.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const child = spawn(process.execPath, [fileURLToPath(new URL("./fixture-lifecycle-worker.mjs", import.meta.url)), "waiting"], {
  stdio: ["pipe", "pipe", "pipe"],
});
process.stdout.write(`${JSON.stringify({ version: 5, event: { type: "worker-pid", pid: child.pid } })}\n`);
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);
child.stdin.write(`${JSON.stringify({
  version: 6, assistantContext: "Workspace: /pet-space; permission: approval", fileTools: false, webSearch: false, petFeedback: false, appTools: false, model: "deepseek-flash", apiKey: "fixture-key", baseUrl: "https://opencode.ai/inference/go/openai/v1",
  messages: [{ role: "user", content: "Host exit fixture" }],
})}\n`);
