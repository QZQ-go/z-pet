// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetTheme } from "./pet-theme";
import {
	commitSandboxPreferencesFromAnotherWindow,
	createStorageStub,
	flushMicrotasks,
	seedSandboxPreferences,
} from "./pet-app/test-helpers";
import { encodePreferencesEnvelope } from "./state/pet-preferences-envelope";
import { createBrowserSandboxPreferencesRepository } from "./state/pet-preferences-browser-sandbox-repository";
import { createFakePreferencesRepository } from "./state/pet-preferences-repository-fake";
import {
	createPetPreferencesRepositoryService,
	type PetPreferencesRepositoryService,
} from "./state/pet-preferences-repository-service";
import { PREFERENCES_SANDBOX_STORAGE_KEY } from "./state/pet-preferences-sandbox-keys";
import type { PetPreferencesInput } from "./state/pet-preferences-types";

const activeServices: PetPreferencesRepositoryService[] = [];

/** 每个用例创建的 service 都登记，afterEach 统一 unmount 释放 repository 监听。 */
function track<T extends PetPreferencesRepositoryService>(service: T): T {
	activeServices.push(service);
	return service;
}

afterEach(() => {
	for (const service of activeServices.splice(0)) {
		service.unmount();
	}
	vi.restoreAllMocks();
	delete document.documentElement.dataset.petTheme;
});

function baseSeed(overrides: Partial<PetPreferencesInput> = {}): PetPreferencesInput {
	return {
		petScale: 1,
		appearanceSources: {},
		dividerPercent: 50,
		...overrides,
	};
}

async function mountServiceOverSandbox(
	storage: Storage,
	eventTarget: Pick<Window, "addEventListener" | "removeEventListener"> | null,
) {
	const repository = createBrowserSandboxPreferencesRepository({ storage, eventTarget });
	const service = track(createPetPreferencesRepositoryService({ repository }));
	const mount = await service.mount();
	if (mount.status !== "ready") {
		throw new Error(`sandbox service mount failed: ${mount.status}`);
	}
	return service;
}

function readCurrentTheme(): string | undefined {
	return document.documentElement.dataset.petTheme;
}

async function commitThemeFromService(
	service: PetPreferencesRepositoryService,
	themePreference: "light" | "dark",
) {
	const outcome = await service.submit({
		kind: "app-field",
		fingerprintSource: { themePreference },
		recompute: (current) =>
			current.themePreference === themePreference
				? current
				: { ...current, themePreference },
	});
	if (outcome.status !== "committed" && outcome.status !== "unchanged") {
		throw new Error(`theme commit failed: ${outcome.status}`);
	}
}

