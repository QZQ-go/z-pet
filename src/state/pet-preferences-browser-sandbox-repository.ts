import {
  PreferencesRepositoryEngine,
  type PreferencesEnvelopeSlot,
} from './pet-preferences-repository-engine';
import { decodePreferencesEnvelope } from './pet-preferences-envelope';
import { PREFERENCES_SANDBOX_STORAGE_KEY } from './pet-preferences-sandbox-keys';
import type { PetPreferencesRepository } from './pet-preferences-repository';

/**
 * 纯浏览器开发页面的显式 sandbox repository（`npm run dev` 直开 Vite 页面）。
 *
 * - 它不是桌面数据事实源，也不宣称连接 AppLocalData canonical；
 * - envelope 存放在专用 localStorage key，与 legacy `z-pet:preferences`（只读候选）
 *   隔离，避免 sandbox 写入污染后续桌面迁移的候选空间；
 * - 跨标签同步通过隔离的 storage event adapter：监听 sandbox key 的 storage 事件，
 *   解析出新 revision 后走同一 revision 门禁转发；
 * - 配额不足等存储异常统一折叠为 storage-failure。
 */

export interface BrowserSandboxPreferencesStorage extends PreferencesEnvelopeSlot {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

export function createBrowserSandboxPreferencesRepository(options?: {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** storage 事件源；传 null 可禁用跨标签同步（测试用）。 */
  eventTarget?: Pick<
    Window,
    'addEventListener' | 'removeEventListener'
  > | null;
  now?: () => string;
  payloadLimitBytes?: number;
  candidateLimitBytes?: number;
  candidateArchiveLimit?: number;
}): PetPreferencesRepository {
  const storage =
    options?.storage ??
    (typeof window !== 'undefined'
      ? window.localStorage
      : (() => {
          throw new Error('browser-sandbox repository requires a storage or window.localStorage');
        })());

  const slot: PreferencesEnvelopeSlot = {
    readCanonicalRaw: () => storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical),
    writeCanonicalRaw: (raw) => storage.setItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical, raw),
    readLastGoodRaw: () => storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.lastGood),
    writeLastGoodRaw: (raw) => storage.setItem(PREFERENCES_SANDBOX_STORAGE_KEY.lastGood, raw),
    readArchiveRaw: () => storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.archive),
    writeArchiveRaw: (raw) => storage.setItem(PREFERENCES_SANDBOX_STORAGE_KEY.archive, raw),
    readRevisionWatermark: () => {
      const raw = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.revisionWatermark);
      const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
      return Number.isInteger(parsed) ? parsed : null;
    },
    writeRevisionWatermark: (value) => {
      storage.setItem(PREFERENCES_SANDBOX_STORAGE_KEY.revisionWatermark, String(value));
    },
  };

  const engine = new PreferencesRepositoryEngine({
    kind: 'browser-sandbox',
    slot,
    now: options?.now,
    payloadLimitBytes: options?.payloadLimitBytes,
    candidateLimitBytes: options?.candidateLimitBytes,
    candidateArchiveLimit: options?.candidateArchiveLimit,
  });

  const eventTarget =
    options?.eventTarget === undefined
      ? typeof window !== 'undefined'
        ? window
        : null
      : options.eventTarget;

  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key !== PREFERENCES_SANDBOX_STORAGE_KEY.canonical) {
      return;
    }

    if (!event.newValue) {
      return;
    }

    const decoded = decodePreferencesEnvelope(event.newValue);
    if (decoded.status === 'ok') {
      engine.emitRevision(decoded.envelope.revision);
    }
  };

  if (eventTarget) {
    eventTarget.addEventListener('storage', handleStorageEvent as EventListener);
  }

  return {
    kind: engine.kind,
    load: () => engine.load(),
    initializeFromLegacy: (candidate) => engine.initializeFromLegacy(candidate),
    commit: (request) => engine.commit(request),
    loadAndSubscribe: (listener) => engine.loadAndSubscribe(listener),
    dispose: () => {
      eventTarget?.removeEventListener('storage', handleStorageEvent as EventListener);
    },  };
}
