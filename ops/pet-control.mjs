#!/usr/bin/env node
/**
 * 外部桌宠管理 CLI（ZP-2026-0155）。
 *
 * 在不停应用的前提下完成：发现实例 → 查询套组 → 新增安装 / 显式升级 → 切换 →
 * 删除预览 / 执行 / 恢复 → 查询真实结果。升级仍走 app-owned install job；
 * 恢复与其他管理写命令走窄 management inbox。
 *
 * 退出码：0 已确认结果或预览成功；1 明确失败；2 参数错误；3 pending /
 * outcome-unknown（包含稳定 operationId，客户端据此继续查询）。
 * `--json` 时 stdout 只输出一份 JSON，诊断走 stderr。
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import {
  BUILTIN_PET_SUITE_ID,
  formatReport as formatInstallReport,
  isProcessRunning,
  readJobRecord,
  runCommand as runInstallCommand,
  scanInstances,
  summarizeJob,
} from "./install-zpet.mjs";

export const MANAGEMENT_SCHEMA_VERSION = 1;
export const MANAGEMENT_PROTOCOL_VERSION = 1;

export const MANAGEMENT_EXIT_CODES = { confirmed: 0, failed: 1, invalidArguments: 2, pending: 3 };

const MANAGEMENT_LIMITS = Object.freeze({
  requestBytes: 16 * 1024,
  operationId: 128,
  suiteId: 160,
  resultBytes: 64 * 1024,
});

const TERMINAL_WRITE_STATUSES = new Set(["committed", "unchanged", "failed", "outcome-unknown"]);

const OPERATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SUITE_ID_PATTERN = /^[A-Za-z0-9_.-]{1,160}$/;

const DEFAULT_QUERY_TIMEOUT_SECONDS = 30;
const DEFAULT_WRITE_TIMEOUT_SECONDS = 120;
const DEFAULT_POLL_MS = 200;

const USAGE = `Usage:
  npm run ops:pet-control -- instances [--json]
  npm run ops:pet-control -- suites list --instance <id> [--timeout <s>] --json
  npm run ops:pet-control -- suites show <suiteId> --instance <id> --json
  npm run ops:pet-control -- suites delete <suiteId> --instance <id> --json
  npm run ops:pet-control -- suites activate <suiteId> --instance <id> --operation-id <id> --json
  npm run ops:pet-control -- suites delete <suiteId> --instance <id> --apply --expected-revision <n> --operation-id <id> --json
  npm run ops:pet-control -- suites upgrade <suiteId> --package <path> --instance <id> --apply --expected-revision <n> --operation-id <id> --wait --json
  npm run ops:pet-control -- suites restore <suiteId> --instance <id> --apply --expected-revision <n> --operation-id <id> --json
  npm run ops:pet-control -- install <path> --instance <id> [--operation-id <id>] [--wait] --json
  npm run ops:pet-control -- status <operationId> --kind install|management --instance <id> --json

Options:
  --instance <id>        目标实例（除 instances 外必填，不按名称或顺序猜测）
  --operation-id <id>    写操作的稳定身份；同一次请求的重试复用同一 ID
  --expected-revision <n> 删除 / 升级 / 恢复绑定的 suite revision
  --package <path>        显式升级的 .zpet / .zip / package directory
  --apply                删除默认只预览；升级 / 恢复必须携带才提交
  --wait                 安装 / 升级命令等待终态
  --kind <kind>          status 查询的类型：install 或 management
  --timeout <seconds>    响应等待上限（查询默认 30s，写默认 120s）
  --base <path>          覆盖应用数据基目录
  --json                 stdout 输出单份 JSON 报告
  -h, --help             显示帮助

套组查询在版本已知时返回 currentVersion。
appearanceSlotCount 统计有图片 URL 的外观槽位，查询中的 assetCount 是同一计数的旧字段名。
安装和升级回执中的 assetCount 统计包清单里的素材总数。

Exit codes: 0 confirmed / preview ok; 1 failure; 2 invalid arguments; 3 pending / outcome-unknown.`;

function newRequestId(prefix = "q") {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`;
}

export function parseArgs(argv) {
  const options = {
    command: null,
    subcommand: null,
    target: null,
    packagePath: null,
    instanceId: null,
    operationId: null,
    expectedRevision: null,
    apply: false,
    wait: false,
    kind: null,
    timeoutSeconds: null,
    json: false,
    help: false,
    base: null,
  };

  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length || argv[index].startsWith("--")) throw new Error("invalid-arguments");
      return argv[index];
    };
    if (token === "-h" || token === "--help") options.help = true;
    else if (token === "--json") options.json = true;
    else if (token === "--apply") options.apply = true;
    else if (token === "--wait") options.wait = true;
    else if (token === "--instance") options.instanceId = next();
    else if (token === "--operation-id") options.operationId = next();
    else if (token === "--expected-revision") options.expectedRevision = next();
    else if (token === "--package") options.packagePath = next();
    else if (token === "--kind") options.kind = next();
    else if (token === "--timeout") options.timeoutSeconds = next();
    else if (token === "--base") options.base = next();
    else if (token.startsWith("--")) throw new Error("invalid-arguments");
    else positional.push(token);
  }

  if (options.help) return options;
  if (positional.length === 0) throw new Error("invalid-arguments");
  const [command, second, third] = positional;
  options.command = command;
  // suites 采用 <subcommand> <suiteId> 三段式；install / status 的目标在第二段。
  options.subcommand = command === "suites" ? second ?? null : null;
  options.target = command === "suites" ? third ?? null : second ?? null;

  if (!["instances", "suites", "install", "status"].includes(command)) {
    throw new Error("invalid-arguments");
  }
  if (command === "suites" && !["list", "show", "activate", "delete", "upgrade", "restore"].includes(options.subcommand)) {
    throw new Error("invalid-arguments");
  }

  if (options.operationId !== null && !OPERATION_ID_PATTERN.test(options.operationId)) {
    throw new Error("invalid-operation-id");
  }
  if (options.timeoutSeconds !== null) {
    const seconds = Number(options.timeoutSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("invalid-arguments");
    options.timeoutSeconds = seconds;
  }
  if (options.expectedRevision !== null) {
    if (!/^\d{1,19}$/.test(options.expectedRevision)) throw new Error("invalid-arguments");
    options.expectedRevision = Number(options.expectedRevision);
    if (!Number.isSafeInteger(options.expectedRevision)) throw new Error("invalid-arguments");
  }
  if (options.kind !== null && !["install", "management"].includes(options.kind)) {
    throw new Error("invalid-arguments");
  }

  if (command !== "instances" && !options.instanceId) throw new Error("invalid-arguments");

  if (command === "suites") {
    if (options.subcommand === "list") {
      if (options.target) throw new Error("invalid-arguments");
      if (options.apply || options.operationId || options.expectedRevision !== null) {
        throw new Error("invalid-arguments");
      }
    } else {
      if (!options.target || !SUITE_ID_PATTERN.test(options.target)) throw new Error("invalid-arguments");
    }
    if (options.subcommand === "activate" && !options.operationId) throw new Error("invalid-arguments");
    if (options.subcommand === "activate" && (options.apply || options.expectedRevision !== null)) {
      throw new Error("invalid-arguments");
    }
    if (options.subcommand === "delete" && !options.apply
      && (options.operationId || options.expectedRevision !== null)) throw new Error("invalid-arguments");
    if (options.apply && options.subcommand === "delete") {
      if (!options.operationId) throw new Error("invalid-arguments");
      if (options.expectedRevision === null) throw new Error("invalid-arguments");
    }
    if (["upgrade", "restore"].includes(options.subcommand)) {
      if (!options.apply || !options.operationId || options.expectedRevision === null) throw new Error("invalid-arguments");
      if (options.subcommand === "upgrade" && !options.packagePath) throw new Error("invalid-arguments");
      if (options.subcommand === "restore" && options.packagePath !== null) throw new Error("invalid-arguments");
    } else if (options.packagePath !== null) throw new Error("invalid-arguments");
  }

  if (command === "install" && (!options.target || options.packagePath !== null || options.expectedRevision !== null)) throw new Error("invalid-arguments");
  if (command === "status") {
    if (!options.target || !OPERATION_ID_PATTERN.test(options.target)) throw new Error("invalid-arguments");
    if (!options.kind) throw new Error("invalid-arguments");
    if (options.apply || options.wait || options.expectedRevision !== null || options.packagePath !== null) throw new Error("invalid-arguments");
  }

  return options;
}

async function writeJsonAtomic(target, value) {
  const bytes = Buffer.from(JSON.stringify(value));
  if (bytes.length > MANAGEMENT_LIMITS.requestBytes) throw new Error("invalid-request");
  const temporary = `${target}.tmp-${process.pid}`;
  await fsp.writeFile(temporary, bytes);
  await fsp.rename(temporary, target);
}

async function readJsonFile(target, maxBytes = MANAGEMENT_LIMITS.resultBytes) {
  const bytes = await fsp.readFile(target);
  if (bytes.length === 0 || bytes.length > maxBytes) throw new Error("result-unreadable");
  return JSON.parse(bytes.toString("utf8"));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function resolveInstance(options, deps) {
  const instances = await deps.scan({ base: options.base });
  const instance = instances.find((candidate) => candidate.instanceId === options.instanceId);
  if (!instance) {
    return { error: { ok: false, code: "instance-unavailable", exitCode: 1, command: options.command } };
  }
  return { instance };
}

function requireManagementCapability(instance, commandLabel) {
  const management = instance.management;
  if (!management || management.protocolVersion !== MANAGEMENT_PROTOCOL_VERSION) {
    return {
      error: {
        ok: false,
        code: "unsupported-protocol",
        exitCode: 1,
        command: commandLabel,
        instanceId: instance.instanceId,
      },
    };
  }
  return { management };
}

/** 查询传输：写 inbox 投递并轮询 responses 响应文件。 */
async function runQuery(options, instance, management, deps) {
  const commandLabel = `suites ${options.subcommand}`;
  const managementCommand = options.subcommand === "list" ? "suite-list"
    : options.subcommand === "show" ? "suite-show"
      : "suite-delete-preview";
  if (!management.commands.includes(managementCommand)) {
    return {
      ok: false,
      code: "unsupported-command",
      exitCode: 1,
      command: commandLabel,
      instanceId: instance.instanceId,
    };
  }

  const requestId = newRequestId("q");
  const requestDirectory = path.join(management.inboxDirectory, requestId);
  await fsp.mkdir(requestDirectory, { recursive: true });
  const request = {
    schemaVersion: MANAGEMENT_SCHEMA_VERSION,
    command: managementCommand,
    instanceId: instance.instanceId,
    runEpoch: management.runEpoch,
    ...(options.target ? { suiteId: options.target } : {}),
    createdAt: Date.now(),
  };
  await writeJsonAtomic(path.join(requestDirectory, "request.json"), request);

  const timeoutMs = (options.timeoutSeconds ?? DEFAULT_QUERY_TIMEOUT_SECONDS) * 1000;
  const pollMs = deps.pollMs ?? DEFAULT_POLL_MS;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (!deps.isRunning(instance.pid)) {
      return {
        ok: false,
        code: "instance-unavailable",
        exitCode: 1,
        command: commandLabel,
        instanceId: instance.instanceId,
        requestId,
      };
    }
    let response = null;
    try {
      response = await readJsonFile(path.join(management.responsesDirectory, `${requestId}.json`));
    } catch {
      response = null;
    }
    if (response && typeof response === "object" && typeof response.status === "string") {
      const ok = response.status === "ok";
      return {
        ok,
        code: ok ? "ok" : response.code ?? "internal-error",
        exitCode: ok ? 0 : 1,
        command: commandLabel,
        instanceId: instance.instanceId,
        requestId,
        ...(response.result !== undefined ? { result: response.result } : {}),
      };
    }
    if (Date.now() >= deadline) {
      return {
        ok: false,
        code: "response-timeout",
        exitCode: 1,
        command: commandLabel,
        instanceId: instance.instanceId,
        requestId,
        poll: { requestId, inboxDirectory: management.inboxDirectory },
      };
    }
    await (deps.pause ?? sleep)(pollMs);
  }
}

