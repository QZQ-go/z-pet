import type { AssistantClient, AssistantSnapshot } from '../assistant/assistant-client';
import { mountPetChatApp } from './pet-chat-app';
import type { PetChatCompanionStageSnapshot } from './pet-chat-companion-stage';

/** Loaded only by an explicit Vite development URL; never executes native/file/model work. */
export function mountAssistantFixture(root: HTMLElement, companionStageSnapshot?: PetChatCompanionStageSnapshot): void {
  const suiteId = 'assistant-ui-fixture';
  const state: AssistantSnapshot = {
    suiteId, workspacePath: '/开发预览/小 Z 的空间', permission: 'approval',
    files: [{ path: '/开发预览/小 Z 的空间/上周问题清单.md', name: '上周问题清单.md', bytes: 2048, modifiedAt: 1 }],
    tasks: [{
      id: 'preview-task', suiteId, title: '开发预览 · 总结 Windows 运维记录', status: 'waiting-approval', startedAt: 1, finishedAt: null, operations: [],
      approval: { id: 'preview-approval', taskId: 'preview-task', path: '/开发预览/Obsidian/运维记录-Windows/最近问题.md', scope: '/开发预览/Obsidian/运维记录-Windows', operation: 'read', directory: true, remoteContent: true },
    }],
  };
  if (new URL(window.location.href).searchParams.get('assistantFixture') !== 'approval') state.tasks = [];
  const unavailable = async () => { throw new Error('Development UI preview does not open files.'); };
  const client: AssistantClient = {
    snapshot: async () => structuredClone(state),
    setPermission: async (_id, permission) => { state.permission = permission; return structuredClone(state); },
    resolveApproval: async (_id, _task, _approval, allow) => {
      state.tasks[0].approval = null;
      state.tasks[0].status = allow ? 'completed' : 'failed';
      state.tasks[0].title = allow ? '开发预览 · 已展示审批完成状态（未操作文件）' : '开发预览 · 已拒绝访问（未操作文件）';
    },
    stopTask: async () => { state.tasks[0].approval = null; state.tasks[0].status = 'cancelled'; },
    openWorkspace: unavailable, openResult: unavailable, revealResult: unavailable,
    chooseResource: async () => '/开发预览/待整理记录.md',
  };
  mountPetChatApp(root, {
    assistantClient: client,
    companionIdentity: { suiteId, name: '小 Z' },
    companionStageSnapshot,
    modelLabel: '开发预览 · 无文件操作',
    respond: async function* (input) {
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '这是助理界面的开发预览，没有执行文件操作或模型请求。' };
      yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    },
  });
}
