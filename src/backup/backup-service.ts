import { strToU8 } from "fflate";
import { createTauriCompanionMemoryClient, type CompanionMemoryClient } from "../assistant/companion-memory";
import { createStoredAiSettingsState } from "../ai/ai-settings-persistence";
import { createMemoryAiSettingsStore, type AiSettingsStore, type AiModelSelection } from "../ai/ai-settings-store";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { collectAppDataAssetReferenceCounts, deleteAppDataAsset, loadAppDataAssetStoreIndex, type AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { buildInstalledUserAssetRegistry } from "../asset-store/pet-installed-asset-store";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { createTauriAppDataAssetStoreDriver } from "../asset-store/pet-tauri-app-data-asset-store";
import { invokeTauriCommand, tauriFileWriteOptions } from "../shell/tauri-command-policy";
import type { PetSuitePackageExportDriver } from "../suite/pet-suite-package-export";
import { exportActivePetSuitePackageArchive, importPetSuitePackageBundleWithResult } from "../state/pet-preferences-package-io";
import {
  beginImportTransaction,
  finishImportTransaction,
  markImportAssetsInstalled,
  markImportPreferencesCommitted,
} from "../state/pet-preferences-imports-journal";
import { DEFAULT_PET_SUITE_ID, isBuiltinPetSuite, sanitizePetPreferences, type PetPreferences, type PetSuite } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { getBackupSuites } from "./backup-suites";
import { BACKUP_MAX_BYTES, BACKUP_MAX_OBJECTS, BACKUP_TOO_LARGE, BackupError, backupContext, exportBackupAiSettings, hashBackupBytes, readBackupArchive, writeBackupArchive, type BackupManifest, type ParsedBackup } from "./backup-format";

export interface BackupPreview {
  suiteCount: number;
  connectionCount: number;
  hasCredentials: boolean;
}

export interface BackupPreferencesSnapshot {
  preferences: PetPreferences;
  revision: number;
}

/**
 * ZP-2026-0067 Wave 4：备份的 preferences 读写端口。
 * 读取走 repository snapshot；导入提交与补偿回滚走 CAS 整库替换
 * （`replacePreferences` 不自动 rebase，冲突即失败）；补偿前用
 * `getRevision` 绑定导入提交结果，外部提交后不覆盖并报告部分恢复。
 */
export interface BackupPreferencesPort {
  /**
   * 原子读取已发布 snapshot 与其 revision（ZP-2026-0151 R4）：候选 preferences
   * 和提交时的 expectedRevision 必须来自同一次读取，否则旧候选会覆盖并发提交。
   */
  readSnapshot(): BackupPreferencesSnapshot | null;
  getRevision(): number | null;
  replacePreferences(
    next: PetPreferences,
    options: { operationId?: string; expectedRevision: number },
  ): Promise<PetPreferencesSubmitOutcome>;
  reload(): Promise<void>;
}
interface CredentialSource { id: string; credentialRef: string; providerId: string; legacyProviderId?: string }
interface CredentialMapping { id: string; credentialRef: string }
export interface BackupCredentials {
  seal(password: string, context: string, connections: CredentialSource[]): Promise<string>;
  restore(envelope: string, password: string, context: string, mappings: CredentialMapping[]): Promise<string>;
  finish(transactionId: string, rollback: boolean): Promise<void>;
}
export interface BackupMemoryStore {
  read(input: { suiteId: string }): Promise<{ content: string; initialized: boolean }>;
  write: CompanionMemoryClient["write"];
  /** Persist unpublished memory under the existing imports transaction before preferences CAS. */
  stage(transactionId: string, entries: { suiteId: string; content: string }[]): Promise<void>;
}
export interface BackupService {
  credentialsSupported: boolean;
  getSummary(): Promise<{ suiteCount: number; connectionCount: number }>;
  exportBackup(options: { includeCredentials: boolean; password?: string }): Promise<"saved" | "cancelled">;
  openBackup(): Promise<BackupPreview | null>;
  importBackup(preview: BackupPreview, password?: string): Promise<void>;
}
export interface BackupServiceOptions {
  preferencesPort: BackupPreferencesPort;
  aiSettingsStore: AiSettingsStore;
  assetDriver: AppDataAssetStoreDriver & PetSuitePackageExportDriver;
  credentials?: BackupCredentials;
  memory?: BackupMemoryStore;
  open(): Promise<Uint8Array | null>;
  save(bytes: Uint8Array): Promise<"saved" | "cancelled">;
  installedAssetRegistry?: InstalledAssetRegistry;
}

export function createBackupService(options: BackupServiceOptions): BackupService {
  const { preferencesPort: preferencesPortOption, aiSettingsStore: aiStore, assetDriver: driver, credentials } = options;
  const opened = new WeakMap<BackupPreview, ParsedBackup>();
  let busy = false;
  async function exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (busy) throw new BackupError("备份操作正在进行，请稍候。");
    busy = true;
    try { return await action(); }
    catch (error) {
      if (error instanceof BackupError) throw error;
      throw new BackupError("备份操作失败，请检查文件和存储空间后重试。");
    } finally { busy = false; }
  }
  function preferences(): PetPreferences {
    const snapshot = preferencesPortOption.readSnapshot();
    if (!snapshot) throw new BackupError("偏好设置尚未就绪，请稍后重试。");
    return snapshot.preferences;
  }
  async function memorySnapshots(snapshot: PetPreferences): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const suite of snapshot.suiteLibrary.suites) {
      if (!options.memory) {
        if (suite.aiPersona && "memorySummary" in suite.aiPersona) {
          throw new BackupError("当前环境无法读取私人记忆，请在桌面应用中完成备份。");
        }
        continue;
      }
      try {
        const memory = await options.memory.read({ suiteId: suite.id });
        if (memory.initialized) result.set(suite.id, memory.content);
      } catch { throw new BackupError("有桌宠的私人记忆无法读取，备份未完成。请重试恢复记忆存储后再导出。"); }
    }
    return result;
  }
  return {
    credentialsSupported: Boolean(credentials),
    async getSummary() {
      return exclusive(async () => {
        await aiStore.refresh?.();
        return { suiteCount: getBackupSuites(preferences()).length, connectionCount: aiStore.getConfigurations().length };
      });
    },
    exportBackup({ includeCredentials, password = "" }) {
      return exclusive(async () => {
        if (includeCredentials && (!credentials || [...password].length < 4 || new TextEncoder().encode(password).length > 1024)) {
          throw new BackupError("包含 AI 凭据时，请设置至少 4 个字符且不超过 1024 字节的备份密码。");
        }
        await aiStore.refresh?.();
        const snapshot = preferences();
        const originalConnections = aiStore.getConfigurations();
        const ai = exportBackupAiSettings(aiStore);
        const memories = await memorySnapshots(snapshot);
        const suites = getBackupSuites(snapshot);
        if (suites.length > BACKUP_MAX_OBJECTS) throw new BackupError("套组超过备份支持的 100 个上限。");
        const files: Record<string, Uint8Array> = {};
        const suiteEntries: BackupManifest["suites"] = [];
        let total = 0;
        for (const [index, suite] of suites.entries()) {
          const bytes = await exportActivePetSuitePackageArchive(snapshot, driver, suite.id);
          if (!bytes) throw new BackupError("有套组素材缺失，无法完成备份。请检查套组后重试。");
          total += bytes.length;
          if (total > BACKUP_MAX_BYTES) throw new BackupError(BACKUP_TOO_LARGE);
          const path = `suites/${index}.zpet`;
          files[path] = bytes;
          suiteEntries.push({ path, sha256: await hashBackupBytes(bytes) });
        }
        const activeSuiteIndex = suites.findIndex((suite) => suite.id === snapshot.suiteLibrary.activeSuiteId);
        const builtin = memories.get(DEFAULT_PET_SUITE_ID);
        const manifest: BackupManifest = {
          format: "zpet-backup", version: 4, createdAt: new Date().toISOString(), suites: suiteEntries,
          activeSuite: activeSuiteIndex < 0 ? null : activeSuiteIndex,
          preferences: { petScale: snapshot.petScale, performancePowerMode: snapshot.performancePowerMode },
          ai, credentials: includeCredentials ? "encrypted" : "none",
          privateMemory: {
            version: 2,
            entries: await Promise.all(suites.flatMap((suite, suiteIndex) => {
              const content = memories.get(suite.id);
              return content === undefined ? [] : [hashBackupBytes(strToU8(content)).then((sha256) => ({ suiteIndex, content, sha256 }))];
            })),
            ...(builtin === undefined ? {} : { builtin: { content: builtin, sha256: await hashBackupBytes(strToU8(builtin)) } }),
          },
        };
        files["manifest.json"] = strToU8(JSON.stringify(manifest));
        const envelope = includeCredentials ? await credentials!.seal(password, await backupContext(files),
          originalConnections.map((connection, index) => ({
            id: `connection-${index}`, credentialRef: connection.credentialRef, providerId: connection.providerId,
            ...(connection.servicePresetId === "opencode-go" ? { legacyProviderId: "opencode-go" } : {}),
          }))) : undefined;
        return options.save(writeBackupArchive(files, envelope));
      });
    },
    openBackup() {
      return exclusive(async () => {
        const bytes = await options.open();
        if (!bytes) return null;
        const parsed = await readBackupArchive(bytes);
        const preview: BackupPreview = { suiteCount: parsed.bundles.length,
          connectionCount: parsed.manifest.ai.connections.length, hasCredentials: Boolean(parsed.envelope) };
        opened.set(preview, parsed);
        return preview;
      });
    },
    importBackup(preview, password = "") {
      return exclusive(async () => {
        const backup = opened.get(preview);
        if (!backup) throw new BackupError("请重新选择备份文件。");
        if (backup.envelope && !credentials) throw new BackupError("请在桌面应用中导入包含 AI 凭据的备份。");
        if (!aiStore.replaceState) throw new BackupError("当前环境不支持备份恢复。");
        const memories = backup.manifest.privateMemory?.entries ?? [];
        const builtin = backup.manifest.privateMemory?.builtin;
        if ((memories.length || builtin) && !options.memory) throw new BackupError("含私人记忆的备份请在桌面应用中导入。");
        if (builtin && !preferences().suiteLibrary.suites.some(isBuiltinPetSuite)) {
          throw new BackupError("未找到内置小 Z，无法恢复私人记忆。请重新打开应用后重试。");
        }
        const restoreId = `backup-${crypto.randomUUID()}`;
        const sourceAi = backup.manifest.ai;
        const idMap = new Map(sourceAi.connections.map((connection, index) => [connection.id, `${restoreId}-${index}`]));
        const remap = (selection: AiModelSelection | null) => selection
          ? { configurationId: idMap.get(selection.configurationId)!, modelId: selection.modelId } : null;
        const connections = sourceAi.connections.map((connection) => ({ ...connection, id: idMap.get(connection.id)!,
          credentialRef: `ai-connection:${idMap.get(connection.id)!}`, testRevision: 0 }));
        const importedModelPoolOrder = sourceAi.modelPoolOrder?.map((selection) => remap(selection)!)
          ?? createMemoryAiSettingsStore({ configurations: connections,
            defaultChatModel: remap(sourceAi.defaultChatModel), lastUsedModel: remap(sourceAi.lastUsedModel) }).getModelPoolOrder();
        let credentialTransaction: string | undefined;
        let previousAi: ReturnType<typeof createStoredAiSettingsState> | undefined;
        let writtenAi: ReturnType<typeof createStoredAiSettingsState> | undefined;
        let preferencesWritten = false;
        let builtinMemoryPublished = false;
        let preferencesOutcomeUnknown = false;
        let committedRevision: number | null = null;
        let previousPreferences: PetPreferences | undefined;
        const packageIds = new Set<string>();
        const importedSuites: PetSuite[] = [];
        let restoredActiveSuiteId: string | undefined;
        // imports 事务 journal（Wave 4）：登记失败不阻断导入（reconciliation
        // 缺席时回退既有补偿回滚语义）。
        const journalOperationId = `import:${restoreId}`;
        const journal = async (action: () => Promise<void>): Promise<void> => {
          try { await action(); } catch { /* journal 尽力而为 */ }
        };
        const begin = () => beginImportTransaction({
          transactionId: restoreId,
          operationId: journalOperationId,
          kind: "backup-restore",
          // packageIds 在资产安装循环中才确定；journal 意图先于资产落盘，
          // 清单以 mark_assets_installed 的 assetIds 为准。
          packageIds: [],
        });
        // Memory restoration relies on this journal for crash recovery; it cannot be best effort.
        if (memories.length) await begin(); else await journal(begin);
        try {
          // Authenticate before installing any assets or publishing connections.
          if (backup.envelope) credentialTransaction = await credentials!.restore(backup.envelope, password, backup.context,
            sourceAi.connections.map((connection) => ({ id: connection.id, credentialRef: `ai-connection:${idMap.get(connection.id)!}` })));
          const stagedPreferences = preferences();
          const existingMemory = builtin && await options.memory!.read({ suiteId: DEFAULT_PET_SUITE_ID });
          for (const [index, bundle] of backup.bundles.entries()) {
            const packageId = `${restoreId}-${index}`;
            const suiteId = `${restoreId}-suite-${index}`;
            packageIds.add(packageId);
            const result = await importPetSuitePackageBundleWithResult(stagedPreferences, bundle, driver, {
              suiteId,
              createPackageInstanceId: () => packageId,
              trustImportedPersona: true,
              trustImportedKnowledgeSkill: true,
            });
            if (result.status !== "imported") throw new BackupError("套组素材安装失败，请检查可用存储空间后重试。");
            const suite = result.preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);
            if (suite?.provenance?.type !== "imported") throw new BackupError("备份中的套组身份无效。");
            importedSuites.push(suite);
            if (index === backup.manifest.activeSuite) restoredActiveSuiteId = suiteId;
          }
          await aiStore.refresh?.();
          previousAi = createStoredAiSettingsState(aiStore);
          // Asset installation can take a while: re-read the canonical state before merging.
          // 候选与 expectedRevision 必须同源（ZP-2026-0151 R4）：先追平外部 revision，
          // 再用一次原子读取拿到「快照 + 它对应的 revision」。
          await preferencesPortOption.reload();
          const base = preferencesPortOption.readSnapshot();
          if (!base) throw new BackupError("偏好设置尚未就绪，请稍后重试。");
          const latest = base.preferences;
          // 补偿前像必须是候选所基于的那份快照；更早的 staged 状态不能作为回退目标。
          previousPreferences = latest;
          const assetIndex = await loadAppDataAssetStoreIndex(driver);
          const registry = buildInstalledUserAssetRegistry(assetIndex);
          const installedAssetIds = [...new Set(
            assetIndex.assets
              .map((asset) => asset.packageId && packageIds.has(asset.packageId) ? asset.assetId : null)
              .filter((assetId): assetId is string => Boolean(assetId)),
          )];
          await journal(() => markImportAssetsInstalled(restoreId, installedAssetIds));
          const emptyAi = previousAi.configurations.length === 0 && !previousAi.modelSelectionInitialized;
          const pristine = emptyAi && isPristinePreferences(latest);
          const nextAi = createMemoryAiSettingsStore({ ...previousAi, configurations: [...previousAi.configurations, ...connections],
            modelPoolOrder: [...previousAi.modelPoolOrder, ...importedModelPoolOrder],
            ...(pristine ? { defaultChatModel: remap(sourceAi.defaultChatModel), lastUsedModel: remap(sourceAi.lastUsedModel),
              titleTaskModel: remap(sourceAi.titleTaskModel), modelSelectionInitialized: sourceAi.modelSelectionInitialized } : {}) });
          writtenAi = createStoredAiSettingsState(nextAi);
          const nextPreferences = sanitizePetPreferences({ ...latest, installedAssetRegistry: registry,
            suiteLibrary: { suites: [...latest.suiteLibrary.suites, ...importedSuites],
              activeSuiteId: pristine && restoredActiveSuiteId ? restoredActiveSuiteId : latest.suiteLibrary.activeSuiteId },
            ...(pristine ? { ...backup.manifest.preferences,
              localAppState: { ...latest.localAppState, petScale: backup.manifest.preferences.petScale } } : {}),
          });
          if (memories.length) await options.memory!.stage(restoreId, memories.map((entry) => ({
            suiteId: `${restoreId}-suite-${entry.suiteIndex}`, content: entry.content,
          })));
          await aiStore.replaceState(writtenAi, previousAi);
          // CAS commit: a concurrent change during import fails instead of overwriting.
          // expectedRevision 绑定候选读取时的 revision（ZP-2026-0151 R4）。
          const outcome = await preferencesPortOption.replacePreferences(nextPreferences, {
            operationId: journalOperationId,
            expectedRevision: base.revision,
          });
          if (outcome.status === "commit-outcome-unknown") {
            preferencesOutcomeUnknown = true;
            opened.delete(preview);
            throw new BackupError("偏好设置提交结果未知。");
          }
          if (outcome.status !== "committed" && outcome.status !== "unchanged") {
            throw new BackupError(outcome.status === "conflict"
              ? "配置在导入期间发生变化，请重新导入。"
              : "偏好设置保存失败，请检查存储空间后重试。");
          }
          if (memories.length && outcome.status === "unchanged") {
            // Fresh restore identities must be published by this commit. An
            // unchanged result cannot prove that staged private data has an owner.
            throw new BackupError("私人记忆所属桌宠未能提交，本次恢复已撤回，请重新导入。");
          }
          if (outcome.status === "committed") {
            preferencesWritten = true;
            committedRevision = outcome.committedRevision;
            await journal(() => markImportPreferencesCommitted(restoreId));
          }
          // The app-owned identity already exists. CAS also protects a local edit
          // made during import, including an explicit decision to clear memory.
          if (builtin && !existingMemory?.initialized) {
            try {
              await options.memory!.write({ suiteId: DEFAULT_PET_SUITE_ID, expectedRevision: 0, content: builtin.content });
              builtinMemoryPublished = true;
            } catch {
              const current = await options.memory!.read({ suiteId: DEFAULT_PET_SUITE_ID }).catch(() => undefined);
              if (!current?.initialized) throw new BackupError("内置小 Z 的私人记忆恢复失败，请重试。");
              builtinMemoryPublished = current.content === builtin.content;
            }
          }
          if (credentialTransaction) await credentials!.finish(credentialTransaction, false);
          credentialTransaction = undefined;
          if (options.installedAssetRegistry) Object.assign(options.installedAssetRegistry, registry);
          opened.delete(preview);
          // The host reconciles private memory ownership before removing the journal.
          if (memories.length) await finishImportTransaction(restoreId);
          else await journal(() => finishImportTransaction(restoreId));
        } catch (error) {
          let rollbackFailed = false;
          let canDeleteAssets = true;
          // After publication private memory can already have a newer user edit
          // without advancing preferences revision. Preserve its suite and all
          // matching data on any finalization failure; startup reconciliation
          // finishes the journal. A preference-only CAS cannot authorize removal.
          const preservePublishedMemory = builtinMemoryPublished || (preferencesWritten && memories.length > 0);
          if (preservePublishedMemory) {
            rollbackFailed = true;
            canDeleteAssets = false;
          }
          if (preferencesOutcomeUnknown) {
            // The preferences write may already be canonical. Preserve its matching
            // AI state, credentials and assets, leaving the operation journal for
            // startup receipt reconciliation.
            rollbackFailed = true;
            canDeleteAssets = false;
          }
          if (preferencesWritten && !preservePublishedMemory) {
            // 补偿回滚绑定导入提交产生的 revision：外部提交后不覆盖其更改，
            // 保留资产并报告部分恢复。
            try {
              if (committedRevision === null || preferencesPortOption.getRevision() !== committedRevision) {
                rollbackFailed = true;
                canDeleteAssets = false;
              } else {
                const rollback = await preferencesPortOption.replacePreferences(
                  previousPreferences ?? createDefaultPetPreferences(),
                  { expectedRevision: committedRevision },
                );
                if (rollback.status !== "committed" && rollback.status !== "unchanged") {
                  rollbackFailed = true;
                  canDeleteAssets = false;
                }
              }
            } catch { rollbackFailed = true; canDeleteAssets = false; }
          }
          if (!preferencesOutcomeUnknown && !preservePublishedMemory && previousAi && writtenAi) {
            try {
              await aiStore.refresh?.();
              if (JSON.stringify(createStoredAiSettingsState(aiStore)) === JSON.stringify(writtenAi)) {
                await aiStore.replaceState(previousAi, writtenAi);
              } else if (JSON.stringify(createStoredAiSettingsState(aiStore)) !== JSON.stringify(previousAi)) rollbackFailed = true;
            } catch { rollbackFailed = true; }
          }
          if (credentialTransaction) {
            try {
              if (preferencesOutcomeUnknown || preservePublishedMemory) {
                await credentials!.finish(credentialTransaction, false);
                credentialTransaction = undefined;
              } else {
                await credentials!.finish(credentialTransaction, true);
              }
            } catch { rollbackFailed = true; }
          }
          try {
            if (canDeleteAssets && packageIds.size) {
              // Cleanup is authorized only by a fresh canonical snapshot proving
              // that none of this restore's package assets is referenced.
              await preferencesPortOption.reload();
              const current = preferencesPortOption.readSnapshot();
              if (!current) throw new Error("preferences snapshot unavailable");
              const index = await loadAppDataAssetStoreIndex(driver);
              const references = collectAppDataAssetReferenceCounts(
                current.preferences.suiteLibrary, index,
                Object.values(current.preferences.suiteRecoverySlots).map(slot => slot.suite),
              );
              const ownedAssets = index.assets.filter((asset) => asset.packageId && packageIds.has(asset.packageId));
              if (ownedAssets.some((asset) => (references.byAssetId[asset.assetId] ?? 1) > 0)) {
                throw new Error("restore assets are still referenced");
              }
              for (const asset of ownedAssets) {
                await deleteAppDataAsset(driver, asset.assetId);
              }
            }
          } catch { rollbackFailed = true; }
          // 补偿完全成功时闭环 journal；部分恢复保留事务，由启动
          // reconciliation 以 operationId 回执或引用检查收尾。
          if (!rollbackFailed) {
            try { await finishImportTransaction(restoreId, true); } catch { rollbackFailed = true; }
          }
          if (rollbackFailed) {
            throw new BackupError(preferencesOutcomeUnknown
              ? "偏好设置提交结果未知，本次导入数据已保留；请重新打开应用检查配置。"
              : "导入失败，部分新增数据未能清理。请重新打开应用检查配置后再试。");
          }
          if (error instanceof BackupError) throw error;
          if (backup.envelope && !credentialTransaction && !packageIds.size) throw new BackupError("无法解锁 AI 凭据，请检查备份密码，或确认文件没有损坏。");
          throw new BackupError("备份导入失败，更改已撤回。请检查存储空间后重试。");
        }
      });
    },
  };
}

