import { describe, expect, it } from "vitest";
import {
	createAiImageParts,
	createAiMessage,
	createAiMessagesFromSession,
	summarizeAiRequestAssembly,
} from "./pet-chat-ai-message-projection";
import type { ConversationMessageAttachment } from "./conversation-store";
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
	it("projects only visible AI-history messages and only attaches images to the current user message", () => {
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
					id: "message-3",
					role: "user",
					text: "隐藏分支",
					includeInAiHistory: true,
					createdAt: 3,
					parentId: "message-2",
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
				{
					id: "message-5",
					role: "pet",
					text: "错误不进历史",
					includeInAiHistory: false,
					createdAt: 5,
					parentId: "message-4",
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
});
