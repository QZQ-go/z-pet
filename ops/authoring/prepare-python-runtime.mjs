import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { unzipSync } from "fflate";

// Build-time preparation of the app-managed Python runtime (ZP-2026-0158 B,
// ADR 0011). The interpreter is a pinned python-build-standalone directory,
// the base authoring dependencies are pinned wheels from PyPI, and the result
// is an app resource tree the native broker resolves by absolute path. This
// script runs only in an explicit build step, never in the installed app.

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const execFileAsync = promisify(execFile);
export const PYTHON_LOCK_FILE = fileURLToPath(new URL("./python-runtime.lock.json", import.meta.url));
export const DEFAULT_PYTHON_CACHE = path.join(ROOT, "local/cache/python-runtime");
export const DEFAULT_PYTHON_OUTPUT = path.join(ROOT, "src-tauri/resources/authoring/python");
const MANIFEST_FILE = "python-runtime.json";
const STANDALONE_NOTICE_DIRECTORY = "licenses/python-build-standalone";
const MAX_ARCHIVE_BYTES = 120 * 1024 * 1024;
const MAX_ENTRIES = 20_000;
const MAX_PYPI_METADATA_BYTES = 8 * 1024 * 1024;
export const PYTHON_TARGETS = {
  "aarch64-apple-darwin": { platform: "darwin", arch: "arm64" },
  "x86_64-pc-windows-msvc": { platform: "win32", arch: "x64" },
};

export function resolvePythonTarget({ targetTriple = process.env.TAURI_ENV_TARGET_TRIPLE, platform = process.platform, arch = process.arch } = {}) {
  if (targetTriple) {
    if (Object.hasOwn(PYTHON_TARGETS, targetTriple)) return targetTriple;
    if (/darwin|apple|windows/.test(targetTriple)) throw new Error(`Unsupported managed Python target: ${targetTriple}`);
    return null;
  }
  if (!["darwin", "win32"].includes(platform)) return null;
  const target = Object.keys(PYTHON_TARGETS).find((candidate) => PYTHON_TARGETS[candidate].platform === platform && PYTHON_TARGETS[candidate].arch === arch);
  if (!target) throw new Error(`Unsupported managed Python ${platform === "darwin" ? "macOS" : "Windows"} architecture: ${arch}`);
  return target;
}

async function fileSha256(filename) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(filename)) hash.update(bytes);
  return hash.digest("hex");
}

// GitHub release assets and PyPI wheel files always answer with a redirect, so
// the download must follow it; the pinned SHA-256, not the URL, decides whether
// the bytes are accepted. The 45 MB archive needs minutes on a slow link, so the
// limit is a stall timeout plus an overall cap instead of a fixed total timeout.
const DOWNLOAD_STALL_MS = 120_000;
const DOWNLOAD_TOTAL_MS = 900_000;

export async function downloadBounded(url, destination) {
  const controller = new AbortController();
  const total = setTimeout(() => controller.abort(new Error("Download exceeded the time limit")), DOWNLOAD_TOTAL_MS);
  let stall;
  const extend = () => {
    clearTimeout(stall);
    stall = setTimeout(() => controller.abort(new Error("Download stalled")), DOWNLOAD_STALL_MS);
  };
  extend();
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "follow" });
    if (!response.ok || !response.body) throw new Error(`Download failed: HTTP ${response.status} for ${url}`);
    if (Number(response.headers.get("content-length")) > MAX_ARCHIVE_BYTES) throw new Error("Download exceeds the size limit");
    let bytes = 0;
    const bounded = new Transform({
      transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        extend();
        callback(bytes > MAX_ARCHIVE_BYTES ? new Error("Download exceeds the size limit") : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), bounded, createWriteStream(destination, { flags: "wx", mode: 0o600 }));
  } finally {
    clearTimeout(total);
    clearTimeout(stall);
  }
}