function isPristinePreferences(preferences: PetPreferences): boolean {
  const defaults = createDefaultPetPreferences();
  return preferences.suiteLibrary.suites.length === 1 && isBuiltinPetSuite(preferences.suiteLibrary.suites[0])
    && preferences.petScale === defaults.petScale && preferences.performancePowerMode === defaults.performancePowerMode;
}

export function createDefaultBackupService(options: {
  preferencesPort: BackupPreferencesPort;
  /** ZP-2026-0084：AI 持久化 degraded 时缺省；备份的 AI 部分显式失败，不静默当作空配置。 */
  aiSettingsStore?: AiSettingsStore;
  aiCredentialStore?: AiCredentialStore;
  installedAssetRegistry?: InstalledAssetRegistry;
  onImported?: () => void;
}): BackupService {
  const native = typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);
  const nativeInvoke = async <T>(command: string, args: Record<string, unknown>): Promise<T> => {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<T>(command, args);
  };
  const driver = createTauriAppDataAssetStoreDriver();
  const service = createBackupService({
    ...options,
    aiSettingsStore: options.aiSettingsStore ?? createUnavailableAiSettingsStore(),
    assetDriver: native ? driver : browserAssetDriver(),
    credentials: native ? {
      seal: (password, context, connections) => nativeInvoke("backup_seal_credentials", { password, context, connections }),
      restore: (envelope, password, context, mappings) => nativeInvoke("backup_restore_credentials", { envelope, password, context, mappings }),
      finish: (transactionId, rollback) => nativeInvoke("backup_finish_credentials", { transactionId, rollback }),
    } : undefined,
    memory: native ? {
      ...createTauriCompanionMemoryClient(),
      stage: (transactionId, entries) => nativeInvoke("assistant_memory_restore_stage", { transactionId, entries }),
    } : undefined,
    async open() {
      if (!native) return openBrowserBackup();
      const { open } = await import("@tauri-apps/plugin-dialog");
      const path = await open({ multiple: false, directory: false, filters: [{ name: "Z-Pet 备份", extensions: ["zpetbackup"] }] });
      if (!path || typeof path !== "string") return null;
      const bytes = await nativeInvoke<ArrayBuffer | number[]>("backup_read_file", { path });
      return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
    },
    async save(bytes) {
      const filename = `z-pet-${new Date().toISOString().slice(0, 10)}.zpetbackup`;
      if (!native) {
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
        const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return "saved";
      }
      const { save } = await import("@tauri-apps/plugin-dialog");
      const path = await save({ defaultPath: filename, filters: [{ name: "Z-Pet 备份", extensions: ["zpetbackup"] }] });
      if (!path) return "cancelled";
      await invokeTauriCommand("backup_write_file", bytes, tauriFileWriteOptions(path));
      return "saved";
    },
  });
  return { ...service, async importBackup(preview, password) {
    await service.importBackup(preview, password);
    // Credential settings own this refresh; backup code never receives the plaintext snapshot.
    await options.aiCredentialStore?.refresh?.().catch(() => undefined);
    options.onImported?.();
  } };
}

