import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from '../asset-store/pet-bundled-assets';
import type { PetActionEffectPreset } from '../runtime/pet-motion-contract';
export {
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	getPetActionEffectPresetLabel,
	type PetActionEffectPreset,
	type PetActionEffectPresetSemantic,
	type PetMotionHandoffContract,
	type PetMotionHandoffPoseId,
	type PetMotionHandoffProperty,
	type PetMotionHandoffTarget,
} from '../runtime/pet-motion-contract';

export type PetActionReviewBaseSlotId =
	| 'idle'
	| 'working'
	| 'rest-looking'
	| 'rest-phone'
	| 'rest-tiptoe'
	| 'rest-popsicle'
	| 'feedback-head-pat'
	| 'feedback-shy'
	| 'feedback-phone-call'
	| 'feedback-thinking'
	| 'expression'
	| 'expression-singing'
	| 'expression-crying'
	| 'expression-angry'
	| 'expression-happy'
	| 'expression-sleepy'
	| 'expression-smug'
	| 'expression-confused';

export type PetActionReviewGroupId =
	| 'healing'
	| 'mischievous'
	| 'interaction'
	| 'work-interruption'
	| 'edge-behavior';

export interface PetActionReviewGroup {
	id: PetActionReviewGroupId;
	label: string;
}

export interface PetActionReviewBaseSlot {
	id: PetActionReviewBaseSlotId;
	label: string;
	englishName: string;
	assetSrc: string;
}

export interface PetActionReviewDefinition {
	id: string;
	group: PetActionReviewGroupId;
	label: string;
	englishName: string;
	description: string;
	baseSlot: PetActionReviewBaseSlotId;
	baseAssetSrc: string;
	effectPresets: PetActionEffectPreset[];
	durationMs: number;
	playbackType: 'once' | 'loop';
	requiresNewArt: boolean;
	notes: string;
}

export type PetActionReviewItemRole = 'action-template' | 'system-baseline';

export interface PetActionReviewCanonicalItem {
	id: string;
	label: string;
	englishName: string;
	description: string;
	baseSlot: PetActionReviewBaseSlotId;
	baseAssetSrc: string;
	effectPresets: readonly PetActionEffectPreset[];
	durationMs: number;
	playbackType: 'once' | 'loop';
	role: PetActionReviewItemRole;
	runtimeRegistered: boolean;
	deletable: boolean;
	isFallbackAnchor: boolean;
	group: PetActionReviewGroupId | 'system';
	requiresNewArt: boolean;
	notes: string;
}

export type PetActionReviewId = PetActionReviewDefinition['id'];

