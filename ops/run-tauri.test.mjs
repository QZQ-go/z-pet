import { spawnSync } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createTauriInvocation,
  DEFAULT_DEV_SERVER_PORT,
  shouldPreflightDevServer,
} from "./run-tauri.mjs";

// 与 launch-dev-pet 相同：断言使用平台原生分隔符拼接的 CLI 入口路径。
const tauriCliPath = path.join("node_modules", "@tauri-apps", "cli", "tauri.js");

describe("tauri development launcher", () => {
  it("invokes the local CLI directly", () => {
    const invocation = createTauriInvocation(["dev", "--release"]);
    expect(invocation.command).toBe(process.execPath);
    expect(invocation.args).toEqual([
      expect.stringContaining(tauriCliPath),
      "dev",
      "--release",
    ]);
    expect(invocation.shell).toBe(false);
  });

  it("preflights the default dev URL unless a custom config is supplied", () => {
    expect(shouldPreflightDevServer(["dev"])).toBe(true);
    expect(shouldPreflightDevServer(["dev", "--release"])).toBe(true);
    expect(shouldPreflightDevServer(["dev", "--config", "/tmp/tauri.conf.json"])).toBe(false);
    expect(shouldPreflightDevServer(["dev", "--no-dev-server"])).toBe(false);
    expect(shouldPreflightDevServer(["build"])).toBe(false);
  });

  it("refuses a conflicting default dev port before Tauri can start Cargo", async () => {
    const listener = net.createServer();
    // A live dev instance already occupying the default port provides the
    // conflict; only close the listener when this test claimed the port itself.
    const ownsPort = await new Promise((resolve) => {
      listener.once("error", () => resolve(false));
      listener.listen(DEFAULT_DEV_SERVER_PORT, "127.0.0.1", () => resolve(true));
    });
    try {
      const result = spawnSync(process.execPath, ["ops/run-tauri.mjs", "dev"], {
        cwd: process.cwd(),
        encoding: "utf8",
      });
      expect(result.status).toBe(1);
      expect(`${result.stdout}\n${result.stderr}`).toContain("未启动 Tauri/Cargo");
    } finally {
      if (ownsPort) await new Promise((resolve) => listener.close(resolve));
    }
  });
});
