import { Agent } from "@earendil-works/pi-agent-core";
import { model, runSyntheticModel } from "./model.mjs";

// One process and a new Core Agent with externally supplied history per request.
const turn = { scenario: "second", modelCalls: 0, emit() {} };
const readyRssBytes = process.memoryUsage.rss();
const startedAt = performance.now();
const agent = new Agent({
  initialState: {
    model, tools: [], systemPrompt: "Z-Pet session spike system prompt",
    messages: [
      { role: "user", content: "Remember the word amber.", timestamp: Date.now() },
      { role: "assistant", content: [{ type: "text", text: "remembered amber" }],
        api: model.api, provider: model.provider, model: model.id, stopReason: "stop", timestamp: Date.now() },
    ],
  },
  streamFn: (selectedModel, context, options) => runSyntheticModel(turn, selectedModel, context, options),
});
await agent.prompt("Which word did I ask you to remember?");
const final = agent.state.messages.at(-1);
if (final.content[0]?.text !== "recalled amber") throw new Error("Baseline could not recall the supplied history");
console.log(JSON.stringify({ readyRssBytes, elapsedMs: performance.now() - startedAt }));