export const PET_ACTION_REVIEW_BASE_SLOTS = {
	idle: {
		id: 'idle',
		label: '待机',
		englishName: 'Idle',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
	},
	working: {
		id: 'working',
		label: '工作中',
		englishName: 'Working',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES.working,
	},
	'rest-looking': {
		id: 'rest-looking',
		label: '张望休息',
		englishName: 'Resting Lookout',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['rest-looking'],
	},
	'rest-phone': {
		id: 'rest-phone',
		label: '玩手机休息',
		englishName: 'Phone Break',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['rest-phone'],
	},
	'rest-tiptoe': {
		id: 'rest-tiptoe',
		label: '踮脚休息',
		englishName: 'Tiptoe Pause',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['rest-tiptoe'],
	},
	'rest-popsicle': {
		id: 'rest-popsicle',
		label: '冰棍休息',
		englishName: 'Popsicle Break',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['rest-popsicle'],
	},
	'feedback-head-pat': {
		id: 'feedback-head-pat',
		label: '摸头反馈',
		englishName: 'Head Pat Response',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-head-pat'],
	},
	'feedback-shy': {
		id: 'feedback-shy',
		label: '害羞反馈',
		englishName: 'Shy Response',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-shy'],
	},
	'feedback-phone-call': {
		id: 'feedback-phone-call',
		label: '来电反馈',
		englishName: 'Phone Call Response',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-phone-call'],
	},
	'feedback-thinking': {
		id: 'feedback-thinking',
		label: '思考反馈',
		englishName: 'Thinking Response',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-thinking'],
	},
	expression: {
		id: 'expression',
		label: '星星眼表情',
		englishName: 'Expression',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES.expression,
	},
	'expression-singing': {
		id: 'expression-singing',
		label: '唱歌表情',
		englishName: 'Singing Expression',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-singing'],
	},
	'expression-crying': {
		id: 'expression-crying',
		label: '大哭表情',
		englishName: 'Crying Expression',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-crying'],
	},
	'expression-angry': {
		id: 'expression-angry',
		label: '生气表情',
		englishName: 'Angry Expression',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-angry'],
	},
	'expression-happy': {
		id: 'expression-happy',
		label: '开心表情',
		englishName: 'Happy Expression',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-happy'],
	},
	'expression-sleepy': {
		id: 'expression-sleepy',
		label: '困倦表情',
		englishName: 'Sleepy Expression',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-sleepy'],
	},
	'expression-smug': {
		id: 'expression-smug',
		label: '得意表情',
		englishName: 'Smug Expression',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-smug'],
	},
	'expression-confused': {
		id: 'expression-confused',
		label: '疑惑表情',
		englishName: 'Confused Expression',
		assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-confused'],
	},
} as const satisfies Record<PetActionReviewBaseSlotId, PetActionReviewBaseSlot>;

interface PetActionReviewDefinitionInput {
	id: string;
	group: PetActionReviewGroupId;
	label: string;
	englishName: string;
	description: string;
	baseSlot: PetActionReviewBaseSlotId;
	baseAssetSrc: string;
	effectPresets: PetActionEffectPreset[];
	durationMs: number;
	playbackType: 'once' | 'loop';
	requiresNewArt: boolean;
	notes: string;
}

function createPetActionReviewDefinition(
	definition: PetActionReviewDefinitionInput,
): PetActionReviewDefinition {
	const expectedBaseAssetSrc = PET_ACTION_REVIEW_BASE_SLOTS[definition.baseSlot].assetSrc;

	if (definition.baseAssetSrc !== expectedBaseAssetSrc) {
		throw new Error(
			`Pet action review definition ${definition.id} has an inconsistent base slot binding.`,
		);
	}

	return definition;
}

export const PET_ACTION_REVIEW_GROUPS = [
	{ id: 'healing', label: '治愈' },
	{ id: 'mischievous', label: '搞怪' },
	{ id: 'interaction', label: '互动' },
	{ id: 'work-interruption', label: '工作打断' },
	{ id: 'edge-behavior', label: '边缘行为' },
] as const satisfies readonly PetActionReviewGroup[];

const {
	idle,
	working,
	'rest-looking': restLooking,
	'rest-phone': restPhone,
	'rest-tiptoe': restTiptoe,
	'rest-popsicle': restPopsicle,
	'feedback-head-pat': feedbackHeadPat,
	'feedback-shy': feedbackShy,
	'feedback-phone-call': feedbackPhoneCall,
	'feedback-thinking': feedbackThinking,
	expression,
	'expression-singing': expressionSinging,
	'expression-crying': expressionCrying,
	'expression-angry': expressionAngry,
	'expression-happy': expressionHappy,
	'expression-sleepy': expressionSleepy,
	'expression-smug': expressionSmug,
	'expression-confused': expressionConfused,
} = DEFAULT_BUNDLED_PET_ASSET_SOURCES;

