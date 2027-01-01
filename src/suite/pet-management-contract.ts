/**
 * 外部桌宠管理通道契约（ZP-2026-0155；恢复命令为兼容扩展）。
 *
 * 本模块是管理协议的 TS 权威定义：命令白名单、结果状态、错误分型、退出码与上限。
 * CLI（`ops/pet-control.mjs`）与原生模块（`src-tauri/src/commands/pet_management.rs`）
 * 各自镜像这些常量，并由 `pet-management-contract-sync.test.ts` 校验三方一致。
 *
 * 传输约定（细节由原生模块实现）：
 * - 投递：`<management>/inbox/<requestId>/request.json`，request.json 最后写入即 ready 标记；
 * - 查询响应：`<management>/responses/<requestId>.json`，有界保留；
 * - 写回执：`<management>/receipts/<operationId>.json`，首版不自动淘汰；
 * - 已受理写请求：`<management>/pending/<operationId>.json`，重启后先对账再继续。
 */

/** 管理交换文件（request / response / receipt）的 schema 版本。 */
export const PET_MANAGEMENT_SCHEMA_VERSION = 1;

/** 管理协议版本；实例描述以可选字段发布，旧版本缺失即 unsupported。 */
export const PET_MANAGEMENT_PROTOCOL_VERSION = 1;

/** 管理通道在 AppLocalData 下的固定目录名。 */
export const PET_MANAGEMENT_DIRECTORY = 'management';

export const PET_MANAGEMENT_COMMANDS = [
  'suite-list',
  'suite-show',
  'suite-delete-preview',
  'suite-activate',
  'suite-delete',
  'suite-restore',
] as const;

export type PetManagementCommand = (typeof PET_MANAGEMENT_COMMANDS)[number];

/** 只读查询命令（不改业务数据、不初始化助理空间）。 */
export const PET_MANAGEMENT_QUERY_COMMANDS: readonly PetManagementCommand[] = [
  'suite-list',
  'suite-show',
  'suite-delete-preview',
];

/** 写命令（必须携带稳定 operationId；删除和恢复还需 expectedRevision）。 */
export const PET_MANAGEMENT_WRITE_COMMANDS: readonly PetManagementCommand[] = [
  'suite-activate',
  'suite-delete',
  'suite-restore',
];

export function isPetManagementWriteCommand(command: PetManagementCommand): boolean {
  return PET_MANAGEMENT_WRITE_COMMANDS.includes(command);
}

/**
 * 管理写操作的业务状态。`received` / `running` 为非终态（CLI 退出码 3），
 * 其余为终态；`unchanged` 特指“目标已是当前宠”这类已确认 no-op。
 */
export const PET_MANAGEMENT_TERMINAL_STATUSES = [
  'committed',
  'unchanged',
  'failed',
  'outcome-unknown',
] as const;

export type PetManagementWriteStatus =
  | 'received'
  | 'running'
  | (typeof PET_MANAGEMENT_TERMINAL_STATUSES)[number];

export function isPetManagementTerminalStatus(status: PetManagementWriteStatus): boolean {
  return (PET_MANAGEMENT_TERMINAL_STATUSES as readonly string[]).includes(status);
}

/** 管理错误分型（查询与写操作共用；与任务书的故障分型一一对应）。 */
export const PET_MANAGEMENT_ERROR_CODES = [
  'invalid-arguments',
  'invalid-request',
  'unsupported-command',
  'unsupported-protocol',
  'instance-unavailable',
  'instance-identity-mismatch',
  'stale-generation',
  'operation-identity-mismatch',
  'response-timeout',
  'management-unavailable',
  'preferences-unavailable',
  'suite-not-found',
  'suite-protected',
  'last-suite',
  'recovery-slot-unavailable',
  'recovery-slot-corrupt',
  'revision-conflict',
  'space-preservation-failed',
  'task-convergence-unavailable',
  'storage-failure',
  'internal-error',
] as const;

export type PetManagementErrorCode = (typeof PET_MANAGEMENT_ERROR_CODES)[number];

/** CLI 退出码：0 已确认 / 预览成功；1 明确失败；2 参数错误；3 pending / outcome-unknown。 */
export const PET_MANAGEMENT_EXIT_CODES = {
  confirmed: 0,
  failed: 1,
  invalidArguments: 2,
  pending: 3,
} as const;

/** 管理通道上限（与原生侧镜像；超限在受理前拒绝，不静默丢弃）。 */
export const PET_MANAGEMENT_LIMITS = Object.freeze({
  /** 单个 request.json 的最大字节数。 */
  requestBytes: 16 * 1024,
  /** 同时待处理的写请求上限。 */
  pendingWrites: 16,
  /** 同时待处理的查询上限。 */
  pendingQueries: 16,
  /** inbox 内未受理投递目录上限。 */
  inboxEntries: 32,
  /** responses/ 保留的最近响应数（含失败响应）。 */
  responsesRetained: 32,
  /** 单个 receipt / response JSON 的最大字节数。 */
  resultBytes: 64 * 1024,
  /** operationId 长度上限（与 preferences store 一致）。 */
  operationIdLength: 128,
  /** suiteId 长度上限（与 assistant valid_id 一致）。 */
  suiteIdLength: 160,
});

