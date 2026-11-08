import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { compareSnapshots, diffCollection, readRepositorySnapshot, runUpstreamCheck, stableJson } from "./upstream-check.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("Pi upstream maintenance check", () => {
  it("reports deterministic collection additions, removals and changes", () => {
    const previous = [{ id: "kept", version: "1" }, { id: "removed", version: "1" }];
    const next = [{ id: "kept", version: "2" }, { id: "added", version: "1" }];
    expect(diffCollection(previous, next)).toEqual({
      added: [{ key: "added", value: { id: "added", version: "1" } }],
      removed: [{ key: "removed", value: { id: "removed", version: "1" } }],
      changed: [{ key: "kept", previous: { id: "kept", version: "1" }, next: { id: "kept", version: "2" } }],
    });
  });

  it("compares version, catalog, API, endpoint, artifact and license sections", async () => {
    const baseline = await readRepositorySnapshot(ROOT);
    const candidate = structuredClone(baseline);
    candidate.versions.sdkVersion = "1.4.0";
    candidate.catalog.models = [{ id: "new-model", provider: "fixture", api: "responses" }];
    candidate.apis = [{ id: "responses", provider: "fixture" }];
    candidate.endpoints = [{ id: "fixture", url: "https://fixture.example/v1" }];
    candidate.artifacts.packages = [{ name: "fixture", version: "1.0.0", integrity: "sha512-fixture" }];
    candidate.licenses.packages = [{ name: "fixture", version: "1.0.0", license: "MIT" }];
    const difference = compareSnapshots(baseline, candidate);
    expect(difference.changed).toBe(true);
    expect(difference.versions.fields).toContainEqual(expect.objectContaining({ key: "sdkVersion", next: "1.4.0" }));
    expect(difference.catalog.models.added[0].key).toBe("new-model");
    expect(difference.apis.added[0].key).toBe("responses");
    expect(difference.endpoints.added[0].key).toBe("fixture");
    expect(difference.artifacts.packages.added[0].key).toBe("fixture");
    expect(difference.licenses.packages.added[0].key).toBe("fixture");
  });

  it("updates a lock only for a valid changed snapshot and never needs model keys", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "z-pet upstream check "));
    temporaryDirectories.push(directory);
    const baseline = await readRepositorySnapshot(ROOT);
    const candidate = structuredClone(baseline);
    candidate.catalog.models = [{ id: "fixture-model", provider: "fixture", api: "responses" }];
    const input = path.join(directory, "candidate.json");
    const lock = path.join(directory, "upstream-lock.json");
    const report = path.join(directory, "report.json");
    await writeFile(input, stableJson(candidate));
    const result = await runUpstreamCheck({ root: ROOT, input, lock, report, updateLock: true });
    expect(result.exitCode).toBe(0);
    expect(result.report.outcome).toBe("changes-detected");
    expect(result.report.automation.modelKeysRequired).toBe(false);
    expect(JSON.parse(await readFile(lock, "utf8")).snapshot.catalog.models).toEqual(candidate.catalog.models);
    expect(JSON.parse(await readFile(report, "utf8"))).toEqual(result.report);
  });

  it("preserves the old lock when the captured input contains credentials", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "z-pet upstream check failure "));
    temporaryDirectories.push(directory);
    const baseline = await readRepositorySnapshot(ROOT);
    const lock = path.join(directory, "upstream-lock.json");
    const input = path.join(directory, "candidate.json");
    await writeFile(lock, stableJson({ schemaVersion: 1, kind: "zpet-pi-upstream-lock", snapshot: baseline }));
    const before = await readFile(lock, "utf8");
    await writeFile(input, stableJson({ ...baseline, apiKey: "must-not-be-read" }));
    const result = await runUpstreamCheck({ root: ROOT, input, lock, updateLock: true });
    expect(result.exitCode).toBe(1);
    expect(result.report.status).toBe("failed");
    expect(result.report.error.message).toContain("credential-bearing field");
    expect(await readFile(lock, "utf8")).toBe(before);
  });

  it("fails closed when the old lock is malformed", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "z-pet upstream check malformed "));
    temporaryDirectories.push(directory);
    const baseline = await readRepositorySnapshot(ROOT);
    const lock = path.join(directory, "upstream-lock.json");
    const input = path.join(directory, "candidate.json");
    const report = path.join(directory, "report.json");
    await writeFile(lock, "{not-json");
    await writeFile(input, stableJson(baseline));
    const result = await runUpstreamCheck({ root: ROOT, input, lock, report, updateLock: true });
    expect(result.exitCode).toBe(1);
    expect(result.report.error.message).toContain("cannot read upstream lock");
    expect(await readFile(lock, "utf8")).toBe("{not-json");
  });

  it("fails closed when the lock envelope schema is unsupported", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "z-pet upstream check schema "));
    temporaryDirectories.push(directory);
    const baseline = await readRepositorySnapshot(ROOT);
    const lock = path.join(directory, "upstream-lock.json");
    const input = path.join(directory, "candidate.json");
    const report = path.join(directory, "nested", "report.json");
    await writeFile(lock, stableJson({ schemaVersion: 2, kind: "zpet-pi-upstream-lock", snapshot: baseline }));
    const before = await readFile(lock, "utf8");
    await writeFile(input, stableJson(baseline));
    const result = await runUpstreamCheck({ root: ROOT, input, lock, report, updateLock: true });
    expect(result.exitCode).toBe(1);
    expect(result.report.error.message).toContain("unsupported snapshot schemaVersion: 2");
    expect(await readFile(lock, "utf8")).toBe(before);
    expect(JSON.parse(await readFile(report, "utf8"))).toEqual(result.report);
  });

  it("does not rewrite the lock or report a PR candidate when there are no changes", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "z-pet upstream check unchanged "));
    temporaryDirectories.push(directory);
    const baseline = await readRepositorySnapshot(ROOT);
    const lock = path.join(directory, "upstream-lock.json");
    const input = path.join(directory, "candidate.json");
    await writeFile(lock, stableJson({ schemaVersion: 1, kind: "zpet-pi-upstream-lock", snapshot: baseline }));
    const before = await readFile(lock, "utf8");
    await writeFile(input, stableJson(baseline));
    const result = await runUpstreamCheck({ root: ROOT, input, lock, updateLock: true });
    expect(result.report.outcome).toBe("no-change");
    expect(result.report.summary.noRepeatedPr).toBe(true);
    expect(result.report.lock.updated).toBe(false);
    expect(await readFile(lock, "utf8")).toBe(before);
  });
});
