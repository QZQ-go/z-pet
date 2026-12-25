import type { AssistantClient, AssistantSnapshot } from '../assistant/assistant-client';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { mountPetChatApp } from './pet-chat-app';
import type { PetChatCompanionStageSnapshot } from './pet-chat-companion-stage';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession } from './conversation-store';
import type { CompanionTarget, HostedChatClient, HostedChatSnapshot, HostedTurn, HostedTurnEvent } from './hosted-chat';
import petAvatar from '../assets/pet-xiaoz-avatar.webp';

/** Loaded only by an explicit Vite development URL; never executes native/file/model work. */
export async function mountAssistantFixture(root: HTMLElement, companionStageSnapshot?: PetChatCompanionStageSnapshot): Promise<void> {
  const suiteId = 'assistant-ui-fixture';
  const turnTime = Date.parse('2026-09-18T07:30:00Z');
  const scenario = new URL(window.location.href).searchParams.get('assistantFixture');
  const dialogueScenario = scenario === 'dialogue-question';
  // ZP-2026-0134：只检查状态提示落点——固定不可用能力、有效 route、带 contextBudget 的最近用户轮次。
  const statusNoticeScenario = scenario === 'status-notices';
  // ZP-2026-0193：多会话生命周期状态投影、Tab 指示点与活动会话删除确认视觉验收。
  const multiSessionScenario = scenario === 'multi-session';
  const executionScenario = ['completed', 'records', 'running', 'failed', 'workflow', 'history', 'operation-details'].includes(scenario ?? '');
  // ZP-2026-0217：宿主轮次记录的工作过程。`hosted-work` 进行中，`hosted-stopped` 有一步没等到结果，
  // `hosted-retry` 是失败后重试的两轮，`hosted-plain` 是没有工作过程的陪伴聊天。
  const hostedScenario = ['hosted-work', 'hosted-stopped', 'hosted-retry', 'hosted-plain'].includes(scenario ?? '');
  // ZP-2026-0218：超长消息专项验收。`long-message` 是一条很长的用户消息和一条跨多屏的助理回复，
  // 覆盖长段落、标题、列表、引用、宽代码块、宽表格、无空格长链接、摘要哈希与长路径。
  const longMessageScenario = scenario === 'long-message';
  const state: AssistantSnapshot = {
    suiteId, workspaceBinding: 'dedicated', workspacePath: '/开发预览/小 Z 的空间',
    files: [{ path: '/开发预览/小 Z 的空间/上周问题清单.md', name: '上周问题清单.md', bytes: 2048, modifiedAt: 1 }],
    tasks: [{
      id: 'preview-task', suiteId, conversationId: 'preview-conversation', messageId: 'preview-request', title: '开发预览 · 总结 Windows 运维记录', status: 'running', startedAt: turnTime + 1000, finishedAt: null, operations: [],
    }],
  };
  if (executionScenario) {
    const task = state.tasks[0];
    task.status = 'running';
    task.operations = [{ id: 'list', tool: 'list_directory', path: '/开发预览/Obsidian', ok: true, code: 'ok', at: 1, bytes: null, backupPath: null }];
    if (scenario === 'records' || scenario === 'failed') {
      task.operations.push(...Array.from({ length: 12 }, (_, index) => ({ id: `read-${index}`, tool: 'read_text_file', path: `/开发预览/Obsidian/工作记录与项目备忘/2026 年度资料与归档/第 ${index + 1} 周的项目记录与问题回顾.md`, ok: scenario !== 'failed' || index !== 11, code: 'ok', at: 1, bytes: 2048, backupPath: null })));
      if (scenario === 'records') task.operations.push({ id: 'write', tool: 'create_text_file', path: '/开发预览/小 Z 的空间/上周问题清单.md', ok: true, code: 'ok', at: 1, bytes: 2048, backupPath: null });
    }
  } else if (statusNoticeScenario) {
    // 状态提示只跟随最近有效用户轮次，因此给该轮配一条已完成的工作记录检查插入位置。
    state.tasks = [{
      id: 'preview-work', suiteId, conversationId: 'preview-conversation', messageId: 'status-request', title: '开发预览 · 整理本周记录', status: 'completed', startedAt: turnTime + 1000, finishedAt: turnTime + 6000,
      operations: [
        { id: 'list', tool: 'list_directory', path: '/开发预览/Obsidian', ok: true, code: 'ok', at: turnTime + 2000, bytes: null, backupPath: null },
        { id: 'write', tool: 'create_text_file', path: '/开发预览/小 Z 的空间/本周清单.md', ok: true, code: 'ok', at: turnTime + 4000, bytes: 1024, backupPath: null },
      ],
    }];
  } else if (multiSessionScenario) {
    state.tasks = [
      {
        id: 'preview-task-running', suiteId, conversationId: 'preview-running-session', messageId: 'running-req',
        title: '开发预览 · 整理发布清单', status: 'running', startedAt: turnTime + 2000, finishedAt: null,
        operations: [{ id: 'run-ls', tool: 'ls', path: '/开发预览/小 Z 的空间', ok: true, code: 'ok', at: turnTime + 2500, bytes: null, backupPath: null }],
      },
    ];
  } else if (hostedScenario && scenario !== 'hosted-plain') {
    state.tasks = [{
      id: 'preview-hosted-task', suiteId, conversationId: 'preview-conversation', messageId: 'preview-request', attemptId: 'preview-hosted-reply',
      title: '开发预览 · 查看笔记库', status: scenario === 'hosted-stopped' ? 'interrupted' : 'running', startedAt: turnTime + 8000,
      finishedAt: scenario === 'hosted-stopped' ? turnTime + 16000 : null,
      operations: scenario === 'hosted-retry' ? [{ id: 'hosted-read', tool: 'read', path: '/开发预览/Obsidian/设备配置.md', code: 'ok', ok: true, at: turnTime + 9500, bytes: 2048, backupPath: null }]
        : [{ id: 'hosted-list', tool: 'ls', path: '/开发预览/Obsidian', code: 'ok', ok: true, at: turnTime + 8500, bytes: null, backupPath: null },
          { id: 'hosted-command', tool: 'bash', path: state.workspacePath, command: "wc -l -- 'Obsidian/设备配置.md'", code: 'started', ok: false, at: turnTime + 11000, bytes: null, backupPath: null }],
    }];
    if (scenario === 'hosted-retry') {
      state.tasks.unshift({
        id: 'preview-hosted-first-task', suiteId, conversationId: 'preview-conversation', messageId: 'preview-request', attemptId: 'preview-hosted-first',
        title: '开发预览 · 查看笔记库', status: 'failed', startedAt: turnTime + 1000, finishedAt: turnTime + 4000,
        operations: [{ id: 'hosted-failed-command', tool: 'bash', path: state.workspacePath, command: "git status --short -- '设备配置.md'", code: 'command-failed', ok: false, exitCode: 128, at: turnTime + 2000, bytes: null, backupPath: null }],
      });
    }
  } else state.tasks = [];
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
  const hostedTarget = { conversationId: 'preview-conversation', suiteId, attemptId: 'preview-hosted-reply' };
  const hostedTurn: HostedTurn = {
    target: hostedTarget, submissionId: 'preview-submit', messageId: 'preview-request', message: '帮我看看 Obsidian 笔记库，里面都有什么？',
    createdAt: new Date(turnTime + 8000).toISOString(), state: 'running', taskId: 'preview-hosted-task', projectionPending: false,
  };
  const hostedSteps: HostedTurnEvent[] = [
    { kind: 'reply', seq: 1, text: '我先看一下笔记库的目录。', prefix: 0 },
    { kind: 'tool', seq: 2, toolCallId: 'call-1', name: 'ls', operationId: 'hosted-list', executionId: 'execution-1', outcome: 'succeeded', error: false },
    { kind: 'reply', seq: 3, text: '笔记分成了三类。我数一下设备配置那篇有多长。', prefix: 2 },
    { kind: 'tool', seq: 4, toolCallId: 'call-2', name: 'bash', operationId: 'hosted-command', executionId: 'execution-2', outcome: null, error: false },
  ];
  const hostedFragments = hostedSteps.flatMap((event) => event.kind === 'reply' ? [event.text] : []).join('\n\n');
  const hostedPlainReply = '今天也想陪着你。想先聊聊哪一部分？';
  const hostedTurns: HostedTurn[] = scenario === 'hosted-stopped'
    ? [{ ...hostedTurn, state: 'interrupted', detail: 'result-unconfirmed', events: hostedSteps }]
    : scenario === 'hosted-retry'
      ? [
        {
          ...hostedTurn, target: { ...hostedTarget, attemptId: 'preview-hosted-first' }, submissionId: 'preview-submit-first', taskId: 'preview-hosted-first-task',
          createdAt: new Date(turnTime + 1000).toISOString(), state: 'failed', detail: 'request-timeout',
          events: [
            { kind: 'reply', seq: 1, text: '我先确认一下这篇笔记所在目录的状态。', prefix: 0 },
            { kind: 'tool', seq: 2, toolCallId: 'call-1', name: 'bash', operationId: 'hosted-failed-command', executionId: 'execution-1', outcome: 'failed', error: true },
          ],
        },
        {
          ...hostedTurn, retryOf: 'preview-hosted-first', liveReply: '这个目录不是仓库，我直接读文件。设备配置一共 86 行。',
          events: [{ kind: 'tool', seq: 1, toolCallId: 'call-9', name: 'read', operationId: 'hosted-read', executionId: 'execution-3', outcome: 'succeeded', error: false }],
        },
      ]
      : scenario === 'hosted-plain'
        ? [{ ...hostedTurn, state: 'succeeded', taskId: null, reply: hostedPlainReply, completedAtMs: turnTime + 9000 }]
        : [{ ...hostedTurn, events: hostedSteps, liveReply: `${hostedFragments}\n\n设备配置一共 86 行，可以直接整理。` }];
  let hostedSnapshot: HostedChatSnapshot = { revision: 1, suiteId, turns: hostedTurns, forkCreationEnabled: true };
  const hostedReceivers = new Set<(snapshot: HostedChatSnapshot) => void>();
  const noTurn = async (): Promise<never> => { throw new Error('Development UI preview does not start turns.'); };
  const hostedChat: HostedChatClient | undefined = hostedScenario ? {
    list: async (_suiteId, sessionId) => sessionId === undefined ? hostedSnapshot : { ...hostedSnapshot, turns: hostedSnapshot.turns.filter((turn) => turn.target.conversationId === sessionId) },
    subscribe: (_suiteId, receive) => { hostedReceivers.add(receive); receive(hostedSnapshot); return () => { hostedReceivers.delete(receive); }; },
    submit: noTurn, fork: noTurn, stop: async () => {}, delete: async () => {},
  } : undefined;
  // The display index keeps the whole reply of an attempt that did not finish; a finished attempt keeps only its last step.
  const hostedMessages = [
    { id: 'preview-request', sessionId: 'preview-conversation', role: 'user' as const, content: hostedTurn.message, includeInAiHistory: true, createdAt: new Date(turnTime).toISOString() },
    ...(scenario === 'hosted-stopped' ? [{ id: 'preview-hosted-reply', sessionId: 'preview-conversation', parentId: 'preview-request', role: 'assistant' as const, content: hostedFragments, includeInAiHistory: false, createdAt: new Date(turnTime + 12000).toISOString(), metadata: { status: 'interrupted' as const, interruptionReason: 'unknown' as const, errorCode: 'result-unconfirmed' } }] : []),
    ...(scenario === 'hosted-plain' ? [{ id: 'preview-hosted-reply', sessionId: 'preview-conversation', parentId: 'preview-request', role: 'assistant' as const, content: hostedPlainReply, includeInAiHistory: true, createdAt: new Date(turnTime + 9000).toISOString(), metadata: { status: 'completed' as const } }] : []),
  ];
  const longDiagnosticsPath = '/Users/demo/Library/Application Support/z-pet/data/diagnostics/chat/2026/12/19/request-0218-long-message-acceptance-with-a-very-long-file-name-that-should-wrap-inside-the-bubble.log';
  const longUserMessage = `帮我把下面这段从周报里复制出来的内容整理成一份可以直接发给小组的复盘清单，保留时间、负责人和结论，去掉重复的描述，并把最后那个构建问题单独列出来。原文如下：周一上午产品例会确认了陪伴聊天窗口的信息层级，决定保留两栏布局，左侧只放新建和搜索，桌宠舞台和聊天记录用文字 Tab 切换，不再在侧栏里堆二级入口；周二下午和设计过了一遍 560×420 的小窗口，发现输入区在折叠侧栏之后底边距窗口底部只剩 8px，但还能聚焦，暂不调整；周三开始做事件流的有序化，负责人把每一步工具调用的到达顺序记进轮次记录，冷启动时补齐未确认的尾部；周四联调发现失败和中断的轮次在聊天窗口里看不到操作按钮，原因是操作栏默认隐藏，需要 hover 或 focus 才出现，无障碍树里有「重试」；周五回归时又发现长消息在窄窗口里会把消息列撑宽，具体表现是长路径和长链接不换行，整个消息区出现横向滚动，相关日志在 ${longDiagnosticsPath}，对应的复盘文档链接是 https://www.example.com/watch?v=aB3xK9pQ2mZs&list=PLxK9mQ2vN8bT4cR7wY1zE5uI3oP6aS0d&index=42&t=1234s ，你先看一遍，有不清楚的地方再问我。`;
  const longAssistantReply = `整理好了。下面是按时间排列的复盘清单，最后一节是单独列出来的构建问题。

## 本周结论

整体来看，这一周的主线是把陪伴聊天窗口的信息层级收拢：保留两栏布局，左侧只放新建和搜索，桌宠舞台与聊天记录用文字 Tab 切换，普通对话只显示消息，真正出现工具操作之后工作过程才跟随所属轮次进入消息区。这条决定让主聊天工作区拿到了更多横向空间，也让“工作中”的状态有了稳定的落点；唯一仍然开放的是超长消息在窄窗口下的表现，它需要单独验收，不在本周结论里。

## 按时间排列的记录

- **周一 · 产品例会**：确认聊天窗口保留两栏布局，左侧显示舞台或聊天记录，消息区顶部显示角色名和「日常 / 工作」切换。
- **周二 · 小窗口走查**：在 560×420 下折叠侧栏后，输入区底边距窗口底部 8px，输入框可以聚焦；当前不改，继续观察。
- **周三 · 事件流有序化**：负责人把每一步工具调用的到达顺序记进轮次记录，冷启动时补齐未确认的尾部，避免迟到的调用覆盖已标注的步骤。
- **周四 · 失败与中断**：失败和中断的轮次在窗口内显示「本轮失败」或「本轮中断（切换桌宠）」，操作栏默认隐藏，hover 或 focus 才出现，无障碍树里保留「重试」。
- **周五 · 回归**：超长消息在窄窗口里会把消息列撑宽，长路径和长链接不换行，整个消息区出现横向滚动；记录见本节末尾的日志路径。

## 需要跟进的事项

1. 超长消息：长段落、宽代码块、宽表格和无空格长链接在三档窗口下都不能撑破消息列，代码块和表格在自身内部横向滚动。
2. 桌面阶段提示：聊天收起后桌宠处只显示由真实事件生成的少量阶段文字，不取模型自述，不显示路径、工具参数、终端输出或文件正文。
3. 快捷输入：多行文本在输入区内滚动，发送、关闭和恢复入口始终可操作。

> 维护者确认：只有“工作中”的布局依赖 0217 的有序事件流；信息层级、桌面反馈与快捷输入可以先行。

## 构建问题单独说明

周五回归时失败的命令和路径如下，长行只在代码块内部横向滚动，不影响消息列：

\`\`\`bash
cd "/Users/demo/Library/Application Support/z-pet/data/workspace/projects/companion-chat-window/acceptance/long-message" \\
  && ZPET_CHAT_DIAGNOSTICS=on npm run ops:chat-diagnostics -- --request 0218-long-message-acceptance-request-id-with-a-very-long-name --details --json > "/Users/demo/Library/Application Support/z-pet/data/diagnostics/chat/2026/12/19/long-message-acceptance.json"
\`\`\`

对应产物校验：\`sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08\`，复核链接 https://www.example.com/watch?v=aB3xK9pQ2mZs&list=PLxK9mQ2vN8bT4cR7wY1zE5uI3oP6aS0d&index=42&t=1234s 没有空格也没有连字符，用来检查气泡是否允许在任意位置断行。

| 时间 | 负责人 | 事项 | 结论 | 跟进 |
| --- | --- | --- | --- | --- |
| 周一 | 产品 | 聊天窗口信息层级 | 保留两栏布局，左侧只放新建和搜索 | 无 |
| 周二 | 设计 | 560×420 小窗口走查 | 输入区底边距 8px，可聚焦 | 继续观察 |
| 周三 | 桌面 | 事件流有序化 | 按到达顺序记录，冷启动补齐尾部 | 无 |
| 周四 | 桌面 | 失败与中断展示 | 操作栏 hover / focus 出现，保留「重试」 | 无 |
| 周五 | 桌面 | 超长消息回归 | 长路径与长链接不换行，出现横向滚动 | 本周单独验收 |

日志文件在 \`${longDiagnosticsPath}\`，排查命令是 \`npm run ops:chat-diagnostics -- --latest\`。还有其他需要的地方随时叫我。`;
  const longFollowupReply = `完整的命令再贴一次，直接复制就行：

\`\`\`bash
npm run ops:chat-diagnostics -- --request 0218-long-message-acceptance-request-id-with-a-very-long-name --details
\`\`\`

如果只看最近一次失败，用 \`npm run ops:chat-diagnostics -- --latest\`；需要机器可读结果时加 \`--json\`。`;
  const longMessages = [
    { id: 'long-request', sessionId: 'preview-conversation', role: 'user' as const, content: longUserMessage, includeInAiHistory: true, createdAt: new Date(turnTime - 180000).toISOString() },
    { id: 'long-reply', sessionId: 'preview-conversation', parentId: 'long-request', role: 'assistant' as const, content: longAssistantReply, includeInAiHistory: true, createdAt: new Date(turnTime - 120000).toISOString(), metadata: { status: 'completed' as const } },
    { id: 'long-followup', sessionId: 'preview-conversation', parentId: 'long-reply', role: 'user' as const, content: '第二段里那个构建失败的命令，再完整贴一次给我。', includeInAiHistory: true, createdAt: new Date(turnTime - 60000).toISOString() },
    { id: 'long-followup-reply', sessionId: 'preview-conversation', parentId: 'long-followup', role: 'assistant' as const, content: longFollowupReply, includeInAiHistory: true, createdAt: new Date(turnTime).toISOString(), metadata: { status: 'completed' as const } },
  ];
  const statusHistory = Array.from({ length: 5 }, (_, index) => [
    { id: `status-history-${index}-q`, sessionId: 'preview-conversation', parentId: index ? `status-history-${index - 1}-a` : undefined, role: 'user' as const, content: `早期问题 ${index + 1}：这段历史用于检查阅读位置。`, includeInAiHistory: true, createdAt: new Date(turnTime - (6 - index) * 60000).toISOString() },
    { id: `status-history-${index}-a`, sessionId: 'preview-conversation', parentId: `status-history-${index}-q`, role: 'assistant' as const, content: `早期回复 ${index + 1}：没有裁剪标记的轮次不显示上下文提示。`, includeInAiHistory: true, createdAt: new Date(turnTime - (6 - index) * 60000 + 20000).toISOString() },
  ]).flat();
  const statusNoticeMessages = [
    ...statusHistory,
    { id: 'status-request', sessionId: 'preview-conversation', parentId: 'status-history-4-a', role: 'user' as const, content: '把这一周的记录整理成一份清单，方便我明天复盘。', includeInAiHistory: true, createdAt: new Date(turnTime).toISOString(), metadata: { contextBudget: 'summarized' as const } },
    { id: 'status-reply', sessionId: 'preview-conversation', parentId: 'status-request', role: 'assistant' as const, content: '整理好了：清单已经放在你的空间里，分记录、命令和问题排查三类。', includeInAiHistory: true, createdAt: new Date(turnTime + 20000).toISOString() },
  ];
  const client: AssistantClient = {
    snapshot: async () => {
      // Observe a running task first, as the production chat does during a turn.
      if (++reads > 2 && executionScenario && scenario !== 'running' && state.tasks[0].status === 'running') {
        state.tasks[0].status = scenario === 'failed' ? 'failed' : 'completed';
        state.tasks[0].finishedAt = turnTime + 18000;
      }
      return structuredClone(state);
    },
    ...(statusNoticeScenario ? { capability: async () => ({ available: false, reason: 'pi-node-missing' }) } : {}),
    stopTask: async (_suiteId, taskId) => {
      if (multiSessionScenario && taskId === 'preview-task-running' && !stopFailedOnce) {
        stopFailedOnce = true;
        throw new Error('request-stop-timeout');
      }
      const target = state.tasks.find((task) => task.id === taskId) ?? state.tasks[0];
      if (target) {
        target.status = 'cancelled';
      }
    },
    openWorkspace: unavailable, openResult: unavailable, revealResult: unavailable,
    chooseResource: async () => '/开发预览/待整理记录.md',
  };
  if (scenario === 'companion' || scenario === 'work' || scenario === 'companion-failed') {
    state.tasks = [];
    mountDualChatPreview(root, suiteId, scenario, client, companionStageSnapshot);
    return;
  }
  mountPetChatApp(root, {
    assistantClient: client,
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
            { id: 'multi-reply', sessionId: 'preview-conversation', parentId: 'multi-req', role: 'assistant', content: '好的，后台任务不会被打断，你可以随时切到别的对话。', includeInAiHistory: true, createdAt: '2026-12-03T07:30:10Z', metadata: { status: 'completed' } },
          ],
        },
        {
          id: 'preview-question-session', suiteId, title: '用导入的 Skill 打包风铃镇的角色制作工程', titleSource: 'user-renamed',
          createdAt: '2026-12-03T07:25:00Z', updatedAt: '2026-12-03T07:34:00Z', currentMessageId: 'question-reply',
          messages: [
            { id: 'question-req', sessionId: 'preview-question-session', role: 'user', content: '用我导入的 Skill 把桌宠组装成可导入的包。', includeInAiHistory: true, createdAt: '2026-12-03T07:25:00Z' },
            { id: 'question-reply', sessionId: 'preview-question-session', parentId: 'question-req', role: 'assistant', content: '要运行你导入的组包 Skill 里的 scripts/assemble.py 吗？它会读取当前工程的素材，并把桌宠包写到 exports 目录。', includeInAiHistory: true, createdAt: '2026-12-03T07:25:01Z' },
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
        id: 'preview-conversation', suiteId, title: longMessageScenario ? '本周复盘清单（超长消息验收）' : '看看我的笔记库', titleSource: 'user-renamed', createdAt: '2026-09-18T07:30:00Z', updatedAt: '2026-09-18T07:30:00Z', currentMessageId: longMessageScenario ? 'long-followup-reply' : hostedScenario ? 'preview-hosted-reply' : dialogueScenario ? 'preview-question' : statusNoticeScenario ? 'status-reply' : scenario === 'history' ? 'history-reply' : executionScenario && scenario !== 'running' ? 'preview-reply' : 'preview-request',
        messages: longMessageScenario ? longMessages : hostedScenario ? hostedMessages : statusNoticeScenario ? statusNoticeMessages : [
          { id: 'preview-request', sessionId: 'preview-conversation', role: 'user', content: dialogueScenario ? '用参考图做一只风铃镇的星灯桌宠。' : '帮我看看 Obsidian 笔记库，里面都有什么？', includeInAiHistory: true, createdAt: '2026-09-18T07:30:00Z' },
          ...(dialogueScenario ? [{
            id: 'preview-question', sessionId: 'preview-conversation', parentId: 'preview-request', role: 'assistant' as const,
            content: '需要用 Grsai 生成星灯立绘。我会把当前连接的凭据和参考图「星灯参考.png」发送到 https://grsai.dakka.com.cn，最多提交两次，每张图最多重试一次。这个范围可以吗？',
            includeInAiHistory: true, createdAt: '2026-09-18T07:30:10Z',
          }] : []),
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
    ...(hostedChat ? {
      hostedChat,
      captureResponderContext: () => ({ suiteId, prepareHosted: noTurn }),
    } : {}),
    respond: async function* (input) {
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '这是助理界面的开发预览，没有执行文件操作或模型请求。' };
      yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    },
  });
}

