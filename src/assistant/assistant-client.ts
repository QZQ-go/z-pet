import { invoke } from '@tauri-apps/api/core';

/** Local assistant state is separate from the shareable pet suite. */
export type AssistantPermission = 'approval' | 'full';
export interface AssistantRoute {
  providerId: string;
  modelId: string;
  apiFormat?: string;
  baseURL?: string;
}

export interface AssistantCapability {
  available: boolean;
  reason: string | null;
  shell?: 'bash' | 'powershell';
  shellIsolation?: 'sandbox' | 'current-user';
}
export type AssistantTaskStatus = 'running' | 'waiting-approval' | 'waiting-host' | 'completed' | 'failed' | 'cancelled' | 'interrupted';

/** Low-sensitive inbox facts bound to a host request (never package contents). */
export interface AssistantInboxFacts {
  sourceKind: 'zpet' | 'zip' | 'directory';
  payloadSha256: string;
  payloadBytes: number;
  operationId: string;
  preferencesRevision?: number;
}

/** Bounded role-aware hatch interaction profile (ZP-2026-0083). */
export interface AssistantHatchInteractionProfile {
  relationship?: string;
  upperBodyClick?: HatchInteractionRoute;
  lowerBodyClick?: HatchInteractionRoute;
  freeActivity?: HatchFreeActivityBehavior[];
  forbiddenStates?: HatchForbiddenState[];
}

export type HatchInteractionRoute =
  | 'greet'
  | 'observe'
  | 'head-pat'
  | 'shy'
  | 'phone-call'
  | 'angry'
  | 'confused'
  | 'smug'
  | 'none';

export type HatchFreeActivityBehavior = 'rest-phone' | 'rest-tiptoe' | 'rest-popsicle' | 'rest-looking';

export type HatchForbiddenState =
  | 'shy'
  | 'star-eyes'
  | 'singing'
  | 'crying'
  | 'angry'
  | 'happy'
  | 'sleepy'
  | 'smug'
  | 'confused';

/** A pending application tool call executed by this chat window (ZP-2026-0073). */
export interface AssistantHostRequest {
  id: string;
  taskId: string;
  tool: string;
  kind: 'auto' | 'confirm';
  requestId?: string;
  suiteId?: string;
  payloadPath?: string;
  previewFingerprint?: string;
  skillId?: string;
  enabled?: boolean;
  petName?: string;
  description?: string;
  style?: string;
  referencePath?: string;
  interactionProfile?: AssistantHatchInteractionProfile;
  hatchTaskId?: string;
  inbox?: AssistantInboxFacts;
  createdAt: number;
}

export interface AssistantApproval {
  id: string;
  taskId: string;
  path: string;
  scope: string;
  operation: 'read' | 'create' | 'update' | 'execute' | 'search';
  command?: string;
  query?: string;
  directory: boolean;
  remoteContent: boolean;
}

export interface AssistantOperation {
  id: string;
  tool: string;
  path: string;
  code: string;
  ok: boolean;
  at: number;
  bytes: number | null;
  backupPath: string | null;
  command?: string;
  exitCode?: number;
  outputPath?: string;
  query?: string;
  skillId?: string;
  referencePath?: string;
  fingerprint?: string;
  hash?: string;
}

export const ASSISTANT_TOOL_LABELS: Record<string, string> = {
  read: '读取文件', write: '写入文件', edit: '编辑文件', bash: '执行命令',
  grep: '搜索文本', find: '查找文件', ls: '查看目录', web_search: '联网搜索',
  list_directory: '查看目录', search_text: '搜索文本', read_text_file: '读取文件',
  create_text_file: '创建文件', update_text_file: '更新文件',
  'app_list_capabilities': '查询应用能力', 'app_explain_workflow': '说明工作流',
  'suite_list': '查看套组', 'ai_connection_list': '查看 AI 连接', 'inbox_status': '查看收件箱',
  'suite_package_select': '投递桌宠包', 'suite_package_inspect': '检查桌宠包',
  'suite_package_preview_install': '生成安装计划', 'suite_package_install': '安装桌宠包',
  'suite_activate': '切换当前桌宠',
  'skills_list': '查看 Skill 列表', 'skills_load': '读取 Skill 说明', 'skills_read_reference': '读取 Skill 参考资料',
  'skills_set_external_discovery': '调整外部 Skill 源',
  'pet_hatch_start': '开始生成桌宠', 'pet_hatch_status': '查看生成任务',
  'pet_hatch_cancel': '取消生成任务', 'pet_hatch_prepare_install': '投递生成包',
};

/** Keep provider failures readable without exposing their raw responses. */
export function assistantOperationFailureMessage(operation: AssistantOperation): string | undefined {
  if (operation.tool === 'bash' && !operation.ok) {
    if (operation.code === 'shell-unavailable') return '系统 PowerShell 不可用，请检查 Windows 组件。';
    if (operation.code === 'shell-supervision-unavailable') return '无法监管命令进程，已停止执行。';
    if (operation.code === 'user-read-only') return '只读任务请使用文件读取与搜索工具。';
  }
  if (operation.tool !== 'web_search' || operation.ok || operation.code === 'started') return undefined;
  if (operation.code === 'search-rate-limited') return '搜索次数暂时受限，请稍后再试。';
  if (operation.code === 'search-timeout') return '搜索超时，请稍后再试。';
  if (operation.code === 'permission-denied') return '本次任务未获准联网搜索。';
  if (operation.code === 'cancelled') return '联网搜索已停止。';
  if (operation.code === 'search-budget-exceeded') return '本次任务的搜索次数已用完。';
  return '搜索暂时不可用，请稍后再试。';
}

