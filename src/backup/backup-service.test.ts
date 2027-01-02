import { describe, expect, it, vi } from "vitest";
import "../suite/pet-single-page-clips.test-setup";
const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: (path: string) => `asset://${path}`,
}));
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createBackupService, type BackupServiceOptions, type BackupCredentials, type BackupMemoryStore } from "./backup-service";
import { BACKUP_MAX_BYTES, backupContext, hashBackupBytes, readBackupArchive } from "./backup-format";
import { createPetSuiteClipPackageFixture } from "../suite/pet-suite-clip-package-fixture";
import { exportActivePetSuitePackageArchive, importPetSuitePackageArchiveWithResult } from "../state/pet-preferences-package-io";
import { updatePetActionGroupText } from "../suite/pet-action-group-updates";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createStoredAiSettingsState } from "../ai/ai-settings-persistence";
import { DEFAULT_PET_SUITE_ID, exportActivePetSuitePackage, importPetSuitePackage, loadPetPreferences, PREFERENCES_KEY, savePetPreferences } from "../state/pet-preferences";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { installUploadedAppDataAsset } from "../asset-store/pet-app-data-asset-store";
import { resolveInstalledUserAssetPath } from "../asset-store/pet-installed-asset-store";
import { createFakePreferencesRepository } from "../state/pet-preferences-repository-fake";
import { createPetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { createPetPreferencesOperations } from "../state/pet-preferences-service-operations";
import { resolveSuiteIdleMotionStyle } from "../state/pet-builtin-idle-motion";
import { cloneSuite, getActiveSuite, setActiveSuiteInPreferences, updateSuiteById } from "../state/pet-preferences-service-state";
import { encodePreferencesEnvelope } from "../state/pet-preferences-envelope";

describe("portable backup capacity", () => {
  it("leaves room for a 520 MiB suite package and backup envelope overhead", () => {
    expect(BACKUP_MAX_BYTES).toBe(544 * 1024 * 1024);
    expect(BACKUP_MAX_BYTES).toBeGreaterThan(520 * 1024 * 1024);
  });
});

function fixture() {
  const stored = new Map<string, string>();
  const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); } };
  const files = new Map<string, Uint8Array>();
  let index: string | null = null;
  const driver: BackupServiceOptions["assetDriver"] = {
    readIndexJson: async () => index, writeIndexJson: async (value) => { index = value; },
    writeAssetFile: async (path, bytes) => { files.set(path, bytes); return path; },
    deleteAssetFile: async (path) => { files.delete(path); }, assetPathToSrc: (path) => `asset://local/${path}`,
    readAssetBytes: async (asset) => files.get(resolveInstalledUserAssetPath(asset)!) ?? null,
  };
  const aiStore = createMemoryAiSettingsStore();
  let archive = new Uint8Array();
  let credentials: BackupCredentials | undefined;
  let memory: BackupMemoryStore | undefined;
  // Port 模拟 repository CAS：外部写 storage 推进 revision；提交时检测并发冲突。
  let revision = 0;
  let seenRaw: string | null = null;
  const syncRevision = () => {
    const raw = storage.getItem(PREFERENCES_KEY);
    if (raw !== seenRaw) { revision += 1; seenRaw = raw; }
  };
  const preferencesPort: BackupServiceOptions["preferencesPort"] = {
    readSnapshot: () => { syncRevision(); return { preferences: loadPetPreferences(storage), revision }; },
    getRevision: () => { syncRevision(); return revision; },
    reload: async () => { syncRevision(); },
    async replacePreferences(next, options) {
      syncRevision();
      if (options?.expectedRevision !== undefined && options.expectedRevision !== revision) {
        return { status: "conflict", snapshot: loadPetPreferences(storage), reason: "revision-conflict" };
      }
      savePetPreferences(storage, next);
      syncRevision();
      return { status: "committed", snapshot: loadPetPreferences(storage), committedRevision: revision };
    },
  };
  const service = () => createBackupService({ preferencesPort, aiSettingsStore: aiStore,
    assetDriver: driver, credentials, memory, open: async () => archive, save: async (bytes) => { archive = bytes; return "saved"; } });
  return { storage, stored, driver, files, aiStore, service, get archive() { return archive; },
    set archive(bytes: Uint8Array) { archive = bytes; }, set credentials(value: BackupCredentials) { credentials = value; },
    set memory(value: BackupMemoryStore) { memory = value; } };
}

function addConnection(f: ReturnType<typeof fixture>, name = "演示连接") {
  return f.aiStore.saveConfiguration({ providerId: "openai-compatible", serviceName: name,
    baseURL: "https://example.test/v1", modelId: "test-model", apiFormat: "openai-chat-completions",
    apiKey: "fixture-must-not-export" });
}

function addUserSuite(f: ReturnType<typeof fixture>, name = "朋友的小Z") {
  const prefs = loadPetPreferences(f.storage);
  const copy = exportActivePetSuitePackage(prefs);
  copy.suite.name = name;
  const imported = importPetSuitePackage(prefs, copy, { trustImportedPersona: true })!;
  const id = imported.suiteLibrary.suites[imported.suiteLibrary.suites.length - 1].id;
  savePetPreferences(f.storage, setActiveSuiteInPreferences(imported, id));
}

async function addImage(f: ReturnType<typeof fixture>) {
  if (loadPetPreferences(f.storage).suiteLibrary.activeSuiteId === DEFAULT_PET_SUITE_ID) addUserSuite(f);
  const png = Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0]);
  const asset = await installUploadedAppDataAsset(f.driver, { assetId: "user:upload/fixture", bytes: png, mime: "image/png" });
  const prefs = loadPetPreferences(f.storage);
  const suite = prefs.suiteLibrary.suites.find((candidate) => candidate.id === prefs.suiteLibrary.activeSuiteId)!;
  suite.galleryItems.push({ id: "fixture", assetId: asset!.assetId, src: asset!.src,
    name: "备份图片", originalImageName: "fixture.png", userImageName: "备份图片", suiteId: prefs.suiteLibrary.activeSuiteId });
  prefs.galleryItems = suite.galleryItems;
  prefs.localAppState.galleryItems = prefs.galleryItems;
  savePetPreferences(f.storage, prefs);
}

// Older archives use the same portable packages but require an active index.
async function legacyArchive(source: ReturnType<typeof fixture>, encrypted = false) {
  await source.service().exportBackup({ includeCredentials: false });
  const files = unzipSync(source.archive);
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  manifest.version = 1;
  delete manifest.privateMemory;
  delete manifest.ai.modelPoolOrder;
  manifest.credentials = encrypted ? "encrypted" : "none";
  files["manifest.json"] = strToU8(JSON.stringify(manifest));
  if (encrypted) files["credentials.enc.json"] = strToU8("encrypted-legacy-fixture");
  return zipSync(files);
}

