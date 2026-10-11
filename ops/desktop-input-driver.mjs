#!/usr/bin/env node

/**
 * macOS Accessibility input boundary for ZP-2026-0023.1.
 *
 * The scenario runner only talks to this small interface. The native helper
 * owns AX lookup, pasteboard handling, and the real click so that a DOM write
 * cannot accidentally be counted as an input pass.
 */

import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { platform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DESKTOP_INPUT_METHOD = "paste";
export const DESKTOP_INPUT_SCHEMA = "zpet-desktop-input-e2e/1";

const MODULE_ROOT = dirname(fileURLToPath(import.meta.url));
const HELPER_SOURCE = join(MODULE_ROOT, "macos-native-input-helper.swift");
const DEFAULT_HELPER_PATH = join(MODULE_ROOT, "..", "local", "e2e", "desktop-input", "native-helper", "zpet-ax-input");
const LOCK_FILE = join(MODULE_ROOT, "..", "local", "e2e", "desktop-input", ".input.lock");

export class DesktopInputError extends Error {

  constructor(code, message, details = {}) {
    super(message);
    this.name = "DesktopInputError";
    this.code = code;
    this.details = details;
  }
}

export function hashUnicodeText(text) {
  return createHash("sha256").update(String(text), "utf8").digest("hex");
}

export function unicodeScalars(text) {
  return Array.from(String(text));
}

export function compareUnicodeText(expected, actual) {
  const expectedText = String(expected);
  const actualText = String(actual);
  const expectedScalars = unicodeScalars(expectedText);
  const actualScalars = unicodeScalars(actualText);
  const length = Math.max(expectedScalars.length, actualScalars.length);
  let firstDifference;
  for (let index = 0; index < length; index += 1) {
    if (expectedScalars[index] !== actualScalars[index]) {
      firstDifference = {
        index,
        expected: expectedScalars[index] ?? null,
        actual: actualScalars[index] ?? null,
      };
      break;
    }
  }
  return {
    ok: firstDifference === undefined,
    expectedLength: expectedScalars.length,
    actualLength: actualScalars.length,
    expectedHash: hashUnicodeText(expectedText),
    actualHash: hashUnicodeText(actualText),
    ...(firstDifference ? { firstDifference } : {}),
  };
}

export function createInputMismatchError(expected, actual) {
  const comparison = compareUnicodeText(expected, actual);
  return new DesktopInputError(
    "input-mismatch",
    "Native composer readback did not match the expected Unicode text.",
    comparison,
  );
}

function helperHash() {
  if (!existsSync(HELPER_SOURCE)) {
    throw new DesktopInputError("helper-source-missing", `macOS helper source is missing: ${HELPER_SOURCE}`);
  }
  return createHash("sha256").update(readFileSync(HELPER_SOURCE)).digest("hex").slice(0, 16);
}

export function defaultHelperPath() {
  return DEFAULT_HELPER_PATH;
}

export function ensureMacOSNativeHelper({ helperPath = DEFAULT_HELPER_PATH, swiftc = "swiftc" } = {}) {
  if (platform() !== "darwin") {
    throw new DesktopInputError("unsupported-platform", "The native desktop input driver requires macOS.", { platform: platform() });
  }
  const sourceHash = helperHash();
  const target = resolve(helperPath);
  const stamp = `${target}.sha256`;
  if (existsSync(target) && existsSync(stamp) && readFileSync(stamp, "utf8").trim() === sourceHash) {
    return { helperPath: target, sourceHash, rebuilt: false };
  }
  mkdirSync(dirname(target), { recursive: true });
  const temporary = `${target}.tmp-${process.pid}`;
  try {
    execFileSync(swiftc, ["-O", "-framework", "AppKit", "-framework", "ApplicationServices", "-framework", "CoreGraphics", HELPER_SOURCE, "-o", temporary], {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 120_000,
    });
    writeFileSync(stamp, `${sourceHash}\n`, "utf8");
    // Rename is atomic on the same filesystem and keeps the permission path stable.
    rmSync(target, { force: true });
    execFileSync("mv", [temporary, target], { stdio: "ignore" });
    return { helperPath: target, sourceHash, rebuilt: true };
  } catch (error) {
    rmSync(temporary, { force: true });
    throw new DesktopInputError("helper-build-failed", error instanceof Error ? error.message : String(error), { sourceHash });
  }
}

function runHelper(helperPath, request, timeoutMs) {
  return new Promise((resolveRun, rejectRun) => {
    execFile(helperPath, [JSON.stringify(request)], { encoding: "utf8", timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      const line = String(stdout).trim().split("\n").filter(Boolean).at(-1);
      let result;
      try {
        result = line ? JSON.parse(line) : undefined;
      } catch {
        result = undefined;
      }
      if (!result || typeof result !== "object") {
        if (error?.code === "ETIMEDOUT" || error?.killed) {
          rejectRun(new DesktopInputError("native-helper-timeout", "The native input helper exceeded its bounded step timeout.", { timeoutMs }));
          return;
        }
        rejectRun(new DesktopInputError("native-helper-protocol", `Native helper returned no JSON result.${stderr ? ` ${stderr.trim()}` : ""}`, { exitCode: error?.code ?? null }));
        return;
      }
      if (error && result.ok !== true) {
        // Native responses never need to put the composer body in a report. The
        // helper may use it for the in-memory comparison, but the JS boundary
        // only forwards redacted facts to the runner.
        const { readback, text: _text, ...safeDetails } = result;
        if (typeof readback === "string") {
          Object.defineProperty(safeDetails, "_readback", { value: readback, enumerable: false });
        }
        rejectRun(new DesktopInputError(result.code ?? "native-helper-failed", result.message ?? error.message, safeDetails));
        return;
      }
      resolveRun(result);
    });
  });
}

export async function getMacOSInputPermissions({ request = false } = {}) {
  const { helperPath } = ensureMacOSNativeHelper();
  return runHelper(helperPath, { command: "permissions", prompt: request === true }, 10_000);
}

export function createMacOSAccessibilityDriver({
  pid,
  helperPath = DEFAULT_HELPER_PATH,
  timeoutMs = 10_000,
  targetWindowTitle = "z-pet Chat",
} = {}) {
  if (!Number.isInteger(Number(pid)) || Number(pid) <= 0) {
    throw new DesktopInputError("invalid-pid", "A positive app PID is required before native input.");
  }
  const targetPid = Number(pid);
  let targetProcessPath;
  let targetProcessStart;
  return {
    async preflight() {
      const result = await runHelper(helperPath, { command: "preflight", pid: targetPid }, timeoutMs);
      if (result.ok !== true || !result.processPath) {
        throw new DesktopInputError("target-identity-missing", "Native preflight did not return the target executable path.", result);
      }
      if (typeof result.processStart !== "number") {
        throw new DesktopInputError("target-identity-missing", "Native preflight did not return the target process start identity.", result);
      }
      targetProcessPath = result.processPath;
      targetProcessStart = result.processStart;
      return result;
    },
    async pasteAndSend(text) {
      if (!targetProcessPath) {
        throw new DesktopInputError("preflight-required", "Native input requires a successful preflight before injection.");
      }
      if (String(text).trim() !== String(text)) {
        throw new DesktopInputError("invalid-fixture-text", "Desktop input fixtures must not have leading or trailing whitespace.");
      }
      const expected = String(text);
      let result;
      try {
        result = await runHelper(helperPath, {
          command: "pasteAndSend",
          pid: targetPid,
          processPath: targetProcessPath,
          processStart: targetProcessStart,
          windowTitle: targetWindowTitle,
          text: expected,
        }, timeoutMs);
      } catch (error) {
        if (error?.code === "input-mismatch" && typeof error.details?._readback === "string") {
          throw createInputMismatchError(expected, error.details._readback);
        }
        throw error;
      }
      const comparison = compareUnicodeText(expected, result.readback ?? "");
      if (!comparison.ok) throw createInputMismatchError(expected, result.readback ?? "");
      return { ...result, comparison, method: DESKTOP_INPUT_METHOD };
    },
  };
}

function processExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

export async function acquireDesktopInputLock({ lockPath = LOCK_FILE, waitMs = 0, pollMs = 100 } = {}) {
  const path = resolve(lockPath);
  mkdirSync(dirname(path), { recursive: true });
  const deadline = Date.now() + Math.max(0, Number(waitMs) || 0);
  while (true) {
    try {
      const descriptor = openSync(path, "wx");
      writeFileSync(descriptor, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      closeSync(descriptor);
      let released = false;
      return {
        path,
        release() {
          if (released) return;
          released = true;
          rmSync(path, { force: true });
        },
      };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      let owner;
      try { owner = JSON.parse(readFileSync(path, "utf8")); } catch { owner = undefined; }
      if (!owner?.pid || !processExists(Number(owner.pid))) {
        rmSync(path, { force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new DesktopInputError("concurrency-conflict", "Another desktop input run owns the global input lock.", { ownerPid: owner.pid });
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, Math.min(pollMs, Math.max(1, deadline - Date.now()))));
    }
  }
}

export function createSanitizedInputFacts({ expected, actual, method = DESKTOP_INPUT_METHOD } = {}) {
  const comparison = compareUnicodeText(expected ?? "", actual ?? "");
  return {
    method,
    expectedUnicodeScalars: comparison.expectedLength,
    actualUnicodeScalars: comparison.actualLength,
    expectedHash: comparison.expectedHash,
    actualHash: comparison.actualHash,
    ...(comparison.firstDifference ? { firstDifference: comparison.firstDifference } : {}),
  };
}

export const _internal = { DRIVER_SOURCE: fileURLToPath(import.meta.url), HELPER_SOURCE, LOCK_FILE, processExists };
