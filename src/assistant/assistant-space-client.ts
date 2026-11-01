import { invoke } from '@tauri-apps/api/core';
import type { AssistantFile, AssistantTask } from './assistant-client';

/** 空间归属由原生按完整 canonical 集合与目录事实派生。 */
export type AssistantSpaceOwnership = 'attached' | 'preserved' | 'unconfirmed';

export interface AssistantSpaceSummary {
  /** 64 位十六进制目录键；前端只当作不透明空间标识。 */
  spaceId: string;
  shortId: string;
  suiteId: string | null;
  /** canonical 名称优先；保留项为最后已知名称；无法确认时为空。 */
  name: string | null;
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
  suiteId: string | null;
  name: string | null;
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
  spaceId: string;
  location: string | null;
}

/** 删除确认框的探测状态：加载中 / 已确认存在 / 已确认没有 / 无法确认。 */
export interface SuiteSpaceProbeState {
  suiteId: string;
  status: 'loading' | 'exists' | 'absent' | 'unknown';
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

export function isAssistantSpaceId(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}
