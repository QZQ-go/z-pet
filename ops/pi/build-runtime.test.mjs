import { PROTOCOL_VERSION } from "./agent.mjs";
import { createHash } from "node:crypto";
import { fork, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildRuntime } from "./build-runtime.mjs";
import { responsesTextStream } from "./responses-fixture.mjs";
import { PI_SDK_VERSION } from "./sdk-version.mjs";

const fixture = `import assert from "node:assert/strict";
let calls = 0;
globalThis.fetch = async (url, init) => {
  assert.equal(String(url), "https://opencode.ai/inference/go/openai/v1/chat/completions");
  assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-key");
  const request = JSON.parse(init.body);
  assert.equal(request.messages.at(-1).content, calls ? '{"ok":true,"code":"created","bytes":5}' : "Hello");
  const tool = request.tools?.length && calls++ === 0;
  const delta = tool ? { tool_calls: [{ index: 0, id: "fixture-call", type: "function", function: {
    name: "create_text_file", arguments: '{"path":"hello.txt","content":"hello"}'
  } }] } : { content: "standalone response" };
  const body = "data: " + JSON.stringify({ choices: [{ delta, finish_reason: null }] }) + "\\n\\n"
    + "data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: tool ? "tool_calls" : "stop" }] }) + "\\n\\ndata: [DONE]\\n\\n";
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
};
process.on("exit", () => process.stderr.write(JSON.stringify({ maxRssKiB: process.resourceUsage().maxRSS })));
`;

// Independent Node processes use real filesystem operations, with small distinct
// resource sets so the test can detect mixed outputs without rebuilding the SDK.
const buildFixture = `
  import { once } from "node:events";
  import fs from "node:fs/promises";
  import { syncBuiltinESMExports } from "node:module";
  import path from "node:path";
  import { setTimeout } from "node:timers/promises";
  import { buildRuntime } from ${JSON.stringify(new URL("./build-runtime.mjs", import.meta.url).href)};

  const [outputDirectory, mode, writer] = process.argv.slice(2);
  const writeFile = fs.writeFile;
  const rename = fs.rename;
  fs.writeFile = async (filename, ...args) => {
    if (path.basename(filename) === "runtime-manifest.json" && mode === "write-fails") {
      throw Object.assign(new Error("injected staging write failure"), { code: "EIO" });
    }
    if (path.basename(filename) === "worker.mjs" && mode === "compete") {
      const marker = outputDirectory + ".writing";
      await writeFile(marker, writer, { flag: "wx" });
      try {
        await setTimeout(150);
        return await writeFile(filename, ...args);
      } finally {
        await fs.rm(marker);
      }
    }
    return writeFile(filename, ...args);
  };
  fs.rename = async (source, target) => {
    if (mode === "publish-fails" && path.basename(source).startsWith("staging-")) {
      throw Object.assign(new Error("injected publication failure"), { code: "EACCES" });
    }
    await rename(source, target);
    if (mode === "crash" && path.basename(target) === "previous") {
      const wait = once(process, "message");
      process.send("old output moved");
      await wait;
    }
  };
  syncBuiltinESMExports();

  const start = once(process, "message");
  process.send("ready");
  await start;
  const { manifest } = await buildRuntime({ outputDirectory, bundles: {
    content: new Map([
      ["worker.mjs", Buffer.from("export default " + JSON.stringify(writer))],
      ["catalog-" + writer + ".json", Buffer.from(JSON.stringify({ writer }))],
    ]),
    sourceHashes: {}, packages: [], vendoredComponents: [],
  } });
  console.log(JSON.stringify(manifest));
  process.disconnect();
`;

function startRuntimeBuild(directory, outputDirectory, mode, writer = "replacement") {
  const child = fork(path.join(directory, "build-fixture.mjs"), [outputDirectory, mode, writer], {
    execArgv: [], env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" },
    windowsHide: true, timeout: 75_000, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (bytes) => { stdout += bytes; });
  child.stderr.on("data", (bytes) => { stderr += bytes; });
  const completed = once(child, "close").then(([code, signal]) => ({ code, signal, stdout, stderr }));
  const nextMessage = () => Promise.race([
    once(child, "message").then(([message]) => message),
    completed.then(({ code, signal, stderr }) => {
      throw new Error(`Pi build child exited before sending a message (${code ?? signal}): ${stderr}`);
    }),
  ]);
  const ready = nextMessage();
  return { child, ready, nextMessage, completed };
}

async function expectCompleteRuntime(directory, expectedManifest) {
  const manifest = JSON.parse(await readFile(path.join(directory, "runtime-manifest.json"), "utf8"));
  expect(manifest).toEqual(expectedManifest);
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => (
    path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join("/")
  )).sort();
  expect(files).toEqual([...Object.keys(manifest.files), "runtime-manifest.json"].sort());
  for (const [filename, record] of Object.entries(manifest.files)) {
    const bytes = await readFile(path.join(directory, filename));
    expect(bytes.length, filename).toBe(record.bytes);
    expect(createHash("sha256").update(bytes).digest("hex"), filename).toBe(record.sha256);
  }
}