/** 管理写传输：投递 inbox/<operationId> 并轮询回执 / 受理反馈。 */
async function runWrite(options, instance, management, deps) {
  const commandLabel = `suites ${options.subcommand}`;
  const writeCommand = options.subcommand === "activate" ? "suite-activate"
    : options.subcommand === "restore" ? "suite-restore" : "suite-delete";
  if (!management.commands.includes(writeCommand)) {
    return {
      ok: false,
      code: "unsupported-command",
      exitCode: 1,
      command: commandLabel,
      instanceId: instance.instanceId,
    };
  }

  const operationId = options.operationId;
  const requestDirectory = path.join(management.inboxDirectory, operationId);
  await fsp.mkdir(requestDirectory, { recursive: true });
  const request = {
    schemaVersion: MANAGEMENT_SCHEMA_VERSION,
    command: writeCommand,
    instanceId: instance.instanceId,
    runEpoch: management.runEpoch,
    operationId,
    suiteId: options.target,
    ...(["delete", "restore"].includes(options.subcommand) ? { expectedRevision: options.expectedRevision } : {}),
    createdAt: Date.now(),
  };
  await writeJsonAtomic(path.join(requestDirectory, "request.json"), request);

  const timeoutMs = (options.timeoutSeconds ?? DEFAULT_WRITE_TIMEOUT_SECONDS) * 1000;
  const pollMs = deps.pollMs ?? DEFAULT_POLL_MS;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (!deps.isRunning(instance.pid)) {
      return {
        ok: false,
        code: "instance-unavailable",
        exitCode: 3,
        command: commandLabel,
        instanceId: instance.instanceId,
        operationId,
      };
    }

    // 受理层反馈：明确失败直接返回；receipt-available / already-accepted 继续等回执。
    let feedback = null;
    try {
      feedback = await readJsonFile(path.join(management.responsesDirectory, `${operationId}.json`));
    } catch {
      feedback = null;
    }
    if (feedback && feedback.status === "failed") {
      return {
        ok: false,
        code: feedback.code ?? "internal-error",
        exitCode: 1,
        command: commandLabel,
        instanceId: instance.instanceId,
        operationId,
      };
    }

    const receipt = await readManagementReceipt(instance, management, operationId);
    if (receipt.receipt) {
      const status = receipt.receipt.status;
      const exitCode = writeStatusExitCode(status);
      return {
        ok: exitCode === 0,
        code: exitCode === 0 ? "ok" : receipt.receipt.code ?? "internal-error",
        exitCode,
        command: commandLabel,
        instanceId: instance.instanceId,
        operationId,
        receipt: receipt.receipt,
      };
    }

    if (Date.now() >= deadline) {
      // 超时只表示仍未确认：携带稳定 operationId，客户端继续 status 查询。
      return {
        ok: false,
        code: "response-timeout",
        exitCode: 3,
        command: commandLabel,
        instanceId: instance.instanceId,
        operationId,
      };
    }
    await (deps.pause ?? sleep)(pollMs);
  }
}

