import { ASSISTANT_TOOL_LABELS, assistantOperationFailureMessage, isAssistantCommandOperation, type AssistantOperation, type AssistantTaskStatus } from './assistant-client';

export interface AssistantOperationPresentation {
  label: string;
  target: string;
  state: 'running' | 'stopped' | 'completed' | 'failed';
  statusLabel: string;
  notice?: string;
  details: string[];
  command?: string;
  exitCode?: number;
  outputPath?: string;
  backupPath?: string;
}

const SOURCE_LABELS: Record<string, string> = { builtin: '应用内置', import: '已导入', global: '外部 Skill 源', zpet: '桌宠包', zip: 'ZIP 压缩包', directory: '目录' };
const RESULT_STATUS_LABELS: Record<string, string> = { queued: '排队中', running: '处理中', 'needs-review': '待审阅', completed: '已完成', failed: '失败', cancelled: '已停止', interrupted: '已中断', delivered: '已投递', previewed: '已预览', installed: '已安装', rejected: '已拒绝', pending: '待处理' };
const COUNT_LABELS: Record<string, string> = { skills_list: '个 Skill', suite_list: '个套组', ai_connection_list: '个 AI 连接', inbox_status: '条收件记录', app_list_capabilities: '项能力', app_explain_workflow: '个步骤' };
const MEMORY_OPERATION_LABELS: Record<string, string> = { read: '查看记忆', add: '记住内容', patch: '更正记忆', remove: '忘掉内容' };
const READ_TOOLS = new Set(['read', 'read_text_file', 'skills_load', 'skills_read_reference']);
const WRITE_TOOLS = new Set(['write', 'edit', 'create_text_file', 'update_text_file', 'image_import', 'image_crop']);

function text(value: string | null | undefined): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

/** Trimming identifies missing evidence; it must not change a filesystem path. */
function pathText(value: string | null | undefined): string | undefined {
  return text(value) ? value! : undefined;
}

function pathName(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/$/, '').split('/').pop() || path;
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** One bounded, plain-text projection for both work timelines. No raw result expansion. */
export function presentAssistantOperation(operation: AssistantOperation, taskStatus: AssistantTaskStatus): AssistantOperationPresentation {
  const active = taskStatus === 'running' || taskStatus === 'waiting-approval' || taskStatus === 'waiting-host';
  const code = text(operation.code);
  const pending = code === 'started' && active;
  const stopped = code === 'cancelled' || code === 'user-declined' || code === 'process-terminated' || (code === 'started' && !active);
  const state = pending ? 'running' : stopped ? 'stopped' : operation.ok ? 'completed' : 'failed';
  const path = pathText(operation.path);
  const skillId = text(operation.skillId);
  const referencePath = pathText(operation.referencePath);
  const summary = operation.summary;
  // Preserve exact nonempty command evidence, including multiline shell syntax.
  const command = text(operation.command) ? operation.command : undefined;
  const query = text(operation.query);
  const commandOperation = isAssistantCommandOperation(operation);
  const target = commandOperation ? command?.trim().split('\n')[0] ?? ''
    : operation.tool === 'web_search' ? query ?? ''
    : operation.tool === 'web_fetch' ? text(summary?.target) ?? path ?? ''
    : WRITE_TOOLS.has(operation.tool) && operation.outputPath ? pathName(operation.outputPath)
    : operation.tool === 'skills_read_reference' && (referencePath || path) ? pathName(referencePath || path!)
    : text(summary?.target) ?? (path ? pathName(path) : skillId ?? '');
  const details: string[] = [];
  if (operation.tool === 'web_search') {
    // The visible target is clipped by narrow timelines; keep the full query readable.
    if (query) details.push(`查询：${query}`);
  } else if (commandOperation) {
    if (path) details.push(`工作目录：${path}`);
  } else if (path && path !== target) details.push(path);
  if (skillId && skillId !== target) details.push(`Skill：${skillId}`);
  if (referencePath && referencePath !== path && referencePath !== target) details.push(`参考资料：${referencePath}`);
  const source = text(summary?.sourceKind);
  if (source && Object.prototype.hasOwnProperty.call(SOURCE_LABELS, source)) details.push(`来源：${SOURCE_LABELS[source]}`);
  if (operation.tool === 'memory' && count(summary?.itemCount)) details.push(`容量：${summary.itemCount} / 4000`);
  else if (count(summary?.itemCount)) details.push(`返回 ${summary.itemCount} ${Object.prototype.hasOwnProperty.call(COUNT_LABELS, operation.tool) ? COUNT_LABELS[operation.tool] : '项'}`);
  if (typeof summary?.externalDiscovery === 'boolean') details.push(`外部 Skill 源：${summary.externalDiscovery ? '已启用' : '已停用'}`);
  if (operation.ok && count(operation.bytes) && (READ_TOOLS.has(operation.tool) || WRITE_TOOLS.has(operation.tool))) {
    details.push(`${READ_TOOLS.has(operation.tool) ? '读取' : '写入'}：${formatBytes(operation.bytes)}`);
  }
  if (summary?.truncated === true) details.push('内容已截断，仅返回部分内容。');
  if (count(summary?.assetCount)) details.push(`素材：${summary.assetCount} 项`);
  if (count(summary?.routeCount)) details.push(`互动路由：${summary.routeCount} 项`);
  if (operation.tool === 'memory' && count(summary?.memoryRevision)) details.push(`记忆版本：${summary.memoryRevision}`);
  if (commandOperation && summary?.status === 'running') details.push('读取结果时，前台命令仍在运行。');
  const memoryLabel = summary?.memoryOperation && MEMORY_OPERATION_LABELS[summary.memoryOperation];
  const resultStatus = text(summary?.status);
  if (resultStatus && Object.prototype.hasOwnProperty.call(RESULT_STATUS_LABELS, resultStatus)) details.push(`${operation.tool.startsWith('pet_hatch_') ? '生成任务状态' : '结果状态'}：${RESULT_STATUS_LABELS[resultStatus]}`);
  return {
    label: (operation.tool === 'memory' && memoryLabel) ? memoryLabel : Object.prototype.hasOwnProperty.call(ASSISTANT_TOOL_LABELS, operation.tool) ? ASSISTANT_TOOL_LABELS[operation.tool] : '工具操作', target, state,
    statusLabel: state === 'running' ? '执行中' : state === 'stopped' ? '已停止' : state === 'completed' ? '完成' : '失败',
    notice: state === 'failed' ? assistantOperationFailureMessage(operation) : undefined,
    details: [...new Set(details)], command,
    exitCode: typeof operation.exitCode === 'number' && Number.isInteger(operation.exitCode) ? operation.exitCode : undefined,
    outputPath: commandOperation ? pathText(operation.outputPath) : undefined, backupPath: pathText(operation.backupPath),
  };
}
