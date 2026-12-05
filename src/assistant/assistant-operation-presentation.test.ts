import { describe, expect, it } from 'vitest';
import { ASSISTANT_TOOL_LABELS, assistantOperationFailureMessage, assistantOperationResultPath, isAssistantOperationFailure, type AssistantOperation, type AssistantTaskStatus } from './assistant-client';
import { presentAssistantOperation } from './assistant-operation-presentation';

function operation(patch: Partial<AssistantOperation> = {}): AssistantOperation {
  return { id: 'op', tool: 'skills_list', path: '', code: 'ok', ok: true, at: 1, bytes: null, backupPath: null, ...patch };
}

describe('shared operation presentation', () => {
  it.each([...Object.keys(ASSISTANT_TOOL_LABELS), 'future_tool'])('keeps legacy %s without evidence a static status row', (tool) => {
    const view = presentAssistantOperation(operation({ tool }), 'completed');
    expect(view).toMatchObject({ target: '', details: [], notice: undefined, command: undefined, outputPath: undefined, state: 'completed' });
  });

  it.each([...Object.keys(ASSISTANT_TOOL_LABELS), 'future_tool'])('gives failed %s a readable fallback without raw error responses', (tool) => {
    const view = presentAssistantOperation(operation({ tool, ok: false, code: 'provider said: token=secret <html>raw</html>' }), 'failed');
    expect(view.state).toBe('failed');
    expect(view.notice).toBeTruthy();
    expect(JSON.stringify(view)).not.toMatch(/secret|<html>|provider said/);
    expect(view.details).toEqual([]);
  });

  it.each([
    ['bash', 'private-app-data', '受保护的本机数据'],
    ['read', 'not-found', '未找到目标文件或目录'],
    ['skills_load', 'skill-not-found', '未找到该 Skill'],
    ['skills_read_reference', 'reference-changed', '参考资料已变化'],
    ['bash', 'command-timeout', '命令执行超时'],
    ['bash', 'user-read-only', '只读任务'],
    ['suite_activate', 'suite-not-found', '未找到该桌宠套组'],
    ['pet_hatch_status', 'hatch-task-not-found', '未找到该生成任务'],
    ['web_search', 'search-timeout', '搜索超时'],
  ])('explains known %s failure %s', (tool, code, expected) => {
    expect(presentAssistantOperation(operation({ tool, code, ok: false }), 'failed').notice).toContain(expected);
  });

  it.each<AssistantTaskStatus>(['running', 'waiting-approval', 'waiting-host'])('shows started operations as running during %s', (status) => {
    const op = operation({ ok: false, code: 'started' });
    expect(presentAssistantOperation(op, status)).toMatchObject({ state: 'running', statusLabel: '执行中', notice: undefined, details: [] });
    expect(assistantOperationFailureMessage(op)).toBeUndefined();
  });

  it.each<AssistantTaskStatus>(['completed', 'failed', 'cancelled', 'interrupted'])('marks unfinished operations stopped after %s', (status) => {
    expect(presentAssistantOperation(operation({ ok: false, code: 'started' }), status)).toMatchObject({ state: 'stopped', statusLabel: '已停止', notice: undefined });
  });

  it.each(['skills_load', 'bash', 'web_search', 'suite_package_install'])('does not report cancelled %s as failed', (tool) => {
    const op = operation({ tool, ok: false, code: 'cancelled' });
    expect(presentAssistantOperation(op, 'running')).toMatchObject({ state: 'stopped', notice: undefined });
    expect(assistantOperationFailureMessage(op)).toBeUndefined();
  });

  it.each(['cancelled', 'user-declined', 'started', '  user-declined  '])('excludes %s from failure counts and explanations', (code) => {
    const op = operation({ tool: 'suite_package_select', ok: false, code });
    expect(isAssistantOperationFailure(op)).toBe(false);
    expect(assistantOperationFailureMessage(op)).toBeUndefined();
    expect(presentAssistantOperation(op, 'completed')).toMatchObject({ state: 'stopped', statusLabel: '已停止', notice: undefined });
    expect(isAssistantOperationFailure(operation({ ok: false, code: 'io-error' }))).toBe(true);
  });

  it('removes whitespace-only facts without placeholders or file actions', () => {
    const op = operation({ tool: 'bash', path: '  ', command: '  ', outputPath: ' ', backupPath: ' ', skillId: ' ', referencePath: ' ', summary: { target: ' ', sourceKind: ' ', status: ' ' } });
    expect(presentAssistantOperation(op, 'completed')).toMatchObject({ target: '', details: [], command: undefined, outputPath: undefined, backupPath: undefined });
    expect(assistantOperationResultPath(op)).toBeUndefined();
    expect(assistantOperationResultPath(operation({ tool: 'write', path: ' ' }))).toBeUndefined();
  });

  it('preserves significant spaces in filesystem paths and actionable result paths', () => {
    const path = '/space/notes.md ';
    const outputPath = '/space/output.log ';
    const backupPath = '/space/backup.md ';
    const file = operation({ tool: 'write', path, backupPath });
    expect(assistantOperationResultPath(file)).toBe(path);
    expect(presentAssistantOperation(file, 'completed')).toMatchObject({ target: 'notes.md ', details: [path], backupPath });
    const command = operation({ tool: 'bash', path: '/work/cwd ', outputPath });
    expect(assistantOperationResultPath(command)).toBe(outputPath);
    expect(presentAssistantOperation(command, 'completed')).toMatchObject({ details: ['工作目录：/work/cwd '], outputPath });
    expect(presentAssistantOperation(operation({ tool: 'skills_read_reference', referencePath: 'references/notes.md ', skillId: 'builtin/hatch' }), 'completed')).toMatchObject({ target: 'notes.md ', details: ['Skill：builtin/hatch', '参考资料：references/notes.md '] });
  });

  it('shows Skill facts without body or fingerprint', () => {
    const op = { ...operation({ tool: 'skills_load', skillId: 'builtin/hatch', bytes: 2048, fingerprint: 'internal-fingerprint', hash: 'internal-hash', summary: { target: '桌宠生成', sourceKind: 'builtin', truncated: true } }), body: 'PRIVATE BODY', result: { body: 'PRIVATE RESPONSE' } };
    const view = presentAssistantOperation(op, 'completed');
    expect(view.target).toBe('桌宠生成');
    expect(view.details).toEqual(['Skill：builtin/hatch', '来源：应用内置', '读取：2.0 KB', '内容已截断，仅返回部分内容。']);
    expect(JSON.stringify(view)).not.toMatch(/PRIVATE|internal-/);
  });

  it('keeps old Skill reference identity and paths readable once', () => {
    const view = presentAssistantOperation(operation({ tool: 'skills_read_reference', path: 'references/setup.md', referencePath: 'references/setup.md', skillId: 'import/hatch', bytes: 0 }), 'completed');
    expect(view.target).toBe('setup.md');
    expect(view.details).toEqual(['references/setup.md', 'Skill：import/hatch', '读取：0 B']);
  });

  it.each([
    { path: 'references/setup.md', referencePath: 'references/setup.md' },
    { path: 'references/setup.md' },
    { path: '', referencePath: 'references/setup.md' },
  ])('prioritizes the reference filename over the native Skill target summary: %j', (paths) => {
    const view = presentAssistantOperation(operation({ tool: 'skills_read_reference', ...paths, skillId: 'builtin/hatch', summary: { target: 'builtin/hatch' } }), 'completed');
    expect(view.target).toBe('setup.md');
    expect(view.details).toContain('Skill：builtin/hatch');
    expect(view.details.some(detail => detail.includes('references/setup.md'))).toBe(true);
  });

  it('retains exact command text, zero exit code, output and backup evidence', () => {
    const command = ['  echo <safe>', 'exit 0', ''].join(String.fromCharCode(10));
    const view = presentAssistantOperation(operation({ tool: 'bash', path: '/work', command, exitCode: 0, outputPath: '/work/out.log', backupPath: '/work/bak' }), 'completed');
    expect(view).toMatchObject({ target: 'echo <safe>', command, exitCode: 0, outputPath: '/work/out.log', backupPath: '/work/bak', details: ['工作目录：/work'] });
    expect(assistantOperationResultPath(operation({ tool: 'bash', path: '/work' }))).toBeUndefined();
  });

  it('keeps full queries accessible and hides the provider endpoint', () => {
    const query = '查找包含中文及符号 < > & 的完整查询'.repeat(20);
    const view = presentAssistantOperation(operation({ tool: 'web_search', query, path: 'https://provider.invalid/private-endpoint' }), 'completed');
    expect(view.target).toBe(query);
    expect(view.details).toEqual(['查询：' + query]);
    expect(JSON.stringify(view)).not.toContain('provider.invalid');
  });

  it('does not duplicate a filename that is already the entire target', () => {
    expect(presentAssistantOperation(operation({ tool: 'read', path: 'notes.md' }), 'completed').details).toEqual([]);
    const path = ['C:', 'notes', 'notes.md'].join(String.fromCharCode(92));
    expect(presentAssistantOperation(operation({ tool: 'read', path }), 'completed')).toMatchObject({ target: 'notes.md', details: [path] });
  });

  it.each([
    ['skills_list', '个 Skill'], ['suite_list', '个套组'], ['ai_connection_list', '个 AI 连接'],
    ['inbox_status', '条收件记录'], ['app_list_capabilities', '项能力'], ['app_explain_workflow', '个步骤'],
  ])('labels actual returned counts for %s', (tool, unit) => {
    expect(presentAssistantOperation(operation({ tool, summary: { itemCount: 0 } }), 'completed').details).toEqual(['返回 0 ' + unit]);
  });

  it('shows generation and package summaries using named facts', () => {
    expect(presentAssistantOperation(operation({ tool: 'pet_hatch_status', summary: { target: '小 Z', status: 'completed', assetCount: 12, routeCount: 3 } }), 'completed')).toMatchObject({ target: '小 Z', details: ['素材：12 项', '互动路由：3 项', '生成任务状态：已完成'] });
    expect(presentAssistantOperation(operation({ summary: { externalDiscovery: false } }), 'completed').details).toEqual(['外部 Skill 源：已停用']);
    expect(presentAssistantOperation(operation({ tool: 'pet_hatch_status', summary: { status: 'needs-review' } }), 'completed').details).toEqual(['生成任务状态：待审阅']);
  });

  it('rejects invalid numeric summaries and unknown descriptive enums', () => {
    const view = presentAssistantOperation(operation({ bytes: -1, exitCode: NaN, summary: { itemCount: -1, assetCount: Infinity, routeCount: 1.5, sourceKind: '<raw>', status: 'response=private' } }), 'completed');
    expect(view.details).toEqual([]);
    expect(view.exitCode).toBeUndefined();
  });

  it('treats prototype property names as unknown tool and result codes', () => {
    const view = presentAssistantOperation(operation({ tool: 'constructor', code: '__proto__', ok: false, summary: { sourceKind: 'constructor', status: 'toString' } }), 'failed');
    expect(view).toMatchObject({ label: '工具操作', notice: '操作未完成，未记录可读的失败原因。', details: [] });
  });
});


describe('private memory operation presentation', () => {
  it('shows only operation, revision and capacity facts', () => {
    expect(presentAssistantOperation(operation({ tool: 'memory', summary: { memoryOperation: 'patch', memoryRevision: 4, itemCount: 18 } }), 'completed')).toMatchObject({
      label: '更正记忆', target: '', details: ['容量：18 / 4000', '记忆版本：4'], state: 'completed',
    });
  });
  it('explains read-only rejection and unique-target conflicts', () => {
    expect(assistantOperationFailureMessage(operation({ tool: 'memory', ok: false, code: 'user-read-only' }))).toContain('不能修改');
    expect(assistantOperationFailureMessage(operation({ tool: 'memory', ok: false, code: 'memory-ambiguous-target' }))).toContain('唯一匹配');
  });
});
