#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applicationSupportDataDir } from "./profile-paths.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const flags = new Set(process.argv.slice(2));
const unknown = [...flags].filter((flag) => !["--dry-run", "--launch", "--app-only"].includes(flag));
// The DMG step drives Finder through AppleScript, which needs a GUI session
// with Automation permission. Sampling only reads the .app bundle.
const bundles = flags.has("--app-only") ? "app" : "app,dmg";
if (unknown.length) throw new Error(`Unknown option ${unknown[0]}`);
if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("The isolated NSH release build requires macOS Apple Silicon.");
}

const hash = createHash("sha256").update(root).digest("hex").slice(0, 10);
const identifier = `com.qzq.zpet.nsh.release.${hash}`;
const isolatedSupport = applicationSupportDataDir(identifier, process.env, "darwin");
const profileHome = process.env.ZPET_PROFILE_HOME?.trim() || join(isolatedSupport, "profile");
const credentialsFile = process.env.ZPET_CREDENTIALS_FILE?.trim() || join(profileHome, "credentials.json");
const tempDir = mkdtempSync(join(tmpdir(), "z-pet-nsh-build-"));
const configPath = join(tempDir, "tauri.nsh.conf.json");
const config = {
  identifier,
  productName: "z-pet NSH Trial",
  bundle: {
    createUpdaterArtifacts: false,
    macOS: { minimumSystemVersion: "14.0" },
    resources: {
      "../tools/nsh-pet-spike/assets/xiaoz-idle.webp": "nsh/assets/@nsh-pet-spike/xiaoz-idle.webp",
      "../tools/nsh-pet-spike/assets/xiaoz-feedback-head-pat.webp": "nsh/assets/@nsh-pet-spike/xiaoz-feedback-head-pat.webp",
      "../tools/nsh-pet-spike/assets/xiaoz-working.webp": "nsh/assets/@nsh-pet-spike/xiaoz-working.webp",
    },
  },
};
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
const args = [
  join(root, "node_modules/@tauri-apps/cli/tauri.js"),
  "build",
  "--features",
  "nsh-pet-host",
  "--bundles",
  bundles,
  "--config",
  configPath,
];
console.log(`[nsh-build] isolated identifier=${identifier}`);
console.log(`[nsh-build] macOS minimum=14.0, feature=nsh-pet-host, resources=3, bundles=${bundles}`);
console.log(`[nsh-build] shared-profile rollback: ZPET_PROFILE_HOME="${profileHome}" ZPET_CREDENTIALS_FILE="${credentialsFile}" npm run dev:pet:agent`);
if (flags.has("--dry-run")) {
console.log(`[nsh-build] command: ${process.execPath} ${args.join(" ")}`);
  rmSync(tempDir, { recursive: true, force: true });
  process.exit(0);
}

const child = spawn(process.execPath, args, {
  cwd: root,
  env: {
    ...process.env,
    MACOSX_DEPLOYMENT_TARGET: "14.0",
    RUSTUP_TOOLCHAIN: "1.97.0",
    ZPET_NSH_PET_HOST: "1",
    ZPET_NSH_OVERLAY: "1",
  },
  stdio: "inherit",
  shell: false,
});
child.on("error", (error) => {
  rmSync(tempDir, { recursive: true, force: true });
  throw error;
});
child.on("close", (code) => {
  rmSync(tempDir, { recursive: true, force: true });
  if (code !== 0) {
    process.exitCode = code ?? 1;
    return;
  }
  const appPath = join(root, "src-tauri/target/release/bundle/macos/z-pet NSH Trial.app");
  console.log(`[nsh-build] built ${appPath}`);
console.log(`[nsh-build] launch with ZPET_PROFILE_HOME="${profileHome}" ZPET_CREDENTIALS_FILE="${credentialsFile}" ZPET_NSH_PET_HOST=1 ZPET_NSH_OVERLAY=1 "${appPath}/Contents/MacOS/z-pet"`);
  if (flags.has("--launch")) {
    const executable = join(appPath, "Contents/MacOS/z-pet");
    const app = spawn(executable, [], {
      cwd: root,
      env: {
        ...process.env,
        ZPET_PROFILE_HOME: profileHome,
        ZPET_CREDENTIALS_FILE: credentialsFile,
        ZPET_NSH_PET_HOST: "1",
        ZPET_NSH_OVERLAY: "1",
      },
      stdio: "inherit",
      shell: false,
    });
    app.on("close", (appCode) => { process.exitCode = appCode ?? 0; });
  }
});
