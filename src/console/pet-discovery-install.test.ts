// @vitest-environment jsdom

import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { commitSandboxPreferencesFromAnotherWindow, flushMicrotasks, readSandboxPreferences } from "../pet-app/test-helpers";
import type { InstallJobSummary } from "../suite/pet-install-job-client";
import { mountPetConsoleApp } from "./app";
import type { PetHubClient, PetHubPet } from "./pet-hub-client";
import { createStorageStub, createTestAppearance, openSuitePanel } from "./test-helpers";

const digest = "a".repeat(64);
const pet: PetHubPet = {
	id: "whale", releaseId: "whale-release", sha256: digest, hashes: [digest], sizeBytes: 128,
	name: "鲸鱼娘", author: "作者", description: "", tags: [], previews: [],
};

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});

async function mountDiscovery() {
	const root = document.createElement("div");
	document.body.append(root);
	const storage = createStorageStub();
	vi.stubGlobal("localStorage", storage);
	let job: InstallJobSummary;
	let changed: ((event: { operationId: string; status: string }) => void) | undefined;
	const install = vi.fn<PetHubClient["install"]>(async (_petId, _releaseId, operationId) => {
		job = {
			operationId, requestId: "request", instanceId: "instance", origin: "console", sourceKind: "zpet",
			payloadSha256: digest, payloadBytes: pet.sizeBytes, contentPolicyVersion: 1, plannedSuiteId: "local-whale",
			packageInstanceId: "package", status: "installing", attempt: 1, createdAt: 1, updatedAt: 1,
		};
		return job;
	});
	const handoff = {
		tryBeginIdle: vi.fn(async () => true), end: vi.fn(),
		begin: vi.fn(), listActiveRequestIds: vi.fn(), stopRequest: vi.fn(),
	};
	const dispose = await mountPetConsoleApp(root, {
		appearance: createTestAppearance(), storage, suiteHandoff: handoff,
		petHubClient: {
			catalog: async () => [
				pet,
				{ ...pet, id: "namesake", releaseId: "other", sha256: "b".repeat(64), hashes: ["b".repeat(64)] },
			],
			preview: vi.fn(),
			install,
		},
		suitePackageImporter: {
			importSuitePackage: vi.fn(),
			listActiveInstallJobs: async () => job?.status === "installing" ? [job] : [],
			getInstallJobStatus: async (id) => job?.operationId === id ? job : null,
			listenForInstallJobChanges: async (listener) => {
				changed = listener;
				return () => { if (changed === listener) changed = undefined; };
			},
		},
	});
	onTestFinished(dispose);
	const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
	const action = (id = pet.id) => button(`[data-hub-pet="${id}"] [data-hub-install]`);
	const library = () => readSandboxPreferences(storage).suiteLibrary;
	const notice = () => root.querySelector("[data-console-toast-announcer]")!.textContent;
	openSuitePanel(root);
	const discover = () => button('[data-hub-tab="discover"]').click();
	discover();
	await flushMicrotasks();

	// The main window appends the local copy before publishing a terminal job.
	function complete() {
		commitSandboxPreferencesFromAnotherWindow(storage, (prefs) => ({
			...prefs,
			suiteLibrary: {
				...prefs.suiteLibrary,
				suites: [...prefs.suiteLibrary.suites, {
					...prefs.suiteLibrary.suites[0], id: job.plannedSuiteId, name: "本机改名", galleryItems: [],
					provenance: { type: "imported" }, importedPackageSha256: job.payloadSha256,
				}],
			},
		}));
		job = { ...job, status: "committed", result: {
			suiteId: job.plannedSuiteId, suiteName: pet.name, assetCount: 1, committedRevision: 2,
		} };
		changed!(job);
		changed!(job);
	}
	return { root, storage, library, button, action, discover, install, handoff, notice, complete,
		fail() {
			job = { ...job, status: "failed", errorCode: "invalid-manifest" };
			changed!(job);
		},
	};
}

