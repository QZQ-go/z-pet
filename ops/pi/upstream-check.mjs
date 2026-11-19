import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getBuiltinModelDataGeneratedAt, getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DEFAULT_LOCK = path.join(ROOT, "ops/pi/upstream-lock.json");
const SCHEMA_VERSION = 1;
const CREDENTIAL_FIELD = /^(?:key|token|model[-_]?key|modelKey|api[-_]?key|apiKey|access[-_]?token|accessToken|refresh[-_]?token|refreshToken|id[-_]?token|idToken|client[-_]?secret|clientSecret|secret|password|authorization|credential|credentials|bearer)$/i;

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const clone = (value) => JSON.parse(JSON.stringify(value));

function sortObject(value) {
  if (Array.isArray(value)) return value.map(sortObject);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortObject(value[key])]));
}

export function stableJson(value) {
  return `${JSON.stringify(sortObject(value), null, 2)}\n`;
}

function collectionKey(value, index) {
  if (!isObject(value)) return String(value);
  return String(value.id ?? value.name ?? value.provider ?? value.path ?? value.file ?? value.target ?? index);
}

function normalizeCollection(value, label) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  const result = value.map((entry) => clone(entry));
  const seen = new Set();
  for (let index = 0; index < result.length; index += 1) {
    const key = collectionKey(result[index], index);
    if (seen.has(key)) throw new Error(`${label} contains duplicate entry ${key}`);
    seen.add(key);
  }
  return result.sort((a, b) => collectionKey(a, 0).localeCompare(collectionKey(b, 0)));
}

function assertNoCredentials(value, location = "input") {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoCredentials(entry, `${location}[${index}]`));
    return;
  }
  if (!isObject(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    if (CREDENTIAL_FIELD.test(key)) throw new Error(`credential-bearing field is not allowed: ${location}.${key}`);
    assertNoCredentials(entry, `${location}.${key}`);
  }
}

function normalizeVersions(value) {
  const versions = isObject(value) ? value : {};
  return {
    sdkVersion: versions.sdkVersion ?? versions.piVersion ?? null,
    packageLockVersion: versions.packageLockVersion ?? null,
    packages: normalizeCollection(versions.packages, "versions.packages"),
    ...Object.fromEntries(Object.entries(versions)
      .filter(([key]) => !["sdkVersion", "piVersion", "packageLockVersion", "packages"].includes(key))
      .map(([key, entry]) => [key, clone(entry)])),
  };
}

function normalizeCatalog(value) {
  const catalog = isObject(value) ? value : {};
  return {
    source: catalog.source ?? null,
    sdkVersion: catalog.sdkVersion ?? null,
    generatedAt: catalog.generatedAt ?? null,
    etag: catalog.etag ?? null,
    lastModified: catalog.lastModified ?? null,
    providers: normalizeCollection(catalog.providers, "catalog.providers"),
    models: normalizeCollection(catalog.models, "catalog.models"),
    ...Object.fromEntries(Object.entries(catalog)
      .filter(([key]) => !["source", "sdkVersion", "generatedAt", "etag", "lastModified", "providers", "models"].includes(key))
      .map(([key, entry]) => [key, clone(entry)])),
  };
}

function normalizeSnapshot(value) {
  if (!isObject(value)) throw new Error("snapshot must be a JSON object");
  assertNoCredentials(value);
  if (value.schemaVersion !== undefined && value.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`unsupported snapshot schemaVersion: ${String(value.schemaVersion)}`);
  }
  const source = isObject(value.snapshot) ? value.snapshot : value;
  if (source.schemaVersion !== undefined && source.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`unsupported snapshot schemaVersion: ${String(source.schemaVersion)}`);
  }
  const artifacts = isObject(source.artifacts) ? source.artifacts : {};
  const licenses = isObject(source.licenses) ? source.licenses : {};
  return {
    versions: normalizeVersions(source.versions ?? (source.version ? { sdkVersion: source.version } : {})),
    catalog: normalizeCatalog(source.catalog),
    apis: normalizeCollection(source.apis ?? source.api, "apis"),
    endpoints: normalizeCollection(source.endpoints, "endpoints"),
    artifacts: {
      packages: normalizeCollection(artifacts.packages, "artifacts.packages"),
      files: normalizeCollection(artifacts.files, "artifacts.files"),
      nodeTargets: normalizeCollection(artifacts.nodeTargets ?? artifacts.targets, "artifacts.nodeTargets"),
      vendoredComponents: normalizeCollection(artifacts.vendoredComponents, "artifacts.vendoredComponents"),
      ...Object.fromEntries(Object.entries(artifacts)
        .filter(([key]) => !["packages", "files", "nodeTargets", "targets", "vendoredComponents"].includes(key))
        .map(([key, entry]) => [key, clone(entry)])),
    },
    licenses: {
      packages: normalizeCollection(licenses.packages, "licenses.packages"),
      files: normalizeCollection(licenses.files, "licenses.files"),
      vendoredComponents: normalizeCollection(licenses.vendoredComponents, "licenses.vendoredComponents"),
      ...Object.fromEntries(Object.entries(licenses)
        .filter(([key]) => !["packages", "files", "vendoredComponents"].includes(key))
        .map(([key, entry]) => [key, clone(entry)])),
    },
  };
}

