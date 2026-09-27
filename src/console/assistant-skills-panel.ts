import { open as openDirectoryDialog } from '@tauri-apps/plugin-dialog';
import type { PetConsoleToastController } from './pet-console-toast';
import { escapeHtml } from './rendering';
import { PET_CONSOLE_UI_CLASSES as ui } from './ui-classes';
import {
	type PetSkillImportMode,
	type PetSkillInvocationMode,
	type PetSkillRegistrySnapshot,
	type PetSkillRegistrySkill,
} from '../skills/pet-skill-contract';
import type { PetSkillRegistryClient } from '../skills/pet-skill-registry-client';

interface AssistantSkillsPanelState {
	snapshot: PetSkillRegistrySnapshot | null;
	loadError: string | null;
	search: string;
	busy: boolean;
	confirmRemoveSkillId: string | null;
}

export function renderAssistantSkillsPanel(): string {
	return `
		<section class="pet-console-advanced-group" data-assistant-skills-root>
			<div class="pet-console-advanced-group__header"><h2>助理 Skill</h2></div>
			<div class="pet-console-advanced-block" data-assistant-skills-body>
				<p class="pet-backup-note">正在读取 Skill 注册表…</p>
			</div>
		</section>
	`.trim();
}

const DIAGNOSTIC_LABELS: Record<string, string> = {
	ready: '可用',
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

	const setInvocation = (skillId: string, invocation: PetSkillInvocationMode): void => {
		const suiteId = getActiveSuiteId();
		if (!suiteId) {
			toastController.show({ title: '未找到当前桌宠套组' });
			return;
		}
		void runBusy(async () => {
			const ack = await client.setInvocation(suiteId, skillId, invocation);
			if (!ack) throw new Error('设置未生效');
		});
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
				if (list) list.innerHTML = renderSkillRows(state);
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

		container.querySelectorAll<HTMLSelectElement>('[data-skill-invocation]').forEach((select) => {
			select.addEventListener(
				'change',
				() => {
					const skillId = select.dataset.skillId ?? '';
					const mode = select.value as PetSkillInvocationMode;
					if (mode === 'off' || mode === 'explicit' || mode === 'auto') {
						setInvocation(skillId, mode);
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
	const globalCount = snapshot.skills.filter((skill) => skill.descriptor.sourceKind === 'global').length;
	const suiteHint = context.hasSuite
		? `启停设置应用于当前桌宠${context.activeSuiteName ? `「${escapeHtml(context.activeSuiteName)}」` : ''}`
		: '未找到当前桌宠套组，启停设置暂不可用';

	return `
		<div class="pet-console-advanced-row">
			<div class="pet-console-advanced-row__copy">
				<strong>外部全局 Skill 源</strong>
				<span>开启后扫描 ~/.agents、~/.codex、~/.zcode、~/.openclaw、~/.claude 的 skills 目录；默认关闭且不读取任何外部目录。</span>
			</div>
			<div class="pet-console-advanced-row__actions">
				<button class="${ui.buttonGhost}" type="button" data-skills-toggle-external ${state.busy ? 'disabled' : ''}>${external ? '关闭外部源' : '开启外部源'}</button>
			</div>
		</div>
		<div class="pet-console-advanced-row">
			<div class="pet-console-advanced-row__copy">
				<strong>导入原生 Skill 目录</strong>
				<span>保留目录、脚本与绝对路径；复制是独立快照，链接跟随原目录变化。${escapeHtml(suiteHint)}。</span>
			</div>
			<div class="pet-console-advanced-row__actions">
				<button class="${ui.buttonGhost}" type="button" data-skills-import-copy ${state.busy ? 'disabled' : ''}>导入副本</button>
				<button class="${ui.buttonGhost}" type="button" data-skills-import-symlink ${state.busy ? 'disabled' : ''}>导入链接</button>
				<button class="${ui.buttonGhost}" type="button" data-skills-refresh ${state.busy ? 'disabled' : ''}>重新扫描</button>
			</div>
		</div>
		<p class="pet-backup-note">原生 Skill 可包含脚本、命令与外部依赖；启用后其工作流经由现有助理权限与审批执行，不是隔离环境。全局目录当前${external ? `已开启（发现 ${globalCount} 个）` : '关闭'}。</p>
		<div class="pet-console-advanced-row">
			<input class="${ui.textInput}" type="search" placeholder="搜索 Skill…" value="${escapeHtml(state.search)}" data-skills-search ${state.busy ? 'disabled' : ''}>
		</div>
		<div data-skills-list>${renderSkillRows(state)}</div>
	`;
}

function renderSkillRows(state: AssistantSkillsPanelState): string {
	const snapshot = state.snapshot;
	if (!snapshot) return '';
	const query = state.search.trim().toLowerCase();
	const rows = snapshot.skills
		.filter((skill) => !query
			|| skill.descriptor.name.toLowerCase().includes(query)
			|| skill.descriptor.description.toLowerCase().includes(query));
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
	const invocation = snapshot.invocationBySkill?.[descriptor.skillId] ?? 'off';
	const diagnosticLabel = DIAGNOSTIC_LABELS[skill.diagnostic] ?? skill.diagnostic;
	const isImport = descriptor.sourceKind === 'import';
	const importRecord = isImport
		? snapshot.imports.find((record) => record.skillId === descriptor.skillId)
		: undefined;
	const confirming = state.confirmRemoveSkillId === descriptor.skillId;

	const invocationSelect = `
		<select class="${ui.textInput}" data-skill-invocation data-skill-id="${escapeHtml(descriptor.skillId)}" ${state.busy ? 'disabled' : ''} aria-label="调用模式">
			<option value="off" ${invocation === 'off' ? 'selected' : ''}>${INVOCATION_LABELS.off}</option>
			<option value="explicit" ${invocation === 'explicit' ? 'selected' : ''}>${INVOCATION_LABELS.explicit}</option>
			<option value="auto" ${invocation === 'auto' ? 'selected' : ''}>${INVOCATION_LABELS.auto}</option>
		</select>
	`;

	const removeControls = isImport
		? confirming
			? `<button class="${ui.buttonDanger}" type="button" data-skill-remove data-skill-id="${escapeHtml(descriptor.skillId)}">确认移除</button>
			   <button class="${ui.buttonGhost}" type="button" data-skill-remove-cancel>取消</button>`
			: `<button class="${ui.buttonGhost}" type="button" data-skill-remove data-skill-id="${escapeHtml(descriptor.skillId)}">移除</button>`
		: '';

	const importMeta = importRecord
		? `<span class="pet-backup-note">来源：${escapeHtml(importRecord.originPath)}（${importRecord.mode === 'copy' ? '复制快照' : '链接'}）</span>`
		: '';

	return `
		<div class="pet-console-advanced-row">
			<div class="pet-console-advanced-row__copy">
				<strong>${escapeHtml(descriptor.name)}</strong>
				<span>${escapeHtml(descriptor.description)}</span>
				<span class="pet-backup-note">${SOURCE_LABELS[descriptor.sourceKind] ?? descriptor.sourceKind} · ${escapeHtml(diagnosticLabel)}${descriptor.hasScripts ? ' · 含脚本' : ''}</span>
				${importMeta}
			</div>
			<div class="pet-console-advanced-row__actions">
				${invocationSelect}
				${removeControls}
			</div>
		</div>
	`;
}
