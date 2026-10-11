import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DESKTOP_INPUT_METHOD,
  DesktopInputError,
  acquireDesktopInputLock,
  compareUnicodeText,
  createInputMismatchError,
  createSanitizedInputFacts,
  ensureMacOSNativeHelper,
  hashUnicodeText,
  unicodeScalars,
  _internal,
} from "./desktop-input-driver.mjs";

describe("desktop input driver contract", () => {
  it("compares Unicode scalars and reports the first missing value", () => {
    const result = compareUnicodeText("ASCII 中文：😀 𠮷", "ASCII 中文：😀");
    expect(result.ok).toBe(false);
    expect(result.firstDifference).toEqual({ index: 10, expected: " ", actual: null });
    expect(result.expectedLength).toBe(12);
    expect(result.actualLength).toBe(10);
    expect(result.expectedHash).toBe(hashUnicodeText("ASCII 中文：😀 𠮷"));
  });

  it("counts non-BMP characters as one Unicode scalar", () => {
    expect(unicodeScalars("😀𠮷")).toHaveLength(2);
    expect(compareUnicodeText("😀𠮷", "😀𠮷").ok).toBe(true);
  });

  it("creates a redacted report fact without storing the input body", () => {
    const facts = createSanitizedInputFacts({ expected: "中文 😀", actual: "中文 😀" });
    expect(facts).toMatchObject({ method: DESKTOP_INPUT_METHOD, expectedUnicodeScalars: 4, actualUnicodeScalars: 4 });
    expect(JSON.stringify(facts)).not.toContain("中文");
    expect(JSON.stringify(facts)).not.toContain("😀");
  });

  it("uses the input-mismatch error code and keeps the diff structured", () => {
    const error = createInputMismatchError("你好", "你");
    expect(error).toBeInstanceOf(DesktopInputError);
    expect(error.code).toBe("input-mismatch");
    expect(error.details.firstDifference).toEqual({ index: 1, expected: "好", actual: null });
  });

  it("rejects concurrent runs until the bounded wait expires", async () => {
    const root = mkdtempSync(join(tmpdir(), "zpet-desktop-input-test-"));
    const lockPath = join(root, "input.lock");
    const first = await acquireDesktopInputLock({ lockPath });
    try {
      await expect(acquireDesktopInputLock({ lockPath, waitMs: 10, pollMs: 1 })).rejects.toMatchObject({ code: "concurrency-conflict" });
      expect(JSON.parse(readFileSync(lockPath, "utf8")).pid).toBe(process.pid);
    } finally {
      first.release();
      rmSync(root, { recursive: true, force: true });
    }
    expect(existsSync(lockPath)).toBe(false);
  });

  it("does not compile the macOS helper on another platform", () => {
    if (process.platform === "darwin") return;
    expect(() => ensureMacOSNativeHelper()).toThrowError(/requires macOS/);
  });

  it("keeps the native helper identity and permission checks explicit", () => {
    const source = readFileSync(_internal.HELPER_SOURCE, "utf8");
    expect(source).toContain("CGPreflightPostEventAccess");
    expect(source).toContain("AXIsProcessTrusted");
    expect(source).toContain("processStart");
    expect(source).toContain("proc_pidinfo");
    expect(source).toContain("target-identity-changed");
    expect(source).toContain("target-control-timeout");
    expect(source).toContain("findTarget(app, pid: pid");
    expect(source).toContain("let pollInterval: TimeInterval = 0.05");
  });

  it("preserves every pasteboard item and type and handles external changes", () => {
    const source = readFileSync(_internal.HELPER_SOURCE, "utf8");
    expect(source).toContain("struct PasteboardItemSnapshot");
    expect(source).toContain("for type in item.types");
    expect(source).toContain("pasteboard.changeCount");
    expect(source).toContain("clipboard-snapshot-failed");
    expect(source).toContain("clipboard-interference");
    expect(source).toContain("defer {");
    expect(source).toContain("signal(SIGINT, handleSignal)");
    expect(source).toContain("signal(SIGTERM, handleSignal)");
    expect(source).toContain("The external clipboard owner wins");
  });

  it("requires a successful preflight before native injection", () => {
    const source = readFileSync(_internal.HELPER_SOURCE, "utf8");
    const driver = readFileSync(_internal.DRIVER_SOURCE, "utf8");
    expect(source).toContain("A preflight executable path is required before native input.");
    expect(source).toContain("A preflight process identity is required before native input.");
    expect(driver).toContain("preflight-required");
    expect(driver).toContain("processPath: targetProcessPath");
    expect(driver).toContain("processStart: targetProcessStart");
    expect(driver).toContain("native-helper-timeout");
  });
});
