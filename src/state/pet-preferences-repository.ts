import type { PetPreferences } from './pet-preferences-types';

/**
 * ZP-2026-0067 preferences repository contract（Wave 0 固定）。
 *
 * 本模块只声明跨层 contract：revision / CAS / operationId 幂等、错误类别、固定事件协议、
 * canonical 存储命名与上限。不包含任何 Tauri invoke，也不直接触碰 window.localStorage；
 * 具体实现见：
 * - `pet-preferences-repository-fake.ts`（测试 fake）
 * - `pet-preferences-browser-sandbox-repository.ts`（纯浏览器 sandbox，非桌面事实源）
 * - Tauri AppLocalData repository（Rust command + 前端 adapter，Wave 1/2 交付）
 *
 * 关键规则（与任务书对齐）：
 * - 首次有效提交 revision 恰好加一；`initializeFromLegacy` 建立的 canonical 起始 revision 为 0。
 * - 已成功 operationId 的重试返回原提交回执（already-committed），即使 expectedRevision 已过期。
 * - 相同 operationId 携带不同 mutation 身份必须拒绝（mutation-identity-mismatch）。
 * - 冲突（revision-conflict）不占用成功回执。
 * - 去重能力以 envelope 内保留的最近 N 条回执为界，不承诺无限期；超出窗口的 operationId
 *   按全新提交处理（expectedRevision 匹配时执行），调用方必须为每个逻辑操作生成新 ID。
 * - `load()` 在 canonical 缺失时返回 `not-initialized`，绝不自行写入默认值。
 * - revision 变化通过固定事件 `preferences-revision-changed` 广播，只携带新 revision。
 */

/** revision 变化广播事件名；payload 仅含新 revision，不传播整份数据。 */
export const PREFERENCES_REVISION_EVENT = 'preferences-revision-changed';

/** canonical envelope 的当前 schema 版本；未知更高版本必须按 unsupported-schema 处理。 */
export const PREFERENCES_ENVELOPE_SCHEMA_VERSION = 1;

/** legacy localStorage 候选采集协议版本（applied marker 去重键的一部分）。 */
export const PREFERENCES_LEGACY_MIGRATION_VERSION = 1;

/**
 * canonical 数据根内的固定相对路径。生产实现只允许由 Tauri `app_local_data_dir()`
 * 加这些固定相对路径构造，不接受任意路径输入。
 */
export const PREFERENCES_STORE_RELATIVE_PATHS = {
  canonical: 'state/preferences.json',
  /** 最近一次成功提交前的有效备份，作为恢复点。 */
  lastGoodBackup: 'state/preferences.last-good.json',
  /** 显式恢复时损坏 canonical 的留存命名前缀，完整名为 `<prefix><epoch-ms>.json`。 */
  corruptRetentionPrefix: 'state/preferences.corrupt-',
  /** legacy 候选 raw 留档目录，以 native 生成的候选 ID 定址。 */
  legacyCandidateDirectory: 'state/legacy',
  /** 素材安装 / 备份恢复的事务 journal 目录。 */
  importsJournalDirectory: 'state/imports',
} as const;

/** 单次 commit 的 `nextPreferences` JSON 序列化字节上限。 */
export const PREFERENCES_MAX_COMMIT_PAYLOAD_BYTES = 8 * 1024 * 1024;

/** envelope 文件读取上限（含 receipts 与 migration marker），防止损坏文件撑爆内存。 */
export const PREFERENCES_MAX_ENVELOPE_BYTES = 16 * 1024 * 1024;

/** envelope 内保留的成功回执数量上限（按提交顺序保留最新 N 条）。 */
export const PREFERENCES_RECEIPT_RETAINED_COUNT = 256;

/** 单个 legacy 候选 raw 原文（UTF-8 字节）上限；超限候选只留摘要，不传输正文。 */
export const PREFERENCES_LEGACY_CANDIDATE_MAX_BYTES = 8 * 1024 * 1024;

