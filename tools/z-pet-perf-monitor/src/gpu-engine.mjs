import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = path.resolve(MODULE_DIR, "..", "..", "..");

export async function runGpuEngineSampler(args, { repoRoot = DEFAULT_REPO_ROOT } = {}) {
	const script = path.join(repoRoot, "ops", "measure-visible-pet-performance.mjs");
	if (!existsSync(script)) {
		throw new Error(`GPU performance script not found: ${script}`);
	}
	await new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [script, ...args], {
			cwd: repoRoot,
			stdio: "inherit",
		});
		child.on("error", reject);
		child.on("close", (code) => {
			if (code === 0) {
				resolve();
			} else {
				reject(new Error(`GPU performance sampler exited with code ${code ?? "unknown"}`));
			}
		});
	});
}
