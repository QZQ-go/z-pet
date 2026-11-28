import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const AI_STORE_PERMISSIONS = [
	"store:allow-load",
	"store:allow-reload",
	"store:allow-get",
	"store:allow-entries",
	"store:allow-set",
	"store:allow-save",
];

// Production capabilities remain the authority; these grants exist only in
// isolated native fixture builds whose views intentionally run inside main.
export function createE2eCapabilityOverlay({
	capabilitiesDirectory,
	identifier,
	aiStoreMain = false,
	reportingWindows = [],
}) {
	const capabilities = readdirSync(capabilitiesDirectory)
		.filter((name) => name.endsWith(".json"))
		.sort()
		.map((name) => JSON.parse(readFileSync(join(capabilitiesDirectory, name), "utf8")).identifier);
	if (aiStoreMain) {
		capabilities.push({
			identifier: "ai-store-e2e",
			local: true,
			windows: ["main"],
			permissions: AI_STORE_PERMISSIONS,
		});
	}
	if (reportingWindows.length) {
		if (reportingWindows.some((label) => !label || label.includes("*"))) {
			throw new Error("E2E reporting requires exact window labels");
		}
		capabilities.push({
			identifier: "ipc-report-e2e",
			local: true,
			windows: [...new Set(reportingWindows)],
			permissions: ["core:event:allow-emit-to"],
		});
	}
	return { identifier, app: { security: { capabilities } } };
}
