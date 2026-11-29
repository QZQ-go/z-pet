import { invoke } from '@tauri-apps/api/core';
import type { AssistantFile, AssistantTask, AssistantWorkspaceBinding } from './assistant-client';

/** 共享工作区的空间标识；专属工作区使用目录名里的 12 位短 ID。 */
export const SHARED_SPACE_ID = 'shared';

/**
 * 空间归属由原生按完整 canonical 集合、绑定文件与目录事实派生。
 * ZP-2026-0181 起一个空间就是一个工作区：`shared` 是所有桌宠共用的共享工作区，在列表里只出现一次。
 */
export type AssistantSpaceOwnership = 'shared' | 'attached' | 'preserved' | 'unconfirmed';

export interface AssistantSpaceSuite {
  suiteId: string;
  name: string;
}

export interface AssistantSpaceSummary {
  /** 不透明空间标识：共享工作区为 `shared`，专属工作区为 12 位十六进制短 ID。 */
  spaceId: string;
  binding: AssistantWorkspaceBinding;
  shortId: string;
  /** 专属工作区的归属 suite；共享工作区为 null，其桌宠列在 `suites`。 */
  suiteId: string | null;
  /** 专属工作区：canonical 名称优先，保留项为最后已知名称；共享工作区为 null。 */
  name: string | null;
  /** 共享工作区当前绑定的桌宠；专属工作区为空。 */
  suites: AssistantSpaceSuite[];
  ownership: AssistantSpaceOwnership;
  reason: string | null;
  workspacePath: string | null;
  lastActivityAt: number | null;
  activityCoverage: 'exact' | 'partial' | 'unknown';
  registeredAt: number | null;
  viewable: boolean;
}

export interface AssistantSpaceList {
  canonical: 'ready' | 'unavailable';
  revision: number | null;
  spaces: AssistantSpaceSummary[];
  truncated: boolean;
  unreadableCount: number;
}

export interface AssistantSpaceSnapshot {
  spaceId: string;
  binding: AssistantWorkspaceBinding;
  suiteId: string | null;
  name: string | null;
  /** 共享工作区当前绑定的桌宠；专属工作区为空。 */
  suites: AssistantSpaceSuite[];
  ownership: AssistantSpaceOwnership;
  reason: string | null;
  workspacePath: string;
  files: AssistantFile[];
  filesTruncated: boolean;
  tasks: AssistantTask[];
  taskState: 'ready' | 'missing' | 'unreadable';
}

export interface SuiteSpaceProbe {
  status: 'exists' | 'absent' | 'unknown';
  /** 这只 suite 当前绑定的工作区类型；共享工作区的文件不属于任何一只桌宠。 */
  binding: AssistantWorkspaceBinding;
  spaceId: string;
  location: string | null;
}

/** 删除确认框的探测状态：加载中 / 已确认存在 / 已确认没有 / 无法确认。 */
export interface SuiteSpaceProbeState {
  suiteId: string;
  status: 'loading' | 'exists' | 'absent' | 'unknown';
  binding: AssistantWorkspaceBinding | null;
  spaceId: string | null;
  location: string | null;
  /** 就地恢复动作的失败说明；探测失败使用 status = unknown。 */
  error: string | null;
}

/** 空间管理只暴露列举、探测、只读查看与定位；不包含权限、审批或任务控制。 */
export interface AssistantSpaceAdminClient {
  listSpaces(): Promise<AssistantSpaceList>;
  probeSuiteSpace(suiteId: string): Promise<SuiteSpaceProbe>;
  spaceSnapshot(spaceId: string): Promise<AssistantSpaceSnapshot>;
  openSpaceFolder(spaceId: string): Promise<void>;
  openSpaceResult(spaceId: string, path: string): Promise<void>;
  revealSpaceResult(spaceId: string, path: string): Promise<void>;
}

/** 空间窗只需要查看单个空间，不获得列举或删除能力。 */
export type AssistantSpaceViewerClient = Pick<
  AssistantSpaceAdminClient,
  'spaceSnapshot' | 'openSpaceFolder' | 'openSpaceResult' | 'revealSpaceResult'
>;

export function createTauriSpaceAdminClient(
  call: (command: string, args: Record<string, unknown>) => Promise<unknown> = invoke,
): AssistantSpaceAdminClient {
  return {
    listSpaces: () => call('assistant_spaces_list', {}) as Promise<AssistantSpaceList>,
    probeSuiteSpace: (suiteId) =>
      call('assistant_suite_space_probe', { suiteId }) as Promise<SuiteSpaceProbe>,
    spaceSnapshot: (spaceId) =>
      call('assistant_space_snapshot', { spaceId }) as Promise<AssistantSpaceSnapshot>,
    openSpaceFolder: async (spaceId) => {
      await call('assistant_space_open_folder', { spaceId });
    },
    openSpaceResult: async (spaceId, path) => {
      await call('assistant_space_open_result', { spaceId, path });
    },
    revealSpaceResult: async (spaceId, path) => {
      await call('assistant_space_reveal_result', { spaceId, path });
    },
  };
}

/** 空间标识只接受共享标识或宿主生成的 12 位专属短 ID；两者都不含路径分隔符。 */
export function isAssistantSpaceId(value: string | null | undefined): value is string {
  return value === SHARED_SPACE_ID || (typeof value === 'string' && /^[0-9a-f]{12}$/.test(value));
}

/** 共享工作区的桌宠说明：所有未绑定专属工作区的桌宠共用同一处位置。 */
export function sharedSpacePetsLabel(pets: readonly AssistantSpaceSuite[]): string {
  const names = pets.map((pet) => pet.name).filter(Boolean);
  if (names.length === 0) return '所有桌宠共用';
  return `所有桌宠共用 · ${names.length} 只桌宠：${names.join('、')}`;
}

export function isAssistantSpaceOwnership(value: unknown): value is AssistantSpaceOwnership {
  return value === 'shared' || value === 'attached' || value === 'preserved' || value === 'unconfirmed';
}
