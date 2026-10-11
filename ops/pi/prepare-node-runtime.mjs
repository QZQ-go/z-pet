import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { unzipSync } from "fflate";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const execFileAsync = promisify(execFile);
export const NODE_LOCK_FILE = fileURLToPath(new URL("./node-runtime.lock.json", import.meta.url));
export const DEFAULT_NODE_CACHE = path.join(ROOT, "local/cache/node-runtime");
export const DEFAULT_NODE_BINARIES = path.join(ROOT, "src-tauri/binaries");
const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024;
const NODE_DOWNLOAD_PROXY_ENV = "ZPET_NODE_DOWNLOAD_PROXY";
const NODE_DOWNLOAD_TIMEOUT_MS = 120_000;
const SUPPORTED_PROXY_PROTOCOLS = new Set(["http:", "https:", "socks5:", "socks5h:"]);
export const NODE_TARGETS = {
  "aarch64-apple-darwin": { platform: "darwin", arch: "arm64", archive: "darwin-arm64.tar.gz", entrypoint: "bin/node", executable: "zpet-node" },
  "x86_64-pc-windows-msvc": { platform: "win32", arch: "x64", archive: "win-x64.zip", entrypoint: "node.exe", executable: "zpet-node.exe" },
};

export function resolveNodeTarget({ targetTriple = process.env.TAURI_ENV_TARGET_TRIPLE, platform = process.platform, arch = process.arch } = {}) {
  if (targetTriple) {
    if (Object.hasOwn(NODE_TARGETS, targetTriple)) return targetTriple;
    if (/darwin|apple|windows/.test(targetTriple)) throw new Error(`Unsupported bundled Node target: ${targetTriple}`);
    return null;
  }
  if (!["darwin", "win32"].includes(platform)) return null;
  const target = Object.keys(NODE_TARGETS).find((candidate) => NODE_TARGETS[candidate].platform === platform && NODE_TARGETS[candidate].arch === arch);
  if (!target) throw new Error(`Unsupported bundled Node ${platform === "darwin" ? "macOS" : "Windows"} architecture: ${arch}`);
  return target;
}

async function fileSha256(filename) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(filename)) hash.update(bytes);
  return hash.digest("hex");
}

export function resolveNodeDownloadProxy(value = process.env[NODE_DOWNLOAD_PROXY_ENV]) {
  const raw = value?.trim();
  if (!raw) return null;
  let proxy;
  try {
    proxy = new URL(raw);
  } catch {
    throw new Error(`${NODE_DOWNLOAD_PROXY_ENV} must be a valid proxy URL`);
  }
  if (!SUPPORTED_PROXY_PROTOCOLS.has(proxy.protocol) || !proxy.hostname || proxy.username || proxy.password || (proxy.pathname && proxy.pathname !== "/") || proxy.search || proxy.hash) {
    throw new Error(`${NODE_DOWNLOAD_PROXY_ENV} must use http(s), socks5, or socks5h without credentials, path, query, or fragment`);
  }
  return proxy.toString();
}

// This runs only during an explicit build/preparation, never in the installed app.
async function downloadOfficialArchive(url, destination) {
  const proxy = resolveNodeDownloadProxy();
  if (proxy) {
    await execFileAsync("curl", [
      "--disable", "--fail", "--silent", "--show-error", "--proto", "=https",
      "--connect-timeout", "20", "--max-time", String(NODE_DOWNLOAD_TIMEOUT_MS / 1000),
      "--noproxy", "", "--proxy", proxy,
      "--max-filesize", String(MAX_ARCHIVE_BYTES), "--output", destination, url,
    ], { timeout: NODE_DOWNLOAD_TIMEOUT_MS, maxBuffer: 1024 * 1024, windowsHide: true });
    return;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(NODE_DOWNLOAD_TIMEOUT_MS), redirect: "error" });
  if (!response.ok || !response.body) throw new Error(`Node archive download failed: HTTP ${response.status}`);
  if (Number(response.headers.get("content-length")) > MAX_ARCHIVE_BYTES) throw new Error("Node archive exceeds download size limit");
  let bytes = 0;
  const bounded = new Transform({ transform(chunk, _encoding, callback) {
    bytes += chunk.length;
    callback(bytes > MAX_ARCHIVE_BYTES ? new Error("Node archive exceeds download size limit") : null, chunk);
  } });
  await pipeline(Readable.fromWeb(response.body), bounded, createWriteStream(destination, { flags: "wx", mode: 0o600 }));
}

