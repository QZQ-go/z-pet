import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

/**
 * The worker protocol the shipped bundle must speak. Kept in step with
 * `ops/pi/agent.mjs` PROTOCOL_VERSION and `pi_transport.rs`
 * WORKER_PROTOCOL_VERSION; a gate pinned to an older value rejects every
 * current build, and one pinned to a newer value would accept a bundle the
 * client refuses to talk to.
 */
export const BUNDLED_RUNTIME_PROTOCOL_VERSION = 12;

const WORKERS = ["worker.mjs", "model-catalog-worker.mjs", "probe-worker.mjs", "auth-status-worker.mjs"];
const TARGETS = {
  "darwin/arm64": { target: "aarch64-apple-darwin", executable: "zpet-node" },
  "win32/x64": { target: "x86_64-pc-windows-msvc", executable: "zpet-node.exe" },
};
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_RESOURCE_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_RESOURCE_BYTES = 64 * 1024 * 1024;
const SHA256 = /^[a-f0-9]{64}$/;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fail = (code) => { throw new Error(`ai-release-runtime:${code}`); };
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function runRuntimeProcess(file, args, { env, cwd, timeoutMs }) {
  return new Promise((resolve) => {
    execFile(file, args, { env, cwd, timeout: timeoutMs, maxBuffer: 4096, encoding: "utf8", windowsHide: true }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout, stderr });
    });
  });
}

async function fileBytes(file, { root, canonicalRoot, limit, code }) {
  const relative = path.relative(root, file);
  if (relative.startsWith(`..${path.sep}`) || relative === ".." || path.isAbsolute(relative)) fail(code);
  let stat;
  try {
    stat = await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit
      || await realpath(file) !== path.join(canonicalRoot, relative)) fail(code);
    return await readFile(file);
  } catch { fail(code); }
}

async function isolatedEnvironment(env, platform) {
  if (!object(env) || typeof env.HOME !== "string" || !path.isAbsolute(env.HOME)) fail("isolated-home-required");
  if (platform === "win32" && env.USERPROFILE !== env.HOME) fail("isolated-profile-required");
  let home;
  try { home = await realpath(env.HOME); } catch { fail("isolated-home-required"); }
  const realHomes = [homedir(), process.env.HOME, process.env.USERPROFILE].filter(Boolean);
  for (const candidate of realHomes) {
    let resolved;
    try { resolved = await realpath(candidate); } catch { continue; }
    if (resolved === home) fail("real-user-profile-refused");
  }
  try {
    const credentialDirectory = await lstat(path.join(home, ".zpet"));
    if (!credentialDirectory.isDirectory() || credentialDirectory.isSymbolicLink()) fail("runtime-config-not-isolated");
  } catch (error) {
    if (error?.code !== "ENOENT") fail("runtime-config-not-isolated");
  }
  // Do not read config contents (or credentials). An absent isolated config
  // is the only acceptable proof that nodePath cannot bypass the bundled Node.
  try {
    await lstat(path.join(home, ".zpet", "pi-runtime.json"));
    fail("runtime-config-not-isolated");
  } catch (error) {
    if (error?.code !== "ENOENT") fail("runtime-config-not-isolated");
  }
  const sanitized = {};
  for (const [name, value] of Object.entries(env)) {
    const upper = name.toUpperCase();
    if (upper === "ZPET_PI_NODE") {
      if (value !== undefined && String(value).trim()) fail("node-override-refused");
      continue;
    }
    if (upper === "NODE_OPTIONS" || upper === "ZPET_AI_BACKEND") continue;
    if (value !== undefined) sanitized[name] = value;
  }
  return sanitized;
}

/**
 * Prove the exact installed fixture bundle before the release E2E uses it.
 * Does not read credentials, call providers, or search checkout/system paths.
 * The second argument is a process seam for tests; production uses execFile.
 */
