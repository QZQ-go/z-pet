import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("runtime import boundary", () => {
  it("keeps runtime contracts independent from the action editor model", () => {
    const runtimeFiles = ["pet-runtime.ts", "pet-runtime-contract.ts", "action-preview-session.ts"];
    for (const file of runtimeFiles) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      expect(source, file).not.toContain("pet-action-editor-model");
    }
  });
});