describe("mountPetTheme", () => {
	it("applies the committed default light theme immediately", async () => {
		const repository = createFakePreferencesRepository();
		const service = track(createPetPreferencesRepositoryService({ repository }));
		await service.mount();

		// 预置一个旧值：立即应用必须把它纠正为已提交快照的默认主题。
		document.documentElement.dataset.petTheme = "dark";
		const dispose = mountPetTheme(service);

		expect(readCurrentTheme()).toBe("light");
		dispose();
	});

	it("applies a persisted dark preference on mount", async () => {
		const storage = createStorageStub();
		await seedSandboxPreferences(storage, baseSeed({ themePreference: "dark" }));
		const service = await mountServiceOverSandbox(storage, null);

		const dispose = mountPetTheme(service);

		expect(readCurrentTheme()).toBe("dark");
		dispose();
	});

	it("follows another window's committed theme through the sandbox revision chain", async () => {
		const storage = createStorageStub();
		await seedSandboxPreferences(storage, baseSeed());
		// eventTarget=window：与其他窗口共享 storage 事件 + revision 门禁链路。
		const service = await mountServiceOverSandbox(storage, window);
		const dispose = mountPetTheme(service);
		expect(readCurrentTheme()).toBe("light");

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			themePreference: "dark",
		}));

		await vi.waitFor(() => {
			expect(readCurrentTheme()).toBe("dark");
		});
		dispose();
	});

	it("catches up on window focus when the revision event was missed", async () => {
		const storage = createStorageStub();
		await seedSandboxPreferences(storage, baseSeed());
		// eventTarget=null：模拟 revision 事件丢失，只能靠 reload 追平。
		const service = await mountServiceOverSandbox(storage, null);
		const dispose = mountPetTheme(service);

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			themePreference: "dark",
		}));
		await flushMicrotasks(4);
		expect(readCurrentTheme()).toBe("light");

		window.dispatchEvent(new Event("focus"));
		await vi.waitFor(() => {
			expect(readCurrentTheme()).toBe("dark");
		});
		dispose();
	});

	it("catches up when the document becomes visible", async () => {
		const storage = createStorageStub();
		await seedSandboxPreferences(storage, baseSeed());
		const service = await mountServiceOverSandbox(storage, null);
		const dispose = mountPetTheme(service);

		const visibility = vi
			.spyOn(Document.prototype, "visibilityState", "get")
			.mockReturnValue("hidden");
		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			themePreference: "dark",
		}));
		document.dispatchEvent(new Event("visibilitychange"));
		await flushMicrotasks(4);
		expect(readCurrentTheme()).toBe("light");

		visibility.mockReturnValue("visible");
		document.dispatchEvent(new Event("visibilitychange"));
		await vi.waitFor(() => {
			expect(readCurrentTheme()).toBe("dark");
		});
		dispose();
	});

	it("stops theme updates and catch-up reloads after dispose", async () => {
		const storage = createStorageStub();
		await seedSandboxPreferences(storage, baseSeed());
		const service = await mountServiceOverSandbox(storage, window);
		const dispose = mountPetTheme(service);
		dispose();

		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			themePreference: "dark",
		}));
		await flushMicrotasks(4);
		expect(readCurrentTheme()).toBe("light");

		window.dispatchEvent(new Event("focus"));
		await flushMicrotasks(4);
		expect(readCurrentTheme()).toBe("light");
	});

	it("keeps the current attribute when the service has no committed snapshot yet", () => {
		const repository = createFakePreferencesRepository();
		const service = track(createPetPreferencesRepositoryService({ repository }));
		document.documentElement.dataset.petTheme = "dark";

		const dispose = mountPetTheme(service);

		expect(readCurrentTheme()).toBe("dark");
		dispose();
	});

	it("keeps the last applied theme when the catch-up reload fails", async () => {
		const storage = createStorageStub();
		await seedSandboxPreferences(storage, baseSeed({ themePreference: "dark" }));
		const service = await mountServiceOverSandbox(storage, null);
		const dispose = mountPetTheme(service);
		expect(readCurrentTheme()).toBe("dark");

		storage.setItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical, "{ corrupted envelope");
		window.dispatchEvent(new Event("focus"));
		await flushMicrotasks(6);

		expect(readCurrentTheme()).toBe("dark");
		dispose();
	});

	it("never triggers a new persistence commit from focus or visibility catch-up", async () => {
		const repository = createFakePreferencesRepository();
		const commitSpy = vi.spyOn(repository, "commit");
		const service = track(createPetPreferencesRepositoryService({ repository }));
		await service.mount();

		const dispose = mountPetTheme(service);
		window.dispatchEvent(new Event("focus"));
		await flushMicrotasks(4);
		document.dispatchEvent(new Event("visibilitychange"));
		await flushMicrotasks(4);

		expect(commitSpy).not.toHaveBeenCalled();
		dispose();
	});

	it("serves two independent documents from one service without shared disposal", async () => {
		const repository = createFakePreferencesRepository();
		const service = track(createPetPreferencesRepositoryService({ repository }));
		await service.mount();
		const documentA = document.implementation.createHTMLDocument("theme-a");
		const documentB = document.implementation.createHTMLDocument("theme-b");

		const disposeA = mountPetTheme(service, documentA);
		const disposeB = mountPetTheme(service, documentB);
		expect(documentA.documentElement.dataset.petTheme).toBe("light");
		expect(documentB.documentElement.dataset.petTheme).toBe("light");

		await commitThemeFromService(service, "dark");
		await flushMicrotasks(2);
		expect(documentA.documentElement.dataset.petTheme).toBe("dark");
		expect(documentB.documentElement.dataset.petTheme).toBe("dark");

		disposeA();
		await commitThemeFromService(service, "light");
		await flushMicrotasks(2);
		// A 已清理不再跟随；B 的订阅不受 A 的 dispose 影响。
		expect(documentA.documentElement.dataset.petTheme).toBe("dark");
		expect(documentB.documentElement.dataset.petTheme).toBe("light");
		disposeB();
	});

	it("leaves the DOM untouched when disposed while a catch-up reload is in flight", async () => {
		const repository = createFakePreferencesRepository();
		const service = track(createPetPreferencesRepositoryService({ repository }));
		await service.mount();
		const dispose = mountPetTheme(service);
		expect(readCurrentTheme()).toBe("light");

		// 模拟另一窗口直接落盘 dark：本 service 不经事件通道得知，只有 reload 可见。
		const envelope = repository.readDecodedEnvelope();
		if (!envelope) {
			throw new Error("Expected a decoded canonical envelope after mount");
		}
		const nextRevision = envelope.revision + 1;
		repository.writeCanonicalRaw(
			encodePreferencesEnvelope({
				...envelope,
				revision: nextRevision,
				revisionWatermark: Math.max(
					envelope.revisionWatermark ?? envelope.revision,
					nextRevision,
				),
				updatedAt: "2026-09-30T00:00:00Z",
				preferences: { ...envelope.preferences, themePreference: "dark" },
			}),
		);

		repository.holdNextLoad();
		window.dispatchEvent(new Event("focus")); // reload 开始，load 被挂起。
		dispose();
		repository.releaseHeldLoad();
		await flushMicrotasks(6);

		// reload 完成后 service 会 publish dark，但本挂载已 dispose，不再触碰 DOM。
		expect(readCurrentTheme()).toBe("light");
	});
});

