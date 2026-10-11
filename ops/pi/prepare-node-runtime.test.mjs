import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { zipSync } from "fflate";
import { prepareNodeRuntime, resolveNodeDownloadProxy, resolveNodeTarget } from "./prepare-node-runtime.mjs";

const execFileAsync = promisify(execFile);
const directories = [];
const target = "aarch64-apple-darwin";
const windowsTarget = "x86_64-pc-windows-msvc";
const version = "24.21.0";
const license = "Node.js is licensed for use as follows:\nCopyright Node.js contributors.\nFull fixture license.\n";
const binary = Buffer.from("fixture executable bytes; not a runnable Node");

async function fixture(targetTriple = target) {
  const directory = await mkdtemp(path.join(tmpdir(), "zpet node fixture "));
  directories.push(directory);
  const windows = targetTriple === windowsTarget;
  const root = `node-v${version}-${windows ? "win-x64" : "darwin-arm64"}`;
  await mkdir(path.join(directory, root, "bin"), { recursive: true });
  await writeFile(path.join(directory, root, "bin/node"), binary);
  await writeFile(path.join(directory, root, "LICENSE"), license);
  await writeFile(path.join(directory, root, "bin/npm"), "must not ship npm");
  const archive = `${root}${windows ? ".zip" : ".tar.gz"}`;
  const archivePath = path.join(directory, archive);
  if (windows) {
    await writeFile(archivePath, zipSync({
      [`${root}/node.exe`]: binary, [`${root}/LICENSE`]: Buffer.from(license),
      [`${root}/npm.cmd`]: Buffer.from("must not ship npm"),
    }));
  } else await execFileAsync("tar", ["-czf", archivePath, "-C", directory, root], { windowsHide: true });
  const sha256 = createHash("sha256").update(await readFile(archivePath)).digest("hex");
  const lockFile = path.join(directory, "lock.json");
  await writeFile(lockFile, JSON.stringify({ schemaVersion: 1, version, source: `https://nodejs.org/dist/v${version}/SHASUMS256.txt`, targets: { [targetTriple]: { archive, sha256 } } }));
  const options = { targetTriple, lockFile, cacheDirectory: path.join(directory, "cache"), binariesDirectory: path.join(directory, "binaries") };
  return { directory, archive, archivePath, sha256, options };
}

afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });

describe("private Node build preparation", () => {
  it("accepts only explicit build proxy URLs", () => {
    expect(resolveNodeDownloadProxy("")).toBeNull();
    expect(resolveNodeDownloadProxy("http://127.0.0.1:7890")).toBe("http://127.0.0.1:7890/");
    expect(resolveNodeDownloadProxy("socks5h://127.0.0.1:7890")).toBe("socks5h://127.0.0.1:7890");
    expect(() => resolveNodeDownloadProxy("127.0.0.1:7890")).toThrow("must be a valid proxy URL");
    expect(() => resolveNodeDownloadProxy("ftp://127.0.0.1:7890")).toThrow("must use http(s), socks5, or socks5h");
    expect(() => resolveNodeDownloadProxy("http://127.0.0.1:7890/proxy")).toThrow("must use http(s), socks5, or socks5h");
    expect(() => resolveNodeDownloadProxy("http://user:password@127.0.0.1:7890")).toThrow("must use http(s), socks5, or socks5h");
  });

  it("uses the requested Tauri architecture and rejects unsupported macOS targets", () => {
    expect(resolveNodeTarget({ targetTriple: "", platform: "darwin", arch: "arm64" })).toBe(target);
    expect(resolveNodeTarget({ targetTriple: target, platform: "linux", arch: "x64" })).toBe(target);
    expect(() => resolveNodeTarget({ targetTriple: "", platform: "darwin", arch: "x64" })).toThrow("Unsupported bundled Node macOS architecture");
    expect(() => resolveNodeTarget({ targetTriple: "x86_64-apple-darwin", platform: "linux", arch: "arm64" })).toThrow("Unsupported bundled Node target");
    expect(() => resolveNodeTarget({ targetTriple: "universal-apple-darwin" })).toThrow("Unsupported bundled Node target");
    expect(() => resolveNodeTarget({ targetTriple: "", platform: "darwin", arch: "arm" })).toThrow("Unsupported bundled Node macOS architecture");
    expect(resolveNodeTarget({ targetTriple: "", platform: "win32", arch: "x64" })).toBe(windowsTarget);
    expect(resolveNodeTarget({ targetTriple: windowsTarget, platform: "darwin", arch: "arm64" })).toBe(windowsTarget);
    expect(() => resolveNodeTarget({ targetTriple: "", platform: "win32", arch: "arm64" })).toThrow("Unsupported bundled Node Windows architecture");
    expect(() => resolveNodeTarget({ targetTriple: "aarch64-pc-windows-msvc" })).toThrow("Unsupported bundled Node target");
  });

  it("skips downloads and lock reads for targets without Pi support", async () => {
    const download = vi.fn(() => { throw new Error("unexpected download"); });
    for (const options of [
      { targetTriple: "aarch64-unknown-linux-gnu", platform: "darwin" },
      { targetTriple: "", platform: "linux" },
    ]) expect(await prepareNodeRuntime({ ...options, lockFile: "/missing/lock.json", allowDownload: true, download })).toBeNull();
    expect(download).not.toHaveBeenCalled();
  });

  it.each([target, windowsTarget])("verifies %s archives, extracts only node and LICENSE, and reuses the cache offline", async (targetTriple) => {
    const { options, archive, archivePath, sha256 } = await fixture(targetTriple);
    const extension = targetTriple === windowsTarget ? ".exe" : "";
    const download = vi.fn(async (url, destination) => {
      expect(url).toBe(`https://nodejs.org/dist/v${version}/${archive}`);
      await copyFile(archivePath, destination);
    });
    const prepared = await prepareNodeRuntime({ ...options, allowDownload: true, download });
    expect(prepared).toMatchObject({ bundled: true, version, target: targetTriple, executable: `zpet-node${extension}`, archiveSha256: sha256, licenseFile: `licenses/node@${version}/LICENSE` });
    expect(prepared.licenseBytes.toString()).toBe(license);
    expect(await readFile(prepared.binaryPath)).toEqual(binary);
    if (process.platform !== "win32") expect((await lstat(prepared.binaryPath)).mode & 0o777).toBe(0o755);
    expect(await readdir(options.binariesDirectory)).toEqual([`zpet-node-${targetTriple}${extension}`]);
    expect(await readdir(options.cacheDirectory)).toEqual([archive]);
    // Regeneration also repairs a changed generated executable from trusted input.
    await writeFile(prepared.binaryPath, "tampered");
    const cached = await prepareNodeRuntime({ ...options, download });
    expect(await readFile(cached.binaryPath)).toEqual(binary);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it.each([target, windowsTarget])("fails offline for a missing or corrupt %s cache and rejects an unverified download atomically", async (targetTriple) => {
    const { options, archive, archivePath } = await fixture(targetTriple);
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
    for (const targetTriple of ["x86_64-apple-darwin", "universal-apple-darwin", "aarch64-pc-windows-msvc", "i686-pc-windows-msvc"]) {
      await expect(prepareNodeRuntime({ ...options, targetTriple, allowDownload: true, download })).rejects.toThrow("Unsupported bundled Node target");
    }
    const lock = JSON.parse(await readFile(options.lockFile, "utf8"));
    delete lock.targets[target];
    await writeFile(options.lockFile, JSON.stringify(lock));
    await expect(prepareNodeRuntime({ ...options, allowDownload: true, download })).rejects.toThrow("Invalid pinned Node runtime lock");
    expect(download).not.toHaveBeenCalled();
  });

  it("ships the sidecar on macOS and Windows without adding unsupported platforms", async () => {
    const mac = JSON.parse(await readFile(new URL("../../src-tauri/tauri.macos.conf.json", import.meta.url), "utf8"));
    const base = JSON.parse(await readFile(new URL("../../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
    const windows = JSON.parse(await readFile(new URL("../../src-tauri/tauri.windows.conf.json", import.meta.url), "utf8"));
    expect(mac.bundle.externalBin).toEqual(["binaries/zpet-node"]);
    expect(mac.bundle.macOS.minimumSystemVersion).toBe("13.5");
    expect(windows.bundle.externalBin).toEqual(["binaries/zpet-node"]);
    expect(base.bundle.externalBin).toBeUndefined();
  });
});