// Wheel URLs carry a content-hashed path that cannot be derived from a
// filename, so the pinned filename plus digest is resolved through PyPI's
// release metadata. The pinned digest stays authoritative: a mismatch fails.
async function resolvePypiWheel({ name, version, filename, sha256 }) {
  const response = await fetch(`https://pypi.org/pypi/${name}/${version}/json`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`PyPI metadata unavailable for ${name} ${version}: HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > MAX_PYPI_METADATA_BYTES) throw new Error(`PyPI metadata too large for ${name} ${version}`);
  const urls = JSON.parse(text).urls;
  if (!Array.isArray(urls)) throw new Error(`PyPI metadata lacks release files for ${name} ${version}`);
  const file = urls.find((entry) => entry?.filename === filename);
  if (!file?.url) throw new Error(`Pinned wheel is not published: ${filename}`);
  if (file.digests?.sha256 !== sha256) throw new Error(`PyPI digest changed for ${filename}`);
  return String(file.url);
}

function safeRelative(relative) {
  return typeof relative === "string" && relative.length > 0 && relative.length <= 512
    && !relative.includes("\\") && !relative.includes("\0")
    && !path.posix.isAbsolute(relative)
    && relative.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function validateLock(lock, target) {
  const entry = lock.targets?.[target];
  const archivePrefix = `cpython-${lock.pythonVersion}+${lock.release}-${target}-install_only`;
  if (lock.schemaVersion !== 1
    || !/^3\.\d+\.\d+$/.test(lock.pythonVersion ?? "")
    || lock.requiresPython !== ">=3.11,<3.14"
    || !/^\d{8}$/.test(lock.release ?? "")
    || lock.source !== `https://github.com/astral-sh/python-build-standalone/releases/download/${lock.release}`
    || lock.archiveRoot !== "python"
    || typeof entry?.archive !== "string" || !entry.archive.startsWith(archivePrefix)
    || !/^(?:_stripped)?\.tar\.gz$/.test(entry.archive.slice(archivePrefix.length))
    || !/^[a-f0-9]{64}$/.test(entry?.sha256 ?? "")) {
    throw new Error(`Invalid pinned managed Python lock for ${target}`);
  }
  for (const key of ["executable", "sitePackages", "licenseFile"]) {
    if (!safeRelative(entry[key])) throw new Error(`Invalid pinned managed Python ${key} for ${target}`);
  }
  if (!Array.isArray(entry.standaloneLicenseFiles) || !entry.standaloneLicenseFiles.length
    || new Set(entry.standaloneLicenseFiles).size !== entry.standaloneLicenseFiles.length
    || entry.standaloneLicenseFiles.some((filename) => typeof filename !== "string" || !/^LICENSE\.[a-z0-9-]+\.txt$/.test(filename))) {
    throw new Error(`Invalid pinned standalone Python license files for ${target}`);
  }
  for (const dependency of lock.dependencies ?? []) {
    const wheel = dependency.wheels?.[target];
    if (!dependency.name || !/^\d+\.\d+\.\d+$/.test(dependency.version ?? "") || !dependency.license
      || typeof wheel?.filename !== "string" || !wheel.filename.endsWith(".whl")
      || !/^[a-f0-9]{64}$/.test(wheel.sha256 ?? "")) {
      throw new Error(`Invalid pinned authoring dependency for ${target}`);
    }
  }
  return entry;
}

// Archive members are listed before extraction: a single pinned root, no
// absolute paths, no traversal and a bounded entry count.
export function validateArchiveEntries(entries, root) {
  if (!entries.length || entries.length > MAX_ENTRIES) throw new Error("Managed Python archive has an unexpected entry count");
  for (const entry of entries) {
    if (!safeRelative(entry) || (entry !== root && !entry.startsWith(`${root}/`))) {
      throw new Error(`Managed Python archive contains an unsafe member: ${entry}`);
    }
  }
}

async function listArchive(archivePath, root) {
  const { stdout } = await execFileAsync("tar", ["-tzf", archivePath], {
    timeout: 120_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
  });
  const entries = stdout.split("\n").map((line) => line.replace(/\/$/, "")).filter(Boolean);
  validateArchiveEntries(entries, root);
}

async function extractArchive(archivePath, destination) {
  await execFileAsync("tar", ["-xzf", archivePath, "-C", destination, "--strip-components=1"], {
    timeout: 300_000, maxBuffer: 1024 * 1024, windowsHide: true,
  });
}

