import { open as openDirectoryDialog } from '@tauri-apps/plugin-dialog';
import type { PetConsoleToastController } from './pet-console-toast';
import { escapeHtml } from './rendering';
import { PET_CONSOLE_UI_CLASSES as ui } from './ui-classes';
import {
	type PetSkillImportMode,
	type PetSkillRegistrySnapshot,
	type PetSkillRegistrySkill,
	type PetSkillSourceKind,
} from '../skills/pet-skill-contract';
import type { PetSkillRegistryClient } from '../skills/pet-skill-registry-client';
import { resolvePetSkillDisplay } from '../skills/pet-skill-display';
import { createSelectMenuController, renderSelectMenu } from './select-menu';

interface AssistantSkillsPanelState {
	snapshot: PetSkillRegistrySnapshot | null;
	loadError: string | null;
	search: string;
	sourceFilter: SkillSourceFilter;
	busy: boolean;
	confirmRemoveSkillId: string | null;
}

type SkillSourceFilter = 'all' | PetSkillSourceKind;

const SOURCE_FILTER_OPTIONS: readonly { value: SkillSourceFilter; label: string }[] = [
	{ value: 'all', label: '全部来源' },
	{ value: 'builtin', label: '内置' },
	{ value: 'import', label: '导入' },
	{ value: 'global', label: '全局' },
];

export function renderAssistantSkillsPanel(): string {
	return `
		<div class="pet-assistant-skills" data-assistant-skills-root>
			<div class="pet-assistant-skills__lead">
				<p class="pet-assistant-skills__lead-copy">管理助理可以发现、调用和执行的工作流。每个 Skill 都沿用现有的权限与审批流程。</p>
			</div>
			<div class="pet-assistant-skills__body" data-assistant-skills-body>
				<p class="pet-backup-note">正在读取 Skill 注册表…</p>
			</div>
		</div>
	`.trim();
}

const DIAGNOSTIC_LABELS: Record<string, string> = {
	'invalid-format': '格式无效（缺少有效 name / description）',
	'missing-dependency': '声明的依赖路径缺失',
	'name-conflict': '与其他 Skill 同名，无法加载',
};

const SOURCE_LABELS: Record<string, string> = {
	builtin: '内置',
	import: '导入',
	global: '全局',
};

function hasTauriRuntime(): boolean {
	return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}