/** 套组摘要投影：不输出完整 persona、聊天正文、凭据或权限记录。 */
export interface PetManagementSuiteSummary {
  suiteId: string;
  name: string;
  active: boolean;
  source: 'imported' | 'builtin' | 'user';
  currentVersion?: string;
  /** Number of appearance slots with a non-empty source URL. */
  appearanceSlotCount: number;
  /** @deprecated Compatibility alias for appearanceSlotCount. */
  assetCount: number;
  recoveryVersion?: { name: string; version?: string };
  recoveryState: 'available' | 'corrupt' | 'none';
}

/** 删除前空间探测结果；`unknown` 不得伪装成 `absent`。 */
export type PetManagementWorkspaceBinding = 'shared' | 'dedicated';

/**
 * 工作区探测：`status` 是目录事实；`binding` 是该 suite 当前绑定的工作区类型
 * （ZP-2026-0181，共享工作区里的文件不属于任何一只桌宠，删除桌宠不产生保留项）。
 */
export type PetManagementSpaceProbe = {
  status: 'exists' | 'absent' | 'unknown';
  binding?: PetManagementWorkspaceBinding;
};

/** 只接受合同内的绑定值；其余（缺失、拼错、未知版本的新值）一律视为未提供。 */
export function petManagementWorkspaceBinding(
  probe: PetManagementSpaceProbe | null | undefined,
): PetManagementWorkspaceBinding | undefined {
  const binding = probe?.binding;
  return binding === 'shared' || binding === 'dedicated' ? binding : undefined;
}

/** 查询响应 envelope（responses/<requestId>.json 与 CLI stdout 共用形状）。 */
export interface PetManagementQueryResponse<Result = unknown> {
  schemaVersion: number;
  instanceId: string;
  command: PetManagementCommand;
  status: 'ok' | 'failed';
  code: PetManagementErrorCode | 'ok';
  result?: Result;
}

/** 写操作回执（receipts/<operationId>.json）。 */
export interface PetManagementWriteReceipt {
  schemaVersion: number;
  instanceId: string;
  command: PetManagementWriteCommandOf;
  operationId: string;
  /** 不可变请求身份；同 operationId 不同请求按 identity-mismatch 拒绝。 */
  request: {
    suiteId: string;
    /** suite-delete / suite-restore 必填；suite-activate 不携带。 */
    expectedRevision?: number;
  };
  status: PetManagementWriteStatus;
  code?: PetManagementErrorCode;
  result?: {
    committedRevision?: number;
    /** suite-activate：实际成功提交那次的状态变换之前的活动套组。 */
    previousSuiteId?: string | null;
    /** suite-delete：删除当前宠后的回落套组。 */
    fallbackSuiteId?: string | null;
    restoredName?: string;
    restoredVersion?: string | null;
    retainedName?: string;
    retainedVersion?: string | null;
    /** 操作后的活动套组。 */
    activeSuiteId?: string | null;
    /** unchanged（already-active）时的观察 revision。 */
    observedRevision?: number;
    /** unchanged 的原因说明。 */
    reason?: string;
    /** 删除保留范围说明；未执行的清理如实标注。 */
    retention?: {
      assets: 'preserved';
      chats: 'preserved';
      assistantSpace: 'preserved' | 'absent' | 'unknown';
      /** 被删除 suite 当时绑定的工作区类型（ZP-2026-0181）；共享工作区的文件不属于任何一只桌宠。 */
      assistantWorkspace?: 'shared' | 'dedicated';
    };
    /** 由提交证据恢复的回执缺少历史字段时的证据来源标注。 */
    evidence?: 'canonical-receipt';
  };
  receivedAt: string;
  updatedAt: string;
  completedAt?: string;
}

/** 写命令标识（避免与查询命令混用）。 */
export type PetManagementWriteCommandOf = 'suite-activate' | 'suite-delete' | 'suite-restore';

/** 管理请求投递（inbox request.json）的公共形状。 */
export interface PetManagementRequestPayload {
  schemaVersion: number;
  command: PetManagementCommand;
  /** 投递校验用：实例身份与运行代次。 */
  instanceId: string;
  runEpoch: number;
  /** 写命令必填；查询命令为客户端生成的 request id。 */
  operationId?: string;
  suiteId?: string;
  expectedRevision?: number;
  createdAt?: number;
}

/** 状态到 CLI 退出码的映射；查询失败固定 1，pending/outcome-unknown 为 3。 */
export function petManagementExitCodeForStatus(status: PetManagementWriteStatus): number {
  switch (status) {
    case 'received':
    case 'running':
    case 'outcome-unknown':
      return PET_MANAGEMENT_EXIT_CODES.pending;
    case 'committed':
    case 'unchanged':
      return PET_MANAGEMENT_EXIT_CODES.confirmed;
    default:
      return PET_MANAGEMENT_EXIT_CODES.failed;
  }
}