// Walks a tree without following links. In-tree relative links are what
// python-build-standalone ships; anything escaping the runtime root is
// rejected instead of silently dereferenced.
export async function walkTree(root, relative = "", output = []) {
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      const target = await readlink(path.join(root, child));
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(child), target));
      if (path.isAbsolute(target) || !safeRelative(resolved)) {
        throw new Error(`Managed Python runtime links outside its root: ${child} -> ${target}`);
      }
      output.push({ relative: child, kind: "link", target });
    } else if (entry.isDirectory()) await walkTree(root, child, output);
    else if (entry.isFile()) output.push({ relative: child, kind: "file" });
    else throw new Error(`Managed Python runtime contains an unsupported entry: ${child}`);
  }
  return output;
}

// ADR 0011 ships no dependency installer and no debug symbols: pip, ensurepip
// and *.pdb are removed instead of being handed to Skill scripts. Paths are
// evaluated individually because the walk only yields files and links.
function pruneCategory(relative, { sitePackages, executable }) {
  const stdlib = path.posix.dirname(sitePackages);
  const name = path.posix.basename(relative);
  if (name.toLowerCase().endsWith(".pdb")) return "debugSymbols";
  for (const root of [`${stdlib}/ensurepip`, `${sitePackages}/pip`]) {
    if (relative === root || relative.startsWith(`${root}/`)) return "dependencyInstaller";
  }
  if (relative.startsWith(`${sitePackages}/`)) {
    const head = relative.slice(sitePackages.length + 1).split("/")[0];
    // Versioned pip dist-info directories, e.g. pip-26.2.2.dist-info.
    if (head === "pip" || /^pip-\d/.test(head)) return "dependencyInstaller";
  }
  if (name.startsWith("pip") && [path.posix.dirname(executable), "bin", "Scripts"].includes(path.posix.dirname(relative))) {
    return "dependencyInstaller";
  }
  return null;
}

async function measure(root, relative) {
  const info = await lstat(path.join(root, relative)).catch(() => null);
  if (!info) return { files: 0, bytes: 0 };
  if (!info.isDirectory()) return { files: 1, bytes: info.size };
  let files = 0;
  let bytes = 0;
  for (const entry of await walkTree(root, relative)) {
    files += 1;
    bytes += (await lstat(path.join(root, entry.relative))).size;
  }
  return { files, bytes };
}

// Prunes whole subtrees top-down so the manifest records roots rather than
// every member file. Links are never followed or deleted here; the initial
// walk already rejected links that leave the runtime root.
async function pruneTree(root, layout) {
  const summary = { dependencyInstaller: { paths: [], files: 0, bytes: 0 }, debugSymbols: { files: 0, bytes: 0 } };  const visit = async (relative) => {
    for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      const category = pruneCategory(child, layout);
      if (!category) {
        if (entry.isDirectory()) await visit(child);
        continue;
      }
      const counted = await measure(root, child);
      await rm(path.join(root, child), { recursive: true, force: true });
      const bucket = category === "dependencyInstaller" ? summary.dependencyInstaller : summary.debugSymbols;
      if (bucket.paths) bucket.paths.push(child);
      bucket.files += counted.files;
      bucket.bytes += counted.bytes;
    }
  };
  await visit("");
  summary.dependencyInstaller.paths.sort();
  return summary;
}

async function installWheel({ wheelPath, sitePackagesRoot, dependency, target }) {
  const files = unzipSync(await readFile(wheelPath));
  const names = Object.keys(files);
  for (const name of names) {
    if (!safeRelative(name.replace(/\/$/, ""))) throw new Error(`Wheel contains an unsafe member: ${name || "<empty>"}`);
  }
  const metadataPath = names.find((name) => /^[^/]+\.dist-info\/METADATA$/.test(name));
  const metadata = metadataPath ? Buffer.from(files[metadataPath]).toString("utf8").split(/\r?\n\r?\n/, 1)[0] : "";
  const declaredLicense = metadata.match(/^License-Expression:[ \t]*([^\r\n]+)$/im)?.[1].trim();
  if (declaredLicense !== dependency.license) {
    throw new Error(`Wheel license declaration does not match the lock: ${dependency.name}`);
  }
  const licenses = [];
  for (const [name, content] of Object.entries(files)) {
    if (name.endsWith("/")) continue;
    const destination = path.join(sitePackagesRoot, ...name.split("/"));
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, content, { flag: "wx" });
    if (/\.dist-info\/(licenses\/|license|copying|notice)/i.test(name)) licenses.push(name);
  }
  if (!licenses.length) throw new Error(`Wheel ships no license text: ${dependency.name}`);
  const wheel = dependency.wheels[target];
  return { wheel: wheel.filename, sha256: wheel.sha256, licenseFiles: licenses.sort() };
}

