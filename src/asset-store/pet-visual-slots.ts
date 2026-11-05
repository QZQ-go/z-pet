import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from './pet-bundled-assets';

/** Stable visual-slot facts shared by appearance and action-template layers. */
export type PetVisualSlot =
	| 'idle'
	| 'working'
	| 'free-activity'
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


export interface PetVisualSlotMetadata {
	readonly id: PetVisualSlot;
	readonly label: string;
	readonly englishName: string;
	readonly assetSrc: string;
}

export const PET_VISUAL_SLOTS = {
	idle: { id: 'idle', label: '待机', englishName: 'Idle', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle },
	working: { id: 'working', label: '工作中', englishName: 'Working', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES.working },
	'free-activity': { id: 'free-activity', label: '自由活动动作', englishName: 'Free Activity', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['free-activity'] },
	'feedback-head-pat': { id: 'feedback-head-pat', label: '摸头反馈', englishName: 'Head Pat Response', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-head-pat'] },
	'feedback-shy': { id: 'feedback-shy', label: '害羞反馈', englishName: 'Shy Response', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-shy'] },
	'feedback-phone-call': { id: 'feedback-phone-call', label: '来电反馈', englishName: 'Phone Call Response', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-phone-call'] },
	'feedback-thinking': { id: 'feedback-thinking', label: '思考反馈', englishName: 'Thinking Response', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['feedback-thinking'] },
	expression: { id: 'expression', label: '星星眼表情', englishName: 'Expression', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES.expression },
	'expression-singing': { id: 'expression-singing', label: '唱歌表情', englishName: 'Singing Expression', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-singing'] },
	'expression-crying': { id: 'expression-crying', label: '大哭表情', englishName: 'Crying Expression', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-crying'] },
	'expression-angry': { id: 'expression-angry', label: '生气表情', englishName: 'Angry Expression', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-angry'] },
	'expression-happy': { id: 'expression-happy', label: '开心表情', englishName: 'Happy Expression', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-happy'] },
	'expression-sleepy': { id: 'expression-sleepy', label: '困倦表情', englishName: 'Sleepy Expression', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-sleepy'] },
	'expression-smug': { id: 'expression-smug', label: '得意表情', englishName: 'Smug Expression', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-smug'] },
	'expression-confused': { id: 'expression-confused', label: '疑惑表情', englishName: 'Confused Expression', assetSrc: DEFAULT_BUNDLED_PET_ASSET_SOURCES['expression-confused'] },
} as const satisfies Record<PetVisualSlot, PetVisualSlotMetadata>;

export function isPetVisualSlot(value: unknown): value is PetVisualSlot {
	return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PET_VISUAL_SLOTS, value);
}
