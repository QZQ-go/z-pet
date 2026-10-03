import { spawnSync } from "node:child_process";
import net from "node:net";
import { describe, expect, it } from "vitest";
import {
  createTauriInvocation,
  DEFAULT_DEV_SERVER_PORT,
  shouldPreflightDevServer,
} from "./run-tauri.mjs";

describe("tauri development launcher", () => {
  it("invokes the local CLI directly", () => {
    const invocation = createTauriInvocation(["dev", "--release"]);
    expect(invocation.command).toBe(process.execPath);
    expect(invocation.args).toEqual([
      expect.stringContaining("node_modules/@tauri-apps/cli/tauri.js"),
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
    await new Promise((resolve) => listener.listen(DEFAULT_DEV_SERVER_PORT, "127.0.0.1", resolve));
    try {
      const result = spawnSync(process.execPath, ["ops/run-tauri.mjs", "dev"], {
        cwd: process.cwd(),
        encoding: "utf8",
      });
      expect(result.status).toBe(1);
      expect(`${result.stdout}\n${result.stderr}`).toContain("未启动 Tauri/Cargo");
    } finally {
      await new Promise((resolve) => listener.close(resolve));
    }
  });
});
