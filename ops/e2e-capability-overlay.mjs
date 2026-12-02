import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function createE2eCapabilityOverlay({
	capabilitiesDirectory,
	identifier,
	reportingWindows = [],
}) {
	const capabilities = readdirSync(capabilitiesDirectory)
		.filter((name) => name.endsWith(".json"))
		.sort()
		.map((name) => JSON.parse(readFileSync(join(capabilitiesDirectory, name), "utf8")).identifier);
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