async function installStandaloneNotices({ staging, lock, entry }) {
  const sourceDirectory = path.resolve(path.dirname(PYTHON_LOCK_FILE), "python-licenses", lock.release);
  await mkdir(path.join(staging, STANDALONE_NOTICE_DIRECTORY), { recursive: true });
  const files = [];
  for (const filename of entry.standaloneLicenseFiles) {
    const content = await readFile(path.join(sourceDirectory, filename));
    if (!content.length) throw new Error(`Standalone Python license is empty: ${filename}`);
    const relative = `${STANDALONE_NOTICE_DIRECTORY}/${filename}`;
    await writeFile(path.join(staging, relative), content, { flag: "wx" });
    files.push(relative);
  }
  return files;
}

// Windows interpreters report CRLF; a stray \r would otherwise turn a healthy
// runtime into a version mismatch on the only platform that can probe itself.
export function parseProbeOutput(stdout) {
  const lines = String(stdout).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error("Managed Python probe produced unreadable output");
  return { pillow: lines[0], python: lines[1] };
}

// The host can only execute a runtime built for its own platform and
// architecture; cross-builds skip the probe and rely on the pinned digest.
async function verifyDependencyImport(executablePath, dependency) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("PYTHON")));
  const { stdout } = await execFileAsync(executablePath, ["-E", "-s", "-B", "-X", "utf8", "-c",
    "import PIL, sys; print(PIL.__version__); print(sys.version.split()[0])"], {
    timeout: 120_000, maxBuffer: 1024 * 1024, windowsHide: true, env,
  });
  const { pillow, python } = parseProbeOutput(stdout);
  if (pillow !== dependency.version) throw new Error(`Preinstalled ${dependency.name} reports ${pillow}, expected ${dependency.version}`);
  return python;
}

async function fetchPinned(cacheDirectory, filename, sha256, resolveUrl, download, allowDownload, label) {
  const cached = path.join(cacheDirectory, filename);
  try {
    const info = await lstat(cached);
    if (info.isFile() && !info.isSymbolicLink() && info.size <= MAX_ARCHIVE_BYTES && await fileSha256(cached) === sha256) return cached;
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (!allowDownload) throw new Error(`Missing or corrupt cached ${label} (SHA-256 mismatch); run npm run build:python with network access: ${filename}`);
  const url = await resolveUrl();
  const staging = await mkdtemp(path.join(cacheDirectory, ".download-"));
  try {
    const downloaded = path.join(staging, filename);
    await download(url, downloaded);
    const info = await lstat(downloaded);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_ARCHIVE_BYTES || await fileSha256(downloaded) !== sha256) {
      throw new Error(`Downloaded ${label} SHA-256 mismatch: ${filename}`);
    }
    await rename(downloaded, cached);
  } finally { await rm(staging, { recursive: true, force: true }); }
  return cached;
}

