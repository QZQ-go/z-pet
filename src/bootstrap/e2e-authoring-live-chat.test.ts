import { describe, expect, it } from 'vitest';
import type { AssistantTask } from '../assistant/assistant-client';
import type { ConversationSession } from '../chat/conversation-store';
import { AUTHORING_LIVE_MESSAGE, authoringLiveEvidenceChecks } from './e2e-authoring-live-chat';

function fixture() {
  const session: ConversationSession = {
    id: 's1', title: 'sample', titleSource: 'first-user-message', createdAt: '', updatedAt: '',
    messages: [
      { id: 'u1', sessionId: 's1', role: 'user', content: AUTHORING_LIVE_MESSAGE, includeInAiHistory: true, createdAt: '',
        attachments: [{ id: 'a1', sessionId: 's1', messageId: 'u1', kind: 'image', mediaType: 'image/png', displayName: 'sample.png',
          sizeBytes: 512, storageRef: 'chat/attachments/s1/a1.png', createdAt: '' }] },
      { id: 'r1', parentId: 'u1', sessionId: 's1', role: 'assistant', content: '数字 7392；红色圆形和蓝色正方形。readinessVersion: 4；image-provider: not-configured。',
        includeInAiHistory: true, createdAt: '', metadata: { status: 'completed' } },
    ],
  };
  const task: AssistantTask = {
    id: 't1', suiteId: 'default-suite', conversationId: 's1', messageId: 'u1', title: 'sample', status: 'completed',
    startedAt: 0, finishedAt: 1, approval: null,
    operations: [{ id: 'o1', tool: 'authoring_check', path: '', code: 'ok', ok: true, at: 1, bytes: null, backupPath: null }],
  };
  return { session, task };
}

describe('live authoring acceptance evidence', () => {
  it('requires image facts, native success and final text on the same persisted turn', () => {
    const { session, task } = fixture();
    expect(authoringLiveEvidenceChecks(session, [task], '7392').every((check) => check.ok)).toBe(true);
    expect(AUTHORING_LIVE_MESSAGE).not.toContain('7392');
  });

  it.each(['conversationId', 'messageId'] as const)('rejects a successful native task associated with another %s', (field) => {
    const { session, task } = fixture(); task[field] = 'other';
    expect(authoringLiveEvidenceChecks(session, [task], '7392').find((check) => check.id === 'authoring:exact-turn-native-tool-completed')?.ok).toBe(false);
  });

  it('does not count a reasoning-only/failed answer or a guessed image nonce as success', () => {
    const { session, task } = fixture();
    session.messages[1].metadata!.status = 'failed';
    session.messages[1].content = '数字 1234；红色圆形和蓝色正方形。';
    const checks = authoringLiveEvidenceChecks(session, [task], '7392');
    for (const id of ['authoring:one-completed-nonempty-reply', 'authoring:nonce-read-from-pixels', 'authoring:tool-result-reported-in-final-reply']) {
      expect(checks.find((check) => check.id === id)?.ok).toBe(false);
    }
  });

  it('rejects repeated tool calls and an image belonging to another message', () => {
    const { session, task } = fixture();
    task.operations.push({ ...task.operations[0], id: 'o2' });
    session.messages[0].attachments![0].messageId = 'other';
    const checks = authoringLiveEvidenceChecks(session, [task], '7392');
    expect(checks.find((check) => check.id === 'authoring:exact-turn-native-tool-completed')?.ok).toBe(false);
    expect(checks.find((check) => check.id === 'authoring:image-persisted-on-same-user-message')?.ok).toBe(false);
  });
});