function mapCollection(entries) {
  return new Map(entries.map((entry, index) => [collectionKey(entry, index), entry]));
}

export function diffCollection(previous = [], next = []) {
  const oldMap = mapCollection(previous);
  const newMap = mapCollection(next);
  const added = [];
  const removed = [];
  const changed = [];
  for (const [key, value] of newMap) {
    if (!oldMap.has(key)) added.push({ key, value });
    else if (stableJson(oldMap.get(key)) !== stableJson(value)) changed.push({ key, previous: oldMap.get(key), next: value });
  }
  for (const [key, value] of oldMap) if (!newMap.has(key)) removed.push({ key, value });
  return { added, removed, changed };
}

function diffObject(previous, next) {
  const keys = [...new Set([...Object.keys(previous ?? {}), ...Object.keys(next ?? {})])].sort();
  const changed = [];
  for (const key of keys) {
    const oldValue = previous?.[key];
    const newValue = next?.[key];
    if (stableJson(oldValue) !== stableJson(newValue)) changed.push({ key, previous: oldValue ?? null, next: newValue ?? null });
  }
  return changed;
}

function hasDiff(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (!isObject(value)) return false;
  return Object.values(value).some((entry) => hasDiff(entry));
}

export function compareSnapshots(previous, next) {
  const versions = {
    fields: diffObject(previous.versions, next.versions),
    packages: diffCollection(previous.versions.packages, next.versions.packages),
  };
  const catalog = {
    fields: diffObject({ ...previous.catalog, providers: undefined, models: undefined }, { ...next.catalog, providers: undefined, models: undefined }),
    providers: diffCollection(previous.catalog.providers, next.catalog.providers),
    models: diffCollection(previous.catalog.models, next.catalog.models),
  };
  const artifacts = {
    fields: diffObject({ ...previous.artifacts, packages: undefined, files: undefined, nodeTargets: undefined, vendoredComponents: undefined }, { ...next.artifacts, packages: undefined, files: undefined, nodeTargets: undefined, vendoredComponents: undefined }),
    packages: diffCollection(previous.artifacts.packages, next.artifacts.packages),
    files: diffCollection(previous.artifacts.files, next.artifacts.files),
    nodeTargets: diffCollection(previous.artifacts.nodeTargets, next.artifacts.nodeTargets),
    vendoredComponents: diffCollection(previous.artifacts.vendoredComponents, next.artifacts.vendoredComponents),
  };
  const licenses = {
    fields: diffObject({ ...previous.licenses, packages: undefined, files: undefined, vendoredComponents: undefined }, { ...next.licenses, packages: undefined, files: undefined, vendoredComponents: undefined }),
    packages: diffCollection(previous.licenses.packages, next.licenses.packages),
    files: diffCollection(previous.licenses.files, next.licenses.files),
    vendoredComponents: diffCollection(previous.licenses.vendoredComponents, next.licenses.vendoredComponents),
  };
  const apis = diffCollection(previous.apis, next.apis);
  const endpoints = diffCollection(previous.endpoints, next.endpoints);
  const sections = { versions, catalog, apis, endpoints, artifacts, licenses };
  const changed = Object.values(sections).some((section) => hasDiff(section));
  return { ...sections, changed };
}

async function readJson(filename) {
  return JSON.parse(await readFile(filename, "utf8"));
}