export async function preparePythonRuntime({
  targetTriple, platform, arch, lockFile = PYTHON_LOCK_FILE,
  cacheDirectory = DEFAULT_PYTHON_CACHE, outputDirectory = DEFAULT_PYTHON_OUTPUT,
  allowDownload = false, download = downloadBounded, resolveWheel = resolvePypiWheel,
  probe = verifyDependencyImport,
} = {}) {
  const target = resolvePythonTarget({ targetTriple, platform, arch });
  if (!target) return null;
  const lock = JSON.parse(await readFile(lockFile, "utf8"));
  const entry = validateLock(lock, target);
  const destination = path.resolve(outputDirectory);
  if (destination === ROOT || destination === path.dirname(destination) || path.basename(path.dirname(destination)) === "src-tauri") {
    throw new Error("Refusing to replace a repository or filesystem root");
  }
  const existing = await readdir(destination).catch(() => null);
  if (existing?.length && !(await lstat(path.join(destination, MANIFEST_FILE)).catch(() => null))?.isFile()) {
    throw new Error("Refusing to replace a directory that holds no managed Python runtime");
  }

  const cache = path.resolve(cacheDirectory);
  await mkdir(cache, { recursive: true });
  const archivePath = await fetchPinned(
    cache, entry.archive, entry.sha256,
    async () => `${lock.source}/${entry.archive}`, download, allowDownload, "managed Python archive",
  );
  await listArchive(archivePath, lock.archiveRoot);

  const staging = `${destination}.building-${process.pid}`;
  await mkdir(path.dirname(destination), { recursive: true });
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging);
  let manifest;
  try {
    await extractArchive(archivePath, staging);
    const executablePath = path.join(staging, ...entry.executable.split("/"));
    const executableInfo = await lstat(executablePath).catch(() => null);
    if (!executableInfo?.isFile() || executableInfo.isSymbolicLink() || executableInfo.size === 0) {
      throw new Error(`Managed Python archive lacks the pinned executable: ${entry.executable}`);
    }
    const sitePackagesRoot = path.join(staging, ...entry.sitePackages.split("/"));
    const licensePath = path.join(staging, ...entry.licenseFile.split("/"));
    if (!(await lstat(sitePackagesRoot).catch(() => null))?.isDirectory()) {
      throw new Error(`Managed Python archive lacks the pinned site-packages directory: ${entry.sitePackages}`);
    }
    if (!(await lstat(licensePath).catch(() => null))?.isFile()) {
      throw new Error(`Managed Python archive lacks the pinned CPython license: ${entry.licenseFile}`);
    }
    const pruned = await pruneTree(staging, entry);
    const standaloneLicenseFiles = await installStandaloneNotices({ staging, lock, entry });

    const packages = [];
    for (const dependency of lock.dependencies ?? []) {
      const wheel = dependency.wheels[target];
      const wheelPath = await fetchPinned(
        cache, wheel.filename, wheel.sha256,
        () => resolveWheel({ name: dependency.name, version: dependency.version, ...wheel }), download, allowDownload, `${dependency.name} wheel`,
      );
      const installed = await installWheel({ wheelPath, sitePackagesRoot, dependency, target });
      packages.push({ name: dependency.name, version: dependency.version, license: dependency.license, ...installed });
    }

    if (PYTHON_TARGETS[target].platform === process.platform && PYTHON_TARGETS[target].arch === process.arch) {
      for (const dependency of lock.dependencies ?? []) {
        const reported = await probe(executablePath, dependency);
        if (reported !== lock.pythonVersion) throw new Error(`Managed Python reports ${reported}, expected ${lock.pythonVersion}`);
      }
    }

    await chmod(executablePath, 0o755);
    const tree = await walkTree(staging);
    const files = tree.filter((item) => item.kind === "file");
    const bytes = (await Promise.all(files.map((item) => lstat(path.join(staging, item.relative))))).reduce((total, info) => total + info.size, 0);
    manifest = {
      format: "z-pet-managed-python",
      schemaVersion: 1,
      version: lock.pythonVersion,
      requiresPython: lock.requiresPython,
      release: lock.release,
      target,
      executable: entry.executable,
      sitePackages: entry.sitePackages,
      archive: { name: entry.archive, sha256: entry.sha256, source: `${lock.source}/${entry.archive}` },
      executableSha256: await fileSha256(executablePath),
      packages,
      licenses: [
        { component: `CPython ${lock.pythonVersion}`, path: entry.licenseFile },
        ...packages.map((item) => ({ component: `${item.name} ${item.version}`, path: `${entry.sitePackages}/${item.licenseFiles[0]}`, files: item.licenseFiles.length })),
      ],
      standaloneLicenseFiles,
      files: files.length,
      bytes,
      pruned,
    };
    await writeFile(path.join(staging, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
    await rm(destination, { recursive: true, force: true });
    await rename(staging, destination);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return { directory: destination, manifest, bytes: manifest.bytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--out-dir")) throw new Error("Usage: node ops/authoring/prepare-python-runtime.mjs [--out-dir DIRECTORY]");
  const result = await preparePythonRuntime({ outputDirectory: args[1], allowDownload: true });
  console.log(result
    ? `Python ${result.manifest.version} (${result.manifest.target}): ${result.manifest.files} files, ${result.manifest.bytes} bytes -> ${result.directory}`
    : "Managed Python is only prepared for supported macOS and Windows targets.");
}
