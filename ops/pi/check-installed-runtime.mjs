import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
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
if (process.platform !== "darwin" || !app) {
  throw new Error("Usage on macOS: node ops/pi/check-installed-runtime.mjs --app APP [--node NODE] [--unsupported-node NODE]");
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
  assert.equal(manifest.sdkVersion, "1.5.2");
  assert.equal(manifest.node.bundled, true);
  assert.equal(manifest.node.executable, "zpet-node");
  const bundledNode = path.join(copy, "Contents/MacOS/zpet-node");
  assert.equal(spawnSync(bundledNode, ["--version"], { encoding: "utf8", env: {}, timeout: 3000 }).stdout?.trim(), `v${manifest.node.version}`);
  for (const [filename, expected] of Object.entries(manifest.files)) {
    assert(!path.isAbsolute(filename) && !filename.split("/").includes(".."));
    const bytes = readFileSync(path.join(resources, filename));
    assert.equal(bytes.length, expected.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected.sha256);
  }
  function check(label, node, expected = null, extraEnv = {}) {
    const started = performance.now();
    const result = spawnSync(path.join(copy, "Contents/MacOS/z-pet"), ["--check-pi-runtime"], {
      cwd: directory, encoding: "utf8", timeout: 7000, maxBuffer: 4096,
      env: { HOME: home, PATH: "/usr/bin:/bin", ...extraEnv, ...(node ? { ZPET_PI_NODE: node } : {}) },
    });
    assert.equal(result.error, undefined, label);
    assert.equal(result.status, expected ? 1 : 0, `${label}: ${result.stdout}`);
    const value = JSON.parse(result.stdout);
    assert.deepEqual(value, { backend: "pi", sdkVersion: "1.5.2", ok: !expected, errorKind: expected });
    assert.equal(result.stderr, "", label);
    records.push({ check: label, ok: true, elapsedMs: Math.round(performance.now() - started) });
  }
  check("bundled-runtime-without-system-node-or-config");
  const poison = path.join(directory, "poison");
  const marker = path.join(directory, "system-node-was-used");
  mkdirSync(poison);
  writeFileSync(path.join(poison, "node"), `#!/bin/sh\n/usr/bin/touch '${marker}'\nexit 91\n`);
  chmodSync(path.join(poison, "node"), 0o755);
  check("ignores-path-node-and-node-options", undefined, null, { PATH: poison, NODE_OPTIONS: "--require /missing-poison-module" });
  assert.equal(existsSync(marker), false);
  // Tauri re-signs sidecars with the app's entitlements, replacing vendor ones.
  // Exercise that path without distribution credentials, including real fetch:
  // a ready handshake alone misses WebAssembly failures in Node's HTTP parser.
  const macConfig = JSON.parse(readFileSync(new URL("../../src-tauri/tauri.macos.conf.json", import.meta.url), "utf8"));
  const entitlements = path.join(directory, "entitlements.plist");
  writeFileSync(entitlements, readFileSync(new URL(`../../src-tauri/${macConfig.bundle.macOS.entitlements}`, import.meta.url)));
  const signing = spawnSync("/usr/bin/codesign", ["--force", "--sign", "-", "--options", "runtime", "--entitlements", entitlements, bundledNode], {
    encoding: "utf8", timeout: 15000, maxBuffer: 4096,
  });
  assert.equal(signing.error, undefined);
  assert.equal(signing.status, 0, signing.stderr);
  check("hardened-private-node-with-app-entitlements");
  const httpStarted = performance.now();
  const httpProbe = spawnSync(bundledNode, ["--input-type=module", "--eval", `
    import { createServer } from 'node:http';
    const server = createServer((_request, response) => response.end('bundled-node-http-ok'));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const response = await fetch('http://127.0.0.1:' + server.address().port, { signal: AbortSignal.timeout(3000) });
      if (await response.text() !== 'bundled-node-http-ok') throw new Error('HTTP response mismatch');
      console.log('ok');
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  `], { cwd: directory, encoding: "utf8", env: {}, timeout: 7000, maxBuffer: 4096 });
  assert.equal(httpProbe.error, undefined);
  assert.equal(httpProbe.status, 0, httpProbe.stderr);
  assert.equal(httpProbe.stdout.trim(), "ok");
  records.push({ check: "hardened-private-node-real-http", ok: true, elapsedMs: Math.round(performance.now() - httpStarted) });
  for (const node of nodes) {
    const version = spawnSync(node, ["--version"], { encoding: "utf8", env: {}, timeout: 3000 }).stdout.trim();
    check(`runtime-${version}`, node);
  }
  check("invalid-node-path", path.join(directory, "missing-node"), "pi-node-invalid");
  if (unsupportedNode) check("unsupported-node-version", unsupportedNode, "pi-node-version");
  const config = path.join(home, ".zpet/pi-runtime.json");
  writeFileSync(config, JSON.stringify({ backend: "pi", nodePath: nodes[0] ?? bundledNode }));
  check("finder-config-without-shell-path", undefined);
  writeFileSync(config, "invalid JSON");
  check("invalid-config", nodes[0], "pi-config-invalid");
  rmSync(config);
  renameSync(bundledNode, `${bundledNode}.saved`);
  check("missing-private-node-no-system-fallback", undefined, "pi-runtime-invalid");
  writeFileSync(bundledNode, "#!/bin/sh\nprintf 'v24.0.0\\n'\n");
  chmodSync(bundledNode, 0o755);
  check("mismatched-private-node-version", undefined, "pi-runtime-invalid");
  writeFileSync(bundledNode, "broken executable");
  check("damaged-private-node", undefined, "pi-runtime-invalid");
  rmSync(bundledNode);
  renameSync(`${bundledNode}.saved`, bundledNode);
  const manifestPath = path.join(resources, "runtime-manifest.json");
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, node: { ...manifest.node, target: "wrong-platform" } }));
  check("wrong-runtime-architecture", undefined, "pi-runtime-invalid");
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, sdkVersion: "0.85.1" }));
  check("old-runtime-sdk-version", undefined, "pi-runtime-invalid");
  writeFileSync(manifestPath, JSON.stringify(manifest));
  writeFileSync(path.join(resources, "worker.mjs"), "corrupt");
  check("damaged-bundle", nodes[0], "pi-runtime-invalid");
  rmSync(resources, { recursive: true });
  check("missing-bundle-no-checkout-fallback", nodes[0], "pi-runtime-invalid");
  console.log(JSON.stringify({ platform: process.platform, nodeVersion: manifest.node.version, packages: manifest.packages.length, checks: records }, null, 2));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
