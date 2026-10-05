import type { PetActionTemplateDefinitionV1 } from './pet-action-template-types';

type BuiltinInput = Omit<PetActionTemplateDefinitionV1, 'schemaVersion'>;
const definition = (input: BuiltinInput): PetActionTemplateDefinitionV1 => ({
	schemaVersion: 1,
	...input,
	motion: { ...input.motion, effectPresets: [...input.motion.effectPresets] },
});

/** Sole hand-authored source for the portable V1 builtin template definitions. */
export const PET_ACTION_TEMPLATE_BUILTIN_DEFINITIONS: readonly PetActionTemplateDefinitionV1[] = [
	definition({ id: 'idle-baseline', display: { label: '默认待机', englishName: 'Idle', description: '用于动作语意对齐的默认基线，不属于动作提案，也不会改写 canonical action。' }, baseSlot: 'idle', motion: { effectPresets: ['translate-y-bob', 'micro-tilt'], playbackType: 'loop', motionCycleMs: 2400, timingPolicy: 'preset' }, notes: '系统默认基线项；保留默认归宿语义，不作为普通动作提案删除。' }),
	definition({ id: 'soft-breath', display: { label: '轻呼吸', englishName: 'soft breath', description: '用轻微左右晃动和上下起伏营造低存在感的呼吸感。' }, baseSlot: 'idle', motion: { effectPresets: ['translate-y-bob', 'micro-tilt'], playbackType: 'loop', motionCycleMs: 2400, timingPolicy: 'preset' }, notes: '第一轮评审里可安全复用的姿态。' }),
	definition({ id: 'slow-blink', display: { label: '慢眨眼', englishName: 'slow blink', description: '用停顿和眨眼营造安静放松的氛围。' }, baseSlot: 'feedback-shy', motion: { effectPresets: ['soft-opacity-breath', 'freeze-then-release'], playbackType: 'loop', motionCycleMs: 1800, timingPolicy: 'preset' }, notes: '适合直接复用现有的柔和姿态。' }),
	definition({ id: 'sleepy-float', display: { label: '昏昏漂浮', englishName: 'sleepy float', description: '用轻飘飘的节奏表现半睡半醒的漂浮感。' }, baseSlot: 'rest-popsicle', motion: { effectPresets: ['translate-y-bob', 'soft-opacity-breath'], playbackType: 'loop', motionCycleMs: 2600, timingPolicy: 'preset' }, notes: '在专用漂浮姿态出现前先临时绑定现有素材。' }),
	definition({ id: 'peek-out', display: { label: '快乐摇摆', englishName: 'peek out', description: '用轻快的左右摇摆和探头显隐表达好奇、回看或轻快回应。' }, baseSlot: 'feedback-head-pat', motion: { effectPresets: ['peek-hide-reveal', 'micro-tilt'], playbackType: 'once', motionCycleMs: 1500, timingPolicy: 'preset' }, notes: '代表性组合：探头显隐 + 细小歪头；可复用到张望和反馈槽位。' }),
	definition({ id: 'double-take', display: { label: '嘿！', englishName: 'double take', description: '靠快速节奏做出吃惊后再看一眼的反应。' }, baseSlot: 'feedback-phone-call', motion: { effectPresets: ['alert-pop', 'freeze-then-release'], playbackType: 'once', motionCycleMs: 1200, timingPolicy: 'preset' }, notes: '在专用回望姿态出现前先临时绑定现有素材。' }),
	definition({ id: 'expression-pop', display: { label: '强调弹出', englishName: 'accent expression pop', description: '用警觉弹起和轻微缩放强调一次情绪变化。' }, baseSlot: 'expression', motion: { effectPresets: ['alert-pop', 'scale-pulse'], playbackType: 'once', motionCycleMs: 1200, timingPolicy: 'preset' }, notes: '代表性组合：警觉弹起 + 轻微缩放；可复用到醒神和表情槽位。' }),
	definition({ id: 'expression-singing-pop', display: { label: '轻快歪头弹出', englishName: 'bright tilt expression pop', description: '用轻微缩放和细小歪头表达轻快或得意。' }, baseSlot: 'expression-singing', motion: { effectPresets: ['scale-pulse', 'micro-tilt'], playbackType: 'once', motionCycleMs: 1200, timingPolicy: 'preset' }, notes: '代表性组合：轻微缩放 + 细小歪头；可复用到不同表情槽位。' }),
	definition({ id: 'expression-crying-pop', display: { label: '停顿歪头弹出', englishName: 'pause tilt expression pop', description: '用停顿后释放和细小歪头承接难过、困倦或疑惑。' }, baseSlot: 'expression-crying', motion: { effectPresets: ['freeze-then-release', 'micro-tilt'], playbackType: 'once', motionCycleMs: 1400, timingPolicy: 'preset' }, notes: '代表性组合：停顿后释放 + 细小歪头；可复用到不同表情槽位。' }),
	definition({ id: 'expression-angry-pop', display: { label: '强力回弹歪头', englishName: 'strong rebound tilt', description: '用强力回弹和细小歪头表达明确回应或强烈反应。' }, baseSlot: 'expression-angry', motion: { effectPresets: ['alert-pop', 'micro-tilt'], playbackType: 'once', motionCycleMs: 1200, timingPolicy: 'preset' }, notes: '代表性组合：强力回弹 + 细小歪头；可复用到工作、互动和表情槽位。' }),
	definition({ id: 'smug-tilt', display: { label: '轻轻歪头', englishName: 'gentle tilt', description: '用小角度歪头和轻微缩放表达轻柔、俏皮的反馈。' }, baseSlot: 'feedback-shy', motion: { effectPresets: ['micro-tilt', 'scale-pulse'], playbackType: 'loop', motionCycleMs: 1400, timingPolicy: 'preset' }, notes: '当前暂借害羞反馈素材；后续可替换为专用姿态。' }),
	definition({ id: 'notice-pop', display: { label: '注意到你', englishName: 'notice pop', description: '用短促的一拍表现“我注意到你了”。' }, baseSlot: 'feedback-head-pat', motion: { effectPresets: ['alert-pop', 'translate-y-bob'], playbackType: 'once', motionCycleMs: 1100, timingPolicy: 'preset' }, notes: '直接复用现有的反应型姿态。' }),
	definition({ id: 'shy-hide', display: { label: '害羞躲闪', englishName: 'shy hide', description: '像被看见后轻轻缩回去，反应灵敏但不突兀。' }, baseSlot: 'feedback-shy', motion: { effectPresets: ['peek-hide-reveal', 'soft-opacity-breath'], playbackType: 'loop', motionCycleMs: 1400, timingPolicy: 'preset' }, notes: '和现有害羞姿态的匹配度已经足够高。' }),
	definition({ id: 'tiny-wave', display: { label: '小小挥手', englishName: 'tiny wave', description: '用很小的挥手动作表达友好问候。' }, baseSlot: 'feedback-phone-call', motion: { effectPresets: ['scale-pulse', 'micro-tilt'], playbackType: 'once', motionCycleMs: 1300, timingPolicy: 'preset' }, notes: '在专用挥手姿态出现前先临时绑定现有素材。' }),
	definition({ id: 'thinking-tilt', display: { label: '思考歪头', englishName: 'thinking tilt', description: '聊天等待模型回复时，用细小歪头和轻呼吸表达正在思考。' }, baseSlot: 'feedback-thinking', motion: { effectPresets: ['micro-tilt', 'soft-opacity-breath'], playbackType: 'loop', motionCycleMs: 1800, timingPolicy: 'preset' }, notes: '直接绑定小 Z 的思考反馈素材。' }),
	definition({ id: 'loading-sway', display: { label: '加载摇摆', englishName: 'loading sway', description: '轻微摇摆一下，像低优先级等待中的小动作。' }, baseSlot: 'idle', motion: { effectPresets: ['translate-y-bob', 'soft-opacity-breath'], playbackType: 'loop', motionCycleMs: 2100, timingPolicy: 'preset' }, notes: '重点是轻，不要像真的打断工作。' }),
] satisfies readonly PetActionTemplateDefinitionV1[];

export type PetActionTemplateBuiltinId = (typeof PET_ACTION_TEMPLATE_BUILTIN_DEFINITIONS)[number]['id'];