function writeStatusExitCode(status) {
  if (status === "committed" || status === "unchanged") return 0;
  if (status === "received" || status === "running" || status === "outcome-unknown") return 3;
  return 1;
}

/** 管理写回执读取：未受理（pending 无回执）与终态分开。 */
async function readManagementReceipt(instance, management, operationId) {
  try {
    const receipt = await readJsonFile(path.join(management.receiptsDirectory, `${operationId}.json`));
    if (!receipt || typeof receipt !== "object") return { error: "receipt-unreadable" };
    if (receipt.instanceId !== instance.instanceId) return { error: "instance-identity-mismatch" };
    if (typeof receipt.status !== "string" || !OPERATION_ID_PATTERN.test(String(receipt.operationId ?? ""))) {
      return { error: "receipt-unreadable" };
    }
    return { receipt };
  } catch (error) {
    if (error?.code === "ENOENT") return { error: "receipt-not-found" };
    return { error: "receipt-unreadable" };
  }
}

async function runStatus(options, deps) {
  const commandLabel = "status";
  if (options.kind === "install") {
    const resolved = await resolveInstance(options, deps);
    if (resolved.error) return { ...resolved.error, command: commandLabel };
    try {
      const job = await deps.readJob({ instance: resolved.instance, operationId: options.target });
      const summary = summarizeJob(job);
      return {
        ok: true,
        code: "ok",
        exitCode: summary.status === "failed" ? 1 : 0,
        command: commandLabel,
        kind: "install",
        instanceId: resolved.instance.instanceId,
        ...summary,
      };
    } catch (error) {
      return {
        ok: false,
        code: String(error?.message ?? "job-not-found"),
        exitCode: 1,
        command: commandLabel,
        kind: "install",
        instanceId: options.instanceId,
      };
    }
  }

  const resolved = await resolveInstance(options, deps);
  if (resolved.error) return { ...resolved.error, command: commandLabel };
  const { instance } = resolved;
  const capability = requireManagementCapability(instance, commandLabel);
  if (capability.error) return capability.error;
  const outcome = await readManagementReceipt(instance, capability.management, options.target);
  if (outcome.error) {
    return {
      ok: false,
      code: outcome.error,
      exitCode: outcome.error === "receipt-not-found" ? 3 : 1,
      command: commandLabel,
      kind: "management",
      instanceId: instance.instanceId,
      operationId: options.target,
    };
  }
  const receipt = outcome.receipt;
  const exitCode = writeStatusExitCode(receipt.status);
  return {
    ok: exitCode === 0,
    code: "ok",
    exitCode,
    command: commandLabel,
    kind: "management",
    instanceId: instance.instanceId,
    operationId: options.target,
    receipt,
  };
}

