import { invoke } from '@tauri-apps/api/core';
import type { HatchActionPlan } from '../hatch/hatch-action-plan';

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
  /** Stable action-group IDs selected from the generated suite's free-activity pool. */
  freeActivity?: string[];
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
  /** Added by the chat window from the native task owning this request. */
  target?: AssistantHostedTarget;
  id: string;
  taskId: string;
  tool: string;
  kind: 'auto' | 'confirm';
  requestId?: string;
  suiteId?: string;
  payloadPath?: string;
  sourceKind?: 'file' | 'directory';
  previewFingerprint?: string;
  skillId?: string;
  enabled?: boolean;
  petName?: string;
  description?: string;
  style?: string;
  idleMotionStyle?: 'sway' | 'vertical';
  referencePath?: string;
  /** 续做的创作工程目录名（工作区 projects/ 下），或用户指定的工程位置（ZP-2026-0181）。 */
  projectId?: string;
  projectPath?: string;
  interactionProfile?: AssistantHatchInteractionProfile;
  actionPlan?: HatchActionPlan;
  generationPlan?: import('../hatch/hatch-generation-task').HatchGenerationPlan;
  hatchTaskId?: string;
  hatchSlotId?: string;
  hatchRetryKind?: 'retry-slot' | 'resume-submission' | 'rerun-qa' | 'repackage';
  revision?: string;
  entrypoint?: string;
  skillArgs?: string[];
  resources?: string[];
  skillInputs?: string[];
  skillRuntime?: string;
  timeoutSecs?: number;
  inbox?: AssistantInboxFacts;
  createdAt: number;
}

export interface AssistantApproval {
  id: string;
  taskId: string;
  path: string;
  scope: string;
  operation: 'read' | 'create' | 'update' | 'execute' | 'search' | 'fetch' | 'import-image';
  command?: string;
  query?: string;
  directory: boolean;
  remoteContent: boolean;
}

/** Whitelisted execution facts; never a tool response or document body. */
export interface AssistantOperationSummary {
  target?: string;
  itemCount?: number;
  memoryOperation?: 'read' | 'add' | 'patch' | 'remove';
  memoryRevision?: number;
  sourceKind?: string;
  externalDiscovery?: boolean;
  truncated?: boolean;
  status?: string;
  assetCount?: number;
  routeCount?: number;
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
  summary?: AssistantOperationSummary;
}

export const ASSISTANT_TOOL_LABELS: Record<string, string> = {
  read: '读取文件', write: '写入文件', edit: '编辑文件', bash: '执行命令',
  grep: '搜索文本', find: '查找文件', ls: '查看目录', web_search: '联网搜索',
  list_directory: '查看目录', search_text: '搜索文本', read_text_file: '读取文件',
  create_text_file: '创建文件', update_text_file: '更新文件',
  view_image: '查看图片', analyze_image: '分析图片',
  web_fetch: '读取网页', image_import: '导入参考图片', image_crop: '裁切图片',
  exec_start: '启动前台命令', write_stdin: '与命令交互',
  'app_list_capabilities': '查询应用能力', 'app_explain_workflow': '说明工作流',
  'suite_list': '查看套组', 'ai_connection_list': '查看 AI 连接', 'inbox_status': '查看收件箱',
  'suite_package_select': '投递桌宠包', 'suite_package_inspect': '检查桌宠包',
  'suite_package_preview_install': '生成安装计划', 'suite_package_install': '安装桌宠包',
  'suite_activate': '切换当前桌宠',
  'skills_list': '查看 Skill 列表', 'skills_load': '读取 Skill 说明', 'skills_read_reference': '读取 Skill 参考资料',
  'skills_set_external_discovery': '调整外部 Skill 源',
  'pet_hatch_start': '开始生成桌宠', 'pet_hatch_status': '查看生成任务',
  'pet_hatch_cancel': '取消生成任务', 'pet_hatch_prepare_install': '投递生成包',
  'pet_hatch_retry': '继续制作任务',
  'authoring_check': '检查制作就绪', 'authoring_attach_image': '交接图片附件',
  'skill_run': '执行 Skill 脚本',
  'suite_package_status': '查询安装任务',
  memory: '维护记忆',
};

