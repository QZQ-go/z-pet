import { beforeEach, describe, expect, test, vi } from "vitest";
import { bootstrapAiPersistence } from "./ai-persistence-bootstrap";
import { createTauriAppScopedAiSettingsStore } from "./ai-settings-persistence";
import { createTauriAppScopedAiFirstRunSetupRecordStore } from "./ai-first-run-setup-persistence";
import { createNativeAiSettingsStore } from "./ai-settings-store-loader";
import { withAiSettingsFileLock } from "./ai-settings-file-lock";

const invokeMock = vi.hoisted(() => vi.fn());
const listenMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({ listen: listenMock }));

let file: Record<string, unknown> | null;
let writeError: string | undefined;

beforeEach(() => {
	file = null;
	writeError = undefined;
	listenMock.mockReset().mockResolvedValue(() => undefined);
	invokeMock.mockReset().mockImplementation(async (command, args) => {
		switch (command) {
			case "user_profile_read_settings":
				return structuredClone(file);
			case "user_profile_write_settings":
				if (writeError) throw writeError;
				expect(args.expectedContent).toEqual(file);
				file = structuredClone(args.content);
				break;
			case "ai_list_local_credential_refs":
				return [];
			default:
				throw new Error(`Unexpected IPC command: ${command}`);
		}
	});
});

describe("desktop AI settings file", () => {
	test("loads existing settings through the production bootstrap and reports the read stage on failure", async () => {
		const invoke = invokeMock.getMockImplementation();
		invokeMock.mockImplementation((command, args) => {
			if (command === "user_profile_read_settings") {
				return Promise.reject("settings-read-permission-denied");
			}
			return invoke?.(command, args);
		});
		const handle = bootstrapAiPersistence({ isTauri: () => true });
		await expect(handle.whenSettled()).resolves.toMatchObject({
			status: "degraded",
			reason: "load-failed",
			failureSource: "settings",
			failureStage: "settings-file-reload",
		});
		invokeMock.mockImplementation(invoke!);
		file = { state: { providerId: "openai", modelId: "existing-model" } };
		const result = await handle.retry();
		expect(result.status).toBe("ready");
		if (result.status !== "ready") throw new Error("Retry did not recover");
		expect(result.aiSettingsStore.getSnapshot().modelId).toBe("existing-model");
		expect(invokeMock.mock.calls.map(([command]) => command)).not.toContain("user_profile_write_settings");
	});

	test("uses null as the baseline on first save and reads the saved model back", async () => {
		const settings = await createTauriAppScopedAiSettingsStore();
		const saved = settings.saveConfiguration({ providerId: "openai", modelId: "first-model" });
		await settings.flush!();
		expect(invokeMock).toHaveBeenCalledWith("user_profile_write_settings", {
			content: expect.objectContaining({ state: expect.objectContaining({
				configurations: [expect.objectContaining({ id: saved.id })],
			}) }),
			expectedContent: null,
		});
		const reopened = await createTauriAppScopedAiSettingsStore();
		expect(reopened.getConfigurations().map(({ id }) => id)).toEqual([saved.id]);
	});

	test("preserves both file sections and additional fields when saving", async () => {
		const firstRunSetup = { status: "deferred", deferredAt: "2026-09-27T08:00:00.000Z" };
		file = { firstRunSetup, futureField: { kept: true } };
		const settings = await createTauriAppScopedAiSettingsStore();
		settings.saveConfiguration({ providerId: "openai", modelId: "first-model" });
		await settings.flush!();
		expect(file).toMatchObject({ firstRunSetup, futureField: { kept: true } });

		const originalState = file?.state;
		const records = await createTauriAppScopedAiFirstRunSetupRecordStore();
		expect(records.getRecord()).toEqual(firstRunSetup);
		records.reset();
		await withAiSettingsFileLock(async () => undefined);
		expect(file).toMatchObject({
			state: originalState,
			firstRunSetup: { status: "pending" },
			futureField: { kept: true },
		});
	});

	test("a failed commit leaves the file unchanged and the next save can retry", async () => {
		file = {};
		const settings = await createTauriAppScopedAiSettingsStore();
		writeError = "settings-write-temporary-create-permission-denied";
		const saved = settings.saveConfiguration({ providerId: "openai", modelId: "first-attempt" });
		await expect(settings.flush!()).rejects.toBe(writeError);
		expect(file).toEqual({});
		writeError = undefined;
		settings.saveConfiguration({ ...saved, modelId: "retry-model" });
		await settings.flush!();
		const reopened = await createTauriAppScopedAiSettingsStore();
		expect(reopened.getConfigurations()[0]?.modelId).toBe("retry-model");
	});

	test("listens for the host's file-change notification", async () => {
		const store = createNativeAiSettingsStore();
		const renew = vi.fn();
		await store.onFileChange?.(renew);
		expect(listenMock).toHaveBeenCalledWith("ai-settings-file-changed", renew);
	});
});