export async function readRepositorySnapshot(root = ROOT) {
  const [packageLock, inventory, nodeLock] = await Promise.all([
    readJson(path.join(root, "package-lock.json")),
    readJson(path.join(root, "ops/pi/third-party/runtime-dependencies.json")),
    readJson(path.join(root, "ops/pi/node-runtime.lock.json")),
  ]);
  const packages = inventory.packages.map((entry) => {
    const lockEntry = packageLock.packages[`node_modules/${entry.name}`] ?? {};
    return {
      name: entry.name,
      version: lockEntry.version ?? entry.version,
      license: entry.license ?? lockEntry.license ?? null,
      integrity: lockEntry.integrity ?? entry.integrity ?? null,
      resolved: lockEntry.resolved ?? null,
    };
  });
  const sdkVersion = packages.find((entry) => entry.name === "@earendil-works/pi-ai")?.version ?? null;
  const providerIds = getBuiltinProviders();
  const generatedAt = getBuiltinModelDataGeneratedAt();
  const chatModelCount = providerIds.reduce((count, providerId) =>
    count + getBuiltinModels(providerId).filter((model) => model?.type === "chat").length, 0);
  return normalizeSnapshot({
    versions: { sdkVersion, packageLockVersion: packageLock.lockfileVersion, packages },
    catalog: {
      source: "Pi generated built-in catalog", sdkVersion,
      generatedAt: generatedAt === undefined ? null : new Date(generatedAt).toISOString(),
      providerCount: providerIds.length, chatModelCount,
    },
    apis: [{ id: "openai-completions", owner: "Pi", support: "compatible-text" }],
    endpoints: [{ id: "connection-supplied", profile: "custom-compatible", authPolicy: "connection-scoped-api-key-or-keyless" }],
    artifacts: {
      packages,
      nodeTargets: Object.entries(nodeLock.targets ?? {}).map(([target, entry]) => ({ target, archive: entry.archive, sha256: entry.sha256 })),
      vendoredComponents: inventory.vendoredComponents ?? [],
    },
    licenses: {
      packages: inventory.packages.map(({ name, version, license, integrity, licenseOverride, licenseSource, attributionFiles }) => ({ name, version, license, integrity, licenseOverride: licenseOverride ?? null, licenseSource: licenseSource ?? null, attributionFiles: attributionFiles ?? [] })),
      vendoredComponents: inventory.vendoredComponents ?? [],
    },
  });
}

async function readLock(filename, fallback) {
  if (!existsSync(filename)) return fallback;
  const lock = await readJson(filename);
  return normalizeSnapshot(lock);
}

function emptyDiff(section) {
  return !hasDiff(section);
}

export function buildReport({ previous, next, inputSha256, lockUpdated = false, error = null }) {
  const diff = error ? null : compareSnapshots(previous, next);
  const changed = Boolean(diff?.changed);
  const section = (oldValue, newValue, difference) => difference ? { previous: oldValue, next: newValue, ...difference } : null;
  return {
    schemaVersion: SCHEMA_VERSION,
    kind: "zpet-pi-upstream-check",
    status: error ? "failed" : "ok",
    outcome: error ? "failed" : changed ? "changes-detected" : "no-change",
    inputSha256: inputSha256 ?? null,
    previousSha256: previous ? sha256(stableJson(previous)) : null,
    candidateSha256: next ? sha256(stableJson(next)) : null,
    lock: { updated: lockUpdated, preservedOnFailure: true },
    versions: section(previous?.versions, next?.versions, diff?.versions),
    catalog: section(previous?.catalog, next?.catalog, diff?.catalog),
    api: section(previous?.apis, next?.apis, diff?.apis),
    endpoints: section(previous?.endpoints, next?.endpoints, diff?.endpoints),
    artifacts: section(previous?.artifacts, next?.artifacts, diff?.artifacts),
    licenses: section(previous?.licenses, next?.licenses, diff?.licenses),
    summary: {
      changed,
      noRepeatedPr: !changed,
      changedSections: diff ? Object.entries(diff).filter(([key, value]) => key !== "changed" && !emptyDiff(value)).map(([key]) => key) : [],
    },
    automation: {
      candidatePullRequest: { enabled: false, reason: "CI write permission is not configured; review the report and run the manual command." },
      manualCommand: "node ops/pi/upstream-check.mjs --input <fixed-candidate.json> --report <report.json> --update-lock",
      modelKeysRequired: false,
    },
    error: error ? { message: String(error.message ?? error) } : null,
  };
}

