import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUNDLED_RUNTIME_PROTOCOL_VERSION, inspectAiReleaseRuntime } from "./ai-release-runtime.mjs";
import { PROTOCOL_VERSION as PI_WORKER_PROTOCOL_VERSION } from "./pi/agent.mjs";

const directories = [];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const newline = String.fromCharCode(10);
const packageInfo = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const nodeLock = JSON.parse(await readFile(new URL("./pi/node-runtime.lock.json", import.meta.url), "utf8"));
const sdkVersion = packageInfo.devDependencies["@earendil-works/pi-ai"];
const successReceipt = { ok: true, backend: "pi", sdkVersion, errorKind: null };

async function fixture(platform = "darwin") {
  const directory = await mkdtemp(path.join(tmpdir(), "zpet release runtime "));
  directories.push(directory);
  const home = path.join(directory, "home");
  await mkdir(home);
  const isWindows = platform === "win32";
  const root = path.join(directory, isWindows ? "installed app" : "Fixture.app");
  const binaryDirectory = isWindows ? root : path.join(root, "Contents", "MacOS");
  const resources = isWindows ? path.join(root, "pi") : path.join(root, "Contents", "Resources", "pi");
  const target = isWindows ? "x86_64-pc-windows-msvc" : "aarch64-apple-darwin";
  const executable = isWindows ? "zpet-node.exe" : "zpet-node";
  const binary = path.join(binaryDirectory, isWindows ? "z-pet.exe" : "z-pet");
  const node = path.join(binaryDirectory, executable);
  await mkdir(binaryDirectory, { recursive: true });
  await mkdir(resources, { recursive: true });
  await writeFile(binary, "fixture application bytes");
  await writeFile(node, "fixture private node bytes");
  const files = {};
  for (const name of ["worker.mjs", "model-catalog-worker.mjs", "probe-worker.mjs", "auth-status-worker.mjs", "model-catalog-data.json", "licenses/node/LICENSE"]) {
    const bytes = Buffer.from(`fixture ${name}`);
    await mkdir(path.dirname(path.join(resources, name)), { recursive: true });
    await writeFile(path.join(resources, name), bytes);
    files[name] = { bytes: bytes.length, sha256: digest(bytes) };
  }
  const manifest = {
    schemaVersion: 1, protocolVersion: BUNDLED_RUNTIME_PROTOCOL_VERSION, catalogProtocolVersion: 7, operationProtocolVersion: 7,
    sdkVersion, entrypoint: "worker.mjs", platform,
    node: { bundled: true, version: nodeLock.version, target, executable, archiveSha256: nodeLock.targets[target].sha256, licenseFile: "licenses/node/LICENSE" },
    files, packages: ["@earendil-works/pi-ai", "@earendil-works/pi-agent-core"].map((name) => ({ name, version: sdkVersion })),
  };
  const saveManifest = () => writeFile(path.join(resources, "runtime-manifest.json"), JSON.stringify(manifest));
  await saveManifest();
  const runProcess = vi.fn(async (_file, args) => ({ ok: true, stderr: "", stdout: args[0] === "--version" ? `v${nodeLock.version}${newline}` : JSON.stringify(successReceipt) + newline }));
  const options = { binary, resources, node, env: { HOME: home, ...(isWindows ? { USERPROFILE: home } : {}) }, cwd: directory, platform, arch: isWindows ? "x64" : "arm64" };
  return { directory, root, home, resources, binary, node, manifest, saveManifest, options, runProcess, inspect: () => inspectAiReleaseRuntime(options, { runProcess }) };
}

afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });

describe("AI release bundled runtime proof", () => {
  it("pins the worker protocol version the shipped bundle actually speaks", () => {
    expect(BUNDLED_RUNTIME_PROTOCOL_VERSION).toBe(PI_WORKER_PROTOCOL_VERSION);
  });

  it.each(["darwin", "win32"])("checks the complete %s artifact and returns only low-sensitivity evidence", async (platform) => {
    const f = await fixture(platform);
    f.options.env.NODE_OPTIONS = "--require private-runtime-override";
    f.options.env.ZPET_PI_NODE = "";
    f.options.env.ZPET_AI_BACKEND = "native";
    const result = await f.inspect();
    expect(result).toMatchObject({ platform, backend: "pi", sdkVersion, protocolVersion: BUNDLED_RUNTIME_PROTOCOL_VERSION, catalogProtocolVersion: 7, operationProtocolVersion: 7, node: { bundled: true, version: nodeLock.version }, manifest: { fileCount: 6 }, selfCheck: successReceipt });
    expect(Object.keys(result.workers)).toHaveLength(4);
    expect(result.workers["worker.mjs"].sha256).toBe(f.manifest.files["worker.mjs"].sha256);
    expect(result.binarySha256).toBe(digest(await readFile(f.binary)));
    expect(JSON.stringify(result)).not.toContain(f.directory);
    expect(JSON.stringify(result)).not.toContain("private-runtime-override");
    expect(f.runProcess.mock.calls.map(([file, args]) => [file, args])).toEqual([[f.node, ["--version"]], [f.binary, ["--check-pi-runtime"]]]);
    for (const [, , { env }] of f.runProcess.mock.calls) {
      expect(env.HOME).toBe(f.home);
      expect(env).not.toHaveProperty("ZPET_PI_NODE");
      expect(env).not.toHaveProperty("NODE_OPTIONS");
      expect(env).not.toHaveProperty("ZPET_AI_BACKEND");
    }
  });

  it.each(["worker.mjs", "model-catalog-data.json", "licenses/node/LICENSE"])("rejects corrupt %s before launching any process", async (filename) => {
    const f = await fixture();
    const file = path.join(f.resources, filename);
    const bytes = await readFile(file); bytes[0] ^= 1; await writeFile(file, bytes);
    await expect(f.inspect()).rejects.toThrow("resource-integrity-mismatch");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it.each(["worker.mjs", "model-catalog-worker.mjs", "probe-worker.mjs", "auth-status-worker.mjs"])("requires the %s file and its manifest entry", async (filename) => {
    const f = await fixture();
    await rm(path.join(f.resources, filename));
    await expect(f.inspect()).rejects.toThrow("resource-unavailable");
    delete f.manifest.files[filename]; await f.saveManifest();
    await expect(f.inspect()).rejects.toThrow("required-resource-missing");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it.each([
    ["sdkVersion", "0.85.1"], ["protocolVersion", 5], ["catalogProtocolVersion", 6],
    ["operationProtocolVersion", 6], ["platform", "linux"],
  ])("rejects a mismatched %s", async (field, value) => {
    const f = await fixture(); f.manifest[field] = value; await f.saveManifest();
    await expect(f.inspect()).rejects.toThrow("manifest-contract-mismatch");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it.each([
    ["bundled", false], ["version", "24.0.0"], ["target", "x86_64-pc-windows-msvc"],
    ["executable", "node"], ["archiveSha256", "0".repeat(64)],
  ])("rejects a bundled Node %s mismatch", async (field, value) => {
    const f = await fixture(); f.manifest.node[field] = value; await f.saveManifest();
    await expect(f.inspect()).rejects.toThrow("bundled-node-contract-mismatch");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it("refuses explicit Node overrides and existing isolated runtime configs", async () => {
    const f = await fixture(); f.options.env.ZPET_PI_NODE = "/private/override-node";
    await expect(f.inspect()).rejects.toThrow("node-override-refused");
    delete f.options.env.ZPET_PI_NODE;
    await mkdir(path.join(f.home, ".zpet"));
    await writeFile(path.join(f.home, ".zpet", "pi-runtime.json"), "must not read this private content");
    await expect(f.inspect()).rejects.toThrow("runtime-config-not-isolated");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it("refuses the real profile and source checkout resource fallbacks", async () => {
    const f = await fixture(); f.options.env.HOME = homedir();
    await expect(f.inspect()).rejects.toThrow("real-user-profile-refused");
    f.options.env.HOME = f.home; f.options.resources = path.join(f.directory, "src-tauri/resources/pi");
    await expect(f.inspect()).rejects.toThrow("installed-layout-required");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it("rejects traversing manifest paths before reading them", async () => {
    const f = await fixture(); f.manifest.files["../private.txt"] = { bytes: 0, sha256: digest("") }; await f.saveManifest();
    await expect(f.inspect()).rejects.toThrow("manifest-files-invalid");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === "win32")("rejects a symlinked worker even when bytes and hash match", async () => {
    const f = await fixture(); const worker = path.join(f.resources, "worker.mjs");
    const outside = path.join(f.directory, "outside-worker.mjs"); await writeFile(outside, await readFile(worker));
    await rm(worker); await symlink(outside, worker);
    await expect(f.inspect()).rejects.toThrow("resource-unavailable");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === "win32")("refuses a symlinked configuration directory without reading it", async () => {
    const f = await fixture();
    const outside = path.join(f.directory, "other profile"); await mkdir(outside);
    await symlink(outside, path.join(f.home, ".zpet"));
    await expect(f.inspect()).rejects.toThrow("runtime-config-not-isolated");
    expect(f.runProcess).not.toHaveBeenCalled();
  });

  it.each([
    { ok: false, stdout: JSON.stringify(successReceipt), stderr: "" },
    { ok: true, stdout: "private raw failure", stderr: "" },
    { ok: true, stdout: JSON.stringify({ ...successReceipt, backend: "native" }), stderr: "" },
    { ok: true, stdout: JSON.stringify({ ...successReceipt, sdkVersion: "0.85.1" }), stderr: "" },
    { ok: true, stdout: JSON.stringify(successReceipt), stderr: "private raw failure" },
  ])("requires one clean successful native Pi receipt", async (receipt) => {
    const f = await fixture(); f.runProcess.mockImplementationOnce(async () => ({ ok: true, stdout: `v${nodeLock.version}`, stderr: "" })).mockImplementationOnce(async () => receipt);
    await expect(f.inspect()).rejects.toThrow(/^ai-release-runtime:self-check-failed$/);
  });

  it("rejects an installed Node that does not match the manifest", async () => {
    const f = await fixture(); f.runProcess.mockResolvedValueOnce({ ok: true, stdout: "v24.0.0", stderr: "" });
    await expect(f.inspect()).rejects.toThrow("bundled-node-version-mismatch");
    expect(f.runProcess).toHaveBeenCalledTimes(1);
  });

  it.skipIf(process.platform === "win32")("runs the default subprocess path against isolated executable fixtures", async () => {
    const f = await fixture();
    await writeFile(f.node, ["#!/bin/sh", `echo v${nodeLock.version}`, ""].join(newline));
    await writeFile(f.binary, ["#!/bin/sh", `echo '${JSON.stringify(successReceipt)}'`, ""].join(newline));
    await chmod(f.node, 0o755); await chmod(f.binary, 0o755);
    const result = await inspectAiReleaseRuntime(f.options);
    expect(result.selfCheck).toEqual(successReceipt);
  });
});