function validateLock(lock, target) {
  const entry = lock.targets?.[target];
  if (lock.schemaVersion !== 1 || !/^24\.\d+\.\d+$/.test(lock.version ?? "")
    || lock.source !== `https://nodejs.org/dist/v${lock.version}/SHASUMS256.txt`
    || entry?.archive !== `node-v${lock.version}-${NODE_TARGETS[target].archive}`
    || !/^[a-f0-9]{64}$/.test(entry?.sha256 ?? "")) {
    throw new Error(`Invalid pinned Node runtime lock for ${target}`);
  }
  return entry;
}

export async function prepareNodeRuntime({
  targetTriple, platform, arch, lockFile = NODE_LOCK_FILE,
  cacheDirectory = DEFAULT_NODE_CACHE, binariesDirectory = DEFAULT_NODE_BINARIES,
  allowDownload = false, download = downloadOfficialArchive,
} = {}) {
  const target = resolveNodeTarget({ targetTriple, platform, arch });
  if (!target) return null;
  const lock = JSON.parse(await readFile(lockFile, "utf8"));
  const entry = validateLock(lock, target);
  const cache = path.resolve(cacheDirectory);
  const binaries = path.resolve(binariesDirectory);
  await mkdir(cache, { recursive: true });
  const archivePath = path.join(cache, entry.archive);
  let cached = false;
  try {
    const stat = await lstat(archivePath);
    cached = stat.isFile() && !stat.isSymbolicLink() && stat.size <= MAX_ARCHIVE_BYTES && await fileSha256(archivePath) === entry.sha256;
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (!cached) {
    if (!allowDownload) throw new Error(`Missing or corrupt cached Node archive (SHA-256 mismatch); run npm run build:pi with network access: ${entry.archive}`);
    const downloadDirectory = await mkdtemp(path.join(cache, ".download-"));
    try {
      const downloaded = path.join(downloadDirectory, entry.archive);
      await download(`https://nodejs.org/dist/v${lock.version}/${entry.archive}`, downloaded);
      const stat = await lstat(downloaded);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_ARCHIVE_BYTES || await fileSha256(downloaded) !== entry.sha256) {
        throw new Error(`Downloaded Node archive SHA-256 mismatch: ${entry.archive}`);
      }
      await rename(downloaded, archivePath);
    } finally { await rm(downloadDirectory, { recursive: true, force: true }); }
  }

  await mkdir(binaries, { recursive: true });
  const staging = await mkdtemp(path.join(binaries, ".node-extract-"));
  const definition = NODE_TARGETS[target];
  const archiveRoot = entry.archive.replace(/\.(?:tar\.gz|zip)$/, "");
  try {
    // Extract only the executable and upstream's complete dependency LICENSE.
    const members = [`${archiveRoot}/${definition.entrypoint}`, `${archiveRoot}/LICENSE`];
    if (entry.archive.endsWith(".zip")) {
      const extracted = unzipSync(await readFile(archivePath), { filter: (entry) => members.includes(entry.name) });
      for (const member of members) {
        if (!extracted[member]?.length) throw new Error("Node archive lacks a regular executable or complete LICENSE");
        await mkdir(path.dirname(path.join(staging, member)), { recursive: true });
        await writeFile(path.join(staging, member), extracted[member], { flag: "wx" });
      }
    } else {
      await execFileAsync("tar", ["-xzf", archivePath, "-C", staging, "--", ...members], { timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true });
    }
    const nodeFile = path.join(staging, archiveRoot, definition.entrypoint);
    const licenseFile = path.join(staging, archiveRoot, "LICENSE");
    for (const filename of [nodeFile, licenseFile]) {
      const stat = await lstat(filename);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0) throw new Error("Node archive lacks a regular executable or complete LICENSE");
    }
    const licenseBytes = await readFile(licenseFile);
    const binaryPath = path.join(binaries, `zpet-node-${target}${path.extname(definition.executable)}`);
    await chmod(nodeFile, 0o755);
    await rename(nodeFile, binaryPath);
    return {
      bundled: true, version: lock.version, target, executable: definition.executable,
      archiveSha256: entry.sha256, licenseFile: `licenses/node@${lock.version}/LICENSE`,
      binaryPath, licenseBytes,
    };
  } finally { await rm(staging, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.length !== 2) throw new Error("Usage: node ops/pi/prepare-node-runtime.mjs");
  const result = await prepareNodeRuntime({ allowDownload: true });
  console.log(result ? `Node ${result.version} (${result.target}) -> ${result.binaryPath}` : "Bundled Node is only prepared for supported macOS and Windows targets.");
}
