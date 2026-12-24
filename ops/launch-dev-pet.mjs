#!/usr/bin/env node
// 显式选择桌宠渲染模式的开发启动器。普通入口保持 1420 + 生产 identifier；
// Agent / QA 入口通过 --isolated 使用独立 identifier、AppLocalData 和空闲端口。
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applicationSupportDataDir } from "./profile-paths.mjs";
import { prepareDevResources } from "./prepare-dev-resources.mjs";
import net from "node:net";

const DEFAULT_DEV_SERVER_PORT = 1420;
const ISOLATED_DEV_SERVER_START = 1421;
const SUPPORTS_PI = (process.platform === "darwin" && process.arch === "arm64")
  || (process.platform === "win32" && process.arch === "x64");

const MODES = {
  webview: {
    env: { VITE_ZPET_NATIVE_SURFACE_SPIKE: "" },
    label: "WebView 渲染（小窗）",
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
    isolated: argv.includes("--isolated"),
    persist: argv.includes("--persist"),
    singleDisplayOverlay: argv.includes("--single-display-overlay"),
    smallWindow: argv.includes("--small-window"),
    nshPetHost: argv.includes("--nsh-pet-host"),
    openChat: argv.includes("--open-chat"),
    piFileTools: argv.includes("--pi-file-tools"),
    piPetFeedback: argv.includes("--pi-pet-feedback"),
  };
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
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

async function findIsolatedPort() {
  const configured = Number(process.env.ZPET_DEV_PORT);
  if (Number.isInteger(configured) && configured >= 1 && configured <= 65535) {
    if (await isPortOpen(configured)) throw new Error(`ZPET_DEV_PORT ${configured} is already in use.`);
    return configured;
  }
  for (let port = ISOLATED_DEV_SERVER_START; port < ISOLATED_DEV_SERVER_START + 32; port += 1) {
    if (!(await isPortOpen(port))) return port;
  }
  return new Promise((resolvePort, rejectPort) => {
    const server = net.createServer();
    server.once("error", rejectPort);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const address = server.address();
      const port = address && typeof address === "object" ? address.port : undefined;
      server.close((error) => error ? rejectPort(error) : resolvePort(port));
    });
  });
}

export function isolatedIdentifier(profile = process.env.ZPET_DEV_PROFILE || "agent", cwd = process.cwd(), { nshPetHost = false } = {}) {
  const normalized = String(profile).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "agent";
  const rootHash = createHash("sha256").update(resolve(cwd)).digest("hex").slice(0, 10);
  return nshPetHost
    ? `com.qzq.zpet.nsh.${normalized}.${rootHash}`
    : `com.qzq.zpet.${normalized}.${rootHash}`;
}

export function createIsolatedTauriConfig(port, { profile, cwd = process.cwd(), nshPetHost = false } = {}) {
  return {
    identifier: isolatedIdentifier(profile, cwd, { nshPetHost }),
    productName: nshPetHost ? "z-pet NSH Trial" : "z-pet Dev",
    build: {
      beforeDevCommand: `npm run dev -- --port ${port}`,
      devUrl: `http://127.0.0.1:${port}`,
    },
  };
}

const isEnabled = (value) => value === "1" || value === "true";

// ZP-2026-0181：--isolated 同时隔离用户 profile 根（共享工作区与 canonical user data），
// 默认落在该隔离 identifier 自己的 application support 目录下，与 identifier 同生命周期；
// 显式 ZPET_PROFILE_HOME 优先。凭据按 ZP-2026-0181 的验收条默认完全隔离：隔离入口使用
// 隔离 profile 自己的 credentials.json，与日常 profile、安装版互不相通，隔离实例里改 AI
// 设置也不会写回日常凭据。需要沿用日常凭据做人工联调时显式设
// ZPET_DEV_SHARED_CREDENTIALS=1；显式 ZPET_CREDENTIALS_FILE 始终优先。
export function isolatedProfileEnv({ identifier = isolatedIdentifier(), env = process.env, platform = process.platform, home = homedir() } = {}) {
  // 与壳层的 identifier 隔离规则同一位置（`src-tauri/src/profile.rs`）；这里显式导出，
  // 让 dry-run 展示的路径就是实例实际使用的路径。
  const support = applicationSupportDataDir(identifier, { ...env, HOME: home, USERPROFILE: home }, platform);
  const profileHome = env.ZPET_PROFILE_HOME?.trim()
    ? env.ZPET_PROFILE_HOME
    : join(support, "profile");
  // 隔离已是默认；ZPET_DEV_ISOLATED_CREDENTIALS 只是再次声明，并且压过共享开关。
  const shared = isEnabled(env.ZPET_DEV_SHARED_CREDENTIALS) && !isEnabled(env.ZPET_DEV_ISOLATED_CREDENTIALS);
  const credentialsFile = env.ZPET_CREDENTIALS_FILE?.trim()
    ? env.ZPET_CREDENTIALS_FILE
    : shared
      ? join(home, ".zpet", "credentials.json")
      : join(profileHome, "credentials.json");
  return { ZPET_PROFILE_HOME: profileHome, ZPET_CREDENTIALS_FILE: credentialsFile };
}

