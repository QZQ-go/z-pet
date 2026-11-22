import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, version as esbuildVersion } from "esbuild";
import { CATALOG_PROTOCOL_VERSION, OPERATION_PROTOCOL_VERSION, PROTOCOL_VERSION } from "./protocol-versions.mjs";
import { NODE_TARGETS, prepareNodeRuntime } from "./prepare-node-runtime.mjs";
import { PI_SDK_VERSION } from "./sdk-version.mjs";
import { getBuiltinCatalogData } from "./model-catalog-dev.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SOURCE = fileURLToPath(new URL("./third-party/", import.meta.url));
export const DEFAULT_OUTPUT = path.join(ROOT, "src-tauri/resources/pi");
const SDK_VERSION = PI_SDK_VERSION;
const sha256 = (content) => createHash("sha256").update(content).digest("hex");
const json = async (filename) => JSON.parse(await readFile(filename, "utf8"));
const portable = (filename) => filename.split(path.sep).join("/");
const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
// Optional runtime lookups referenced by bundled SDKs: `ws` native accelerators
// and terminal color detection. They are unguarded by contract but always
// optional; the workers never need them and resolve nothing at runtime.
const optionalSdkLookups = new Set(["supports-color", "bufferutil", "utf-8-validate"]);
const unresolvedImport = (entry) => !entry.external
  || (!builtins.has(entry.path) && !optionalSdkLookups.has(entry.path));

async function packageForInput(filename) {
  let directory = path.dirname(path.resolve(ROOT, filename));
  while (directory !== ROOT && directory !== path.dirname(directory)) {
    const filename = path.join(directory, "package.json");
    if (existsSync(filename)) {
      const metadata = await json(filename);
      if (metadata.name && metadata.version) return { directory, metadata };
    }
    directory = path.dirname(directory);
  }
  throw new Error(`Cannot locate package metadata: ${filename}`);
}

async function licenseFiles(directory, prefix = "") {
  const matches = [];
  for (const item of await readdir(path.join(directory, prefix), { withFileTypes: true })) {
    const relative = path.join(prefix, item.name);
    if (item.isDirectory() && item.name !== "node_modules") matches.push(...await licenseFiles(directory, relative));
    else if (item.isFile() && /^(license|licence|copying|notice)([._-].*)?$/i.test(item.name)) matches.push(relative);
  }
  return matches.sort();
}

// Lock ↔ esbuild ↔ SDK 一致性校验：每次分发构建（含复用 bundle 工件的变体）
// 都重新读取并校验，保证 manifest 记录的 packageLockSha256 对应当前锁定输入。
async function validateRuntimeInputs() {
  const lockBytes = await readFile(path.join(ROOT, "package-lock.json"));
  const lock = JSON.parse(lockBytes);
  const inventory = await json(path.join(SOURCE, "runtime-dependencies.json"));
  const reviewed = new Map(inventory.packages.map((entry) => [entry.name, entry]));
  if (lock.packages["node_modules/esbuild"]?.version !== esbuildVersion) throw new Error("esbuild does not match package-lock.json");
  for (const name of ["@earendil-works/pi-ai", "@earendil-works/pi-agent-core"]) {
    if (lock.packages[`node_modules/${name}`]?.version !== SDK_VERSION) throw new Error(`Unexpected SDK version: ${name}`);
  }
  return { lockBytes, lock, inventory, reviewed };
}

