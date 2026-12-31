import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs, runCommand } from "./pet-control.mjs";

/**
 * ZP-2026-0155 管理 CLI 契约测试。用临时目录伪造实例描述与管理交换区，
 * 通过 deps 注入进程存活判断与读 job 桩；响应文件由测试按投递到达情况写入。
 */

let baseDirectory;

beforeEach(async () => {
  baseDirectory = await fsp.mkdtemp(path.join(os.tmpdir(), "pet-control-test-"));
});

afterEach(async () => {
  await fsp.rm(baseDirectory, { recursive: true, force: true });
});

const RUNNING_PID = 999999;
const INSTANCE_ID = "instance-test1234";

async function createInstance({ withManagement = true, managementCommands, packageOperations = ["install", "upgrade", "restore"] } = {}) {
  const root = path.join(baseDirectory, "com.qzq.zpet");
  const jobsDirectory = path.join(root, "install-jobs");
  const managementRoot = path.join(root, "management");
  await fsp.mkdir(path.join(jobsDirectory, "jobs"), { recursive: true });
  await fsp.mkdir(path.join(managementRoot, "inbox"), { recursive: true });
  await fsp.mkdir(path.join(managementRoot, "responses"), { recursive: true });
  await fsp.mkdir(path.join(managementRoot, "receipts"), { recursive: true });
  await fsp.writeFile(path.join(jobsDirectory, "instance-id"), INSTANCE_ID);

  const commands = managementCommands ?? ["suite-list", "suite-show", "suite-delete-preview"];
  const descriptor = {
    schemaVersion: 1,
    protocolVersion: 1,
    instanceId: INSTANCE_ID,
    identifier: "com.qzq.zpet",
    appVersion: "0.2.1",
    pid: RUNNING_PID,
    execPath: "/usr/local/bin/z-pet",
    dropDirectory: path.join(jobsDirectory, "drop"),
    jobsDirectory: path.join(jobsDirectory, "jobs"),
    packageOperations,
    updatedAt: Date.now(),
    ...(withManagement
      ? {
        management: {
          protocolVersion: 1,
          runEpoch: 5,
          commands,
          instanceId: INSTANCE_ID,
          inboxDirectory: path.join(managementRoot, "inbox"),
          responsesDirectory: path.join(managementRoot, "responses"),
          receiptsDirectory: path.join(managementRoot, "receipts"),
        },
      }
      : {}),
  };
  await fsp.writeFile(path.join(jobsDirectory, "instance.json"), JSON.stringify(descriptor));
  return { root, managementRoot, descriptor };
}

function createDeps(overrides = {}) {
  return {
    isRunning: () => true,
    pollMs: 5,
    ...overrides,
  };
}

/** 统一附加 --base，让实例扫描只看到本测试的临时目录。 */
function argvWithBase(argv) {
  return [...argv, "--base", baseDirectory];
}

