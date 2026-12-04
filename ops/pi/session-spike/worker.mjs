import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { InMemoryCredentialStore, InMemoryModelsStore, PI_AI_VERSION } from "@earendil-works/pi-ai";
import { inspectMessages, model, runSyntheticModel, syntheticProvider, waitForApproval } from "./model.mjs";

const profileHome = process.env.ZPET_PROFILE_HOME;
if (!profileHome || !isAbsolute(profileHome)) throw new Error("Set ZPET_PROFILE_HOME to an isolated temporary profile");
const profile = realpathSync(profileHome);
const relativeProfile = relative(realpathSync(tmpdir()), profile);
if (!relativeProfile || relativeProfile.startsWith("..") || isAbsolute(relativeProfile)) {
  throw new Error("The session spike profile must live under the OS temporary directory");
}
const sessionDir = join(profile, "data", "conversations", "pi-session-spike");
const agentDir = join(profile, "spike-config");
const cwd = join(profile, "spike-workspace");
for (const directory of [sessionDir, agentDir, cwd]) mkdirSync(directory, { recursive: true });

// No provider request in this probe should reach the network.
globalThis.fetch = () => { throw new Error("The session spike is offline"); };
const sessions = new Map();
const active = new Map();
const activeByPiId = new Map();
const publish = (type, fields = {}) => process.stdout.write(`${JSON.stringify({ type, pid: process.pid, ...fields })}\n`);

const validId = (value) => typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value);
const entries = (manager) => manager.getEntries().map((entry) => ({
  type: entry.type,
  ...(entry.type === "message" ? inspectMessages([entry.message])[0] : {}),
}));

const settingsManager = SettingsManager.inMemory({
  retry: { enabled: false, provider: { maxRetries: 0 } },
  compaction: { enabled: false },
  cacheWarming: "off",
});
const resourceLoader = new DefaultResourceLoader({
  cwd, agentDir, settingsManager, systemPrompt: "Z-Pet session spike system prompt",
  noContextFiles: true, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true,
});
await resourceLoader.reload();
const modelRuntime = await ModelRuntime.create({
  credentials: new InMemoryCredentialStore(),
  modelsPath: null,
  modelsStore: new InMemoryModelsStore(),
  refreshOnCreate: false,
});
modelRuntime.registerNativeProvider(syntheticProvider((selectedModel, context, options) => {
  const turn = activeByPiId.get(options.sessionId);
  if (!turn) throw new Error("No active synthetic turn");
  return runSyntheticModel(turn, selectedModel, context, options);
}));

function sessionPath(sessionId) {
  return join(sessionDir, `${sessionId}.jsonl`);
}

function reopen(sessionId) {
  const path = sessionPath(sessionId);
  if (!existsSync(path)) throw new Error("No persisted session");
  return SessionManager.open(path, sessionDir, cwd);
}

async function load(sessionId) {
  const cached = sessions.get(sessionId);
  if (cached) return cached;
  const path = sessionPath(sessionId);
  const manager = SessionManager.open(path, sessionDir, cwd);
  const turn = () => active.get(sessionId);
  const { session } = await createAgentSession({
    cwd, agentDir, settingsManager, resourceLoader, modelRuntime, model, sessionManager: manager,
    tools: ["increment_counter"], thinkingLevel: "off",
    customTools: [{
      name: "increment_counter",
      label: "Increment synthetic counter",
      description: "Append one line to the isolated counter file after host approval",
      parameters: { type: "object", properties: {}, additionalProperties: false },
      async execute(toolCallId, _params, signal) {
        const allowed = await waitForApproval(turn(), signal, toolCallId);
        if (!allowed || signal?.aborted) throw new Error("Approval absent");
        const fd = join(sessionDir, `${sessionId}.counter`);
        writeFileSync(fd, `${toolCallId}\n`, { encoding: "utf8", flag: "a" });
        return { content: [{ type: "text", text: "counter incremented" }], details: { countDelta: 1 } };
      },
    }],
  });
  sessions.set(sessionId, session);
  return session;
}

function relay(turn, event) {
  switch (event.type) {
    case "message_update":
      if (event.assistantMessageEvent.type === "text_delta") turn.emit("text-delta", { delta: event.assistantMessageEvent.delta });
      break;
    case "message_end": {
      if (event.message.role !== "assistant") break;
      const message = inspectMessages([event.message])[0];
      const persisted = reopen(turn.sessionId).getEntries().at(-1)?.message;
      turn.emit("model-step-ended", { message,
        finalReadable: JSON.stringify(persisted) === JSON.stringify(event.message) });
      break;
    }
    case "tool_execution_end":
      turn.emit("tool-execution-ended", { toolCallId: event.toolCallId, isError: event.isError });
      break;
    case "turn_end":
      turn.emit("pi-turn-ended", {
        toolResultCount: event.toolResults.length,
        persistedLastMessage: entries(reopen(turn.sessionId)).at(-1),
      });
      break;
    case "agent_end":
      turn.emit("run-ended", { willRetry: event.willRetry });
      break;
    case "agent_settled":
      turn.emit("run-settled", { aborted: event.aborted, entries: entries(reopen(turn.sessionId)) });
      break;
  }
}

