import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { lstat, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build, version as esbuildVersion } from "esbuild";

const probeDir = fileURLToPath(new URL("./", import.meta.url));
const repoDir = fileURLToPath(new URL("../../../", import.meta.url));
const readJson = async (filename) => JSON.parse(await readFile(filename, "utf8"));
const reviewed = await readJson(path.join(repoDir, "ops/pi/third-party/runtime-dependencies.json"));
const lockBytes = await readFile(path.join(probeDir, "package-lock.json"));
const lock = JSON.parse(lockBytes);
const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const modules = "/node_modules/";
const id = ({ name, version }) => `${name}@${version}`;
const licenseFilename = /^(licen[cs]e|copying|notice)([._-].*)?$/i;
const bannerNote = "// Bundled for z-pet; dependency sources are combined and transformed by esbuild. See THIRD-PARTY-NOTICES.txt.";

async function inspectArchive(directory, relative = "") {
  const entries = await readdir(path.join(directory, relative), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const filename = path.join(relative, entry.name);
    if (entry.isDirectory() && entry.name !== "node_modules") {
      files.push(...await inspectArchive(directory, filename));
    }
    if (entry.isFile()) {
      const { size } = await lstat(path.join(directory, filename));
      files.push({ filename: filename.split(path.sep).join("/"), size });
    }
  }
  return files;
}

async function packageContributions(inputs) {
  const directories = new Set();
  for (const [filename, { bytesInOutput }] of Object.entries(inputs)) {
    const absolute = path.resolve(repoDir, filename).split(path.sep).join("/");
    const packageStart = absolute.lastIndexOf(modules);
    if (!bytesInOutput || packageStart === -1) continue;
    const marker = packageStart + modules.length;
    const segments = absolute.slice(marker).split("/");
    const name = segments.slice(0, segments[0].startsWith("@") ? 2 : 1).join("/");
    directories.add(path.join(absolute.slice(0, marker), name));
  }
  return Promise.all([...directories].map((directory) => readJson(path.join(directory, "package.json"))));
}

async function measureBundle(outfile, entry, alias = false) {
  const binding = alias ? "createRequire as zpetCreateRequire" : "createRequire";
  const createRequire = alias ? "zpetCreateRequire" : "createRequire";
  const result = await build({
    absWorkingDir: repoDir, ...entry, outfile, bundle: true, platform: "node", format: "esm",
    target: "node22.19", write: false, metafile: true, sourcemap: false,
    legalComments: "linked", charset: "utf8", logLevel: "silent",
    banner: { js: `${bannerNote}\nimport { ${binding} } from 'node:module'; const require = ${createRequire}(import.meta.url);` },
  });
  const { imports, inputs } = result.metafile.outputs[outfile];
  const packages = await packageContributions(inputs);
  const files = result.outputFiles.map(({ path: filename, contents }) => ({
    name: path.basename(filename), bytes: contents.length, gzipBytes: gzipSync(contents).length,
  }));
  return {
    result, packages, summary: {
      files, contributingPackages: packages.length,
      nonBuiltinImports: imports.filter((entry) => !builtins.has(entry.path)),
      warnings: result.warnings.map(({ text }) => text),
    },
  };
}

async function runBundledTurn(cwd, scenario) {
  const env = { HOME: cwd, USERPROFILE: cwd, TMPDIR: tmpdir(), PI_OFFLINE: "1", ZPET_PROFILE_HOME: cwd };
  if (process.platform === "win32") env.SystemRoot = process.env.SystemRoot;
  const child = spawn(process.execPath, ["session-audit.mjs"], { cwd, env, timeout: 15_000 });
  const closed = once(child, "close");
  const events = [];
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const event = JSON.parse(line);
      events.push(event);
      if (event.type === "ready") {
        child.stdin.write(JSON.stringify({ type: "start", sessionId: "audit", turnId: scenario, scenario }) + "\n");
      }
      if (event.type === "turn-finished" || event.type === "error") child.stdin.end();
    }
  } finally {
    if (!child.stdin.writableEnded) child.stdin.end();
    await closed;
  }
  const [exitCode, signal] = await closed;
  if (signal) throw new Error(`Bundled probe worker stopped with ${signal}`);
  const finished = events.find(({ type }) => type === "turn-finished");
  const error = events.find(({ type }) => type === "error")?.error;
  return {
    exitCode,
    error: error ?? stderr.match(/^(?:\w*Error):.*$/m)?.[0] ?? null,
    status: finished?.status,
    assistant: finished?.final?.text,
    piSessionId: events.find(({ type }) => type === "turn-started")?.piSessionId,
  };
}