/** 等待 inbox 出现投递后写响应文件，模拟运行中的应用。 */
async function respondToQuery(managementRoot, responseFactory, { epochGuard = 5 } = {}) {
  const inbox = path.join(managementRoot, "inbox");
  for (let attempt = 0; attempt < 500; attempt += 1) {
    let entries;
    try {
      entries = await fsp.readdir(inbox);
    } catch {
      entries = [];
    }
    if (entries.length > 0) {
      const requestId = entries[0];
      let requestBytes;
      try {
        requestBytes = await fsp.readFile(path.join(inbox, requestId, "request.json"));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await new Promise((resolve) => setTimeout(resolve, 5));
        continue;
      }
      const request = JSON.parse(requestBytes.toString("utf8"));
      if (request.runEpoch !== epochGuard) throw new Error("epoch mismatch in request");
      const response = responseFactory(request);
      const temporary = path.join(managementRoot, "responses", `${requestId}.tmp`);
      await fsp.writeFile(temporary, JSON.stringify(response));
      await fsp.rename(temporary, path.join(managementRoot, "responses", `${requestId}.json`));
      return { request, requestId };
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("query request never arrived");
}

describe("parseArgs", () => {
  it("parses query commands and validates write preconditions", () => {
    const list = parseArgs(["suites", "list", "--instance", INSTANCE_ID]);
    expect(list).toMatchObject({ command: "suites", subcommand: "list", instanceId: INSTANCE_ID });

    const preview = parseArgs(["suites", "delete", "suite-x", "--instance", INSTANCE_ID]);
    expect(preview).toMatchObject({ subcommand: "delete", target: "suite-x", apply: false });

    const apply = parseArgs([
      "suites", "delete", "suite-x", "--instance", INSTANCE_ID,
      "--apply", "--expected-revision", "12", "--operation-id", "op-1",
    ]);
    expect(apply).toMatchObject({ apply: true, expectedRevision: 12, operationId: "op-1" });

    const activate = parseArgs([
      "suites", "activate", "suite-x", "--instance", INSTANCE_ID, "--operation-id", "op-2",
    ]);
    expect(activate).toMatchObject({ subcommand: "activate", operationId: "op-2" });

    const upgrade = parseArgs([
      "suites", "upgrade", "suite-x", "--package", "/tmp/new.zpet", "--instance", INSTANCE_ID,
      "--apply", "--expected-revision", "14", "--operation-id", "op-up", "--wait",
    ]);
    expect(upgrade).toMatchObject({ subcommand: "upgrade", target: "suite-x", packagePath: "/tmp/new.zpet", expectedRevision: 14, operationId: "op-up" });
    const restore = parseArgs([
      "suites", "restore", "suite-x", "--instance", INSTANCE_ID,
      "--apply", "--expected-revision", "15", "--operation-id", "op-restore",
    ]);
    expect(restore).toMatchObject({ subcommand: "restore", target: "suite-x", expectedRevision: 15, operationId: "op-restore" });
  });

  it("rejects malformed invocations with invalid-arguments", () => {
    expect(() => parseArgs([])).toThrow("invalid-arguments");
    expect(() => parseArgs(["suites", "rename", "x", "--instance", INSTANCE_ID])).toThrow("invalid-arguments");
    expect(() => parseArgs(["suites", "show", "--instance", INSTANCE_ID])).toThrow("invalid-arguments");
    expect(() => parseArgs(["suites", "delete", "suite x", "--instance", INSTANCE_ID])).toThrow("invalid-arguments");
    expect(() => parseArgs(["suites", "activate", "suite-x", "--instance", INSTANCE_ID])).toThrow("invalid-arguments");
    expect(() => parseArgs(["suites", "delete", "suite-x", "--instance", INSTANCE_ID, "--apply"])).toThrow("invalid-arguments");
    expect(() => parseArgs(["suites", "upgrade", "suite-x", "--instance", INSTANCE_ID, "--apply", "--expected-revision", "2", "--operation-id", "op-1"])).toThrow("invalid-arguments");
    expect(() => parseArgs(["status", "op-1", "--instance", INSTANCE_ID])).toThrow("invalid-arguments");
    expect(() => parseArgs(["status", "op-1", "--kind", "other", "--instance", INSTANCE_ID])).toThrow("invalid-arguments");
    expect(() => parseArgs(["suites", "list", "--instance", INSTANCE_ID, "--unknown"])).toThrow("invalid-arguments");
  });
});

describe("runCommand instances", () => {
  it("lists instances with management capability and marks unsupported ones", async () => {
    await createInstance({ withManagement: true });
    const report = await runCommand(argvWithBase(["instances"]), createDeps());

    expect(report.ok).toBe(true);
    expect(report.instances).toHaveLength(1);
    expect(report.instances[0]).toMatchObject({
      instanceId: INSTANCE_ID,
      identifier: "com.qzq.zpet",
      running: true,
    });
    expect(report.instances[0].management).toMatchObject({
      protocolVersion: 1,
      runEpoch: 5,
      commands: ["suite-list", "suite-show", "suite-delete-preview"],
    });
  });

  it("reports unsupported management for install-only instances", async () => {
    await createInstance({ withManagement: false });
    const report = await runCommand(
      argvWithBase(["suites", "list", "--instance", INSTANCE_ID]),
      createDeps(),
    );

    expect(report).toMatchObject({
      ok: false,
      code: "unsupported-protocol",
      exitCode: 1,
    });
  });
});

describe("runCommand external upgrade", () => {
  it.each(["delete", "restore", "upgrade"])("rejects %s of the built-in pet before delivery", async (command) => {
    const { managementRoot } = await createInstance();
    const installCommand = vi.fn();
    const result = await runCommand(argvWithBase([
      "suites", command, "default-suite", "--instance", INSTANCE_ID,
      "--apply", "--expected-revision", "17", "--operation-id", "op-protected",
      ...(command === "upgrade" ? ["--package", "/tmp/package.zpet"] : []),
    ]), createDeps({ installCommand }));
    expect(result).toMatchObject({ ok: false, code: "suite-protected", exitCode: 1 });
    expect(installCommand).not.toHaveBeenCalled();
    expect(await fsp.readdir(path.join(managementRoot, "inbox"))).toEqual([]);
  });

	it("routes an explicit target upgrade into the app-owned install job protocol", async () => {
		await createInstance({ withManagement: false });
		const installCommand = vi.fn(async (argv) => ({
			ok: true,
			code: "ok",
			exitCode: 0,
			operationId: "op-upgrade",
			status: "pending",
			operationKind: "upgrade",
		}));
		const report = await runCommand(argvWithBase([
			"suites", "upgrade", "suite-target", "--package", "/tmp/replacement.zpet",
			"--instance", INSTANCE_ID, "--apply", "--expected-revision", "17", "--operation-id", "op-upgrade",
		]), createDeps({ installCommand }));
		expect(installCommand).toHaveBeenCalledWith(expect.arrayContaining([
			"install", "/tmp/replacement.zpet", "--suite-id", "suite-target", "--expected-revision", "17",
		]), expect.objectContaining({ base: baseDirectory }));
		expect(report).toMatchObject({
			command: "suites upgrade",
			operationKind: "upgrade",
			suiteId: "suite-target",
			install: { status: "pending" },
		});
	});
});

describe("runCommand queries", () => {
  it("shows the query field meanings with --help", async () => {
    const report = await runCommand(["--help"]);
    expect(report).toMatchObject({ ok: true, exitCode: 0 });
    expect(report.help).toContain("currentVersion");
    expect(report.help).toContain("appearanceSlotCount");
  });

  it.each([
    { assetCount: 6 },
    { assetCount: 6, appearanceSlotCount: 6, currentVersion: "0.2.0" },
  ])("forwards suite-list summaries with fields %j", async (fields) => {
    const suite = { suiteId: "suite-a", name: "A", ...fields };
    const result = { status: "ready", revision: 7, coverage: "full", suites: [suite] };
    const { managementRoot } = await createInstance();
    const responding = respondToQuery(managementRoot, () => ({
      schemaVersion: 1,
      instanceId: INSTANCE_ID,
      command: "suite-list",
      status: "ok",
      code: "ok",
      result,
    }));

    const report = await runCommand(
      argvWithBase(["suites", "list", "--instance", INSTANCE_ID]),
      createDeps(),
    );
    const { request } = await responding;

    expect(request).toMatchObject({
      schemaVersion: 1,
      command: "suite-list",
      instanceId: INSTANCE_ID,
      runEpoch: 5,
    });
    expect(report).toMatchObject({
      ok: true,
      code: "ok",
      exitCode: 0,
      command: "suites list",
      instanceId: INSTANCE_ID,
    });
    expect(report.result).toEqual(result);
  });

  it("maps failed query responses to exit code 1 with the server code", async () => {
    const { managementRoot } = await createInstance();
    const responding = respondToQuery(managementRoot, () => ({
      schemaVersion: 1,
      instanceId: INSTANCE_ID,
      command: "suite-show",
      status: "failed",
      code: "suite-not-found",
      result: { revision: 3 },
    }));

    const report = await runCommand(
argvWithBase(["suites", "show", "ghost", "--instance", INSTANCE_ID]),
      createDeps(),
    );
    await responding;

    expect(report).toMatchObject({
      ok: false,
      code: "suite-not-found",
      exitCode: 1,
    });
  });

  it("returns response-timeout when the app never answers", async () => {
    await createInstance();
    const report = await runCommand(
argvWithBase(["suites", "list", "--instance", INSTANCE_ID, "--timeout", "0.05"]),
      createDeps(),
    );

    expect(report).toMatchObject({ ok: false, code: "response-timeout", exitCode: 1 });
    expect(report.requestId).toMatch(/^q-/);
  });

  it("returns instance-unavailable when the target process is gone", async () => {
    await createInstance();
    const report = await runCommand(
argvWithBase(["suites", "list", "--instance", INSTANCE_ID]),
      createDeps({ isRunning: () => false }),
    );

    expect(report).toMatchObject({ ok: false, code: "instance-unavailable", exitCode: 1 });
  });

  it("rejects commands the instance has not published with unsupported-command", async () => {
    await createInstance({ managementCommands: ["suite-list"] });
    const report = await runCommand(
argvWithBase(["suites", "show", "suite-x", "--instance", INSTANCE_ID]),
      createDeps(),
    );

    expect(report).toMatchObject({
      ok: false,
      code: "unsupported-command",
      exitCode: 1,
    });
  });

  it("reports write commands as unsupported until the instance publishes them", async () => {
    await createInstance();
    const activate = await runCommand(
argvWithBase(["suites", "activate", "suite-x", "--instance", INSTANCE_ID, "--operation-id", "op-1"]),
      createDeps(),
    );
    expect(activate).toMatchObject({ ok: false, code: "unsupported-command", exitCode: 1 });

    const apply = await runCommand(argvWithBase([
      "suites", "delete", "suite-x", "--instance", INSTANCE_ID,
      "--apply", "--expected-revision", "3", "--operation-id", "op-2",
    ]), createDeps());
    expect(apply).toMatchObject({ ok: false, code: "unsupported-command", exitCode: 1 });
  });

  it("delivers write requests and maps terminal receipts to exit codes", async () => {
    const { managementRoot } = await createInstance({
      managementCommands: ["suite-list", "suite-show", "suite-delete-preview", "suite-activate", "suite-delete"],
    });

    const responding = (async () => {
      const inbox = path.join(managementRoot, "inbox");
      for (let attempt = 0; attempt < 500; attempt += 1) {
        let entries;
        try {
          entries = await fsp.readdir(inbox);
        } catch {
          entries = [];
        }
        if (entries.includes("op-act")) {
          // The operation directory can appear before its ready marker. Wait
          // for request.json instead of rejecting the responder promise early.
          let requestBytes;
          try {
            requestBytes = await fsp.readFile(path.join(inbox, "op-act", "request.json"));
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            await new Promise((resolve) => setTimeout(resolve, 5));
            continue;
          }
          const request = JSON.parse(requestBytes.toString("utf8"));
          const receipts = path.join(managementRoot, "receipts");
          await fsp.writeFile(path.join(receipts, "op-act.json"), JSON.stringify({
            schemaVersion: 1,
            instanceId: INSTANCE_ID,
            command: "suite-activate",
            operationId: "op-act",
            request: { suiteId: request.suiteId },
            status: "committed",
            result: {
              committedRevision: 11,
              previousSuiteId: "suite-old",
              activeSuiteId: request.suiteId,
            },
            receivedAt: "2026-11-01T00:00:00Z",
            updatedAt: "2026-11-01T00:00:01Z",
            completedAt: "2026-11-01T00:00:01Z",
          }));
          return request;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error("write request never arrived");
    })();

    const command = runCommand(argvWithBase([
      "suites", "activate", "suite-x", "--instance", INSTANCE_ID, "--operation-id", "op-act",
    ]), createDeps());
    // Attach both promises immediately so a responder error cannot go
    // unhandled while the command waits for a receipt that will never arrive.
    const [report, request] = await Promise.all([command, responding]);

    expect(request).toMatchObject({
      schemaVersion: 1,
      command: "suite-activate",
      instanceId: INSTANCE_ID,
      runEpoch: 5,
      operationId: "op-act",
      suiteId: "suite-x",
    });
    expect(report).toMatchObject({
      ok: true,
      code: "ok",
      exitCode: 0,
      command: "suites activate",
      operationId: "op-act",
    });
    expect(report.receipt.result).toMatchObject({
      committedRevision: 11,
      previousSuiteId: "suite-old",
    });
  });

  it("submits a suite restore through the management inbox with a pinned revision", async () => {
    const { managementRoot } = await createInstance({
      managementCommands: ["suite-list", "suite-show", "suite-delete-preview", "suite-activate", "suite-delete", "suite-restore"],
    });
    const responding = (async () => {
      const inbox = path.join(managementRoot, "inbox");
      for (let attempt = 0; attempt < 500; attempt += 1) {
        // The operation directory exists before the atomic request rename.
        const payload = await fsp.readFile(path.join(inbox, "op-restore", "request.json"), "utf8").catch(error => {
          if (error.code !== "ENOENT") throw error;
        });
        if (payload !== undefined) {
          const request = JSON.parse(payload);
          await fsp.writeFile(path.join(managementRoot, "receipts", "op-restore.json"), JSON.stringify({
            schemaVersion: 1,
            instanceId: INSTANCE_ID,
            command: "suite-restore",
            operationId: "op-restore",
            request: { suiteId: request.suiteId, expectedRevision: request.expectedRevision },
            status: "committed",
            result: { committedRevision: 16, activeSuiteId: "suite-x", restoredName: "Earlier", restoredVersion: "1.0" },
            receivedAt: "2026-11-21T00:00:00Z",
            updatedAt: "2026-11-21T00:00:01Z",
            completedAt: "2026-11-21T00:00:01Z",
          }));
          return request;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error("restore request never arrived");
    })();

    const command = runCommand(argvWithBase([
      "suites", "restore", "suite-x", "--instance", INSTANCE_ID,
      "--apply", "--expected-revision", "15", "--operation-id", "op-restore",
    ]), createDeps());
    const [report, request] = await Promise.all([command, responding]);
    expect(request).toMatchObject({ command: "suite-restore", suiteId: "suite-x", expectedRevision: 15, operationId: "op-restore" });
    expect(report).toMatchObject({ ok: true, exitCode: 0, operationId: "op-restore", receipt: { result: { restoredName: "Earlier" } } });
  });

  it("returns pending exit code 3 on write timeout with the stable operation id", async () => {
    await createInstance({
      managementCommands: ["suite-list", "suite-activate", "suite-delete"],
    });
    const report = await runCommand(argvWithBase([
      "suites", "delete", "suite-x", "--instance", INSTANCE_ID,
      "--apply", "--expected-revision", "3", "--operation-id", "op-slow",
      "--timeout", "0.05",
    ]), createDeps());

    expect(report).toMatchObject({
      ok: false,
      code: "response-timeout",
      exitCode: 3,
      operationId: "op-slow",
    });
  });

  it("surfaces scan-level write rejections from the response file", async () => {
    const { managementRoot } = await createInstance({
      managementCommands: ["suite-list", "suite-activate", "suite-delete"],
    });

    const rejecting = (async () => {
      const inbox = path.join(managementRoot, "inbox");
      for (let attempt = 0; attempt < 500; attempt += 1) {
        let entries;
        try {
          entries = await fsp.readdir(inbox);
        } catch {
          entries = [];
        }
        if (entries.length > 0) {
          const requestId = entries[0];
          const responses = path.join(managementRoot, "responses");
          await fsp.writeFile(path.join(responses, `${requestId}.json`), JSON.stringify({
            schemaVersion: 1,
            instanceId: INSTANCE_ID,
            command: "suite-activate",
            status: "failed",
            code: "operation-identity-mismatch",
          }));
          return requestId;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error("write request never arrived");
    })();

    const report = await runCommand(argvWithBase([
      "suites", "activate", "suite-x", "--instance", INSTANCE_ID, "--operation-id", "op-mismatch",
    ]), createDeps());
    await rejecting;

    expect(report).toMatchObject({
      ok: false,
      code: "operation-identity-mismatch",
      exitCode: 1,
      operationId: "op-mismatch",
    });
  });
});

describe("runCommand status", () => {
  it("maps management receipt statuses to the contract exit codes", async () => {
    const { managementRoot } = await createInstance();

    const committed = path.join(managementRoot, "receipts", "op-ok.json");
    await fsp.writeFile(committed, JSON.stringify({
      schemaVersion: 1,
      instanceId: INSTANCE_ID,
      command: "suite-activate",
      operationId: "op-ok",
      request: { suiteId: "suite-x" },
      status: "committed",
      receivedAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:01Z",
    }));
    const committedReport = await runCommand(
      argvWithBase(["status", "op-ok", "--kind", "management", "--instance", INSTANCE_ID]),
      createDeps(),
    );
    expect(committedReport).toMatchObject({ ok: true, exitCode: 0, kind: "management" });
    expect(committedReport.receipt.status).toBe("committed");

    const pending = path.join(managementRoot, "receipts", "op-pending.json");
    await fsp.writeFile(pending, JSON.stringify({
      schemaVersion: 1,
      instanceId: INSTANCE_ID,
      command: "suite-delete",
      operationId: "op-pending",
      request: { suiteId: "suite-x", expectedRevision: 3 },
      status: "running",
      receivedAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:01Z",
    }));
    const pendingReport = await runCommand(
      argvWithBase(["status", "op-pending", "--kind", "management", "--instance", INSTANCE_ID]),
      createDeps(),
    );
    expect(pendingReport).toMatchObject({ ok: false, exitCode: 3, kind: "management" });

    const missing = await runCommand(
      argvWithBase(["status", "op-none", "--kind", "management", "--instance", INSTANCE_ID]),
      createDeps(),
    );
    expect(missing).toMatchObject({ ok: false, code: "receipt-not-found", exitCode: 3 });
  });

  it("delegates install status to the install protocol", async () => {
    await createInstance();
    const readJob = async ({ operationId }) => ({
      schemaVersion: 1,
      operationId,
      requestId: `install-${operationId}`,
      instanceId: INSTANCE_ID,
      origin: "external",
      sourceKind: "zpet",
      payloadSha256: "a".repeat(64),
      payloadBytes: 10,
      contentPolicyVersion: 1,
      plannedSuiteId: "ext-1",
      packageInstanceId: "install-ext-1",
      status: "committed",
      attempt: 1,
      result: {
        suiteId: "suite-installed",
        suiteName: "Installed",
        assetCount: 2,
        committedRevision: 4,
      },
      createdAt: 1,
      updatedAt: 2,
    });

    const report = await runCommand(
      argvWithBase(["status", "op-inst", "--kind", "install", "--instance", INSTANCE_ID]),
      createDeps({ readJob }),
    );

    expect(report).toMatchObject({
      ok: true,
      exitCode: 0,
      kind: "install",
      status: "committed",
      suiteId: "suite-installed",
      committedRevision: 4,
    });
  });
});
