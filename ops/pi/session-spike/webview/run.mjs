import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const sourceDir = fileURLToPath(new URL(".", import.meta.url));
const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const worker = fileURLToPath(new URL("../worker.mjs", import.meta.url));
if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("This WebView probe requires macOS on Apple Silicon");
}
const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 1 && args[0] === "--crash"), "Expected no arguments or --crash");
const crash = args[0] === "--crash";

async function runCrash(appPath, appArgs, profile) {
  const app = spawn(appPath, appArgs, { detached: true, stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(app, "close");
  let checkpoint;
  let counterPath;
  let before;
  let workerProcessGroup;
  try {
    for await (const line of createInterface({ input: app.stdout })) {
      checkpoint = JSON.parse(line);
      assert.equal(checkpoint.hostPid, app.pid);
      assert.equal(checkpoint.timeline.at(-1).type, "crash-checkpoint");
      assert.equal(checkpoint.sessionId, "webview");
      const { toolCallId } = checkpoint.timeline.find(({ type }) => type === "host-approved");
      counterPath = join(profile, "data", "conversations", "pi-session-spike", "webview.counter");
      before = readFileSync(counterPath, "utf8");
      assert.equal(before, `${toolCallId}\n`);
      workerProcessGroup = Number(execFileSync("ps", ["-o", "pgid=", "-p", String(checkpoint.pid)], { encoding: "utf8" }));
      assert.equal(workerProcessGroup, app.pid);
      process.kill(-app.pid, "SIGKILL");
      break;
    }
    assert.deepEqual(await closed, [null, "SIGKILL"]);
    assert(checkpoint, "App exited without a crash checkpoint");
  } finally {
    if (app.pid && app.exitCode === null && app.signalCode === null) {
      try {
        process.kill(-app.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    await closed;
  }

  const probeHome = join(profile, "home");
  const reopen = spawnSync(process.execPath, [worker], {
    cwd: profile,
    env: { HOME: probeHome, USERPROFILE: probeHome, TMPDIR: tmpdir(), ZPET_PROFILE_HOME: profile },
    input: `${JSON.stringify({ type: "inspect", sessionId: checkpoint.sessionId })}\n`,
    encoding: "utf8",
    timeout: 20_000,
  });
  if (reopen.error) throw reopen.error;
  assert.equal(reopen.status, 0, reopen.stderr);
  const frames = reopen.stdout.trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(frames.map(({ type }) => type), ["ready", "inspected"]);
  const [, inspected] = frames;
  assert.notEqual(inspected.pid, checkpoint.pid);
  assert.equal(inspected.sessionId, checkpoint.sessionId);
  assert.equal(inspected.piSessionId, checkpoint.piSessionId);
  assert(inspected.entries.some(({ role, toolCallId }) => role === "toolResult" && toolCallId === before.trim()));
  const fragment = checkpoint.timeline.at(-1).body;
  assert(inspected.entries.every(({ text }) => !text?.includes(fragment)));
  assert.equal(readFileSync(counterPath, "utf8"), before);
  const receipt = JSON.stringify({
    ...checkpoint,
    termination: { signal: "SIGKILL", workerProcessGroup },
    recovered: { ...inspected, events: frames.map(({ type }) => type) },
    counterBefore: 1,
    counterAfter: 1,
  });
  console.log(receipt.replaceAll(realpathSync(profile), "<profile>").replaceAll(profile, "<profile>"));
}

const sandbox = mkdtempSync(join(tmpdir(), "zpet-pi-session-webview-"));
try {
  const crate = join(sandbox, "crate");
  const profile = join(sandbox, "profile");
  mkdirSync(crate);
  for (const name of ["Cargo.toml", "build.rs", "tauri.conf.json", "capabilities", "frontend", "src"]) {
    cpSync(join(sourceDir, name), join(crate, name), { recursive: true });
  }
  mkdirSync(profile);
  mkdirSync(join(crate, "icons"));
  copyFileSync(join(repo, "src-tauri/icons/icon.png"), join(crate, "icons/icon.png"));
  // Reuse the app's pinned transitive Tauri versions and prune the lock in the temporary crate.
  copyFileSync(join(repo, "src-tauri/Cargo.lock"), join(crate, "Cargo.lock"));
  const target = join(repo, "src-tauri/target");
  const build = spawnSync("cargo", [
    "build", "--quiet", "--manifest-path", join(crate, "Cargo.toml"), "--target-dir", target,
  ], { stdio: "inherit" });
  if (build.error) throw build.error;
  assert.equal(build.status, 0, "Probe host build failed");
  const app = join(target, "debug/zpet-pi-session-spike");
  const appArgs = [process.execPath, worker, profile, tmpdir(), crash ? "crash" : "reconnect"];
  if (crash) {
    await runCrash(app, appArgs, profile);
  } else {
    const result = spawnSync(app, appArgs, { stdio: "inherit" });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}