export function mountAssistantSkillsPanelInteractions({
	root,
	client,
	toastController,
	getActiveSuiteId,
	getActiveSuiteName,
}: {
	root: HTMLElement;
	client: PetSkillRegistryClient;
	toastController: Pick<PetConsoleToastController, 'show'>;
	getActiveSuiteId: () => string | undefined;
	getActiveSuiteName: () => string | undefined;
}): () => void {
	const controller = new AbortController();
	let disposed = false;
	let sourceFilterController: ReturnType<typeof createSelectMenuController> | null = null;
	const state: AssistantSkillsPanelState = {
		snapshot: null,
		loadError: null,
		search: '',
		sourceFilter: 'all',
		busy: false,
		confirmRemoveSkillId: null,
	};

	const body = (): HTMLElement | null => root.querySelector<HTMLElement>('[data-assistant-skills-body]');

	const reload = async (): Promise<void> => {
		if (disposed) return;
		const suiteId = getActiveSuiteId();
		try {
			const snapshot = await client.registrySnapshot(suiteId);
			if (disposed) return;
			state.snapshot = snapshot ?? null;
			state.loadError = snapshot ? null : 'skills-registry-unavailable';
		} catch (error) {
			if (disposed) return;
			state.snapshot = null;
			state.loadError = error instanceof Error ? error.message : 'skills-registry-unavailable';
		}
		render();
	};

	const runBusy = async (action: () => Promise<void>, successTitle?: string): Promise<void> => {
		if (state.busy) return;
		state.busy = true;
		render();
		try {
			await action();
			if (successTitle) toastController.show({ title: successTitle, tone: 'success' });
		} catch (error) {
			toastController.show({
				title: '操作失败',
				message: error instanceof Error ? error.message : undefined,
			});
		} finally {
			state.busy = false;
			await reload();
		}
	};

	const importWithMode = (mode: PetSkillImportMode): void => {
		void runBusy(async () => {
			const picked = await openDirectoryDialog({ directory: true, multiple: false });
			const path = typeof picked === 'string' ? picked : undefined;
			if (!path) return;
			const response = await invokeSkillImport(path, mode);
			if (!response.ok) throw new Error(IMPORT_ERROR_LABELS[response.code] ?? `导入失败（${response.code}）`);
			toastController.show({ title: `已导入 Skill：${response.name}`, tone: 'success' });
		});
	};

	function render(): void {
		const container = body();
		if (!container) return;
		sourceFilterController?.dispose();
		sourceFilterController = null;
		container.innerHTML = renderBody(state, {
			activeSuiteName: getActiveSuiteName(),
			hasSuite: Boolean(getActiveSuiteId()),
		});
		bindEvents(container);
	}

	function bindEvents(container: HTMLElement): void {
		const { signal } = controller;
		const sourceFilterSelect = container.querySelector<HTMLSelectElement>('[data-skills-source-filter]');
		const sourceFilterMenu = container.querySelector<HTMLElement>('[data-skills-source-filter-menu]');
		if (sourceFilterSelect && sourceFilterMenu) {
			sourceFilterController = createSelectMenuController({
				menus: [sourceFilterMenu],
				signal,
				dismissOnOutsidePointerDown: true,
				dismissOnScroll: true,
			});
			sourceFilterController.mountSelectMenu({ menu: sourceFilterMenu, select: sourceFilterSelect });
			sourceFilterSelect.addEventListener('change', () => {
				state.sourceFilter = sourceFilterSelect.value as SkillSourceFilter;
				const list = container.querySelector('[data-skills-list]');
				if (list instanceof HTMLElement) {
					list.innerHTML = renderSkillRows(state);
					bindSkillRows(list);
				}
			}, { signal });
		}

		container.querySelector<HTMLInputElement>('[data-skills-search]')?.addEventListener(
			'input',
			(event) => {
				const target = event.currentTarget;
				if (!(target instanceof HTMLInputElement)) return;
				state.search = target.value;
				const list = container.querySelector('[data-skills-list]');
				if (list instanceof HTMLElement) {
					list.innerHTML = renderSkillRows(state);
					bindSkillRows(list);
				}
			},
			{ signal },
		);

		container.querySelector<HTMLButtonElement>('[data-skills-toggle-external]')?.addEventListener(
			'click',
			() => {
				const next = !(state.snapshot?.policy.externalDiscovery ?? false);
				void runBusy(async () => {
					const ack = await client.setExternalDiscovery(next);
					if (!ack) throw new Error('设置未生效');
				});
			},
			{ signal },
		);

		container.querySelector<HTMLButtonElement>('[data-skills-refresh]')?.addEventListener(
			'click',
			() => {
				void runBusy(async () => {
					const snapshot = await client.refresh();
					if (!snapshot) throw new Error('刷新失败');
				});
			},
			{ signal },
		);

		container.querySelector<HTMLButtonElement>('[data-skills-import-copy]')?.addEventListener(
			'click',
			() => importWithMode('copy'),
			{ signal },
		);

		container.querySelector<HTMLButtonElement>('[data-skills-import-symlink]')?.addEventListener(
			'click',
			() => importWithMode('symlink'),
			{ signal },
		);
		bindSkillRows(container);
	}

	function bindSkillRows(container: HTMLElement): void {
		const { signal } = controller;
		container.querySelectorAll<HTMLButtonElement>('[data-skill-remove]').forEach((button) => {
			button.addEventListener(
				'click',
				() => {
					const skillId = button.dataset.skillId ?? '';
					if (state.confirmRemoveSkillId !== skillId) {
						state.confirmRemoveSkillId = skillId;
						render();
						return;
					}
					state.confirmRemoveSkillId = null;
					void runBusy(async () => {
						await invokeSkillRemove(skillId);
					}, '已移除导入的 Skill');				},
				{ signal },
			);
		});

		container.querySelectorAll<HTMLButtonElement>('[data-skill-remove-cancel]').forEach((button) => {
			button.addEventListener(
				'click',
				() => {
					state.confirmRemoveSkillId = null;
					render();
				},
				{ signal },
			);
		});
	}

	if (!hasTauriRuntime()) {
		const container = body();
		if (container) {
			container.innerHTML = '<p class="pet-backup-note">Skill 管理需要桌面运行环境。</p>';
		}
		return () => controller.abort();
	}

	void reload();
	return () => {
		disposed = true;
		controller.abort();
	};
}

interface SkillImportResponse {
	ok: boolean;
	code: string;
	name?: string;
}

const IMPORT_ERROR_LABELS: Record<string, string> = {
	'not-a-skill-directory': '所选目录中没有 SKILL.md，不是原生 Skill 目录',
	'import-source-not-found': '目录不存在或不可读',
	'invalid-import-mode': '无效的导入方式',
	'invalid-import-path': '无效的目录路径',
	'import-source-already-managed': '不能导入 Skill 注册表自己管理的目录',
	'import-too-large': '目录超过导入大小上限（512 MiB）',
	'import-too-many-files': '目录文件数超过上限（4096）',
	'import-too-deep': '目录嵌套过深',
	'symlink-unavailable': '此系统无法创建符号链接，请改用复制导入',
};

