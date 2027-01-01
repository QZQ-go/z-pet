import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { emitTo, listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import { createTauriCompanionMemoryClient } from '../assistant/companion-memory';
import { createBackupService } from '../backup/backup-service';
import { readBackupArchive } from '../backup/backup-format';
import { getBackupSuites } from '../backup/backup-suites';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import { createDefaultPetBootstrapContext } from './default-pet-context';

const EVENT = 'z-pet://e2e/companion-memory-backup';
const STORAGE_FACT = '合成 Windows/macOS 记忆 M0130：喜欢绿茶🍵。';
type Receipt = { ok: boolean; checks: { id: string; ok: boolean }[]; error?: string };

/** Called from the real pet-console window, so production IPC authorization stays intact. */
export async function observeCompanionMemoryBackup(): Promise<void> {
  const checks: Receipt['checks'] = [];
  let receipt: Receipt = { ok: false, checks };
  const check = (id: string, ok: boolean) => { checks.push({ id, ok }); if (!ok) throw new Error(id); };
  let unmount: (() => void) | undefined;
  let restoreSource: (() => Promise<void>) | undefined;
  try {
    const profile = (await appLocalDataDir()).replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? '';
    if (!/^com\.qzq\.zpet\.(?:ci|pi-live-[A-Za-z0-9-]+)$/.test(profile)) throw new Error('isolated memory acceptance profile required');
    const context = await createDefaultPetBootstrapContext();
    const preferences = await bootstrapPetPreferences({ installedAssetRegistry: context.installedAssetRegistry,
      assetStoreDriver: context.appDataAssetStoreDriver });
    if (preferences.status !== 'ready') throw new Error('preferences unavailable');
    unmount = () => preferences.service.unmount();
    const ai = await bootstrapAiPersistence().whenSettled();
    if (ai.status !== 'ready') throw new Error('AI settings unavailable');
    const memory = createTauriCompanionMemoryClient();
    const source = preferences.service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === 'default-suite');
    if (!source) throw new Error('default suite unavailable');
    const initial = await memory.read({ suiteId: source.id });
    const storageMode = new URL(window.location.href).searchParams.get('memoryBackupE2e');
    if (storageMode === 'save') {
      const saved = await memory.write({ suiteId: source.id, expectedRevision: initial.revision, content: STORAGE_FACT });
      check('storage:save-readback', saved.content === STORAGE_FACT && saved.initialized);
      receipt = { ok: true, checks };
      return;
    }
    if (storageMode === 'reopen') check('storage:cold-restart-readback', initial.initialized && initial.content === STORAGE_FACT);
    restoreSource = async () => {
      const current = await memory.read({ suiteId: source.id });
      await memory.write({ suiteId: source.id, expectedRevision: current.revision, content: initial.content });
    };
    check('backup:public-default-unchanged', !getBackupSuites(preferences.service.getSnapshot()!).some((suite) => suite.id === source.id));
    let archive: Uint8Array = new Uint8Array();
    const backup = createBackupService({
      preferencesPort: { readSnapshot: () => preferences.service.readSnapshot(), getRevision: () => preferences.service.getRevision(),
        reload: () => preferences.service.reload(), replacePreferences: (next, options) => preferences.operations.replacePreferences(next, options) },
      aiSettingsStore: ai.aiSettingsStore, assetDriver: context.appDataAssetStoreDriver,
      installedAssetRegistry: context.installedAssetRegistry,
      memory: { ...memory, stage: (transactionId, entries) => invoke('assistant_memory_restore_stage', { transactionId, entries }) },
      open: async () => archive, save: async (bytes) => { archive = bytes; return 'saved'; },
    });
    for (const [label, content] of [['present', '## 合成偏好\n\n- 喜欢绿茶🍵'], ['empty', '']] as const) {
      const before = await memory.read({ suiteId: source.id });
      const saved = await memory.write({ suiteId: source.id, expectedRevision: before.revision, content });
      check(`backup:${label}:export`, await backup.exportBackup({ includeCredentials: false }) === 'saved');
      const parsed = await readBackupArchive(archive);
      check(`backup:${label}:private-payload`, parsed.manifest.privateMemory?.builtin?.content === content);
      check(`backup:${label}:public-package-excludes-memory`, parsed.bundles.every((bundle) => !('memorySummary' in (bundle.manifest.suite.aiPersona ?? {}))));
      const oldIds = new Set(preferences.service.getSnapshot()!.suiteLibrary.suites.map((suite) => suite.id));
      const preview = await backup.openBackup();
      if (!preview) throw new Error('backup preview unavailable');
      check(`backup:${label}:only-user-packages`, preview.suiteCount === oldIds.size - 1);
      await backup.importBackup(preview);
      await preferences.service.reload();
      const { suites } = preferences.service.getSnapshot()!.suiteLibrary;
      const restored = suites.filter((suite) => !oldIds.has(suite.id));
      check(`backup:${label}:stable-suite-id`, suites.filter((suite) => suite.id === source.id).length === 1
        && restored.length === preview.suiteCount && restored.every((suite) => suite.provenance?.type === 'imported'));
      const readback = await memory.read({ suiteId: source.id });
      check(`backup:${label}:readback`, readback.initialized && readback.content === content && readback.revision === saved.revision);
      for (const suite of restored) await preferences.operations.deleteSuite(suite.id);
    }
    receipt = { ok: true, checks };
  } catch (error) {
    receipt.error = error instanceof Error ? error.message : 'backup acceptance failed';
  } finally {
    try { await restoreSource?.(); } catch { receipt.ok = false; receipt.error = 'memory source restoration failed'; }
    unmount?.();
    await emitTo('main', EVENT, receipt);
  }
}

/** Main observer opens the same console label used by users, then waits for its receipt. */
export async function verifyCompanionMemoryBackup(mode = '1'): Promise<Receipt> {
  let consoleWindow: WebviewWindow | undefined;
  let unlisten: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let accept: (receipt: Receipt) => void = () => undefined;
    const result = new Promise<Receipt>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('memory backup console timed out')), 120_000);
      accept = resolve;
    });
    unlisten = await listen<Receipt>(EVENT, (event) => accept(event.payload));
    const existing = await WebviewWindow.getByLabel('pet-console');
    if (existing) await existing.close();
    consoleWindow = new WebviewWindow('pet-console', { url: `index.html?view=console&memoryBackupE2e=${encodeURIComponent(mode)}`,
      title: 'Z-Pet memory backup acceptance', width: 1100, height: 760, visible: true });
    return await result;
  } finally { clearTimeout(timer); unlisten?.(); await consoleWindow?.close().catch(() => undefined); }
}
