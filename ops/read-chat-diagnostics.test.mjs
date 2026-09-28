import { afterEach, describe, expect, test } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { defaultDiagnosticsDir, formatReport, parseArgs, READ_LIMITS, readChatDiagnostics } from './read-chat-diagnostics.mjs';

const run = promisify(execFile);
const temporary = [];
async function fixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zpet-diagnostics-read-'));
  temporary.push(dir);
  await fs.mkdir(path.join(dir, 'run-1000-1'));
  return dir;
}

function event(requestId, sequence, stage, data = {}, extra = {}) {
  return {
    schemaVersion: 1, runId: 'run-1000-1', requestId, traceId: 'trace-1', sessionId: 'session-1',
    messageId: 'message-1', suiteId: 'suite-1', providerId: 'openai', modelId: 'test-model',
    createdAt: `2026-09-18T01:00:${String(sequence).padStart(2, '0')}Z`, sequence, stage, elapsedMs: sequence * 100,
    data, ...extra,
  };
}

async function journal(dir, name, events, tail = '') {
  const file = path.join(dir, 'run-1000-1', `request-${name}.jsonl`);
  await fs.writeFile(file, `${events.map((item) => typeof item === 'string' ? item : JSON.stringify(item)).join('\n')}\n${tail}`);
  return file;
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('read-only development chat diagnostics', () => {
  test('discovers the same platform app data directories as chat storage', () => {
    expect(defaultDiagnosticsDir('darwin', '/home/test', {})).toBe('/home/test/Library/Application Support/com.qzq.zpet/diagnostics/chat');
    expect(defaultDiagnosticsDir('linux', '/home/test', { XDG_DATA_HOME: '/data' })).toBe('/data/com.qzq.zpet/diagnostics/chat');
    expect(defaultDiagnosticsDir('linux', '/home/test', {})).toBe('/home/test/.local/share/com.qzq.zpet/diagnostics/chat');
    expect(defaultDiagnosticsDir('win32', 'C:\\Users\\test', { LOCALAPPDATA: 'D:\\Local AppData' })).toBe('D:\\Local AppData\\com.qzq.zpet\\diagnostics\\chat');
    expect(defaultDiagnosticsDir('win32', 'C:\\Users\\test', {})).toBe('C:\\Users\\test\\AppData\\Local\\com.qzq.zpet\\diagnostics\\chat');
    expect(() => parseArgs(['--latest', '--request', 'chat-1'])).toThrow('either');
    expect(() => parseArgs(['--request', '--details'])).toThrow('requires a value');
    expect(() => parseArgs(['--apply'])).toThrow('Unknown option');
  });

  test('lists bounded metadata, chooses the latest failed attempt and only reveals bodies with details', async () => {
    const dir = await fixture();
    const first = await journal(dir, 'a', [
      event('chat-1', 1, 'request-start'),
      event('chat-1', 2, 'request-body', { messages: [{ content: 'private prompt' }], privateUnknown: 'do not leak' }),
      event('chat-1', 3, 'request-end', { outcome: 'failed', causeCode: 'invalid-task-owner', failureStage: 'request-build', rawError: 'private error' }),
    ]);
    const latest = await journal(dir, 'b', [
      event('chat-2', 1, 'request-start', {}, { createdAt: '2026-09-18T02:00:00Z' }),
      event('chat-2', 2, 'response-body', { response: 'private response' }, { createdAt: '2026-09-18T02:00:01Z' }),
      event('chat-2', 3, 'request-end', { outcome: 'failed', causeCode: 'rate-limited', statusCode: 429 }, { createdAt: '2026-09-18T02:00:02Z' }),
    ]);
    await journal(dir, 'c', [
      event('chat-3', 1, 'request-start', {}, { createdAt: '2026-09-18T03:00:00Z' }),
      event('chat-3', 2, 'request-end', { outcome: 'completed' }, { createdAt: '2026-09-18T03:00:01Z' }),
    ]);
    const before = await fs.stat(first);
    const listed = await readChatDiagnostics({ dir });
    expect(listed.requests).toHaveLength(3);
    expect(listed.requests[0]).not.toHaveProperty('events');
    expect(JSON.stringify(listed)).not.toMatch(/private prompt|private response|private error|do not leak/);
    const selected = await readChatDiagnostics({ dir, latest: true });
    expect(selected.requests).toHaveLength(1);
    expect(selected.requests[0]).toMatchObject({ path: latest, requestId: 'chat-2', outcome: 'failed', statusCode: 429, eventCount: 3 });
    expect(selected.requests[0].events).toHaveLength(3);
    expect(JSON.stringify(selected)).not.toContain('private response');
    expect(selected.coverage.complete).toBe(true);
    const detailed = await readChatDiagnostics({ dir, request: 'chat-1', details: true });
    expect(detailed.requests).toHaveLength(1);
    expect(detailed.requests[0].events[1].data.messages[0].content).toBe('private prompt');
    expect(formatReport(detailed)).toContain('Private detailed data included');
    expect(formatReport(selected)).toContain('Bodies are hidden');
    const after = await fs.stat(first);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.size).toBe(before.size);
  });

  test('keeps request retries distinct and filters the exact session', async () => {
    const dir = await fixture();
    await journal(dir, 'a', [event('chat-one', 1, 'request-start'), event('chat-one', 2, 'request-end', { outcome: 'failed' })]);
    await journal(dir, 'b', [event('chat-two', 1, 'request-start'), event('chat-two', 2, 'request-end', { outcome: 'completed' })]);
    await journal(dir, 'c', [event('chat-other', 1, 'request-start', {}, { sessionId: 'session-2' }), event('chat-other', 2, 'request-end', { outcome: 'failed' }, { sessionId: 'session-2' })]);
    expect((await readChatDiagnostics({ dir, session: 'session-1' })).requests.map((item) => item.requestId).sort()).toEqual(['chat-one', 'chat-two']);
    const noFailure = await readChatDiagnostics({ dir, request: 'chat-two' });
    expect(noFailure.requests[0].outcome).toBe('completed');
    expect((await readChatDiagnostics({ dir, session: 'missing', latest: true })).message).toContain('No failed request');
  });

  test('summarizes selected backend and fixed fallback reasons without revealing provider data', async () => {
    const dir = await fixture();
    await journal(dir, 'legacy', [
      event('chat-legacy', 1, 'request-start'),
      event('chat-legacy', 2, 'backend-selected', { backend: 'native-http', fallbackReason: 'model-reasoning-suffix', body: 'private provider body' }),
      event('chat-legacy', 3, 'request-end', { outcome: 'failed' }),
    ]);
    await journal(dir, 'genai', [
      event('chat-genai', 1, 'request-start'),
      event('chat-genai', 2, 'backend-selected', { backend: 'genai' }),
      event('chat-genai', 3, 'request-end', { outcome: 'completed' }),
    ]);
    await journal(dir, 'old-legacy', [
      event('chat-old-legacy', 1, 'request-start'),
      event('chat-old-legacy', 2, 'backend-selected', { backend: 'native-http' }),
      event('chat-old-legacy', 3, 'request-end', { outcome: 'completed' }),
    ]);
    await journal(dir, 'early-failure', [
      event('chat-early-failure', 1, 'request-start'),
      event('chat-early-failure', 2, 'request-end', { outcome: 'failed' }),
    ]);
    const listed = await readChatDiagnostics({ dir });
    expect(listed.summary).toEqual({
      requestCount: 4,
      backendCounts: { 'native-http': 2, genai: 1, unrecorded: 1 },
      fallbackReasonCounts: { 'model-reasoning-suffix': 1, unrecorded: 1 },
    });
    expect(listed.requests.find((request) => request.requestId === 'chat-legacy')).toMatchObject({ backend: 'native-http', fallbackReason: 'model-reasoning-suffix' });
    expect(listed.requests.every((request) => !request.events)).toBe(true);
    expect(formatReport(listed)).toContain('Backend: native-http | Fallback reason: model-reasoning-suffix');
    expect(formatReport(listed)).toContain('Backends in displayed requests:');
    expect(formatReport(listed)).not.toContain('private provider body');
    const selected = await readChatDiagnostics({ dir, request: 'chat-legacy' });
    expect(selected.summary).toEqual({ requestCount: 1, backendCounts: { 'native-http': 1 }, fallbackReasonCounts: { 'model-reasoning-suffix': 1 } });
    expect(selected.requests[0].events[1].facts).toEqual({ backend: 'native-http', fallbackReason: 'model-reasoning-suffix' });
    expect(JSON.stringify(selected)).not.toContain('private provider body');
  });

  test('accepts only known native HTTP fallback reasons on backend selection events', async () => {
    const dir = await fixture();
    const reasons = ['pet-action-tools', 'model-namespace', 'opencode-go-minimax', 'model-reasoning-suffix', 'format-unsupported', 'missing-base-url'];
    const selections = [
      ...reasons.map((fallbackReason) => ({ stage: 'backend-selected', data: { backend: 'native-http', fallbackReason }, expected: { backend: 'native-http', fallbackReason } })),
      ...['private-provider-error', '__proto__', 'MODEL-NAMESPACE', true, { body: 'private fallback body' }].map((fallbackReason) => ({ stage: 'backend-selected', data: { backend: 'native-http', fallbackReason }, expected: { backend: 'native-http' } })),
      { stage: 'backend-selected', data: { backend: 'genai', fallbackReason: 'model-namespace' }, expected: { backend: 'genai' } },
      { stage: 'backend-selected', data: { backend: 'private-backend-text', fallbackReason: 'model-namespace' }, expected: undefined },
      { stage: 'http-error', data: { backend: 'native-http', fallbackReason: 'model-namespace' }, expected: undefined },
    ];
    await journal(dir, 'facts', [
      event('chat-facts', 1, 'request-start'),
      ...selections.map(({ stage, data }, index) => event('chat-facts', index + 2, stage, data)),
      event('chat-facts', selections.length + 2, 'request-end', { outcome: 'completed', backend: 'native-http', fallbackReason: 'model-namespace' }),
    ]);
    const selected = await readChatDiagnostics({ dir, request: 'chat-facts' });
    for (const [index, { expected }] of selections.entries()) expect(selected.requests[0].events[index + 1].facts).toEqual(expected);
    // An invalid last selection must not inherit an earlier valid backend or reason.
    expect(selected.requests[0]).toMatchObject({ backend: null, fallbackReason: null });
    expect(selected.summary).toEqual({ requestCount: 1, backendCounts: { unrecorded: 1 }, fallbackReasonCounts: {} });
    expect(JSON.stringify(selected)).not.toMatch(/private-provider-error|private fallback body|private-backend-text|__proto__|MODEL-NAMESPACE/);
  });

  test('reports malformed, partial and capture-truncated evidence without treating it as complete', async () => {
    const dir = await fixture();
    await journal(dir, 'a', [
      event('chat-1', 1, 'request-start'),
      '{invalid json}',
      event('chat-1', 3, 'worker-diagnostic', { nested: { omitted: true, reason: 'entry-byte-limit' } }),
      event('different-request', 4, 'request-end', { outcome: 'failed' }),
    ], '{"schemaVersion":1');
    const result = await readChatDiagnostics({ dir, request: 'chat-1' });
    expect(result.requests[0].eventCount).toBe(2);
    expect(result.requests[0].outcome).toBe('unrecorded');
    expect(result.requests[0].coverage.complete).toBe(false);
    const warnings = result.requests[0].coverage.warnings.join('\n');
    expect(warnings).toContain('Skipped 2 malformed');
    expect(warnings).toContain('incomplete final line');
    expect(warnings).toContain('Sequence gaps');
    expect(warnings).toContain('omission or truncation');
    expect(warnings).toContain('No recorded request-end');
    expect(result.coverage.complete).toBe(false);
  });

  test('caps oversized files and discloses missing tails', async () => {
    const dir = await fixture();
    const file = await journal(dir, 'large', [event('chat-large', 1, 'request-start')]);
    await fs.appendFile(file, JSON.stringify(event('chat-large', 2, 'request-body', { text: 'x'.repeat(READ_LIMITS.fileBytes + 1024) })) + '\n');
    await fs.appendFile(file, JSON.stringify(event('chat-large', 3, 'request-end', { outcome: 'failed' })) + '\n');
    const result = await readChatDiagnostics({ dir, request: 'chat-large' });
    expect(result.requests[0].coverage.bytesRead).toBe(READ_LIMITS.fileBytes);
    expect(result.requests[0].coverage.observedBytes).toBeGreaterThan(READ_LIMITS.fileBytes);
    expect(result.requests[0].coverage.complete).toBe(false);
    expect(result.requests[0].coverage.warnings.join('\n')).toContain('Read limit');
    expect(result.requests[0].outcome).toBe('unrecorded');
  });

  test.each([
    { stage: 'diagnostic.truncated', detail: { reason: 'worker-diagnostic-budget' } },
    { stage: 'pi-model-request', detail: { messages: '[truncated]' } },
    { stage: 'pi-model-request', detail: { omitted: 'body-budget' } },
    { stage: 'pi-model-request', detail: { _truncated: true } },
  ])('reports Pi capture limits in metadata: %j', async (data) => {
    const dir = await fixture();
    await journal(dir, 'pi', [event('chat-pi', 1, 'request-start'), event('chat-pi', 2, 'worker-diagnostic', data), event('chat-pi', 3, 'request-end', { outcome: 'failed' })]);
    const result = await readChatDiagnostics({ dir, latest: true });
    expect(result.requests[0].events[1].facts.workerStage).toBe(data.stage);
    expect(result.requests[0].coverage.complete).toBe(false);
    expect(result.requests[0].coverage.warnings.join('\n')).toContain('omission or truncation');
  });

  test('does not follow directory links, including Windows junctions', async () => {
    const dir = await fixture();
    const outside = await fixture();
    await journal(outside, 'hidden', [event('hidden', 1, 'request-start'), event('hidden', 2, 'request-end', { outcome: 'failed' })]);
    const link = path.join(dir, 'run-linked');
    await fs.symlink(path.join(outside, 'run-1000-1'), link, process.platform === 'win32' ? 'junction' : 'dir');
    const result = await readChatDiagnostics({ dir });
    expect(result.requests).toEqual([]);
    expect(result.coverage.filesRead).toBe(0);
    expect(result.coverage.complete).toBe(false);
    expect(result.coverage.warnings.join('\n')).toContain(`Skipped non-directory or symbolic link: ${link}`);
    const linkedRoot = await readChatDiagnostics({ dir: link });
    expect(linkedRoot.coverage.filesRead).toBe(0);
    expect(linkedRoot.coverage.warnings.join('\n')).toContain('symbolic link');
  });

  test('does not read directories named as journal files', async () => {
    const dir = await fixture();
    await fs.mkdir(path.join(dir, 'run-1000-1', 'request-directory.jsonl'));
    const result = await readChatDiagnostics({ dir });
    expect(result.requests).toEqual([]);
    expect(result.coverage.filesRead).toBe(0);
    expect(result.coverage.complete).toBe(false);
    expect(result.coverage.warnings.join('\n')).toContain('non-regular');
  });

  test('does not follow file symbolic links when the OS permits creating them', async (context) => {
    const dir = await fixture();
    const outside = await fixture();
    const target = await journal(outside, 'hidden', [event('hidden', 1, 'request-start'), event('hidden', 2, 'request-end', { outcome: 'failed' })]);
    const link = path.join(dir, 'run-1000-1', 'request-link.jsonl');
    try {
      await fs.symlink(target, link, 'file');
    } catch (error) {
      if (process.platform === 'win32' && error.code === 'EPERM') {
        context.skip('Windows file symlink creation requires Developer Mode or elevated privileges; directory junction coverage remains enabled.');
      }
      throw error;
    }
    const result = await readChatDiagnostics({ dir });
    expect(result.requests).toEqual([]);
    expect(result.coverage.filesRead).toBe(0);
    expect(result.coverage.complete).toBe(false);
    expect(result.coverage.warnings.join('\n')).toContain(`Skipped non-regular request file: ${link}`);
  });

  test('works from a fresh CLI process and reports a missing directory', async () => {
    const dir = await fixture();
    await journal(dir, 'a', [event('chat-cli', 1, 'request-start'), event('chat-cli', 2, 'request-end', { outcome: 'failed', causeCode: 'worker-exit' })]);
    const { stdout } = await run(process.execPath, ['ops/read-chat-diagnostics.mjs', '--dir', dir, '--latest', '--json']);
    expect(JSON.parse(stdout).requests[0].requestId).toBe('chat-cli');
    const missing = await readChatDiagnostics({ dir: path.join(dir, 'missing') });
    expect(missing.requests).toEqual([]);
    expect(missing.coverage.complete).toBe(false);
    expect(missing.message).toContain('No readable development chat evidence');
  });
});
