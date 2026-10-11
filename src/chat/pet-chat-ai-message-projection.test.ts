import { describe, expect, it } from "vitest";
import {
	createAiImageParts,
	createAiMessage,
	createAiMessagesFromSession,
	assembleAiContextMessages,
	getAiMessageSize,
	summarizeAiRequestAssembly,
} from "./pet-chat-ai-message-projection";
import type { ConversationMessageAttachment } from "./conversation-store";
import type { PetChatSession } from "./pet-chat-session-state";
import { toAiTextOnlyChatMessages } from "../ai/ai-gateway";

function createImageAttachment(input: Partial<ConversationMessageAttachment> = {}): ConversationMessageAttachment {
	return {
		id: input.id ?? "attachment-1",
		sessionId: input.sessionId ?? "session-1",
		messageId: input.messageId ?? "message-1",
		kind: "image",
		mediaType: input.mediaType ?? "image/png",
		displayName: input.displayName ?? "image.png",
		sizeBytes: input.sizeBytes ?? 1200,
		width: input.width,
		height: input.height,
		storageRef: input.storageRef ?? "attachments/session-1/image.png",
		dataUrl: input.dataUrl,
		aiDataUrl: Object.prototype.hasOwnProperty.call(input, "aiDataUrl")
			? input.aiDataUrl
			: "data:image/png;base64,AAAA",
		createdAt: input.createdAt ?? "2026-06-07T00:00:00.000Z",
	};
}

describe("pet-chat-ai-message-projection", () => {
	it("projects only linear AI-history messages and only attaches images to the current user message", () => {
		const session: PetChatSession = {
			id: "session-1",
			titleSource: "default",
			createdAt: 1,
			updatedAt: 5,
			currentMessageId: "message-4",
			messages: [
				{
					id: "message-1",
					role: "user",
					text: "第一轮",
					includeInAiHistory: true,
					createdAt: 1,
					attachments: [createImageAttachment({ id: "attachment-old", messageId: "message-1" })],
				},
				{
					id: "message-2",
					role: "pet",
					text: "旧回复",
					includeInAiHistory: true,
					createdAt: 2,
					parentId: "message-1",
				},
				{
					id: "message-5",
					role: "pet",
					text: "错误不进历史",
					includeInAiHistory: false,
					createdAt: 5,
					parentId: "message-4",
				},
				{
					id: "message-4",
					role: "user",
					text: "请看图",
					includeInAiHistory: true,
					createdAt: 4,
					parentId: "message-2",
					attachments: [createImageAttachment({
						id: "attachment-current",
						messageId: "message-4",
						width: 640,
						height: 480,
					})],
				},

			],
		};

		expect(createAiMessagesFromSession(session)).toEqual([
			{
				role: "user",
				content: "第一轮",
			},
			{
				role: "assistant",
				content: "旧回复",
			},
			{
				role: "user",
				content: "请看图",
				parts: [
					{ type: "text", text: "请看图" },
					{
						type: "image",
						attachmentId: "attachment-current",
						mediaType: "image/png",
						name: "image.png",
						sizeBytes: 1200,
						width: 640,
						height: 480,
						dataUrl: "data:image/png;base64,AAAA",
					},
				],
			},
		]);
	});

	it("creates image-only user messages when the text is blank", () => {
		expect(createAiMessage({
			id: "message-1",
			role: "user",
			text: "   ",
			includeInAiHistory: true,
			createdAt: 1,
			attachments: [createImageAttachment()],
		}, true)).toEqual({
			role: "user",
			content: "   ",
			parts: [
				{
					type: "image",
					attachmentId: "attachment-1",
					mediaType: "image/png",
					name: "image.png",
					sizeBytes: 1200,
					width: undefined,
					height: undefined,
					dataUrl: "data:image/png;base64,AAAA",
				},
			],
		});
	});

	it("ignores attachments that cannot be sent to AI and summarizes image request metadata", () => {
		const parts = createAiImageParts([
			createImageAttachment({
				id: "attachment-ready",
				sizeBytes: 99,
				width: 12,
				height: 24,
			}),
			createImageAttachment({
				id: "attachment-local-only",
				aiDataUrl: undefined,
			}),
		]);

		expect(parts.filter((part) => part.type === "image").map((part) => part.attachmentId)).toEqual(["attachment-ready"]);
		expect(summarizeAiRequestAssembly([
			{
				role: "user",
				content: "看图",
				parts,
			},
			{
				role: "assistant",
				content: "我看到了",
			},
		])).toEqual({
				visibleMessageCount: 2,
				contextCharCount: 36,
			userImagePartCount: 1,
			imageMediaTypes: ["image/png"],
			imageSizeBytes: [99],
			imageDimensions: ["12x24"],
			imageHasDataUrl: [true],
		});
	});
});