export function createTauriDevInvocation(configPath, features = []) {
  const args = [resolve("node_modules/@tauri-apps/cli/tauri.js"), "dev"];
  if (configPath) args.push("--config", configPath);
  if (features.length > 0) args.push("--features", ...features);
  return {
    command: process.execPath,
    args,
    shell: false,
  };
}

function printUsage() {
  const names = Object.keys(MODES).join(" | ");
  console.error(`用法: node ops/launch-dev-pet.mjs [--mode <${names}>] [--isolated] [--small-window | --single-display-overlay] [--dry-run]`);
}

async function main() {
  const { mode, dryRun, isolated, persist, singleDisplayOverlay, smallWindow, nshPetHost, openChat, piFileTools, piPetFeedback } = parseArgs(process.argv.slice(2));
  if (nshPetHost && (!isolated || process.platform !== "darwin" || process.arch !== "arm64")) {
    throw new Error("--nsh-pet-host requires an isolated macOS Apple Silicon instance.");
  }
  if (singleDisplayOverlay && smallWindow) {
    throw new Error("--small-window cannot be combined with --single-display-overlay.");
  }
  if (singleDisplayOverlay || smallWindow) {
    const option = singleDisplayOverlay ? "--single-display-overlay" : "--small-window";
    if (nshPetHost) throw new Error(`--nsh-pet-host cannot be combined with ${option}.`);
    if (mode !== "webview") throw new Error(`${option} is supported only in webview mode.`);
  }
  if (piFileTools && !SUPPORTS_PI) {
    throw new Error("The legacy --pi-file-tools option requires Pi on macOS Apple Silicon or Windows x64.");
  }
  if (piPetFeedback && !SUPPORTS_PI) {
    throw new Error("Pet feedback requires Pi on macOS Apple Silicon or Windows x64.");
  }
  const definition = MODES[mode];
  if (!definition) {
    console.error(`未知渲染模式: ${mode}`);
    printUsage();
    process.exitCode = 1;
    return;
  }

  if (!SUPPORTS_PI) throw new Error("Pi supports macOS Apple Silicon and Windows x64.");
  const overlay = mode === "webview" && !nshPetHost && !smallWindow;
  const launchLabel = nshPetHost
    ? "Tauri + NSH 原生桌宠（隔离实验）"
    : overlay
      ? "WebView 渲染（单屏工作区覆盖层）"
      : definition.label;
  console.log(`[dev:pet] 模式: ${mode}${overlay ? " + single-display-overlay" : ""}${nshPetHost ? " + nsh-pet-host" : ""} — ${launchLabel}`);
  const allowOverlayFixtures = isolated && overlay;
  const resolvedEnv = {
    ...definition.env,
    // 默认入口清除继承值，走与安装版相同的宿主选择。旧别名仍显式指定覆盖层。
    ZPET_PET_WINDOW_MODE: overlay ? (singleDisplayOverlay ? "single-display-overlay" : "") : "small-window",
    VITE_ZPET_OVERLAY_IDLE_AB: allowOverlayFixtures ? process.env.VITE_ZPET_OVERLAY_IDLE_AB ?? "" : "",
    VITE_ZPET_OVERLAY_LEASE_FREEZE_MS: allowOverlayFixtures ? process.env.VITE_ZPET_OVERLAY_LEASE_FREEZE_MS ?? "" : "",
    ...(persist && mode.startsWith("dcomp") ? { VITE_ZPET_DCOMP_PERSIST: "1" } : {}),
    ZPET_PI_NODE: "",
    ZPET_PI_FILE_TOOLS: piFileTools ? "1" : "",
    ZPET_PI_PET_FEEDBACK: piPetFeedback ? "1" : "",
    ZPET_DEV_OPEN_CHAT: openChat ? "1" : "",
    ZPET_NSH_PET_HOST: nshPetHost ? "1" : "",
    ZPET_NSH_OVERLAY: nshPetHost ? "1" : "",
  };
  if (isolated) Object.assign(resolvedEnv, isolatedProfileEnv());
  // ZP-2026-0129 default switch: Pi is the default and only AI executor, so
  // the --ai-backend flag is gone. A custom node override still gets checked.
  {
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
      resolvedEnv.ZPET_PI_NODE = node;
    }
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
  if (isolated) {
    console.log(`[dev:pet] 隔离 profile=${process.env.ZPET_DEV_PROFILE || "agent"} identifier=${isolatedIdentifier(undefined, process.cwd(), { nshPetHost })}（启动时选择空闲端口）`);
  }
  if (mode === "webview" && !nshPetHost) {
    const script = isolated ? "dev:pet:agent" : "dev:pet";
    console.log(`[dev:pet] 覆盖层启动命令: npm run ${script}`);
    console.log(`[dev:pet] 小窗回退命令: npm run ${script}:small（先退出当前实例）`);
  }
  if (nshPetHost) {
    console.log("[dev:pet] 实验启动命令: npm run dev:pet:agent:nsh");
    console.log("[dev:pet] WebView 小窗回退命令: npm run dev:pet:agent:small");
  }

  if (dryRun) {
    console.log("[dev:pet] dry-run 结束，不启动实例。");
    return;
  }

  if (!isolated && await isPortOpen(DEFAULT_DEV_SERVER_PORT)) {
    console.error(
      `[dev:pet] 端口 ${DEFAULT_DEV_SERVER_PORT} 已被占用：已有 dev 实例在运行（另一分支或残留进程）。` +
        " 先停止或清理该实例（taskkill z-pet.exe / 清理监听 1420 的进程）再启动；需要与日常版并行请使用 npm run dev:pet:agent。",
    );
    process.exitCode = 1;
    return;
  }

  try {
    prepareDevResources();
  } catch (error) {
    console.error(`[dev:pet] 开发资源准备失败: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
    return;
  }

  let configPath;
  let configDir;
  if (isolated) {
    const port = await findIsolatedPort();
    configDir = mkdtempSync(`${tmpdir()}/z-pet-dev-`);
    configPath = `${configDir}/tauri.conf.json`;
    writeFileSync(configPath, `${JSON.stringify(createIsolatedTauriConfig(port, { nshPetHost }), null, 2)}\n`, "utf8");
    console.log(`[dev:pet] 隔离 profile=${process.env.ZPET_DEV_PROFILE || "agent"} identifier=${isolatedIdentifier(undefined, process.cwd(), { nshPetHost })} port=${port}`);
    // Invoke the local CLI through Node so a Windows checkout path containing
    // spaces is passed as one argument to --config.
  }

  const cleanup = () => {
    if (configDir && existsSync(configDir)) rmSync(configDir, { recursive: true, force: true });
  };
  // Invoke the local CLI directly so signals reach the Tauri/Cargo process
  // tree without an npm shell wrapper that can leave orphaned debug binaries.
  const invocation = createTauriDevInvocation(configPath, nshPetHost ? ["nsh-pet-host"] : []);
  const child = spawn(invocation.command, invocation.args, {
    env: {
      ...process.env,
      ...resolvedEnv,
      ...(nshPetHost ? { RUSTUP_TOOLCHAIN: "1.97.0" } : {}),
    },
    stdio: "inherit",
    shell: invocation.shell,
  });
  child.on("close", (code) => {
    cleanup();
    process.exitCode = code ?? 0;
  });
  child.on("error", cleanup);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
