import { open as openDirectoryDialog } from '@tauri-apps/plugin-dialog';
import type { PetConsoleToastController } from './pet-console-toast';
import { escapeHtml } from './rendering';
import { PET_CONSOLE_UI_CLASSES as ui } from './ui-classes';
import { createSelectMenuController, renderSelectMenu } from './select-menu';
import {
	type PetSkillImportMode,
	type PetSkillInvocationMode,
	type PetSkillRegistrySnapshot,
	type PetSkillRegistrySkill,
} from '../skills/pet-skill-contract';
import type { PetSkillRegistryClient } from '../skills/pet-skill-registry-client';
import { resolvePetSkillDisplay } from '../skills/pet-skill-display';

interface AssistantSkillsPanelState {
	snapshot: PetSkillRegistrySnapshot | null;
	loadError: string | null;
	search: string;
	busy: boolean;
	confirmRemoveSkillId: string | null;
}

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
	'name-conflict': '与其他 Skill 同名，未启用',
};

const INVOCATION_LABELS: Record<PetSkillInvocationMode, string> = {
	off: '停用',
	explicit: '显式调用（$名称）',
	auto: '自动路由',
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
	let closeInvocationMenus = (): void => {};
	const state: AssistantSkillsPanelState = {
		snapshot: null,
		loadError: null,
		search: '',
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

	const setInvocation = async (skillId: string, invocation: PetSkillInvocationMode): Promise<void> => {
		const suiteId = getActiveSuiteId();
		if (!suiteId) {
			toastController.show({ title: '未找到当前桌宠套组' });
			return;
		}
		await runBusy(async () => {
			const ack = await client.setInvocation(suiteId, skillId, invocation);
			if (!ack) throw new Error('设置未生效');
		});
		if (!disposed && document.activeElement === document.body) {
			Array.from(root.querySelectorAll<HTMLSelectElement>('[data-skill-invocation]'))
				.find((select) => select.dataset.skillId === skillId)
				?.parentElement?.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')?.focus();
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
		container.innerHTML = renderBody(state, {
			activeSuiteName: getActiveSuiteName(),
			hasSuite: Boolean(getActiveSuiteId()),
		});
		bindEvents(container);
	}

	function bindEvents(container: HTMLElement): void {
		const { signal } = controller;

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
		const menus = Array.from(container.querySelectorAll<HTMLElement>('[data-skill-invocation-menu]'));
		const menuController = createSelectMenuController({ menus });
		closeInvocationMenus = menuController.closeSelectMenus;

		container.querySelectorAll<HTMLSelectElement>('[data-skill-invocation]').forEach((select) => {
			const menu = select.parentElement?.querySelector<HTMLElement>('[data-skill-invocation-menu]') ?? null;
			const trigger = menu?.querySelector<HTMLButtonElement>('[data-select-menu-trigger]');
			if (trigger) {
				trigger.disabled = select.disabled;
				trigger.setAttribute('aria-label', `${select.getAttribute('aria-label')}：${select.selectedOptions[0]?.textContent}`);
			}
			menuController.mountSelectMenu({
				menu,
				select,
				onBeforeOpen: () => {
					const list = menu?.querySelector<HTMLElement>('[role="listbox"]');
					if (!menu || !list) return;
					menu.classList.remove('is-opening-up');
					list.hidden = false;
					const listRect = list.getBoundingClientRect();
					const scrollRect = root.closest('[data-console-main-scroll]')?.getBoundingClientRect();
					const bottom = Math.min(window.innerHeight, scrollRect?.bottom ?? window.innerHeight);
					menu.classList.toggle('is-opening-up', listRect.bottom > bottom - 8);
					list.hidden = true;
				},
			});
			menu?.addEventListener('keydown', (event) => {
				if (event.key === 'Escape') {
					menuController.closeSelectMenus();
					trigger?.focus();
				} else if (event.key === 'Tab') {
					menuController.closeSelectMenus();
				} else if (event.target instanceof HTMLButtonElement && event.target.matches('[data-select-menu-option]')) {
					const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('[data-select-menu-option]'));
					const index = options.indexOf(event.target);
					const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
						: event.key === 'ArrowDown' ? (index + 1) % options.length
						: event.key === 'ArrowUp' ? (index + options.length - 1) % options.length : -1;
					if (next >= 0) {
						event.preventDefault();
						options[next].focus();
					}
				}
			}, { signal });
			select.addEventListener(
				'change',
				() => {
					if (select.disabled) return;
					const skillId = select.dataset.skillId ?? '';
					const mode = select.value as PetSkillInvocationMode;
					if (mode === 'off' || mode === 'explicit' || mode === 'auto') {
						void setInvocation(skillId, mode);
					}
				},
				{ signal },
			);
		});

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

	document.addEventListener('pointerdown', (event) => {
		if (!(event.target instanceof Element) || !event.target.closest('[data-skill-invocation-menu]')) {
			closeInvocationMenus();
		}
	}, { signal: controller.signal });
	root.addEventListener('focusout', (event) => {
		if (!(event.relatedTarget instanceof Element) || !event.relatedTarget.closest('[data-skill-invocation-menu]')) {
			closeInvocationMenus();
		}
	}, { signal: controller.signal });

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
	const enabledCount = snapshot.skills.filter(
		(skill) => skill.diagnostic === 'ready'
			&& (snapshot.invocationBySkill?.[skill.descriptor.skillId] ?? 'off') !== 'off',
	).length;
	const autoGlobalCount = snapshot.skills.filter(
		(skill) => skill.descriptor.sourceKind === 'global'
			&& skill.diagnostic === 'ready'
			&& (snapshot.invocationBySkill?.[skill.descriptor.skillId] ?? 'off') === 'auto',
	).length;
	const activeSuiteName = context.activeSuiteName ? `「${escapeHtml(context.activeSuiteName)}」` : '未找到当前桌宠套组';
	const suiteHint = context.hasSuite ? `调用方式仅影响当前桌宠${context.activeSuiteName ? `「${escapeHtml(context.activeSuiteName)}」` : ''}` : '未找到当前桌宠套组，调用设置暂不可用';

	return `
		<div class="pet-assistant-skills__status-strip">
			<div class="pet-assistant-skills__status-copy">
				<span>当前桌宠</span><strong>${activeSuiteName}</strong><small>${suiteHint}；来源设置对所有桌宠生效。</small>
			</div>
			<div class="pet-assistant-skills__status-count">${snapshot.skills.length} 个 Skill · ${enabledCount} 个已启用</div>
		</div>

		<div class="pet-assistant-skills__section-heading">
			<h2>来源</h2>
			<button class="${ui.buttonGhost}" type="button" data-skills-refresh ${state.busy ? 'disabled' : ''}>重新扫描</button>
		</div>
		<div class="pet-assistant-skills__settings-block">
			<div class="pet-assistant-skills__setting-row${external ? ' is-enabled' : ''}">
				<div class="pet-assistant-skills__setting-copy">
					<div class="pet-assistant-skills__setting-title"><strong>启用外部 Skill</strong><span class="pet-assistant-skills__status">${external ? `已开启 · ${autoGlobalCount} 个自动路由` : '已关闭'}</span></div>
					<span>${external ? '扫描 <code>~/.agents</code>、<code>~/.codex</code> 等目录，并默认启用发现的外部 Skill；单项仍可改为显式调用或停用。' : '全局目录当前关闭，不会读取任何外部目录。'}</span>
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
			<label class="pet-assistant-skills__search">
				<span class="sr-only">搜索 Skill</span>
				<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4.5 4.5"></path></svg>
				<input class="${ui.textInput}" type="search" placeholder="搜索名称或描述" value="${escapeHtml(state.search)}" data-skills-search ${state.busy ? 'disabled' : ''}>
			</label>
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
	const invocation = snapshot.invocationBySkill?.[descriptor.skillId] ?? 'off';
	const canInvoke = skill.diagnostic === 'ready';
	const diagnosticLabel = canInvoke ? '' : DIAGNOSTIC_LABELS[skill.diagnostic] ?? skill.diagnostic;
	const isImport = descriptor.sourceKind === 'import';
	const importRecord = isImport
		? snapshot.imports.find((record) => record.skillId === descriptor.skillId)
		: undefined;
	const confirming = state.confirmRemoveSkillId === descriptor.skillId;

	const invocationSelect = `
		<div class="pet-assistant-skills__invocation">
			<select class="pet-ui-native-select-proxy" data-skill-invocation data-skill-id="${escapeHtml(descriptor.skillId)}" ${state.busy || !canInvoke ? 'disabled' : ''} aria-label="${escapeHtml(descriptor.name)} 的调用模式" aria-hidden="true" tabindex="-1">
			<option value="off" ${invocation === 'off' ? 'selected' : ''}>${INVOCATION_LABELS.off}</option>
			<option value="explicit" ${invocation === 'explicit' ? 'selected' : ''}>${INVOCATION_LABELS.explicit}</option>
			<option value="auto" ${invocation === 'auto' ? 'selected' : ''}>${INVOCATION_LABELS.auto}</option>
			</select>
			${renderSelectMenu({
				options: Object.entries(INVOCATION_LABELS).map(([value, label]) => ({ value, label })),
				currentValue: invocation,
				ariaLabel: `${descriptor.name} 的调用模式`,
				menuAttribute: 'data-skill-invocation-menu',
			})}
		</div>
	`;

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
		<article class="pet-assistant-skills__skill-row${canInvoke && invocation !== 'off' ? ' is-active' : ''}">
			<div class="pet-assistant-skills__skill-mark" aria-hidden="true"></div>
			<div class="pet-assistant-skills__skill-copy">
				<div class="pet-assistant-skills__skill-title"><h3>${escapeHtml(display.name)}</h3><code class="pet-assistant-skills__skill-token">$${escapeHtml(descriptor.name)}</code><span class="pet-assistant-skills__skill-source">${SOURCE_LABELS[descriptor.sourceKind] ?? descriptor.sourceKind}</span></div>
				<p title="${escapeHtml(descriptor.description)}">${escapeHtml(display.description)}</p>
				${metadata.length ? `<div class="pet-assistant-skills__skill-meta">${metadata.map((text) => `<span>${escapeHtml(text)}</span>`).join('')}</div>` : ''}
			</div>
			<div class="pet-assistant-skills__skill-actions">
				${invocationSelect}
				${removeControls}
			</div>
		</article>
	`;
}