async function smokeBundle(bundle, scenarios) {
  const temporary = await mkdtemp(path.join(tmpdir(), "zpet-pi-session-bundle-"));
  try {
    await Promise.all(bundle.outputFiles.map((file) => writeFile(path.join(temporary, path.basename(file.path)), file.contents)));
    const results = [];
    for (const scenario of scenarios) results.push(await runBundledTurn(temporary, scenario));
    return results;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

const archives = await Promise.all(Object.entries(lock.packages).filter(([name]) => name).map(async ([name, locked]) => {
  const directory = path.join(probeDir, name);
  const metadata = await readJson(path.join(directory, "package.json"));
  if (metadata.version !== locked.version) throw new Error(`Run npm ci for the probe before auditing ${name}`);
  const files = await inspectArchive(directory);
  return {
    name: metadata.name, version: metadata.version, license: metadata.license,
    integrity: locked.integrity, resolved: locked.resolved, installScript: !!locked.hasInstallScript,
    bytes: files.reduce((total, file) => total + file.size, 0),
    licenseFiles: files.map(({ filename }) => filename).filter((filename) => licenseFilename.test(path.posix.basename(filename))).sort(),
    nativeAndWasm: files.filter(({ filename }) => /\.(node|wasm)$/.test(filename)),
  };
}));
const candidateName = "@earendil-works/pi-coding-agent";
const packageMetadata = await readJson(path.join(probeDir, "node_modules", candidateName, "package.json"));
const baseline = await measureBundle("worker.mjs", { entryPoints: ["ops/pi/worker.mjs"] });
const candidateEntry = { entryPoints: ["ops/pi/session-spike/worker.mjs"] };
const candidate = await measureBundle("session-audit.mjs", candidateEntry);
const candidateAliased = await measureBundle("session-audit.mjs", candidateEntry, true);
const reviewedIds = new Set(reviewed.packages.map(id));
const candidateIds = new Set(candidateAliased.packages.map(id));
const relevantPackage = ({ name, version, license, licenseFiles }) => ({ name, version, license, licenseFiles });
const currentBuilderBanner = await smokeBundle(candidate.result, ["first"]);
const aliasedBanner = await smokeBundle(candidateAliased.result, ["first", "second"]);
const [first, second] = aliasedBanner;

console.log(JSON.stringify({
  node: process.version, platform: process.platform, arch: process.arch, esbuild: esbuildVersion,
  lockSha256: createHash("sha256").update(lockBytes).digest("hex"),
  reviewedRuntimePackages: reviewed.packages.length,
  candidatePackage: {
    ...archives.find(({ name }) => name === candidateName), exports: packageMetadata.exports, engines: packageMetadata.engines,
  },
  installedArchives: {
    count: archives.length,
    bytes: archives.reduce((total, archive) => total + archive.bytes, 0),
    outsideReviewedRuntime: archives.filter((archive) => !reviewedIds.has(id(archive))).length,
    nativeAndWasm: archives.flatMap(({ name, nativeAndWasm }) => nativeAndWasm.map((file) => ({ name, ...file }))),
    installScripts: archives.filter(({ installScript }) => installScript).map(id),
  },
  currentWorker: baseline.summary,
  candidateBundle: {
    ...candidateAliased.summary,
    newContributingPackages: archives.filter((archive) => candidateIds.has(id(archive)) && !reviewedIds.has(id(archive))).map(relevantPackage),
    reviewedPackageVersionsAbsentFromCandidate: reviewed.packages.filter((archive) => !candidateIds.has(id(archive))).map(id),
    currentBuilderBanner,
    aliasedBanner,
  },
}, null, 2));

assert.deepEqual(aliasedBanner.map(({ exitCode, status, assistant }) => [exitCode, status, assistant]), [
  [0, "completed", "remembered amber"], [0, "completed", "recalled amber"],
]);
assert.ok(first.piSessionId);
assert.equal(first.piSessionId, second.piSessionId);
