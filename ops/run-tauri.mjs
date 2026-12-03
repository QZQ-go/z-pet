#!/usr/bin/env node

// Keep the documented `npm run tauri dev` entry safe. Tauri starts its
// beforeDevCommand and DevCommand concurrently, so a Vite port failure alone
// does not prevent Cargo from launching a debug binary.
import { spawn } from "node:child_process";
import net from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareDevResources } from "./prepare-dev-resources.mjs";

export const DEFAULT_DEV_SERVER_PORT = 1420;

export function createTauriInvocation(args) {
  return {
    command: process.execPath,
    args: [resolve("node_modules/@tauri-apps/cli/tauri.js"), ...args],
    shell: false,
  };
}

export function shouldPreflightDevServer(args) {
  return args[0] === "dev" && !args.includes("--config") && !args.includes("--no-dev-server");
}

export function isPortOpen(port = DEFAULT_DEV_SERVER_PORT) {
  return new Promise((resolvePort) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const finish = (open) => {
      socket.destroy();
      resolvePort(open);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (shouldPreflightDevServer(args) && await isPortOpen()) {
    console.error(
      `[tauri] 端口 ${DEFAULT_DEV_SERVER_PORT} 已被占用，未启动 Tauri/Cargo。` +
        " 请先停止已有 dev 实例，或使用 npm run dev:pet:agent 并行启动。",
    );
    process.exitCode = 1;
    return;
  }

  if (args[0] === "dev") {
    try {
      prepareDevResources();
    } catch (error) {
      console.error(`[tauri] 开发资源准备失败: ${error instanceof Error ? error.message : "unknown error"}`);
      process.exitCode = 1;
      return;
    }
  }

  const invocation = createTauriInvocation(args);
  const child = spawn(invocation.command, invocation.args, {
    env: process.env,
    stdio: "inherit",
    shell: invocation.shell,
  });
  child.on("error", (error) => {
    console.error(`[tauri] 启动 CLI 失败: ${error.message}`);
    process.exitCode = 1;
  });
  child.on("close", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exitCode = code ?? 1;
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
