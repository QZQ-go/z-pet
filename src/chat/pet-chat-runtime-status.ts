import type {
	AiChatErrorKind,
	AiPetActionSuggestedEvent,
	AiPetEmotionSuggestedEvent,
} from '../ai/ai-chat-events';

export type PetChatRouteCapability = 'pet-actions' | 'text-only';

export type PetChatRuntimeStatusKind =
	| 'connected'
	| 'mock'
	| 'demo'
	| 'text-only'
	| 'thinking'
	| 'streaming'
	| 'emotion'
	| 'action'
	| 'error';

export interface PetChatRuntimeStatus {
	kind: PetChatRuntimeStatusKind;
	label: string;
	detail: string;
}

export const PET_CHAT_ERROR_MESSAGES: Record<AiChatErrorKind, string> = {
	'missing-credential': '需要先补充本机 AI 连接设置，然后我就能继续陪你聊天。',
	'missing-base-url': '这条 AI 连接还没有配置 API 地址，请先在设置里补充根地址。',
	'invalid-credential': '当前 AI 连接设置没有通过验证，请检查后再试。',
	'provider-unavailable': '现在暂时连不上 AI 服务，稍后再试一次吧。',
	'model-unavailable': '当前模型暂时不可用，可以换一个模型后再试。',
	'rate-limited': 'AI 服务现在有点忙，请稍等一会儿再发消息。',
	'request-timeout': '这次 AI 回复等太久了，请稍后再试。',
	'unsupported-capability': '当前模型还不支持这类聊天请求。',
	'context-over-limit': '这条消息连同本轮上下文超出了发送预算，模型没有收到请求。可以缩短消息或开始新对话后再试。',
	'pi-node-missing': '文件助理组件缺失，请更新或重新安装应用。',
	'pi-node-invalid': '自定义运行环境无法启动，请移除自定义配置后重试。',
	'pi-node-version': '自定义运行环境不兼容，请移除自定义配置后重试。',
	'pi-runtime-invalid': '文件助理组件缺失或损坏，请更新或重新安装应用。',
	'pi-config-invalid': 'Pi 本机配置无效，请修正 pi-runtime.json 后再试。',
	unknown: 'AI 聊天遇到未知问题，请稍后再试。',
};

const PET_CHAT_EMOTION_LABELS: Record<AiPetEmotionSuggestedEvent['emotion'], string> = {
	happy: '开心',
	sad: '低落',
	shy: '害羞',
	confused: '困惑',
	sleepy: '困了',
	neutral: '平静',
};

export function getPetActionIntentLabel(event: AiPetActionSuggestedEvent): string {
	if (event.intent.actionToken === 'free-activity') {
		return '随机自由活动';
	}

	return event.intent.actionToken ?? event.intent.emotion ?? event.intent.fallbackEmotion ?? '动作';
}

export function getPetChatErrorMessage(error: AiChatErrorKind): string {
	return PET_CHAT_ERROR_MESSAGES[error];
}

export function getIdleRuntimeStatus({
	hasResponder,
	routeCapability,
	demoMode = false,
}: {
	hasResponder: boolean;
	routeCapability: PetChatRouteCapability;
	/** ZP-2026-0086：离线演示模式优先于普通空闲状态，明确标记非真实模型。 */
	demoMode?: boolean;
}): PetChatRuntimeStatus {
	if (demoMode) {
		return getDemoModeRuntimeStatus();
	}

	if (!hasResponder) {
		return {
			kind: 'mock',
			label: '本地模拟',
			detail: '当前没有连接模型；聊天窗口只展示本地交互预览。',
		};
	}

	if (routeCapability === 'text-only') {
		return {
			kind: 'text-only',
			label: '仅文本聊天',
			detail: '当前连接不会触发桌宠表情或动作；基础聊天仍可正常使用。',
		};
	}

	return {
		kind: 'connected',
		label: 'AI 连接',
		detail: '当前连接可回复文本，也可以建议桌宠动作。',
	};
}

/** ZP-2026-0086：无配置用户的离线演示模式；确定性本地回复，非真实 AI。 */
export function getDemoModeRuntimeStatus(): PetChatRuntimeStatus {
	return {
		kind: 'demo',
		label: '演示模式',
		detail: '当前是本地离线演示回复，未连接真实模型；完成 AI 配置后自动恢复真实聊天。',
	};
}

export function getSubmittedThinkingRuntimeStatus(): PetChatRuntimeStatus {
	return {
		kind: 'thinking',
		label: '正在思考',
		detail: '当前桌宠已经收到消息，正在等模型回应。',
	};
}

export function getModelStartedRuntimeStatus(): PetChatRuntimeStatus {
	return {
		kind: 'thinking',
		label: '正在思考',
		detail: '模型已开始处理这条消息。',
	};
}

export function getStreamingRuntimeStatus(): PetChatRuntimeStatus {
	return {
		kind: 'streaming',
		label: '正在回复',
		detail: '文字回复正在流式到达，桌宠会保持轻量忙碌状态。',
	};
}

export function getErrorRuntimeStatus(error: AiChatErrorKind): PetChatRuntimeStatus {
	return {
		kind: 'error',
		label: '连接需要处理',
		detail: getPetChatErrorMessage(error),
	};
}

export function getEmotionRuntimeStatus(emotion: AiPetEmotionSuggestedEvent['emotion']): PetChatRuntimeStatus {
	return {
		kind: 'emotion',
		label: '收到情绪建议',
		detail: `模型建议桌宠表现为${PET_CHAT_EMOTION_LABELS[emotion]}。`,
	};
}

export function getPetActionRuntimeStatus(event: AiPetActionSuggestedEvent): PetChatRuntimeStatus {
	return {
		kind: 'action',
		label: '收到动作建议',
		detail: `动作建议已交给聊天桌宠舞台处理：${getPetActionIntentLabel(event)}。`,
	};
}

export function shouldResetRuntimeStatusAfterReply(status: PetChatRuntimeStatus): boolean {
	return status.kind === 'thinking' || status.kind === 'streaming';
}