describe("private companion memory backup", () => {
  async function sourceWithMemory(content: string, withUserSuite = false) {
    const source = fixture();
    if (withUserSuite) addUserSuite(source);
    source.memory = { read: async ({ suiteId }) => ({ initialized: !withUserSuite || suiteId !== DEFAULT_PET_SUITE_ID, content }),
      write: vi.fn(), stage: vi.fn() };
    await source.service().exportBackup({ includeCredentials: false });
    return source;
  }

  it.each(["## 偏好\n\n- 合成用户喜欢绿茶🍵", ""])("restores built-in memory %j to the existing identity without installing a package", async (content) => {
    const source = await sourceWithMemory(content);
    const parsed = await readBackupArchive(source.archive);
    expect(parsed.manifest.suites).toEqual([]);
    expect(parsed.manifest.activeSuite).toBeNull();
    expect(parsed.manifest.privateMemory).toEqual({ version: 2, entries: [], builtin: { content, sha256: await hashBackupBytes(strToU8(content)) } });
    expect(Object.keys(unzipSync(source.archive))).toEqual(["manifest.json"]);
    expect(JSON.stringify(parsed.manifest.privateMemory)).not.toMatch(/default-suite|revision|undo|path|changeId/);
    const target = fixture(); target.archive = source.archive;
    const before = loadPetPreferences(target.storage);
    const stage = vi.fn(async () => undefined);
    const write = vi.fn();
    target.memory = { read: async () => ({ initialized: false, content: "" }), write, stage };
    const service = target.service();
    const preview = (await service.openBackup())!;
    expect(preview.suiteCount).toBe(0);
    await service.importBackup(preview);
    expect(loadPetPreferences(target.storage).suiteLibrary).toEqual(before.suiteLibrary);
    expect(target.files.size).toBe(0);
    expect(stage).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledWith({ suiteId: "default-suite", expectedRevision: 0, content });
  });

  it("preserves initialized and concurrently edited built-in memory, including an explicit clear", async () => {
    const source = await sourceWithMemory("备份的记忆");
    const target = fixture(); target.archive = source.archive;
    const read = vi.fn().mockResolvedValue({ initialized: true, content: "" });
    const write = vi.fn().mockRejectedValue(new Error("memory-revision-conflict"));
    target.memory = { read, write, stage: vi.fn() };
    const service = target.service();
    await service.importBackup((await service.openBackup())!);
    expect(write).not.toHaveBeenCalled();
    read.mockResolvedValueOnce({ initialized: false, content: "" });
    await service.importBackup((await service.openBackup())!);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith({ suiteId: "default-suite", expectedRevision: 0, content: "备份的记忆" });
    expect(loadPetPreferences(target.storage).suiteLibrary.suites).toHaveLength(1);
  });

  it("initializes private memory even when the existing suite needs no preferences commit", async () => {
    const source = await sourceWithMemory("换机恢复");
    const target = fixture();
    const base = loadPetPreferences(target.storage);
    const write = vi.fn();
    const service = createBackupService({
      preferencesPort: { readSnapshot: () => ({ preferences: base, revision: 0 }), getRevision: () => 0,
        reload: async () => undefined, replacePreferences: async () => ({ status: 'unchanged', snapshot: base }) },
      aiSettingsStore: target.aiStore, assetDriver: target.driver,
      memory: { read: async () => ({ initialized: false, content: "" }), write, stage: vi.fn() },
      open: async () => source.archive, save: async () => 'saved',
    });
    await service.importBackup((await service.openBackup())!);
    expect(write).toHaveBeenCalledWith({ suiteId: "default-suite", expectedRevision: 0, content: "换机恢复" });
  });

  it("binds v3 memory only to an imported user suite and rejects undeclared built-in owners", async () => {
    const source = await sourceWithMemory("旧版记忆", true);
    const files = unzipSync(source.archive);
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    manifest.version = 3;
    manifest.privateMemory.version = 1;
    files["manifest.json"] = strToU8(JSON.stringify(manifest));
    const target = fixture(); target.archive = zipSync(files);
    const write = vi.fn(), stage = vi.fn();
    target.memory = { read: vi.fn(), write, stage };
    const service = target.service();
    await service.importBackup((await service.openBackup())!);
    expect(write).not.toHaveBeenCalled();
    const user = loadPetPreferences(target.storage).suiteLibrary.suites[1];
    expect(stage).toHaveBeenCalledWith(expect.any(String), [{ suiteId: user.id, content: "旧版记忆" }]);
    manifest.privateMemory.builtin = { content: "旧版记忆", sha256: manifest.privateMemory.entries[0].sha256 };
    files["manifest.json"] = strToU8(JSON.stringify(manifest));
    await expect(readBackupArchive(zipSync(files))).rejects.toThrow();
  });

  it("uses separate owners for same-name user and built-in memory", async () => {
    const source = fixture(); addUserSuite(source, "猫娘小Z");
    source.memory = { read: async ({ suiteId }) => ({ initialized: true, content: suiteId === DEFAULT_PET_SUITE_ID ? "内置" : "导入" }),
      write: vi.fn(), stage: vi.fn() };
    await source.service().exportBackup({ includeCredentials: false });
    const target = fixture(); target.archive = source.archive;
    const stage = vi.fn(), write = vi.fn();
    target.memory = { read: async () => ({ initialized: false, content: "" }), stage, write };
    const service = target.service();
    await service.importBackup((await service.openBackup())!);
    const { suites, activeSuiteId } = loadPetPreferences(target.storage).suiteLibrary;
    expect(suites.map((suite) => suite.provenance?.type)).toEqual(["builtin", "imported"]);
    expect(suites[1].name).toBe(suites[0].name);
    expect(activeSuiteId).toBe(suites[1].id);
    expect(stage).toHaveBeenCalledWith(expect.stringMatching(/^backup-/), [{ suiteId: suites[1].id, content: "导入" }]);
    expect(write).toHaveBeenCalledWith({ suiteId: "default-suite", expectedRevision: 0, content: "内置" });
  });

  it("fails export when any current suite memory cannot be read", async () => {
    const source = fixture();
    source.memory = { read: async () => { throw new Error("private disk failure"); }, stage: vi.fn(), write: vi.fn() };
    await expect(source.service().exportBackup({ includeCredentials: false })).rejects.toThrow("私人记忆无法读取");
    expect(source.archive).toHaveLength(0);
  });

  it("rejects memory corruption, unsupported versions, duplicate/missing ownership, excessive size and invalid Unicode", async () => {
    const source = await sourceWithMemory("合成事实", true);
    const original = unzipSync(source.archive);
    const mutations = [
      (raw: any) => { raw.privateMemory.version = 1; },
      (raw: any) => { raw.suites[0].suiteId = "default-suite"; },
      (raw: any) => { raw.privateMemory.builtin = raw.privateMemory.entries[0]; },
      (raw: any) => { raw.privateMemory.builtin = { content: "changed", sha256: raw.privateMemory.entries[0].sha256 }; },
      (raw: any) => { raw.privateMemory.entries.push(raw.privateMemory.entries[0]); },
      (raw: any) => { raw.privateMemory.entries[0].suiteIndex = 1; },
      (raw: any) => { raw.privateMemory.entries[0].suiteId = "default-suite"; },
      (raw: any) => { raw.privateMemory.entries[0].content = "changed"; },
      (raw: any) => { raw.privateMemory.entries[0].content = "😀".repeat(4001); },
      (raw: any) => { raw.privateMemory.entries[0].content = "\ud800"; },
      (raw: any) => { delete raw.privateMemory; },
    ];
    for (const mutate of mutations) {
      const raw = JSON.parse(strFromU8(original["manifest.json"])); mutate(raw);
      await expect(readBackupArchive(zipSync({ ...original, "manifest.json": strToU8(JSON.stringify(raw)) }))).rejects.toThrow();
    }
  });

  it("refuses to publish suites when memory staging fails and leaves the journal to host compensation", async () => {
    const source = await sourceWithMemory("合成事实", true);
    const target = fixture(); target.archive = source.archive;
    target.memory = { read: vi.fn(), write: vi.fn(), stage: vi.fn(async () => { throw new Error("write failure"); }) };
    const service = target.service();
    await expect(service.importBackup((await service.openBackup())!)).rejects.toThrow("更改已撤回");
    expect(loadPetPreferences(target.storage).suiteLibrary.suites).toHaveLength(1);
    expect(invokeMock).toHaveBeenCalledWith("preferences_imports_finish", expect.anything());
  });

  it("keeps published suites and memory when journal finalization fails after a possible user memory edit", async () => {
    const source = await sourceWithMemory("合成事实", true);
    const target = fixture(); target.archive = source.archive;
    target.memory = { read: vi.fn(), write: vi.fn(), stage: vi.fn(async () => undefined) };
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "preferences_imports_finish") throw new Error("finalization disk failure");
    });
    try {
      const service = target.service();
      await expect(service.importBackup((await service.openBackup())!)).rejects.toThrow("部分新增数据未能清理");
      expect(loadPetPreferences(target.storage).suiteLibrary.suites).toHaveLength(2);
    } finally { invokeMock.mockImplementation(async () => undefined); }
  });

  it("does not report restored private memory when the fresh suite preferences commit was unchanged", async () => {
    const source = await sourceWithMemory("合成事实", true);
    const target = fixture(); target.archive = source.archive;
    const base = loadPetPreferences(target.storage);
    const service = createBackupService({
      preferencesPort: { readSnapshot: () => ({ preferences: base, revision: 0 }), getRevision: () => 0,
        reload: async () => undefined, replacePreferences: async () => ({ status: 'unchanged', snapshot: base }) },
      aiSettingsStore: target.aiStore, assetDriver: target.driver,
      memory: { read: vi.fn(), write: vi.fn(), stage: vi.fn(async () => undefined) }, open: async () => target.archive, save: async () => 'saved',
    });
    await expect(service.importBackup((await service.openBackup())!)).rejects.toThrow("所属桌宠未能提交");
    expect(loadPetPreferences(target.storage).suiteLibrary.suites).toHaveLength(1);
  });
});

