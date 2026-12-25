import { runTurn } from "./agent.mjs";
import { runWorker } from "./worker-runtime.mjs";
import { startHistoryFixture } from "./fixture-history-server.mjs";

await runWorker({ run: async (request, emit, options) => {
  const server = await startHistoryFixture(process.env.ZPET_HISTORY_FIXTURE);
  try {
    return await runTurn({ ...request, baseUrl: server.baseURL }, emit, options);
  } finally {
    await server.close();
  }
} });
