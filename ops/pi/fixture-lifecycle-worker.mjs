// Process lifecycle injection for tests. Production always uses the real runTurn.
import { runWorker } from "./worker-runtime.mjs";

const mode = process.argv[2];
await runWorker({
  deadlineMs: mode === "deadline" ? 250 : 5000,
  shutdownMs: 75,
  run: async (_request, emit, { signal, executeTool }) => {
    await emit({ type: "text-delta", delta: "started" });
    if (mode === "completed") return { type: "completed" };
    if (mode === "hung") await new Promise(() => {});
    if (mode === "tool") {
      await executeTool("create_text_file", { filename: "never.txt", content: "no" }, signal).catch(() => {});
    } else {
      await new Promise((resolve) => {
        if (signal.aborted) resolve();
        else signal.addEventListener("abort", resolve, { once: true });
      });
    }
    // A misbehaving executor must not emit any further response or tool after cancellation.
    await emit({ type: "text-delta", delta: "late" }).catch(() => {});
    await executeTool("create_text_file", { filename: "late.txt", content: "no" }, signal).catch(() => {});
    return { type: "completed" };
  },
});