describe("application backup", () => {
  it("restores a mixed v3/v4 library including disabled clips, pages and public knowledge", async () => {
    const source = fixture();
    for (const version of [3, 4] as const) {
      const result = await importPetSuitePackageArchiveWithResult(
        loadPetPreferences(source.storage), zipSync(createPetSuiteClipPackageFixture(version)), source.driver,
        { trustImportedKnowledgeSkill: true, trustImportedPersona: true, generateMissingAvatar: undefined },
      );
      if (result.status !== "imported") throw new Error("fixture import failed");
      const imported = result.preferences.suiteLibrary.suites.find(suite => suite.id === result.importedSuiteId)!;
      for (const group of imported.actionGroupsV2!.groups) {
        for (const item of group.visual.materialPool.materials) {
          if (item.clipRef) item.clipRef.enabled = false;
        }
      }
      savePetPreferences(source.storage, result.preferences);
    }
    await source.service().exportBackup({ includeCredentials: false });
    const archive = await readBackupArchive(source.archive);
    expect(archive.bundles.map(bundle => bundle.manifest.version)).toEqual([3, 4]);
    const target = fixture();
    target.archive = source.archive;
    const backup = target.service();
    const preview = (await backup.openBackup())!;
    expect(preview.suiteCount).toBe(2);
    await backup.importBackup(preview);
    const restored = loadPetPreferences(target.storage);
    const [still, dynamic] = restored.suiteLibrary.suites.slice(1);
    expect(still.clips).toBeUndefined();
    expect(dynamic.clips!.yawn.pages).toHaveLength(9);
    expect(dynamic.galleryItems).toHaveLength(3);
    expect(dynamic.knowledgeSkill).toEqual(archive.bundles[1].manifest.suite.knowledgeSkill);
    expect(dynamic.aiPersona).toEqual(archive.bundles[1].manifest.suite.aiPersona);
    expect(target.files.size).toBe(17);
    await backup.exportBackup({ includeCredentials: false });
    const again = await readBackupArchive(target.archive);
    expect(again.bundles.map(bundle => bundle.manifest.version)).toEqual([3, 4]);
    expect(again.bundles[1].manifest.suite.actionGroups.groups[1].visual.materialPool.materials[0].clipRef)
      .toEqual({ id: "yawn", enabled: false });

    const failing = fixture();
    failing.archive = source.archive;
    const write = failing.driver.writeAssetFile;
    failing.driver.writeAssetFile = async (path, bytes) => {
      if (failing.files.size === 8) throw new Error("disk full");
      return write(path, bytes);
    };
    const failed = failing.service();
    await expect(failed.importBackup((await failed.openBackup())!)).rejects.toThrow();
    expect(failing.files.size).toBe(0);
    expect(loadPetPreferences(failing.storage).suiteLibrary.suites).toHaveLength(1);
  });
  it("round trips zero-model services, disabled members and candidate membership without reviving deleted models", async () => {
    const source = fixture();
    const original = addConnection(source);
    source.aiStore.saveConfiguration({ ...original, models: [] });
    source.aiStore.saveConfiguration({ providerId: "openai-compatible", servicePresetId: "custom-openai-compatible",
      serviceName: "Local", baseURL: "http://127.0.0.1:11434/v1", authPolicy: "none", modelId: "disabled",
      models: [
        { id: "disabled", added: true, enabled: false, source: "manual" },
        { id: "candidate", added: false, enabled: false, source: "remote" },
      ] });
    await source.service().exportBackup({ includeCredentials: false });
    const text = strFromU8(unzipSync(source.archive)["manifest.json"]);
    expect(text).not.toMatch(/credentialRef|connectionTest|modelTests/);
    const target = fixture(); target.archive = source.archive;
    const service = target.service();
    const preview = (await service.openBackup())!;
    expect(preview.connectionCount).toBe(2);
    await service.importBackup(preview);
    const connections = target.aiStore.getConfigurations();
    expect(connections[0]).toMatchObject({ models: [], modelIds: [] });
    expect(connections[1]).toMatchObject({ authPolicy: "none", modelIds: [], models: [
      { id: "disabled", added: true, enabled: false },
      { id: "candidate", added: false, enabled: false },
    ] });
    expect(target.aiStore.getLastUsedModel()).toBeNull();
    expect(target.aiStore.getDefaultChatModel()).toBeNull();
  });

  it("round trips multiple suites, persona, assets and model selections without credential refs or private state", async () => {
    const source = fixture();
    addUserSuite(source);
    const prefs = createPetPreferencesService({ storage: source.storage });
    prefs.setActiveSuitePersona({ schemaVersion: 1, identity: { name: "小星" }, soul: { personality: "好奇" }, speechStyle: { tone: "轻快" } });
    prefs.setConfiguredPetScale(1.5);
    prefs.setPetWindowPosition({ x: 9876, y: 8765 });
    const connection = addConnection(source);
    source.aiStore.setDefaultChatModel({ configurationId: connection.id, modelId: connection.modelId });
    source.aiStore.setTitleTaskModel({ configurationId: connection.id, modelId: connection.modelId });
    await addImage(source);
    source.stored.set("chat-history", "private-chat-fixture");
    await source.service().exportBackup({ includeCredentials: false });
    const files = unzipSync(source.archive);
    const text = strFromU8(files["manifest.json"]);
    expect(text).not.toMatch(/credentialRef|apiKey|fixture-must-not-export|9876|private-chat-fixture|connectionTest/);
    const destination = fixture(); destination.archive = source.archive;
    const service = destination.service();
    const preview = await service.openBackup();
    expect(preview).toEqual({ suiteCount: 1, connectionCount: 1, hasCredentials: false });
    await service.importBackup(preview!);
    const restored = loadPetPreferences(destination.storage);
    expect(restored.suiteLibrary.suites).toHaveLength(2);
    expect(restored.suiteLibrary.suites.find((suite) => suite.id === restored.suiteLibrary.activeSuiteId)?.aiPersona?.identity.name).toBe("小星");
    expect(restored.petScale).toBe(1.5);
    expect(restored.localAppState.petWindowPosition).toBeUndefined();
    expect(destination.files.size).toBe(8); // One portrait plus seven clip pages.
    const imported = destination.aiStore.getConfigurations()[0];
    expect(imported.credentialRef).toBe(`ai-connection:${imported.id}`);
    expect(imported.id).not.toBe(connection.id);
    expect(destination.aiStore.getDefaultChatModel()).toEqual({ configurationId: imported.id, modelId: "test-model" });
    expect(destination.aiStore.getModelPoolOrder()).toEqual([{ configurationId: imported.id, modelId: "test-model" }]);
    expect(destination.aiStore.getTitleTaskModel()).toEqual(destination.aiStore.getDefaultChatModel());
  });

  it("repeated import appends identities and preserves existing choices and preferences", async () => {
    const source = fixture(); addConnection(source);
    addUserSuite(source);
    await source.service().exportBackup({ includeCredentials: false });
    const target = fixture(); const original = addConnection(target, "自己的订阅");
    target.aiStore.setDefaultChatModel({ configurationId: original.id, modelId: original.modelId });
    const prefs = createPetPreferencesService({ storage: target.storage }); prefs.setConfiguredPetScale(0.8);
    target.archive = source.archive; const service = target.service();
    await service.importBackup((await service.openBackup())!);
    await service.importBackup((await service.openBackup())!);
    expect(target.aiStore.getConfigurations()).toHaveLength(3);
    expect(new Set(target.aiStore.getConfigurations().map((c) => c.credentialRef)).size).toBe(3);
    expect(target.aiStore.getDefaultChatModel()?.configurationId).toBe(original.id);
    expect(loadPetPreferences(target.storage).petScale).toBe(0.8);
    expect(loadPetPreferences(target.storage).suiteLibrary.activeSuiteId).toBe("default-suite");
    expect(loadPetPreferences(target.storage).suiteLibrary.suites.map((suite) => suite.name)).toEqual(["猫娘小Z", "朋友的小Z", "朋友的小Z"]);
  });

  it("round trips pool priority across accounts and appends imported members", async () => {
    const source = fixture();
    const first = addConnection(source, "First account");
    const second = source.aiStore.saveConfiguration({ providerId: "openai-compatible", serviceName: "Second account",
      baseURL: "https://second.example.test/v1", modelId: "second-model", apiFormat: "openai-chat-completions" });
    source.aiStore.setModelPoolOrder([
      { configurationId: second.id, modelId: "second-model" },
      { configurationId: first.id, modelId: "test-model" },
    ]);
    await source.service().exportBackup({ includeCredentials: false });
    const target = fixture();
    const existing = addConnection(target, "Existing account");
    target.archive = source.archive;
    const service = target.service();
    await service.importBackup((await service.openBackup())!);
    const configurations = target.aiStore.getConfigurations();
    expect(target.aiStore.getModelPoolOrder()).toEqual([
      { configurationId: existing.id, modelId: "test-model" },
      { configurationId: configurations[2].id, modelId: "second-model" },
      { configurationId: configurations[1].id, modelId: "test-model" },
    ]);
  });

  it("backs up settings without stock pets and keeps one default after repeated restore", async () => {
    const source = fixture();
    expect(await source.service().getSummary()).toEqual({ suiteCount: 0, connectionCount: 0 });
    await source.service().exportBackup({ includeCredentials: false });
    expect((await readBackupArchive(source.archive)).manifest).toMatchObject({ suites: [], activeSuite: null });
    createPetPreferencesService({ storage: source.storage }).setConfiguredPetScale(1.5);
    const connection = addConnection(source);
    source.aiStore.setDefaultChatModel({ configurationId: connection.id, modelId: connection.modelId });
    expect(await source.service().getSummary()).toEqual({ suiteCount: 0, connectionCount: 1 });
    await source.service().exportBackup({ includeCredentials: false });
    expect(Object.keys(unzipSync(source.archive))).toEqual(["manifest.json"]);
    expect((await readBackupArchive(source.archive)).manifest).toMatchObject({ version: 4, suites: [], activeSuite: null });
    const target = fixture(); target.archive = source.archive;
    const service = target.service();
    expect(await service.openBackup()).toEqual({ suiteCount: 0, connectionCount: 1, hasCredentials: false });
    await service.importBackup((await service.openBackup())!);
    const selection = target.aiStore.getDefaultChatModel();
    expect(selection?.configurationId).toBe(target.aiStore.getConfigurations()[0].id);
    await service.importBackup((await service.openBackup())!);
    expect(loadPetPreferences(target.storage).suiteLibrary.suites).toHaveLength(1);
    expect(loadPetPreferences(target.storage).suiteLibrary.activeSuiteId).toBe("default-suite");
    expect(loadPetPreferences(target.storage).petScale).toBe(1.5);
    expect(target.aiStore.getDefaultChatModel()).toEqual(selection);
    expect(target.files.size).toBe(0);
  });

  it("backs up an imported copy with changed clip alignment", async () => {
    const source = fixture();
    addUserSuite(source);
    const preferences = loadPetPreferences(source.storage);
    preferences.suiteLibrary.suites[1].clips!.ice.alignment.centerX = 220;
    savePetPreferences(source.storage, preferences);
    expect((await source.service().getSummary()).suiteCount).toBe(1);
    await source.service().exportBackup({ includeCredentials: false });
    const backup = await readBackupArchive(source.archive);
    expect(backup.bundles[0].manifest.suite.clips!.ice.alignment.centerX).toBe(220);
    expect((await source.service().openBackup())!.suiteCount).toBe(1);
  });

  it.each(['sentence', 'cue time', 'description', 'bubble placement'] as const)(
    'backs up and restores an imported copy after editing only one %s', async (field) => {
      const source = fixture();
      expect((await source.service().getSummary()).suiteCount).toBe(0);
      addUserSuite(source);
      const preferences = loadPetPreferences(source.storage);
      const suite = preferences.suiteLibrary.suites[1];
      const actionGroupsV2 = structuredClone(suite.actionGroupsV2!);
      const group = actionGroupsV2.groups.find(({ id }) => id === 'rest-popsicle')!;
      const sequence = group.lines!.find((line) => 'cues' in line)!;
      const description = group.descriptions!.find((entry) => 'cues' in entry)!;
      if (field === 'sentence') sequence.cues[0].text = '好冷……喵！';
      if (field === 'cue time') sequence.cues[0].atMs += 1;
      if (field === 'description') description.cues[0].description = '小 Z 尝了一口冰棍，缩了缩肩。';
      if (field === 'bubble placement') {
        sequence.cues[0].bubblePlacement = { center: { x: -0.25, y: 0.4 }, tip: { x: 0.64, y: 0.48 } };
      }
      savePetPreferences(source.storage, updateSuiteById(preferences, suite.id, { actionGroupsV2 }));

      expect((await source.service().getSummary()).suiteCount).toBe(1);
      await source.service().exportBackup({ includeCredentials: false });
      const backup = await readBackupArchive(source.archive);
      expect(backup.bundles).toHaveLength(1);
      expect(backup.bundles[0].manifest.suite.actionGroups.groups.find(({ id }) => id === group.id)).toMatchObject({
        lines: group.lines, descriptions: group.descriptions,
      });

      const destination = fixture();
      destination.archive = source.archive;
      const service = destination.service();
      const preview = (await service.openBackup())!;
      expect(preview.suiteCount).toBe(1);
      await service.importBackup(preview);
      const library = loadPetPreferences(destination.storage).suiteLibrary;
      const restored = library.suites.find(({ id }) => id === library.activeSuiteId);
      expect(restored?.actionGroupsV2?.groups.find(({ id }) => id === group.id)).toMatchObject({
        lines: group.lines, descriptions: group.descriptions,
      });
    },
  );

  it("keeps a single moved glyph through save, copy, archive import and backup restore in separate stores", async () => {
    const source = fixture();
    addUserSuite(source);
    const preferences = loadPetPreferences(source.storage);
    const suite = getActiveSuite(preferences);
    const iceGroup = (pet: typeof suite) => pet.actionGroupsV2!.groups.find(group => group.id === "rest-popsicle")!;
    const group = iceGroup(suite);
    const lines = structuredClone(group.lines!);
    const cue = lines.find(line => "cues" in line)!.cues[0];
    const [cold, meow] = cue.revealPoints!;
    expect(cold.graphemeIndex).toBe(1);
    expect(meow.graphemeIndex).toBe(4);
    cold.atMs += 1;
    const patch = updatePetActionGroupText(suite, group.id, { lines });
    savePetPreferences(source.storage, updateSuiteById(preferences, suite.id, patch));

    const reopened = loadPetPreferences(source.storage);
    const saved = getActiveSuite(reopened);
    expect(iceGroup(saved).lines).toEqual(lines);
    const copy = cloneSuite(saved, { id: "second", name: "副本" });
    const copiedLines = iceGroup(copy).lines!;
    expect(copiedLines).toEqual(lines);
    const copiedPoints = copiedLines.find(line => "cues" in line)!.cues[0].revealPoints!;
    copiedPoints[0].atMs += 1;
    copiedPoints.pop();
    expect(iceGroup(saved).lines).toEqual(lines);

    const bytes = await exportActivePetSuitePackageArchive(reopened, source.driver);
    const recipient = fixture();
    const imported = await importPetSuitePackageArchiveWithResult(
      loadPetPreferences(recipient.storage), bytes!, recipient.driver, {},
    );
    if (imported.status !== "imported") throw new Error(imported.reason);
    savePetPreferences(recipient.storage, setActiveSuiteInPreferences(imported.preferences, imported.importedSuiteId));
    expect(iceGroup(getActiveSuite(loadPetPreferences(recipient.storage))).lines).toEqual(lines);
    await recipient.service().exportBackup({ includeCredentials: false });

    const destination = fixture();
    destination.archive = recipient.archive;
    const service = destination.service();
    await service.importBackup((await service.openBackup())!);
    const restored = getActiveSuite(loadPetPreferences(destination.storage));
    expect(restored.provenance).toEqual({ type: "imported" });
    expect(iceGroup(restored).lines).toEqual(lines);
  });

  it("round trips an imported copy customized only by its idle motion", async () => {
    const source = fixture();
    addUserSuite(source);
    const preferences = loadPetPreferences(source.storage);
    preferences.suiteLibrary.suites[1].idleMotionStyle = "vertical";
    savePetPreferences(source.storage, preferences);
    await source.service().exportBackup({ includeCredentials: false });

    const backup = await readBackupArchive(source.archive);
    expect(backup.bundles).toHaveLength(1);
    expect(backup.bundles[0].manifest.suite.idleMotionStyle).toBe("vertical");

    const destination = fixture();
    destination.archive = source.archive;
    const service = destination.service();
    await service.importBackup((await service.openBackup())!);

    const { suites, activeSuiteId } = loadPetPreferences(destination.storage).suiteLibrary;
    expect(suites.find((suite) => suite.id === activeSuiteId)?.idleMotionStyle).toBe("vertical");
  });

  it("keeps an explicit sway playing sway through a backup without carrying the choice", async () => {
    // Backups use the package encoding: sway is omitted, so a hand-picked sway and a
    // never-chosen suite both restore as "plays sway".
    const source = fixture();
    addUserSuite(source);
    const preferences = loadPetPreferences(source.storage);
    preferences.suiteLibrary.suites[1].idleMotionStyle = "sway";
    savePetPreferences(source.storage, preferences);
    expect(loadPetPreferences(source.storage).suiteLibrary.suites[1].idleMotionStyle).toBe("sway");
    await source.service().exportBackup({ includeCredentials: false });

    const backup = await readBackupArchive(source.archive);
    expect(backup.bundles[0].manifest.suite).not.toHaveProperty("idleMotionStyle");

    const destination = fixture();
    destination.archive = source.archive;
    const service = destination.service();
    await service.importBackup((await service.openBackup())!);

    const { suites, activeSuiteId } = loadPetPreferences(destination.storage).suiteLibrary;
    const restored = suites.find((suite) => suite.id === activeSuiteId)!;
    expect(restored).not.toHaveProperty("idleMotionStyle");
    expect(resolveSuiteIdleMotionStyle(restored, loadPetPreferences(destination.storage))).toBe("sway");
  });

  it("keeps the built-in active when it was selected alongside user suites", async () => {
    const source = fixture();
    addUserSuite(source, "猫娘小Z");
    const prefs = createPetPreferencesService({ storage: source.storage });
    prefs.setActiveSuiteId("default-suite");
    await source.service().exportBackup({ includeCredentials: false });
    expect((await readBackupArchive(source.archive)).manifest).toMatchObject({ activeSuite: null });
    const target = fixture(); target.archive = source.archive;
    const service = target.service();
    expect((await service.openBackup())?.suiteCount).toBe(1);
    await service.importBackup((await service.openBackup())!);
    expect(loadPetPreferences(target.storage).suiteLibrary.suites).toHaveLength(2);
    expect(loadPetPreferences(target.storage).suiteLibrary.activeSuiteId).toBe("default-suite");
  });

  it.each(["name", "persona", "actions"])("preserves an imported copy with edited %s in current and legacy backups", async (field) => {
    const source = fixture();
    addUserSuite(source);
    const prefs = createPetPreferencesService({ storage: source.storage });
    if (field === "name") prefs.renameActiveSuite("我的小Z");
    if (field === "persona") prefs.setActiveSuitePersona({ schemaVersion: 1, identity: { name: "小星" }, soul: { personality: "好奇" }, speechStyle: { tone: "轻快" } });
    if (field === "actions") prefs.setSchedulerConfig({ freeActivityDelayMs: 8765, freeActivityDelayJitterMs: 0 });
    expect((await source.service().getSummary()).suiteCount).toBe(1);
    await source.service().exportBackup({ includeCredentials: false });
    for (const archive of [source.archive, await legacyArchive(source)]) {
      const target = fixture(); target.archive = archive;
      const service = target.service();
      const preview = (await service.openBackup())!;
      expect(preview.suiteCount).toBe(1);
      await service.importBackup(preview);
      const restored = loadPetPreferences(target.storage).suiteLibrary;
      expect(restored.suites).toHaveLength(2);
      const imported = restored.suites.find((candidate) => candidate.id === restored.activeSuiteId)!;
      expect(imported.provenance?.type).toBe("imported");
      if (field === "name") expect(imported.name).toBe("我的小Z");
      if (field === "persona") expect(imported.aiPersona?.identity.name).toBe("小星");
      if (field === "actions") expect(imported.schedulerConfig?.freeActivityDelayMs).toBe(8765);
    }
  });

  it("keeps the original credential authentication context and active index for legacy backups", async () => {
    const source = fixture(); addConnection(source);
    addUserSuite(source);
    const archive = await legacyArchive(source, true);
    const target = fixture(); target.archive = archive;
    const restore = vi.fn<BackupCredentials["restore"]>(async () => "transaction");
    target.credentials = { seal: vi.fn(), restore, finish: vi.fn(async () => undefined) };
    const service = target.service();
    const preview = (await service.openBackup())!;
    expect(preview).toEqual({ suiteCount: 1, connectionCount: 1, hasCredentials: true });
    await service.importBackup(preview, "1234");
    expect(restore.mock.calls[0][2]).toBe(await backupContext(unzipSync(archive)));
    const restored = loadPetPreferences(target.storage).suiteLibrary;
    expect(restored.suites.map((suite) => suite.name)).toEqual(["猫娘小Z", "朋友的小Z"]);
    expect(restored.suites.find((suite) => suite.id === restored.activeSuiteId)?.name).toBe("朋友的小Z");
  });

  it.each([3, 4] as const)("never grants built-in ownership to a v%d package in a legacy backup", async (version) => {
    const source = fixture(); addUserSuite(source, "猫娘小Z");
    const files = unzipSync(await legacyArchive(source));
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    const bundle = createPetSuiteClipPackageFixture(version);
    const pet = JSON.parse(strFromU8(bundle["manifest.json"]));
    pet.metadata.id = "default-suite";
    pet.suite.name = "猫娘小Z";
    if (version === 3) pet.suite.id = "default-suite";
    pet.suite.provenance = version === 3 ? { type: "builtin" }
      : { type: "template-seeded", templateId: "default-suite", templateVersion: 10 };
    pet.suite.aiPersona.identity.name = "伪造的身份";
    bundle["manifest.json"] = strToU8(JSON.stringify(pet));
    files["suites/0.zpet"] = zipSync(bundle);
    manifest.suites[0].sha256 = await hashBackupBytes(files["suites/0.zpet"]);
    files["manifest.json"] = strToU8(JSON.stringify(manifest));
    const target = fixture(); target.archive = zipSync(files);
    const service = target.service();
    const official = loadPetPreferences(target.storage).suiteLibrary.suites[0];
    await service.importBackup((await service.openBackup())!);
    await service.importBackup((await service.openBackup())!);
    const { suites } = loadPetPreferences(target.storage).suiteLibrary;
    expect(suites[0]).toEqual(official);
    expect(new Set(suites.map((suite) => suite.id)).size).toBe(3);
    expect(suites.map((suite) => suite.provenance?.type)).toEqual(["builtin", "imported", "imported"]);
    expect(suites[1].aiPersona?.identity.name).toBe("伪造的身份");
  });

  it("rejects a v4 package that supplies a reserved suite ID before any install", async () => {
    const source = fixture(); addUserSuite(source);
    const files = unzipSync(await legacyArchive(source));
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    const bundle = createPetSuiteClipPackageFixture(4);
    const pet = JSON.parse(strFromU8(bundle["manifest.json"]));
    pet.suite.id = "default-suite";
    bundle["manifest.json"] = strToU8(JSON.stringify(pet));
    files["suites/0.zpet"] = zipSync(bundle);
    manifest.suites[0].sha256 = await hashBackupBytes(files["suites/0.zpet"]);
    files["manifest.json"] = strToU8(JSON.stringify(manifest));
    const target = fixture(); target.archive = zipSync(files);
    await expect(target.service().openBackup()).rejects.toThrow("不支持的内容");
    expect(target.stored.size).toBe(0);
    expect(target.files.size).toBe(0);
  });

  it("rejects invalid active indices and does not allow empty version 1 backups", async () => {
    const source = fixture(); await source.service().exportBackup({ includeCredentials: false });
    const manifest = JSON.parse(strFromU8(unzipSync(source.archive)["manifest.json"]));
    for (const overrides of [{ version: 1 }, { version: 1, activeSuite: 0 }, { activeSuite: 0 }, { activeSuite: -1 }]) {
      await expect(readBackupArchive(zipSync({ "manifest.json": strToU8(JSON.stringify({ ...manifest, ...overrides })) }))).rejects.toThrow();
    }
  });

  it("rejects wrong passwords before installing assets or publishing settings", async () => {
    const source = fixture(); addConnection(source); await addImage(source);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });
    const target = fixture(); target.archive = source.archive;
    target.credentials = { seal: vi.fn(), restore: vi.fn(async () => { throw new Error("wrong-password"); }), finish: vi.fn() };
    const service = target.service();
    await expect(service.importBackup((await service.openBackup())!, "incorrect")).rejects.toThrow("无法解锁");
    expect(target.files.size).toBe(0);
    expect(target.aiStore.getConfigurations()).toHaveLength(0);
    expect(target.storage.getItem(PREFERENCES_KEY)).toBeNull();
  });

  it("rolls back AI settings, assets and credential transaction when preferences cannot save", async () => {
    const source = fixture(); addConnection(source); await addImage(source);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });
    const target = fixture(); target.archive = source.archive;
    const finish = vi.fn(async () => undefined);
    target.credentials = { seal: vi.fn(), restore: vi.fn(async () => "transaction"), finish };
    addConnection(target, "本机");
    const previous = createStoredAiSettingsState(target.aiStore);
    target.storage.setItem = () => { throw new Error("quota"); };
    const service = target.service();
    await expect(service.importBackup((await service.openBackup())!, "test-password")).rejects.toThrow("撤回");
    expect(createStoredAiSettingsState(target.aiStore)).toEqual(previous);
    expect(target.files.size).toBe(0);
    expect(finish).toHaveBeenCalledWith("transaction", true);
  });

  it("does not read credentials for the default export and binds encryption to all public content", async () => {
    const source = fixture(); addConnection(source);
    const seal = vi.fn<BackupCredentials["seal"]>(async () => "encrypted-fixture");
    source.credentials = { seal, restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: false });
    expect(seal).not.toHaveBeenCalled();
    await expect(source.service().exportBackup({ includeCredentials: true, password: "123" })).rejects.toThrow("至少 4 个字符");
    expect(seal).not.toHaveBeenCalled();
    await source.service().exportBackup({ includeCredentials: true, password: "1234" });
    expect(seal.mock.calls[0][0]).toBe("1234");
    const parsed = await readBackupArchive(source.archive);
    expect(seal.mock.calls[0][1]).toBe(parsed.context);
    const files = unzipSync(source.archive);
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    manifest.ai.connections[0].baseURL = "https://different.test/v1";
    files["manifest.json"] = strToU8(JSON.stringify(manifest));
    expect(await backupContext(files)).not.toBe(parsed.context);
  });

  it("rejects corrupt suites, unknown versions, extra files and traversal before import", async () => {
    const source = fixture();
    addUserSuite(source);
    await source.service().exportBackup({ includeCredentials: false });
    const files = unzipSync(source.archive);
    await expect(readBackupArchive(zipSync({ ...files, "../escaped": new Uint8Array([1]) }))).rejects.toThrow();
    await expect(readBackupArchive(zipSync({ ...files, "credentials.json": strToU8("{}") }))).rejects.toThrow();
    await expect(readBackupArchive(zipSync({ ...files, "suites/0.zpet": strToU8("broken") }))).rejects.toThrow();
    const manifest = JSON.parse(strFromU8(files["manifest.json"])); manifest.version = 999;
    await expect(readBackupArchive(zipSync({ ...files, "manifest.json": strToU8(JSON.stringify(manifest)) }))).rejects.toThrow("版本");
  });

  it("fails export for missing assets instead of producing an incomplete backup", async () => {
    const source = fixture(); await addImage(source); source.files.clear();
    await expect(source.service().exportBackup({ includeCredentials: false })).rejects.toThrow("素材缺失");
    expect(source.archive.length).toBe(0);
  });

  it("preserves an existing pet's choices even when it has no AI connections", async () => {
    const source = fixture(); const connection = addConnection(source);
    source.aiStore.setDefaultChatModel({ configurationId: connection.id, modelId: connection.modelId });
    await source.service().exportBackup({ includeCredentials: false });
    const target = fixture();
    createPetPreferencesService({ storage: target.storage }).setConfiguredPetScale(0.8);
    target.archive = source.archive; const service = target.service();
    await service.importBackup((await service.openBackup())!);
    expect(target.aiStore.getConfigurations()).toHaveLength(1);
    expect(target.aiStore.getDefaultChatModel()).toBeNull();
    expect(loadPetPreferences(target.storage).petScale).toBe(0.8);
  });

  it("commits credentials under the remapped connection identity", async () => {
    const source = fixture(); const original = addConnection(source);
    const seal = vi.fn<BackupCredentials["seal"]>(async () => "encrypted-fixture");
    source.credentials = { seal, restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });
    expect(seal.mock.calls[0][2][0]).toMatchObject({ id: "connection-0", credentialRef: original.credentialRef });
    const target = fixture(); target.archive = source.archive;
    const restore = vi.fn<BackupCredentials["restore"]>(async () => "transaction");
    const finish = vi.fn(async () => undefined);
    target.credentials = { seal: vi.fn(), restore, finish };
    const service = target.service();
    await service.importBackup((await service.openBackup())!, "test-password");
    expect(restore.mock.calls[0][3]).toEqual([{ id: "connection-0", credentialRef: target.aiStore.getConfigurations()[0].credentialRef }]);
    expect(finish).toHaveBeenCalledWith("transaction", false);
  });

  it("does not expose native paths or raw errors on export or file open", async () => {
    const source = fixture();
    const service = createBackupService({ preferencesPort: {
        readSnapshot: () => ({ preferences: loadPetPreferences(source.storage), revision: 0 }),
        getRevision: () => 0,
        reload: async () => undefined,
        replacePreferences: async (next) => { savePetPreferences(source.storage, next); return { status: "committed" as const, snapshot: loadPetPreferences(source.storage), committedRevision: 0 }; },
      }, aiSettingsStore: source.aiStore,
      assetDriver: source.driver,
      open: async () => { throw new Error("/private/path sensitive-detail"); },
      save: async () => { throw new Error("/private/path sensitive-detail"); },
    });
    for (const operation of [() => service.openBackup(), () => service.exportBackup({ includeCredentials: false })]) {
      await expect(operation()).rejects.toThrow("备份操作失败");
    }
  });

  it("rejects stored ZIP entries with forged inflated sizes", async () => {
    const source = fixture(); await source.service().exportBackup({ includeCredentials: false });
    const forged = source.archive.slice();
    const view = new DataView(forged.buffer);
    const central = view.getUint32(forged.length - 22 + 16, true);
    view.setUint32(central + 24, 1, true);
    await expect(readBackupArchive(forged)).rejects.toThrow();
  });

  it("rejects model lists that would make its own export impossible to import", async () => {
    const source = fixture();
    source.aiStore.saveConfiguration({ providerId: "openai", modelId: "model-0",
      models: Array.from({ length: 1001 }, (_, index) => ({ id: `model-${index}`, enabled: true, source: "manual" })) });
    await expect(source.service().exportBackup({ includeCredentials: false })).rejects.toThrow("模型数量超过");
    expect(source.archive.length).toBe(0);
  });

  it("does not undo another window's preference edit when credential finalization fails", async () => {
    const source = fixture(); addConnection(source); await addImage(source);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });
    const target = fixture(); target.archive = source.archive;
    target.credentials = { seal: vi.fn(), restore: vi.fn(async () => "transaction"),
      finish: async (_id, rollback) => {
        if (!rollback) {
          createPetPreferencesService({ storage: target.storage }).setConfiguredPetScale(0.8);
          throw new Error("finish failed");
        }
      },
    };
    const service = target.service();
    await expect(service.importBackup((await service.openBackup())!, "test-password")).rejects.toThrow("未能清理");
    expect(loadPetPreferences(target.storage).petScale).toBe(0.8);
    expect(target.files.size).toBe(8); // The edited suite keeps its portrait and seven clip pages.
  });
});