async function runInstall(options, deps) {
  const argv = [
    "install",
    options.target,
    "--instance",
    options.instanceId,
    ...(options.operationId ? ["--operation-id", options.operationId] : []),
    ...(options.wait ? ["--wait"] : []),
    ...(options.timeoutSeconds ? ["--timeout", String(options.timeoutSeconds)] : []),
    ...(options.base ? ["--base", options.base] : []),
  ];
  const report = await runInstallCommand(argv, {
    isRunning: deps.isRunning,
  });
  return {
    ok: report.ok,
    code: report.code,
    exitCode: report.exitCode,
    command: "install",
    instanceId: options.instanceId,
    install: report,
  };
}

async function runSuiteUpgrade(options, deps, instance) {
  if (!instance.packageOperations?.includes("upgrade")) {
    return { ok: false, code: "unsupported-command", exitCode: 1, command: "suites upgrade", instanceId: options.instanceId };
  }
  const argv = [
    "install", options.packagePath,
    "--instance", options.instanceId,
    "--operation-id", options.operationId,
    "--suite-id", options.target,
    "--expected-revision", String(options.expectedRevision),
    ...(options.wait ? ["--wait"] : []),
    ...(options.timeoutSeconds ? ["--timeout", String(options.timeoutSeconds)] : []),
    ...(options.base ? ["--base", options.base] : []),
  ];
  const install = await deps.installCommand(argv, { isRunning: deps.isRunning, base: options.base });
  return {
    ok: install.ok,
    code: install.code,
    exitCode: install.exitCode,
    command: "suites upgrade",
    instanceId: options.instanceId,
    suiteId: options.target,
    operationKind: "upgrade",
    install,
  };
}

