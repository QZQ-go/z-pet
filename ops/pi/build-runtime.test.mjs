import { COMPANION_SUMMARY_INSTRUCTIONS, PROTOCOL_VERSION } from "./agent.mjs";
import { createHash } from "node:crypto";
import { fork, spawn } from "node:child_process";
import { once } from "node:events";
import { appendFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildRuntime } from "./build-runtime.mjs";
import { responsesTextStream } from "./responses-fixture.mjs";
import { PI_SDK_VERSION } from "./sdk-version.mjs";
import { SessionManager } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js";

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
            version: PROTOCOL_VERSION, assistantContext: "Workspace: /pet-space", fileTools, webSearch: false, petFeedback: false, appTools: false, model: "deepseek-flash", apiKey: "fixture-key", baseUrl: "https://opencode.ai/inference/go/openai/v1",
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

function runCatalogWorker(directory, request, entrypoint = "model-catalog-worker.mjs", fixtureName, detailed = false, workerArgs = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...(fixtureName ? ["--import", pathToFileURL(path.join(directory, fixtureName)).href] : []), path.join(directory, "pi", entrypoint), ...workerArgs], {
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

// Shared by the fetch fixture and the loopback guard. A run that names a crash
// commit must not outlive it: once that durable commit's frame is on stdout,
// nothing later in the worker process reaches the provider. The parent still
// sends SIGKILL when it reads the frame, but it may be scheduled late; parking
// fetch here keeps the request log and the durable state independent of that
// latency. A request sent before the commit frame is still logged and served, so
// a worker that starts its reply before the checkpoint stays detectable.
const crashGuard = `const crashAt = process.env.ZPET_SESSION_CRASH_AT ? JSON.parse(process.env.ZPET_SESSION_CRASH_AT) : null;
let crashed = false;
if (crashAt) {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    for (const line of String(chunk).split("\\n")) {
      try {
        const frame = JSON.parse(line).event;
        if (frame?.type === "session-commit" && Object.entries(crashAt).every(([key, value]) => frame.entry?.[key] === value)) crashed = true;
      } catch { /* Not a complete frame. */ }
    }
    return write(chunk, ...rest);
  };
}
`;
const sessionFixture = crashGuard + `import fs from "node:fs";
const seen = process.env.ZPET_SESSION_SEEN;
const sse = (frames) => frames.map((frame) => "data: " + JSON.stringify(frame) + "\\n\\n").join("") + "data: [DONE]\\n\\n";
const chunk = (delta, finish_reason = null) => ({ choices: [{ delta, finish_reason }] });
const text = (content) => typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => part?.text ?? "").join("") : "";
globalThis.fetch = async (_url, init) => {
  // Past the crash point the provider never hears from this worker again.
  if (crashed) return new Promise(() => {});
  const request = JSON.parse(init.body);
  const dialogue = request.messages.filter((message) => message.role !== "system");
  // Pi's compaction summary request: its own system prompt, no tools, and the
  // serialized conversation as the only user message.
  const summary = request.messages[0]?.role === "system" && text(request.messages[0].content).startsWith("You are a context summarization assistant");
  fs.appendFileSync(seen, JSON.stringify({ model: request.model, summary, tools: request.tools?.length ?? 0, system: request.messages.filter((message) => message.role === "system").map((message) => text(message.content).slice(0, 48)), dialogue }) + "\\n");
  if (dialogue.at(-1).role === "tool") {
    // The final reply never arrives; the host kills this worker first.
    return new Promise(() => {});
  }
  if (summary) {
    if (request.model === "trip-model") return new Response(sse([
      chunk({ content: "用户改选杭州第二版，全程两天。住宿未定，今天心情低落。" }), chunk({}, "stop"),
    ]), { headers: { "content-type": "text/event-stream" } });
    if (request.model === "summary-hangs-model") return new Promise(() => {});
    if (request.model === "summary-fails-model") return new Response("summary unavailable", { status: 503 });
    if (request.model === "summary-network-error-model") throw new TypeError("fetch failed");
    if (request.model === "summary-length-model") return new Response(sse([chunk({ content: "TRUNCATED_SUM" }), chunk({}, "length")]),
      { headers: { "content-type": "text/event-stream" } });
    if (request.model === "summary-tool-model") return new Response(sse([
      chunk({ tool_calls: [{ index: 0, id: "summary-call", type: "function", function: { name: "read", arguments: "{}" } }] }),
      chunk({}, "tool_calls"),
    ]), { headers: { "content-type": "text/event-stream" } });
    return new Response(sse([chunk({ content: "FIXTURE_MODEL_SUMMARY" }), chunk({}, "stop"),
      { choices: [], usage: { prompt_tokens: 1234, completion_tokens: 56, total_tokens: 1290 } }]),
      { headers: { "content-type": "text/event-stream" } });
  }
  if (request.model === "tool-model") {
    return new Response(sse([
      chunk({ tool_calls: [{ index: 0, id: "tool-call-1", type: "function", function: { name: "read", arguments: JSON.stringify({ path: "note.txt" }) } }] }),
      chunk({}, "tool_calls"),
    ]), { headers: { "content-type": "text/event-stream" } });
  }
  if (request.model === "compact-tool-model") {
    return new Response(sse([
      chunk({ tool_calls: [{ index: 0, id: "fixture-long-result", type: "function", function: { name: "read", arguments: JSON.stringify({ path: "huge-note.txt" }) } }] }),
      chunk({}, "tool_calls"),
    ]), { headers: { "content-type": "text/event-stream" } });
  }
  return new Response(sse([chunk({ content: request.model === "first-model" ? "first reply" : "retry reply" }), chunk({}, "stop")]),
    { headers: { "content-type": "text/event-stream" } });
};
`;
// Loopback runs talk to a real local server, so only the crash point is guarded.
const loopbackCrashGuard = crashGuard + `const upstream = globalThis.fetch;
globalThis.fetch = (input, init) => (crashed ? new Promise(() => {}) : upstream(input, init));
`;

// One packaged session worker process. `crashAfter` names a durable commit by its
// frame entry fields (for example `{ type: "compaction" }` or `{ role: "toolResult" }`)
// and models a host that exits right after that write: the worker parks fetch once
// that commit frame is on stdout and the parent sends SIGKILL when it reads the
// frame, so a late kill cannot let the worker start another request or durable
// write. `signalAfter` instead delivers a graceful host signal, which models the
// user pressing stop while the worker is busy: either some milliseconds after a
// frame, or once the fixture has recorded a request matching `whenSeen`, so the
// signal lands while that request is in flight regardless of machine load.
function runSessionWorker(directory, request, crashAfter = null, {
  loopback = false, toolResult = () => ({ ok: true, code: "ok", content: "note body" }),
  signalAfter = null, detailed = false,
} = {}) {
  if (crashAfter !== null && typeof crashAfter !== "object") {
    throw new TypeError("crashAfter must describe the commit frame's entry fields, for example { role: \"toolResult\" }");
  }
  const crashKeys = Object.entries(crashAfter ?? {});
  const isCrashPoint = (frame) => crashKeys.length > 0 && frame.type === "session-commit"
    && crashKeys.every(([key, value]) => frame.entry?.[key] === value);
  return new Promise((resolve, reject) => {
    const imports = loopback
      ? (crashAfter ? [path.join(directory, "crash-guard.mjs")] : [])
      : [path.join(directory, "session-fixture.mjs")];
    const loader = imports.flatMap((file) => ["--import", pathToFileURL(file).href]);
    const child = spawn(process.execPath, [...loader, path.join(directory, "pi", "session-worker.mjs")], {
      cwd: directory, env: { PATH: path.dirname(process.execPath), HOME: directory, NODE_PATH: "", NODE_OPTIONS: "",
        ZPET_SESSION_SEEN: path.join(directory, "seen.jsonl"), ...(crashAfter ? { ZPET_SESSION_CRASH_AT: JSON.stringify(crashAfter) } : {}),
        ...(detailed ? { ZPET_CHAT_DIAGNOSTICS: "detailed" } : {}),
        ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } : {}) },
      windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    const frames = [];
    let stderr = "";
    let buffer = "";
    let signalled = false;
    const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Session worker timed out")); }, 15000);
    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
    child.stdin.on("error", () => {});
    child.stderr.on("data", (bytes) => { stderr += bytes; });
    const signalOnce = () => {
      if (signalled) return;
      signalled = true;
      setTimeout(() => child.kill(signalAfter.signal ?? "SIGTERM"), signalAfter.delayMs ?? 300);
    };
    let seenPoll;
    if (signalAfter?.whenSeen) {
      seenPoll = setInterval(async () => {
        try {
          const recorded = (await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse);
          if (recorded.some(signalAfter.whenSeen)) signalOnce();
        } catch { /* The fixture has not written the request log yet. */ }
      }, 50);
      seenPoll.unref?.();
    }
    child.stdout.on("data", (bytes) => {
      buffer += bytes;
      for (;;) {
        const newline = buffer.indexOf("\n");
        if (newline < 0) break;
        const frame = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        frames.push(frame.event);
        if (frame.event.type === "tool-call") child.stdin.write(`${JSON.stringify({
          version: PROTOCOL_VERSION, type: "tool-result", id: frame.event.id, result: toolResult(frame.event),
        })}\n`);
        if (signalAfter?.after && signalAfter.after(frame.event)) signalOnce();
        if (isCrashPoint(frame.event)) child.kill("SIGKILL");
      }
    });
    child.stdin.write(`${JSON.stringify(request)}\n`);
    child.on("close", (code, signal) => {
      clearTimeout(timeout);
      clearInterval(seenPoll);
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
    await writeFile(path.join(directory, "crash-guard.mjs"), loopbackCrashGuard);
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
      "bignumber.js@9.3.1", "buffer-equal-constant-time@1.0.1", "cross-spawn@7.1.2", "data-uri-to-buffer@4.0.1",
      "debug@4.4.3", "ecdsa-sig-formatter@1.0.11", "extend@3.0.2", "fast-sha256@1.3.0",
      "fetch-blob@3.2.0", "formdata-polyfill@4.0.10", "gaxios@7.3.1", "gcp-metadata@8.1.2",
      "google-auth-library@10.9.1", "google-logging-utils@1.1.3", "https-proxy-agent@7.0.6", "isexe@2.0.0",
      "json-bigint@1.0.0", "jwa@2.0.1", "jws@4.0.1", "ms@2.1.3", "node-domexception@1.0.0",
      "node-fetch@3.3.2", "openai@7.19.0", "p-retry@4.6.2", "partial-json@0.1.7", "path-key@3.1.1",
      "retry@0.13.1", "safe-buffer@5.2.1", "shebang-command@2.0.0", "shebang-regex@3.0.0",
      "standardwebhooks@1.1.1", "web-streams-polyfill@3.3.3", "which@2.0.2", "ws@8.23.1",
    ]);
    await expectCompleteRuntime(built.directory, built.manifest);
    // The narrow session surface must stay narrow: the package root would ship
    // the coding agent's TUI, MCP and Codemode as well. `compact()` pulls in the
    // usage combiner it needs for a split-turn summary; nothing else follows.
    const codingAgent = Object.keys(built.bundles.sourceHashes)
      .filter((filename) => filename.includes("node_modules/@earendil-works/pi-coding-agent/")).sort();
    expect(codingAgent.map((filename) => filename.slice(filename.indexOf("dist/")))).toEqual([
      "dist/config.js", "dist/core/compaction/compaction.js", "dist/core/compaction/utils.js",
      "dist/core/messages.js", "dist/core/session-manager.js", "dist/core/tools/truncate.js",
      "dist/core/usage-totals.js", "dist/utils/child-process.js", "dist/utils/paths.js", "dist/utils/text.js",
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
      { role: "toolResult" });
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

  it("compacts a long session once, preserves the current question, and leaves short turns unchanged", async () => {
    const sessions = path.join(directory, "compaction-sessions");
    await mkdir(sessions);
    await writeFile(path.join(directory, "seen.jsonl"), "");
    const id = "session-compaction-0123456789abcdef0123456789abcdef";
    const manager = SessionManager.create(directory, sessions, { id });
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    for (let index = 0; index < 12; index++) {
      manager.appendMessage({ role: "user", content: `EARLY_CANARY_${index}_${"旧问题内容".repeat(800)}`, timestamp: Date.now() });
      manager.appendMessage({ role: "assistant", content: [{ type: "text", text: `OLDER_REPLY_${index}_${"旧回答内容".repeat(700)}` }],
        api: "openai-completions", provider: "openai-compatible", model: "fixture-model", stopReason: "stop", timestamp: Date.now(), usage });
    }
    const file = path.basename(manager.getSessionFile());
    const leaf = manager.getLeafId();
    const compactQuestion = "请继续这一段长对话，并完整回答这句新的中文问题";
    const compacted = await runSessionWorker(directory, {
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "retry-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: false, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: id, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, file, id, branchFrom: leaf,
        attempt: { attemptId: "compact-turn", submissionId: "send-compact", messageId: "user-compact", retryOf: null } },
      messages: [{ role: "system", content: "PERSONA_CANARY" }, { role: "user", content: compactQuestion }],
    });
    expect(compacted.code, JSON.stringify(compacted.frames)).toBe(0);
    expect(compacted.frames.at(-1)).toEqual({ type: "completed" });
    const compactCommits = compacted.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction");
    expect(compactCommits).toHaveLength(1);
    const requestsAfterCompaction = (await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse);
    // Pi's `compact()` summarizes before the reply. The cut point lands inside
    // the last kept turn, so the history and that turn's prefix are two summary
    // requests ahead of the single provider request for the answer. Summaries
    // carry Pi's summarization system prompt, no tools and no pet persona.
    expect(requestsAfterCompaction.map((entry) => entry.summary)).toEqual([true, true, false]);
    expect(requestsAfterCompaction[0].system).toHaveLength(1);
    expect(requestsAfterCompaction[0].system[0].startsWith("You are a context summarization assistant")).toBe(true);
    expect(requestsAfterCompaction[0].tools).toBe(0);
    expect(JSON.stringify(requestsAfterCompaction[0].dialogue)).toContain("EARLY_CANARY_0_");
    expect(JSON.stringify(requestsAfterCompaction[1].dialogue)).toContain("EARLY_CANARY_11_");
    expect(JSON.stringify(requestsAfterCompaction.at(-1).system)).toContain("PERSONA_CANARY");
    expect(JSON.stringify(requestsAfterCompaction.at(-1).system)).not.toContain("context summarization assistant");
    const compactLines = (await readFile(path.join(sessions, file), "utf8")).split("\n").filter(Boolean).map(JSON.parse);
    const checkpoint = compactLines.findLast((entry) => entry.type === "compaction");
    expect(checkpoint?.summary).toContain("FIXTURE_MODEL_SUMMARY");
    expect(checkpoint?.summary).not.toContain("Session context summary");
    // Pi combines the usage of both summary requests into the checkpoint.
    expect(checkpoint?.usage.input).toBe(2 * 1234);
    expect(checkpoint?.usage.output).toBe(2 * 56);
    const compactInput = requestsAfterCompaction.at(-1).dialogue;
    expect(JSON.stringify(compactInput)).toContain(compactQuestion);
    expect(compactInput.filter((message) => message.role === "user" && message.content === compactQuestion)).toHaveLength(1);
    expect(JSON.stringify(compactInput)).toContain("FIXTURE_MODEL_SUMMARY");
    expect(JSON.stringify(compactInput)).not.toContain("EARLY_CANARY_0_");
    expect(JSON.stringify(compactInput).length).toBeLessThan(60_000);

    // A tool result can push the branch over its next context budget. Kill the
    // worker after the result is durable, then cold-open that exact branch and
    // verify the next question is retained while the large result is summarized.
    const afterLeaf = compactLines.at(-1).id;
    const hugeResult = "TOOL_RESULT_CANARY_" + "工具输出".repeat(3_500);
    const toolAttempt = await runSessionWorker(directory, {
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "compact-tool-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: true, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: id, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, file, id, branchFrom: afterLeaf,
        attempt: { attemptId: "tool-overflow", submissionId: "send-tool-overflow", messageId: "user-tool-overflow", retryOf: null } },
      messages: [{ role: "user", content: "读取一个很大的工具结果" }],
    }, { role: "toolResult" }, {
      toolResult: () => ({ ok: true, code: "ok", content: hugeResult }),
    });
    expect(toolAttempt.signal, `${JSON.stringify(toolAttempt.frames)}\n${toolAttempt.stderr}`).toBe("SIGKILL");
    expect(toolAttempt.frames.some((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toBe(false);
    expect((await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean)).toHaveLength(4);
    const afterToolLines = (await readFile(path.join(sessions, file), "utf8")).split("\n").filter(Boolean).map(JSON.parse);
    const durableToolResult = afterToolLines.findLast((entry) => entry.type === "message" && entry.message?.role === "toolResult");
    expect(durableToolResult.message.content[0].text).toContain("TOOL_RESULT_CANARY_");
    const continuedQuestion = "工具输出很大之后，请继续回答这条新问题";
    const continuation = await runSessionWorker(directory, {
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "retry-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: false, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: id, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, file, id, branchFrom: durableToolResult.id,
        attempt: { attemptId: "after-tool-overflow", submissionId: "send-after-tool", messageId: "user-after-tool", retryOf: null } },
      messages: [{ role: "user", content: continuedQuestion }],
    });
    expect(continuation.code, JSON.stringify(continuation.frames)).toBe(0);
    expect(continuation.frames.at(-1)).toEqual({ type: "completed" });
    expect(continuation.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toHaveLength(1);
    const requestsAfterContinuation = (await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse);
    // The tool attempt made the fourth request; the continuation summarizes the
    // oversized result away (one or more summary requests) before its single reply.
    expect(requestsAfterContinuation.slice(0, 4).map((entry) => entry.summary)).toEqual([true, true, false, false]);
    expect(requestsAfterContinuation.slice(4, -1).length).toBeGreaterThanOrEqual(1);
    expect(requestsAfterContinuation.slice(4, -1).every((entry) => entry.summary)).toBe(true);
    expect(requestsAfterContinuation.at(-1).summary).toBe(false);
    const continuationInput = requestsAfterContinuation.at(-1).dialogue;
    expect(continuationInput.filter((message) => message.role === "user" && message.content === continuedQuestion)).toHaveLength(1);
    expect(JSON.stringify(continuationInput)).toContain("FIXTURE_MODEL_SUMMARY");
    expect(JSON.stringify(continuationInput)).not.toContain("TOOL_RESULT_CANARY_");

    const beforeShort = await readFile(path.join(directory, "seen.jsonl"), "utf8");
    const oversizedId = "session-overlimit-0123456789abcdef0123456789abcdef";
    const oversizedQuestion = "重要问题".repeat(15_000);
    const oversized = await runSessionWorker(directory, {
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "retry-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: false, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: oversizedId, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, id: oversizedId, branchFrom: null,
        attempt: { attemptId: "overlimit-turn", submissionId: "send-overlimit", messageId: "user-overlimit", retryOf: null } },
      messages: [{ role: "user", content: oversizedQuestion }],
    });
    expect(oversized.frames.at(-1)).toEqual({ type: "error", kind: "context-over-limit" });
    expect(oversized.frames.some((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toBe(false);
    expect((await readFile(path.join(directory, "seen.jsonl"), "utf8"))).toBe(beforeShort);

    const shortId = "session-short-0123456789abcdef0123456789abcdef";
    const short = await runSessionWorker(directory, {
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "retry-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: false, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: shortId, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, id: shortId, branchFrom: null,
        attempt: { attemptId: "short-turn", submissionId: "send-short", messageId: "user-short", retryOf: null } },
      messages: [{ role: "user", content: "短对话照常回答" }],
    });
    expect(short.frames.at(-1)).toEqual({ type: "completed" });
    expect(short.frames.some((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toBe(false);
    const newRequests = (await readFile(path.join(directory, "seen.jsonl"), "utf8")).slice(beforeShort.length).trim().split("\n").filter(Boolean);
    expect(newRequests).toHaveLength(1);
    expect(JSON.stringify(newRequests)).toContain("短对话照常回答");
    expect(afterLeaf).not.toBe(leaf);

    // A retry starts from the same older Pi boundary, so an interrupted
    // checkpoint branch is excluded and the accepted question is not doubled.
    const firstCompactionIndex = compactLines.findIndex((entry) => entry.type === "compaction");
    const earlierReplies = compactLines.slice(0, firstCompactionIndex)
      .filter((entry) => entry.type === "message" && entry.message?.role === "assistant");
    const branchAnchor = earlierReplies[Math.floor(earlierReplies.length / 2)];
    expect(branchAnchor?.id).toBeTruthy();
    const interruptedQuestion = "从较早回复分支开始，随后在压缩提交点中断";
    const seenBeforeInterrupted = (await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean).length;
    const interruptedBranch = await runSessionWorker(directory, {
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "retry-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: false, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: id, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, file, id, branchFrom: branchAnchor.id,
        attempt: { attemptId: "branch-crash", submissionId: "send-branch-crash", messageId: "user-branch-crash", retryOf: null } },
      messages: [{ role: "user", content: interruptedQuestion }],
    }, { type: "compaction" });
    expect(interruptedBranch.signal).toBe("SIGKILL");
    expect(interruptedBranch.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toHaveLength(1);
    // Only summary requests happened before the checkpoint commit; the reply
    // request never started.
    const interruptedRequests = (await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse).slice(seenBeforeInterrupted);
    expect(interruptedRequests.length).toBeGreaterThanOrEqual(1);
    expect(interruptedRequests.every((entry) => entry.summary)).toBe(true);
    const retryQuestion = "重试压缩点之前中断的请求，并完整回答";
    const retriedBranch = await runSessionWorker(directory, {
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "retry-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: false, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: id, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, file, id, branchFrom: branchAnchor.id,
        attempt: { attemptId: "branch-retry", submissionId: "send-branch-retry", messageId: "user-branch-retry", retryOf: "branch-crash" } },
      messages: [{ role: "user", content: retryQuestion }],
    });
    expect(retriedBranch.code, JSON.stringify(retriedBranch.frames)).toBe(0);
    expect(retriedBranch.frames.at(-1)).toEqual({ type: "completed" });
    expect(retriedBranch.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toHaveLength(1);
    const retryInput = (await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse).at(-1).dialogue;
    expect(retryInput.filter((message) => message.role === "user" && message.content === retryQuestion)).toHaveLength(1);
    expect(JSON.stringify(retryInput)).not.toContain(interruptedQuestion);
    expect(JSON.stringify(retryInput)).toContain("FIXTURE_MODEL_SUMMARY");

    // Editing a user turn before the old checkpoint branches before that user;
    // its replaced text and the old branch tail are no longer sent.
    const earlierUsers = compactLines.slice(0, firstCompactionIndex)
      .filter((entry) => entry.type === "message" && entry.message?.role === "user");
    const editedEntry = earlierUsers[Math.floor(earlierUsers.length / 2)];
    const editQuestion = "编辑较早问题后，从新的消息继续回答";
    const editedBranch = await runSessionWorker(directory, {
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "retry-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: false, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: id, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, file, id, branchFrom: editedEntry.parentId,
        attempt: { attemptId: "edited-branch", submissionId: "send-edited-branch", messageId: "user-edited-branch", retryOf: null } },
      messages: [{ role: "user", content: editQuestion }],
    });
    expect(editedBranch.code, JSON.stringify(editedBranch.frames)).toBe(0);
    expect(editedBranch.frames.at(-1)).toEqual({ type: "completed" });
    expect(editedBranch.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toHaveLength(1);
    const editInput = (await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse).at(-1).dialogue;
    expect(editInput.filter((message) => message.role === "user" && message.content === editQuestion)).toHaveLength(1);
    expect(JSON.stringify(editInput)).not.toContain(`EARLY_CANARY_${earlierUsers.indexOf(editedEntry)}_`);
    expect(JSON.stringify(editInput)).toContain("FIXTURE_MODEL_SUMMARY");
  }, 60_000);

  it("compacts a main chat by history budget, keeps the window trigger for independent conversations, and continues the previous summary", async () => {
    const sessions = path.join(directory, "companion-sessions");
    await mkdir(sessions);
    const seenPath = path.join(directory, "seen.jsonl");
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    // About 3.5K effective tokens per prose turn; the tool turn adds a result
    // too large for any raw tail, followed by two more prose turns that the
    // tail keeps. Pi's generic estimate plus the worker's CJK correction lands
    // near one token per Chinese character.
    const proseTurns = (count, offset = 0) => Array.from({ length: count }, (_, index) => [
      { role: "user", content: `EARLY_CANARY_${index + offset}_${"旧问题内容".repeat(380)}`, timestamp: Date.now() },
      { role: "assistant", content: [{ type: "text", text: `OLDER_REPLY_${index + offset}_${"旧回答内容".repeat(300)}` }],
        api: "openai-completions", provider: "openai-compatible", model: "fixture-model", stopReason: "stop", timestamp: Date.now(), usage },
    ]).flat();
    const toolTurn = [
      { role: "user", content: "读取一个很大的文件", timestamp: Date.now() },
      { role: "assistant", content: [{ type: "toolCall", id: "fixture-huge-call", name: "read", arguments: { path: "huge-note.txt" } }],
        api: "openai-completions", provider: "openai-compatible", model: "fixture-model", stopReason: "toolUse", timestamp: Date.now(), usage },
      { role: "toolResult", toolCallId: "fixture-huge-call", toolName: "read", content: [{ type: "text", text: "TOOL_RESULT_CANARY_" + "工具输出".repeat(3_500) }],
        isError: false, timestamp: Date.now() },
      { role: "assistant", content: [{ type: "text", text: "文件内容我已经看完了。" }], api: "openai-completions", provider: "openai-compatible",
        model: "fixture-model", stopReason: "stop", timestamp: Date.now(), usage },
    ];
    const seed = (name, messages) => {
      const id = `session-${name}-0123456789abcdef0123456789abcdef`;
      const manager = SessionManager.create(directory, sessions, { id });
      for (const message of messages) manager.appendMessage(message);
      return { id, file: path.basename(manager.getSessionFile()), leaf: manager.getLeafId(), manager };
    };
    const request = (id, file, branchFrom, attemptId, messageId, question, companion, fileTools = false) => ({
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model: "retry-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: id,
      session: { dir: sessions, cwd: directory, file, id, branchFrom,
        attempt: { attemptId, submissionId: `send-${attemptId}`, messageId, retryOf: null },
        ...(companion ? { companion: true } : {}) },
      messages: [{ role: "system", content: "PERSONA_CANARY" }, { role: "user", content: question }],
    });
    const seen = async () => (await readFile(seenPath, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const entries = async (file) => (await readFile(path.join(sessions, file), "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const compactions = (result) => result.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction");
    const compactionDiagnostic = (result) => result.stderr.split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } })
      .find((event) => event?.stage === "agent.compaction")?.detail;
    const pairing = (dialogue) => {
      const calls = dialogue.flatMap((message) => (message.tool_calls ?? []).map((call) => call.id));
      const results = dialogue.filter((message) => message.role === "tool").map((message) => message.tool_call_id);
      return calls.length === results.length && calls.every((id) => results.includes(id));
    };

    // The same history twice: only the main chat is summarized at the budget.
    const history = [...proseTurns(5), ...toolTurn, ...proseTurns(2, 5)];
    const question = "按第二版路线改成两天，住宿还没定";
    const companion = seed("companion", history);
    await writeFile(seenPath, "");
    const mainChat = await runSessionWorker(directory, request(companion.id, companion.file, companion.leaf, "companion-turn", "user-companion", question, true, true),
      null, { detailed: true, toolResult: () => ({ ok: true, code: "ok", content: "note body" }) });
    expect(mainChat.code, JSON.stringify(mainChat.frames)).toBe(0);
    expect(mainChat.frames.at(-1)).toEqual({ type: "completed" });
    expect(compactions(mainChat)).toHaveLength(1);
    expect(compactionDiagnostic(mainChat)).toMatchObject({ trigger: "companion-budget", summarySource: "model" });
    expect(compactionDiagnostic(mainChat).historyTokens).toBeGreaterThanOrEqual(32_000);
    const mainRequests = await seen();
    expect(mainRequests.length).toBeGreaterThanOrEqual(2);
    expect(mainRequests.slice(0, -1).every((entry) => entry.summary)).toBe(true);
    // Every summary request is Pi's own: its system prompt, no tools, no pet
    // persona, and the companion focus appended to the summarization prompt.
    for (const summary of mainRequests.slice(0, -1)) {
      expect(summary.tools).toBe(0);
      expect(summary.system).toHaveLength(1);
      expect(summary.system[0].startsWith("You are a context summarization assistant")).toBe(true);
      expect(JSON.stringify(summary.dialogue)).toContain(COMPANION_SUMMARY_INSTRUCTIONS);
      expect(JSON.stringify(summary.dialogue)).not.toContain("PERSONA_CANARY");
    }
    expect(JSON.stringify(mainRequests[0].dialogue)).toContain("EARLY_CANARY_0_");
    const mainInput = mainRequests.at(-1);
    expect(mainInput.summary).toBe(false);
    expect(JSON.stringify(mainInput.system)).toContain("PERSONA_CANARY");
    expect(mainInput.dialogue.filter((message) => message.role === "user" && message.content === question)).toHaveLength(1);
    expect(JSON.stringify(mainInput.dialogue)).toContain("FIXTURE_MODEL_SUMMARY");
    expect(JSON.stringify(mainInput.dialogue)).not.toContain("EARLY_CANARY_0_");
    expect(JSON.stringify(mainInput.dialogue)).not.toContain("TOOL_RESULT_CANARY_");
    // The raw tail keeps the most recent turns and stays near the 8K target.
    expect(JSON.stringify(mainInput.dialogue)).toContain("OLDER_REPLY_5_");
    expect(JSON.stringify(mainInput.dialogue).length).toBeLessThan(25_000);
    expect(pairing(mainInput.dialogue)).toBe(true);
    const mainLines = await entries(companion.file);
    const firstCheckpoint = mainLines.find((entry) => entry.type === "compaction");
    expect(firstCheckpoint.summary).toContain("FIXTURE_MODEL_SUMMARY");
    // The tool call and its result stay paired in the durable file.
    const toolCallIndex = mainLines.findIndex((entry) => entry.type === "message" && entry.message?.role === "assistant"
      && entry.message.content.some((part) => part.type === "toolCall"));
    expect(mainLines[toolCallIndex + 1].message).toMatchObject({ role: "toolResult", toolCallId: "fixture-huge-call" });

    const independent = seed("independent", history);
    await writeFile(seenPath, "");
    const work = await runSessionWorker(directory, request(independent.id, independent.file, independent.leaf, "independent-turn", "user-independent", question, false, true),
      null, { detailed: true, toolResult: () => ({ ok: true, code: "ok", content: "note body" }) });
    expect(work.code, JSON.stringify(work.frames)).toBe(0);
    expect(work.frames.at(-1)).toEqual({ type: "completed" });
    expect(compactions(work)).toHaveLength(0);
    expect(compactionDiagnostic(work)).toBeUndefined();
    const workRequests = await seen();
    expect(workRequests).toHaveLength(1);
    expect(workRequests[0].summary).toBe(false);
    expect(JSON.stringify(workRequests[0].dialogue)).toContain("EARLY_CANARY_0_");
    expect(JSON.stringify(workRequests[0].dialogue)).toContain("TOOL_RESULT_CANARY_");
    expect(pairing(workRequests[0].dialogue)).toBe(true);

    // A short greeting after the checkpoint neither summarizes again nor repeats the question.
    await writeFile(seenPath, "");
    const greeting = "在吗";
    const resumed = await runSessionWorker(directory, request(companion.id, companion.file, mainLines.at(-1).id, "companion-greeting", "user-greeting", greeting, true));
    expect(resumed.code, JSON.stringify(resumed.frames)).toBe(0);
    expect(resumed.frames.at(-1)).toEqual({ type: "completed" });
    expect(compactions(resumed)).toHaveLength(0);
    const greetingRequests = await seen();
    expect(greetingRequests).toHaveLength(1);
    expect(greetingRequests[0].dialogue.filter((message) => message.role === "user" && message.content === greeting)).toHaveLength(1);
    expect(greetingRequests[0].dialogue.filter((message) => message.role === "user" && message.content === question)).toHaveLength(1);
    expect(JSON.stringify(greetingRequests[0].dialogue)).toContain("FIXTURE_MODEL_SUMMARY");

    // A second checkpoint continues the first: Pi's update prompt carries the
    // previous summary, and the focus is appended again.
    const second = seed("second", proseTurns(8));
    const kept = second.manager.getBranch()[12];
    second.manager.appendCompaction("PREVIOUS_SUMMARY_CANARY 第一版路线已经定下。", kept.id, 30_000, { readFiles: [], modifiedFiles: [] }, false, usage);
    for (const message of proseTurns(10, 8)) second.manager.appendMessage(message);
    await writeFile(seenPath, "");
    const continued = await runSessionWorker(directory, request(second.id, second.file, second.manager.getLeafId(), "second-turn", "user-second", "第二版改成两天", true),
      null, { detailed: true });
    expect(continued.code, JSON.stringify(continued.frames)).toBe(0);
    expect(continued.frames.at(-1)).toEqual({ type: "completed" });
    expect(compactions(continued)).toHaveLength(1);
    expect(compactionDiagnostic(continued)).toMatchObject({ trigger: "companion-budget", summarySource: "model" });
    const continuedRequests = await seen();
    expect(continuedRequests.slice(0, -1).length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(continuedRequests[0].dialogue)).toContain("<previous-summary>");
    expect(JSON.stringify(continuedRequests[0].dialogue)).toContain("PREVIOUS_SUMMARY_CANARY");
    expect(JSON.stringify(continuedRequests[0].dialogue)).toContain(COMPANION_SUMMARY_INSTRUCTIONS);
    const secondCheckpoint = (await entries(second.file)).findLast((entry) => entry.type === "compaction");
    expect(secondCheckpoint.summary).toContain("FIXTURE_MODEL_SUMMARY");
    expect(secondCheckpoint.summary).not.toContain("Session context summary");

    // A long new question has its own budget. Follow the corrected choice
    // through a controlled checkpoint while keeping recent wording verbatim.
    const tripTurns = proseTurns(12);
    tripTurns[0].content = "杭州第一版三天，第二版两天，先选第一版。";
    tripTurns[2].content = "改选第二版，住宿还没定。我今天有点难过。";
    const trip = seed("trip", tripTurns);
    const longQuestion = "继续上次的计划，参考这份资料。" + "行程材料".repeat(2_500);
    await writeFile(seenPath, "");
    const tripResult = await runSessionWorker(directory, { ...request(trip.id, trip.file, trip.leaf,
      "trip-turn", "user-trip", longQuestion, true), model: "trip-model" });
    expect(tripResult.frames.at(-1)).toEqual({ type: "completed" });
    expect(compactions(tripResult)).toHaveLength(1);
    const tripRequests = await seen();
    const summaries = tripRequests.slice(0, -1);
    expect(summaries.every((entry) => entry.summary && entry.tools === 0)).toBe(true);
    expect(JSON.stringify(summaries)).toContain(tripTurns[0].content);
    expect(JSON.stringify(summaries)).toContain(tripTurns[2].content);
    expect(JSON.stringify(summaries)).not.toContain(longQuestion);
    const tripInput = tripRequests.at(-1).dialogue;
    expect(JSON.stringify(tripInput)).toContain("用户改选杭州第二版，全程两天。住宿未定");
    expect(tripInput.some((message) => message.content === tripTurns.at(-2).content)).toBe(true);
    expect(tripInput.filter((message) => message.role === "user" && message.content === longQuestion)).toHaveLength(1);
  }, 60_000);

  it("falls back to the deterministic excerpt when the compaction summary fails, and never checkpoints a cancelled summary", async () => {
    const sessions = path.join(directory, "fallback-sessions");
    await mkdir(sessions);
    await writeFile(path.join(directory, "seen.jsonl"), "");
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    const seed = (id) => {
      const manager = SessionManager.create(directory, sessions, { id });
      for (let index = 0; index < 12; index++) {
        manager.appendMessage({ role: "user", content: `EARLY_CANARY_${index}_${"旧问题内容".repeat(800)}`, timestamp: Date.now() });
        manager.appendMessage({ role: "assistant", content: [{ type: "text", text: `OLDER_REPLY_${index}_${"旧回答内容".repeat(700)}` }],
          api: "openai-completions", provider: "openai-compatible", model: "fixture-model", stopReason: "stop", timestamp: Date.now(), usage });
      }
      return { manager, file: path.basename(manager.getSessionFile()) };
    };
    const request = (model, id, file, branchFrom, attemptId, messageId, question) => ({
      version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
      model, apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
      fileTools: false, webSearch: false, petFeedback: false, appTools: false,
      piSessionId: id, modelContextWindow: 24_000,
      session: { dir: sessions, cwd: directory, file, id, branchFrom,
        attempt: { attemptId, submissionId: `send-${attemptId}`, messageId, retryOf: null } },
      messages: [{ role: "user", content: question }],
    });
    const seen = async () => (await readFile(path.join(directory, "seen.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse);
    const entries = async (file) => (await readFile(path.join(sessions, file), "utf8")).split("\n").filter(Boolean).map(JSON.parse);

    // Every kind of summary failure must not lose the compaction: a refused
    // request (503), a network error, a summary cut off by the token cap and a
    // summary that tries to call a tool all fall back to the bounded excerpt,
    // the diagnostic names the kind, and the turn still completes with the new
    // question intact.
    for (const [index, [model, reason]] of [
      ["summary-fails-model", "provider-error"], ["summary-network-error-model", "provider-error"],
      ["summary-length-model", "token-cap"], ["summary-tool-model", "tool-call"],
    ].entries()) {
      const id = `session-fallback-${index}-0123456789abcdef0123456789abcdef`;
      const failing = seed(id);
      await writeFile(path.join(directory, "seen.jsonl"), "");
      const question = `摘要失败时也要继续回答这句新问题 ${index}`;
      const fallback = await runSessionWorker(directory, request(model, id,
        failing.file, failing.manager.getLeafId(), `fallback-turn-${index}`, `user-fallback-${index}`, question), null, { detailed: true });
      expect(fallback.code, `${model}: ${JSON.stringify(fallback.frames)}`).toBe(0);
      expect(fallback.frames.at(-1)).toEqual({ type: "completed" });
      expect(fallback.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toHaveLength(1);
      const fallbackRequests = await seen();
      expect(fallbackRequests.length).toBeGreaterThanOrEqual(2);
      expect(fallbackRequests.slice(0, -1).every((entry) => entry.summary && entry.model === model)).toBe(true);
      expect(fallbackRequests.at(-1).summary).toBe(false);
      const fallbackCheckpoint = (await entries(failing.file)).findLast((entry) => entry.type === "compaction");
      expect(fallbackCheckpoint.summary, model).toContain("Session context summary");
      expect(fallbackCheckpoint.summary).not.toContain("FIXTURE_MODEL_SUMMARY");
      expect(fallbackCheckpoint.summary).not.toContain("TRUNCATED_SUM");
      expect(JSON.stringify(fallbackRequests.at(-1).dialogue)).toContain("Session context summary");
      expect(JSON.stringify(fallbackRequests.at(-1).dialogue)).toContain(question);
      const summaryFailures = fallback.stderr.split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } })
        .filter((event) => event?.stage === "compaction.summary_failed");
      expect(summaryFailures.map((event) => event.detail.reason), model).toEqual([reason]);
      if (reason === "provider-error" && model === "summary-fails-model") expect(summaryFailures[0].detail.status).toBe(503);
    }

    // The host stopping while the summary is in flight leaves the branch
    // without a checkpoint: nothing is committed and the worker exits cancelled.
    const hanging = seed("session-summary-hangs-0123456789abcdef0123456789");
    const hangingLeaf = hanging.manager.getLeafId();
    await writeFile(path.join(directory, "seen.jsonl"), "");
    const cancelled = await runSessionWorker(directory, request("summary-hangs-model", "session-summary-hangs-0123456789abcdef0123456789",
      hanging.file, hangingLeaf, "cancel-turn", "user-cancel", "摘要期间被停止的请求"), null, {
      signalAfter: { whenSeen: (entry) => entry.summary, delayMs: 50 },
    });
    if (process.platform === "win32") {
      expect(cancelled, `${JSON.stringify(cancelled.frames)}\n${cancelled.stderr}`).toMatchObject({ code: null, signal: "SIGTERM" });
    } else {
      expect(cancelled.code, `${JSON.stringify(cancelled.frames)}\n${cancelled.stderr}`).toBe(1);
      expect(cancelled.signal, `${JSON.stringify(cancelled.frames)}\n${cancelled.stderr}`).toBeNull();
    }
    expect(cancelled.frames.some((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toBe(false);
    expect(cancelled.frames.some((frame) => frame.type === "completed")).toBe(false);
    const cancelledRequests = await seen();
    expect(cancelledRequests).toHaveLength(1);
    expect(cancelledRequests[0].summary).toBe(true);
    const cancelledLines = await entries(hanging.file);
    expect(cancelledLines.filter((entry) => entry.type === "compaction")).toHaveLength(0);
    expect(cancelledLines.some((entry) => entry.type === "message" && entry.message?.role === "user")).toBe(true);
    // The interrupted attempt stays on its own branch; a retry from the same
    // boundary summarizes afresh and answers once.
    const resumed = await runSessionWorker(directory, request("summary-fails-model", "session-summary-hangs-0123456789abcdef0123456789",
      hanging.file, hangingLeaf, "cancel-retry", "user-cancel-retry", "停止后重试，并完整回答"));
    expect(resumed.code, JSON.stringify(resumed.frames)).toBe(0);
    expect(resumed.frames.at(-1)).toEqual({ type: "completed" });
    expect(resumed.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction")).toHaveLength(1);
    const resumedInput = (await seen()).at(-1).dialogue;
    expect(resumedInput.filter((message) => message.role === "user" && message.content === "停止后重试，并完整回答")).toHaveLength(1);
    expect(JSON.stringify(resumedInput)).not.toContain("摘要期间被停止的请求");
    expect(JSON.stringify(resumedInput)).toContain("Session context summary");
  }, 60000);

  it("forks packaged Pi history from either regenerated reply and cold resumes through loopback", async () => {
    const sessions = path.join(directory, "fork-sessions");
    await mkdir(sessions);
    const id = "session-0123456789abcdef0123456789abcdef";
    const originalReference = "zpet-attachment:source/attachment-source";
    const attachmentLine = (ref) => `[图片附件 sample.png（1x1）: ${ref}]`;
    // The literal reference and identical-looking line inside user prose are preserved.
    const user = `看图，保留我输入的 ${originalReference}\n${attachmentLine(originalReference)}`;
    const prompt = `${user}\n${attachmentLine(originalReference)}`;
    const imageResult = {
      ok: true, code: "analyzed", path: originalReference, mimeType: "image/png",
      hash: "a".repeat(64), bytes: 64, width: 1, height: 1, analysis: "blue square",
    };
    const bodies = [];
    const toolCalls = [];
    let responseMode = "A";
    const server = createServer(async (incoming, response) => {
      let raw = "";
      for await (const chunk of incoming) raw += chunk;
      const body = JSON.parse(raw);
      bodies.push(body.messages.filter((message) => message.role !== "system"));
      const isA = responseMode === "A";
      const latest = body.messages.at(-1);
      const tool = isA && latest.role === "user";
      const delta = tool ? { tool_calls: [{
        index: 0, id: "image-call-A", type: "function", function: {
          name: "analyze_image", arguments: JSON.stringify({ path: originalReference, prompt: "Describe the image" }),
        },
      }] } : { content: responseMode };
      const chunk = (delta, finish_reason) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`${chunk(delta, null)}${chunk({}, tool ? "tool_calls" : "stop")}data: [DONE]\n\n`);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
      const attempt = (attemptId, messageId, retryOf = null) => ({ attemptId, submissionId: `send-${attemptId}`, messageId, retryOf });
      let file;
      const run = (session, content, crashAfter) => runSessionWorker(directory, {
        version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
        model: "loopback", apiKey: "", baseUrl, assistantContext: "Full pet-chat; suite fixture.",
        fileTools: true, webSearch: false, petFeedback: false, appTools: false, imageAnalysis: true,
        piSessionId: session.id, session: { dir: sessions, cwd: directory, ...session },
        messages: [{ role: "user", content }],
      }, crashAfter, {
        loopback: true,
        toolResult(call) { toolCalls.push(call); return imageResult; },
      });
      const leaf = (result) => result.frames.filter((frame) => frame.type === "session-commit").at(-1);
      const first = await run({ id, branchFrom: null, attempt: attempt("reply-A", "user-first") }, prompt);
      expect(first.frames.at(-1)).toEqual({ type: "completed" });
      file = leaf(first).file;
      responseMode = "B";
      const regen = await run({ id, file, branchFrom: null, attempt: attempt("reply-B", "user-first", "reply-A") }, prompt);
      expect(regen.frames.at(-1)).toEqual({ type: "completed" });
      responseMode = "source tail reply";
      const tail = await run({ id, file, branchFrom: leaf(regen).entry.id, attempt: attempt("reply-tail", "user-tail") }, "source tail question");
      expect(tail.frames.at(-1)).toEqual({ type: "completed" });
      const half = await run({ id, file, branchFrom: leaf(tail).entry.id, attempt: attempt("reply-half", "user-half") }, "interrupted question",
        { role: "user" });
      expect(half.signal).toBe("SIGKILL");

      // Simulate an interrupted JSONL write after the last complete entry.
      await appendFile(path.join(sessions, file), '{"type":"message"');
      const sourceBytes = await readFile(path.join(sessions, file));
      expect(toolCalls.map(({ name, arguments: args }) => [name, args.path])).toEqual([["analyze_image", originalReference]]);
      for (const [point, history] of [["A", [["A", first]]], ["B", [["B", regen]]], ["tail", [["B", regen], ["tail", tail]]]]) {
        const targetId = `session-fork-${point}`;
        const target = { id: targetId, file: `fork_${targetId}.jsonl` };
        const source = { id, file, leaf: leaf(history.at(-1)[1]).entry.id, attemptId: `reply-${point}` };
        const replacement = `zpet-attachment:fork-${point}/attachment-${point}`;
        const copies = history.map(([reply], index) => ({
          ...attempt(`clone-${reply}`, `cloned-user-${reply}`), sourceAttemptId: `reply-${reply}`,
          ...(index === 0 ? {
            attachmentText: { original: attachmentLine(originalReference), replacement: attachmentLine(replacement), userTextBytes: Buffer.byteLength(user) },
            attachmentRefs: [{ original: originalReference, replacement }],
          } : {}),
        }));
        const request = { version: 7, operation: "fork-session", requestId: `fork-${point}`, directory: sessions, source, attempts: copies };
        const stageName = (character) => `.fork-${targetId}-${character.repeat(32)}.tmp`;
        const fork = (stage) => runCatalogWorker(directory, { ...request, target: { ...target, stage } }, "session-worker.mjs", undefined, false, ["--fork-session"]);
        const initialStage = path.join(sessions, stageName("a"));
        const unreserved = await fork(stageName("a"));
        expect(unreserved.code).toBe(1);
        await expect(readFile(initialStage)).rejects.toMatchObject({ code: "ENOENT" });
        const requestsBefore = bodies.length;
        let prior;
        let receipt;
        for (const nonce of ["a", "b"]) {
          if (nonce === "b") await rm(initialStage);
          const stage = path.join(sessions, stageName(nonce));
          await writeFile(stage, "", { flag: "wx" });
          const operation = await fork(stageName(nonce));
          expect(operation.code, operation.stdout + operation.stderr).toBe(0);
          receipt = operation.stdout.trim().split("\n").map(JSON.parse).at(-1).event.result;
          expect(receipt).toEqual({ file: target.file, attempts: history.map(([name, result], index) => ({
            sourceAttemptId: `reply-${name}`,
            marker: result.frames.find((frame) => frame.type === "session-commit").entry.id,
            leaf: leaf(result).entry.id,
            branchFrom: index === 0 ? null : leaf(history[index - 1][1]).entry.id,
          })) });
          const bytes = await readFile(stage);
          if (prior) expect(bytes).toEqual(prior);
          prior = bytes;
        }
        expect(bodies).toHaveLength(requestsBefore);
        expect(toolCalls).toHaveLength(1);
        await expect(readFile(path.join(sessions, target.file))).rejects.toMatchObject({ code: "ENOENT" });
        await rename(path.join(sessions, stageName("b")), path.join(sessions, target.file));
        expect((await fork(stageName("a"))).code).toBe(1);
        const copied = prior.toString().trim().split("\n").map(JSON.parse);
        expect(copied[0]).toMatchObject({ type: "session", id: targetId });
        expect(copied.filter((entry) => entry.customType === "zpet-attempt").map((entry) => entry.data))
          .toEqual(history.map(([reply]) => attempt(`clone-${reply}`, `cloned-user-${reply}`)));
        if (point === "A") expect(copied.find((entry) => entry.message?.role === "toolResult").message.details.path).toBe(replacement);

        responseMode = "fork continuation";
        const followed = await run({ id: targetId, file: target.file, branchFrom: receipt.attempts.at(-1).leaf, attempt: attempt("continued", "user-new") }, "fork question");
        expect(followed.frames.at(-1)).toEqual({ type: "completed" });
        const dialogue = bodies.at(-1);
        expect(dialogue[0]).toMatchObject({ role: "user", content: `${user}\n${attachmentLine(replacement)}` });
        expect(dialogue.at(-1)).toMatchObject({ role: "user", content: "fork question" });
        if (point === "A") {
          expect(dialogue.map((message) => message.role)).toEqual(["user", "assistant", "tool", "assistant", "user"]);
          const [call] = dialogue[1].tool_calls;
          expect(JSON.parse(call.function.arguments)).toMatchObject({ path: replacement });
          expect(dialogue[2].tool_call_id).toBe(call.id);
          expect(JSON.parse(dialogue[2].content)).toEqual({ ...imageResult, path: replacement });
          expect(dialogue[3]).toMatchObject({ role: "assistant", content: "A" });
        } else if (point === "tail") {
          expect(dialogue.slice(1).map(({ role, content }) => [role, content])).toEqual([
            ["assistant", "B"], ["user", "source tail question"], ["assistant", "source tail reply"], ["user", "fork question"],
          ]);
        } else {
          expect(dialogue.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
          expect(dialogue[1]).toMatchObject({ role: "assistant", content: "B" });
        }
      }
      expect(await readFile(path.join(sessions, file))).toEqual(sourceBytes);
      expect(toolCalls).toHaveLength(1);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }, 60_000);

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
