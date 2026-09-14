import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const launch = (args, env = process.env) => execFileSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"], { encoding: "utf8", env });
const [major, minor] = process.versions.node.split(".").map(Number);
const supportsPi = process.platform === "darwin" && (major === 24 || (major === 22 && minor >= 19));

describe("development AI backend selection", () => {
  it("explicitly opts into Pi and pins the current Node executable", () => {
    if (!supportsPi) {
      expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--ai-backend", "pi", "--dry-run"]).status).toBe(1);
      return;
    }
    const output = launch(["webview", "--ai-backend", "pi", "--open-chat"]);
    expect(output).toContain("ZPET_AI_BACKEND=pi");
    expect(output).toContain(`ZPET_PI_NODE=${process.execPath}`);
    expect(output).toContain("ZPET_DEV_OPEN_CHAT=1");
  });
  it("normal launch clears an inherited experiment flag", () => {
    const output = launch(["webview"], { ...process.env, ZPET_AI_BACKEND: "pi", ZPET_PI_NODE: "unexpected", ZPET_PI_FILE_TOOLS: "1", ZPET_PI_PET_FEEDBACK: "1" });
    expect(output).not.toContain("ZPET_AI_BACKEND=pi");
    expect(output).not.toContain("unexpected");
    expect(output).not.toContain("ZPET_PI_FILE_TOOLS=1");
    expect(output).not.toContain("ZPET_PI_PET_FEEDBACK=1");
  });
  it("also permits explicit DComp plus Pi, but rejects incomplete backend options", () => {
    if (supportsPi) expect(launch(["dcomp", "--ai-backend", "pi"])).toContain("VITE_ZPET_NATIVE_SURFACE_SPIKE=dcomp");
    expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--dry-run", "--ai-backend"]).status).toBe(1);
  });
  it("requires explicit Pi and a supported host for file tools", () => {
    expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--pi-file-tools", "--dry-run"]).status).toBe(1);
    const args = ["webview", "--ai-backend", "pi", "--pi-file-tools"];
    if (supportsPi) expect(launch(args)).toContain("ZPET_PI_FILE_TOOLS=1");
    else expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"]).status).toBe(1);
  });
  it("requires explicit Pi and a supported host for pet feedback", () => {
    expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--pi-pet-feedback", "--dry-run"]).status).toBe(1);
    const args = ["webview", "--ai-backend", "pi", "--pi-pet-feedback"];
    if (supportsPi) expect(launch(args)).toContain("ZPET_PI_PET_FEEDBACK=1");
    else expect(spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", ...args, "--dry-run"]).status).toBe(1);
  });
  it("rejects an invalid explicit Node path before starting the app", () => {
    const result = spawnSync(process.execPath, ["ops/launch-dev-pet.mjs", "webview", "--ai-backend", "pi", "--dry-run"], {
      env: { ...process.env, ZPET_PI_NODE: "relative-node" },
    });
    expect(result.status).toBe(1);
  });
});