async function invokeSkillImport(path: string, mode: PetSkillImportMode): Promise<SkillImportResponse> {
	const { invoke } = await import('@tauri-apps/api/core');
	try {
		const raw = await invoke<Record<string, unknown>>('skills_import', { path, mode });
		return { ok: raw.ok === true, code: String(raw.code ?? 'ok'), name: typeof raw.name === 'string' ? raw.name : undefined };
	} catch (error) {
		return { ok: false, code: error instanceof Error ? error.message : 'import-failed' };
	}
}

async function invokeSkillRemove(skillId: string): Promise<void> {
	const { invoke } = await import('@tauri-apps/api/core');
	await invoke('skills_remove_import', { skillId });
}

function renderBody(
	state: AssistantSkillsPanelState,
	context: { activeSuiteName: string | undefined; hasSuite: boolean },
): string {
	if (state.loadError) {
		return `<p class="pet-backup-note">Skill 注册表不可用（${escapeHtml(state.loadError)}）。</p>`;
	}
	if (!state.snapshot) {
		return '<p class="pet-backup-note">正在读取 Skill 注册表…</p>';
	}
	const snapshot = state.snapshot;
	const external = snapshot.policy.externalDiscovery;
	const readyCount = snapshot.skills.filter((skill) => skill.diagnostic === 'ready').length;
	const activeSuiteName = context.activeSuiteName ? `「${escapeHtml(context.activeSuiteName)}」` : '未找到当前桌宠套组';
	const suiteHint = context.hasSuite ? '来源开关对所有桌宠生效，Skill 会在当前对话中按需加载' : '未找到当前桌宠套组，聊天上下文暂不可用；来源设置对所有桌宠生效';

	return `
		<div class="pet-assistant-skills__status-strip">
			<div class="pet-assistant-skills__status-copy">
				<span>当前桌宠</span><strong>${activeSuiteName}</strong><small>${suiteHint}；来源设置对所有桌宠生效。</small>
			</div>
			<div class="pet-assistant-skills__status-count">${snapshot.skills.length} 个 Skill · ${readyCount} 个可用</div>
		</div>

		<div class="pet-assistant-skills__section-heading">
			<h2>来源</h2>
			<button class="${ui.buttonGhost}" type="button" data-skills-refresh ${state.busy ? 'disabled' : ''}>重新扫描</button>
		</div>
		<div class="pet-assistant-skills__settings-block">
			<div class="pet-assistant-skills__setting-row${external ? ' is-enabled' : ''}">
				<div class="pet-assistant-skills__setting-copy">
					<div class="pet-assistant-skills__setting-title"><strong>启用外部 Skill</strong><span class="pet-assistant-skills__status">${external ? '已开启' : '已关闭'}</span></div>
					<span>${external ? '扫描 <code>~/.agents</code>、<code>~/.codex</code> 等目录，并把发现的 Skill 描述提供给桌宠。需要时可在消息中使用 <code>$skill-name</code> 调用。' : '全局目录当前关闭，不会扫描全局 Skill 目录；已导入 Skill 仍按导入方式可用。'}</span>
				</div>
				<button class="${external ? ui.buttonPrimary : ui.buttonGhost}" type="button" data-skills-toggle-external ${state.busy ? 'disabled' : ''}>${external ? '关闭外部 Skill' : '开启外部 Skill'}</button>
			</div>
			<div class="pet-assistant-skills__setting-row">
				<div class="pet-assistant-skills__setting-copy">
					<div class="pet-assistant-skills__setting-title"><strong>导入原生 Skill</strong><span class="pet-assistant-skills__status">保留目录结构</span></div>
					<span>复制生成独立快照，链接跟随原目录变化。</span>
				</div>
				<div class="pet-assistant-skills__source-actions">
					<button class="${ui.buttonPrimary}" type="button" data-skills-import-copy ${state.busy ? 'disabled' : ''}>导入副本</button>
					<button class="${ui.buttonGhost}" type="button" data-skills-import-symlink ${state.busy ? 'disabled' : ''}>导入链接</button>
				</div>
			</div>
		</div>
		<p class="pet-assistant-skills__notice">原生 Skill 不是隔离环境，工作流仍受现有助理权限与审批控制。</p>

		<div class="pet-assistant-skills__section-heading pet-assistant-skills__registry-heading">
			<h2>已注册 Skill <span>${snapshot.skills.length}</span></h2>
			<div class="pet-assistant-skills__registry-controls">
				<div class="pet-assistant-skills__source-filter">
					<select hidden data-skills-source-filter aria-label="按来源筛选 Skill"${state.busy ? ' disabled' : ''}>
						${SOURCE_FILTER_OPTIONS.map((option) => `<option value="${option.value}"${option.value === state.sourceFilter ? ' selected' : ''}>${option.label}</option>`).join('')}
					</select>
					${renderSelectMenu({
						options: SOURCE_FILTER_OPTIONS,
						currentValue: state.sourceFilter,
						ariaLabel: '来源筛选',
						menuAttribute: 'data-skills-source-filter-menu',
						className: 'pet-assistant-skills__source-filter-menu',
						disabled: state.busy,
					})}
				</div>
				<label class="pet-assistant-skills__search">
					<span class="sr-only">搜索 Skill</span>
					<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4.5 4.5"></path></svg>
					<input class="${ui.textInput}" type="search" placeholder="搜索名称或描述" value="${escapeHtml(state.search)}" data-skills-search ${state.busy ? 'disabled' : ''}>
				</label>
			</div>
		</div>
		<div class="pet-assistant-skills__skill-list" data-skills-list>${renderSkillRows(state)}</div>
	`;
}

