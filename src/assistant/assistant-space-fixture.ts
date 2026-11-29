import type { AssistantSnapshot } from './assistant-client';
import type { AssistantSpaceAppOptions } from './assistant-space-app';

/** Explicit development previews use isolated data and never access disk or models. */
export function createAssistantSpaceFixtureClient(suiteId: string, scenario: string): NonNullable<AssistantSpaceAppOptions['client']> {
  let failRead = scenario === 'error';
  const dedicatedRoot = '/开发预览/小 Z 的空间';
  const sharedRoot = '/开发预览/共享工作区';
  const files = (root: string, names: string[]): AssistantSnapshot['files'] => names.map((name, i) => ({
    path: `${root}/${name}`, name, bytes: 2048 + i * 240, modifiedAt: Date.now() - i * 3600000,
  }));
  const dedicatedFiles = () => scenario === 'empty' ? [] : files(dedicatedRoot, [
    '周末出行清单.md', '旅行/行程想法.txt', '一份较长的工作记录与待处理事项汇总-3.md',
  ]);
  // 共享工作区是所有桌宠共用的位置：预览用另一组文件，便于核对切换前后的标题、路径与列表。
  const sharedFiles = () => files(sharedRoot, ['项目/鲸鱼娘-v1.5.0.zpet', '项目/README.md']);
  const snapshot: AssistantSnapshot = {
    suiteId, workspaceBinding: 'dedicated', workspacePath: dedicatedRoot, permission: 'approval', tasks: [],
    files: dedicatedFiles(),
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
        { ...base, id: 'command', tool: 'bash', path: dedicatedRoot, command: 'echo 验证完成', exitCode: 0 },
        { ...base, id: 'stopped', tool: 'app_list_capabilities', ok: false, code: 'started' },
      ],
    }];
  }
  const unavailable = async () => { throw new Error('Development preview does not open files.'); };
  return {
    snapshot: async () => { if (failRead) { failRead = false; throw new Error('Preview unavailable'); } return structuredClone(snapshot); },
    setWorkspaceBinding: async (_suite, binding) => {
      // 与原生一致：切换只影响后续新任务，不搬运文件。
      snapshot.workspaceBinding = binding;
      snapshot.workspacePath = binding === 'shared' ? sharedRoot : dedicatedRoot;
      snapshot.files = binding === 'shared' ? sharedFiles() : dedicatedFiles();
      return structuredClone(snapshot);
    },
    openWorkspace: unavailable, openResult: unavailable, revealResult: unavailable,
  };
}
