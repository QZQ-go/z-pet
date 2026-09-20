#!/usr/bin/env node
// 显式选择桌宠渲染模式的开发启动器。两种模式互斥：webview（默认）/
// dcomp（DComp 渲染，宿主窗口保留承载菜单与运行时）。
// 三种模式互斥：webview（默认）/ native（layered spike，接管宿主可见性）/
// dcomp（伴随诊断窗，宿主保持可见）。启动前检查 1420 端口，避免双分支或
// 残留进程悄悄共享同一个 dev 实例。
import { spawn, spawnSync } from "node:child_process";
import { isAbsolute } from "node:path";
import net from "node:net";

const DEV_SERVER_PORT = 1420;
const SUPPORTS_PI = (process.platform === "darwin" && process.arch === "arm64")
  || (process.platform === "win32" && process.arch === "x64");

const MODES = {
  webview: {
    env: {},
    label: "WebView 渲染（默认，无原生窗口）",
  },
  dcomp: {
    env: { VITE_ZPET_NATIVE_SURFACE_SPIKE: "dcomp" },
    label: "DComp 伴随诊断窗（WebView 宿主保持可见，不接管）",
  },
  "dcomp-solid": {
    env: {
      VITE_ZPET_NATIVE_SURFACE_SPIKE: "dcomp",
      ZPET_DCOMP_SOLID_SMOKE: "1",
    },
    label: "DComp 纯色可见性 smoke（伴随诊断窗整面纯色）",
  },
  "dcomp-flip": {
    env: {
      VITE_ZPET_NATIVE_SURFACE_SPIKE: "dcomp",
      VITE_ZPET_DCOMP_FLIP_SMOKE: "1",
      ZPET_DCOMP_FLIP_SMOKE: "1",
    },
    label: "DComp 3D 翻面 smoke（伴随诊断窗持续旋转）",
  },
};

function parseArgs(argv) {
  const modeFlagIndex = argv.indexOf("--mode");
  const mode = modeFlagIndex >= 0 ? argv[modeFlagIndex + 1] : argv[0];
  return {
    mode: mode === undefined ? "webview" : mode,
    dryRun: argv.includes("--dry-run"),
    persist: argv.includes("--persist"),
    openChat: argv.includes("--open-chat"),
    piFileTools: argv.includes("--pi-file-tools"),
    piPetFeedback: argv.includes("--pi-pet-feedback"),
    aiBackend: argv.includes("--ai-backend") ? (argv[argv.indexOf("--ai-backend") + 1] ?? "") : undefined,
  };
}

function isDevServerPortOpen() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port: DEV_SERVER_PORT });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function printUsage() {
  const names = Object.keys(MODES).join(" | ");
  console.error(`用法: node ops/launch-dev-pet.mjs [--mode <${names}>] [--dry-run]`);
}

async function main() {
  const { mode, dryRun, persist, aiBackend, openChat, piFileTools, piPetFeedback } = parseArgs(process.argv.slice(2));
  if (aiBackend !== undefined && aiBackend !== "pi") {
    throw new Error("Unsupported AI backend; use pi to select the desktop assistant runtime.");
  }
  if (piFileTools && (aiBackend !== "pi" || !SUPPORTS_PI)) {
    throw new Error("The legacy --pi-file-tools option requires Pi on macOS Apple Silicon or Windows x64.");
  }
  if (piPetFeedback && (aiBackend !== "pi" || !SUPPORTS_PI)) {
    throw new Error("Pet feedback requires Pi on macOS Apple Silicon or Windows x64.");
  }
  const definition = MODES[mode];
  if (!definition) {
    console.error(`未知渲染模式: ${mode}`);
    printUsage();
    process.exitCode = 1;
    return;
  }

  console.log(`[dev:pet] 模式: ${mode} — ${definition.label}`);
  const resolvedEnv = {
    ...definition.env,
    ...(persist && mode.startsWith("dcomp") ? { VITE_ZPET_DCOMP_PERSIST: "1" } : {}),
    ZPET_AI_BACKEND: "",
    ZPET_PI_NODE: "",
    ZPET_PI_FILE_TOOLS: piFileTools ? "1" : "",
    ZPET_PI_PET_FEEDBACK: piPetFeedback ? "1" : "",
    ZPET_DEV_OPEN_CHAT: openChat ? "1" : "",
  };
  if (aiBackend === "pi") {
    if (!SUPPORTS_PI) throw new Error("Pi supports macOS Apple Silicon and Windows x64.");
    const node = process.env.ZPET_PI_NODE;
    // The build hook prepares the private runtime. Do not pin the developer's npm host.
    if (node) {
      if (!isAbsolute(node)) throw new Error("ZPET_PI_NODE must be an absolute Node executable path.");
      const probeEnv = Object.fromEntries(["SystemRoot", "WINDIR", "TEMP", "TMP"].flatMap((name) => process.env[name] ? [[name, process.env[name]]] : []));
      const version = spawnSync(node, ["--version"], { encoding: "utf8", timeout: 3000, maxBuffer: 128, env: probeEnv, windowsHide: true });
      const match = version.stdout?.trim().match(/^v(\d+)\.(\d+)\.\d+$/);
      if (version.status !== 0 || !match || !(Number(match[1]) === 24 || (Number(match[1]) === 22 && Number(match[2]) >= 19))) {
        throw new Error("Custom Pi runtime requires Node 22.19+ (22.x) or 24.x. Remove ZPET_PI_NODE to use the bundled runtime.");
      }
    }
    resolvedEnv.ZPET_AI_BACKEND = "pi";
    resolvedEnv.ZPET_PI_NODE = node || "";
    console.log("[dev:pet] AI: Pi desktop assistant; file, terminal, and web tools follow the active pet's permissions.");
    if (piFileTools) console.log("[dev:pet] --pi-file-tools is a compatibility flag; assistant tools are enabled automatically for supported requests.");
    if (piPetFeedback) console.log("[dev:pet] Pet feedback: one allowlisted suggestion per turn.");
  }
  const resolvedLines = Object.entries(resolvedEnv);
  if (resolvedLines.length === 0) {
    console.log("[dev:pet] 环境变量: <无>");
  } else {
    for (const [key, value] of resolvedLines) {
      console.log(`[dev:pet] 环境变量: ${key}=${value}`);
    }
  }

  if (dryRun) {
    console.log("[dev:pet] dry-run 结束，不启动实例。");
    return;
  }

  if (await isDevServerPortOpen()) {
    console.error(
      `[dev:pet] 端口 ${DEV_SERVER_PORT} 已被占用：已有 dev 实例在运行（另一分支或残留进程）。` +
        " 先停止或清理该实例（taskkill z-pet.exe / 清理监听 1420 的进程）再启动。",
    );
    process.exitCode = 1;
    return;
  }

  const child = spawn("npm", ["run", "tauri", "dev"], {
    env: { ...process.env, ...resolvedEnv },
    stdio: "inherit",
    shell: true,
  });
  child.on("close", (code) => {
    process.exitCode = code ?? 0;
  });
}

await main();
