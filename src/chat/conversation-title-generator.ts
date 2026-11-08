import { isAiChatErrorKind, type AiChatErrorKind } from "../ai/ai-chat-events";
import type {
	AiChatStreamMessage,
	AiTextStreamRunner,
} from "../ai/ai-gateway";
import { resolveAiCredential } from "../ai/ai-credential-boundary";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import {
	resolveAiTitleTaskModelRoute,
	type AiResolvedTitleTaskModelRoute,
} from "../ai/ai-model-routing";
import { getAiProvider } from "../ai/ai-provider-registry";
import { getAiCredentialPolicyForSettings } from "../ai/ai-service-preset-catalog";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import type { ConversationMessageAttachment } from "./conversation-store";

export type ConversationTitleGeneratorInputMessage = {
	role: "user" | "assistant";
	text: string;
	attachments?: readonly ConversationMessageAttachment[];
};

export type ConversationTitleGeneratorInput = {
	sessionId: string;
	userMessage: ConversationTitleGeneratorInputMessage;
	assistantMessage?: ConversationTitleGeneratorInputMessage;
	fallbackTitle: string;
};

export type ConversationTitleGeneratorResult =
	| {
			status: "generated";
			title: string;
			modelId: string;
	  }
	| {
			status: "skipped";
			reason: "not-configured" | "invalid-route" | "insufficient-content";
	  }
	| {
			status: "failed";
			errorCode: AiChatErrorKind | "empty-output" | "unsafe-output";
			modelId?: string;
	  };

export type ConversationTitleGenerator = (
	input: ConversationTitleGeneratorInput,
) => Promise<ConversationTitleGeneratorResult>;

export type CreateAiConversationTitleGeneratorInput = {
	aiSettingsStore: AiSettingsStore;
	credentialStore: AiCredentialStore;
	runTextStream: AiTextStreamRunner;
	env?: Readonly<Record<string, string | undefined>>;
	createId?: () => string;
};

const TITLE_SYSTEM_PROMPT = [
	"请为下面这段聊天生成一个短标题。",
	"要求：",
	"- 中文优先 4-12 个汉字，英文优先 3-6 个词",
	"- 一行输出",
	"- 不要引号、冒号、Markdown 或解释",
	"- 不要使用“和桌宠聊天”“主人你好”等泛化寒暄",
	"- 如果内容过少，概括用户真正想做的事",
].join("\n");

const MAX_TITLE_INPUT_TEXT_LENGTH = 320;
const MAX_GENERATED_TITLE_LENGTH = 24;

function createRandomId(): string {
	return crypto.randomUUID();
}

function normalizeTitleTaskText(value: string): string {
	return value.trim().replace(/\s+/g, " ");
}

function truncateTitleTaskText(value: string, maxLength: number): string {
	const normalized = normalizeTitleTaskText(value);

	return normalized.length > maxLength
		? `${normalized.slice(0, maxLength)}...`
		: normalized;
}

function summarizeAttachments(
	attachments: readonly ConversationMessageAttachment[] | undefined,
): string {
	if (!attachments || attachments.length === 0) {
		return "";
	}

	const imageCount = attachments.filter((attachment) => attachment.kind === "image").length;
	return imageCount > 0 ? `[图片: ${imageCount} 张]` : "";
}

function formatTitleTaskMessage(
	label: string,
	message: ConversationTitleGeneratorInputMessage | undefined,
): string {
	if (!message) {
		return "";
	}

	const text = truncateTitleTaskText(message.text, MAX_TITLE_INPUT_TEXT_LENGTH);
	const attachmentSummary = summarizeAttachments(message.attachments);
	const content = [text, attachmentSummary].filter(Boolean).join(" ");

	return content ? `${label}: ${content}` : "";
}

export function createConversationTitlePrompt(
	input: ConversationTitleGeneratorInput,
): readonly AiChatStreamMessage[] {
	const fallbackTitle = normalizeTitleTaskText(input.fallbackTitle);
	const userLine = formatTitleTaskMessage("用户", input.userMessage);
	const assistantLine = formatTitleTaskMessage("助手", input.assistantMessage);
	const conversation = [userLine, assistantLine].filter(Boolean).join("\n");

	return [
		{
			role: "system",
			content: TITLE_SYSTEM_PROMPT,
		},
		{
			role: "user",
			content: [
				conversation ? `聊天内容:\n${conversation}` : "",
				fallbackTitle ? `兜底标题: ${fallbackTitle}` : "",
			].filter(Boolean).join("\n"),
		},
	];
}

export function sanitizeGeneratedConversationTitle(value: string): string | undefined {
	const normalized = normalizeTitleTaskText(value)
		.replace(/^#+\s*/, "")
		.replace(/^[-*]\s*/, "")
		.replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, "")
		.replace(/[:：]\s*$/, "")
		.trim();

	if (!normalized) {
		return undefined;
	}
	if (/data:/i.test(normalized) || /authorization/i.test(normalized) || /api[-_ ]?key/i.test(normalized)) {
		return undefined;
	}
	if (/[A-Za-z]:\\|\/Users\/|\/home\/|\/var\/|\/tmp\//.test(normalized)) {
		return undefined;
	}
	if (/https?:\/\//i.test(normalized)) {
		return undefined;
	}

	return normalized.length > MAX_GENERATED_TITLE_LENGTH
		? `${normalized.slice(0, MAX_GENERATED_TITLE_LENGTH)}...`
		: normalized;
}