async function expectCleanBuild(outputDirectory) {
  expect((await readdir(`${outputDirectory}.build`)).sort()).toEqual([".zpet-pi-runtime-build", "lock.sqlite"]);
  const siblings = await readdir(path.dirname(outputDirectory));
  expect(siblings.filter((name) => name.startsWith(`${path.basename(outputDirectory)}.`)))
    .toEqual([`${path.basename(outputDirectory)}.build`]);
}

function runWorker(directory, fileTools = false, requestPatch = {}, fixtureName = "fixture.mjs") {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const child = spawn(process.execPath, ["--import", pathToFileURL(path.join(directory, fixtureName)).href, path.join(directory, "pi", "worker.mjs")], {
      cwd: directory, env: { PATH: path.dirname(process.execPath), HOME: directory, NODE_PATH: "", NODE_OPTIONS: "",
        ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } : {}) },
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let buffer = "";
    let stderr = "";
    let readyMs;
    const frames = [];
    const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Standalone worker timed out")); }, 15000);
    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
    child.stdin.on("error", () => {});
    child.stderr.on("data", (bytes) => { stderr += bytes; });
    child.stdout.on("data", (bytes) => {
      buffer += bytes;
      for (;;) {
        const newline = buffer.indexOf("\n");
        if (newline < 0) break;
        const frame = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        frames.push(frame);
        if (frame.event.type === "ready") {
          readyMs = performance.now() - started;
          child.stdin.write(`${JSON.stringify({
            version: PROTOCOL_VERSION, assistantContext: "Workspace: /pet-space; permission: approval", fileTools, webSearch: false, petFeedback: false, appTools: false, model: "deepseek-flash", apiKey: "fixture-key", baseUrl: "https://opencode.ai/inference/go/openai/v1",
            messages: [{ role: "user", content: "Hello" }], ...requestPatch,
          })}\n`);
        }
        if (frame.event.type === "tool-call") child.stdin.write(`${JSON.stringify({
          version: PROTOCOL_VERSION, type: "tool-result", id: frame.event.id, result: { ok: true, code: "created", bytes: 5 },
        })}\n`);
      }
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      resolve({ code, frames, buffer, stderr, readyMs, totalMs: performance.now() - started });
    });
  });
}

function runCatalogWorker(directory, request, entrypoint = "model-catalog-worker.mjs", fixtureName, detailed = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...(fixtureName ? ["--import", pathToFileURL(path.join(directory, fixtureName)).href] : []), path.join(directory, "pi", entrypoint)], {
      cwd: directory,
      env: { PATH: path.dirname(process.execPath), HOME: directory, NODE_PATH: "", NODE_OPTIONS: "", ...(detailed ? { ZPET_CHAT_DIAGNOSTICS: "detailed" } : {}) },
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Standalone catalog worker timed out")); }, 10000);
    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
    child.stdout.on("data", (bytes) => { stdout += bytes; });
    child.stderr.on("data", (bytes) => { stderr += bytes; });
    child.stdin.on("error", () => {});
    child.stdin.end(`${JSON.stringify(request)}\n`);
    child.on("close", (code) => {
      clearTimeout(timeout);
      resolve({ code, stdout, stderr });
    });
  });
}

const sessionFixture = `import fs from "node:fs";
const seen = process.env.ZPET_SESSION_SEEN;
const sse = (frames) => frames.map((frame) => "data: " + JSON.stringify(frame) + "\\n\\n").join("") + "data: [DONE]\\n\\n";
const chunk = (delta, finish_reason = null) => ({ choices: [{ delta, finish_reason }] });
globalThis.fetch = async (_url, init) => {
  const request = JSON.parse(init.body);
  const dialogue = request.messages.filter((message) => message.role !== "system");
  fs.appendFileSync(seen, JSON.stringify({ model: request.model, dialogue }) + "\\n");
  if (dialogue.at(-1).role === "tool") {
    // The final reply never arrives; the host kills this worker first.
    return new Promise(() => {});
  }
  if (request.model === "tool-model") {
    return new Response(sse([
      chunk({ tool_calls: [{ index: 0, id: "tool-call-1", type: "function", function: { name: "read", arguments: JSON.stringify({ path: "note.txt" }) } }] }),
      chunk({}, "tool_calls"),
    ]), { headers: { "content-type": "text/event-stream" } });
  }
  return new Response(sse([chunk({ content: request.model === "first-model" ? "first reply" : "retry reply" }), chunk({}, "stop")]),
    { headers: { "content-type": "text/event-stream" } });
};
`;

