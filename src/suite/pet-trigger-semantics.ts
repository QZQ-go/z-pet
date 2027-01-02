/**
 * Shared trigger vocabulary used by the action editor and the interaction
 * blueprint. Keep presentation labels here so both surfaces describe the
 * same trigger token in the same way.
 */
export const PET_TRIGGER_SEMANTICS = [
	{
		token: 'pet-click.head',
		label: '点击上半身',
		source: '用户互动',
		sourceKey: 'user',
		domainStateGroupId: 'user-feedback',
		hint: '保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。',
	},
	{
		token: 'pet-click.body',
		label: '点击下半身',
		source: '用户互动',
		sourceKey: 'user',
		domainStateGroupId: 'user-feedback',
		hint: '保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。',
	},
	{
		token: 'context-menu.feedback',
		label: '菜单反馈',
		source: '用户互动',
		sourceKey: 'user',
		domainStateGroupId: 'user-feedback',
		hint: '保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。',
	},
	{
		token: 'pet-hover',
		label: '鼠标悬停',
		source: '用户互动',
		sourceKey: 'user',
		domainStateGroupId: 'user-feedback',
		hint: '鼠标停在桌宠身上时触发，移开后结束。未绑定时，桌宠会轻轻歪头。',
	},
	{
		token: 'scheduler.free-activity',
		label: '随机自由活动池',
		source: '调度器',
		sourceKey: 'scheduler',
		domainStateGroupId: 'free-activity',
		hint: '选择一个自由活动动作组作为空闲自动触发目标；无响应表示跳过自由活动。',
	},
	{
		token: 'ai.action.expression',
		label: 'AI 动作 · 星星眼',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 请求星星眼表情时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.action.expression-singing',
		label: 'AI 动作 · 唱歌',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 请求唱歌表情时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.action.expression-crying',
		label: 'AI 动作 · 大哭',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 请求大哭表情时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.action.expression-angry',
		label: 'AI 动作 · 生气',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 请求生气表情时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.action.expression-happy',
		label: 'AI 动作 · 开心',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 请求开心表情时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.action.expression-sleepy',
		label: 'AI 动作 · 困倦',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 请求困倦表情时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.action.expression-smug',
		label: 'AI 动作 · 得意',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 请求得意表情时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.action.expression-confused',
		label: 'AI 动作 · 疑惑',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 请求疑惑表情时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.expression.happy',
		label: 'AI 情绪 · 开心',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'expression',
		hint: 'AI 触发开心情绪时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.expression.shy',
		label: 'AI 情绪 · 害羞',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'user-feedback',
		hint: 'AI 触发害羞情绪时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.presence.thinking',
		label: '等待回复思考',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'user-feedback',
		hint: '聊天等待模型回复时优先播放这里绑定的动作组。',
	},
	{
		token: 'ai.presence.working',
		label: '外部工作信号',
		source: 'AI 聊天',
		sourceKey: 'ai',
		domainStateGroupId: 'working',
		hint: '聊天执行外部工作时优先播放这里绑定的动作组。',
	},
] as const;

export type PetTriggerSemantic = (typeof PET_TRIGGER_SEMANTICS)[number];
export type PetTriggerToken = PetTriggerSemantic['token'];
export type PetTriggerSourceKey = PetTriggerSemantic['sourceKey'];

export const PET_TRIGGER_TOKENS: readonly PetTriggerToken[] =
	PET_TRIGGER_SEMANTICS.map(({ token }) => token);

export const PET_TRIGGER_SEMANTICS_BY_TOKEN = PET_TRIGGER_SEMANTICS.reduce(
	(map, semantic) => {
		map[semantic.token] = semantic;
		return map;
	},
	{} as Record<PetTriggerToken, PetTriggerSemantic>,
);