const PET_ACTION_REVIEW_DEFINITION_INPUTS = [
	{
		id: 'soft-breath',
		group: 'healing',
		label: '轻呼吸',
		englishName: 'soft breath',
		description: '用轻微左右晃动和上下起伏营造低存在感的呼吸感。',
		baseSlot: 'idle',
		baseAssetSrc: idle,
		effectPresets: ['translate-y-bob', 'micro-tilt'],
		durationMs: 2400,
		playbackType: 'loop',
		requiresNewArt: false,
		notes: '第一轮评审里可安全复用的姿态。',
	},
	{
		id: 'slow-blink',
		group: 'healing',
		label: '慢眨眼',
		englishName: 'slow blink',
		description: '用停顿和眨眼营造安静放松的氛围。',
		baseSlot: 'feedback-shy',
		baseAssetSrc: feedbackShy,
		effectPresets: ['soft-opacity-breath', 'freeze-then-release'],
		durationMs: 1800,
		playbackType: 'loop',
		requiresNewArt: false,
		notes: '适合直接复用现有的柔和姿态。',
	},
	{
		id: 'drowsy-drop',
		group: 'healing',
		label: '困倦下坠',
		englishName: 'drowsy drop',
		description: '通过轻轻下坠表现桌宠快要打盹的感觉。',
		baseSlot: 'rest-looking',
		baseAssetSrc: restLooking,
		effectPresets: ['translate-y-bob', 'micro-tilt'],
		durationMs: 2200,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '动作幅度要小，重点放在软绵绵的节奏。',
	},
	{
		id: 'stretch-pop',
		group: 'healing',
		label: '跳一跳',
		englishName: 'stretch pop',
		description: '偏夸张的醒神伸展，最好配一张更明确的新姿态图。',
		baseSlot: 'rest-tiptoe',
		baseAssetSrc: restTiptoe,
		effectPresets: ['overshoot-bounce', 'scale-pulse'],
		durationMs: 1600,
		playbackType: 'once',
		requiresNewArt: true,
		notes: '在专用伸展姿态出现前先临时绑定现有素材。',
	},
	{
		id: 'sleepy-float',
		group: 'healing',
		label: '昏昏漂浮',
		englishName: 'sleepy float',
		description: '用轻飘飘的节奏表现半睡半醒的漂浮感。',
		baseSlot: 'rest-popsicle',
		baseAssetSrc: restPopsicle,
		effectPresets: ['translate-y-bob', 'soft-opacity-breath'],
		durationMs: 2600,
		playbackType: 'loop',
		requiresNewArt: true,
		notes: '在专用漂浮姿态出现前先临时绑定现有素材。',
	},
	{
		id: 'peek-out',
		group: 'mischievous',
		label: '快乐摇摆',
		englishName: 'peek out',
		description: '稍微探出一点头，带出好奇偷看的感觉。',
		baseSlot: 'feedback-head-pat',
		baseAssetSrc: feedbackHeadPat,
		effectPresets: ['peek-hide-reveal', 'micro-tilt'],
		durationMs: 1500,
		playbackType: 'once',
		requiresNewArt: true,
		notes: '在专用探头姿态出现前先临时绑定现有素材。',
	},
	{
		id: 'double-take',
		group: 'mischievous',
		label: '嘿！',
		englishName: 'double take',
		description: '靠快速节奏做出吃惊后再看一眼的反应。',
		baseSlot: 'feedback-phone-call',
		baseAssetSrc: feedbackPhoneCall,
		effectPresets: ['alert-pop', 'freeze-then-release'],
		durationMs: 1200,
		playbackType: 'once',
		requiresNewArt: true,
		notes: '在专用回望姿态出现前先临时绑定现有素材。',
	},
	{
		id: 'expression-pop',
		group: 'interaction',
		label: '表情弹出',
		englishName: 'expression pop',
		description: '由 LLM 建议触发的短促表情反馈，用轻微弹出强调情绪变化。',
		baseSlot: 'expression',
		baseAssetSrc: expression,
		effectPresets: ['alert-pop', 'scale-pulse'],
		durationMs: 1200,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '基础版先绑定图库里的星星眼表情素材，后续可继续细分 happy/sad/shy 等表达。',
	},
	{
		id: 'expression-singing-pop',
		group: 'interaction',
		label: '唱歌弹出',
		englishName: 'singing expression pop',
		description: '由 LLM 建议触发的唱歌表情反馈，用轻微弹出表达开心或得意。',
		baseSlot: 'expression-singing',
		baseAssetSrc: expressionSinging,
		effectPresets: ['scale-pulse', 'micro-tilt'],
		durationMs: 1200,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '基础版直接绑定图库里的唱歌表情素材。',
	},
	{
		id: 'expression-crying-pop',
		group: 'interaction',
		label: '大哭弹出',
		englishName: 'crying expression pop',
		description: '由 LLM 建议触发的大哭表情反馈，用短暂停顿承接委屈或难过。',
		baseSlot: 'expression-crying',
		baseAssetSrc: expressionCrying,
		effectPresets: ['freeze-then-release', 'micro-tilt'],
		durationMs: 1400,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '基础版直接绑定图库里的大哭表情素材。',
	},
	{
		id: 'expression-angry-pop',
		group: 'interaction',
		label: '生气弹出',
		englishName: 'angry expression pop',
		description: '由 LLM 建议触发的生气表情反馈，用短促弹出表达不满。',
		baseSlot: 'expression-angry',
		baseAssetSrc: expressionAngry,
		effectPresets: ['alert-pop', 'micro-tilt'],
		durationMs: 1200,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '基础版直接绑定图库里的生气表情素材。',
	},
	{
		id: 'expression-happy-pop',
		group: 'interaction',
		label: '开心弹出',
		englishName: 'happy expression pop',
		description: '由 LLM 建议触发的开心表情反馈，用轻快弹出表达高兴。',
		baseSlot: 'expression-happy',
		baseAssetSrc: expressionHappy,
		effectPresets: ['alert-pop', 'scale-pulse'],
		durationMs: 1200,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '直接绑定小 Z 的开心表情素材。',
	},
	{
		id: 'expression-sleepy-pop',
		group: 'interaction',
		label: '困倦弹出',
		englishName: 'sleepy expression pop',
		description: '由 LLM 建议触发的困倦表情反馈，用柔和停顿表达打哈欠。',
		baseSlot: 'expression-sleepy',
		baseAssetSrc: expressionSleepy,
		effectPresets: ['freeze-then-release', 'micro-tilt'],
		durationMs: 1400,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '直接绑定小 Z 的困倦打哈欠表情素材。',
	},
	{
		id: 'expression-smug-pop',
		group: 'interaction',
		label: '得意弹出',
		englishName: 'smug expression pop',
		description: '由 LLM 建议触发的得意表情反馈，用轻微歪头表达小骄傲。',
		baseSlot: 'expression-smug',
		baseAssetSrc: expressionSmug,
		effectPresets: ['micro-tilt', 'scale-pulse'],
		durationMs: 1200,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '直接绑定小 Z 的得意叉腰表情素材。',
	},
	{
		id: 'expression-confused-pop',
		group: 'interaction',
		label: '疑惑弹出',
		englishName: 'confused expression pop',
		description: '由 LLM 建议触发的疑惑表情反馈，用停顿和微歪头表达不解。',
		baseSlot: 'expression-confused',
		baseAssetSrc: expressionConfused,
		effectPresets: ['freeze-then-release', 'micro-tilt'],
		durationMs: 1300,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '直接绑定小 Z 的疑惑歪头表情素材。',
	},
	{
		id: 'stumble-bounce',
		group: 'mischievous',
		label: '踉跄回弹',
		englishName: 'stumble bounce',
		description: '像差点摔倒又弹回来，重点是笨拙但可爱。',
		baseSlot: 'working',
		baseAssetSrc: working,
		effectPresets: ['overshoot-bounce', 'micro-tilt'],
		durationMs: 1700,
		playbackType: 'once',
		requiresNewArt: true,
		notes: '先临时绑定在现有站立姿态上。',
	},
	{
		id: 'smug-tilt',
		group: 'mischievous',
		label: '得意歪头',
		englishName: 'smug tilt',
		description: '用很小的角度变化做出有点得意的小表情。',
		baseSlot: 'feedback-shy',
		baseAssetSrc: feedbackShy,
		effectPresets: ['micro-tilt', 'scale-pulse'],
		durationMs: 1400,
		playbackType: 'loop',
		requiresNewArt: true,
		notes: '在专用得意姿态出现前先临时绑定现有素材。',
	},
	{
		id: 'panic-shake',
		group: 'mischievous',
		label: '害羞抖动',
		englishName: 'panic shake',
		description: '在小尺寸下也能读清楚的慌乱抖动。',
		baseSlot: 'feedback-shy',
		baseAssetSrc: feedbackShy,
		effectPresets: ['alert-pop', 'micro-tilt'],
		durationMs: 900,
		playbackType: 'once',
		requiresNewArt: true,
		notes: '在专用害羞抖动姿态出现前先临时绑定现有素材。',
	},
	{
		id: 'notice-pop',
		group: 'interaction',
		label: '注意到你',
		englishName: 'notice pop',
		description: '用短促的一拍表现“我注意到你了”。',
		baseSlot: 'feedback-head-pat',
		baseAssetSrc: feedbackHeadPat,
		effectPresets: ['alert-pop', 'translate-y-bob'],
		durationMs: 1100,
		playbackType: 'once',
		requiresNewArt: false,
		notes: '直接复用现有的反应型姿态。',
	},
	{
		id: 'shy-hide',
		group: 'interaction',
		label: '害羞躲闪',
		englishName: 'shy hide',
		description: '像被看见后轻轻缩回去，反应灵敏但不突兀。',
		baseSlot: 'feedback-shy',
		baseAssetSrc: feedbackShy,
		effectPresets: ['peek-hide-reveal', 'soft-opacity-breath'],
		durationMs: 1400,
		playbackType: 'loop',
		requiresNewArt: false,
		notes: '和现有害羞姿态的匹配度已经足够高。',
	},
	{
		id: 'paw-tap',
		group: 'interaction',
		label: '爪爪轻点',
		englishName: 'paw tap',
		description: '像用小爪子轻轻点你一下，读感要轻巧。',
		baseSlot: 'rest-phone',
		baseAssetSrc: restPhone,
		effectPresets: ['overshoot-bounce', 'micro-tilt'],
		durationMs: 1000,
		playbackType: 'once',
		requiresNewArt: true,
		notes: '在专用轻点姿态出现前先临时绑定现有素材。',
	},
	{
		id: 'follow-look',
		group: 'interaction',
		label: '跟随视线',
		englishName: 'follow look',
		description: '像悄悄把视线跟过去，适合低调陪伴感。',
		baseSlot: 'rest-looking',
		baseAssetSrc: restLooking,
		effectPresets: ['micro-tilt', 'translate-y-bob'],
		durationMs: 1700,
		playbackType: 'loop',
		requiresNewArt: false,
		notes: '很适合复用现在这张张望姿态。',
	},
	{
		id: 'tiny-wave',
		group: 'interaction',
		label: '小小挥手',
		englishName: 'tiny wave',
		description: '用很小的挥手动作表达友好问候。',
		baseSlot: 'feedback-phone-call',
		baseAssetSrc: feedbackPhoneCall,
		effectPresets: ['scale-pulse', 'micro-tilt'],
		durationMs: 1300,
		playbackType: 'once',
		requiresNewArt: true,
		notes: '在专用挥手姿态出现前先临时绑定现有素材。',
	},
	{
		id: 'thinking-tilt',
		group: 'interaction',
		label: '思考歪头',
		englishName: 'thinking tilt',
		description: '聊天等待模型回复时，用细小歪头和轻呼吸表达正在思考。',
		baseSlot: 'feedback-thinking',
		baseAssetSrc: feedbackThinking,
		effectPresets: ['micro-tilt', 'soft-opacity-breath'],
		durationMs: 1800,
		playbackType: 'loop',
		requiresNewArt: false,
		notes: '直接绑定小 Z 的思考反馈素材。',
	},
	{
		id: 'loading-sway',
		group: 'work-interruption',
		label: '加载摇摆',
		englishName: 'loading sway',
		description: '轻微摇摆一下，像低优先级等待中的小动作。',
		baseSlot: 'idle',
		baseAssetSrc: idle,
		effectPresets: ['translate-y-bob', 'soft-opacity-breath'],
		durationMs: 2100,
		playbackType: 'loop',
		requiresNewArt: false,
		notes: '重点是轻，不要像真的打断工作。',
	},
	{
		id: 'edge-peek',
		group: 'edge-behavior',
		label: '边缘探头',
		englishName: 'edge peek',
		description: '从桌面边缘探出一点点，强调空间感和调皮感。',
		baseSlot: 'rest-looking',
		baseAssetSrc: restLooking,
		effectPresets: ['peek-hide-reveal', 'alert-pop'],
		durationMs: 1500,
		playbackType: 'once',
		requiresNewArt: true,
		notes: '在专用边缘姿态出现前先临时绑定现有素材。',
	},
] as const satisfies readonly PetActionReviewDefinitionInput[];