describe('AI context budget', () => {
  it('only reports reduction beyond the character and message boundaries', () => {
    const messages = [{ role: 'assistant' as const, content: 'abc' }, { role: 'user' as const, content: 'def' }];
    expect(assembleAiContextMessages(messages, { maxChars: 6, maxMessages: 2 }).contextBudget).toBe('full');
    expect(assembleAiContextMessages(messages, { maxChars: 5, maxMessages: 2, summaryMaxChars: 0 }).contextBudget).toBe('trimmed');
    expect(assembleAiContextMessages(messages, { maxChars: 6, maxMessages: 1 }).contextBudget).toBe('trimmed');
    expect(assembleAiContextMessages([], { maxChars: 0 }).contextBudget).toBe('full');
  });

  it('reports summaries even when their bounded prefix is shorter than the summary header', () => {
    const result = assembleAiContextMessages([
      { role: 'assistant', content: 'a'.repeat(100) },
      { role: 'user', content: 'current' },
    ], { maxChars: 50, summaryMaxChars: 10 });
    expect(result.contextBudget).toBe('summarized');
    expect(result.messages[result.messages.length - 1]?.content).toBe('current');
  });

  it('includes current image parts in the reduction signal without changing their projection', () => {
    const current = createAiMessage({ id: 'current', role: 'user', text: '看图', includeInAiHistory: true, createdAt: 1, attachments: [createImageAttachment()] }, true);
    const messages = [{ role: 'assistant' as const, content: 'a'.repeat(30) }, current];
    expect(assembleAiContextMessages(messages, { maxChars: 64, summaryMaxChars: 0 }).contextBudget).toBe('full');
    const reduced = assembleAiContextMessages(messages, { maxChars: 63, summaryMaxChars: 0 });
    expect(reduced.contextBudget).toBe('trimmed');
    expect(reduced.messages).toEqual([current]);
    expect(reduced.messages[0]).toBe(current);
  });
  it('keeps the newest messages within the count budget and preserves the current turn', () => {
    const messages = Array.from({ length: 50 }, (_, index) => ({
      id: `message-${index + 1}`,
      role: index % 2 === 0 ? 'user' as const : 'pet' as const,
      text: `消息 ${index + 1}`,
      includeInAiHistory: true,
      createdAt: index + 1,
      parentId: index > 0 ? `message-${index}` : undefined,
    }));
    const result = createAiMessagesFromSession({
      id: 'session-1', messages, createdAt: 1, updatedAt: 50, currentMessageId: 'message-50',
    });
    expect(result).toHaveLength(40);
    expect(result[0]).toMatchObject({ content: '消息 11' });
    expect(result[result.length - 1]).toMatchObject({ content: '消息 50' });
  });

  it('uses a bounded temporary summary when character budget trims older history', () => {
    const result = assembleAiContextMessages([
      { role: 'user', content: '很久以前的用户目标与背景'.repeat(4) },
      { role: 'assistant', content: '很久以前的助手答复与细节'.repeat(4) },
      { role: 'user', content: '当前问题需要保留' },
    ], {
      maxChars: 80,
      maxMessages: 5,
      summaryMaxChars: 50,
    });

    expect(result.summaryIncluded).toBe(true);
    expect(result.contextBudget).toBe('summarized');
    expect(result.messages[result.messages.length - 1]).toEqual({ role: 'user', content: '当前问题需要保留' });
    expect(result.totalCharCount).toBeLessThanOrEqual(80);
    expect(result.summaryCharCount).toBeLessThanOrEqual(50);
    expect(result.messages.some((message) => getAiMessageSize(message) === result.summaryCharCount)).toBe(true);
  });

  it('counts a preserved system prompt in the same total budget and truncates an oversized current turn', () => {
    const result = assembleAiContextMessages([
      { role: 'system', content: 'persona '.repeat(20) },
      { role: 'user', content: 'x'.repeat(90) },
    ], {
      maxChars: 120,
      maxMessages: 4,
      preserveMessageIndices: [0],
    });

    expect(result.totalCharCount).toBeLessThanOrEqual(120);
    expect(result.messages[0]?.role).toBe('system');
    expect(result.messages[result.messages.length - 1]?.role).toBe('user');
    expect(result.messages[result.messages.length - 1]?.content).toMatch(/^x+$/);
    expect(result.messages[result.messages.length - 1]?.content).toHaveLength(30);
  });

  it('keeps truncated text parts and text-only fallback content within the same budget', () => {
    const result = assembleAiContextMessages([{
      role: 'user',
      content: '原始全文'.repeat(100),
      parts: [
        { type: 'text', text: '原始全文'.repeat(100) },
        {
          type: 'image', attachmentId: 'image-1', mediaType: 'image/png', name: 'image.png', sizeBytes: 10,
        },
      ],
    }], { maxChars: 50, currentMessageIndex: 0 });

    const textOnly = toAiTextOnlyChatMessages(result.messages);
    expect(result.totalCharCount).toBeLessThanOrEqual(50);
    expect(textOnly[0]?.content.length).toBeLessThanOrEqual(50);
  });
});
