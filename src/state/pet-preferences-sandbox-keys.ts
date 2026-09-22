/**
 * browser sandbox 专用 localStorage key（ZP-2026-0067）。
 * 与 legacy `z-pet:preferences`（只读候选）隔离：sandbox 的 envelope 写入不得
 * 污染桌面迁移的候选空间。
 */
export const PREFERENCES_SANDBOX_STORAGE_KEY = {
  canonical: 'z-pet:preferences:sandbox',
  lastGood: 'z-pet:preferences:sandbox.last-good',
  archive: 'z-pet:preferences:sandbox.legacy-archive',
  revisionWatermark: 'z-pet:preferences:sandbox.revision-watermark',
} as const;
