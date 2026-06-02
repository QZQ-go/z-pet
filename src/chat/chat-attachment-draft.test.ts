// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
  appendChatImageAttachmentDrafts,
  CHAT_IMAGE_ATTACHMENT_MAX_BYTES,
  CHAT_IMAGE_ATTACHMENT_MAX_COUNT,
  formatChatAttachmentSize,
  validateChatImageAttachmentFile,
} from './chat-attachment-draft';

describe('chat-attachment-draft', () => {
  it('formats compact attachment sizes', () => {
    expect(formatChatAttachmentSize(512)).toBe('512 B');
    expect(formatChatAttachmentSize(1536)).toBe('1.5 KB');
    expect(formatChatAttachmentSize(CHAT_IMAGE_ATTACHMENT_MAX_BYTES)).toBe('5 MB');
  });

  it('validates image media type and file size', () => {
    expect(validateChatImageAttachmentFile(new File(['ok'], 'ok.png', { type: 'image/png' }))).toBeUndefined();
    expect(validateChatImageAttachmentFile(new File(['bad'], 'bad.gif', { type: 'image/gif' }))).toMatchObject({
      code: 'unsupported-type',
    });
    expect(validateChatImageAttachmentFile(new File([new Uint8Array(CHAT_IMAGE_ATTACHMENT_MAX_BYTES + 1)], 'huge.png', { type: 'image/png' }))).toMatchObject({
      code: 'too-large',
    });
  });

  it('enforces the max attachment count before reading files', async () => {
    const result = await appendChatImageAttachmentDrafts({
      existingAttachments: Array.from({ length: CHAT_IMAGE_ATTACHMENT_MAX_COUNT }, (_, index) => ({
        id: `attachment-${index}`,
        name: `${index}.png`,
        mediaType: 'image/png',
        sizeBytes: 1,
        dataUrl: 'data:image/png;base64,AA==',
      })),
      files: [new File(['extra'], 'extra.png', { type: 'image/png' })],
      createId: () => 'attachment-next',
    });

    expect(result.attachments).toEqual([]);
    expect(result.errors).toEqual([
      expect.objectContaining({ code: 'too-many' }),
    ]);
  });
});
