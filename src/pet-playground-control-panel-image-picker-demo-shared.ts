import type { PetVisualSlot } from './pet-appearance';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

type PlaygroundComparisonPattern = 'drill-in' | 'side-slide';
type PlaygroundStateGroupId = 'idle' | 'free-activity' | 'user-feedback' | 'working';
type PlaygroundItemOrigin = 'system' | 'user';

interface PlaygroundLibraryItem {
	id: string;
	slot: PetVisualSlot;
	label: string;
	note: string;
	origin: PlaygroundItemOrigin;
	src: string;
}

interface PlaygroundActionGroup {
	slot: PetVisualSlot;
	name: string;
	description: string;
	defaultItemId: string;
	itemIds: readonly string[];
}

interface PlaygroundStateGroup {
	id: PlaygroundStateGroupId;
	name: string;
	description: string;
	ruleSummary: string;
	actionGroups: readonly PlaygroundActionGroup[];
}

interface PlaygroundDemoState {
	activeGroupId: PlaygroundStateGroupId | null;
	activePickerSlot: PetVisualSlot | null;
	pickerSearchQuery: string;
	pickerCurrentItemId: string | null;
	appliedItemIdBySlot: Record<PetVisualSlot, string>;
}

interface PlaygroundFactoryOptions {
	id: string;
	label: string;
	description: string;
	pattern: PlaygroundComparisonPattern;
}

