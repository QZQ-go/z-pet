import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";

const capabilitiesDirectory = join(import.meta.dirname, "../src-tauri/capabilities");

describe("isolated native E2E capability overlay", () => {
	test("preserves every production profile and grants main only the AI harness store operations", () => {
		const before = readdirSync(capabilitiesDirectory).map((name) => readFileSync(join(capabilitiesDirectory, name), "utf8"));
		const overlay = createE2eCapabilityOverlay({ capabilitiesDirectory, identifier: "com.qzq.zpet.e2e", aiStoreMain: true });
		const profiles = overlay.app.security.capabilities;
		expect(profiles.filter((entry) => typeof entry === "string")).toHaveLength(before.length);
		expect(profiles.find((entry) => typeof entry === "object")).toEqual({
			identifier: "ai-store-e2e", local: true, windows: ["main"],
			permissions: ["store:allow-load", "store:allow-reload", "store:allow-get", "store:allow-entries", "store:allow-set", "store:allow-save"],
		});
		expect(overlay.app).not.toHaveProperty("withGlobalTauri");
		expect(readdirSync(capabilitiesDirectory).map((name) => readFileSync(join(capabilitiesDirectory, name), "utf8"))).toEqual(before);
	});

	test("unknown probe receives reporting only, with no store/window or application command grant", () => {
		const overlay = createE2eCapabilityOverlay({ capabilitiesDirectory, identifier: "com.qzq.zpet.ipc-e2e", reportingWindows: ["ipc-e2e-untrusted", "pet-gallery-preview"] });
		expect(overlay.app.security.capabilities.find((entry) => typeof entry === "object")).toEqual({
			identifier: "ipc-report-e2e", local: true,
			windows: ["ipc-e2e-untrusted", "pet-gallery-preview"], permissions: ["core:event:allow-emit-to"],
		});
		expect(() => createE2eCapabilityOverlay({ capabilitiesDirectory, identifier: "x", reportingWindows: ["*"] })).toThrow("exact window labels");
	});

	test("AI native runners consume the overlay without writing production configuration", () => {
		for (const runner of ["run-ai-persistence-e2e.mjs", "run-ai-release-e2e.mjs"]) {
			const source = readFileSync(join(import.meta.dirname, runner), "utf8");
			expect(source).toContain("createE2eCapabilityOverlay({");
			expect(source).toContain("aiStoreMain: true");
			expect(source).toContain('"--config", configOverlay');
			expect(source).not.toContain("writeFileSync(TAURI_CONF");
		}
	});
});