async function start(command) {
  const { sessionId, turnId, scenario } = command;
  if (!validId(turnId) || !["first", "second", "paused", "crash", "retry"].includes(scenario)) throw new Error("Invalid turn");
  if (active.has(sessionId)) throw new Error("Session already running");
  const turn = {
    sessionId, turnId, scenario, modelCalls: 0, startedAt: performance.now(),
    emit: (type, fields) => publish(type, { sessionId, turnId, ...fields }),
  };
  active.set(sessionId, turn);
  let unsubscribe;
  try {
    const session = await load(sessionId);
    turn.session = session;
    if (turn.closing) return;
    activeByPiId.set(session.sessionId, turn);
    session.setActiveToolsByName(scenario === "crash" ? ["increment_counter"] : []);
    unsubscribe = session.subscribe((event) => relay(turn, event));
    turn.emit("turn-started", { piSessionId: session.sessionId, tools: session.getActiveToolNames() });
    await session.prompt({
      first: "Remember the word amber.", second: "Which word did I ask you to remember?",
      paused: "Stream two fragments.", crash: "Increment the counter once.", retry: "Fail once.",
    }[scenario]);
    const final = inspectMessages(session.messages).findLast((message) => message.role === "assistant");
    turn.status = final?.stopReason === "aborted" ? "stopped" : final?.stopReason === "stop" ? "completed" : "failed";
    turn.terminal = { final, idle: session.isIdle, modelCalls: turn.modelCalls,
      elapsedMs: performance.now() - turn.startedAt, entries: entries(reopen(sessionId)) };
  } finally {
    unsubscribe?.();
    active.delete(sessionId);
    activeByPiId.delete(turn.session?.sessionId);
  }
  turn.emit("turn-finished", { status: turn.status, ...turn.terminal });
}

async function handle(command) {
  const { type, sessionId, turnId } = command;
  if (type === "configuration") {
    publish("configuration", {
      extensions: resourceLoader.getExtensions().extensions.length,
      skills: resourceLoader.getSkills().skills.length,
      prompts: resourceLoader.getPrompts().prompts.length,
      themes: resourceLoader.getThemes().themes.length,
      contextFiles: resourceLoader.getAgentsFiles().agentsFiles.length,
      credentialProviders: (await modelRuntime.listCredentials()).map(({ providerId }) => providerId),
      sessionRetry: settingsManager.getRetrySettings().enabled,
      providerRetries: settingsManager.getProviderRetrySettings().maxRetries,
    });
    return;
  }
  if (type === "rss") {
    publish("rss", { rssBytes: process.memoryUsage.rss(), sessions: sessions.size, active: active.size });
    return;
  }
  if (!validId(sessionId)) throw new Error("Invalid session id");
  if (type === "start") return start(command);
  if (type === "inspect") {
    const manager = reopen(sessionId);
    publish("inspected", { sessionId, piSessionId: manager.getSessionId(),
      entries: entries(manager), context: inspectMessages(manager.buildSessionContext().messages) });
    return;
  }
  if (type === "dispose") {
    if (active.has(sessionId)) throw new Error("Session already running");
    sessions.get(sessionId)?.dispose();
    sessions.delete(sessionId);
    publish("disposed", { sessionId });
    return;
  }
  const turn = active.get(sessionId);
  if (!turn || turnId !== turn.turnId) throw new Error("No matching active turn");
  if (type === "abort") await turn.session.abort();
  else if (type === turn.control && turn.release) turn.release(true);
  else throw new Error("Invalid control");
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
const pending = new Set();
publish("ready", { sdk: PI_AI_VERSION, node: process.versions.node, rssBytes: process.memoryUsage.rss() });
for await (const line of input) {
  const request = Promise.resolve().then(() => {
    const command = JSON.parse(line);
    return handle(command).catch((error) => publish("error", { sessionId: command.sessionId, turnId: command.turnId, error: error.message }));
  }).catch((error) => publish("error", { error: error.message }));
  pending.add(request);
  void request.finally(() => pending.delete(request));
}
for (const turn of active.values()) {
  turn.closing = true;
  await turn.session?.abort();
}
await Promise.all(pending);
for (const session of sessions.values()) session.dispose();