export async function inspectAiReleaseRuntime({
  binary, resources, node, env, cwd, platform = process.platform, arch = process.arch,
}, { runProcess = runRuntimeProcess } = {}) {
  const target = TARGETS[`${platform}/${arch}`];
  if (!target) fail("unsupported-platform");
  if (typeof binary !== "string" || !path.isAbsolute(binary)) fail("absolute-binary-required");
  const binaryDirectory = path.dirname(binary);
  let root;
  if (platform === "darwin") {
    const contents = path.dirname(binaryDirectory);
    root = path.dirname(contents);
    if (path.basename(binaryDirectory) !== "MacOS" || path.basename(contents) !== "Contents" || !root.endsWith(".app")) fail("installed-layout-required");
  } else root = binaryDirectory;
  const expectedResources = platform === "darwin" ? path.join(root, "Contents", "Resources", "pi") : path.join(root, "pi");
  const expectedNode = path.join(binaryDirectory, target.executable);
  if ((resources !== undefined && (!path.isAbsolute(resources) || path.resolve(resources) !== expectedResources))
    || (node !== undefined && (!path.isAbsolute(node) || path.resolve(node) !== expectedNode))) fail("installed-layout-required");
  resources = expectedResources;
  node = expectedNode;
  let canonicalRoot;
  try {
    if (!(await lstat(root)).isDirectory() || (await lstat(root)).isSymbolicLink()) fail("installed-layout-required");
    canonicalRoot = await realpath(root);
  } catch { fail("installed-layout-required"); }
  const processEnv = await isolatedEnvironment(env, platform);
  if (cwd !== undefined && !path.isAbsolute(cwd)) fail("absolute-cwd-required");
  const read = (file, limit, code) => fileBytes(file, { root, canonicalRoot, limit, code });
  const manifestBytes = await read(path.join(resources, "runtime-manifest.json"), MAX_MANIFEST_BYTES, "manifest-unavailable");
  let manifest, packageInfo, nodeLock;
  try {
    manifest = JSON.parse(manifestBytes.toString("utf8"));
    packageInfo = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    nodeLock = JSON.parse(await readFile(new URL("./pi/node-runtime.lock.json", import.meta.url), "utf8"));
  } catch { fail("manifest-invalid"); }
  const sdkVersion = packageInfo.devDependencies?.["@earendil-works/pi-ai"];
  if (!object(manifest) || manifest.schemaVersion !== 1 || manifest.protocolVersion !== BUNDLED_RUNTIME_PROTOCOL_VERSION
    || manifest.catalogProtocolVersion !== 7 || manifest.operationProtocolVersion !== 7
    || manifest.entrypoint !== "worker.mjs" || manifest.sdkVersion !== sdkVersion
    || packageInfo.devDependencies?.["@earendil-works/pi-agent-core"] !== sdkVersion
    || manifest.platform !== platform) fail("manifest-contract-mismatch");
  const nodeInfo = manifest.node;
  if (!object(nodeInfo) || nodeInfo.bundled !== true || nodeInfo.version !== nodeLock.version
    || nodeInfo.target !== target.target || nodeInfo.executable !== target.executable
    || nodeInfo.archiveSha256 !== nodeLock.targets?.[target.target]?.sha256) fail("bundled-node-contract-mismatch");
  if (!object(manifest.files) || !Array.isArray(manifest.packages)
    || Object.keys(manifest.files).length > 512) fail("manifest-files-invalid");
  for (const name of ["@earendil-works/pi-ai", "@earendil-works/pi-agent-core"]) {
    const entries = manifest.packages.filter((entry) => entry?.name === name);
    if (entries.length !== 1 || entries[0].version !== sdkVersion) fail("sdk-package-mismatch");
  }
  for (const filename of [...WORKERS, "model-catalog-data.json", nodeInfo.licenseFile]) {
    if (typeof filename !== "string" || !Object.hasOwn(manifest.files, filename)) fail("required-resource-missing");
  }
  let totalBytes = 0;
  const workers = {};
  for (const [filename, expected] of Object.entries(manifest.files)) {
    if (!filename || path.posix.isAbsolute(filename) || path.win32.isAbsolute(filename) || filename.includes(String.fromCharCode(92))
      || filename.split("/").some((part) => !part || part === "." || part === "..")
      || !object(expected) || !Number.isSafeInteger(expected.bytes) || expected.bytes < 0
      || expected.bytes > MAX_RESOURCE_BYTES || (WORKERS.includes(filename) && expected.bytes > 8 * 1024 * 1024)
      || !SHA256.test(expected.sha256)) fail("manifest-files-invalid");
    totalBytes += expected.bytes;
    if (totalBytes > MAX_TOTAL_RESOURCE_BYTES) fail("manifest-files-invalid");
    const bytes = await read(path.join(resources, filename), MAX_RESOURCE_BYTES, "resource-unavailable");
    if (bytes.length !== expected.bytes || digest(bytes) !== expected.sha256) fail("resource-integrity-mismatch");
    if (WORKERS.includes(filename)) workers[filename] = { bytes: bytes.length, sha256: expected.sha256 };
  }
  const binaryBytes = await read(binary, 256 * 1024 * 1024, "binary-unavailable");
  const nodeBytes = await read(node, 256 * 1024 * 1024, "bundled-node-unavailable");
  let version, receipt;
  try { version = await runProcess(node, ["--version"], { env: processEnv, cwd: cwd ?? root, timeoutMs: 5000 }); } catch { fail("bundled-node-probe-failed"); }
  if (!version?.ok || version.stderr !== "" || version.stdout?.trim() !== `v${nodeInfo.version}`) fail("bundled-node-version-mismatch");
  try { receipt = await runProcess(binary, ["--check-pi-runtime"], { env: processEnv, cwd: cwd ?? root, timeoutMs: 7000 }); } catch { fail("self-check-failed"); }
  let selfCheck;
  try { selfCheck = JSON.parse(receipt.stdout); } catch { fail("self-check-failed"); }
  if (!receipt.ok || receipt.stderr !== "" || !object(selfCheck)
    || Object.keys(selfCheck).sort().join(",") !== "backend,errorKind,ok,sdkVersion"
    || selfCheck.ok !== true || selfCheck.backend !== "pi" || selfCheck.sdkVersion !== sdkVersion
    || selfCheck.errorKind !== null) fail("self-check-failed");
  return {
    platform, arch, backend: "pi", sdkVersion,
    protocolVersion: manifest.protocolVersion, catalogProtocolVersion: manifest.catalogProtocolVersion,
    operationProtocolVersion: manifest.operationProtocolVersion,
    node: { bundled: true, version: nodeInfo.version, target: target.target, executable: target.executable, sha256: digest(nodeBytes) },
    binarySha256: digest(binaryBytes),
    manifest: { sha256: digest(manifestBytes), bytes: manifestBytes.length, fileCount: Object.keys(manifest.files).length },
    workers, selfCheck,
  };
}