// Bundle 阶段：4 个 esbuild 入口 + 依赖清点 + 许可证装配。产物只由锁定输入
// 决定，与目标平台 / preparedNode 无关；同一输入的两次构建字节级一致（由
// build-runtime.test.mjs 的双构建确定性用例证明），因此测试可在平台变体间
// 复用同一份工件，省去重复打包。
async function buildRuntimeBundles({ lock, reviewed, inventory }) {
  const result = await build({
    absWorkingDir: ROOT, entryPoints: ["ops/pi/worker.mjs"], outfile: "worker.mjs",
    bundle: true, platform: "node", format: "esm", target: "node22.19", write: false,
    metafile: true, sourcemap: false, legalComments: "linked", charset: "utf8", logLevel: "silent",
    banner: { js: "// Bundled for z-pet; dependency sources are combined and transformed by esbuild. See THIRD-PARTY-NOTICES.txt.\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  if (result.warnings.length) throw new Error(`Pi bundling needs review: ${result.warnings.map((warning) => warning.text).join("; ")}`);
  const output = result.metafile.outputs["worker.mjs"];
  if (!output || output.imports.some(unresolvedImport)) {
    throw new Error("Pi bundle contains unresolved non-Node imports");
  }

  const catalogResult = await build({
    absWorkingDir: ROOT, entryPoints: ["ops/pi/model-catalog-worker.mjs"], outfile: "model-catalog-worker.mjs",
    bundle: true, platform: "node", format: "esm", target: "node22.19", write: false,
    metafile: true, sourcemap: false, legalComments: "linked", charset: "utf8", logLevel: "silent",
    banner: { js: "// Bundled for z-pet; dependency sources are combined and transformed by esbuild. See THIRD-PARTY-NOTICES.txt.\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  if (catalogResult.warnings.length) throw new Error(`Pi catalog bundling needs review: ${catalogResult.warnings.map((warning) => warning.text).join("; ")}`);
  const catalogOutput = catalogResult.metafile.outputs["model-catalog-worker.mjs"];
  if (!catalogOutput || catalogOutput.imports.some(unresolvedImport)) {
    throw new Error("Pi catalog bundle contains unresolved non-Node imports");
  }

  const authStatusResult = await build({
    absWorkingDir: ROOT, entryPoints: ["ops/pi/auth-status-worker.mjs"], outfile: "auth-status-worker.mjs",
    bundle: true, platform: "node", format: "esm", target: "node22.19", write: false,
    metafile: true, sourcemap: false, legalComments: "linked", charset: "utf8", logLevel: "silent",
    banner: { js: "// Bundled for z-pet; dependency sources are combined and transformed by esbuild. See THIRD-PARTY-NOTICES.txt.\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  if (authStatusResult.warnings.length) throw new Error(`Pi auth-status bundling needs review: ${authStatusResult.warnings.map((warning) => warning.text).join("; ")}`);
  const authStatusOutput = authStatusResult.metafile.outputs["auth-status-worker.mjs"];
  if (!authStatusOutput || authStatusOutput.imports.some(unresolvedImport)) {
    throw new Error("Pi auth-status bundle contains unresolved non-Node imports");
  }

  const probeResult = await build({
    absWorkingDir: ROOT, entryPoints: ["ops/pi/probe-worker.mjs"], outfile: "probe-worker.mjs",
    bundle: true, platform: "node", format: "esm", target: "node22.19", write: false,
    metafile: true, sourcemap: false, legalComments: "linked", charset: "utf8", logLevel: "silent",
    banner: { js: "// Bundled for z-pet; dependency sources are combined and transformed by esbuild. See THIRD-PARTY-NOTICES.txt.\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  if (probeResult.warnings.length) throw new Error(`Pi probe bundling needs review: ${probeResult.warnings.map((warning) => warning.text).join("; ")}`);
  const probeOutput = probeResult.metafile.outputs["probe-worker.mjs"];
  if (!probeOutput || probeOutput.imports.some(unresolvedImport)) {
    throw new Error("Pi probe bundle contains unresolved non-Node imports");
  }

  const content = new Map([
    ...result.outputFiles.map((file) => [path.basename(file.path), file.contents]),
    ...catalogResult.outputFiles.map((file) => [path.basename(file.path), file.contents]),
    ...authStatusResult.outputFiles.map((file) => [path.basename(file.path), file.contents]),
    ...probeResult.outputFiles.map((file) => [path.basename(file.path), file.contents]),
  ]);
  const bindingDocument = await json(path.join(ROOT, "src/ai/ai-provider-bindings.json"));
  const catalogProviderIds = [...new Set(Object.values(bindingDocument.bindings)
    .map((binding) => binding.catalogProviderId)
    .filter((providerId) => typeof providerId === "string" && providerId.length > 0))].sort();
  content.set("model-catalog-data.json", Buffer.from(JSON.stringify(
    getBuiltinCatalogData(catalogProviderIds),
  )));
  const included = new Map();
  const sourceHashes = {};
  for (const bundle of [output, catalogOutput, authStatusOutput, probeOutput]) {
    for (const [filename, contribution] of Object.entries(bundle.inputs).sort(([a], [b]) => a.localeCompare(b))) {
      if (!contribution.bytesInOutput) continue;
      sourceHashes[portable(filename)] = sha256(await readFile(path.resolve(ROOT, filename)));
      if (!filename.includes("node_modules/")) continue;
      const pkg = await packageForInput(filename);
      included.set(pkg.directory, pkg.metadata);
    }
  }

  const packages = [];
  for (const [directory, metadata] of [...included].sort(([, a], [, b]) => a.name.localeCompare(b.name))) {
    const approval = reviewed.get(metadata.name);
    const lockEntry = lock.packages[portable(path.relative(ROOT, directory))];
    if (!approval || approval.version !== metadata.version || approval.license !== metadata.license
      || lockEntry?.version !== metadata.version || !lockEntry.integrity || approval.integrity !== lockEntry.integrity) {
      throw new Error(`Unreviewed or unlocked runtime dependency: ${metadata.name}@${metadata.version}`);
    }
    const prefix = `licenses/${metadata.name.replaceAll("/", "__")}@${metadata.version}`;
    const licenses = await licenseFiles(directory);
    const delivered = [];
    for (const filename of [...licenses, ...(approval.attributionFiles ?? [])]) {
      const target = `${prefix}/${portable(filename)}`;
      content.set(target, await readFile(path.join(directory, filename)));
      delivered.push(target);
    }
    if (approval.licenseOverride) {
      const target = `${prefix}/LICENSE`;
      content.set(target, await readFile(path.join(SOURCE, approval.licenseOverride)));
      delivered.push(target);
    } else if (!licenses.length) throw new Error(`Missing full license text: ${metadata.name}`);
    packages.push({
      name: metadata.name, version: metadata.version, license: metadata.license,
      repository: metadata.repository, integrity: lockEntry.integrity,
      licenseSource: approval.licenseSource ?? lockEntry.resolved,
      licenseFiles: delivered,
    });
  }
  for (const component of inventory.vendoredComponents) {
    if (!content.has(component.licenseFile)) throw new Error(`Missing vendored license: ${component.name}`);
  }

  return { content, sourceHashes, packages, vendoredComponents: inventory.vendoredComponents };
}

// Programmatic calls remain offline; the CLI explicitly prepares the sidecar.
// `bundles` 允许复用 buildRuntimeBundles 的工件（例如测试在同一输入下装配多个
// preparedNode 平台变体）；不传时执行完整的独立构建。确定性验收不得复用工件。
export async function buildRuntime({ outputDirectory = DEFAULT_OUTPUT, preparedNode = null, bundles = null } = {}) {
  const destination = path.resolve(outputDirectory);
  if (destination === ROOT || destination === path.dirname(destination) || existsSync(path.join(destination, ".git"))) {
    throw new Error("Refusing to replace a repository or filesystem root");
  }
  if (existsSync(destination) && (await readdir(destination)).length) {
    const previous = path.join(destination, "runtime-manifest.json");
    if (!existsSync(previous) || (await json(previous)).entrypoint !== "worker.mjs") {
      throw new Error("Refusing to replace a directory without a Pi runtime manifest");
    }
  }
  const inputs = await validateRuntimeInputs();
  const artifact = bundles ?? await buildRuntimeBundles(inputs);
  // 每个输出目录单独装配：平台 license / notices / manifest 不回写共享工件。
  const content = new Map(artifact.content);

  const node = { minVersion: "22.19.0", supportedMajors: [22, 24], bundled: false };
  if (preparedNode) {
    const { version, target, executable, archiveSha256, licenseFile, licenseBytes } = preparedNode;
    if (!/^24\.\d+\.\d+$/.test(version ?? "") || !Object.hasOwn(NODE_TARGETS, target)
      || executable !== NODE_TARGETS[target].executable || !/^[a-f0-9]{64}$/.test(archiveSha256 ?? "")
      || licenseFile !== `licenses/node@${version}/LICENSE` || !licenseBytes?.length) {
      throw new Error("Invalid prepared Node runtime metadata");
    }
    Object.assign(node, { bundled: true, version, target, executable, archiveSha256, licenseFile });
    content.set(licenseFile, licenseBytes);
  }

  const notice = [
    "Pi runtime third-party notices", "",
    "This directory contains a z-pet worker and bundled third-party JavaScript. esbuild combines and transforms dependency source files; upstream packages are not modified on disk.",
    "The complete license and copyright texts are in licenses/. Source-level legal comments are retained in worker.mjs.LEGAL.txt when emitted by esbuild.",
    node.bundled
      ? `Node.js ${node.version} (${node.target}) is redistributed as the zpet-node application sidecar. Its complete upstream license, including bundled third-party components, is in ${node.licenseFile}. Source: https://nodejs.org/dist/v${node.version}/`
      : "Node.js is not redistributed for this build target.",
    "This inventory covers the Pi resource directory and its bundled Node sidecar, not z-pet's own code, other application dependencies, artwork, fonts, or audio. It does not assign a license to z-pet or authorize public release.", "",
    ...artifact.packages.map((entry) => `${entry.name}@${entry.version}: ${entry.license}\n  ${entry.licenseFiles.join("\n  ")}`),
    "", "Vendored components:",
    ...artifact.vendoredComponents.map((entry) => `${entry.name} (${entry.within}; ${entry.version}): ${entry.license}\n  ${entry.licenseFile}\n  ${entry.source}`), "",
    "OpenAI also ships an ISC license for zod-to-json-schema. That license is retained conservatively even though its modules do not contribute to this worker.", "",
  ].join("\n");
  content.set("THIRD-PARTY-NOTICES.txt", Buffer.from(notice));
  const manifest = {
    schemaVersion: 1, protocolVersion: PROTOCOL_VERSION, catalogProtocolVersion: CATALOG_PROTOCOL_VERSION, operationProtocolVersion: OPERATION_PROTOCOL_VERSION, sdkVersion: SDK_VERSION, entrypoint: "worker.mjs",
    platform: preparedNode ? NODE_TARGETS[preparedNode.target].platform : process.platform, node,
    build: { tool: "esbuild", version: esbuildVersion, packageLockSha256: sha256(inputs.lockBytes), sourceSha256: artifact.sourceHashes },
    packages: artifact.packages, vendoredComponents: artifact.vendoredComponents,
    files: Object.fromEntries([...content].sort(([a], [b]) => a.localeCompare(b)).map(([filename, bytes]) => [filename, { sha256: sha256(bytes), bytes: bytes.length }])),
  };
  content.set("runtime-manifest.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));

  // Build in a sibling directory so a failed build cannot leave partial resources.
  const staging = `${destination}.building-${process.pid}`;
  await mkdir(path.dirname(destination), { recursive: true });
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging);
  try {
    for (const [filename, bytes] of content) {
      await mkdir(path.dirname(path.join(staging, filename)), { recursive: true });
      await writeFile(path.join(staging, filename), bytes);
    }
    await rm(destination, { recursive: true, force: true });
    await rename(staging, destination);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return { directory: destination, manifest, bytes: [...content.values()].reduce((total, bytes) => total + bytes.length, 0), bundles: artifact };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--out-dir")) throw new Error("Usage: node ops/pi/build-runtime.mjs [--out-dir DIRECTORY]");
  const preparedNode = await prepareNodeRuntime({ allowDownload: true });
  const result = await buildRuntime({ outputDirectory: args[1], preparedNode });
  console.log(`Pi ${result.manifest.sdkVersion}: ${result.manifest.packages.length} packages, ${result.bytes} bytes -> ${result.directory}`);
}