// One packaged session worker process. `killAfter` ends it with SIGKILL once a
// frame arrives, which models a host that exits between two durable writes.
function runSessionWorker(directory, request, killAfter = () => false) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", pathToFileURL(path.join(directory, "session-fixture.mjs")).href, path.join(directory, "pi", "session-worker.mjs")], {
      cwd: directory, env: { PATH: path.dirname(process.execPath), HOME: directory, NODE_PATH: "", NODE_OPTIONS: "",
        ZPET_SESSION_SEEN: path.join(directory, "seen.jsonl"), ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } : {}) },
      windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    const frames = [];
    let stderr = "";
    let buffer = "";
    const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Session worker timed out")); }, 15000);
    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
    child.stdin.on("error", () => {});
    child.stderr.on("data", (bytes) => { stderr += bytes; });
    child.stdout.on("data", (bytes) => {
      buffer += bytes;
      for (;;) {
        const newline = buffer.indexOf("\n");
        if (newline < 0) break;
        const frame = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        frames.push(frame.event);
        if (frame.event.type === "tool-call") child.stdin.write(`${JSON.stringify({
          version: PROTOCOL_VERSION, type: "tool-result", id: frame.event.id, result: { ok: true, code: "ok", content: "note body" },
        })}\n`);
        if (killAfter(frame.event)) child.kill("SIGKILL");
      }
    });
    child.stdin.write(`${JSON.stringify(request)}\n`);
    child.on("close", (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal, frames, stderr });
    });
  });
}

