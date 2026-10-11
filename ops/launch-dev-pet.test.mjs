import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { createIsolatedTauriConfig, createTauriDevInvocation, isolatedIdentifier } from "./launch-dev-pet.mjs";

const launch = (args, env = process.env) => execFileSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"], { encoding: "utf8", env });
const supportsPi = (process.platform === "darwin" && process.arch === "arm64")
  || (process.platform === "win32" && process.arch === "x64");
const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
const supportsHostNode = nodeMajor === 24 || (nodeMajor === 22 && nodeMinor >= 19);

describe("development AI backend selection", () => {
  it("explicitly opts into Pi using the private runtime even with an older npm host", () => {
    if (!supportsPi) {
      expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--ai-backend", "pi", "--dry-run"]).status).toBe(1);
      return;
    }
    const output = launch(["webview", "--ai-backend", "pi", "--open-chat"], { ...process.env, ZPET_PI_NODE: "" });
    expect(output).toContain("ZPET_AI_BACKEND=pi");
    expect(output).toContain("ZPET_PI_NODE=\n");
    expect(output).toContain("ZPET_DEV_OPEN_CHAT=1");
    expect(output).toContain("file, terminal, and web tools");
    expect(output).not.toContain("Desktop/z-pet-pi-test");
  });
  it("normal launch clears an inherited experiment flag", () => {
    const output = launch(["webview"], { ...process.env, ZPET_AI_BACKEND: "pi", ZPET_PI_NODE: "unexpected", ZPET_PI_FILE_TOOLS: "1", ZPET_PI_PET_FEEDBACK: "1" });
    expect(output).not.toContain("ZPET_AI_BACKEND=pi");
    expect(output).not.toContain("unexpected");
    expect(output).not.toContain("ZPET_PI_FILE_TOOLS=1");
    expect(output).not.toContain("ZPET_PI_PET_FEEDBACK=1");
  });
  it("exposes an explicitly isolated Agent launch profile", () => {
    const output = launch(["webview", "--isolated"]);
    expect(output).toContain("[dev:pet] 模式: webview");
    expect(output).toContain("dry-run 结束");
  });
  it("derives stable checkout-scoped identifiers and dev URL overrides", () => {
    const identifier = isolatedIdentifier("Agent 2", "/tmp/z-pet-worktree");
    const config = createIsolatedTauriConfig(1451, { profile: "Agent 2", cwd: "/tmp/z-pet-worktree" });
    expect(identifier).toMatch(/^com\.qzq\.zpet\.agent-2\.[a-f0-9]{10}$/);
    expect(config.identifier).toBe(identifier);
    expect(config.build.devUrl).toBe("http://127.0.0.1:1451");
    expect(config.build.beforeDevCommand).toContain("--port 1451");
    expect(config.identifier).not.toBe("com.qzq.zpet");
  });
  it("invokes the local Tauri CLI directly without a shell wrapper", () => {
    const invocation = createTauriDevInvocation();
    expect(invocation.command).toBe(process.execPath);
    expect(invocation.args).toEqual([
      expect.stringContaining("node_modules/@tauri-apps/cli/tauri.js"),
      "dev",
    ]);
    expect(invocation.shell).toBe(false);
    expect(createTauriDevInvocation("/tmp/tauri.conf.json").args).toEqual([
      expect.stringContaining("node_modules/@tauri-apps/cli/tauri.js"),
      "dev",
      "--config",
      "/tmp/tauri.conf.json",
    ]);
  });
  it("also permits explicit DComp plus Pi, but rejects incomplete backend options", () => {
    if (supportsPi) expect(launch(["dcomp", "--ai-backend", "pi"])).toContain("VITE_ZPET_NATIVE_SURFACE_SPIKE=dcomp");
    expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--dry-run", "--ai-backend"]).status).toBe(1);
  });
  it("requires explicit Pi and a supported host for file tools", () => {
    expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--pi-file-tools", "--dry-run"]).status).toBe(1);
    const args = ["webview", "--ai-backend", "pi", "--pi-file-tools"];
    if (supportsPi) expect(launch(args)).toContain("ZPET_PI_FILE_TOOLS=1");
    else expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"]).status).toBe(1);
  });
  it("requires explicit Pi and a supported host for pet feedback", () => {
    expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--pi-pet-feedback", "--dry-run"]).status).toBe(1);
    const args = ["webview", "--ai-backend", "pi", "--pi-pet-feedback"];
    if (supportsPi) expect(launch(args)).toContain("ZPET_PI_PET_FEEDBACK=1");
    else expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"]).status).toBe(1);
  });
  it("rejects an invalid explicit Node path before starting the app", () => {
    const result = spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--ai-backend", "pi", "--dry-run"], {
      env: { ...process.env, ZPET_PI_NODE: "relative-node" },
    });
    expect(result.status).toBe(1);
  });
  it.skipIf(!supportsPi || !supportsHostNode)("validates an explicit supported Node before starting the app", () => {
    const output = launch(["webview", "--ai-backend", "pi"], { ...process.env, ZPET_PI_NODE: process.execPath });
    expect(output).toContain(`ZPET_PI_NODE=${process.execPath}`);
  });
});
