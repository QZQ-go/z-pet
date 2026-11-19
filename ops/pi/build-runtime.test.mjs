import { PROTOCOL_VERSION } from "./agent.mjs";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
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

describe("Pi resource distribution", () => {
  let directory;
  let built;
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "z-pet standalone pi "));
    built = await buildRuntime({ outputDirectory: path.join(directory, "pi") });
    await writeFile(path.join(directory, "fixture.mjs"), fixture);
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
    expect(built.manifest.packages.map(({ name, version }) => `${name}@${version}`)).toEqual([
      // The Anthropic / Gemini text slice adds the Pi public Messages and
      // GenerateContent adapters plus their transitive dependency trees.
      "@anthropic-ai/sdk@0.129.0", "@earendil-works/pi-agent-core@1.5.2", "@earendil-works/pi-ai@1.5.2",
      "@earendil-works/pi-schema@1.5.2", "@earendil-works/pi-telemetry@1.5.2",
      "@google/genai@2.21.0", "@stablelib/base64@1.0.1", "agent-base@7.1.4", "base64-js@1.5.1",
      "bignumber.js@9.3.1", "buffer-equal-constant-time@1.0.1", "data-uri-to-buffer@4.0.1",
      "debug@4.4.3", "ecdsa-sig-formatter@1.0.11", "extend@3.0.2", "fast-sha256@1.3.0",
      "fetch-blob@3.2.0", "formdata-polyfill@4.0.10", "gaxios@7.3.1", "gcp-metadata@8.1.2",
      "google-auth-library@10.9.1", "google-logging-utils@1.1.3", "https-proxy-agent@7.0.6",
      "json-bigint@1.0.0", "jwa@2.0.1", "jws@4.0.1", "ms@2.1.3", "node-domexception@1.0.0",
      "node-fetch@3.3.2", "openai@7.19.0", "p-retry@4.6.2", "partial-json@0.1.7",
      "retry@0.13.1", "safe-buffer@5.2.1", "standardwebhooks@1.1.1",
      "web-streams-polyfill@3.3.3", "ws@8.21.0",
    ]);
    for (const [filename, record] of Object.entries(built.manifest.files)) {
      const bytes = await readFile(path.join(built.directory, filename));
      expect(bytes.length).toBe(record.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256);
    }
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
});