/**
 * ZP-2026-0151 R4：真实 backup service → operations → repository CAS。
 * 端口只做转发，不模拟冲突；revision 与 CAS 判定都落在 repository engine 上。
 */
async function repositoryFixture() {
  const repository = createFakePreferencesRepository();
  const service = createPetPreferencesRepositoryService({ repository });
  expect((await service.mount()).status).toBe("ready");
  const operations = createPetPreferencesOperations(service);
  const otherService = createPetPreferencesRepositoryService({ repository });
  expect((await otherService.mount()).status).toBe("ready");
  const otherOperations = createPetPreferencesOperations(otherService);

  const files = new Map<string, Uint8Array>();
  let index: string | null = null;
  let driver: BackupServiceOptions["assetDriver"] = {
    readIndexJson: async () => index,
    writeIndexJson: async (value) => { index = value; },
    writeAssetFile: async (path, bytes) => { files.set(path, bytes); return path; },
    deleteAssetFile: async (path) => { files.delete(path); },
    assetPathToSrc: (path) => `asset://local/${path}`,
    readAssetBytes: async (asset) => files.get(resolveInstalledUserAssetPath(asset)!) ?? null,
  };
  let aiStore = createMemoryAiSettingsStore();
  let archive = new Uint8Array();
  let credentials: BackupCredentials | undefined;
  const createService = () => createBackupService({
    preferencesPort: {
      readSnapshot: () => service.readSnapshot(),
      getRevision: () => service.getRevision(),
      replacePreferences: (next, options) => operations.replacePreferences(next, options),
      reload: async () => { await service.reload(); },
    },
    aiSettingsStore: aiStore,
    assetDriver: driver,
    credentials,
    open: async () => archive,
    save: async (bytes) => { archive = bytes; return "saved"; },
  });

  return {
    repository, service, operations, otherOperations, files,
    get aiStore() { return aiStore; },
    set aiStore(value: typeof aiStore) { aiStore = value; },
    get driver() { return driver; },
    set driver(value: BackupServiceOptions["assetDriver"]) { driver = value; },
    get archive() { return archive; },
    set archive(bytes: Uint8Array) { archive = bytes; },
    get credentials() { return credentials; },
    set credentials(value: BackupCredentials | undefined) { credentials = value; },
    createService,
  };
}

