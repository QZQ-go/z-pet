import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const args = process.argv.slice(2);
assert(process.platform === "win32" && args.length === 2 && args[0] === "--bundle-dir" && path.isAbsolute(args[1]),
  "Usage: node ops/pi/check-installed-runtime-windows.mjs --bundle-dir ABSOLUTE_DIR (Windows CI identity only)");
const bundleDir = args[1];
const ciConfig = JSON.parse(readFileSync(new URL("./tauri.windows-ci.conf.json", import.meta.url), "utf8"));
const helper = fileURLToPath(new URL("./inspect-installed-windows.ps1", import.meta.url));
const setups = readdirSync(bundleDir).filter(name => name.startsWith(`${ciConfig.productName}_`) && name.endsWith("-setup.exe"));
assert.equal(setups.length, 1, "Build exactly one z-pet-ci NSIS installer with ops/pi/tauri.windows-ci.conf.json first");

// Async child handling lets exit/error events settle while polling.
function run(file, parameters, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, parameters, { windowsHide: true, ...options });
    let stdout = "", stderr = "";
    child.stdout?.on("data", bytes => { stdout += bytes; });
    child.stderr?.on("data", bytes => { stderr += bytes; });
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code !== 0) reject(new Error(`${path.basename(file)} failed (${code ?? signal}): ${stdout}\n${stderr}`));
      else resolve(stdout.trim());
    });
  });
}
async function inspect(action) {
  const output = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", helper,
    "-Action", action, "-InstallDirectory", installDir, "-WebviewDirectory", webviewDir], { timeout: 15000 });
  return output ? JSON.parse(output) : null;
}
async function waitFor(label, predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const sandbox = mkdtempSync(path.join(tmpdir(), "zpet-nsis-"));
// NSIS requires /D= last and unquoted, including when it contains spaces.
const installDir = path.join(sandbox, "installed app");
const webviewDir = path.join(sandbox, "webview2");
const temporary = path.join(sandbox, "temp");
// Windows resolves the known Local/Roaming AppData folders as
// %USERPROFILE%\AppData\... from the process environment and fails when those
// directories are missing. The sandboxed USERPROFILE below needs them, or the
// app cannot resolve its data dir and never shows a window.
const sandboxProfileFolders = ["Local", "Roaming"]
  .map((name) => path.join(sandbox, "AppData", name));
for (const directory of [temporary, webviewDir, ...sandboxProfileFolders]) {
  mkdirSync(directory, { recursive: true });
}
const instanceEnv = {
  SystemRoot: process.env.SystemRoot, windir: process.env.windir,
  PATHEXT: process.env.PATHEXT,
  PATH: `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}`,
  TEMP: temporary, TMP: temporary,
  // Pi config uses USERPROFILE. Tauri uses Windows Known Folders, which ignore
  // APPDATA overrides: isolate those with the CI bundle identifier instead.
  USERPROFILE: sandbox,
  WEBVIEW2_USER_DATA_FOLDER: webviewDir,
};
const records = [];
let profile;
let ownsProfile = false;
let installed = false;
let manifest;
function record(check) {
  records.push({ check, ok: true });
  console.error(`[windows-installed] ${check}: passed`);
}
async function stopOwnedProcesses() {
  await inspect("Stop");
  await waitFor("this check's app, worker and WebView processes to exit", async () => (await inspect("Inspect")).ownedCount === 0);
}
async function uninstall() {
  const uninstaller = path.join(installDir, "uninstall.exe");
  assert(existsSync(uninstaller), "NSIS must install uninstall.exe");
  // _?= suppresses NSIS's asynchronous self-copy. Running our copy lets the
  // real uninstaller finish synchronously and delete its installed executable.
  const copy = path.join(sandbox, "uninstall-ci.exe");
  copyFileSync(uninstaller, copy);
  await run(copy, ["/S", `_?=${installDir}`], { cwd: sandbox, windowsVerbatimArguments: true, timeout: 120000 });
  assert(!existsSync(path.join(installDir, `${ciConfig.mainBinaryName}.exe`)), "uninstall left the application behind");
  assert(!existsSync(path.join(installDir, "zpet-node.exe")), "uninstall left the private Node behind");
  assert(!existsSync(path.join(installDir, "pi")), "uninstall left bundled resources behind");
  assert(!existsSync(installDir), "uninstall left the installation directory behind");
  assert.equal((await inspect("Profile")).installed, false, "uninstall left its registry entry behind");
  await inspect("CleanRegistry");
  installed = false;
}

try {
  profile = await inspect("Profile");
  assert.equal(profile.registered, false, "An existing CI installation must be cleaned up before this check");
  assert(profile.directories.every(directory => !existsSync(directory)), "Existing CI app data must be cleaned up before this check");
  ownsProfile = true;
  installed = true; // Also attempt uninstall after a partial installer failure.
  await run(path.join(bundleDir, setups[0]), ["/S", "/NS", `/D=${installDir}`], {
    windowsVerbatimArguments: true, timeout: 240000,
  });
  const exe = path.join(installDir, `${ciConfig.mainBinaryName}.exe`);
  assert(existsSync(exe), "NSIS did not install the application at /D=");
  record("nsis-silent-install-with-spaces");

  const resources = path.join(installDir, "pi");
  manifest = JSON.parse(readFileSync(path.join(resources, "runtime-manifest.json"), "utf8"));
  assert.equal(manifest.node.bundled, true);
  const bundledNode = path.join(installDir, "zpet-node.exe");
  assert.equal(await run(bundledNode, ["--version"], { env: instanceEnv, timeout: 5000 }), `v${manifest.node.version}`);
  for (const [filename, expected] of Object.entries(manifest.files)) {
    assert(!path.isAbsolute(filename) && !filename.split(/[\\/]/).includes(".."));
    const bytes = readFileSync(path.join(resources, filename));
    assert.equal(bytes.length, expected.bytes, filename);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected.sha256, filename);
  }
  record("installed-runtime-manifest-and-private-node");
  async function checkRuntime() {
    const output = await run(exe, ["--check-pi-runtime"], { cwd: sandbox, env: instanceEnv, timeout: 30000 });
    assert.deepEqual(JSON.parse(output), { ok: true, backend: "pi", sdkVersion: manifest.sdkVersion, errorKind: null });
  }
  await checkRuntime();
  record("check-pi-runtime-without-system-node");

  function launch() {
    const child = spawn(exe, [], { cwd: sandbox, stdio: "ignore", windowsHide: true, env: instanceEnv });
    child.once("error", error => { child.launchError = error; });
    return child;
  }
  const first = launch();
  await waitFor("first pet window to be visible", async () => {
    if (first.launchError) throw first.launchError;
    assert.equal(first.exitCode, null, "first instance exited during startup");
    const state = await inspect("Inspect");
    return state.pids.length === 1 && state.pids[0] === first.pid && state.windows.some(window => window.visible);
  }, 60000);
  await inspect("Hide");
  await waitFor("pet to become hidden", async () => {
    const hidden = await inspect("Inspect");
    return hidden.windows.length > 0 && hidden.windows.every(window => !window.visible);
  });
  await run(exe, [], { cwd: sandbox, env: instanceEnv, timeout: 15000 });
  await waitFor("second launch to restore the original pet", async () => {
    const state = await inspect("Inspect");
    assert.deepEqual(state.pids, [first.pid], "a second app process survived");
    return state.windows.some(window => window.visible);
  });
  record("second-launch-exits-and-restores-hidden-pet");
  await checkRuntime();
  record("runtime-self-check-while-app-is-running");

  await stopOwnedProcesses();
  const burst = Array.from({ length: 4 }, launch);
  await waitFor("concurrent cold launches to settle to one visible pet", async () => {
    for (const child of burst) if (child.launchError) throw child.launchError;
    const state = await inspect("Inspect");
    return state.pids.length === 1 && burst.filter(child => child.exitCode === 0).length === burst.length - 1 &&
      state.windows.some(window => window.visible);
  }, 60000);
  record("concurrent-cold-launch-single-instance");
  await stopOwnedProcesses();
  await uninstall();
  record("nsis-silent-uninstall");
} finally {
  let cleanupComplete = false;
  try {
    await stopOwnedProcesses();
    if (installed) await uninstall();
    cleanupComplete = true;
  } finally {
    if (!cleanupComplete) {
      console.error(`Cleanup failed; preserving installation and uninstaller for recovery: ${sandbox}`);
    } else {
      if (ownsProfile) {
        for (const directory of new Set(profile.directories)) {
          assert.equal(path.basename(directory), ciConfig.identifier);
          rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
        }
      }
      assert(path.basename(sandbox).startsWith("zpet-nsis-") && path.dirname(sandbox) === path.resolve(tmpdir()));
      rmSync(sandbox, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    }
  }
}
console.log(JSON.stringify({ platform: process.platform, nodeVersion: manifest.node.version, packages: manifest.packages.length, checks: records }, null, 2));
