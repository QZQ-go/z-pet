import { describe, expect, it } from "vitest";
import { createMemoryAiSettingsStore } from "./ai-settings-store";
import {
	AI_FIRST_RUN_SETUP_PATH_SEMANTICS,
	DEFAULT_AI_FIRST_RUN_SETUP_RECORD,
	deferAiFirstRunSetup,
	getAiFirstRunSetupPathSemantics,
	hasAddedAiChatModel,
	hasAnyAiConnection,
	hasEnabledAiChatModel,
	resolveAiFirstRunSetupDecision,
	sanitizeAiFirstRunSetupRecord,
} from "./ai-first-run-setup";

function createStoreWithConnection(options: { enabled?: boolean } = {}) {
	const store = createMemoryAiSettingsStore();
	store.saveConfiguration({
		providerId: "openai",
		serviceName: "Primary",
		modelId: "gpt-4o-mini",
		modelIds: ["gpt-4o-mini"],
		models: [{ id: "gpt-4o-mini", enabled: options.enabled ?? true, source: "recommended" }],
	});
	return store;
}

describe("sanitizeAiFirstRunSetupRecord", () => {
	it("normalizes unknown input to the pending default", () => {
		expect(sanitizeAiFirstRunSetupRecord(undefined)).toEqual({ status: "pending" });
		expect(sanitizeAiFirstRunSetupRecord(null)).toEqual({ status: "pending" });
		expect(sanitizeAiFirstRunSetupRecord("deferred")).toEqual({ status: "pending" });
		expect(sanitizeAiFirstRunSetupRecord([1, 2])).toEqual({ status: "pending" });
	});

	it("keeps a deferred record with a normalized timestamp", () => {
		expect(sanitizeAiFirstRunSetupRecord({ status: "deferred", deferredAt: "2026-09-27T10:00:00Z" }))
			.toEqual({ status: "deferred", deferredAt: "2026-09-27T10:00:00.000Z" });
		expect(sanitizeAiFirstRunSetupRecord({ status: "deferred", deferredAt: "not-a-date" }))
			.toEqual({ status: "deferred" });
	});
});

describe("resolveAiFirstRunSetupDecision", () => {
	it("offers the wizard for a fresh install with no record", () => {
		expect(resolveAiFirstRunSetupDecision({
			aiSettingsStore: createMemoryAiSettingsStore(),
		})).toEqual({ kind: "offer" });
	});

	it("never offers the wizard once any connection exists, regardless of the record", () => {
		const store = createStoreWithConnection();
		expect(resolveAiFirstRunSetupDecision({ aiSettingsStore: store })).toEqual({ kind: "configured" });
		expect(resolveAiFirstRunSetupDecision({
			aiSettingsStore: store,
			record: { status: "deferred", deferredAt: "2026-09-27T10:00:00Z" },
		})).toEqual({ kind: "configured" });
	});

	it("downgrades to a resumable entry after the user defers", () => {
		expect(resolveAiFirstRunSetupDecision({
			aiSettingsStore: createMemoryAiSettingsStore(),
			record: deferAiFirstRunSetup("2026-09-27T10:00:00Z"),
		})).toEqual({ kind: "resume" });
	});

	it("re-offers after deferral when all connections are removed again", () => {
		const deferred = deferAiFirstRunSetup("2026-09-27T10:00:00Z");
		const store = createMemoryAiSettingsStore();
		expect(resolveAiFirstRunSetupDecision({ aiSettingsStore: store, record: deferred }))
			.toEqual({ kind: "resume" });
	});

	it("treats a missing store as unconfigured for decision purposes", () => {
		expect(resolveAiFirstRunSetupDecision({ record: DEFAULT_AI_FIRST_RUN_SETUP_RECORD }))
			.toEqual({ kind: "offer" });
	});
});

