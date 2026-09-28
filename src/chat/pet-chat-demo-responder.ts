import type {
	AiChatEvent,
	AiPetEmotion,
	AiPetEmotionIntensity,
	PetActionIntent,
} from "../ai/ai-chat-events"
import type { AiChatStreamMessage } from "../ai/ai-gateway"
import type { PetChatResponder } from "./pet-chat-reply-controller"

/**
 * ZP-2026-0086：无配置用户的离线演示 responder。
 *
 * 约束（任务非目标与验收）：
 * - 只产生本地确定性回复与桌宠动作建议，不发起任何网络请求、不读取凭据；
 * - 每条回复都明确自述"演示回复"，不伪装为真实 AI；
 * - 演示会话由挂载方排除在真实会话存储之外，这里不感知持久化。
 */

export const PET_CHAT_DEMO_MODE_LABEL = "演示模式"
export const PET_CHAT_DEMO_REPLY_DISCLOSURE = "【演示回复】"
export const PET_CHAT_DEMO_PROVIDER_ID = "demo-local"
export const PET_CHAT_DEMO_MODEL_ID = "offline-demo"

const DEMO_REPLY_DELAY_MS = 90
const DEMO_REPLY_CHUNK_SIZE = 18

interface PetChatDemoReplySpec {
	text: string
	emotion: AiPetEmotion
	intensity: AiPetEmotionIntensity
	/** 部分回复附带桌宠动作建议；emotion 兜底，不依赖套组动作 token。 */
	action?: { emotion: AiPetEmotion; fallbackEmotion?: AiPetEmotion }
}

const DEMO_REPLIES: readonly PetChatDemoReplySpec[] = [
	{
		text: "【演示回复】我现在运行在离线演示模式，这句话是本地预设的确定性回复，不是真实模型生成的。配置 AI 连接后，我就能认真地陪你聊天了。",
		emotion: "happy",
		intensity: "medium",
		action: { emotion: "happy", fallbackEmotion: "neutral" },
	},
	{
		text: "【演示回复】听到你说的话啦。演示模式里我只能用固定的几句话回应你，试试在配置向导里接入 API Key、账号或本地模型，真实回复会完全不同。",
		emotion: "neutral",
		intensity: "low",
	},
	{
		text: "【演示回复】这条也是演示回复哦——本地生成、不联网、不消耗任何 token。等接入真实模型后，我的回答会跟随你的话灵活变化。",
		emotion: "shy",
		intensity: "low",
		action: { emotion: "shy" },
	},
	{
		text: "【演示回复】演示模式不会偷偷切换成真实请求。你可以随时从配置入口回到向导，配置完成后这里的聊天会自动回到原入口并保留草稿。",
		emotion: "confused",
		intensity: "low",
	},
	{
		text: "【演示回复】我把这轮对话记在演示会话里，不会混进真实聊天历史。想体验真正的对话，就在向导里选一条配置路径吧。",
		emotion: "sleepy",
		intensity: "low",
	},
	{
		text: "【演示回复】演示回复就这几句，来回都是本地规则挑的。真实模型在等你——从「开始配置」进去，一步就能接上。",
		emotion: "sad",
		intensity: "low",
		action: { emotion: "neutral" },
	},
]

/** FNV-1a：同一输入永远映射到同一条演示回复。 */
function hashDemoInput(text: string): number {
	let hash = 0x811c9dc5
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index)
		hash = Math.imul(hash, 0x01000193)
	}
	return hash >>> 0
}

function getLastUserText(messages: readonly AiChatStreamMessage[]): string {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index]
		if (message.role !== "user") {
			continue
		}
		return "parts" in message
			? message.parts.map((part) => part.type === "text" ? part.text : "").join("")
			: message.content
	}
	return ""
}

export function selectPetChatDemoReply(messages: readonly AiChatStreamMessage[]): PetChatDemoReplySpec {
	const text = getLastUserText(messages).trim()
	return DEMO_REPLIES[hashDemoInput(text || "demo") % DEMO_REPLIES.length]
}

export interface PetChatDemoResponderOptions {
	/** 动作建议的 suiteId；缺省用本地演示占位。 */
	suiteId?: string
	/** 每个流式分片之间的延迟（测试可注入 0）。 */
	delayMs?: number
	/** 每个流式分片的字符数。 */
	chunkSize?: number
	setTimeout?: (handler: () => void, timeout: number) => unknown
}

function waitDemoDelay(
	options: PetChatDemoResponderOptions,
	signal: AbortSignal | undefined,
): Promise<void> {
	const delayMs = options.delayMs ?? DEMO_REPLY_DELAY_MS
	if (delayMs <= 0) {
		return Promise.resolve()
	}
	const schedule = options.setTimeout ?? ((handler, timeout) => setTimeout(handler, timeout))
	return new Promise<void>((resolve) => {
		schedule(resolve, delayMs)
		if (signal) {
			signal.addEventListener("abort", () => resolve(), { once: true })
		}
	})
}

export function createPetChatDemoResponder(
	options: PetChatDemoResponderOptions = {},
): PetChatResponder {
	const suiteId = options.suiteId?.trim() || "demo-suite"
	const chunkSize = Math.max(1, options.chunkSize ?? DEMO_REPLY_CHUNK_SIZE)

	return async function* petChatDemoResponder(input): AsyncIterable<AiChatEvent> {
		const conversationId = input.conversationId ?? ""
		const messageId = input.messageId ?? ""
		const spec = selectPetChatDemoReply(input.messages)

		yield {
			type: "chat-started",
			conversationId,
			messageId,
			suiteId,
			providerId: PET_CHAT_DEMO_PROVIDER_ID,
			modelId: PET_CHAT_DEMO_MODEL_ID,
		}

		await waitDemoDelay(options, input.signal)
		if (input.signal?.aborted) {
			return
		}

		yield {
			type: "pet-emotion-suggested",
			conversationId,
			emotion: spec.emotion,
			intensity: spec.intensity,
			reason: "assistant-reply",
		}

		for (let offset = 0; offset < spec.text.length; offset += chunkSize) {
			if (input.signal?.aborted) {
				return
			}
			yield {
				type: "chat-text-delta",
				conversationId,
				messageId,
				delta: spec.text.slice(offset, offset + chunkSize),
			}
			await waitDemoDelay(options, input.signal)
			if (input.signal?.aborted) {
				return
			}
		}

		if (spec.action && !input.signal?.aborted) {
			const intent: PetActionIntent = {
				schemaVersion: 1,
				conversationId,
				suiteId,
				source: "local-rule",
				reason: "assistant-reply",
				emotion: spec.action.emotion,
				...(spec.action.fallbackEmotion ? { fallbackEmotion: spec.action.fallbackEmotion } : {}),
				intensity: "medium",
				interruptPolicy: "if-idle",
			}
			yield {
				type: "pet-action-suggested",
				conversationId,
				messageId,
				intent,
			}
		}

		if (input.signal?.aborted) {
			return
		}
		yield {
			type: "chat-completed",
			conversationId,
			messageId,
		}
	}
}
