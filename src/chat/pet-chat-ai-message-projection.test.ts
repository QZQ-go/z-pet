import { describe, expect, it } from "vitest";
import {
	createAiAttachmentReferenceParts,
	createAiImageParts,
	createAiMessage,
	createAiMessagesFromSession,
	assembleAiContextMessages,
	getAiMessageSize,
	summarizeAiRequestAssembly,
} from "./pet-chat-ai-message-projection";
import type { ConversationMessageAttachment } from "./conversation-store";
import type { AiChatMessage } from "../ai/ai-gateway";
import type { PetChatSession } from "./pet-chat-session-state";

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
			budgetScope: "frontend-initial-request",
			userImagePartCount: 1,
			imageMediaTypes: ["image/png"],
			imageSizeBytes: [99],
			imageDimensions: ["12x24"],
			imageHasDataUrl: [true],
		});
	});

	it("projects attachments as controlled references for text-only chat routes (ZP-2026-0159 D)", () => {
		const message = {
			id: "message-2",
			role: "user" as const,
			text: "这张图里是什么",
			includeInAiHistory: true,
			createdAt: 2,
			attachments: [
				createImageAttachment({ id: "attach-a", displayName: "截图.png", width: 800, height: 600 }),
				createImageAttachment({ id: "attach-b", displayName: "照片.jpg", messageId: "message-2" }),
			],
		};
		const projected = createAiMessage(message, true, "reference") as AiChatMessage;
		// No pixel part ever leaves the WebView on a text-only route.
		expect(projected.parts?.some((part) => part.type === "image")).toBe(false);
		expect(projected.content).toContain("zpet-attachment:session-1/attach-a");
		expect(projected.content).toContain("analyze_image");
		const reference = projected.parts?.find((part): part is { type: "text"; text: string } => part.type === "text" && part.text.includes("zpet-attachment:session-1/attach-a"));
		expect(reference).toBeTruthy();
		expect(reference?.text).toContain("截图.png（800x600）");
		expect(reference?.text).toContain("[图片附件 照片.jpg（unknown）: zpet-attachment:session-1/attach-b]");
		expect(reference?.text).toContain("analyze_image");
		const storedOnly = createAiMessage({
			...message,
			attachments: message.attachments.map((attachment) => ({ ...attachment, aiDataUrl: undefined })),
		}, true, "reference") as AiChatMessage;
		expect(storedOnly.content).toContain("zpet-attachment:session-1/attach-a");
		expect(storedOnly.parts?.some((part) => part.type === "text" && part.text.includes("zpet-attachment:session-1/attach-a"))).toBe(true);
		expect(storedOnly.parts?.some((part) => part.type === "image")).toBe(false);
		// The pixel projection stays the default for vision-capable routes.
		const pixelProjected = createAiMessage(message, true);
		expect((pixelProjected as AiChatMessage).parts?.some((part) => part.type === "image")).toBe(true);
		// Attachments without identity never produce references.
		expect(createAiAttachmentReferenceParts([{ ...createImageAttachment(), sessionId: "" }])).toEqual([]);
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

  it('reports over-limit instead of slicing a required block or the current turn', () => {
    const persona = { role: 'system' as const, content: 'persona '.repeat(20) };
    const current = { role: 'user' as const, content: 'x'.repeat(90) };
    const result = assembleAiContextMessages([persona, current], {
      maxChars: 120,
      maxMessages: 4,
      preserveMessageIndices: [0],
    });

    expect(result.overLimit).toBe(true);
    expect(result.contextBudget).toBe('over-limit');
    // A request that cannot carry its rules and question whole is refused; the
    // user's question is never rewritten by a silent character slice.
    expect(result.messages[0]).toBe(persona);
    expect(result.messages[result.messages.length - 1]).toBe(current);
  });

  it('keeps required and optional blocks whole, and lets recent history outrank optional blocks', () => {
    const persona = { role: 'system' as const, content: 'persona-block' };
    const lore = { role: 'system' as const, content: 'lore-block' };
    const metadata = { role: 'system' as const, content: 'metadata-block' };
    const history = { role: 'assistant' as const, content: 'older'.repeat(10) };
    const current = { role: 'user' as const, content: 'current' };

    const roomy = assembleAiContextMessages([persona, lore, metadata, history, current], {
      maxChars: 120,
      maxMessages: 6,
      preserveMessageIndices: [0],
      optionalMessageIndices: [1, 2],
    });
    expect(roomy.contextBudget).toBe('full');
    expect(roomy.overLimit).toBe(false);
    expect(roomy.optionalIncludedCount).toBe(2);
    expect(roomy.messages).toEqual([persona, lore, metadata, history, current]);

    // The same blocks under pressure: history wins the room, optional blocks are
    // dropped whole (never sliced) and the notice reports the reduction.
    const tight = assembleAiContextMessages([persona, lore, metadata, history, current], {
      maxChars: 40,
      maxMessages: 6,
      preserveMessageIndices: [0],
      optionalMessageIndices: [1, 2],
    });
    expect(tight.overLimit).toBe(false);
    expect(tight.optionalIncludedCount).toBe(0);
    expect(tight.contextBudget).toBe('summarized');
    expect(tight.messages).toContain(persona);
    expect(tight.messages).toContain(current);
    expect(tight.messages).not.toContain(lore);
    expect(tight.messages).not.toContain(metadata);
  });

  it('refuses an oversized single turn instead of trimming its text parts', () => {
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

    expect(result.overLimit).toBe(true);
    expect(result.messages).toHaveLength(1);
    // Text parts and the text-only fallback stay identical to the input.
    expect(result.messages[0]?.content).toBe('原始全文'.repeat(100));
    expect(result.totalCharCount).toBe(getAiMessageSize(result.messages[0]!));
  });
});
