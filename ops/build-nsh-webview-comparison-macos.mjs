#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const options = new Set(process.argv.slice(2));
const unknown = [...options].filter((option) => !["--dry-run", "--arm", "a", "b", "--app-only"].includes(option));
const armIndex = process.argv.indexOf("--arm");
const arm = armIndex < 0 ? "both" : process.argv[armIndex + 1];
if (unknown.length || !["both", "a", "b"].includes(arm)) {
  throw new Error("Usage: node ops/build-nsh-webview-comparison-macos.mjs [--arm a|b] [--dry-run] [--app-only]");
}
if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("The isolated macOS comparison builds require Apple Silicon.");
}

const cases = [
  {
    key: "a",
    name: "Z-Pet WebView Small Trial",
    identifier: "com.qzq.zpet.idle-breathing-experiment",
    explanation: "current small window, WAAPI default",
  },
  {
    key: "b",
    name: "Z-Pet WebView Overlay Trial",
    identifier: "com.qzq.zpet.zp0213.webview",
    explanation: "single-display 320 x 440 WebView overlay",
  },
].filter((item) => arm === "both" || item.key === arm);

// The DMG step drives Finder through AppleScript, which needs a GUI session
// with Automation permission. Sampling only reads the .app bundles.
const bundles = options.has("--app-only") ? "app" : "app,dmg";
const commonTemp = mkdtempSync(join(tmpdir(), "z-pet-webview-builds-"));
function makeConfig(item) {
  const configPath = join(commonTemp, `${item.key}.tauri.conf.json`);
  writeFileSync(configPath, `${JSON.stringify({
    identifier: item.identifier,
    productName: item.name,
    bundle: {
      createUpdaterArtifacts: false,
      macOS: { minimumSystemVersion: "14.0" },
    },
  }, null, 2)}\n`);
  return configPath;
}

function build(item) {
  return new Promise((resolveBuild, rejectBuild) => {
    const configPath = makeConfig(item);
    const args = [
      join(root, "node_modules/@tauri-apps/cli/tauri.js"),
      "build",
      "--features",
      "idle-breathing-experiment",
      "--bundles",
      bundles,
      "--config",
      configPath,
    ];
    console.log(`[webview-build:${item.key}] identifier=${item.identifier} bundles=${bundles} ${item.explanation}`);
    if (options.has("--dry-run")) {
      console.log(`[webview-build:${item.key}] ${process.execPath} ${args.join(" ")}`);
      resolveBuild();
      return;
    }
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, MACOSX_DEPLOYMENT_TARGET: "14.0", RUSTUP_TOOLCHAIN: "1.97.0" },
      stdio: "inherit",
      shell: false,
    });
    child.once("error", rejectBuild);
    child.once("close", (code) => {
      if (code !== 0) rejectBuild(new Error(`Tauri build for arm ${item.key} exited with status ${code}`));
      else {
        console.log(`[webview-build:${item.key}] ready at src-tauri/target/release/bundle/macos/${item.name}.app`);
        resolveBuild();
      }
    });
  });
}

try {
  for (const item of cases) await build(item);
  if (options.has("--dry-run")) console.log("[webview-build] dry-run complete");
} finally {
  rmSync(commonTemp, { recursive: true, force: true });
}