describe("connection facts", () => {
	it("detects any connection versus an enabled chat model", () => {
		const empty = createMemoryAiSettingsStore();
		expect(hasAnyAiConnection(empty)).toBe(false);
		expect(hasEnabledAiChatModel(empty)).toBe(false);

		const disabledOnly = createStoreWithConnection({ enabled: false });
		expect(hasAnyAiConnection(disabledOnly)).toBe(true);
		expect(hasEnabledAiChatModel(disabledOnly)).toBe(false);

		const enabled = createStoreWithConnection();
		expect(hasEnabledAiChatModel(enabled)).toBe(true);
	});

	it("does not treat empty services or legacy disabled candidates as configured", () => {
		const store = createMemoryAiSettingsStore();
		const service = store.saveConfiguration({ providerId: "openai", modelId: "stale", models: [] });
		expect(hasAnyAiConnection(store)).toBe(true);
		expect(hasAddedAiChatModel(store)).toBe(false);
		expect(resolveAiFirstRunSetupDecision({ aiSettingsStore: store })).toEqual({ kind: "offer" });
		store.saveConfiguration({ ...service, models: [{ id: "candidate", enabled: false, source: "remote" }] });
		expect(resolveAiFirstRunSetupDecision({ aiSettingsStore: store })).toEqual({ kind: "offer" });
		store.saveConfiguration({ ...service, models: [{ id: "disabled", added: true, enabled: false, source: "manual" }] });
		expect(hasAddedAiChatModel(store)).toBe(true);
		expect(resolveAiFirstRunSetupDecision({ aiSettingsStore: store })).toEqual({ kind: "configured" });
	});

	it("keeps a resumable entry after deleting the last model instead of reopening setup", () => {
		const store = createStoreWithConnection();
		store.saveConfiguration({ ...store.getConfigurations()[0], models: [] });
		expect(hasEnabledAiChatModel(store)).toBe(false);
		expect(resolveAiFirstRunSetupDecision({ aiSettingsStore: store })).toEqual({ kind: "resume" });
		const reloaded = createMemoryAiSettingsStore({ configurations: store.getConfigurations(),
			modelSelectionInitialized: store.hasExplicitModelSelection(), lastUsedModel: store.getLastUsedModel() });
		expect(resolveAiFirstRunSetupDecision({ aiSettingsStore: reloaded })).toEqual({ kind: "resume" });
	});

	it("remembers completed model setup even when no default was selected for a batch", () => {
		const store = createMemoryAiSettingsStore();
		const configuration = store.saveConfiguration({ providerId: "openai", modelId: "first", models: [
			{ id: "first", added: true, enabled: true, source: "remote" },
			{ id: "second", added: true, enabled: true, source: "remote" },
		] });
		expect(store.getLastUsedModel()).toBeNull();
		store.saveConfiguration({ ...configuration, models: [] });
		expect(resolveAiFirstRunSetupDecision({ aiSettingsStore: store })).toEqual({ kind: "resume" });
	});
});

describe("AI_FIRST_RUN_SETUP_PATH_SEMANTICS", () => {
	it("describes exit and resume semantics for all four first-run paths", () => {
		expect(getAiFirstRunSetupPathSemantics("api-key")).toMatchObject({
			exit: "configured",
			resumable: false,
			enablesRealChat: true,
			exitsDemoMode: true,
		});
		expect(getAiFirstRunSetupPathSemantics("account")).toMatchObject({
			exit: "configured",
			enablesRealChat: true,
		});
		expect(getAiFirstRunSetupPathSemantics("local-model")).toMatchObject({
			exit: "configured",
			enablesRealChat: true,
		});
		expect(getAiFirstRunSetupPathSemantics("later")).toEqual({
			id: "later",
			exit: "deferred",
			resumable: true,
			enablesRealChat: false,
			exitsDemoMode: false,
		});
	});

	it("covers exactly the four wizard paths", () => {
		expect(Object.keys(AI_FIRST_RUN_SETUP_PATH_SEMANTICS).sort()).toEqual(
			["account", "api-key", "later", "local-model"],
		);
	});
});