describe("production view theme wiring (static contract)", () => {
	const mountedViews: Array<{ file: string; cleanupPattern: RegExp }> = [
		{ file: "console/app.ts", cleanupPattern: /unmountPetTheme\(\)/ },
		{ file: "pet-app.ts", cleanupPattern: /unmountPetTheme/ },
		{ file: "chat/pet-chat-bootstrap.ts", cleanupPattern: /unmountPetTheme\?\.\(\)/ },
		{ file: "bootstrap/quick-input-view.ts", cleanupPattern: /unmountPetTheme\?\.\(\)/ },
		{ file: "bootstrap/story-view.ts", cleanupPattern: /unmountPetTheme\(\)/ },
		{ file: "gallery/pet-gallery-preview-app.ts", cleanupPattern: /unmountPetTheme\(\)/ },
		{ file: "lab/app.ts", cleanupPattern: /unmountPetTheme\(\)/ },
		{ file: "bootstrap/resize-editor-view.ts", cleanupPattern: /unmountPetTheme\(\)/ },
		{ file: "bootstrap/assistant-space-view.ts", cleanupPattern: /unmountPetTheme\?\.\(\)/ },
	];

	it("mounts the theme helper exactly once per mounting view with a cleanup path", () => {
		for (const { file, cleanupPattern } of mountedViews) {
			const source = readFileSync(join(__dirname, file), "utf8");
			const mountCount = source.match(/(?<!\w)mountPetTheme\(/g)?.length ?? 0;
			expect(mountCount, `${file} should call mountPetTheme exactly once`).toBe(1);
			expect(
				cleanupPattern.test(source),
				`${file} should dispose the theme mount on window teardown`,
			).toBe(true);
		}
	});

	it("keeps all nine production theme views reachable from the main route loader", () => {
		const main = readFileSync(join(__dirname, "main.ts"), "utf8");
		for (const route of [
			"console",
			"chat",
			"quick-input",
			"story",
			"gallery-preview",
			"lab",
			"pet-resize-editor",
			"assistant-space",
		]) {
			expect(main, `main.ts should route ${route}`).toContain(`view === "${route}"`);
		}
		expect(main, "main.ts should keep the default pet route").toContain("mountMainPetView");
		expect(mountedViews).toHaveLength(9);
	});

	it("keeps chat theme ownership in the bootstrap and only bridges teardown from the view", () => {
		const view = readFileSync(join(__dirname, "bootstrap/chat-view.ts"), "utf8");
		expect(view).not.toMatch(/(?<!\w)mountPetTheme\(/);
		expect(view).toContain("mounted.controller?.dispose()");
		expect(view).toContain("preferencesRepositoryService?.unmount()");
	});

	it("keeps assistant space cleanup on a single path that removes its unload listener", () => {
		const view = readFileSync(join(__dirname, "bootstrap/assistant-space-view.ts"), "utf8");
		expect(view).toContain("addEventListener('beforeunload', disposeThemeOnUnload, { once: true })");
		expect(view).toContain("removeEventListener('beforeunload', disposeThemeOnUnload)");
	});

	it("keeps quick input free of a second preferences reload on reveal", () => {
		const source = readFileSync(join(__dirname, "bootstrap/quick-input-view.ts"), "utf8");
		expect(source).not.toContain("preferencesService?.reload()");
	});
});
