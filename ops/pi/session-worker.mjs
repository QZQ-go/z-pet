import { runSessionTurn } from "./session-turn.mjs";
import { runWorker } from "./worker-runtime.mjs";

// Hosted turns only (ZP-2026-0195.4). The general worker stays small; this
// entry adds Pi's session store for the effective history.
await runWorker({ run: runSessionTurn });