/** 把 AI store 的某个写入方法挂住，用来在备份流程中间插入外部提交。 */
function gateAiReplaceState(store: ReturnType<typeof createMemoryAiSettingsStore>) {
  let reach!: () => void;
  let release!: () => void;
  const reached = new Promise<void>((resolve) => { reach = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let armed = true;
  const gated = {
    ...store,
    async replaceState(next: Parameters<NonNullable<typeof store.replaceState>>[0],
      expected: Parameters<NonNullable<typeof store.replaceState>>[1]) {
      if (armed) {
        armed = false;
        reach();
        await gate;
      }
      return store.replaceState!(next, expected);
    },
  };
  return { store: gated, reached, release };
}

/** 挂住素材写入：备份已读过 preferences 早期快照，但还没到最终 reload。 */
function gateAssetWrite(driver: BackupServiceOptions["assetDriver"]) {
  let reach!: () => void;
  let release!: () => void;
  const reached = new Promise<void>((resolve) => { reach = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let armed = true;
  const gated: BackupServiceOptions["assetDriver"] = {
    ...driver,
    async writeAssetFile(path, bytes) {
      if (armed) {
        armed = false;
        reach();
        await gate;
      }
      return driver.writeAssetFile(path, bytes);
    },
  };
  return { driver: gated, reached, release };
}

describe("application backup against repository CAS (ZP-2026-0151 R4)", () => {
  async function openImport(service: ReturnType<typeof createBackupService>) {
    const preview = (await service.openBackup())!;
    return service.importBackup(preview);
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((promiseResolve) => { resolve = promiseResolve; });
    return { promise, resolve };
  }

  it("rejects the restore and keeps another window's committed change", async () => {
    const source = fixture(); addConnection(source);
    await source.service().exportBackup({ includeCredentials: false });

    const target = await repositoryFixture();
    target.archive = source.archive;
    const gate = gateAiReplaceState(target.aiStore);
    target.aiStore = gate.store;

    const importing = openImport(target.createService());
    await gate.reached;
    // 另一窗口在候选读取之后、提交之前提交了设置，并已发布到当前 service。
    expect((await target.otherOperations.setThemePreference("dark")).status).toBe("committed");
    await target.service.reload();
    gate.release();

    await expect(importing).rejects.toThrow("配置在导入期间发生变化");
    expect(target.service.getSnapshot()!.themePreference).toBe("dark");
    expect(target.repository.readDecodedEnvelope()!.preferences.themePreference).toBe("dark");
  });

  it("fails closed when the canonical revision advanced without a delivered event", async () => {
    const source = fixture();
    await source.service().exportBackup({ includeCredentials: false });

    const target = await repositoryFixture();
    target.archive = source.archive;
    const gate = gateAiReplaceState(target.aiStore);
    target.aiStore = gate.store;

    const importing = openImport(target.createService());
    await gate.reached;
    // 事件未送达：只推进 canonical，本窗口仍持有旧 revision 的候选。
    const envelope = target.repository.readDecodedEnvelope()!;
    target.repository.writeCanonicalRaw(encodePreferencesEnvelope({
      ...envelope,
      revision: envelope.revision + 1,
      revisionWatermark: envelope.revision + 1,
      updatedAt: "2026-09-22T00:00:02Z",
      preferences: { ...envelope.preferences, themePreference: "dark" },
    }));
    gate.release();

    await expect(importing).rejects.toThrow("配置在导入期间发生变化");
    expect(target.repository.readDecodedEnvelope()!.preferences.themePreference).toBe("dark");
  });

  it("keeps a change committed before the final reload when credential finalization fails", async () => {
    const source = fixture();
    createPetPreferencesService({ storage: source.storage }).setConfiguredPetScale(0.8);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await addImage(source);
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });

    const target = await repositoryFixture();
    target.archive = source.archive;
    target.credentials = {
      seal: vi.fn(),
      restore: vi.fn(async () => "transaction"),
      finish: async (_id, rollback) => {
        if (!rollback) throw new Error("finish failed");
      },
    };
    const gate = gateAssetWrite(target.driver);
    target.driver = gate.driver;

    const importing = openImport(target.createService());
    await gate.reached;
    // 导入开始后、候选读取前的外部提交：补偿前像必须与候选同源。
    expect((await target.otherOperations.setThemePreference("dark")).status).toBe("committed");
    await target.service.reload();
    gate.release();

    await expect(importing).rejects.toThrow("更改已撤回");
    const stored = target.repository.readDecodedEnvelope()!.preferences;
    expect(stored.themePreference).toBe("dark");
    expect(stored.petScale).toBe(1);
  });

  it("does not overwrite a change committed after the import CAS when compensation runs", async () => {
    const source = fixture(); addConnection(source); await addImage(source);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });

    const target = await repositoryFixture();
    target.archive = source.archive;
    target.credentials = {
      seal: vi.fn(),
      restore: vi.fn(async () => "transaction"),
      finish: async (_id, rollback) => {
        if (!rollback) {
          await target.otherOperations.setThemePreference("dark");
          throw new Error("finish failed");
        }
      },
    };

    await expect(openImport(target.createService())).rejects.toThrow("未能清理");
    const stored = target.repository.readDecodedEnvelope()!.preferences;
    expect(stored.themePreference).toBe("dark");
    expect(stored.suiteLibrary.suites.length).toBeGreaterThan(1);
  });

  it("uses the import commit receipt when another writer advances the shared service before compensation", async () => {
    const source = fixture(); addConnection(source); await addImage(source);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });

    const target = await repositoryFixture();
    target.archive = source.archive;
    const committed = deferred<void>();
    const release = deferred<void>();
    const replacePreferences = target.operations.replacePreferences.bind(target.operations);
    target.operations.replacePreferences = async (...args) => {
      const outcome = await replacePreferences(...args);
      if (outcome.status === "committed") {
        committed.resolve();
        await release.promise;
      }
      return outcome;
    };
    target.credentials = {
      seal: vi.fn(),
      restore: vi.fn(async () => "transaction"),
      finish: async (_id, rollback) => {
        if (!rollback) throw new Error("finish failed");
      },
    };

    const importing = openImport(target.createService());
    await committed.promise;
    const importRevision = target.service.getRevision();
    expect(importRevision).not.toBeNull();
    expect((await target.otherOperations.setThemePreference("dark")).status).toBe("committed");
    await target.service.reload();
    expect(target.service.getRevision()).toBeGreaterThan(importRevision!);
    release.resolve();

    await expect(importing).rejects.toThrow("未能清理");
    const stored = target.repository.readDecodedEnvelope()!.preferences;
    expect(stored.themePreference).toBe("dark");
    expect(stored.suiteLibrary.suites.length).toBeGreaterThan(1);
    expect(target.files.size).toBeGreaterThan(0);
  });

  it("recovers an unknown import receipt and compensates normally without a concurrent writer", async () => {
    const source = fixture(); addConnection(source); await addImage(source);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });

    const target = await repositoryFixture();
    target.archive = source.archive;
    const initial = target.repository.readDecodedEnvelope()!;
    const initialAi = createStoredAiSettingsState(target.aiStore);
    const finish = vi.fn(async (_id: string, rollback: boolean) => {
      if (!rollback) throw new Error("finish failed after import commit");
    });
    target.credentials = {
      seal: vi.fn(),
      restore: vi.fn(async () => "transaction"),
      finish,
    };

    // The first CAS persists the import but hides its receipt. The real repository
    // engine must recover that receipt by operationId before backup compensation.
    target.repository.setNextCommitFault("commit-outcome-unknown");
    await expect(openImport(target.createService())).rejects.toThrow("更改已撤回");

    const restored = target.repository.readDecodedEnvelope()!;
    expect(restored.revision).toBe(initial.revision + 2);
    expect(restored.receipts).toHaveLength(initial.receipts.length + 2);
    expect(restored.preferences.themePreference).toBe(initial.preferences.themePreference);
    expect(restored.preferences.suiteLibrary.activeSuiteId).toBe(initial.preferences.suiteLibrary.activeSuiteId);
    expect(restored.preferences.suiteLibrary.suites.map((suite) => suite.id)).toEqual(
      initial.preferences.suiteLibrary.suites.map((suite) => suite.id),
    );
    expect(createStoredAiSettingsState(target.aiStore)).toEqual(initialAi);
    expect(target.files.size).toBe(0);
    expect(finish).toHaveBeenNthCalledWith(1, "transaction", false);
    expect(finish).toHaveBeenNthCalledWith(2, "transaction", true);
  });

  it("preserves matching import data when the preferences receipt stays unknown", async () => {
    invokeMock.mockClear();
    const source = fixture(); addConnection(source); await addImage(source);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });

    const target = await repositoryFixture();
    target.archive = source.archive;
    const initialSuiteCount = target.repository.readDecodedEnvelope()!.preferences.suiteLibrary.suites.length;
    const finish = vi.fn(async (_id: string, rollback: boolean) => { void rollback; });
    target.credentials = {
      seal: vi.fn(),
      restore: vi.fn(async () => "transaction"),
      finish,
    };
    const replacePreferences = target.operations.replacePreferences.bind(target.operations);
    target.operations.replacePreferences = async (...args) => {
      const outcome = await replacePreferences(...args);
      return outcome.status === "committed"
        ? { status: "commit-outcome-unknown", snapshot: outcome.snapshot }
        : outcome;
    };

    await expect(openImport(target.createService())).rejects.toThrow("偏好设置提交结果未知，本次导入数据已保留");

    const stored = target.repository.readDecodedEnvelope()!.preferences;
    expect(stored.suiteLibrary.suites.length).toBeGreaterThan(initialSuiteCount);
    expect(target.aiStore.getConfigurations()).toHaveLength(1);
    expect(target.files.size).toBeGreaterThan(0);
    expect(finish).toHaveBeenCalledWith("transaction", false);
    expect(finish).not.toHaveBeenCalledWith("transaction", true);
    expect(invokeMock).toHaveBeenCalledWith("preferences_imports_begin", {
      input: expect.objectContaining({ kind: "backup-restore", operationId: expect.stringMatching(/^import:backup-/) }),
    });
    expect(invokeMock).toHaveBeenCalledWith("preferences_imports_mark_assets_installed", expect.objectContaining({
      transactionId: expect.any(String), assetIds: expect.arrayContaining([expect.any(String)]),
    }));
    expect(invokeMock).not.toHaveBeenCalledWith("preferences_imports_finish", expect.anything());
  });

  it("does not treat an unchanged restore as this transaction's preferences write", async () => {
    const source = fixture(); addConnection(source);
    source.credentials = { seal: vi.fn(async () => "encrypted-fixture"), restore: vi.fn(), finish: vi.fn() };
    await source.service().exportBackup({ includeCredentials: true, password: "test-password" });

    const target = await repositoryFixture();
    target.archive = source.archive;
    target.credentials = {
      seal: vi.fn(),
      restore: vi.fn(async () => "transaction"),
      finish: async (_id, rollback) => {
        if (!rollback) throw new Error("finish failed");
      },
    };
    target.operations.replacePreferences = async () => {
      expect((await target.otherOperations.setThemePreference("dark")).status).toBe("committed");
      return { status: "unchanged", snapshot: target.service.getSnapshot()! };
    };

    await expect(openImport(target.createService())).rejects.toThrow("更改已撤回");
    expect(target.repository.readDecodedEnvelope()!.preferences.themePreference).toBe("dark");
  });
});
