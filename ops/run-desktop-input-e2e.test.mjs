import { describe, expect, test } from "vitest";
import { CASES, args } from "./run-desktop-input-e2e.mjs";

describe("desktop input e2e runner contract", () => {
  test("has the five required Unicode fixture cases", () => {
    expect(CASES.map(([id]) => id)).toEqual(["ascii", "zh", "mixed", "punctuation", "emoji"]);
    expect(CASES.map(([, value]) => value).every((value) => value.trim() === value)).toBe(true);
  });

  test("parses bounded repeat and timeout options", () => {
    expect(args(["--repeat", "5", "--timeout", "12000"])).toMatchObject({ repeat: 5, timeout: 12000 });
    expect(args(["--repeat", "0", "--timeout", "1"])).toMatchObject({ repeat: 1, timeout: 5000 });
  });

  test("parses permission-only diagnostics without enabling the run", () => {
    expect(args(["--check-permissions"])).toMatchObject({ checkPermissions: true, requestPermissions: false });
    expect(args(["--request-permissions"])).toMatchObject({ checkPermissions: false, requestPermissions: true });
  });
});
