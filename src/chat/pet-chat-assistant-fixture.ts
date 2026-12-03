import type { AssistantAppToolClient, AssistantSnapshot } from '../assistant/assistant-client';
import { createBrowserSandboxPreferencesRepository } from '../state/pet-preferences-browser-sandbox-repository';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { mountPetChatApp } from './pet-chat-app';
import type { PetChatCompanionStageSnapshot } from './pet-chat-companion-stage';
import { createMemoryConversationStore } from './conversation-memory-store';
import petAvatar from '../assets/pet-xiaoz-avatar.webp';

/** Loaded only by an explicit Vite development URL; never executes native/file/model work. */
export async function mountAssistantFixture(root: HTMLElement, companionStageSnapshot?: PetChatCompanionStageSnapshot): Promise<void> {
  const suiteId = 'assistant-ui-fixture';
  const turnTime = Date.parse('2026-09-18T07:30:00Z');
  const scenario = new URL(window.location.href).searchParams.get('assistantFixture');
  const commandScenario = scenario === 'command-approval';
  const searchScenario = scenario === 'search-approval';
  const webOperation = scenario === 'fetch-approval' ? 'fetch' : scenario === 'image-import-approval' ? 'import-image' : undefined;
  const skillScenario = scenario === 'skill-approval';
  const generationScenario = scenario === 'generation-approval';
  const hostScenario = skillScenario || generationScenario;
  // ZP-2026-0134：只检查状态提示落点——固定不可用能力、有效 route、带 contextBudget 的最近用户轮次。
  const statusNoticeScenario = scenario === 'status-notices';
  // ZP-2026-0193：多会话生命周期状态投影、Tab 指示点与活动会话删除确认视觉验收。
  const multiSessionScenario = scenario === 'multi-session';
  const previewQuery = 'Tauri 2 桌面应用 Web Search 开源实现：免 API Key、结果来源与权限审批';
  const previewCommand = `mv -- '/开发预览/Obsidian/工作记录与项目备忘/2026 年度资料与归档/硬件与设备记录/未命名 "配置".md' '/开发预览/Obsidian/工作记录与项目备忘/2026 年度资料与归档/硬件与设备记录/OMEN 暗影精灵 16 — 硬件配置.md'\nls -l -- '/开发预览/Obsidian/工作记录与项目备忘/2026 年度资料与归档/硬件与设备记录/OMEN 暗影精灵 16 — 硬件配置.md'`;
  const executionScenario = ['completed', 'records', 'running', 'failed', 'workflow', 'history', 'operation-details'].includes(scenario ?? '');
  const state: AssistantSnapshot = {
    suiteId, workspaceBinding: 'dedicated', workspacePath: '/开发预览/小 Z 的空间', permission: 'approval',
    files: [{ path: '/开发预览/小 Z 的空间/上周问题清单.md', name: '上周问题清单.md', bytes: 2048, modifiedAt: 1 }],
    tasks: [{
      id: 'preview-task', suiteId, conversationId: 'preview-conversation', messageId: 'preview-request', title: '开发预览 · 总结 Windows 运维记录', status: 'waiting-approval', startedAt: turnTime + 1000, finishedAt: null, operations: [],
      approval: { id: 'preview-approval', taskId: 'preview-task', path: '/开发预览/Obsidian/运维记录-Windows/最近问题.md', scope: '/开发预览/Obsidian/运维记录-Windows', operation: 'read', directory: true, remoteContent: true },
    }],
  };
  if (hostScenario) {
    const task = state.tasks[0];
    task.title = '开发预览 · 使用授权透明图制作新宠';
    task.status = 'waiting-host';
    task.approval = null;
    task.hostRequest = {
      id: 'preview-skill-run', taskId: task.id, tool: 'skill_run', kind: 'confirm', createdAt: turnTime,
      skillId: 'builtin/zpet-character-production', revision: 'a'.repeat(64),
      entrypoint: 'scripts/assemble.py', skillRuntime: 'python', timeoutSecs: 120,
      skillArgs: ['--config-chunk', '{"format":"zpet-authoring-config","version":1,"metadata":{"name":"风铃镇的星灯","version":"1.0.0"},"images":{"idle":"inputs/授权透明图——完整角色立绘与动作参考.png"}}'],
      resources: ['references/tools-app.md'],
      skillInputs: ['authoring/inputs/授权透明图——完整角色立绘与动作参考.png'],
      projectPath: 'projects/星灯-3f9a2c',
    };
    if (generationScenario) task.hostRequest = {
      id: 'preview-generation', taskId: task.id, tool: 'pet_hatch_start', kind: 'confirm', createdAt: turnTime,
      petName: '星灯', referencePath: '/授权图片/星灯参考.png', projectId: '星灯-3f9a2c',
      generationPlan: {
        format: 'z-pet-generation-plan', version: 1, packageVersion: '1.0.0',
        provider: { id: 'grsai', model: 'gpt-image-2.5-sunburst', endpoint: 'https://grsai.dakka.com.cn', credentialRef: 'ai-connection:fixture' },
        parameters: { quality: 'xhigh', dimensions: '2880x2880', background: 'transparent', outputFormat: 'png' },
        references: [{ role: 'identity', sourcePath: '/授权图片/星灯参考.png' }, { role: 'style', sourcePath: '/授权图片/水彩风格参考.png' }],
        outputs: [{ groupId: 'idle', materialId: 'main', prompt: '小巧友善的青绿色灯灵，暖琥珀色星形面孔，黄铜提手与奶油色围巾。完整身体居中，安静站姿，柔和手绘水彩与清晰轮廓，四周保留空白，透明背景。' }],
        budget: { maxRequests: 2, maxAttemptsPerOutput: 2 },
      },
    };
  } else if (webOperation) {
    const task = state.tasks[0];
    task.title = '开发预览 · 查找参考立绘';
    const path = webOperation === 'fetch'
      ? 'https://example.com/characters/starlight/reference-images-and-character-design/references/original-art'
      : 'https://example.com/characters/starlight/reference-images-and-character-design/references/original-art/portrait.png';
    task.approval = { id: 'preview-web-approval', taskId: task.id, path, scope: 'current-operation-public-web', operation: webOperation, directory: false, remoteContent: true };
  } else if (searchScenario) {
    const task = state.tasks[0];
    task.title = '开发预览 · 调研联网搜索方案';
    task.approval = { id: 'preview-search-approval', taskId: task.id, path: 'https://mcp.exa.ai', scope: 'current-task-web-search', operation: 'search', query: previewQuery, directory: false, remoteContent: true };
  } else if (commandScenario) {
    const task = state.tasks[0];
    task.title = '开发预览 · 重命名硬件配置笔记';
    task.approval = { id: 'preview-command-approval', taskId: task.id, path: '/开发预览/小 Z 的空间', scope: 'current-task-shell', operation: 'execute', command: previewCommand, directory: false, remoteContent: true };
  } else if (executionScenario) {
    const task = state.tasks[0];
    task.status = 'running';
    task.approval = null;
    task.operations = [{ id: 'list', tool: 'list_directory', path: '/开发预览/Obsidian', ok: true, code: 'ok', at: 1, bytes: null, backupPath: null }];
    if (scenario === 'records' || scenario === 'failed') {
      task.operations.push(...Array.from({ length: 12 }, (_, index) => ({ id: `read-${index}`, tool: 'read_text_file', path: `/开发预览/Obsidian/工作记录与项目备忘/2026 年度资料与归档/第 ${index + 1} 周的项目记录与问题回顾.md`, ok: scenario !== 'failed' || index !== 11, code: 'ok', at: 1, bytes: 2048, backupPath: null })));
      if (scenario === 'records') task.operations.push({ id: 'write', tool: 'create_text_file', path: '/开发预览/小 Z 的空间/上周问题清单.md', ok: true, code: 'ok', at: 1, bytes: 2048, backupPath: null });
    }
  } else if (statusNoticeScenario) {
    // 状态提示只跟随最近有效用户轮次，因此给该轮配一条已完成的工作记录检查插入位置。
    state.tasks = [{
      id: 'preview-work', suiteId, conversationId: 'preview-conversation', messageId: 'status-request', title: '开发预览 · 整理本周记录', status: 'completed', startedAt: turnTime + 1000, finishedAt: turnTime + 6000, approval: null,
      operations: [
        { id: 'list', tool: 'list_directory', path: '/开发预览/Obsidian', ok: true, code: 'ok', at: turnTime + 2000, bytes: null, backupPath: null },
        { id: 'write', tool: 'create_text_file', path: '/开发预览/小 Z 的空间/本周清单.md', ok: true, code: 'ok', at: turnTime + 4000, bytes: 1024, backupPath: null },
      ],
    }];
  } else if (multiSessionScenario) {
    state.tasks = [
      {
        id: 'preview-task-approval', suiteId, conversationId: 'preview-approval-session', messageId: 'approval-req',
        title: '开发预览 · 读取外部文档', status: 'waiting-approval', startedAt: turnTime + 1000, finishedAt: null,
        operations: [],
        approval: { id: 'preview-multi-approval', taskId: 'preview-task-approval', path: '/开发预览/Obsidian/设计评审记录.md', scope: '/开发预览/Obsidian', operation: 'read', directory: true, remoteContent: true },
      },
      {
        id: 'preview-task-running', suiteId, conversationId: 'preview-running-session', messageId: 'running-req',
        title: '开发预览 · 整理发布清单', status: 'running', startedAt: turnTime + 2000, finishedAt: null,
        operations: [{ id: 'run-ls', tool: 'ls', path: '/开发预览/小 Z 的空间', ok: true, code: 'ok', at: turnTime + 2500, bytes: null, backupPath: null }],
        approval: null,
      },
    ];
  } else if (scenario !== 'approval') state.tasks = [];
  if (scenario === 'workflow' || scenario === 'history' || scenario === 'running') {
    state.tasks[0].operations = [
      { id: 'list', tool: 'ls', path: '/开发预览/Obsidian', code: 'ok', ok: true, at: turnTime + 1500, bytes: null, backupPath: null },
      { id: 'read', tool: 'read', path: '/开发预览/Obsidian/设备配置.md', code: 'ok', ok: true, at: turnTime + 2000, bytes: 2048, backupPath: null },
      { id: 'command', tool: 'bash', path: state.workspacePath, command: "ls -lh -- 'Obsidian/设备配置.md'\nwc -l -- 'Obsidian/设备配置.md'", code: scenario === 'running' ? 'started' : 'ok', ok: scenario !== 'running', at: turnTime + 3000, bytes: null, backupPath: null, ...(scenario === 'running' ? {} : { exitCode: 0, outputPath: '/开发预览/小 Z 的空间/命令输出.txt' }) },
    ];
    if (scenario === 'workflow') state.tasks[0].operations.push({ id: 'write', tool: 'write', path: '/开发预览/小 Z 的空间/笔记整理.md', code: 'ok', ok: true, at: turnTime + 4000, bytes: 1024, backupPath: null });
  }
  if (scenario === 'operation-details') {
    const base = { path: '', code: 'ok', ok: true, at: turnTime + 1500, bytes: null, backupPath: null };
    state.tasks[0].operations = [
      { ...base, id: 'legacy-list', tool: 'skills_list' },
      { ...base, id: 'skill-list', tool: 'skills_list', summary: { itemCount: 2, externalDiscovery: false } },
      { ...base, id: 'skill-failed', tool: 'skills_load', skillId: 'builtin/missing-guide', ok: false, code: 'skill-not-found' },
      { ...base, id: 'skill-load', tool: 'skills_load', skillId: 'builtin/zpet-guide', bytes: 1500, summary: { target: '桌宠使用指南', sourceKind: 'builtin', truncated: false } },
      { ...base, id: 'skill-ref', tool: 'skills_read_reference', skillId: 'builtin/zpet-guide', path: 'references/app-operations.md', referencePath: 'references/app-operations.md', bytes: 500, summary: { target: 'builtin/zpet-guide', truncated: true } },
      { ...base, id: 'capabilities', tool: 'app_list_capabilities', summary: { itemCount: 18 } },
      { ...base, id: 'command', tool: 'bash', path: state.workspacePath, command: 'echo 验证完成', exitCode: 0, outputPath: '/开发预览/小 Z 的空间/命令输出.txt' },
      { ...base, id: 'read', tool: 'read', path: '/开发预览/小 Z 的空间/中文资料与较长文件名称示例.md', bytes: 256 },
      { ...base, id: 'suite', tool: 'suite_package_install', summary: { target: '猫娘小 Z', assetCount: 8 } },
    ];
  }
  let reads = 0;
  let stopFailedOnce = false;
  const unavailable = async () => { throw new Error('Development UI preview does not open files.'); };
  const statusHistory = Array.from({ length: 5 }, (_, index) => [
    { id: `status-history-${index}-q`, sessionId: 'preview-conversation', parentId: index ? `status-history-${index - 1}-a` : undefined, role: 'user' as const, content: `早期问题 ${index + 1}：这段历史用于检查阅读位置。`, includeInAiHistory: true, createdAt: new Date(turnTime - (6 - index) * 60000).toISOString() },
    { id: `status-history-${index}-a`, sessionId: 'preview-conversation', parentId: `status-history-${index}-q`, role: 'assistant' as const, content: `早期回复 ${index + 1}：没有裁剪标记的轮次不显示上下文提示。`, includeInAiHistory: true, createdAt: new Date(turnTime - (6 - index) * 60000 + 20000).toISOString() },
  ]).flat();
  const statusNoticeMessages = [
    ...statusHistory,
    { id: 'status-request', sessionId: 'preview-conversation', parentId: 'status-history-4-a', role: 'user' as const, content: '把这一周的记录整理成一份清单，方便我明天复盘。', includeInAiHistory: true, createdAt: new Date(turnTime).toISOString(), metadata: { contextBudget: 'summarized' as const } },
    { id: 'status-reply', sessionId: 'preview-conversation', parentId: 'status-request', role: 'assistant' as const, content: '整理好了：清单已经放在你的空间里，分记录、命令和问题排查三类。', includeInAiHistory: true, createdAt: new Date(turnTime + 20000).toISOString() },
  ];
  const client: AssistantAppToolClient = {
    resolveAppTool: async (_suite, _task, _request, result) => {
      state.tasks[0].hostRequest = null;
      state.tasks[0].status = result.code === 'user-declined' ? 'cancelled' : 'failed';
      state.tasks[0].operations = [{ id: 'preview-host-result', tool: generationScenario ? 'pet_hatch_start' : 'skill_run', path: '', ok: false, code: String(result.code), at: turnTime + 2000, bytes: null, backupPath: null }];
    },
    deliverInboxPayload: unavailable,
    writeInboxStatus: async () => {},
    snapshot: async () => {
      // Observe a running task first, as the production chat does during a turn.
      if (++reads > 2 && executionScenario && scenario !== 'running' && state.tasks[0].status === 'running') {
        state.tasks[0].status = scenario === 'failed' ? 'failed' : 'completed';
        state.tasks[0].finishedAt = turnTime + 18000;
      }
      return structuredClone(state);
    },
    ...(statusNoticeScenario ? { capability: async () => ({ available: false, reason: 'pi-node-missing', shell: 'bash' as const, shellIsolation: 'current-user' as const }) } : {}),
    setPermission: async (_id, permission) => { state.permission = permission; return structuredClone(state); },
    resolveApproval: async (_id, _task, _approval, allow) => {
      state.tasks[0].approval = null;
      state.tasks[0].status = allow ? 'completed' : 'failed';
      state.tasks[0].title = allow ? '开发预览 · 已展示审批完成状态（未操作文件）' : '开发预览 · 已拒绝访问（未操作文件）';
      if (searchScenario) {
        state.tasks[0].title = allow ? '开发预览 · 已展示搜索结果状态（未联网）' : '开发预览 · 已拒绝联网搜索';
        state.tasks[0].operations = [{ id: 'preview-search', tool: 'web_search', path: 'https://mcp.exa.ai', query: previewQuery, ok: allow, code: allow ? 'ok' : 'permission-denied', at: 1, bytes: null, backupPath: null }];
      }
      if (commandScenario && allow) state.tasks[0].operations = [{ id: 'preview-command', tool: 'bash', path: state.workspacePath, command: previewCommand, exitCode: 0, outputPath: '/开发预览/小 Z 的空间/命令输出.txt', ok: true, code: 'ok', at: 1, bytes: 512, backupPath: null }];
      if (webOperation) {
        const tool = webOperation === 'fetch' ? 'web_fetch' : 'image_import';
        state.tasks[0].operations = [{
          id: 'preview-web', tool, path: 'https://example.com', ok: allow,
          code: allow ? 'ok' : 'permission-denied', at: turnTime + 2000, bytes: null, backupPath: null,
          ...(allow && tool === 'image_import' ? { outputPath: `${state.workspacePath}/authoring/inputs/星灯.png` } : {}),
        }];
      }
    },
    stopTask: async (_suiteId, taskId) => {
      if (multiSessionScenario && taskId === 'preview-task-running' && !stopFailedOnce) {
        stopFailedOnce = true;
        throw new Error('request-stop-timeout');
      }
      const target = state.tasks.find((task) => task.id === taskId) ?? state.tasks[0];
      if (target) {
        target.approval = null;
        target.status = 'cancelled';
      }
    },
    openWorkspace: unavailable, openResult: unavailable, revealResult: unavailable,
    chooseResource: async () => '/开发预览/待整理记录.md',
  };
  // The host card uses the production executor, with isolated in-memory preferences.
  // Browser confirmation cannot invoke native script execution; cancellation remains real UI behavior.
  const values = new Map<string, string>();
  const preferences = hostScenario ? createPetPreferencesRepositoryService({
    repository: createBrowserSandboxPreferencesRepository({
      storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: (key) => { values.delete(key); } },
      eventTarget: null,
    }),
  }) : undefined;
  await preferences?.mount();
  mountPetChatApp(root, {
    assistantClient: client,
    ...(preferences ? { petPreferencesRepositoryService: preferences, petPreferencesOperations: createPetPreferencesOperations(preferences) } : {}),
    companionIdentity: { suiteId, name: '猫娘小 Z', avatarSrc: petAvatar },
    // 状态提示场景需要一条真实 route 才能走到能力检查；仍使用内存配置，不读本机设置。
    ...(statusNoticeScenario ? { aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'chat-model' }) } : {}),
    conversationStore: createMemoryConversationStore(multiSessionScenario ? {
      activeSessionId: 'preview-conversation',
      sessions: [
        {
          id: 'preview-conversation', suiteId, title: '日常聊天与当前窗口', titleSource: 'user-renamed',
          createdAt: '2026-12-03T07:30:00Z', updatedAt: '2026-12-03T07:35:00Z', currentMessageId: 'multi-reply',
          messages: [
            { id: 'multi-req', sessionId: 'preview-conversation', role: 'user', content: '我们先聊这个，其他几个任务在后台跑着就行。', includeInAiHistory: true, createdAt: '2026-12-03T07:30:00Z' },
            { id: 'multi-reply', sessionId: 'preview-conversation', parentId: 'multi-req', role: 'assistant', content: '好的，后台任务不会被打断，有需要你授权的对话会在侧栏标出来。', includeInAiHistory: true, createdAt: '2026-12-03T07:30:10Z', metadata: { status: 'completed' } },
          ],
        },
        {
          id: 'preview-approval-session', suiteId, title: '整理 2026 年度硬件与运维备忘录的长标题对话', titleSource: 'user-renamed',
          createdAt: '2026-12-03T07:25:00Z', updatedAt: '2026-12-03T07:34:00Z', currentMessageId: 'approval-req',
          messages: [
            { id: 'approval-req', sessionId: 'preview-approval-session', role: 'user', content: '帮我读一下 Obsidian 里的设计评审记录。', includeInAiHistory: true, createdAt: '2026-12-03T07:25:00Z' },
          ],
        },
        {
          id: 'preview-running-session', suiteId, title: '后台执行中的发布清单整理', titleSource: 'user-renamed',
          createdAt: '2026-12-03T07:20:00Z', updatedAt: '2026-12-03T07:33:00Z', currentMessageId: 'running-req',
          messages: [
            { id: 'running-req', sessionId: 'preview-running-session', role: 'user', content: '把本周发布检查清单按模块归类。', includeInAiHistory: true, createdAt: '2026-12-03T07:20:00Z' },
          ],
        },
        {
          id: 'preview-failed-session', suiteId, title: '模型超时失败的会话', titleSource: 'user-renamed',
          createdAt: '2026-12-03T07:15:00Z', updatedAt: '2026-12-03T07:32:00Z', currentMessageId: 'failed-reply',
          messages: [
            { id: 'failed-req', sessionId: 'preview-failed-session', role: 'user', content: '总结一下上次的会议纪要。', includeInAiHistory: true, createdAt: '2026-12-03T07:15:00Z' },
            { id: 'failed-reply', sessionId: 'preview-failed-session', parentId: 'failed-req', role: 'assistant', content: '', includeInAiHistory: false, createdAt: '2026-12-03T07:15:30Z', metadata: { status: 'failed', errorCode: 'request-timeout' } },
          ],
        },
        {
          id: 'preview-interrupted-session', suiteId, title: '切换桌宠中断的会话', titleSource: 'user-renamed',
          createdAt: '2026-12-03T07:10:00Z', updatedAt: '2026-12-03T07:31:00Z', currentMessageId: 'interrupted-reply',
          messages: [
            { id: 'interrupted-req', sessionId: 'preview-interrupted-session', role: 'user', content: '帮我草拟一段角色介绍。', includeInAiHistory: true, createdAt: '2026-12-03T07:10:00Z' },
            { id: 'interrupted-reply', sessionId: 'preview-interrupted-session', parentId: 'interrupted-req', role: 'assistant', content: '小 Z 是守在风铃镇灯塔旁边的陪伴桌宠…', includeInAiHistory: false, createdAt: '2026-12-03T07:10:20Z', metadata: { status: 'interrupted', interruptionReason: 'suite-switch' } },
          ],
        },
      ],
    } : {
      activeSessionId: 'preview-conversation',
      sessions: [{
        id: 'preview-conversation', suiteId, title: '看看我的笔记库', titleSource: 'user-renamed', createdAt: '2026-09-18T07:30:00Z', updatedAt: '2026-09-18T07:30:00Z', currentMessageId: statusNoticeScenario ? 'status-reply' : scenario === 'history' ? 'history-reply' : executionScenario && scenario !== 'running' ? 'preview-reply' : 'preview-request',
        messages: statusNoticeScenario ? statusNoticeMessages : [
          { id: 'preview-request', sessionId: 'preview-conversation', role: 'user', content: hostScenario ? '用我提供的参考制作风铃镇的星灯，保留角色设定，安装为新桌宠。' : webOperation ? '查找风铃镇星灯的公开立绘，保存一张参考图。' : '帮我看看 Obsidian 笔记库，里面都有什么？', includeInAiHistory: true, createdAt: '2026-09-18T07:30:00Z' },
          ...(executionScenario && scenario !== 'running' ? [{ id: 'preview-reply', sessionId: 'preview-conversation', parentId: 'preview-request', role: 'assistant' as const, content: '找到啦，你的笔记分得很清楚。\n\n- **工作记录**：项目进展、会议纪要和待办\n- **技术笔记**：开发经验、常用命令与问题回顾\n- **生活灵感**：旅行、阅读和随手记下的想法\n\n想先从哪一部分开始？我可以帮你整理最近的记录，也可以找一篇你想回顾的笔记。', includeInAiHistory: true, createdAt: '2026-09-18T07:30:20Z' }] : []),
          ...(scenario === 'history' ? [
            { id: 'history-question', sessionId: 'preview-conversation', parentId: 'preview-reply', role: 'user' as const, content: '先帮我整理技术笔记吧。', includeInAiHistory: true, createdAt: '2026-09-18T07:31:00Z' },
            { id: 'history-reply', sessionId: 'preview-conversation', parentId: 'history-question', role: 'assistant' as const, content: '可以按主题整理：开发环境、常用命令和问题排查。我们先从开发环境开始。', includeInAiHistory: true, createdAt: '2026-09-18T07:31:20Z' },
          ] : []),
        ],
      }],
    }),
    companionStageSnapshot,
    modelLabel: '开发预览 · 无文件操作',
    respond: async function* (input) {
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '这是助理界面的开发预览，没有执行文件操作或模型请求。' };
      yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    },
  });
}
