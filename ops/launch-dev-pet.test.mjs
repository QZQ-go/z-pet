import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createIsolatedTauriConfig, createTauriDevInvocation, isolatedIdentifier, isolatedProfileEnv } from "./launch-dev-pet.mjs";

// CLI 入口路径由平台原生 resolve 生成；断言使用同一 path.join 拼接，
// 避免 Windows 反斜杠路径无法匹配硬编码的 "/" 形式。
const tauriCliPath = path.join("node_modules", "@tauri-apps", "cli", "tauri.js");

const launch = (args, env = process.env) => execFileSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"], { encoding: "utf8", env });
const supportsPi = (process.platform === "darwin" && process.arch === "arm64")
  || (process.platform === "win32" && process.arch === "x64");
const supportsNshHost = process.platform === "darwin" && process.arch === "arm64";
const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
const supportsHostNode = nodeMajor === 24 || (nodeMajor === 22 && nodeMinor >= 19);
const expectUnsupportedHost = (args, env = process.env) => {
  const result = spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"], { encoding: "utf8", env });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Pi supports macOS Apple Silicon and Windows x64.");
};

describe("development AI backend selection", () => {
  it("uses the private Pi runtime by default without pinning the npm host", () => {
    if (!supportsPi) {
      expectUnsupportedHost(["webview"]);
      return;
    }
    const output = launch(["webview", "--open-chat"], { ...process.env, ZPET_PI_NODE: "" });
    expect(output).toContain("ZPET_PI_NODE=\n");
    expect(output).toContain("ZPET_DEV_OPEN_CHAT=1");
    expect(output).toContain("file, terminal, and web tools");
    expect(output).not.toContain("Desktop/z-pet-pi-test");
  });
  it("clears an inherited node override but keeps opt-in experiment flags cleared", () => {
    const env = { ...process.env, ZPET_PI_NODE: "", ZPET_PI_FILE_TOOLS: "1", ZPET_PI_PET_FEEDBACK: "1" };
    if (!supportsPi) {
      expectUnsupportedHost(["webview"], env);
      return;
    }
    const output = launch(["webview"], env);
    expect(output).not.toContain("unexpected");
    expect(output).not.toContain("ZPET_PI_FILE_TOOLS=1");
    expect(output).not.toContain("ZPET_PI_PET_FEEDBACK=1");
  });
  it("exposes an explicitly isolated Agent launch profile", () => {
    if (!supportsPi) {
      expectUnsupportedHost(["webview", "--isolated"]);
      return;
    }
    const output = launch(["webview", "--isolated"], { ...process.env, ZPET_PROFILE_HOME: "", ZPET_CREDENTIALS_FILE: "" });
    expect(output).toContain("[dev:pet] 模式: webview");
    expect(output).toContain("dry-run 结束");
    const env = isolatedProfileEnv();
    expect(output).toContain(`ZPET_PROFILE_HOME=${env.ZPET_PROFILE_HOME}`);
    expect(output).toContain(`ZPET_CREDENTIALS_FILE=${env.ZPET_CREDENTIALS_FILE}`);
  });
  it("requires isolation for the single-display overlay experiment", () => {
    const result = spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--single-display-overlay", "--dry-run"], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--single-display-overlay requires --isolated");
  });
  it("limits the single-display overlay experiment to WebView mode", () => {
    const result = spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "dcomp", "--isolated", "--single-display-overlay", "--dry-run"], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--single-display-overlay is supported only in webview mode");
  });
  it("prints overlay and small-window commands for the isolated overlay launch", () => {
    if (!supportsPi) {
      expectUnsupportedHost(["webview", "--isolated", "--single-display-overlay"]);
      return;
    }
    const output = launch(["webview", "--isolated", "--single-display-overlay"], {
      ...process.env,
      ZPET_PROFILE_HOME: "",
      ZPET_CREDENTIALS_FILE: "",
      ZPET_PI_NODE: "",
    });
    expect(output).toContain("模式: webview + single-display-overlay");
    expect(output).toContain("ZPET_PET_WINDOW_MODE=single-display-overlay");
    expect(output).toContain("实验启动命令: npm run dev:pet:agent:overlay");
    expect(output).toContain("小窗回退命令: npm run dev:pet:agent");
    expect(output).toContain("identifier=com.qzq.zpet.agent.");
    expect(output).toContain("ZPET_PROFILE_HOME=");
  });
  it("keeps the daily profile untouched for non-isolated launches", () => {
    if (!supportsPi) {
      expectUnsupportedHost(["webview"]);
      return;
    }
    const output = launch(["webview"], { ...process.env, ZPET_PROFILE_HOME: "", ZPET_CREDENTIALS_FILE: "", ZPET_PI_NODE: "" });
    expect(output).not.toContain("ZPET_PROFILE_HOME=");
    expect(output).not.toContain("ZPET_CREDENTIALS_FILE=");
  });
  it("isolates the user profile root, application support and credentials independently", () => {
    // 期望值同样用宿主 path.join 拼接，避免分隔符差异掩盖真实的布局差异。
    const identifier = isolatedIdentifier("agent", "/tmp/z-pet-worktree");
    const darwin = isolatedProfileEnv({ identifier, platform: "darwin", home: "/users/example", env: {} });
    expect(darwin.ZPET_PROFILE_HOME).toBe(path.join("/users/example", "Library", "Application Support", identifier, "profile"));
    expect(darwin.ZPET_PROFILE_HOME).not.toContain(path.join("/users/example", ".zpet"));
    // ZP-2026-0181 验收条：隔离入口的 credentials profile 与日常 profile、安装版相互隔离，
    // 默认使用隔离 profile 自己的凭据文件。
    expect(darwin.ZPET_CREDENTIALS_FILE).toBe(path.join(darwin.ZPET_PROFILE_HOME, "credentials.json"));
    const windows = isolatedProfileEnv({ identifier, platform: "win32", home: "C:\\Users\\example", env: { APPDATA: "C:\\Users\\example\\AppData\\Roaming" } });
    expect(windows.ZPET_PROFILE_HOME).toBe(path.join("C:\\Users\\example\\AppData\\Roaming", identifier, "profile"));
    const windowsWithoutAppData = isolatedProfileEnv({ identifier, platform: "win32", home: "C:\\Users\\example", env: {} });
    expect(windowsWithoutAppData.ZPET_PROFILE_HOME).toBe(path.join("C:\\Users\\example", "AppData", "Roaming", identifier, "profile"));
    const linux = isolatedProfileEnv({ identifier, platform: "linux", home: "/users/example", env: {} });
    expect(linux.ZPET_PROFILE_HOME).toBe(path.join("/users/example", ".local", "share", identifier, "profile"));
    for (const isolated of [windows, windowsWithoutAppData, linux]) {
      expect(isolated.ZPET_CREDENTIALS_FILE).toBe(path.join(isolated.ZPET_PROFILE_HOME, "credentials.json"));
    }
    // 人工联调可以显式沿用日常凭据；同时声明隔离时仍以隔离为准。
    const shared = isolatedProfileEnv({ identifier, platform: "darwin", home: "/users/example", env: { ZPET_DEV_SHARED_CREDENTIALS: "1" } });
    expect(shared.ZPET_CREDENTIALS_FILE).toBe(path.join("/users/example", ".zpet", "credentials.json"));
    const both = isolatedProfileEnv({ identifier, platform: "darwin", home: "/users/example", env: { ZPET_DEV_SHARED_CREDENTIALS: "1", ZPET_DEV_ISOLATED_CREDENTIALS: "1" } });
    expect(both.ZPET_CREDENTIALS_FILE).toBe(path.join(both.ZPET_PROFILE_HOME, "credentials.json"));
  });
  it("honours explicit profile and credential overrides over the isolated defaults", () => {
    const identifier = isolatedIdentifier("agent-2", "/tmp/z-pet-worktree");
    const isolatedCredentials = isolatedProfileEnv({ identifier, platform: "darwin", home: "/users/example", env: { ZPET_DEV_SHARED_CREDENTIALS: "1", ZPET_DEV_ISOLATED_CREDENTIALS: "1" } });
    expect(isolatedCredentials.ZPET_CREDENTIALS_FILE).toBe(path.join(isolatedCredentials.ZPET_PROFILE_HOME, "credentials.json"));
    const explicit = isolatedProfileEnv({
      identifier,
      platform: "darwin",
      home: "/users/example",
      env: { ZPET_PROFILE_HOME: "/tmp/shared-profile", ZPET_CREDENTIALS_FILE: "/secrets/credentials.json", ZPET_DEV_ISOLATED_CREDENTIALS: "1" },
    });
    expect(explicit).toEqual({ ZPET_PROFILE_HOME: "/tmp/shared-profile", ZPET_CREDENTIALS_FILE: "/secrets/credentials.json" });
    // 不同 profile、不同 checkout 的 identifier 得到互不嵌套的 profile 根。
    const other = isolatedProfileEnv({ identifier: isolatedIdentifier("agent-2", "/tmp/other"), platform: "darwin", home: "/users/example", env: {} });
    const first = isolatedProfileEnv({ identifier, platform: "darwin", home: "/users/example", env: {} });
    expect(other.ZPET_PROFILE_HOME).not.toBe(first.ZPET_PROFILE_HOME);
  });
  it("derives stable checkout-scoped identifiers and dev URL overrides", () => {
    const identifier = isolatedIdentifier("Agent 2", "/tmp/z-pet-worktree");
    const config = createIsolatedTauriConfig(1451, { profile: "Agent 2", cwd: "/tmp/z-pet-worktree" });
    expect(identifier).toMatch(/^com\.qzq\.zpet\.agent-2\.[a-f0-9]{10}$/);
    expect(config.identifier).toBe(identifier);
    expect(config.build.devUrl).toBe("http://127.0.0.1:1451");
    expect(config.build.beforeDevCommand).toBe("npm run dev -- --port 1451");
    expect(config.identifier).not.toBe("com.qzq.zpet");
  });
  it("isolates NSH trial identifiers and requests only the opt-in build feature", () => {
    const config = createIsolatedTauriConfig(1452, {
      profile: "agent",
      cwd: "/tmp/z-pet-worktree",
      nshPetHost: true,
    });
    expect(config.identifier).toMatch(/^com\.qzq\.zpet\.nsh\.agent\.[a-f0-9]{10}$/);
    expect(config.identifier).not.toBe(isolatedIdentifier("agent", "/tmp/z-pet-worktree"));
    expect(config.productName).toBe("z-pet NSH Trial");
    expect(createTauriDevInvocation("/tmp/config.json", ["nsh-pet-host"]).args).toEqual([
      expect.stringContaining(tauriCliPath),
      "dev",
      "--config",
      "/tmp/config.json",
      "--features",
      "nsh-pet-host",
    ]);
  });
  it("requires an isolated Apple Silicon context for the NSH trial", () => {
    const outsideIsolation = spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--nsh-pet-host", "--dry-run"], { encoding: "utf8" });
    expect(outsideIsolation.status).toBe(1);
    expect(outsideIsolation.stderr).toContain("requires an isolated macOS Apple Silicon instance");
    const overlayConflict = spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--isolated", "--single-display-overlay", "--nsh-pet-host", "--dry-run"], { encoding: "utf8" });
    expect(overlayConflict.status).toBe(1);
    // 启动器先查宿主门槛再查参数互斥：非 Apple Silicon 宿主（如 Linux CI）到不了互斥分支。
    expect(overlayConflict.stderr).toContain(supportsNshHost ? "cannot be combined with --single-display-overlay" : "requires an isolated macOS Apple Silicon instance");
  });
  it("invokes the local Tauri CLI directly without a shell wrapper", () => {
    const invocation = createTauriDevInvocation();
    expect(invocation.command).toBe(process.execPath);
    expect(invocation.args).toEqual([
      expect.stringContaining(tauriCliPath),
      "dev",
    ]);
    expect(invocation.shell).toBe(false);
    expect(createTauriDevInvocation("/tmp/tauri.conf.json").args).toEqual([
      expect.stringContaining(tauriCliPath),
      "dev",
      "--config",
      "/tmp/tauri.conf.json",
    ]);
  });
  it("permits DComp alongside the default Pi backend", () => {
    if (supportsPi) expect(launch(["dcomp"])).toContain("VITE_ZPET_NATIVE_SURFACE_SPIKE=dcomp");
  });
  it("requires a supported host for file tools", () => {
    const args = ["webview", "--pi-file-tools"];
    if (supportsPi) expect(launch(args)).toContain("ZPET_PI_FILE_TOOLS=1");
    else expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"]).status).toBe(1);
  });
  it("requires a supported host for pet feedback", () => {
    const args = ["webview", "--pi-pet-feedback"];
    if (supportsPi) expect(launch(args)).toContain("ZPET_PI_PET_FEEDBACK=1");
    else expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"]).status).toBe(1);
  });
  it("rejects an invalid explicit Node path before starting the app", () => {
    const result = spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--dry-run"], {
      env: { ...process.env, ZPET_PI_NODE: "relative-node" },
    });
    expect(result.status).toBe(1);
  });
  it.skipIf(!supportsPi || !supportsHostNode)("validates an explicit supported Node before starting the app", () => {
    const output = launch(["webview"], { ...process.env, ZPET_PI_NODE: process.execPath });
    expect(output).toContain(`ZPET_PI_NODE=${process.execPath}`);
  });
});
