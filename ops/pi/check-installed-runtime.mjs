import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const nodes = [];
let app;
let unsupportedNode;
for (let index = 0; index < args.length; index += 2) {
  const value = args[index + 1];
  if (!value || !path.isAbsolute(value)) throw new Error("All paths must be absolute");
  if (args[index] === "--app") app = value;
  else if (args[index] === "--node") nodes.push(value);
  else if (args[index] === "--unsupported-node") unsupportedNode = value;
  else throw new Error("Unknown option");
}
if (process.platform !== "darwin" || !app || !nodes.length) {
  throw new Error("Usage on macOS: node ops/pi/check-installed-runtime.mjs --app APP --node NODE [--node NODE] [--unsupported-node NODE]");
}

const directory = mkdtempSync(path.join(tmpdir(), "zpet-pi-installed-"));
const copy = path.join(directory, "z-pet.app");
const home = path.join(directory, "home");
const records = [];
try {
  cpSync(app, copy, { recursive: true });
  mkdirSync(path.join(home, ".zpet"), { recursive: true, mode: 0o700 });
  const resources = path.join(copy, "Contents/Resources/pi");
  const manifest = JSON.parse(readFileSync(path.join(resources, "runtime-manifest.json"), "utf8"));
  for (const [filename, expected] of Object.entries(manifest.files)) {
    assert(!path.isAbsolute(filename) && !filename.split("/").includes(".."));
    const bytes = readFileSync(path.join(resources, filename));
    assert.equal(bytes.length, expected.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected.sha256);
  }
  function check(label, node, expected = null) {
    const started = performance.now();
    const result = spawnSync(path.join(copy, "Contents/MacOS/z-pet"), ["--check-pi-runtime"], {
      cwd: directory, encoding: "utf8", timeout: 7000, maxBuffer: 4096,
      env: { HOME: home, PATH: "/usr/bin:/bin", ...(node ? { ZPET_PI_NODE: node } : {}) },
    });
    assert.equal(result.error, undefined, label);
    assert.equal(result.status, expected ? 1 : 0, `${label}: ${result.stdout}`);
    const value = JSON.parse(result.stdout);
    assert.deepEqual(value, { backend: "pi", sdkVersion: "0.85.1", ok: !expected, errorKind: expected });
    assert.equal(result.stderr, "", label);
    records.push({ check: label, ok: true, elapsedMs: Math.round(performance.now() - started) });
  }
  for (const node of nodes) {
    const version = spawnSync(node, ["--version"], { encoding: "utf8", env: {}, timeout: 3000 }).stdout.trim();
    check(`runtime-${version}`, node);
  }
  check("invalid-node-path", path.join(directory, "missing-node"), "pi-node-invalid");
  if (unsupportedNode) check("unsupported-node-version", unsupportedNode, "pi-node-version");
  const config = path.join(home, ".zpet/pi-runtime.json");
  writeFileSync(config, JSON.stringify({ backend: "pi", nodePath: nodes[0] }));
  check("finder-config-without-shell-path", undefined);
  writeFileSync(config, "invalid JSON");
  check("invalid-config", nodes[0], "pi-config-invalid");
  rmSync(config);
  writeFileSync(path.join(resources, "worker.mjs"), "corrupt");
  check("damaged-bundle", nodes[0], "pi-runtime-invalid");
  rmSync(resources, { recursive: true });
  check("missing-bundle-no-checkout-fallback", nodes[0], "pi-runtime-invalid");
  console.log(JSON.stringify({ platform: process.platform, packages: manifest.packages.length, checks: records }, null, 2));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
