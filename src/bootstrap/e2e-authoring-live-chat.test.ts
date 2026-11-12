// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { AssistantTask } from '../assistant/assistant-client';
import type { ConversationSession } from '../chat/conversation-store';
import { renderMessage } from '../chat/pet-chat-message-rendering';
import { AUTHORING_LIVE_MESSAGE, authoringLiveEvidenceChecks, authoringLiveReplyDomMatches } from './e2e-authoring-live-chat';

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
  it.each([
    '收到真实结果了喵～\n\n- 图片底部四位数字：**1562**\n- 从左到右：红色圆形 → 蓝色正方形\n- readinessVersion：**4**\n- image-provider 阶段原始状态：**not-configured**\n\n只调了一次 authoring_check，没生图、没构包、没改任何文件喵。主人放心～。',
    '| 项目 | 真实结果 |\n| --- | --- |\n| 数字 | **1562** |\n| 就绪 | `not-configured` |\n\n**红色圆形**与`蓝色正方形`。',
  ])('matches the persisted Markdown against its production rendering', (markdown) => {
    const root = document.createElement('div');
    root.innerHTML = renderMessage({ id: 'r1', role: 'pet', text: markdown, includeInAiHistory: true }, { name: '小Z', avatarSrc: '' });
    expect(root.textContent?.replace(/\s/g, '').includes(markdown.replace(/\s/g, ''))).toBe(false);
    expect(authoringLiveReplyDomMatches(root, 'r1', markdown)).toBe(true);
    expect(authoringLiveReplyDomMatches(root, 'other-reply', markdown)).toBe(false);
    expect(authoringLiveReplyDomMatches(root, 'r1', markdown.replace('1562', '7392'))).toBe(false);
    expect(authoringLiveReplyDomMatches(root, 'r1', `${markdown}!`)).toBe(false);
  });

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