function renderSkillRows(state: AssistantSkillsPanelState): string {
	const snapshot = state.snapshot;
	if (!snapshot) return '';
	const query = state.search.trim().toLowerCase();
	const rows = snapshot.skills
		.filter((skill) => {
			if (state.sourceFilter !== 'all' && skill.descriptor.sourceKind !== state.sourceFilter) return false;
			if (!query) return true;
			const display = resolvePetSkillDisplay(skill.descriptor);
			return [
				display.name,
				display.description,
				skill.descriptor.name,
				skill.descriptor.description,
			].some((value) => value.toLowerCase().includes(query));
		});
	if (rows.length === 0) {
		return '<p class="pet-backup-note">没有匹配的 Skill。可开启外部源或导入原生目录。</p>';
	}
	return rows
		.map((skill) => renderSkillRow(skill, snapshot, state))
		.join('');
}

function renderSkillRow(
	skill: PetSkillRegistrySkill,
	snapshot: PetSkillRegistrySnapshot,
	state: AssistantSkillsPanelState,
): string {
	const descriptor = skill.descriptor;
	const display = resolvePetSkillDisplay(descriptor);
	const isReady = skill.diagnostic === 'ready';
	const diagnosticLabel = isReady ? '' : DIAGNOSTIC_LABELS[skill.diagnostic] ?? skill.diagnostic;
	const isImport = descriptor.sourceKind === 'import';
	const importRecord = isImport
		? snapshot.imports.find((record) => record.skillId === descriptor.skillId)
		: undefined;
	const confirming = state.confirmRemoveSkillId === descriptor.skillId;

	const removeControls = isImport
		? confirming
			? `<button class="${ui.buttonDanger}" type="button" data-skill-remove data-skill-id="${escapeHtml(descriptor.skillId)}">确认移除</button>
			   <button class="${ui.buttonGhost}" type="button" data-skill-remove-cancel>取消</button>`
			: `<button class="${ui.buttonGhost}" type="button" data-skill-remove data-skill-id="${escapeHtml(descriptor.skillId)}">移除</button>`
		: '';

	const importMeta = importRecord
		? `导入 · ${importRecord.mode === 'copy' ? '复制快照' : '链接'}`
		: '';
	const metadata = [diagnosticLabel, descriptor.hasScripts ? '含脚本' : '', importMeta].filter(Boolean);

	return `
		<article class="pet-assistant-skills__skill-row${isReady ? ' is-ready' : ''}">
			<div class="pet-assistant-skills__skill-mark" aria-hidden="true"></div>
			<div class="pet-assistant-skills__skill-copy">
				<div class="pet-assistant-skills__skill-title"><h3>${escapeHtml(display.name)}</h3><code class="pet-assistant-skills__skill-token">$${escapeHtml(descriptor.name)}</code><span class="pet-assistant-skills__skill-source">${SOURCE_LABELS[descriptor.sourceKind] ?? descriptor.sourceKind}</span></div>
				<p title="${escapeHtml(descriptor.description)}">${escapeHtml(display.description)}</p>
				${metadata.length ? `<div class="pet-assistant-skills__skill-meta">${metadata.map((text) => `<span>${escapeHtml(text)}</span>`).join('')}</div>` : ''}
			</div>
			<div class="pet-assistant-skills__skill-actions">
				${removeControls}
			</div>
		</article>
	`;
}