it("tracks one download across a preference redraw and switches once despite repeated terminal events", async () => {
	const ui = await mountDiscovery();
	ui.action().click();
	expect(ui.action().disabled).toBe(true);
	ui.action().click();
	expect(ui.install).toHaveBeenCalledExactlyOnceWith(pet.id, pet.releaseId, expect.any(String));
	await vi.waitFor(() => expect(ui.root.querySelector("[data-suite-install-status]")).not.toBeNull());
	const pending = ui.action();
	commitSandboxPreferencesFromAnotherWindow(ui.storage, (prefs) => ({ ...prefs, dividerPercent: 64 }));
	await vi.waitFor(() => expect(pending.isConnected).toBe(false));
	expect(ui.action().disabled).toBe(true);
	expect(ui.handoff.tryBeginIdle).not.toHaveBeenCalled();
	ui.complete();
	await vi.waitFor(() => expect(ui.notice()).toContain("已换上"));
	expect(ui.library().activeSuiteId).toBe("local-whale");
	expect(ui.library().suites).toHaveLength(2);
	expect(ui.handoff.tryBeginIdle).toHaveBeenCalledOnce();
	expect(ui.root.querySelectorAll("[data-console-toast-item]")).toHaveLength(1);
	expect(ui.button('[data-hub-tab="mine"]').getAttribute("aria-selected")).toBe("true");
	ui.discover();
	expect(ui.action().textContent).toBe("正在使用");
	expect(ui.action().disabled).toBe(true);
	expect(ui.action("namesake").disabled).toBe(false);
});

it("keeps a busy pet active without initiating the ordinary interrupting handoff", async () => {
	const ui = await mountDiscovery();
	ui.handoff.tryBeginIdle.mockResolvedValue(false);
	ui.action().click();
	await flushMicrotasks();
	ui.complete();
	await vi.waitFor(() => expect(ui.notice()).toContain("正在工作"));
	expect(ui.library().activeSuiteId).toBe("default-suite");
	expect(ui.action().textContent).toBe("已拥有");
	expect(ui.handoff.begin).not.toHaveBeenCalled();
	expect(ui.handoff.stopRequest).not.toHaveBeenCalled();
});

it("preserves a different selection made while downloading", async () => {
	const ui = await mountDiscovery();
	ui.action().click();
	await flushMicrotasks();
	commitSandboxPreferencesFromAnotherWindow(ui.storage, (prefs) => ({
		...prefs,
		suiteLibrary: {
			activeSuiteId: "selected-elsewhere",
			suites: [...prefs.suiteLibrary.suites, {
				...prefs.suiteLibrary.suites[0], id: "selected-elsewhere", galleryItems: [],
			}],
		},
	}));
	ui.complete();
	await vi.waitFor(() => expect(ui.notice()).toContain("已保留当前桌宠"));
	expect(ui.library().activeSuiteId).toBe("selected-elsewhere");
	expect(ui.library().suites).toHaveLength(3);
	expect(ui.handoff.tryBeginIdle).not.toHaveBeenCalled();
});

it("downloads from details without requesting a switch", async () => {
	const ui = await mountDiscovery();
	if (!HTMLDialogElement.prototype.showModal) {
		HTMLDialogElement.prototype.showModal = function () { this.open = true; };
		onTestFinished(() => { Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal"); });
	}
	ui.button('[data-hub-pet="whale"] [data-hub-preview]').click();
	document.querySelector<HTMLButtonElement>('dialog [data-hub-install="save"]')!.click();
	await flushMicrotasks();
	ui.complete();
	await vi.waitFor(() => expect(ui.notice()).toContain("已加入我的桌宠"));
	expect(ui.library().activeSuiteId).toBe("default-suite");
	expect(ui.library().suites).toHaveLength(2);
	expect(ui.handoff.tryBeginIdle).not.toHaveBeenCalled();
});

it("allows a fresh retry after either a rejected download or a failed install job", async () => {
	const ui = await mountDiscovery();
	ui.install.mockRejectedValueOnce("hub-integrity");
	ui.action().click();
	await vi.waitFor(() => expect(ui.notice()).toContain("校验未通过"));
	ui.action().click();
	await flushMicrotasks();
	ui.fail();
	await vi.waitFor(() => expect(ui.action().disabled).toBe(false));
	expect(ui.library().suites).toHaveLength(1);
	expect(ui.handoff.tryBeginIdle).not.toHaveBeenCalled();
	ui.action().click();
	await flushMicrotasks();
	ui.complete();
	await vi.waitFor(() => expect(ui.library().activeSuiteId).toBe("local-whale"));
	expect(new Set(ui.install.mock.calls.map((call) => call[2])).size).toBe(3);
});