function hasTitleTaskContent(input: ConversationTitleGeneratorInput): boolean {
	return Boolean(
		normalizeTitleTaskText(input.userMessage.text)
		|| input.userMessage.attachments?.length
		|| normalizeTitleTaskText(input.assistantMessage?.text ?? ""),
	);
}

function createTitleTaskRequestMessages(
	input: ConversationTitleGeneratorInput,
): readonly AiChatStreamMessage[] {
	return createConversationTitlePrompt(input);
}

function getAiChatErrorKind(error: unknown): AiChatErrorKind {
	if (error && typeof error === "object" && "chatErrorKind" in error) {
		const errorKind = (error as { chatErrorKind?: unknown }).chatErrorKind;
		if (isAiChatErrorKind(errorKind)) {
			return errorKind;
		}
	}

	return "provider-unavailable";
}

async function collectTitleTextFromStream(
	request: {
		route: AiResolvedTitleTaskModelRoute;
		messages: readonly AiChatStreamMessage[];
		credentialStore: AiCredentialStore;
		env: Readonly<Record<string, string | undefined>>;
		runTextStream: AiTextStreamRunner;
		traceId: string;
		sessionId: string;
	},
): Promise<string> {
	const providerId = request.route.providerId;
	const provider = getAiProvider(providerId);
	// ZP-2026-0129 retirement: title turns run on the native boundary, so only
	// credential presence is read here; plaintext keys stay in the host.
	const storedConfigured = request.credentialStore.getCredentialStatus(
		request.route.credentialRef ?? providerId,
		providerId,
	).status === "configured";
	const credential = resolveAiCredential({
		providerId,
		credentialRef: request.route.credentialRef,
		storedKey: undefined,
		storedConfigured,
		env: request.env,
		envVarNames: provider.credentialEnvVars,
	});
	const chunks: string[] = [];
	const credentialPolicy = getAiCredentialPolicyForSettings(request.route);

	// ZP-2026-0129 retirement: the title turn shares the chat path's native
	// credential boundary, where the host resolves the key itself. Windows that
	// are not credential-setting surfaces (pet-chat / pet-quick-input /
	// pet-story) cannot enumerate `ai_list_local_credential_refs` by design, so
	// their local ref set is always empty and must not be read as a missing key.
	const nativeCredentialBoundary = request.runTextStream.usesNativeCredentialBoundary === true
		&& request.route.route.usesNativeCredentialBoundary === true;

	// Keyless local services keep a missing credential by design; every other
	// route reports the missing key before the host turn starts.
	if (credential.status === "missing" && credentialPolicy !== "none" && !nativeCredentialBoundary) {
		throw Object.assign(new Error(credential.error), { chatErrorKind: credential.error });
	}

	for await (const chunk of request.runTextStream({
		providerId,
		modelId: request.route.modelId,
		servicePresetId: request.route.servicePresetId,
		apiFormat: request.route.apiFormat,
		model: request.route.model,
		credentialRef: request.route.credentialRef,
		credentialPolicy,
		baseURL: request.route.baseURL,
		disablePetActionTools: true,
		messages: request.messages,
		trace: {
			traceId: request.traceId,
			conversationId: request.sessionId,
			messageId: "title-task",
		},
	})) {
		if (typeof chunk === "string") {
			chunks.push(chunk);
		}
	}

	return chunks.join("");
}

export function createAiConversationTitleGenerator(
	input: CreateAiConversationTitleGeneratorInput,
): ConversationTitleGenerator {
	const env = input.env ?? {};
	const createId = input.createId ?? createRandomId;

	return async (titleInput) => {
		if (!hasTitleTaskContent(titleInput)) {
			return { status: "skipped", reason: "insufficient-content" };
		}

		const titleTaskModel = input.aiSettingsStore.getTitleTaskModel();
		const route = resolveAiTitleTaskModelRoute({
			titleTaskModel,
			configurations: input.aiSettingsStore.getConfigurations(),
		});

		if (!titleTaskModel) {
			return { status: "skipped", reason: "not-configured" };
		}
		if (!route) {
			return { status: "skipped", reason: "invalid-route" };
		}

		try {
			const text = await collectTitleTextFromStream({
				route,
				messages: createTitleTaskRequestMessages(titleInput),
				credentialStore: input.credentialStore,
				env,
				runTextStream: input.runTextStream,
				traceId: `title:${titleInput.sessionId}:${createId()}`,
				sessionId: titleInput.sessionId,
			});
			const title = sanitizeGeneratedConversationTitle(text);

			if (!title) {
				return { status: "failed", errorCode: text.trim() ? "unsafe-output" : "empty-output", modelId: route.route.modelId };
			}

			return {
				status: "generated",
				title,
				modelId: route.route.modelId,
			};
		} catch (error) {
			return {
				status: "failed",
				errorCode: getAiChatErrorKind(error),
				modelId: route.route.modelId,
			};
		}
	};
}