async function writeLock(filename, snapshot) {
  const resolved = path.resolve(filename);
  await mkdir(path.dirname(resolved), { recursive: true });
  const temporary = `${resolved}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await writeFile(temporary, stableJson({ schemaVersion: SCHEMA_VERSION, kind: "zpet-pi-upstream-lock", snapshot }), "utf8");
    await rename(temporary, resolved);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function writeReport(filename, contents) {
  const resolved = path.resolve(filename);
  await mkdir(path.dirname(resolved), { recursive: true });
  await writeFile(resolved, contents, "utf8");
}

function parseArgs(argv) {
  const options = { lock: DEFAULT_LOCK, report: null, input: null, format: "json", updateLock: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--update-lock") { options.updateLock = true; continue; }
    if (["--input", "--candidate", "--lock", "--report", "--format"].includes(arg)) {
      const value = argv[++index];
      if (!value) throw new Error(`${arg} requires a value`);
      if (arg === "--input" || arg === "--candidate") options.input = value;
      else if (arg === "--lock") options.lock = value;
      else if (arg === "--report") options.report = value;
      else options.format = value;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  if (!options.input) throw new Error("--input <fixed-candidate.json> is required");
  if (!['json', 'markdown'].includes(options.format)) throw new Error("--format must be json or markdown");
  return options;
}

function markdownReport(report) {
  const lines = [
    `# Pi upstream check`, "", `- Status: **${report.status}**`, `- Outcome: **${report.outcome}**`,
    `- Input SHA-256: \`${report.inputSha256 ?? "n/a"}\``, `- Lock updated: **${report.lock.updated ? "yes" : "no"}**`, "",
    "| Area | Changed |", "| --- | ---: |",
    ...report.summary.changedSections.map((section) => `| ${section} | yes |`),
    ...(report.summary.changedSections.length ? [] : ["| (none) | no |"]), "",
    "## Automation", "", "Candidate PR: disabled (CI write permission is not configured).", "", `Manual command: \`${report.automation.manualCommand}\``, "",
  ];
  if (report.error) lines.push(`Error: ${report.error.message}`, "");
  lines.push("```json", JSON.stringify(report, null, 2), "```", "");
  return lines.join("\n");
}

export async function runUpstreamCheck({ input, lock = DEFAULT_LOCK, report = null, format = "json", updateLock = false, root = ROOT } = {}) {
  const repositorySnapshot = await readRepositorySnapshot(root);
  let previous = repositorySnapshot;
  let baselineError = null;
  try {
    previous = await readLock(path.resolve(root, lock), repositorySnapshot);
  } catch (error) {
    baselineError = error;
  }
  let next;
  let inputSha256;
  if (baselineError) {
    const output = buildReport({ previous, inputSha256, error: new Error(`cannot read upstream lock: ${baselineError.message}`) });
    if (report) await writeReport(path.resolve(root, report), format === "markdown" ? markdownReport(output) : stableJson(output));
    return { report: output, exitCode: 1 };
  }
  try {
    const bytes = await readFile(path.resolve(root, input));
    inputSha256 = sha256(bytes);
    next = normalizeSnapshot(JSON.parse(bytes.toString("utf8")));
  } catch (error) {
    const output = buildReport({ previous, inputSha256, error });
    if (report) await writeReport(path.resolve(root, report), format === "markdown" ? markdownReport(output) : stableJson(output));
    return { report: output, exitCode: 1 };
  }
  const diff = compareSnapshots(previous, next);
  let lockUpdated = false;
  if (updateLock && diff.changed) {
    try {
      await writeLock(path.resolve(root, lock), next);
      lockUpdated = true;
    } catch (error) {
      const output = buildReport({ previous, next, inputSha256, error: new Error(`cannot update upstream lock: ${error.message}`) });
      if (report) await writeReport(path.resolve(root, report), format === "markdown" ? markdownReport(output) : stableJson(output));
      return { report: output, exitCode: 1 };
    }
  }
  const output = buildReport({ previous, next, inputSha256, lockUpdated });
  if (report) await writeReport(path.resolve(root, report), format === "markdown" ? markdownReport(output) : stableJson(output));
  return { report: output, exitCode: 0 };
}

export function usage() {
  return [
    "Usage: node ops/pi/upstream-check.mjs --input <fixed-candidate.json> [options]",
    "",
    "Options:",
    "  --input, --candidate FILE  Read a captured, deterministic upstream snapshot (no network).",
    "  --lock FILE                Lock file to compare/update (default: ops/pi/upstream-lock.json).",
    "  --report FILE              Write deterministic JSON or Markdown report.",
    "  --format json|markdown     Report format (default: json).",
    "  --update-lock              Atomically update the lock only after input validation succeeds.",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(usage());
    } else {
      const result = await runUpstreamCheck(options);
      const text = options.format === "markdown" ? markdownReport(result.report) : stableJson(result.report);
      if (options.report) console.log(`Pi upstream check: ${result.report.outcome}; report: ${path.resolve(options.report)}`);
      else process.stdout.write(text);
      if (result.exitCode) process.exitCode = result.exitCode;
    }
  } catch (error) {
    console.error(`Pi upstream check failed: ${error.message}`);
    console.error(usage());
    process.exitCode = 1;
  }
}