function mountDualChatPreview(
  root: HTMLElement, suiteId: string, scenario: string, assistantClient: AssistantClient,
  companionStageSnapshot?: PetChatCompanionStageSnapshot,
) {
  const url = new URL(window.location.href);
  const aiSettingsStore = createMemoryAiSettingsStore({
    configurations: [{
      id: 'preview', serviceName: '本机预览', providerId: 'openai-compatible', baseURL: 'http://127.0.0.1:12345/v1',
      apiFormat: 'openai-chat-completions', modelId: 'preview-model', models: [{ id: 'preview-model', enabled: true, source: 'manual' }],
    }],
  });
  const modelSelection = { configurationId: aiSettingsStore.getConfigurations()[0].id, modelId: 'preview-model' };
  const sessions: ConversationSession[] = [];
  const turns: HostedTurn[] = [];
  // 独立对话：没有 companionDay，在侧栏里按更新时间排在主聊天之后。
  const addIndependent = (id: string, title: string, createdAt: string, message: string, reply: string) => {
    const attemptId = `${id}-reply`;
    const messageId = `${id}-question`;
    sessions.push({
      id, suiteId, modelSelection, title, titleSource: 'user-renamed', createdAt, updatedAt: createdAt, currentMessageId: attemptId,
      messages: [
        { id: messageId, sessionId: id, role: 'user', content: message, includeInAiHistory: true, createdAt },
        { id: attemptId, sessionId: id, parentId: messageId, role: 'assistant', content: reply, includeInAiHistory: true, createdAt },
      ],
    });
    turns.push({
      target: { suiteId, conversationId: id, attemptId }, submissionId: messageId, messageId, message, reply,
      state: 'succeeded', createdAt, projectionPending: false, completedAtMs: Date.parse(createdAt),
    });
  };
  // ZP-2026-0225：每只桌宠只有一条主聊天，按套组绑定并跨日延续。companionDay 只是「主聊天」
  // 的标记（值为主聊天首次打开的本地日期），不是日期筛选；三天的消息都在同一会话里，
  // 每条轮次记录也带同一标记，时间线按消息本地日期插入日期分隔。
  const addMainChat = () => {
    const firstOpenedDay = '2026-12-23';
    const exchanges = [
      { id: 'main-d1', createdAt: '2026-12-23T07:30:00Z', question: '下周想去杭州走两天，住在哪里比较方便？', reply: '可以住在龙翔桥附近，去西湖和北山街都是步行距离，晚上也方便回来。' },
      { id: 'main-d2', createdAt: '2026-12-24T12:10:00Z', question: '明天去杭州，想走一条轻松的路线。', reply: '从北山街慢慢往西走，到曲院风荷找个位置歇一歇。下午还有精力的话，可以去植物园。' },
      { id: 'main-d3', createdAt: '2026-12-25T01:20:00Z', question: '昨天那条路线，午饭在哪里吃？', reply: '走到曲院风荷正好是中午。可以去旁边的青芝坞吃饭，下午再顺路去植物园。' },
    ];
    sessions.push({
      id: 'main', suiteId, companionDay: firstOpenedDay, modelSelection, title: '主聊天', titleSource: 'user-renamed',
      createdAt: exchanges[0].createdAt, updatedAt: exchanges[exchanges.length - 1].createdAt, currentMessageId: 'main-d3-a',
      messages: exchanges.flatMap(({ id, createdAt, question, reply }) => [
        { id: `${id}-q`, sessionId: 'main', role: 'user' as const, content: question, includeInAiHistory: true, createdAt },
        { id: `${id}-a`, sessionId: 'main', parentId: `${id}-q`, role: 'assistant' as const, content: reply, includeInAiHistory: true, createdAt },
      ]),
    });
    for (const { id, createdAt, question, reply } of exchanges) {
      turns.push({
        target: { suiteId, conversationId: 'main', attemptId: `${id}-a` }, companionDay: firstOpenedDay,
        submissionId: `${id}-q`, messageId: `${id}-q`, message: question, reply,
        contextCompaction: id === 'main-d3' && url.searchParams.has('summarized') ? true : null,
        state: 'succeeded', createdAt, projectionPending: false, completedAtMs: Date.parse(createdAt),
      });
    }
  };
  const empty = url.searchParams.has('empty');
  if (!empty) {
    addMainChat();
    addIndependent('work', '整理照片', '2026-12-25T09:10:00Z', '帮我按日期整理杭州的旅行照片。', '已经分好日期，接下来可以一起挑出要冲印的几张。');
    addIndependent('notes', '整理本周笔记', '2026-12-24T12:40:00Z', '把这周的笔记按主题整理一下。', '已经分成工作记录、技术笔记和生活灵感三类，先从哪一类开始？');
  }
  const store = createMemoryConversationStore({ activeSessionId: empty ? undefined : 'main', sessions });
  let target: CompanionTarget = {
    suiteId, companionDay: '2026-12-23', conversationId: 'main', exists: !empty, activeTarget: null, modelVersion: 1,
    modelSelection: url.searchParams.has('invalidModel') ? { ...modelSelection, configurationId: 'removed' } : modelSelection,
  };
  let failOnce = scenario === 'companion-failed';
  const noTurn = async (): Promise<never> => { throw new Error('Development UI preview does not start turns.'); };
  const snapshot = { suiteId, turns, revision: 1, forkCreationEnabled: true };
  mountPetChatApp(root, {
    companionIdentity: { suiteId, avatarSrc: petAvatar, name: url.searchParams.has('longName') ? '风铃镇灯塔旁守护每一盏灯的猫娘小Z' : '小Z' },
    companionStageSnapshot, assistantClient, aiSettingsStore, conversationStore: store,
    // ZP-2026-0225：不再有日常 / 工作切换。默认打开主聊天；`work` 场景定位到一条独立对话。
    ...(scenario === 'work' && !empty ? { initialFocusTarget: { suiteId, sessionId: 'work' } } : {}),
    hostedChat: {
      resolveCompanion: async () => {
        if (failOnce) { failOnce = false; throw new Error('fixture load failed'); }
        return target;
      },
      setCompanionModel: async (_suiteId, selection) => (target = { ...target, modelSelection: selection, modelVersion: target.modelVersion + 1 }),
      list: async (_suiteId, sessionId) => ({ ...snapshot, turns: turns.filter((turn) => turn.target.conversationId === sessionId) }),
      subscribe: (_suiteId, receive) => { receive(snapshot); return () => {}; },
      submit: noTurn, fork: noTurn, stop: noTurn, delete: noTurn,
    },
    captureResponderContext: () => ({ suiteId, prepareHosted: noTurn }),
  });
}