/** Keep provider failures readable without exposing their raw responses. */
export function assistantOperationFailureMessage(operation: AssistantOperation): string | undefined {
  const code = operation.code.trim();
  if (!isAssistantOperationFailure(operation)) return undefined;
  if (isAssistantCommandOperation(operation)) {
    if (code === 'shell-unavailable') return '系统 PowerShell 不可用，请检查 Windows 组件。';
    if (code === 'shell-supervision-unavailable') return '无法监管命令进程，已停止执行。';
    if (code === 'user-read-only') return '只读任务请使用文件读取与搜索工具。';
  }
  if (operation.tool === 'memory') {
    if (code === 'user-read-only') return '只读回合可以查看记忆，不能修改。';
    if (code === 'memory-conflict') return '记忆内容已更新，需要重新读取后处理。';
    if (code === 'memory-capacity-exceeded') return '记忆容量已满，请先精简现有内容。';
    if (code === 'memory-sensitive-content') return '内容可能包含密钥，未保存到记忆。';
    if (code === 'memory-canonical-unavailable' || code === 'memory-io-error') return '记忆存储暂时不可用，请稍后重试。';
    if (code === 'memory-ambiguous-target' || code === 'memory-target-not-found') return '未找到唯一匹配的记忆内容，需要重新读取。';
  }
  if (operation.tool === 'web_search') {
    if (code === 'search-rate-limited') return '搜索次数暂时受限，请稍后再试。';
    if (code === 'search-timeout') return '搜索超时，请稍后再试。';
    if (code === 'permission-denied') return '本次任务未获准联网搜索。';
    if (code === 'search-budget-exceeded') return '本次任务的搜索次数已用完。';
    return '搜索暂时不可用，请稍后再试。';
  }
  return Object.prototype.hasOwnProperty.call(OPERATION_FAILURE_MESSAGES, code) ? OPERATION_FAILURE_MESSAGES[code] : '操作未完成，未记录可读的失败原因。';
}

/** Shared failure semantics for row presentation and aggregate failure counts. */
export function isAssistantOperationFailure(operation: AssistantOperation): boolean {
  return !operation.ok && !['started', 'cancelled', 'user-declined', 'process-terminated'].includes(operation.code.trim());
}

export function isAssistantCommandOperation(operation: AssistantOperation): boolean {
  return ['bash', 'exec_start', 'write_stdin'].includes(operation.tool);
}

const OPERATION_FAILURE_MESSAGES: Record<string, string> = {
  'private-app-data': '应用已阻止访问受保护的本机数据。',
  'permission-denied': '本次操作未获授权。',
  'permission-changed': '权限已变化，本次操作已停止。',
  'invalid-arguments': '操作参数无效。',
  'unsupported-tool': '当前版本不支持此操作。',
  'not-found': '未找到目标文件或目录。',
  'io-error': '无法完成文件访问。',
  'content-too-large': '文件超过本次读取的大小限制。',
  'resource-changed': '目标内容已变化，请重新读取。',
  'unsupported-image-format': '仅支持 PNG、JPEG 和 WebP 图片，且扩展名不作数。',
  'invalid-image': '图片数据不完整或已损坏，无法读取。',
  'image-too-large': '图片尺寸或体积超过本次读取限制。',
  'image-encode-failed': '图片处理失败，未能生成受限传输版本。',
  'write-failed-backup-retained': '写入失败，原件备份已保留。',
  'command-failed': '命令执行失败。',
  'command-timeout': '命令执行超时，已停止执行。',
  'shell-spawn-failed': '命令进程未能启动。',
  'shell-sandbox-unavailable': '命令隔离环境不可用，未能执行。',
  'invalid-skill-id': 'Skill 标识无效。',
  'skill-not-found': '未找到该 Skill。',
  'skill-not-ready': '该 Skill 当前不可用。',
  'skill-unavailable': '无法读取该 Skill。',
  'skills-unavailable': 'Skill 列表暂时不可用。',
  'skill-changed': 'Skill 内容已变化，请重新查看列表后读取。',
  'snapshot-changed': '脚本工作副本已变化，请重新发起运行并确认。',
  'managed-python-missing': '应用受管 Python 缺失，无法运行脚本。',
  'managed-python-invalid': '应用受管 Python 已损坏，无法运行脚本。',
  'managed-python-version-mismatch': '应用受管 Python 版本不兼容，无法运行脚本。',
  'skill-invalid-content': 'Skill 内容格式无效。',
  'invalid-reference-path': '参考资料路径无效。',
  'reference-not-found': '未找到该参考资料。',
  'reference-too-large': '参考资料超过本次读取的大小限制。',
  'reference-changed': '参考资料已变化，请重新读取。',
  'reference-out-of-scope': '参考资料不在该 Skill 允许的范围内。',
  'reference-unavailable': '无法读取该参考资料。',
  'reference-invalid-content': '参考资料内容格式无效。',
  'suite-not-found': '未找到该桌宠套组。',
  'preferences-unavailable': '应用设置暂时不可用。',
  'chat-unavailable': '聊天记录暂时不可用。',
  'host-unavailable': '应用操作暂时不可用。',
  'state-unavailable': '操作记录暂时不可用。',
  'result-too-large': '操作结果超过记录大小限制。',
  'hatch-unavailable': '桌宠生成服务暂时不可用。',
  'hatch-task-not-found': '未找到该生成任务。',
  'hatch-package-not-ready': '生成包尚未准备好。',
  'hatch-command-failed': '未能完成生成任务操作。',
  'web-timeout': '网页读取超时。',
  'web-http-error': '网站返回了错误状态。',
  'unsupported-content-type': '网页或图片格式不受支持。',
  'non-public-url': '目标网址不在可读取的公开网络范围内。',
  'process-session-not-found': '当前任务中没有此命令会话。',
  'process-session-busy': '当前任务已有前台命令在运行。',
  'crop-out-of-bounds': '裁切范围超出了原图。',
};