export const PET_ACTION_REVIEW_DEFINITIONS: readonly PetActionReviewDefinition[] =
	PET_ACTION_REVIEW_DEFINITION_INPUTS.map(createPetActionReviewDefinition);

const IDLE_BASELINE_REVIEW_ITEM: PetActionReviewCanonicalItem = {
	id: 'idle-baseline',
	label: '默认待机',
	englishName: 'Idle',
	description: '用于动作语意对齐的默认基线，不属于动作提案，也不会改写 canonical action。',
	baseSlot: 'idle',
	baseAssetSrc: PET_ACTION_REVIEW_BASE_SLOTS.idle.assetSrc,
	effectPresets: ['translate-y-bob', 'micro-tilt'],
	durationMs: 2400,
	playbackType: 'loop',
	role: 'system-baseline',
	runtimeRegistered: false,
	deletable: false,
	isFallbackAnchor: true,
	group: 'system',
	requiresNewArt: false,
	notes: '系统默认基线项；保留默认归宿语义，不作为普通动作提案删除。',
};

const RUNTIME_REGISTERED_ACTION_IDS = new Set([
	'soft-breath',
	'paw-tap',
	'stretch-pop',
	'sleepy-float',
	'drowsy-drop',
	'follow-look',
	'edge-peek',
	'peek-out',
	'notice-pop',
	'double-take',
	'expression-pop',
	'expression-singing-pop',
	'expression-crying-pop',
	'expression-angry-pop',
	'expression-happy-pop',
	'expression-sleepy-pop',
	'expression-smug-pop',
	'expression-confused-pop',
	'smug-tilt',
	'panic-shake',
	'stumble-bounce',
	'thinking-tilt',
]);

export const PET_ACTION_REVIEW_CANONICAL_ITEMS: readonly PetActionReviewCanonicalItem[] = [
	IDLE_BASELINE_REVIEW_ITEM,
	...PET_ACTION_REVIEW_DEFINITIONS.map((definition) => ({
		...definition,
		role: 'action-template' as const,
		runtimeRegistered: RUNTIME_REGISTERED_ACTION_IDS.has(definition.id),
		deletable: true,
		isFallbackAnchor: false,
	})),
];

export function getPetActionReviewDefinitionById(
	actionId: string,
): PetActionReviewDefinition | undefined {
	return PET_ACTION_REVIEW_DEFINITIONS.find((action) => action.id === actionId);
}