/** legacy 候选留档数量上限；容量不足必须显式失败，不静默丢弃已登记候选。 */
export const PREFERENCES_LEGACY_CANDIDATE_MAX_ARCHIVED = 16;

/** operationId 长度上限；`initialize:` 前缀保留给仓库内部初始化操作。 */
export const PREFERENCES_MAX_OPERATION_ID_LENGTH = 128;

export type PreferencesRepositoryKind = 'tauri-app-data' | 'browser-sandbox' | 'test-fake';

export interface PreferencesSnapshot {
  revision: number;
  preferences: PetPreferences;
}

export type PreferencesLoadFailureStatus =
  | 'not-initialized'
  | 'recovery-required'
  | 'corrupt-no-recovery'
  | 'unsupported-schema'
  | 'storage-failure';

export type PreferencesLoadResult =
  | { status: 'ready'; snapshot: PreferencesSnapshot }
  | { status: PreferencesLoadFailureStatus; snapshot: null };

export type PreferencesRevisionEvent = {
  revision: number;
};

export type PreferencesMutationKind =
  | 'app-field'
  | 'suite-field'
  | 'suite-create'
  | 'suite-import'
  | 'library-restore'
  | 'legacy-initialize';

/** mutation 身份：suite 相关编辑在发起时固定目标套组，重试不得跟随新的 active suite。 */
export interface PreferencesMutationIdentity {
  kind: PreferencesMutationKind;
  targetSuiteId?: string;
  /**
   * mutation 内容身份摘要（`computePreferencesMutationFingerprint`）。
   * 同一 operationId 的重试必须携带一致 fingerprint，否则按身份冲突拒绝。
   */
  fingerprint: string;
}

export interface PreferencesCommitRequest {
  /** 提交所基于的 canonical revision；不匹配时不覆盖。 */
  expectedRevision: number;
  /** 调用方生成的唯一操作 ID；重试复用同一 ID 以获得幂等回执。 */
  operationId: string;
  mutation: PreferencesMutationIdentity;
  /** service 侧基于最新 snapshot 重算后的完整 preferences（存储 DTO，不含图片 bytes）。 */
  nextPreferences: PetPreferences;
}

export interface PreferencesCommitReceipt {
  operationId: string;
  mutation: PreferencesMutationIdentity;
  committedRevision: number;
  committedAt: string;
}

export type PreferencesInvalidCommitReason =
  | 'not-initialized'
  | 'empty-operation-id'
  | 'operation-id-too-long'
  | 'reserved-operation-id'
  | 'invalid-mutation-identity'
  | 'invalid-expected-revision'
  | 'invalid-preferences'
  | 'mutation-identity-mismatch'
  /** native 侧返回未知 reason 时的兜底映射。 */
  | 'invalid-request';

export type PreferencesCommitResult =
  | { status: 'committed'; receipt: PreferencesCommitReceipt; snapshot: PreferencesSnapshot }
  | { status: 'already-committed'; receipt: PreferencesCommitReceipt; snapshot: PreferencesSnapshot }
  | { status: 'revision-conflict'; currentRevision: number }
  | { status: 'invalid-request'; reason: PreferencesInvalidCommitReason }
  | { status: 'payload-too-large'; byteLength: number; maxBytes: number }
  | { status: 'storage-failure' }
  | { status: 'commit-outcome-unknown' };

export type LegacyPreferencesSourceCategory =
  | 'tauri-dev-origin'
  | 'tauri-packaged-origin'
  | 'browser-dev-origin'
  | 'manual-import';

/**
 * legacy 候选输入。自动采集只能读取当前 WebView origin；`present` 必须保留 localStorage
 * 字符串的原始 UTF-8 内容，不先 sanitize 再留档。`selected` 表示用户在恢复入口显式选定
 * 已登记候选（Wave 3 控制台流程）。
 */