function formatReport(report) {
  const lines = [];
  if (report.command === "instances") {
    for (const instance of report.instances ?? []) {
      const management = instance.management
        ? ` management=v${instance.management.protocolVersion} epoch=${instance.management.runEpoch} commands=${instance.management.commands.join(",")}`
        : " management=unsupported";
      const packageOperations = ` packageOperations=${(instance.packageOperations ?? []).join(",") || "install-only"}`;
      lines.push(
        `${instance.identifier}  ${instance.instanceId}  v${instance.appVersion}  pid=${instance.pid}  running=${instance.running}${management}${packageOperations}`,
      );
    }
    if ((report.instances ?? []).length === 0) lines.push("no instances");
    return lines.join("\n");
  }
  if (report.command === "install" && report.install) {
    return formatInstallReport(report.install);
  }
  const header = `${report.ok ? "ok" : "failed"}  ${report.command ?? ""}  ${report.code ?? ""}`;
  lines.push(header);
  if (report.result) lines.push(JSON.stringify(report.result, null, 2));
  if (report.receipt) lines.push(JSON.stringify(report.receipt, null, 2));
  if (report.install) lines.push(formatInstallReport(report.install));
  return lines.join("\n");
}

export async function runCommand(argv, deps = {}) {
  const resolvedDeps = {
    scan: (scanOptions) => scanInstances({ base: scanOptions.base, isRunning: deps.isRunning }),
    isRunning: deps.isRunning ?? isProcessRunning,
    readJob: deps.readJob ?? (({ instance, operationId }) => readJobRecord({ instance, operationId })),
    pause: deps.pause,
    pollMs: deps.pollMs,
  };

  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    return {
      ok: false,
      code: error.message === "invalid-operation-id" ? "invalid-operation-id" : "invalid-arguments",
      exitCode: MANAGEMENT_EXIT_CODES.invalidArguments,
    };
  }

  if (options.help) {
    return { ok: true, code: "help", exitCode: 0, help: USAGE };
  }

  if (options.command === "instances") {
    const instances = await resolvedDeps.scan({ base: options.base });
    return {
      ok: true,
      code: "ok",
      exitCode: 0,
      command: "instances",
      instances: instances.map((instance) => ({
        instanceId: instance.instanceId,
        identifier: instance.identifier,
        appVersion: instance.appVersion,
        pid: instance.pid,
        running: instance.running,
        packageOperations: instance.packageOperations ?? [],
        management: instance.management
          ? {
            protocolVersion: instance.management.protocolVersion,
            runEpoch: instance.management.runEpoch,
            commands: instance.management.commands,
          }
          : null,
      })),
    };
  }

  if (options.command === "install") {
    return await runInstall(options, resolvedDeps);
  }

  if (options.command === "status") {
    return await runStatus(options, resolvedDeps);
  }

  if (options.apply && options.target === BUILTIN_PET_SUITE_ID) {
    return {
      ok: false, code: "suite-protected", exitCode: MANAGEMENT_EXIT_CODES.failed,
      command: `suites ${options.subcommand}`, suiteId: options.target, instanceId: options.instanceId,
    };
  }

  const resolved = await resolveInstance(options, resolvedDeps);
  if (resolved.error) return resolved.error;
  const { instance } = resolved;

  if (!resolvedDeps.isRunning(instance.pid)) {
    return {
      ok: false,
      code: "instance-unavailable",
      exitCode: 1,
      command: `suites ${options.subcommand}`,
      instanceId: instance.instanceId,
    };
  }
  if (options.subcommand === "upgrade") return await runSuiteUpgrade(options, {
    installCommand: deps.installCommand ?? runInstallCommand,
    isRunning: resolvedDeps.isRunning,
  }, instance);

  const capability = requireManagementCapability(instance, `suites ${options.subcommand}`);
  if (capability.error) return capability.error;
  const { management } = capability;

  if (options.subcommand === "activate" || (["delete", "restore"].includes(options.subcommand) && options.apply)) {
    return await runWrite(options, instance, management, resolvedDeps);
  }

  return await runQuery(options, instance, management, resolvedDeps);
}

async function main(argv) {
  const report = await runCommand(argv);
  if (report.help) {
    process.stdout.write(`${report.help}\n`);
    return report.exitCode;
  }
  const json = argv.includes("--json");
  if (json) {
    process.stdout.write(`${JSON.stringify(report)}\n`);
  } else {
    process.stdout.write(`${formatReport(report)}\n`);
  }
  if (!report.ok && report.code) {
    process.stderr.write(`${report.code}\n`);
  }
  return report.exitCode;
}

const isDirectExecution = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectExecution) {
  main(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error) => {
      process.stderr.write(`${error?.stack ?? error}\n`);
      process.exitCode = 1;
    });
}
