import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const DEV_RESOURCE_BUILD_SCRIPTS = [
  "ops/pi/build-runtime.mjs",
  "ops/build-authoring-components.mjs",
];

/**
 * Prepare resources before Cargo starts. Tauri otherwise starts Cargo and
 * beforeDevCommand concurrently, allowing the debug app to load stale Pi
 * manifests while the resource builder is replacing them.
 */
export function prepareDevResources({
  run = spawnSync,
  cwd = process.cwd(),
  executable = process.execPath,
} = {}) {
  for (const script of DEV_RESOURCE_BUILD_SCRIPTS) {
    const result = run(executable, [resolve(cwd, script)], {
      cwd,
      env: process.env,
      stdio: "inherit",
      shell: false,
    });
    if (result.error) {
      throw new Error(`Cannot prepare ${script}: ${result.error.message}`, { cause: result.error });
    }
    if (result.status !== 0) {
      const exit = result.status === null ? `signal ${result.signal ?? "unknown"}` : `exit code ${result.status}`;
      throw new Error(`Cannot prepare ${script}: ${exit}`);
    }
  }
}