describe("Pi resource distribution", () => {
  let directory;
  let built;
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "z-pet standalone pi "));
    built = await buildRuntime({ outputDirectory: path.join(directory, "pi") });
    await writeFile(path.join(directory, "fixture.mjs"), fixture);
    await writeFile(path.join(directory, "build-fixture.mjs"), buildFixture);
    await writeFile(path.join(directory, "session-fixture.mjs"), sessionFixture);
    await writeFile(path.join(directory, "responses-fixture.mjs"), `
      import assert from "node:assert/strict";
      globalThis.fetch = async (url, init) => {
        assert.equal(String(url), "https://responses.example/v1/responses");
        assert.equal(new Headers(init.headers).get("authorization"), null);
        const body = JSON.parse(init.body);
        assert.equal(body.max_output_tokens, 16);
        assert.equal(body.model, "exact-model");
        assert.equal(body.tools, undefined);
        return new Response(${JSON.stringify(responsesTextStream("standalone Responses 😊"))}, { headers: { "content-type": "text/event-stream" } });
      };
    `);
    // Windows 上 esbuild 打包 + 资源复制明显慢于 macOS；默认 10s hook 超时会
    // 在真实构建完成前中止套件。
  }, 120_000);
  afterAll(async () => { await rm(directory, { recursive: true, force: true }); });

  it("rebuilds identical resources from locked inputs and ships every recorded license", async () => {
    // ZP-2026-0160：确定性验证必须是两次真正独立的完整构建，不得复用 bundle 工件。
    const second = await buildRuntime({ outputDirectory: path.join(directory, "second") });
    expect(second.manifest).toEqual(built.manifest);
    expect(built.manifest).toMatchObject({ schemaVersion: 1, sdkVersion: PI_SDK_VERSION, protocolVersion: PROTOCOL_VERSION,
      catalogProtocolVersion: 7, operationProtocolVersion: 7, entrypoint: "worker.mjs", platform: process.platform,
      node: { minVersion: "22.19.0", supportedMajors: [22, 24], bundled: false } });
    expect(built.manifest.files["model-catalog-worker.mjs"]).toBeDefined();
    expect(built.manifest.files["auth-status-worker.mjs"]).toBeDefined();
    expect(built.manifest.files["probe-worker.mjs"]).toBeDefined();
    expect(built.manifest.files["session-worker.mjs"]).toBeDefined();
    expect(built.manifest.packages.map(({ name, version }) => `${name}@${version}`)).toEqual([
      // The Anthropic / Gemini text slice adds the Pi public Messages and
      // GenerateContent adapters plus their transitive dependency trees.
      "@anthropic-ai/sdk@0.129.0", "@earendil-works/pi-agent-core@1.5.2", "@earendil-works/pi-ai@1.5.2",
      // ZP-2026-0195.4: the session worker reaches only Pi's session store.
      "@earendil-works/pi-coding-agent@1.5.2",
      "@earendil-works/pi-schema@1.5.2", "@earendil-works/pi-telemetry@1.5.2",
      "@google/genai@2.21.0", "@stablelib/base64@1.0.1", "agent-base@7.1.4", "base64-js@1.5.1",
      "bignumber.js@9.3.1", "buffer-equal-constant-time@1.0.1", "cross-spawn@7.0.6", "data-uri-to-buffer@4.0.1",
      "debug@4.4.3", "ecdsa-sig-formatter@1.0.11", "extend@3.0.2", "fast-sha256@1.3.0",
      "fetch-blob@3.2.0", "formdata-polyfill@4.0.10", "gaxios@7.3.1", "gcp-metadata@8.1.2",
      "google-auth-library@10.9.1", "google-logging-utils@1.1.3", "https-proxy-agent@7.0.6", "isexe@2.0.0",
      "json-bigint@1.0.0", "jwa@2.0.1", "jws@4.0.1", "ms@2.1.3", "node-domexception@1.0.0",
      "node-fetch@3.3.2", "openai@7.19.0", "p-retry@4.6.2", "partial-json@0.1.7", "path-key@3.1.1",
      "retry@0.13.1", "safe-buffer@5.2.1", "shebang-command@2.0.0", "shebang-regex@3.0.0",
      "standardwebhooks@1.1.1", "web-streams-polyfill@3.3.3", "which@2.0.2", "ws@8.21.0",
    ]);
    await expectCompleteRuntime(built.directory, built.manifest);
    // The narrow session surface must stay narrow: the package root would ship
    // the coding agent's TUI, MCP and Codemode as well.
    const codingAgent = Object.keys(built.bundles.sourceHashes)
      .filter((filename) => filename.includes("node_modules/@earendil-works/pi-coding-agent/")).sort();
    expect(codingAgent.map((filename) => filename.slice(filename.indexOf("dist/")))).toEqual([
      "dist/config.js", "dist/core/messages.js", "dist/core/session-manager.js",
      "dist/utils/child-process.js", "dist/utils/paths.js", "dist/utils/text.js",
    ]);
    await expectCompleteRuntime(built.directory, built.manifest);
    for (const pkg of built.manifest.packages) {
      expect(pkg.integrity).toMatch(/^sha512-/);
      expect(pkg.licenseFiles.length).toBeGreaterThan(0);
      for (const filename of pkg.licenseFiles) expect(built.manifest.files[filename]).toBeDefined();
    }
    expect(await readFile(path.join(built.directory, "licenses/openai@7.19.0/src/internal/qs/LICENSE.md"), "utf8")).toContain("Nathan LaFreniere");
    const parserLicense = await readFile(path.join(built.directory, "licenses/openai@7.19.0/src/_vendor/partial-json-parser/LICENSE"), "utf8");
    expect(parserLicense).toContain("Copyright (c) 2023 Promplate Dev Team");
    expect(parserLicense).toBe(await readFile(path.join(built.directory, "licenses/partial-json@0.1.7/LICENSE"), "utf8"));
    expect(built.manifest.vendoredComponents).toContainEqual(expect.objectContaining({
      name: "partial-json", within: "openai@7.19.0", version: "0.1.7; vendored and modified by OpenAI",
      licenseFile: "licenses/openai@7.19.0/src/_vendor/partial-json-parser/LICENSE",
    }));
    const piLicense = await readFile(path.join(built.directory, `licenses/@earendil-works__pi-ai@${PI_SDK_VERSION}/LICENSE`));
    expect(piLicense.toString()).toContain("Copyright (c) 2025 Mario Zechner");
    expect(createHash("sha256").update(piLicense).digest("hex")).toBe("0457f5bcec3b3b211605dfb5d1a49042fd638f3686a410fe099c24a25af13c48");
    expect(await readdir(built.directory)).not.toContain("node_modules");
  }, 120_000);

  it.each([false, true])("runs the real SDK away from the checkout with fileTools=%s", async (fileTools) => {
    const result = await runWorker(directory, fileTools);
    expect(result.code, JSON.stringify(result)).toBe(0);
    expect(result.buffer).toBe("");
    expect(result.frames[0]).toEqual({ version: PROTOCOL_VERSION, event: { type: "ready", sdk: PI_SDK_VERSION, node: process.versions.node } });
    expect(result.frames.at(-1)).toEqual({ version: PROTOCOL_VERSION, event: { type: "completed" } });
    expect(result.frames.filter((frame) => frame.event.type === "text-delta").map((frame) => frame.event.delta).join("")).toBe("standalone response");
    expect(result.frames.filter((frame) => frame.event.type === "tool-call")).toHaveLength(fileTools ? 1 : 0);
    const usage = JSON.parse(result.stderr);
    expect(usage.maxRssKiB).toBeGreaterThan(0);
    console.info(`Pi standalone Node ${process.version}, tools=${fileTools}: ready=${result.readyMs.toFixed(1)}ms total=${result.totalMs.toFixed(1)}ms peakRSS=${usage.maxRssKiB}KiB`);
  });

  it("runs the packaged keyless catalog worker without provider credentials", async () => {
    const result = await runCatalogWorker(directory, {
      version: 7,
      requestId: "catalog-build-test",
      operation: "catalog-list",
      providerId: "openai",
      servicePresetId: "openai",
    });
    expect(result.code, JSON.stringify(result)).toBe(0);
    expect(result.stderr).toBe("");
    const frames = result.stdout.trim().split("\n").map((line) => JSON.parse(line));
    expect(frames[0]).toMatchObject({ version: 7, event: { type: "ready", sdk: PI_SDK_VERSION } });
    expect(frames[1]).toMatchObject({
      version: 7,
      event: { type: "operation-result", requestId: "catalog-build-test", operation: "catalog-list" },
    });
    expect(frames).toHaveLength(2);
    expect(frames[1].event.result.models.length).toBeGreaterThan(0);
    expect(frames[1].event.result.models.map((model) => model.id)).toContain("gpt-6.1-terra");
    expect(frames[1].event.result.generatedAt).toBe("2026-11-10T12:05:37.628Z");
  });

  it("runs the packaged Responses chat and probe outside the checkout", async () => {
    const route = { providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", apiFormat: "openai-responses", credentialPolicy: "none", model: "exact-model", apiKey: "never-send-key" };
    const chat = await runWorker(directory, false, { ...route, baseUrl: "https://responses.example/v1", maxOutputTokens: 16 }, "responses-fixture.mjs");
    expect(chat.code, JSON.stringify(chat)).toBe(0);
    expect(chat.frames.at(-1).event).toEqual({ type: "completed" });
    expect(chat.frames.filter((frame) => frame.event.type === "text-delta").map((frame) => frame.event.delta).join("")).toBe("standalone Responses 😊");
    expect(chat.stderr).toBe("");
    const probe = await runCatalogWorker(directory, { ...route, baseURL: "https://responses.example/v1", version: 7, operation: "probe", requestId: "packaged-responses-probe" }, "probe-worker.mjs", "responses-fixture.mjs", true);
    expect(probe.code, probe.stderr).toBe(0);
    const frames = probe.stdout.trim().split("\n").map(JSON.parse);
    expect(frames).toHaveLength(2);
    expect(frames.at(-1).event).toMatchObject({ type: "operation-result", result: { status: "completed", hasAssistantText: true } });
    const diagnostic = probe.stderr.trim().split("\n").map(JSON.parse);
    expect(diagnostic.find((event) => event.stage === "provider.request").detail).toMatchObject({ endpoint: { operation: "responses" }, body: { max_output_tokens: 16 } });
    expect(diagnostic.at(-1).stage).toBe("operation.completed");
    expect(probe.stdout + probe.stderr).not.toContain("never-send-key");
  });

  it("keeps the effective history in the Pi session and branches past an interrupted attempt", async () => {
    const sessions = path.join(directory, "sessions");
    await mkdir(sessions);
    const seenPath = path.join(directory, "seen.jsonl");
    const id = "session-0123456789abcdef0123456789abcdef";
    const request = (model, session) => ({
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions", model, apiKey: "",
      baseUrl: "https://session.invalid/v1", assistantContext: "Full pet-chat; suite fixture.", fileTools: true, webSearch: false,
      petFeedback: false, appTools: false, piSessionId: id, session,
      messages: [{ role: "system", content: "SESSION_SYSTEM_CANARY" }, { role: "user", content: session.attempt.messageId === "user-1" ? "first question" : "second question" }],
    });
    const attempt = (attemptId, messageId, retryOf = null) => ({ attemptId, submissionId: `send-${attemptId}`, messageId, retryOf });
    const commits = (result) => result.frames.filter((frame) => frame.type === "session-commit").map((frame) => frame.entry);
    const seen = async () => (await readFile(seenPath, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
    let file;
    const entries = async () => (await readFile(path.join(sessions, file), "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));

    // A brand-new session: the file appears with the first user message.
    const first = await runSessionWorker(directory, request("first-model", { dir: sessions, id, cwd: directory, branchFrom: null, attempt: attempt("turn-1", "user-1") }));
    expect(first.code, JSON.stringify(first.frames)).toBe(0);
    expect(first.frames.map((frame) => frame.type)).toEqual(["ready", "session-commit", "session-commit", "text-delta", "session-commit", "completed"]);
    expect((await readdir(sessions)).filter((name) => name.endsWith(`_${id}.jsonl`))).toHaveLength(1);
    [file] = await readdir(sessions);
    let lines = await entries();
    expect(lines[0]).toMatchObject({ type: "session", version: 3, id, cwd: directory });
    expect(lines.map((line) => [line.type, line.message?.role, line.parentId])).toEqual([
      ["session", undefined, undefined], ["custom", undefined, null], ["message", "user", lines[1].id], ["message", "assistant", lines[2].id],
    ]);
    expect(lines[1]).toMatchObject({ customType: "zpet-attempt", data: attempt("turn-1", "user-1") });
    expect(commits(first)).toEqual([
      { id: lines[1].id, parentId: null, type: "custom", customType: "zpet-attempt" },
      { id: lines[2].id, parentId: lines[1].id, type: "message", role: "user" },
      { id: lines[3].id, parentId: lines[2].id, type: "message", role: "assistant", stopReason: "stop", toolCallIds: [] },
    ]);
    expect(first.frames.find((frame) => frame.type === "session-commit").file).toBe(file);
    expect((await seen())[0].dialogue.map((message) => message.role)).toEqual(["user"]);
    const firstLeaf = lines[3].id;

    // The second turn reads the first turn from disk, runs one tool and is
    // killed after the tool result is durable but before the final reply.
    const interrupted = await runSessionWorker(directory, request("tool-model", { dir: sessions, id, cwd: directory, file, branchFrom: firstLeaf, attempt: attempt("turn-2", "user-2") }),
      (frame) => frame.type === "session-commit" && frame.entry.role === "toolResult");
    expect(interrupted.signal).toBe("SIGKILL");
    expect(interrupted.frames.map((frame) => frame.type + (frame.entry ? `:${frame.entry.role ?? frame.entry.type}` : frame.name ? `:${frame.name}` : ""))).toEqual([
      "ready", "session-commit:custom", "session-commit:user", "session-commit:assistant", "tool-call:read", "session-commit:toolResult",
    ]);
    lines = await entries();
    expect(lines.slice(4).map((line) => [line.type, line.message?.role, line.message?.stopReason])).toEqual([
      ["custom", undefined, undefined], ["message", "user", undefined], ["message", "assistant", "toolUse"], ["message", "toolResult", undefined],
    ]);
    expect(lines[4].parentId).toBe(firstLeaf);
    expect(lines[7].message).toMatchObject({ toolCallId: "tool-call-1", toolName: "read", isError: false });
    expect(commits(interrupted).at(-1)).toMatchObject({ id: lines[7].id, parentId: lines[6].id, role: "toolResult", toolCallId: "tool-call-1", isError: false });
    const secondInput = (await seen())[1].dialogue;
    expect(secondInput.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(secondInput)).toContain("first reply");
    expect(await readFile(path.join(sessions, file), "utf8")).not.toContain("SESSION_SYSTEM_CANARY");

    // An explicit retry starts a new branch at the interrupted attempt's own
    // boundary. The interrupted segment stays in the file for display only.
    const retry = await runSessionWorker(directory, request("retry-model", { dir: sessions, id, cwd: directory, file, branchFrom: firstLeaf, attempt: attempt("turn-3", "user-2", "turn-2") }));
    expect(retry.code, JSON.stringify(retry.frames)).toBe(0);
    const retryInput = (await seen()).at(-1).dialogue;
    expect(retryInput.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(retryInput.filter((message) => message.role === "user").map((message) => message.content)).toEqual(["first question", "second question"]);
    for (const leftover of ["tool-call-1", "note body", "tool_calls"]) expect(JSON.stringify(retryInput)).not.toContain(leftover);
    lines = await entries();
    expect(lines).toHaveLength(11);
    expect(lines.slice(8).map((line) => [line.type, line.message?.role, line.parentId])).toEqual([
      ["custom", undefined, firstLeaf], ["message", "user", lines[8].id], ["message", "assistant", lines[9].id],
    ]);
    expect(lines[8].data).toEqual(attempt("turn-3", "user-2", "turn-2"));

    // A boundary the file does not hold, or a bound file that is gone, never
    // dispatches the model and never rewrites the store.
    const before = await readFile(path.join(sessions, file), "utf8");
    const calls = (await seen()).length;
    for (const session of [
      { dir: sessions, id, cwd: directory, file, branchFrom: "00000000", attempt: attempt("turn-4", "user-4") },
      { dir: sessions, id, cwd: directory, file: `2000-01-01T00-00-00-000Z_${id}.jsonl`, branchFrom: null, attempt: attempt("turn-5", "user-5") },
    ]) {
      const refused = await runSessionWorker(directory, request("retry-model", session));
      // A chat worker reports failure as its final frame and still exits cleanly.
      expect(refused.frames.at(-1)).toEqual({ type: "error", kind: "session-unavailable" });
      expect(refused.frames.some((frame) => frame.type === "completed" || frame.type === "session-commit")).toBe(false);
    }
    expect(await seen()).toHaveLength(calls);
    expect(await readFile(path.join(sessions, file), "utf8")).toBe(before);
    expect(await readdir(sessions)).toHaveLength(1);
  }, 60000);

  it.each([
    ["aarch64-apple-darwin", "zpet-node", "darwin"],
    ["x86_64-pc-windows-msvc", "zpet-node.exe", "win32"],
  ])("ships the complete private Node license and provenance for %s", async (target, executable, platform) => {
    const licenseBytes = Buffer.from("Full upstream Node LICENSE fixture\nBundled dependency license texts\n");
    const preparedNode = {
      bundled: true, version: "24.21.0", target, executable,
      archiveSha256: "a".repeat(64), licenseFile: "licenses/node@24.21.0/LICENSE", licenseBytes,
    };
    // ZP-2026-0160：bundle 工件只由锁定输入决定，与 preparedNode 无关；平台
    // 变体复用 beforeAll 构建的同一份工件，省去重复 esbuild。bundle 与完整
    // 独立构建的字节级一致性由上方确定性用例（两次真正独立构建）覆盖。
    const bundled = await buildRuntime({ outputDirectory: path.join(directory, `bundled-${target}`), preparedNode, bundles: built.bundles });
    expect(bundled.manifest.platform).toBe(platform);
    expect(bundled.manifest.node).toEqual({ minVersion: "22.19.0", supportedMajors: [22, 24],
      bundled: true, version: preparedNode.version, target: preparedNode.target,
      executable, archiveSha256: preparedNode.archiveSha256, licenseFile: preparedNode.licenseFile });
    expect(await readFile(path.join(bundled.directory, preparedNode.licenseFile))).toEqual(licenseBytes);
    expect(bundled.manifest.files[preparedNode.licenseFile]).toEqual({
      sha256: createHash("sha256").update(licenseBytes).digest("hex"), bytes: licenseBytes.length,
    });
    expect(Object.keys(bundled.manifest.files).some((filename) => filename.includes("zpet-node"))).toBe(false);
    expect(await readFile(path.join(bundled.directory, "THIRD-PARTY-NOTICES.txt"), "utf8")).toContain(`Node.js 24.21.0 (${target})`);
  }, 120_000);

  it("rejects unsupported payloads without calling a provider", async () => {
    const result = await runWorker(directory, false, { model: "" });
    expect(result.code).toBe(1);
    expect(result.frames.some((frame) => ["text-delta", "tool-call", "completed"].includes(frame.event.type))).toBe(false);
    expect(result.stderr).not.toContain("fixture-key");
  });

  it("does not replace unrelated output directories", async () => {
    await expect(buildRuntime({ outputDirectory: directory })).rejects.toThrow("without a Pi runtime manifest");
    expect(await readFile(path.join(directory, "fixture.mjs"), "utf8")).toBe(fixture);
  });

  it("serializes concurrent builds in the same process", async () => {
    const outputDirectory = path.join(directory, "same-process");
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => (
      buildRuntime({ outputDirectory, bundles: built.bundles })
    )));
    for (const result of results) {
      expect(result.status, String(result.reason)).toBe("fulfilled");
      expect(result.value.manifest).toEqual(built.manifest);
    }
    await expectCompleteRuntime(outputDirectory, built.manifest);
    await expectCleanBuild(outputDirectory);
  }, 90_000);

  it("serializes independent Node processes writing the same runtime directory", async () => {
    const outputDirectory = path.join(directory, "independent-processes");
    const builds = ["one", "two", "three", "four"].map((writer) => (
      startRuntimeBuild(directory, outputDirectory, "compete", writer)
    ));
    try {
      expect(await Promise.all(builds.map((build) => build.ready))).toEqual(Array(4).fill("ready"));
      for (const { child } of builds) child.send("start");
      const manifests = (await Promise.all(builds.map((build) => build.completed))).map((result) => {
        expect(result.code, result.stderr).toBe(0);
        return JSON.parse(result.stdout);
      });
      const finalManifest = JSON.parse(await readFile(path.join(outputDirectory, "runtime-manifest.json"), "utf8"));
      expect(manifests).toContainEqual(finalManifest);
      await expectCompleteRuntime(outputDirectory, finalManifest);
      await expectCleanBuild(outputDirectory);
    } finally {
      for (const { child } of builds) child.kill("SIGKILL");
      await Promise.allSettled(builds.map((build) => build.completed));
    }
  }, 90_000);

  it.each([
    ["write-fails", /injected staging write failure/],
    ["publish-fails", /injected publication failure/],
  ])("preserves the prior runtime when %s", async (mode, reason) => {
    const outputDirectory = path.join(directory, mode);
    await buildRuntime({ outputDirectory, bundles: built.bundles });
    const { child, ready, completed } = startRuntimeBuild(directory, outputDirectory, mode);
    expect(await ready).toBe("ready");
    child.send("start");
    const result = await completed;
    expect(result.code, result.stderr).toBe(1);
    expect(result.stderr).toMatch(reason);
    await expectCompleteRuntime(outputDirectory, built.manifest);
    await expectCleanBuild(outputDirectory);
  }, 90_000);

  it("keeps the prior runtime intact when it cannot open the output lock", async () => {
    const outputDirectory = path.join(directory, "lock-fails");
    await buildRuntime({ outputDirectory, bundles: built.bundles });
    const lockPath = path.join(`${outputDirectory}.build`, "lock.sqlite");
    await rm(lockPath);
    await mkdir(lockPath);
    await expect(buildRuntime({ outputDirectory, bundles: built.bundles })).rejects.toThrow(/lock/i);
    await expectCompleteRuntime(outputDirectory, built.manifest);
    await expectCleanBuild(outputDirectory);
  });

  it("preserves a pre-existing build workspace that belongs to another tool", async () => {
    const outputDirectory = path.join(directory, "foreign-build");
    const workspace = `${outputDirectory}.build`;
    const foreignFile = path.join(workspace, "staging-foreign", "data.txt");
    await mkdir(path.dirname(foreignFile), { recursive: true });
    await writeFile(foreignFile, "foreign data");
    await expect(buildRuntime({ outputDirectory, bundles: built.bundles })).rejects.toThrow(/unrecognized Pi runtime build directory/);
    expect(await readFile(foreignFile, "utf8")).toBe("foreign data");
    expect(await readdir(workspace)).toEqual(["staging-foreign"]);
  });

  it.each(["missing", "empty"])("recovers the prior runtime after interruption with a %s destination", async (destinationState) => {
    const outputDirectory = path.join(directory, `crash-${destinationState}`);
    await buildRuntime({ outputDirectory, bundles: built.bundles });
    const interrupted = startRuntimeBuild(directory, outputDirectory, "crash");
    try {
      expect(await interrupted.ready).toBe("ready");
      const moved = interrupted.nextMessage();
      interrupted.child.send("start");
      expect(await moved).toBe("old output moved");
    } finally {
      interrupted.child.kill("SIGKILL");
      await interrupted.completed;
    }
    if (destinationState === "empty") await mkdir(outputDirectory);

    const resumed = startRuntimeBuild(directory, outputDirectory, "write-fails");
    expect(await resumed.ready).toBe("ready");
    resumed.child.send("start");
    const result = await resumed.completed;
    expect(result.code, result.stderr).toBe(1);
    expect(result.stderr).toMatch(/injected staging write failure/);
    await expectCompleteRuntime(outputDirectory, built.manifest);
    await expectCleanBuild(outputDirectory);
  }, 90_000);
});
