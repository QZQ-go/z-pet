// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import { commitSandboxPreferencesFromAnotherWindow, flushMicrotasks, readSandboxPreferences } from "../pet-app/test-helpers";
import { mountPetConsoleApp } from "./app";
import type { PetHubClient, PetHubPet } from "./pet-hub-client";
import { createStorageStub, createTestAppearance, openSuitePanel, seedTwoSuitePreferences } from "./test-helpers";

const pets: PetHubPet[] = ["小鲸鱼", "云朵", "团子"].map((name, i) => ({
	id: String(i), name, author: "作者", description: "介绍", tags: ["原创"],
	releaseId: "release-" + i, sha256: String(i).repeat(64), hashes: [String(i).repeat(64)],
	sizeBytes: 65536, previews: [{ position: 0, slot: "idle" }, { position: 3, slot: "working" }],
}));

let dispose: (() => void) | undefined;
afterEach(() => {
	dispose?.();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});

async function open(storage = createStorageStub(), catalog = vi.fn<PetHubClient["catalog"]>(async () => pets)) {
	const root = document.createElement("div");
	document.body.append(root);
	vi.stubGlobal("localStorage", storage);
	const preview = vi.fn(async () => "data:image/webp;base64,AA==");
	dispose = await mountPetConsoleApp(root, {
		storage, appearance: createTestAppearance(), petHubClient: { catalog, preview, install: vi.fn() },
	});
	expect(catalog).not.toHaveBeenCalled();
	openSuitePanel(root);
	await flushMicrotasks();
	const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
	return { root, button, storage, catalog, preview };
}

it("keeps recommendations separate and never requests the catalog on the local page after dismissal", async () => {
	const ui = await open();
	expect(ui.root.querySelectorAll("[data-suite-list] article")).toHaveLength(1);
	expect(ui.root.querySelectorAll("[data-hub-pet]")).toHaveLength(2);
	expect(ui.button("[data-hub-all]").textContent).toContain("3 只");
	ui.button("[data-hub-dismiss]").click();
	await vi.waitFor(() => expect(ui.button("[data-hub-online]").hidden).toBe(true));
	expect(readSandboxPreferences(ui.storage).petRecommendationsDismissed).toBe(true);
	dispose!();
	const reopened = await open(ui.storage);
	expect(reopened.catalog).not.toHaveBeenCalled();
	expect(reopened.preview).not.toHaveBeenCalled();
	reopened.button("[data-hub-tab=discover]").click();
	await flushMicrotasks();
	expect(reopened.catalog).toHaveBeenCalledOnce();
	expect(reopened.root.querySelectorAll("[data-hub-pet]")).toHaveLength(3);
	expect(reopened.button("[data-hub-local]").hidden).toBe(true);
	reopened.button("[data-hub-tab=discover]").dispatchEvent(new KeyboardEvent("keydown", { key: "Home" }));
	expect(reopened.button("[data-hub-online]").hidden).toBe(true);
	expect(document.activeElement).toBe(reopened.button("[data-hub-tab=mine]"));
	expect(reopened.root.querySelector("[data-hub-pet]")).toBeNull();
});

it("shows one suggestion with two local pets and permanently retires it at three", async () => {
	const storage = createStorageStub();
	await seedTwoSuitePreferences(storage);
	const ui = await open(storage);
	expect(ui.root.querySelectorAll("[data-hub-pet]")).toHaveLength(1);
	commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
		...preferences,
		suiteLibrary: {
			...preferences.suiteLibrary,
			suites: [...preferences.suiteLibrary.suites, { ...preferences.suiteLibrary.suites[1], id: "third-pet", name: "新桌宠" }],
		},
	}));
	await vi.waitFor(() => expect(ui.root.querySelectorAll("[data-suite-card]")).toHaveLength(3));
	expect(ui.button("[data-hub-online]").hidden).toBe(true);
	dispose!();
	const reopened = await open(storage);
	expect(reopened.catalog).not.toHaveBeenCalled();
	expect(reopened.root.querySelectorAll("[data-suite-card]")).toHaveLength(3);
});

it("keeps local controls usable offline, retries on demand, and escapes names and tags", async () => {
	const catalog = vi.fn<PetHubClient["catalog"]>(async () => [{
		...pets[0], name: '<img src="invalid">', tags: ["<script>"],
	}]).mockRejectedValueOnce(new Error("offline"));
	const { root, button } = await open(createStorageStub(), catalog);
	expect(button("[data-suite-import]").disabled).toBe(false);
	expect(button("[data-hub-retry]")).not.toBeNull();
	button("[data-hub-retry]").click();
	await flushMicrotasks();
	expect(catalog).toHaveBeenCalledTimes(2);
	expect(root.querySelector("[data-hub-pet] h3")?.textContent).toBe('<img src="invalid">');
	expect(root.querySelector("[data-hub-pet] h3 img, [data-hub-pet] script")).toBeNull();
});

it("does not start previews or restore recommendations when a slow request completes after dismissal", async () => {
	let release!: (value: PetHubPet[]) => void;
	const catalog = vi.fn(() => new Promise<PetHubPet[]>((resolve) => { release = resolve; }));
	const { root, preview, button } = await open(createStorageStub(), catalog);
	button("[data-hub-dismiss]").click();
	await vi.waitFor(() => expect(button("[data-hub-online]").hidden).toBe(true));
	release(pets);
	await flushMicrotasks();
	expect(root.querySelector("[data-hub-pet]")).toBeNull();
	expect(preview).not.toHaveBeenCalled();
});
