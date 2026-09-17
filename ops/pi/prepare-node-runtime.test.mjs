import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareNodeRuntime, resolveNodeTarget } from "./prepare-node-runtime.mjs";

const execFileAsync = promisify(execFile);
const directories = [];
const target = "aarch64-apple-darwin";
const version = "24.21.0";
const license = "Node.js is licensed for use as follows:\nCopyright Node.js contributors.\nFull fixture license.\n";
const binary = Buffer.from("fixture executable bytes; not a runnable Node");

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), "zpet node fixture "));
  directories.push(directory);
  const root = `node-v${version}-darwin-arm64`;
  await mkdir(path.join(directory, root, "bin"), { recursive: true });
  await writeFile(path.join(directory, root, "bin/node"), binary);
  await writeFile(path.join(directory, root, "LICENSE"), license);
  await writeFile(path.join(directory, root, "bin/npm"), "must not ship npm");
  const archive = `${root}.tar.gz`;
  const archivePath = path.join(directory, archive);
  await execFileAsync("tar", ["-czf", archivePath, "-C", directory, root]);
  const sha256 = createHash("sha256").update(await readFile(archivePath)).digest("hex");
  const lockFile = path.join(directory, "lock.json");
  await writeFile(lockFile, JSON.stringify({ schemaVersion: 1, version, source: `https://nodejs.org/dist/v${version}/SHASUMS256.txt`, targets: { [target]: { archive, sha256 } } }));
  const options = { targetTriple: target, lockFile, cacheDirectory: path.join(directory, "cache"), binariesDirectory: path.join(directory, "binaries") };
  return { directory, archive, archivePath, sha256, options };
}

afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });

describe("private Node build preparation", () => {
  it("uses the requested Tauri architecture and rejects unsupported macOS targets", () => {
    expect(resolveNodeTarget({ targetTriple: "", platform: "darwin", arch: "arm64" })).toBe(target);
    expect(resolveNodeTarget({ targetTriple: target, platform: "linux", arch: "x64" })).toBe(target);
    expect(() => resolveNodeTarget({ targetTriple: "", platform: "darwin", arch: "x64" })).toThrow("Unsupported bundled Node macOS architecture");
    expect(() => resolveNodeTarget({ targetTriple: "x86_64-apple-darwin", platform: "linux", arch: "arm64" })).toThrow("Unsupported bundled Node target");
    expect(() => resolveNodeTarget({ targetTriple: "universal-apple-darwin" })).toThrow("Unsupported bundled Node target");
    expect(() => resolveNodeTarget({ targetTriple: "", platform: "darwin", arch: "arm" })).toThrow("Unsupported bundled Node macOS architecture");
  });

  it("skips downloads and lock reads for non-macOS targets", async () => {
    const download = vi.fn(() => { throw new Error("unexpected download"); });
    for (const options of [
      { targetTriple: "x86_64-pc-windows-msvc", platform: "darwin" },
      { targetTriple: "aarch64-unknown-linux-gnu", platform: "darwin" },
      { targetTriple: "", platform: "linux" },
    ]) expect(await prepareNodeRuntime({ ...options, lockFile: "/missing/lock.json", allowDownload: true, download })).toBeNull();
    expect(download).not.toHaveBeenCalled();
  });

  it("verifies official archives, extracts only node and LICENSE, and reuses the cache offline", async () => {
    const { options, archive, archivePath, sha256 } = await fixture();
    const download = vi.fn(async (url, destination) => {
      expect(url).toBe(`https://nodejs.org/dist/v${version}/${archive}`);
      await copyFile(archivePath, destination);
    });
    const prepared = await prepareNodeRuntime({ ...options, allowDownload: true, download });
    expect(prepared).toMatchObject({ bundled: true, version, target, executable: "zpet-node", archiveSha256: sha256, licenseFile: `licenses/node@${version}/LICENSE` });
    expect(prepared.licenseBytes.toString()).toBe(license);
    expect(await readFile(prepared.binaryPath)).toEqual(binary);
    expect((await lstat(prepared.binaryPath)).mode & 0o777).toBe(0o755);
    expect(await readdir(options.binariesDirectory)).toEqual([`zpet-node-${target}`]);
    expect(await readdir(options.cacheDirectory)).toEqual([archive]);
    // Regeneration also repairs a changed generated executable from trusted input.
    await writeFile(prepared.binaryPath, "tampered");
    const cached = await prepareNodeRuntime({ ...options, download });
    expect(await readFile(cached.binaryPath)).toEqual(binary);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it("fails offline for a missing or corrupt cache and rejects an unverified download atomically", async () => {
    const { options, archive, archivePath } = await fixture();
    const download = vi.fn(async (_url, destination) => copyFile(archivePath, destination));
    await expect(prepareNodeRuntime({ ...options, download })).rejects.toThrow("Missing or corrupt cached Node archive");
    expect(download).not.toHaveBeenCalled();
    const prepared = await prepareNodeRuntime({ ...options, allowDownload: true, download });
    await writeFile(path.join(options.cacheDirectory, archive), "corrupt archive");
    await expect(prepareNodeRuntime({ ...options, download })).rejects.toThrow("SHA-256 mismatch");
    await expect(prepareNodeRuntime({ ...options, allowDownload: true, download: async (_url, destination) => writeFile(destination, "bad download") })).rejects.toThrow("Downloaded Node archive SHA-256 mismatch");
    expect(await readFile(prepared.binaryPath)).toEqual(binary);
    expect(await readdir(options.cacheDirectory)).toEqual([archive]);
    await prepareNodeRuntime({ ...options, allowDownload: true, download });
    expect(await readFile(path.join(options.cacheDirectory, archive))).toEqual(await readFile(archivePath));
  });

  it("rejects an unpinned target before downloading", async () => {
    const { options } = await fixture();
    const download = vi.fn();
    for (const targetTriple of ["x86_64-apple-darwin", "universal-apple-darwin"]) {
      await expect(prepareNodeRuntime({ ...options, targetTriple, allowDownload: true, download })).rejects.toThrow("Unsupported bundled Node target");
    }
    const lock = JSON.parse(await readFile(options.lockFile, "utf8"));
    delete lock.targets[target];
    await writeFile(options.lockFile, JSON.stringify(lock));
    await expect(prepareNodeRuntime({ ...options, allowDownload: true, download })).rejects.toThrow("Invalid pinned Node runtime lock");
    expect(download).not.toHaveBeenCalled();
  });

  it("keeps sidecar packaging scoped to macOS", async () => {
    const mac = JSON.parse(await readFile(new URL("../../src-tauri/tauri.macos.conf.json", import.meta.url), "utf8"));
    const base = JSON.parse(await readFile(new URL("../../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
    expect(mac.bundle.externalBin).toEqual(["binaries/zpet-node"]);
    expect(mac.bundle.macOS.minimumSystemVersion).toBe("13.5");
    expect(base.bundle.externalBin).toBeUndefined();
  });
});
