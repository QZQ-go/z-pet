// Protocol fault injection for Rust tests. The application never launches this entrypoint.
const emit = ({ version = 1, ...event }) => process.stdout.write(`${JSON.stringify({ version, event })}\n`);
emit({ type: "ready", sdk: "0.85.1" });
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const mode = JSON.parse(Buffer.concat(chunks).toString()).mode;
if (mode === "oversized") process.stdout.write("x".repeat(65537));
else if (mode === "wrong-version") emit({ version: 2, type: "text-delta", delta: "no" });
else if (mode === "invalid-kind") emit({ type: "error", kind: "private-key-or-body" });
else if (mode === "extra-field") emit({ type: "text-delta", delta: "no", secret: "private" });
else if (mode === "empty") emit({ type: "completed" });
else if (mode === "error") emit({ type: "error", kind: "rate-limited", status: 429 });
else {
  emit({ type: "text-delta", delta: "OK" });
  if (mode === "stall") setInterval(() => {}, 1000);
  else if (mode !== "truncated") {
    emit({ type: "completed" });
    if (mode === "extra") emit({ type: "text-delta", delta: "late" });
    if (mode === "crash") process.exitCode = 1;
  }
}