function createMockImage(label: string, accent: string, tint: string): string {
	const svg = `
		<svg xmlns="http://www.w3.org/2000/svg" width="320" height="360" viewBox="0 0 320 360" fill="none">
			<rect width="320" height="360" rx="40" fill="#F5F5F7" />
			<rect x="24" y="24" width="272" height="312" rx="28" fill="${tint}" />
			<circle cx="160" cy="126" r="58" fill="#FFFFFF" fill-opacity="0.78" />
			<path d="M102 250C102 209.131 128.863 176 162 176C195.137 176 222 209.131 222 250V286H102V250Z" fill="#FFFFFF" fill-opacity="0.92" />
			<path d="M124 94C135.333 77.333 147.333 69 160 69C172.667 69 184.667 77.333 196 94" stroke="${accent}" stroke-width="10" stroke-linecap="round" />
			<rect x="72" y="300" width="176" height="24" rx="12" fill="${accent}" fill-opacity="0.16" />
			<text x="160" y="318" text-anchor="middle" fill="#1D1D1F" font-family="SF Pro Text, SF Pro Display, Helvetica Neue, Arial, sans-serif" font-size="16" font-weight="600">${label}</text>
		</svg>
	`;

	return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg.replace(/\n\s*/g, ''))}`;
}

const PLAYGROUND_LIBRARY_ITEMS: readonly PlaygroundLibraryItem[] = [
	{
		id: 'system-idle-classic',
		slot: 'idle',
		label: '静息 / 系统',
		note: '默认的终端静息姿态',
		origin: 'system',
		src: createMockImage('静息', '#0071E3', '#E7F1FF'),
	},
	{
		id: 'user-late-night-idle',
		slot: 'idle',
		label: '深夜静息',
		note: '用户上传的静息态候选',
		origin: 'user',
		src: createMockImage('深夜', '#5E5CE6', '#EFEAFF'),
	},
	{
		id: 'system-working-laptop',
		slot: 'working',
		label: '工作 / 系统',
		note: '默认的工作态循环',
		origin: 'system',
		src: createMockImage('工作', '#0071E3', '#E9F7F3'),
	},
	{
		id: 'user-focus-desk',
		slot: 'working',
		label: '专注书桌',
		note: '用户上传的工作态替代图',
		origin: 'user',
		src: createMockImage('专注', '#0F766E', '#E6F6F1'),
	},
	{
		id: 'system-rest-phone-card',
		slot: 'rest-phone',
		label: '手机姿态 / 系统',
		note: '默认的自由活动手机姿态',
		origin: 'system',
		src: createMockImage('手机', '#0071E3', '#E7F1FF'),
	},
	{
		id: 'user-moonwave-phone',
		slot: 'rest-phone',
		label: '月夜手机',
		note: '更柔和的自由活动手机姿态',
		origin: 'user',
		src: createMockImage('月夜', '#8E44AD', '#F3E9FA'),
	},
	{
		id: 'system-rest-tiptoe-classic',
		slot: 'rest-tiptoe',
		label: '踮脚 / 系统',
		note: '默认的踮脚动作组素材',
		origin: 'system',
		src: createMockImage('踮脚', '#0071E3', '#E8F5FF'),
	},
	{
		id: 'user-cloud-tiptoe',
		slot: 'rest-tiptoe',
		label: '云朵踮脚',
		note: '用户上传的踮脚替代图',
		origin: 'user',
		src: createMockImage('云朵', '#4C7FD1', '#EAF1FC'),
	},
	{
		id: 'system-rest-popsicle-classic',
		slot: 'rest-popsicle',
		label: '冰棍 / 系统',
		note: '默认的冰棍动作组素材',
		origin: 'system',
		src: createMockImage('冰棍', '#0071E3', '#FFF1E4'),
	},
	{
		id: 'user-citrus-popsicle',
		slot: 'rest-popsicle',
		label: '柑橘冰棍',
		note: '用户上传的冰棍变体',
		origin: 'user',
		src: createMockImage('柑橘', '#E67E22', '#FFF3E7'),
	},
	{
		id: 'system-rest-looking-classic',
		slot: 'rest-looking',
		label: '张望 / 系统',
		note: '默认的张望动作组素材',
		origin: 'system',
		src: createMockImage('张望', '#0071E3', '#EEF2FF'),
	},
	{
		id: 'user-window-looking',
		slot: 'rest-looking',
		label: '窗边张望',
		note: '用户上传的张望替代图',
		origin: 'user',
		src: createMockImage('窗边', '#5B6EE1', '#EEF1FF'),
	},
	{
		id: 'system-feedback-head-pat-classic',
		slot: 'feedback-head-pat',
		label: '摸头反馈 / 系统',
		note: '默认的摸头反馈动作',
		origin: 'system',
		src: createMockImage('摸头', '#0071E3', '#EAF5FF'),
	},
	{
		id: 'user-gentle-pat',
		slot: 'feedback-head-pat',
		label: '轻柔摸头',
		note: '更轻柔的摸头反馈替代图',
		origin: 'user',
		src: createMockImage('轻柔', '#F2994A', '#FFF2E8'),
	},
	{
		id: 'system-feedback-shy-classic',
		slot: 'feedback-shy',
		label: '害羞反馈 / 系统',
		note: '默认的害羞反馈动作',
		origin: 'system',
		src: createMockImage('害羞', '#0071E3', '#FFEAF2'),
	},
	{
		id: 'user-soft-blush',
		slot: 'feedback-shy',
		label: '轻红脸颊',
		note: '用户上传的害羞反馈替代图',
		origin: 'user',
		src: createMockImage('脸红', '#D85A8C', '#FFF0F5'),
	},
	{
		id: 'system-feedback-phone-call-classic',
		slot: 'feedback-phone-call',
		label: '电话反馈 / 系统',
		note: '默认的电话反馈动作',
		origin: 'system',
		src: createMockImage('电话', '#0071E3', '#E8F7F6'),
	},
	{
		id: 'user-night-call',
		slot: 'feedback-phone-call',
		label: '夜间来电',
		note: '用户上传的电话反馈替代图',
		origin: 'user',
		src: createMockImage('夜电', '#147A7E', '#E9F9F8'),
	},
] as const;

const PLAYGROUND_LIBRARY_ITEM_MAP = new Map(
	PLAYGROUND_LIBRARY_ITEMS.map((item) => [item.id, item]),
);

const PLAYGROUND_STATE_GROUPS: readonly PlaygroundStateGroup[] = [
	{
		id: 'idle',
		name: '静息状态组',
		description: '桌宠的默认归位状态。',
		ruleSummary: '其他状态结束后默认回到这里。',
		actionGroups: [
			{
				slot: 'idle',
				name: '默认动作组',
				description: '静息状态的默认展示动作。',
				defaultItemId: 'system-idle-classic',
				itemIds: ['user-late-night-idle', 'system-idle-classic'],
			},
		],
	},
	{
		id: 'free-activity',
		name: '自由活动状态组',
		description: '空闲后随机触发的轻动作集合。',
		ruleSummary: '空闲后触发，随机选择动作组，再回到静息态。',
		actionGroups: [
			{
				slot: 'rest-phone',
				name: '手机动作组',
				description: '自由活动中的拿手机表现。',
				defaultItemId: 'system-rest-phone-card',
				itemIds: ['user-moonwave-phone', 'system-rest-phone-card'],
			},
			{
				slot: 'rest-tiptoe',
				name: '踮脚动作组',
				description: '自由活动中的踮脚表现。',
				defaultItemId: 'system-rest-tiptoe-classic',
				itemIds: ['user-cloud-tiptoe', 'system-rest-tiptoe-classic'],
			},
			{
				slot: 'rest-popsicle',
				name: '冰棍动作组',
				description: '自由活动中的吃冰棍表现。',
				defaultItemId: 'system-rest-popsicle-classic',
				itemIds: ['user-citrus-popsicle', 'system-rest-popsicle-classic'],
			},
			{
				slot: 'rest-looking',
				name: '张望动作组',
				description: '自由活动中的四处张望表现。',
				defaultItemId: 'system-rest-looking-classic',
				itemIds: ['user-window-looking', 'system-rest-looking-classic'],
			},
		],
	},
	{
		id: 'user-feedback',
		name: '用户反馈状态组',
		description: '由用户交互直接触发的反馈动作集合。',
		ruleSummary: '可打断当前状态，结束后回到原状态。',
		actionGroups: [
			{
				slot: 'feedback-head-pat',
				name: '摸头反馈组',
				description: '用户触发摸头反馈时使用的动作。',
				defaultItemId: 'system-feedback-head-pat-classic',
				itemIds: ['user-gentle-pat', 'system-feedback-head-pat-classic'],
			},
			{
				slot: 'feedback-shy',
				name: '害羞反馈组',
				description: '用户触发害羞反馈时使用的动作。',
				defaultItemId: 'system-feedback-shy-classic',
				itemIds: ['user-soft-blush', 'system-feedback-shy-classic'],
			},
			{
				slot: 'feedback-phone-call',
				name: '电话反馈组',
				description: '用户触发电话反馈时使用的动作。',
				defaultItemId: 'system-feedback-phone-call-classic',
				itemIds: ['user-night-call', 'system-feedback-phone-call-classic'],
			},
		],
	},
	{
		id: 'working',
		name: '工作状态组',
		description: '预留给工作中的桌宠表现。',
		ruleSummary: '由外部工作信号驱动。',
		actionGroups: [
			{
				slot: 'working',
				name: '工作动作组',
				description: '桌宠进入工作状态时使用的展示动作。',
				defaultItemId: 'system-working-laptop',
				itemIds: ['user-focus-desk', 'system-working-laptop'],
			},
		],
	},
] as const;

function createInitialAppliedItemIds(): Record<PetVisualSlot, string> {
	return {
		idle: 'system-idle-classic',
		working: 'system-working-laptop',
		'rest-phone': 'user-moonwave-phone',
		'rest-tiptoe': 'system-rest-tiptoe-classic',
		'rest-popsicle': 'system-rest-popsicle-classic',
		'rest-looking': 'system-rest-looking-classic',
		'feedback-head-pat': 'system-feedback-head-pat-classic',
		'feedback-shy': 'system-feedback-shy-classic',
		'feedback-phone-call': 'system-feedback-phone-call-classic',
	};
}

function createInitialState(): PlaygroundDemoState {
	return {
		activeGroupId: null,
		activePickerSlot: null,
		pickerSearchQuery: '',
		pickerCurrentItemId: null,
		appliedItemIdBySlot: createInitialAppliedItemIds(),
	};
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function getStateGroup(groupId: PlaygroundStateGroupId): PlaygroundStateGroup {
	const group = PLAYGROUND_STATE_GROUPS.find((candidate) => candidate.id === groupId);

	if (!group) {
		throw new Error(`Unknown playground state group: ${groupId}`);
	}

	return group;
}

function getActionGroup(slot: PetVisualSlot): PlaygroundActionGroup {
	for (const group of PLAYGROUND_STATE_GROUPS) {
		const actionGroup = group.actionGroups.find((candidate) => candidate.slot === slot);

		if (actionGroup) {
			return actionGroup;
		}
	}

	throw new Error(`Unknown playground slot: ${slot}`);
}

function getItem(itemId: string): PlaygroundLibraryItem {
	const item = PLAYGROUND_LIBRARY_ITEM_MAP.get(itemId);

	if (!item) {
		throw new Error(`Unknown playground library item: ${itemId}`);
	}

	return item;
}

function getAppliedItem(slot: PetVisualSlot, state: PlaygroundDemoState): PlaygroundLibraryItem {
	return getItem(state.appliedItemIdBySlot[slot]);
}

function isSlotCustom(slot: PetVisualSlot, state: PlaygroundDemoState): boolean {
	const actionGroup = getActionGroup(slot);
	return state.appliedItemIdBySlot[slot] !== actionGroup.defaultItemId;
}

function resolveOverrideCount(group: PlaygroundStateGroup, state: PlaygroundDemoState): number {
	return group.actionGroups.filter((actionGroup) => isSlotCustom(actionGroup.slot, state)).length;
}

function resolvePickerItems(slot: PetVisualSlot, searchQuery: string): PlaygroundLibraryItem[] {
	const normalizedQuery = searchQuery.trim().toLowerCase();
	const items = getActionGroup(slot).itemIds.map((itemId) => getItem(itemId));

	if (normalizedQuery.length === 0) {
		return items;
	}

	return items.filter((item) => {
		const haystack = `${item.label} ${item.note}`.toLowerCase();
		return haystack.includes(normalizedQuery);
	});
}

function resolvePickerCurrentItemId(
	slot: PetVisualSlot,
	state: PlaygroundDemoState,
	visibleItems: readonly PlaygroundLibraryItem[],
): string | null {
	if (
		state.pickerCurrentItemId &&
		visibleItems.some((item) => item.id === state.pickerCurrentItemId)
	) {
		return state.pickerCurrentItemId;
	}

	const appliedItemId = state.appliedItemIdBySlot[slot];
	if (visibleItems.some((item) => item.id === appliedItemId)) {
		return null;
	}

	return null;
}

function resetPickerState(state: PlaygroundDemoState): void {
	state.activePickerSlot = null;
	state.pickerSearchQuery = '';
	state.pickerCurrentItemId = null;
}

function renderGroupCard(group: PlaygroundStateGroup, state: PlaygroundDemoState): string {
	const overrideCount = resolveOverrideCount(group, state);

	return `
		<button
			class="pet-playground-control-panel-demo__group-card"
			type="button"
			data-playground-control-group-card="${group.id}"
		>
			<span class="pet-playground-control-panel-demo__group-card-copy">
				<span class="pet-playground-control-panel-demo__eyebrow">状态组</span>
				<strong>${group.name}</strong>
				<span>${group.description}</span>
			</span>
			<span class="pet-playground-control-panel-demo__group-card-meta">
				<span>${group.actionGroups.length} 个动作组</span>
				<span>${overrideCount === 0 ? '默认素材' : `${overrideCount} 个覆盖`}</span>
			</span>
		</button>
	`.trim();
}

function renderSlotCard(actionGroup: PlaygroundActionGroup, state: PlaygroundDemoState): string {
	const appliedItem = getAppliedItem(actionGroup.slot, state);
	const statusLabel = isSlotCustom(actionGroup.slot, state) ? '自定义' : '默认';

	return `
		<article
			class="pet-playground-control-panel-demo__slot-card"
			data-playground-control-slot-card="${actionGroup.slot}"
		>
			<div class="pet-playground-control-panel-demo__slot-preview">
				<img src="${appliedItem.src}" alt="${escapeHtml(appliedItem.label)}" />
			</div>
			<div class="pet-playground-control-panel-demo__slot-copy">
				<p class="pet-playground-control-panel-demo__eyebrow">槽位选图</p>
				<h4>${actionGroup.name}</h4>
				<p>${actionGroup.description}</p>
			</div>
			<div class="pet-playground-control-panel-demo__slot-summary">
				<span
					class="pet-playground-control-panel-demo__slot-status"
					data-playground-control-slot-status="${actionGroup.slot}"
				>${statusLabel}</span>
				<p>
					当前应用 ·
					<strong data-playground-control-slot-applied-label="${actionGroup.slot}">${appliedItem.label}</strong>
				</p>
			</div>
			<div class="pet-playground-control-panel-demo__slot-actions">
				<button
					class="pet-console-button pet-console-button--primary"
					type="button"
					data-playground-control-open-picker="${actionGroup.slot}"
				>
					打开选图器
				</button>
				<button
					class="pet-console-button pet-console-button--ghost"
					type="button"
					data-playground-control-reset-slot="${actionGroup.slot}"
					${isSlotCustom(actionGroup.slot, state) ? '' : 'disabled'}
				>
					恢复默认
				</button>
			</div>
		</article>
	`.trim();
}

function renderPickerItem(
	item: PlaygroundLibraryItem,
	currentItemId: string | null,
	appliedItemId: string,
): string {
	const isCurrent = item.id === currentItemId;
	const isApplied = item.id === appliedItemId;

	return `
		<button
			class="pet-playground-control-panel-demo__picker-item"
			type="button"
			data-playground-control-picker-item="${item.id}"
			data-playground-control-picker-item-current="${isCurrent ? 'true' : 'false'}"
			data-playground-control-picker-item-applied="${isApplied ? 'true' : 'false'}"
		>
			<span class="pet-playground-control-panel-demo__picker-preview">
				<img src="${item.src}" alt="${escapeHtml(item.label)}" />
			</span>
			<span class="pet-playground-control-panel-demo__picker-copy">
				<strong>${item.label}</strong>
				<small>${item.origin === 'user' ? '用户图库' : '系统图库'}</small>
			</span>
			<span class="pet-playground-control-panel-demo__picker-markers">
				<span
					class="pet-playground-control-panel-demo__picker-marker"
					data-playground-control-marker="current"
					${isCurrent ? '' : 'hidden'}
				>
					当前查看
				</span>
				<span
					class="pet-playground-control-panel-demo__picker-marker"
					data-playground-control-marker="applied"
					${isApplied ? '' : 'hidden'}
				>
					已应用
				</span>
			</span>
		</button>
	`.trim();
}

function renderPickerSurface(slot: PetVisualSlot, state: PlaygroundDemoState): string {
	const actionGroup = getActionGroup(slot);
	const visibleItems = resolvePickerItems(slot, state.pickerSearchQuery);
	const currentItemId = resolvePickerCurrentItemId(slot, state, visibleItems);
	const appliedItemId = state.appliedItemIdBySlot[slot];

	return `
		<section
			class="pet-playground-control-panel-demo__picker-surface"
			data-playground-control-picker
			data-playground-control-picker-slot="${slot}"
		>
			<div class="pet-playground-control-panel-demo__picker-header">
				<div>
					<p class="pet-playground-control-panel-demo__eyebrow">槽位选图</p>
					<h3>${actionGroup.name}</h3>
					<p>${actionGroup.description} 搜索只会过滤当前槽位可用的模拟素材。</p>
				</div>
				<button
					class="pet-console-button pet-console-button--ghost"
					type="button"
					data-playground-control-close-picker
				>
					关闭
				</button>
			</div>
			<label class="pet-playground-control-panel-demo__picker-search">
				<span>搜索</span>
				<input
					data-playground-control-picker-search
					type="search"
					placeholder="搜索当前槽位的模拟素材"
					value="${escapeHtml(state.pickerSearchQuery)}"
					autocomplete="off"
					spellcheck="false"
				/>
			</label>
			<div class="pet-playground-control-panel-demo__picker-items">
				${visibleItems.length > 0
					? visibleItems
						.map((item) => renderPickerItem(item, currentItemId, appliedItemId))
						.join('')
					: '<div class="pet-playground-control-panel-demo__picker-empty">当前槽位没有匹配项。</div>'}
			</div>
		</section>
	`.trim();
}

function renderPickerItemsMarkup(slot: PetVisualSlot, state: PlaygroundDemoState): string {
	const visibleItems = resolvePickerItems(slot, state.pickerSearchQuery);
	const currentItemId = resolvePickerCurrentItemId(slot, state, visibleItems);
	const appliedItemId = state.appliedItemIdBySlot[slot];

	return visibleItems.length > 0
		? visibleItems.map((item) => renderPickerItem(item, currentItemId, appliedItemId)).join('')
		: '<div class="pet-playground-control-panel-demo__picker-empty">当前槽位没有匹配项。</div>';
}

function renderOverview(pattern: PlaygroundComparisonPattern, state: PlaygroundDemoState): string {
	const compareCopy =
		pattern === 'drill-in'
			? '版本 A 会继续下钻到独立选图页面，让动作组列表先占满视线，再做选择。'
			: '版本 B 会保留动作组列表，并从右侧滑出选图面板，方便更快比较。';

	return `
		<div class="pet-playground-control-panel-demo__overview" data-playground-control-overview>
			<div class="pet-playground-control-panel-demo__summary">
				<p class="pet-playground-control-panel-demo__eyebrow">素材总览</p>
				<h3>先从终端状态组开始，再比较选图器如何进入。</h3>
				<p>${compareCopy}</p>
			</div>
			<div class="pet-playground-control-panel-demo__group-grid">
				${PLAYGROUND_STATE_GROUPS.map((group) => renderGroupCard(group, state)).join('')}
			</div>
		</div>
	`.trim();
}

function renderDrillInDetail(group: PlaygroundStateGroup, state: PlaygroundDemoState): string {
	if (state.activePickerSlot) {
		return `
			<div
				class="pet-playground-control-panel-demo__detail-shell"
				data-playground-control-group-detail="${group.id}"
			>
			<div class="pet-playground-control-panel-demo__detail-header">
				<button
					class="pet-console-button pet-console-button--ghost"
					type="button"
					data-playground-control-back-to-overview
				>
					返回
				</button>
				<div class="pet-playground-control-panel-demo__detail-copy">
					<p class="pet-playground-control-panel-demo__eyebrow">状态组详情</p>
					<h3>${group.name}</h3>
					<p>${group.ruleSummary}</p>
				</div>
				</div>
				<div
					class="pet-playground-control-panel-demo__picker-page"
					data-playground-control-picker-page="${state.activePickerSlot}"
				>
					${renderPickerSurface(state.activePickerSlot, state)}
				</div>
			</div>
		`.trim();
	}

	return `
		<div
			class="pet-playground-control-panel-demo__detail-shell"
			data-playground-control-group-detail="${group.id}"
		>
			<div class="pet-playground-control-panel-demo__detail-header">
				<button
					class="pet-console-button pet-console-button--ghost"
					type="button"
					data-playground-control-back-to-overview
				>
					返回
				</button>
				<div class="pet-playground-control-panel-demo__detail-copy">
					<p class="pet-playground-control-panel-demo__eyebrow">状态组详情</p>
					<h3>${group.name}</h3>
					<p>${group.description} 当前版本把选图器作为子页面继续向里下钻。</p>
				</div>
			</div>
			<div class="pet-playground-control-panel-demo__slot-list">
				${group.actionGroups.map((actionGroup) => renderSlotCard(actionGroup, state)).join('')}
			</div>
		</div>
	`.trim();
}

function renderSideSlideDetail(group: PlaygroundStateGroup, state: PlaygroundDemoState): string {
	return `
		<div
			class="pet-playground-control-panel-demo__detail-shell"
			data-playground-control-group-detail="${group.id}"
		>
			<div class="pet-playground-control-panel-demo__detail-header">
				<button
					class="pet-console-button pet-console-button--ghost"
					type="button"
					data-playground-control-back-to-overview
				>
					返回
				</button>
				<div class="pet-playground-control-panel-demo__detail-copy">
					<p class="pet-playground-control-panel-demo__eyebrow">状态组详情</p>
					<h3>${group.name}</h3>
					<p>${group.description} 当前版本保留动作组列表，并把选图器作为右侧比对面板滑出。</p>
				</div>
			</div>
			<div class="pet-playground-control-panel-demo__detail-layout">
				<div class="pet-playground-control-panel-demo__slot-list">
					${group.actionGroups.map((actionGroup) => renderSlotCard(actionGroup, state)).join('')}
				</div>
				${state.activePickerSlot
					? `
						<aside
							class="pet-playground-control-panel-demo__picker-panel"
							data-playground-control-picker-side-panel="${state.activePickerSlot}"
						>
							${renderPickerSurface(state.activePickerSlot, state)}
						</aside>
					`.trim()
					: `
						<aside class="pet-playground-control-panel-demo__compare-note">
							<p class="pet-playground-control-panel-demo__eyebrow">对比说明</p>
							<h4>打开任意槽位的选图器，同时保留动作组列表以便比较。</h4>
							<p>适合需要一边看总览上下文、一边搜索候选素材的情况。</p>
						</aside>
					`.trim()}
			</div>
		</div>
	`.trim();
}

function renderSurfaceMarkup(
	pattern: PlaygroundComparisonPattern,
	state: PlaygroundDemoState,
): string {
	if (!state.activeGroupId) {
		return renderOverview(pattern, state);
	}

	const group = getStateGroup(state.activeGroupId);
	return pattern === 'drill-in' ? renderDrillInDetail(group, state) : renderSideSlideDetail(group, state);
}

function syncPickerMarkerState(
	surface: HTMLElement,
	state: PlaygroundDemoState,
): void {
	if (!state.activePickerSlot) {
		return;
	}

	const visibleItems = resolvePickerItems(state.activePickerSlot, state.pickerSearchQuery);
	const currentItemId = resolvePickerCurrentItemId(state.activePickerSlot, state, visibleItems);
	const appliedItemId = state.appliedItemIdBySlot[state.activePickerSlot];

	for (const item of surface.querySelectorAll<HTMLButtonElement>('[data-playground-control-picker-item]')) {
		const itemId = item.dataset.playgroundControlPickerItem;
		const isCurrent = itemId === currentItemId;
		const isApplied = itemId === appliedItemId;

		item.dataset.playgroundControlPickerItemCurrent = isCurrent ? 'true' : 'false';
		item.dataset.playgroundControlPickerItemApplied = isApplied ? 'true' : 'false';

		const currentMarker = item.querySelector<HTMLElement>('[data-playground-control-marker="current"]');
		const appliedMarker = item.querySelector<HTMLElement>('[data-playground-control-marker="applied"]');

		if (currentMarker) {
			if (isCurrent) {
				currentMarker.removeAttribute('hidden');
			} else {
				currentMarker.setAttribute('hidden', '');
			}
		}

		if (appliedMarker) {
			if (isApplied) {
				appliedMarker.removeAttribute('hidden');
			} else {
				appliedMarker.setAttribute('hidden', '');
			}
		}
	}
}

function syncPickerResults(surface: HTMLElement, state: PlaygroundDemoState): void {
	if (!state.activePickerSlot) {
		return;
	}

	const itemsContainer = surface.querySelector<HTMLElement>('.pet-playground-control-panel-demo__picker-items');
	if (!itemsContainer) {
		return;
	}

	itemsContainer.innerHTML = renderPickerItemsMarkup(state.activePickerSlot, state);
	syncPickerMarkerState(surface, state);
}

export function createPetPlaygroundControlPanelImagePickerDemo(
	options: PlaygroundFactoryOptions,
): PetPlaygroundDemoDefinition {
	const { id, label, description, pattern } = options;

	return {
		id,
		label,
		description,
		render: () => `
			<section
				class="pet-playground-demo pet-playground-control-panel-demo pet-playground-control-panel-demo--${pattern}"
				data-playground-control-panel-demo="${pattern}"
			>
				<p class="pet-playground-demo__eyebrow">试验场演示</p>
				<h2 class="pet-playground-demo__title">${label}</h2>
				<p class="pet-playground-demo__copy">${description}</p>
				<div class="pet-playground-control-panel-demo__surface" data-playground-control-surface></div>
			</section>
		`.trim(),
		setup: (container) => {
			const surface = container.querySelector<HTMLElement>('[data-playground-control-surface]');

			if (!surface) {
				throw new Error('Control-panel image-picker playground demo failed to mount');
			}

			const state = createInitialState();

			const renderSurface = (): void => {
				surface.innerHTML = renderSurfaceMarkup(pattern, state);
				syncPickerMarkerState(surface, state);
			};

			const handleClick = (event: Event): void => {
				const target = event.target;
				if (!(target instanceof HTMLElement)) {
					return;
				}

				const pickerItem = target.closest<HTMLElement>('[data-playground-control-picker-item]');
				if (pickerItem && state.activePickerSlot) {
					const itemId = pickerItem.dataset.playgroundControlPickerItem;
					if (!itemId) {
						return;
					}

					state.appliedItemIdBySlot[state.activePickerSlot] = itemId;
					resetPickerState(state);
					renderSurface();
					return;
				}

				const closePickerAction = target.closest<HTMLElement>('[data-playground-control-close-picker]');
				if (closePickerAction) {
					resetPickerState(state);
					renderSurface();
					return;
				}

				const backAction = target.closest<HTMLElement>('[data-playground-control-back-to-overview]');
				if (backAction) {
					state.activeGroupId = null;
					resetPickerState(state);
					renderSurface();
					return;
				}

				const openPickerAction = target.closest<HTMLElement>('[data-playground-control-open-picker]');
				if (openPickerAction) {
					const slot = openPickerAction.dataset.playgroundControlOpenPicker as PetVisualSlot | undefined;
					if (!slot) {
						return;
					}

					state.activePickerSlot = slot;
					state.pickerSearchQuery = '';
					state.pickerCurrentItemId = null;
					renderSurface();
					return;
				}

				const resetSlotAction = target.closest<HTMLElement>('[data-playground-control-reset-slot]');
				if (resetSlotAction) {
					const slot = resetSlotAction.dataset.playgroundControlResetSlot as PetVisualSlot | undefined;
					if (!slot) {
						return;
					}

					state.appliedItemIdBySlot[slot] = getActionGroup(slot).defaultItemId;
					state.pickerCurrentItemId = null;
					renderSurface();
					return;
				}

				const groupCard = target.closest<HTMLElement>('[data-playground-control-group-card]');
				if (groupCard) {
					const groupId = groupCard.dataset.playgroundControlGroupCard as
						| PlaygroundStateGroupId
						| undefined;
					if (!groupId) {
						return;
					}

					state.activeGroupId = groupId;
					resetPickerState(state);
					renderSurface();
				}
			};

			const handleInput = (event: Event): void => {
				const target = event.target;
				if (!(target instanceof HTMLInputElement)) {
					return;
				}

				if (!target.matches('[data-playground-control-picker-search]')) {
					return;
				}

				state.pickerSearchQuery = target.value;
				state.pickerCurrentItemId = null;
				syncPickerResults(surface, state);
			};

			const handleFocusIn = (event: FocusEvent): void => {
				const target = event.target;
				if (!(target instanceof HTMLElement)) {
					return;
				}

				const pickerItem = target.closest<HTMLElement>('[data-playground-control-picker-item]');
				if (!pickerItem) {
					return;
				}

				state.pickerCurrentItemId = pickerItem.dataset.playgroundControlPickerItem ?? null;
				syncPickerMarkerState(surface, state);
			};

			const handleFocusOut = (event: FocusEvent): void => {
				const target = event.target;
				if (!(target instanceof HTMLElement)) {
					return;
				}

				if (!target.closest('[data-playground-control-picker-item]')) {
					return;
				}

				const relatedTarget = event.relatedTarget;
				if (
					relatedTarget instanceof HTMLElement &&
					relatedTarget.closest('[data-playground-control-picker-item]')
				) {
					return;
				}

				state.pickerCurrentItemId = null;
				syncPickerMarkerState(surface, state);
			};

			const handleMouseOver = (event: MouseEvent): void => {
				const target = event.target;
				if (!(target instanceof HTMLElement)) {
					return;
				}

				const pickerItem = target.closest<HTMLElement>('[data-playground-control-picker-item]');
				if (!pickerItem) {
					return;
				}

				state.pickerCurrentItemId = pickerItem.dataset.playgroundControlPickerItem ?? null;
				syncPickerMarkerState(surface, state);
			};

			const handleMouseOut = (event: MouseEvent): void => {
				const target = event.target;
				if (!(target instanceof HTMLElement)) {
					return;
				}

				const pickerItem = target.closest<HTMLElement>('[data-playground-control-picker-item]');
				if (!pickerItem) {
					return;
				}

				const relatedTarget = event.relatedTarget;
				if (relatedTarget instanceof Node && pickerItem.contains(relatedTarget)) {
					return;
				}

				state.pickerCurrentItemId = null;
				syncPickerMarkerState(surface, state);
			};

			surface.addEventListener('click', handleClick);
			surface.addEventListener('input', handleInput);
			surface.addEventListener('focusin', handleFocusIn);
			surface.addEventListener('focusout', handleFocusOut);
			surface.addEventListener('mouseover', handleMouseOver);
			surface.addEventListener('mouseout', handleMouseOut);

			renderSurface();

			return () => {
				surface.removeEventListener('click', handleClick);
				surface.removeEventListener('input', handleInput);
				surface.removeEventListener('focusin', handleFocusIn);
				surface.removeEventListener('focusout', handleFocusOut);
				surface.removeEventListener('mouseover', handleMouseOver);
				surface.removeEventListener('mouseout', handleMouseOut);
			};
		},
	};
}
