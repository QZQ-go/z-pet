import { describe, expect, it, vi } from "vitest";
import type { ChatAttachmentStorageDriver } from "./chat-attachment-storage";
import type { ChatImageAttachmentDraft } from "./chat-attachment-draft";
import { createMessageAttachmentsFromDrafts } from "./pet-chat-attachment-flow";

function createDraft(input: Partial<ChatImageAttachmentDraft> = {}): ChatImageAttachmentDraft {
	return {
		id: input.id ?? "attachment-1",
		name: input.name ?? " image.png ",
		mediaType: input.mediaType ?? "image/png",
		sizeBytes: input.sizeBytes ?? 1234,
		width: input.width,
		height: input.height,
		dataUrl: input.dataUrl ?? "data:image/png;base64,AAAA",
	};
}

describe("pet-chat-attachment-flow", () => {
	it("persists image drafts through the attachment storage driver", async () => {
		const writeImageAttachment = vi.fn(async () => ({
			storageRef: "attachments/session-1/attachment-1.png",
		}));
		const attachmentStorage: ChatAttachmentStorageDriver = {
			writeImageAttachment,
			resolveAttachmentSrc: vi.fn(),
			deleteSessionAttachments: vi.fn(),
		};

		await expect(createMessageAttachmentsFromDrafts({
			drafts: [createDraft({ width: 640, height: 480 })],
			sessionId: "session-1",
			messageId: "message-1",
			createdAt: Date.UTC(2026, 5, 7, 1, 2, 3),
			attachmentStorage,
		})).resolves.toEqual([
			{
				id: "attachment-1",
				sessionId: "session-1",
				messageId: "message-1",
				kind: "image",
				mediaType: "image/png",
				displayName: "image.png",
				sizeBytes: 1234,
				width: 640,
				height: 480,
				storageRef: "attachments/session-1/attachment-1.png",
				dataUrl: "data:image/png;base64,AAAA",
				aiDataUrl: "data:image/png;base64,AAAA",
				createdAt: "2026-06-07T01:02:03.000Z",
			},
		]);
		expect(writeImageAttachment).toHaveBeenCalledWith({
			sessionId: "session-1",
			attachmentId: "attachment-1",
			mediaType: "image/png",
			dataUrl: "data:image/png;base64,AAAA",
		});
	});

	it("falls back to data URL storage and default display name without a storage driver", async () => {
		await expect(createMessageAttachmentsFromDrafts({
			drafts: [createDraft({ name: "   ", dataUrl: "data:image/webp;base64,BBBB", mediaType: "image/webp" })],
			sessionId: "session-1",
			messageId: "message-1",
			createdAt: Date.UTC(2026, 5, 7),
		})).resolves.toMatchObject([
			{
				displayName: "未命名图片",
				mediaType: "image/webp",
				storageRef: "data:image/webp;base64,BBBB",
				dataUrl: "data:image/webp;base64,BBBB",
				aiDataUrl: "data:image/webp;base64,BBBB",
			},
		]);
	});

	it("returns undefined when there are no drafts", async () => {
		await expect(createMessageAttachmentsFromDrafts({
			drafts: [],
			sessionId: "session-1",
			messageId: "message-1",
			createdAt: Date.UTC(2026, 5, 7),
		})).resolves.toBeUndefined();
	});
});