/**
 * ZP-2026-0084：AI 持久化 degraded 时的拒绝型 store。备份的 AI 部分
 * （连接清单、设置恢复）显式失败并提示恢复路径，绝不把"读不到配置"
 * 静默当作"没有配置"。
 */
function createUnavailableAiSettingsStore(): AiSettingsStore {
  const unavailable = (): never => {
    throw new BackupError("AI 配置存储暂不可用，请先在 AI 设置中重试恢复，再进行备份操作。");
  };
  return {
    getSnapshot: unavailable,
    subscribe: () => () => undefined,
    refresh: unavailable,
    flush: unavailable,
    replaceState: unavailable,
    setSnapshot: unavailable,
    getConfigurations: unavailable,
    getLastUsedModel: unavailable,
    setLastUsedModel: unavailable,
    getDefaultChatModel: unavailable,
    setDefaultChatModel: unavailable,
    getModelPoolOrder: unavailable,
    setModelPoolOrder: unavailable,
    hasExplicitModelSelection: unavailable,
    recordConnectionTest: unavailable,
    getActiveConfigurationId: unavailable,
    getTitleTaskModel: unavailable,
    setTitleTaskModel: unavailable,
    getImageUnderstandingModel: unavailable,
    setImageUnderstandingModel: unavailable,
    saveConfiguration: unavailable,
    activateConfiguration: unavailable,
    deactivateConfiguration: unavailable,
    deleteConfiguration: unavailable,
  };
}

function openBrowserBackup(): Promise<Uint8Array | null> {  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".zpetbackup";
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) { resolve(null); return; }
      if (file.size > BACKUP_MAX_BYTES) { reject(new BackupError(BACKUP_TOO_LARGE)); return; }
      try { resolve(new Uint8Array(await file.arrayBuffer())); } catch { reject(new BackupError("无法读取备份文件。")); }
    }, { once: true });
    input.click();
  });
}

/** Browser preview has no durable asset store; never claim an image import was persisted. */
function browserAssetDriver(): AppDataAssetStoreDriver & PetSuitePackageExportDriver {
  const unavailable = async (): Promise<never> => { throw new BackupError("含自定义素材的备份请在桌面应用中导入。"); };
  return { readIndexJson: async () => null, readAssetBytes: async () => null,
    writeIndexJson: unavailable, writeAssetFile: unavailable, deleteAssetFile: unavailable, assetPathToSrc: (path) => path };
}