/** Command working directories are not generated files; only explicit outputs are actionable. */
export function assistantOperationResultPath(operation: AssistantOperation): string | undefined {
  if (operation.tool === 'bash') return operation.outputPath || undefined;
  if (operation.ok && ['write', 'edit', 'create_text_file', 'update_text_file'].includes(operation.tool)) return operation.path;
  return undefined;
}

export interface AssistantTask {
  id: string;
  suiteId: string;
  /** Stable chat turn association; absent on legacy tasks. */
  conversationId?: string;
  messageId?: string;
  title: string;
  status: AssistantTaskStatus;
  startedAt: number;
  finishedAt: number | null;
  approval: AssistantApproval | null;
  hostRequest?: AssistantHostRequest | null;
  operations: AssistantOperation[];
}

export interface AssistantFile {
  path: string;
  name: string;
  bytes: number;
  modifiedAt: number;
}

export interface AssistantSnapshot {
  suiteId: string;
  workspacePath: string;
  permission: AssistantPermission;
  tasks: AssistantTask[];
  files: AssistantFile[];
}

export interface AssistantInboxDelivery {
  schemaVersion: number;
  requestId: string;
  operationId: string;
  payload: string;
  sourceKind: 'zpet' | 'zip' | 'directory';
  payloadSha256: string;
  payloadBytes: number;
  createdAt: number;
}

/** The app-tool extension of the assistant command surface (ZP-2026-0073). */
export interface AssistantAppToolClient extends AssistantClient {
  resolveAppTool(suiteId: string, taskId: string, requestId: string, result: Record<string, unknown>): Promise<void>;
  deliverInboxPayload(suiteId: string, path: string): Promise<AssistantInboxDelivery>;
  writeInboxStatus(suiteId: string, request: {
    requestId: string;
    status: 'delivered' | 'previewed' | 'installed' | 'failed' | 'rejected';
    summary: string;
    errorCode?: string;
    previewFingerprint?: string;
    recovery?: string;
  }): Promise<void>;
}

export interface AssistantClient {
  capability?(route: AssistantRoute): Promise<AssistantCapability>;
  snapshot(suiteId: string): Promise<AssistantSnapshot>;
  setPermission(suiteId: string, permission: AssistantPermission): Promise<AssistantSnapshot>;
  resolveApproval(suiteId: string, taskId: string, approvalId: string, allow: boolean): Promise<void>;
  stopTask(suiteId: string, taskId: string): Promise<void>;
  openWorkspace(suiteId: string): Promise<void>;
  openResult(suiteId: string, path: string): Promise<void>;
  revealResult(suiteId: string, path: string): Promise<void>;
  chooseResource(kind: 'file' | 'directory'): Promise<string | null>;
}

export function createTauriAssistantClient(
  call: (command: string, args: Record<string, unknown>) => Promise<unknown> = invoke,
): AssistantAppToolClient {
  return {
    capability: (route) => call('ai_assistant_capability', {
      providerId: route.providerId, modelId: route.modelId,
      apiFormat: route.apiFormat, baseUrl: route.baseURL,
    }) as Promise<AssistantCapability>,
    snapshot: (suiteId) => call('assistant_snapshot', { suiteId }) as Promise<AssistantSnapshot>,
    setPermission: (suiteId, permission) => call('assistant_set_permission', { suiteId, permission }) as Promise<AssistantSnapshot>,
    resolveApproval: async (suiteId, taskId, approvalId, allow) => { await call('assistant_resolve_approval', { suiteId, taskId, approvalId, allow }); },
    stopTask: async (suiteId, taskId) => { await call('assistant_stop_task', { suiteId, taskId }); },
    openWorkspace: async (suiteId) => { await call('assistant_open_workspace', { suiteId }); },
    openResult: async (suiteId, path) => { await call('assistant_open_result', { suiteId, path }); },
    revealResult: async (suiteId, path) => { await call('assistant_reveal_result', { suiteId, path }); },
    chooseResource: (kind) => call('assistant_choose_resource', { kind }) as Promise<string | null>,
    resolveAppTool: async (suiteId, taskId, requestId, result) => {
      await call('assistant_resolve_app_tool', { suiteId, taskId, requestId, result });
    },
    deliverInboxPayload: (suiteId, path) => call('assistant_deliver_inbox_payload', { suiteId, path }) as Promise<AssistantInboxDelivery>,
    writeInboxStatus: async (suiteId, request) => {
      await call('assistant_write_inbox_status', {
        suiteId,
        requestId: request.requestId,
        status: request.status,
        summary: request.summary,
        errorCode: request.errorCode ?? null,
        previewFingerprint: request.previewFingerprint ?? null,
        recovery: request.recovery ?? null,
      });
    },
  };
}

export function isAssistantTaskActive(task: AssistantTask): boolean {
  return task.status === 'running' || task.status === 'waiting-approval' || task.status === 'waiting-host';
}

export function isAssistantDesktopAvailable(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}