/** Command working directories are not generated files; only explicit outputs are actionable. */
export function assistantOperationResultPath(operation: AssistantOperation): string | undefined {
  if (isAssistantCommandOperation(operation) || (operation.ok && ['image_import', 'image_crop'].includes(operation.tool))) {
    return operation.outputPath?.trim() ? operation.outputPath : undefined;
  }
  if (operation.ok && ['write', 'edit', 'create_text_file', 'update_text_file'].includes(operation.tool)) return operation.path.trim() ? operation.path : undefined;
  return undefined;
}

export interface AssistantTask {
  id: string;
  suiteId: string;
  /** Stable chat turn association; absent on legacy tasks. */
  conversationId?: string;
  messageId?: string;
  attemptId?: string;
  title: string;
  status: AssistantTaskStatus;
  startedAt: number;
  finishedAt: number | null;
  approval: AssistantApproval | null;
  hostRequest?: AssistantHostRequest | null;
  operations: AssistantOperation[];
}

export interface AssistantHostedTarget {
  suiteId: string;
  conversationId: string;
  attemptId: string;
}

export interface AssistantFile {
  path: string;
  name: string;
  bytes: number;
  modifiedAt: number;
}

/**
 * 工作区绑定（ZP-2026-0181）：`shared` 是所有桌宠共用的共享工作区，`dedicated` 是
 * 这只桌宠自己的专属工作区。绑定是按本机 suite ID 保存的设置，不进入桌宠包。
 */
export type AssistantWorkspaceBinding = 'shared' | 'dedicated';

export interface AssistantSnapshot {
  suiteId: string;
  workspaceBinding: AssistantWorkspaceBinding;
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
  resolveAppTool(suiteId: string, taskId: string, requestId: string, result: Record<string, unknown>, target?: AssistantHostedTarget): Promise<void>;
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
  /** 把这只桌宠切换到共享或专属工作区；只影响后续新任务，活动任务进行中时原生拒绝（`task-active`）。 */
  setWorkspaceBinding?(suiteId: string, binding: AssistantWorkspaceBinding): Promise<AssistantSnapshot>;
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
    setWorkspaceBinding: (suiteId, binding) => call('assistant_set_workspace_binding', { suiteId, binding }) as Promise<AssistantSnapshot>,
    resolveApproval: async (suiteId, taskId, approvalId, allow) => { await call('assistant_resolve_approval', { suiteId, taskId, approvalId, allow }); },
    stopTask: async (suiteId, taskId) => { await call('assistant_stop_task', { suiteId, taskId }); },
    openWorkspace: async (suiteId) => { await call('assistant_open_workspace', { suiteId }); },
    openResult: async (suiteId, path) => { await call('assistant_open_result', { suiteId, path }); },
    revealResult: async (suiteId, path) => { await call('assistant_reveal_result', { suiteId, path }); },
    chooseResource: (kind) => call('assistant_choose_resource', { kind }) as Promise<string | null>,
    resolveAppTool: async (suiteId, taskId, requestId, result, target) => {
      await call('assistant_resolve_app_tool', { suiteId, taskId, requestId, result, ...(target ? { target } : {}) });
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