export type LegacyPreferencesCandidate =
  | { status: 'absent' }
  | { status: 'present'; raw: string; sourceCategory: LegacyPreferencesSourceCategory }
  | { status: 'unreadable'; sourceCategory?: LegacyPreferencesSourceCategory }
  | { status: 'oversized'; byteLength: number; sourceCategory?: LegacyPreferencesSourceCategory }
  | { status: 'selected'; candidateId: string };

/** 候选留档摘要：不含正文、绝对路径或凭据。 */
export interface LegacyCandidateSummary {
  candidateId: string;
  sourceCategory: LegacyPreferencesSourceCategory;
  contentHash: string;
  byteLength: number;
  collectedAt: string;
  parseStatus: 'parsed' | 'invalid-json' | 'unreadable' | 'oversized';
  /** 无法解析或尚未解析时为 null。 */
  suiteCount: number | null;
  /** manual-import 候选的自报 origin，只作说明，不作为可信身份。 */
  originNote?: string | null;
}

export type PreferencesInitializationResult =
  | { status: 'ready'; snapshot: PreferencesSnapshot; archivedCandidates: LegacyCandidateSummary[] }
  | { status: 'needs-selection'; pendingCandidates: LegacyCandidateSummary[] }
  | {
      status: 'invalid-legacy';
      reason: 'invalid-json' | 'unreadable' | 'oversized' | 'unknown-candidate';
      archivedCandidates: LegacyCandidateSummary[];
    }
  | { status: 'storage-failure' };

export type PreferencesSubscriptionResult =
  | { status: 'ready'; snapshot: PreferencesSnapshot; unsubscribe: () => void }
  | { status: PreferencesLoadFailureStatus; unsubscribe: () => void };

/**
 * preferences 持久化仓库边界。native 实现（tauri-app-data）是桌面唯一持久化所有者；
 * browser-sandbox 只服务纯浏览器开发页面，不是桌面数据事实。
 */
export interface PetPreferencesRepository {
  readonly kind: PreferencesRepositoryKind;
  load(): Promise<PreferencesLoadResult>;
  initializeFromLegacy(
    candidate: LegacyPreferencesCandidate | null,
  ): Promise<PreferencesInitializationResult>;
  commit(request: PreferencesCommitRequest): Promise<PreferencesCommitResult>;
  loadAndSubscribe(
    listener: (event: PreferencesRevisionEvent) => void,
  ): Promise<PreferencesSubscriptionResult>;
  /** 释放 repository 自有的外部资源（如跨窗口事件监听）。 */
  dispose?(): void;
}

/** 稳定序列化：键排序后序列化，使同构对象产生相同字符串。 */
export function stableStringifyForPreferencesFingerprint(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringifyForPreferencesFingerprint(item)).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringifyForPreferencesFingerprint(record[key])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value) ?? 'null';
}

const textEncoderForPreferencesFingerprint = new TextEncoder();

/**
 * mutation 内容身份摘要（FNV-1a 64-bit，十六进制）。
 * 仅作为同仓库内可比对的身份摘要，不承担密码学职责。
 */
export function computePreferencesMutationFingerprint(value: unknown): string {
  const bytes = textEncoderForPreferencesFingerprint.encode(
    stableStringifyForPreferencesFingerprint(value),
  );
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & mask;
  }

  return `fnv1a64:${hash.toString(16).padStart(16, '0')}`;
}

export function createPreferencesMutationIdentity(
  kind: PreferencesMutationKind,
  options: { targetSuiteId?: string; fingerprintSource: unknown } ,
): PreferencesMutationIdentity {
  return {
    kind,
    ...(options.targetSuiteId !== undefined ? { targetSuiteId: options.targetSuiteId } : {}),
    fingerprint: computePreferencesMutationFingerprint(options.fingerprintSource),
  };
}

export function isSamePreferencesMutationIdentity(
  left: PreferencesMutationIdentity,
  right: PreferencesMutationIdentity,
): boolean {
  return (
    left.kind === right.kind &&
    left.targetSuiteId === right.targetSuiteId &&
    left.fingerprint === right.fingerprint
  );
}

