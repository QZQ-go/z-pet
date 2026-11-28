import { describe, expect, test, vi } from "vitest";
import { createTauriAppScopedAiSettingsStore } from "./ai-settings-persistence";
import { createTauriAppScopedAiFirstRunSetupRecordStore } from "./ai-first-run-setup-persistence";
import { withAtomicSettingsWrite, writeAiSettingsFile, type AtomicSettingsStore } from "./ai-settings-store-loader";

// ZP-2026-0181：AI 设置文件由宿主原子提交，plugin-store 只负责读取、缓存与跨窗口通知。
const invokeMock = vi.hoisted(() => vi.fn<(command: string, args?: unknown) => Promise<unknown>>());
const pluginLoad = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: pluginLoad }));

/**
 * 与 plugin-store 的 Store 同形：get / set / entries / reload / onKeyChange，外加一个不该被
 * 用到的 save。断言用 spies 里的 mock；store 上的成员按接口类型标注（vi.fn 的类型会丢掉
 * get 的泛型）。
 */
function pluginStore(seed: Record<string, unknown>) {
	const state: Record<string, unknown> = { ...seed };
	const set = vi.fn(async (key: string, value: unknown): Promise<void> => {
		state[key] = value;
	});
	const save = vi.fn(async (): Promise<void> => {
		throw new Error("plugin-store save() must not be used for the settings file");
	});
	const entries = vi.fn(async (): Promise<Array<[key: string, value: unknown]>> => Object.entries(state));
	const reload = vi.fn(async (): Promise<void> => undefined);
	const onKeyChange = vi.fn(async (): Promise<() => void> => () => undefined);
	const store: AtomicSettingsStore = {
		get: (async (key: string) => state[key]) as unknown as AtomicSettingsStore["get"],
		set: set as unknown as AtomicSettingsStore["set"],
		save,
		entries: entries as unknown as NonNullable<AtomicSettingsStore["entries"]>,
		reload: reload as unknown as NonNullable<AtomicSettingsStore["reload"]>,
		onKeyChange: onKeyChange as unknown as NonNullable<AtomicSettingsStore["onKeyChange"]>,
	};
	return { store, state, spies: { set, save, entries, reload, onKeyChange } };
}

function writtenContent(): Record<string, unknown> {
	expect(invokeMock).toHaveBeenCalledTimes(1);
	const [command, args] = invokeMock.mock.calls[0] as [string, { content: Record<string, unknown> }];
	expect(command).toBe("user_profile_write_settings");
	return args.content;
}

describe("atomic settings store adapter", () => {
	test("commits the whole cache through the host writer instead of plugin-store's overwrite", async () => {
		const { store, spies } = pluginStore({ state: { configurations: [] }, firstRunSetup: { deferred: true } });
		const writeFile = vi.fn(async () => undefined);
		await withAtomicSettingsWrite(store, writeFile).save();
		expect(writeFile).toHaveBeenCalledTimes(1);
		expect(writeFile).toHaveBeenCalledWith({
			state: { configurations: [] },
			firstRunSetup: { deferred: true },
		});
		expect(spies.save).not.toHaveBeenCalled();
	});

	test("keeps reads, writes, reload and cross-window notifications on the plugin store", async () => {
		const { store, state, spies } = pluginStore({ state: { configurations: [] } });
		const wrapped = withAtomicSettingsWrite(store);
		await wrapped.set("firstRunSetup", { deferred: true });
		expect(await wrapped.get<unknown>("firstRunSetup")).toEqual({ deferred: true });
		expect(state.firstRunSetup).toEqual({ deferred: true });
		expect(spies.set).toHaveBeenCalledWith("firstRunSetup", { deferred: true });
		await wrapped.reload?.({ ignoreDefaults: true });
		expect(spies.reload).toHaveBeenCalledWith({ ignoreDefaults: true });
		const listener = vi.fn();
		const unlisten = await wrapped.onKeyChange?.("state", listener);
		expect(spies.onKeyChange).toHaveBeenCalledWith("state", listener);
		expect(typeof unlisten).toBe("function");
	});

	test("refuses to save a cache it cannot serialize", async () => {
		const { store } = pluginStore({});
		const { entries: _entries, ...withoutEntries } = store;
		const writeFile = vi.fn(async () => undefined);
		await expect(withAtomicSettingsWrite(withoutEntries, writeFile).save()).rejects.toThrow("cannot be serialized");
		expect(writeFile).not.toHaveBeenCalled();
	});

	test("does not advertise reload or onKeyChange that the underlying store lacks", () => {
		const { store } = pluginStore({});
		const { reload: _reload, onKeyChange: _onKeyChange, ...bare } = store;
		const wrapped = withAtomicSettingsWrite(bare);
		expect(wrapped.reload).toBeUndefined();
		expect(wrapped.onKeyChange).toBeUndefined();
	});

	test("the default writer only hands the content to the host command", async () => {
		invokeMock.mockClear();
		await writeAiSettingsFile({ state: { configurations: [] } });
		expect(writtenContent()).toEqual({ state: { configurations: [] } });
	});
});

describe("desktop settings stores save through the atomic writer", () => {
	test("AI connections are persisted together with the first-run record in one atomic write", async () => {
		invokeMock.mockClear();
		const { store, spies } = pluginStore({ firstRunSetup: { deferred: true } });
		pluginLoad.mockResolvedValue(store);
		const settings = await createTauriAppScopedAiSettingsStore();
		const saved = settings.saveConfiguration({ providerId: "openai", modelId: "first-model" });
		await expect(settings.flush!()).resolves.toBeUndefined();
		expect(pluginLoad).toHaveBeenCalledWith("ai-settings.json", { defaults: {}, autoSave: false });
		expect(spies.save).not.toHaveBeenCalled();
		const content = writtenContent();
		expect(content.firstRunSetup).toEqual({ deferred: true });
		expect(content.state).toMatchObject({ configurations: [{ id: saved.id, modelId: "first-model" }] });
	});

	test("a failed atomic write surfaces through flush and is retried by the next change", async () => {
		invokeMock.mockClear();
		pluginLoad.mockResolvedValue(pluginStore({}).store);
		const settings = await createTauriAppScopedAiSettingsStore();
		invokeMock.mockRejectedValueOnce("settings-write-failed");
		settings.saveConfiguration({ providerId: "openai", modelId: "first-attempt" });
		await expect(settings.flush!()).rejects.toBe("settings-write-failed");
		settings.saveConfiguration({ providerId: "openai", modelId: "retry-model" });
		await expect(settings.flush!()).resolves.toBeUndefined();
		expect(invokeMock).toHaveBeenCalledTimes(2);
	});

	test("the first-run record takes the same atomic path and keeps the AI connections", async () => {
		invokeMock.mockClear();
		const { store, spies } = pluginStore({ state: { configurations: [{ id: "kept" }] } });
		pluginLoad.mockResolvedValue(store);
		const records = await createTauriAppScopedAiFirstRunSetupRecordStore();
		records.defer();
		await vi.waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(1));
		expect(spies.save).not.toHaveBeenCalled();
		const content = writtenContent();
		expect(content.state).toEqual({ configurations: [{ id: "kept" }] });
		expect(content.firstRunSetup).toBeDefined();
	});
});
