import type { AssistantSnapshot } from './assistant-client';
import type { AssistantSpaceAppOptions } from './assistant-space-app';

/** Explicit development previews use isolated data and never access disk or models. */
export function createAssistantSpaceFixtureClient(suiteId: string, scenario: string): NonNullable<AssistantSpaceAppOptions['client']> {
  let failRead = scenario === 'error';
  const root = '/开发预览/小 Z 的空间';
  const snapshot: AssistantSnapshot = {
    suiteId, workspacePath: root, permission: 'approval', tasks: [],
    files: scenario === 'empty' ? [] : Array.from({ length: scenario === 'long' ? 30 : 3 }, (_, i) => ({
      path: `${root}/${i === 1 ? '旅行/' : ''}${i === 0 ? '周末出行清单.md' : i === 1 ? '行程想法.txt' : `一份较长的工作记录与待处理事项汇总-${i + 1}.md`}`,
      name: i === 0 ? '周末出行清单.md' : i === 1 ? '行程想法.txt' : `一份较长的工作记录与待处理事项汇总-${i + 1}.md`,
      bytes: 2048 + i * 240, modifiedAt: Date.now() - i * 3600000,
    })),
  };
  if (scenario === 'operation-details') {
    const base = { path: '', code: 'ok', ok: true, at: 1, bytes: null, backupPath: null };
    snapshot.tasks = [{
      id: 'operation-preview', suiteId, title: '检查操作记录', status: 'completed', startedAt: 1, finishedAt: 10000, approval: null,
      operations: [
        { ...base, id: 'legacy', tool: 'skills_list' },
        { ...base, id: 'list', tool: 'skills_list', summary: { itemCount: 2, externalDiscovery: false } },
        { ...base, id: 'load', tool: 'skills_load', skillId: 'builtin/guide', bytes: 1500, summary: { target: '桌宠指南', sourceKind: 'builtin' } },
        { ...base, id: 'failed', tool: 'skills_load', skillId: 'builtin/missing', ok: false, code: 'skill-not-found' },
        { ...base, id: 'command', tool: 'bash', path: root, command: 'echo 验证完成', exitCode: 0 },
        { ...base, id: 'stopped', tool: 'app_list_capabilities', ok: false, code: 'started' },
      ],
    }];
  }
  const unavailable = async () => { throw new Error('Development preview does not open files.'); };
  return {
    snapshot: async () => { if (failRead) { failRead = false; throw new Error('Preview unavailable'); } return structuredClone(snapshot); },
    openWorkspace: unavailable, openResult: unavailable, revealResult: unavailable,
  };
}
