import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { zipSync } from "fflate";
import { downloadBounded, parseProbeOutput, preparePythonRuntime, resolvePythonTarget, validateArchiveEntries, walkTree } from "./prepare-python-runtime.mjs";

const execFileAsync = promisify(execFile);
const directories = [];
const pythonVersion = "3.12.16";
const release = "20261026";
const macTarget = "aarch64-apple-darwin";
const windowsTarget = "x86_64-pc-windows-msvc";
const wheelFilename = "pillow-13.0.0-cp312-cp312-macosx_11_0_arm64.whl";

async function fixture(target = macTarget, { absoluteLink = false, wheelLicense = "MIT-CMU" } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "zpet python fixture "));
  directories.push(directory);
  const windows = target === windowsTarget;
  const executable = windows ? "python.exe" : "bin/python3.12";
  const sitePackages = windows ? "Lib/site-packages" : "lib/python3.12/site-packages";
  const stdlib = path.dirname(sitePackages);
  const root = "python";
  const tree = path.join(directory, root);
  await mkdir(path.join(tree, path.dirname(executable)), { recursive: true });
  await mkdir(path.join(tree, sitePackages, "pip"), { recursive: true });
  await mkdir(path.join(tree, sitePackages, "pip-26.2.2.dist-info"), { recursive: true });
  await mkdir(path.join(tree, stdlib, "ensurepip", "_bundled"), { recursive: true });
  await writeFile(path.join(tree, executable), Buffer.from("fixture interpreter; not executed"));
  await writeFile(path.join(tree, stdlib, "os.py"), "raise SystemExit\n");
  await writeFile(path.join(tree, "_symbols.pdb"), "debug symbols");
  await writeFile(path.join(tree, sitePackages, "README.txt"), "python-build-standalone\n");
  await writeFile(path.join(tree, sitePackages, "pip-26.2.2.dist-info/RECORD"), "pip\n");
  await writeFile(path.join(tree, sitePackages, "pip/__init__.py"), "raise SystemExit\n");
  await writeFile(path.join(tree, stdlib, "ensurepip/__init__.py"), "raise SystemExit\n");
  await writeFile(path.join(tree, stdlib, "ensurepip/_bundled/pip-26.2.2-py3-none-any.whl"), "bundled pip");
  if (windows) await writeFile(path.join(tree, "python312.pdb"), "debug symbols");
  else {
    await writeFile(path.join(tree, "bin/pip"), "#!/bin/sh\nexit 1\n");
    // Windows releases do not rely on POSIX executable symlinks, and creating
    // one in a test requires Developer Mode or administrator privileges. Keep
    // the portable alias as a regular file there. The escaping-link guard is
    // exercised on Unix where the archive format actually ships such links.
    if (process.platform === "win32") await copyFile(path.join(tree, "bin/python3.12"), path.join(tree, "bin/python3"));
    else await symlink(absoluteLink ? "/etc/hosts" : "python3.12", path.join(tree, "bin/python3"));
  }
  const licenseFile = windows ? "LICENSE.txt" : `${stdlib}/LICENSE.txt`;
  await writeFile(path.join(tree, licenseFile), "CPython fixture license\n");
  const archive = `cpython-${pythonVersion}+${release}-${target}-install_only${windows ? "" : "_stripped"}.tar.gz`;
  const archivePath = path.join(directory, archive);
  // The fixture archive keeps the same single in-archive root as the release.
  await execFileAsync("tar", ["-czf", archivePath, "-C", directory, root], { windowsHide: true });
  const sha256 = createHash("sha256").update(await readFile(archivePath)).digest("hex");

  const wheel = zipSync({
    "PIL/__init__.py": Buffer.from("__version__ = '13.0.0'\n"),
    "PIL/_imaging.so": Buffer.from("fixture native module"),
    "pillow-13.0.0.dist-info/METADATA": Buffer.from(`Name: Pillow\nVersion: 13.0.0\nLicense-Expression: ${wheelLicense}\n`),
    "pillow-13.0.0.dist-info/licenses/LICENSE": Buffer.from("MIT-CMU fixture license\n"),
  });
  const wheelPath = path.join(directory, wheelFilename);
  await writeFile(wheelPath, wheel);
  const wheelSha = createHash("sha256").update(wheel).digest("hex");

  const lockFile = path.join(directory, "python-runtime.lock.json");
  await writeFile(lockFile, JSON.stringify({
    schemaVersion: 1,
    pythonVersion,
    requiresPython: ">=3.11,<3.14",
    release,
    source: `https://github.com/astral-sh/python-build-standalone/releases/download/${release}`,
    archiveRoot: root,
    dependencies: [{
      name: "Pillow",
      version: "13.0.0",
      license: "MIT-CMU",
      wheels: { [target]: { filename: wheelFilename, sha256: wheelSha } },
    }],
    targets: {
      [target]: {
        archive,
        sha256,
        executable,
        sitePackages,
        licenseFile,
        standaloneLicenseFiles: ["LICENSE.cpython.txt", "LICENSE.tcl.txt"],
      },
    },
  }, null, 2));
  const download = vi.fn(async (url, destination) => {
    await copyFile(url.endsWith(".whl") ? wheelPath : archivePath, destination);
  });
  const options = {
    targetTriple: target,
    lockFile,
    cacheDirectory: path.join(directory, "cache"),
    outputDirectory: path.join(directory, "out", "python"),
    allowDownload: true,
    download,
    resolveWheel: vi.fn(() => "https://example.test/fixture-pillow.whl"),
    probe: vi.fn(async () => pythonVersion),
  };
  return { directory, tree, options, archive, archivePath, sha256, wheelPath, wheelSha, download, executable, sitePackages, lockFile };
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("managed Python build preparation", () => {
  it("resolves only pinned macOS arm64 and Windows x64 targets", () => {
    expect(resolvePythonTarget({ targetTriple: "", platform: "darwin", arch: "arm64" })).toBe(macTarget);
    expect(resolvePythonTarget({ targetTriple: windowsTarget, platform: "darwin", arch: "arm64" })).toBe(windowsTarget);
    expect(resolvePythonTarget({ targetTriple: "", platform: "win32", arch: "x64" })).toBe(windowsTarget);
    expect(resolvePythonTarget({ targetTriple: "aarch64-unknown-linux-gnu", platform: "darwin" })).toBeNull();
    expect(resolvePythonTarget({ targetTriple: "", platform: "linux", arch: "x64" })).toBeNull();
    expect(() => resolvePythonTarget({ targetTriple: "", platform: "darwin", arch: "x64" })).toThrow("Unsupported managed Python macOS architecture");
    expect(() => resolvePythonTarget({ targetTriple: "x86_64-apple-darwin" })).toThrow("Unsupported managed Python target");
  });

  it("follows the redirect release hosts answer with before hashing the bytes", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "zpet download "));
    directories.push(directory);
    const payload = Buffer.alloc(4096, 7);
    const server = createServer((request, response) => {
      if (request.url === "/asset") {
        response.writeHead(200, { "content-length": String(payload.length) });
        response.end(payload);
        return;
      }
      response.writeHead(302, { location: "/asset" });
      response.end();
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const destination = path.join(directory, "archive.tar.gz");
      await downloadBounded(`http://127.0.0.1:${server.address().port}/release`, destination);
      expect(await readFile(destination)).toEqual(payload);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("reads probe output on both LF and Windows CRLF hosts", () => {
    expect(parseProbeOutput("13.0.0\n3.12.16\n")).toEqual({ pillow: "13.0.0", python: "3.12.16" });
    expect(parseProbeOutput("13.0.0\r\n3.12.16\r\n")).toEqual({ pillow: "13.0.0", python: "3.12.16" });
    expect(parseProbeOutput("13.0.0\n3.12.16")).toEqual({ pillow: "13.0.0", python: "3.12.16" });
    expect(() => parseProbeOutput("13.0.0\n")).toThrow("unreadable");
    expect(() => parseProbeOutput("")).toThrow("unreadable");
  });

  it("rejects unsafe archive members before extraction", () => {
    expect(() => validateArchiveEntries(["python"], "python")).not.toThrow();
    expect(() => validateArchiveEntries(["python/bin/python3.12", "python/lib/python3.12/os.py"], "python")).not.toThrow();
    for (const members of [[], ["../escape"], ["/absolute"], ["other/bin/python3.12"], ["python/../escape"], ["python\\bin"]] ) {
      expect(() => validateArchiveEntries(members, "python")).toThrow();
    }
    expect(() => validateArchiveEntries(Array.from({ length: 20_001 }, (_, index) => `python/file${index}`), "python")).toThrow("entry count");
  });

  it("installs the pinned runtime, prunes the installer, and reuses the cache offline", async () => {
    const state = await fixture();
    const prepared = await preparePythonRuntime(state.options);

    expect(state.download).toHaveBeenCalledTimes(2);
    expect(prepared.manifest).toMatchObject({
      format: "z-pet-managed-python",
      schemaVersion: 1,
      version: pythonVersion,
      target: macTarget,
      executable: "bin/python3.12",
      sitePackages: "lib/python3.12/site-packages",
    });
    expect(prepared.manifest.archive).toEqual({
      name: state.archive,
      sha256: state.sha256,
      source: `https://github.com/astral-sh/python-build-standalone/releases/download/${release}/${state.archive}`,
    });
    // pip, ensurepip and debug symbols never reach an installed Skill.
    expect(prepared.manifest.pruned).toEqual({
      dependencyInstaller: {
        paths: ["bin/pip", "lib/python3.12/ensurepip", "lib/python3.12/site-packages/pip", "lib/python3.12/site-packages/pip-26.2.2.dist-info"],
        files: 5,
        bytes: expect.any(Number),
      },
      debugSymbols: { files: 1, bytes: 13 },
    });
    const tree = prepared.directory;
    // NTFS and APFS sort directory listings differently, so compare as sets.
    expect((await readdir(path.join(tree, "lib/python3.12/site-packages"))).sort()).toEqual(["PIL", "README.txt", "pillow-13.0.0.dist-info"]);
    expect(await readdir(path.join(tree, "lib/python3.12"))).not.toContain("ensurepip");
    expect(await readFile(path.join(tree, "lib/python3.12/site-packages/PIL/_imaging.so"))).toEqual(Buffer.from("fixture native module"));
    expect(prepared.manifest.packages).toEqual([{
      name: "Pillow", version: "13.0.0", license: "MIT-CMU", wheel: wheelFilename, sha256: state.wheelSha,
      licenseFiles: ["pillow-13.0.0.dist-info/licenses/LICENSE"],
    }]);
    expect(prepared.manifest.licenses.map((entry) => entry.component)).toEqual(["CPython 3.12.16", "Pillow 13.0.0"]);
    expect(prepared.manifest.standaloneLicenseFiles).toEqual([
      "licenses/python-build-standalone/LICENSE.cpython.txt",
      "licenses/python-build-standalone/LICENSE.tcl.txt",
    ]);
    expect(await readFile(path.join(tree, prepared.manifest.standaloneLicenseFiles[1]), "utf8")).toContain("Sun Microsystems");
    expect((await readFile(path.join(tree, "bin/python3.12"))).toString()).toBe("fixture interpreter; not executed");
    if (process.platform !== "win32") expect((await lstat(path.join(tree, "bin/python3.12"))).mode & 0o777).toBe(0o755);
    expect(await readFile(path.join(tree, "bin/python3"))).toEqual(await readFile(path.join(tree, "bin/python3.12")));
    expect(prepared.manifest.files).toBe(process.platform === "win32" ? 11 : 10);
    // A rerun replaces the tree from verified inputs without any download.
    await writeFile(path.join(tree, "lib/python3.12/site-packages/PIL/tampered.py"), "tampered");
    const cached = await preparePythonRuntime(state.options);
    expect(await readdir(path.join(tree, "lib/python3.12/site-packages/PIL"))).not.toContain("tampered.py");
    expect(cached.manifest).toEqual(prepared.manifest);
    expect(state.download).toHaveBeenCalledTimes(2);
  });

  it("prunes debug symbols and the installer for the Windows layout", async () => {
    const state = await fixture(windowsTarget);
    const prepared = await preparePythonRuntime(state.options);
    expect(prepared.manifest.pruned.debugSymbols.files).toBe(2);
    expect(prepared.manifest.pruned.dependencyInstaller.paths).toEqual([
      "Lib/ensurepip",
      "Lib/site-packages/pip",
      "Lib/site-packages/pip-26.2.2.dist-info",
    ]);
    expect(await readdir(prepared.directory)).not.toContain("python312.pdb");
    expect((await readdir(path.join(prepared.directory, "Lib/site-packages"))).sort()).toEqual(["PIL", "README.txt", "pillow-13.0.0.dist-info"]);
    expect(prepared.manifest.executable).toBe("python.exe");
  });

  it("rejects a wheel whose declared license diverges from the lock", async () => {
    const state = await fixture(macTarget, { wheelLicense: "HPND" });
    await expect(preparePythonRuntime(state.options)).rejects.toThrow("Wheel license declaration does not match the lock: Pillow");
    expect(await readdir(state.options.outputDirectory).catch(() => [])).toEqual([]);
  });

  it("fails offline for a missing or corrupt cache and rejects unverified downloads atomically", async () => {
    const state = await fixture();
    const offline = { ...state.options, allowDownload: false };
    await expect(preparePythonRuntime(offline)).rejects.toThrow("Missing or corrupt cached managed Python archive");
    expect(state.download).not.toHaveBeenCalled();
    await expect(preparePythonRuntime({
      ...state.options,
      download: async (_url, destination) => writeFile(destination, "bad download"),
    })).rejects.toThrow("Downloaded managed Python archive SHA-256 mismatch");
    expect(await readdir(state.options.cacheDirectory).catch(() => [])).toEqual([]);

    const prepared = await preparePythonRuntime(state.options);
    await writeFile(path.join(state.options.cacheDirectory, state.archive), "corrupt");
    await expect(preparePythonRuntime(offline)).rejects.toThrow("SHA-256 mismatch");
    // A later online run repairs the cache from the pinned digest.
    await preparePythonRuntime(state.options);
    expect(await readFile(path.join(prepared.directory, "python-runtime.json"), "utf8")).toContain('"schemaVersion": 1');
  });

  it("rejects runtime links that leave the runtime root", async () => {
    const state = await fixture(macTarget, { absoluteLink: true });
    if (process.platform === "win32") {
      await rm(path.join(state.tree, "bin/python3"), { force: true });
      const outside = path.join(state.directory, "outside-runtime");
      await mkdir(outside);
      await symlink(outside, path.join(state.tree, "bin/python3"), "junction");
      await expect(walkTree(state.tree)).rejects.toThrow("links outside its root");
    } else {
      await expect(preparePythonRuntime(state.options)).rejects.toThrow("links outside its root");
    }
  });

  it("refuses to replace a directory that holds no managed runtime", async () => {
    const state = await fixture();
    await mkdir(path.dirname(state.options.outputDirectory), { recursive: true });
    await mkdir(state.options.outputDirectory, { recursive: true });
    await writeFile(path.join(state.options.outputDirectory, "keep.txt"), "user data");
    await expect(preparePythonRuntime(state.options)).rejects.toThrow("Refusing to replace a directory that holds no managed Python runtime");
    expect(await readdir(state.options.outputDirectory)).toEqual(["keep.txt"]);
  });

  it("rejects a lock that pins an unpublished archive or an unsafe layout", async () => {
    const state = await fixture();
    const lock = JSON.parse(await readFile(state.lockFile, "utf8"));
    await writeFile(state.lockFile, JSON.stringify({ ...lock, targets: { [macTarget]: { ...lock.targets[macTarget], archive: `cpython-${pythonVersion}+${release}-${macTarget}-install_only.zip` } } }));
    await expect(preparePythonRuntime(state.options)).rejects.toThrow("Invalid pinned managed Python lock");
    expect(state.download).not.toHaveBeenCalled();

    const second = await fixture();
    const secondLock = JSON.parse(await readFile(second.lockFile, "utf8"));
    await writeFile(second.lockFile, JSON.stringify({ ...secondLock, targets: { [macTarget]: { ...secondLock.targets[macTarget], sitePackages: "../site-packages" } } }));
    await expect(preparePythonRuntime(second.options)).rejects.toThrow("Invalid pinned managed Python sitePackages");
    expect(second.download).not.toHaveBeenCalled();
  });
});