/** loadAndSubscribe 追平循环的最大轮数；防呆保护，正常一轮即可追平。 */
const PREFERENCES_LOAD_AND_SUBSCRIBE_MAX_CATCH_UP_ROUNDS = 8;

const PREFERENCES_MUTATION_KINDS: readonly PreferencesMutationKind[] = [
  'app-field',
  'suite-field',
  'suite-create',
  'suite-import',
  'library-restore',
  'legacy-initialize',
];

/**
 * commit 请求的结构校验（TS 仓库实现共享；native 侧以等价规则复验）。
 * 返回 null 表示结构合法；`initialize:` 前缀的 operationId 保留给仓库初始化操作。
 */
export function validatePreferencesCommitRequest(
  request: PreferencesCommitRequest,
): PreferencesInvalidCommitReason | null {
  if (typeof request.operationId !== 'string' || request.operationId.length === 0) {
    return 'empty-operation-id';
  }

  if (request.operationId.length > PREFERENCES_MAX_OPERATION_ID_LENGTH) {
    return 'operation-id-too-long';
  }

  if (request.operationId.startsWith('initialize:')) {
    return 'reserved-operation-id';
  }

  const mutation = request.mutation;
  if (
    mutation === null ||
    typeof mutation !== 'object' ||
    !PREFERENCES_MUTATION_KINDS.includes(mutation.kind) ||
    typeof mutation.fingerprint !== 'string' ||
    mutation.fingerprint.length === 0 ||
    (mutation.targetSuiteId !== undefined &&
      (typeof mutation.targetSuiteId !== 'string' || mutation.targetSuiteId.length === 0))
  ) {
    return 'invalid-mutation-identity';
  }

  if (
    typeof request.expectedRevision !== 'number' ||
    !Number.isInteger(request.expectedRevision) ||
    request.expectedRevision < 0
  ) {
    return 'invalid-expected-revision';
  }

  if (
    request.nextPreferences === null ||
    typeof request.nextPreferences !== 'object' ||
    Array.isArray(request.nextPreferences)
  ) {
    return 'invalid-preferences';
  }

  return null;
}

/**
 * `loadAndSubscribe` 的共享装配规则：
 * 1. 先完成事件 listener 注册（Tauri 实现需 await），再执行 load；
 * 2. 初始化期间缓存出现的最高事件 revision，若高于读取结果则重新 load 直至追平；
 * 3. 对消费者只转发单调递增的 revision 事件，过滤重复与乱序旧事件；
 * 4. load 抛出异常时释放 listener 再向外抛。
 * 各 repository 实现复用本函数，保证初始化顺序一致。
 */
export async function runPreferencesLoadAndSubscribe(
  load: () => Promise<PreferencesLoadResult>,
  subscribe: (listener: (event: PreferencesRevisionEvent) => void) => Promise<() => void>,
  onEvent: (event: PreferencesRevisionEvent) => void,
): Promise<PreferencesSubscriptionResult> {
  let highestSeenRevision = -1;
  let lastForwardedRevision = -1;

  const listener = (event: PreferencesRevisionEvent) => {
    if (event.revision > highestSeenRevision) {
      highestSeenRevision = event.revision;
    }

    if (event.revision > lastForwardedRevision) {
      lastForwardedRevision = event.revision;

      try {
        onEvent(event);
      } catch {
        // 消费者回调异常不得中断 revision 广播。
      }
    }
  };

  const unsubscribe = await subscribe(listener);

  try {
    let result = await load();

    for (
      let round = 0;
      round < PREFERENCES_LOAD_AND_SUBSCRIBE_MAX_CATCH_UP_ROUNDS;
      round += 1
    ) {
      if (result.status !== 'ready' || result.snapshot.revision >= highestSeenRevision) {
        break;
      }

      result = await load();
    }

    // 展开后的联合类型无法保持判别结构，这里以运行时结构保证等价。
    return { ...result, unsubscribe } as PreferencesSubscriptionResult;
  } catch (error) {
    unsubscribe();
    throw error;
  }
}
