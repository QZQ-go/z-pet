import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentSession, SettingsManager } from "@earendil-works/pi-coding-agent";
import { runSyntheticModel, model, syntheticProvider } from "./model.mjs";

// Invoked only by the runner with a synthetic Home and sanitized env.
const profile = process.env.ZPET_PROFILE_HOME;
if (!profile || process.env.PI_CODING_AGENT_DIR !== join(profile, "decoy-pi")) {
  throw new Error("Run defaults.mjs through the isolated session spike runner");
}
const cwd = mkdtempSync(join(profile, "defaults-"));
globalThis.fetch = () => { throw new Error("The session spike is offline"); };
const { session, extensionsResult } = await createAgentSession({ cwd, model });
const turn = { scenario: "retry", modelCalls: 0, emit() {} };
session.modelRuntime.registerNativeProvider(syntheticProvider((selectedModel, context, options) =>
  runSyntheticModel(turn, selectedModel, context, options)));
const events = [];
session.subscribe((event) => {
  if (event.type === "auto_retry_start" || event.type === "auto_retry_end") events.push(event.type);
});
await session.prompt("Fail once.");
const result = {
  vanillaRetry: SettingsManager.inMemory().getRetrySettings(),
  vanillaProviderRetry: SettingsManager.inMemory().getProviderRetrySettings(),
  settingsFromDecoy: session.settingsManager.getRetrySettings(),
  activeTools: session.getActiveToolNames(),
  extensions: extensionsResult.extensions.length,
  skills: session.resourceLoader.getSkills().skills.map(({ name }) => name),
  prompts: session.resourceLoader.getPrompts().prompts.map(({ name }) => name),
  agentContext: session.resourceLoader.getAgentsFiles().agentsFiles.some(({ content }) => content.includes("GLOBAL_PI_MARKER")),
  credentialProviders: (await session.modelRuntime.listCredentials()).map(({ providerId }) => providerId),
  failedModelCalls: turn.modelCalls,
  retryEvents: events,
};
session.dispose();
console.log(JSON.stringify(result));
