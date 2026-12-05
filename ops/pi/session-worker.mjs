import { runOperationWorker } from "./operation-worker.mjs";
import { FORK_BYTE_LIMIT, prepareSessionFork, validateSessionForkRequest } from "./session-fork.mjs";
import { runSessionTurn } from "./session-turn.mjs";
import { runWorker } from "./worker-runtime.mjs";

if (process.argv[2] === "--fork-session") {
  await runOperationWorker({
    operation: "fork-session",
    validate: validateSessionForkRequest,
    execute: prepareSessionFork,
    deadlineMs: 30_000,
    requestByteLimit: FORK_BYTE_LIMIT,
    frameByteLimit: FORK_BYTE_LIMIT,
  }).catch(() => { process.exitCode = 1; });
} else {
  await runWorker({ run: runSessionTurn });
}
