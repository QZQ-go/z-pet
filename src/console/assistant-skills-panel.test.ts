// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn(async () => ({ ok: true, code: 'ok' })) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

import { mountAssistantSkillsPanelInteractions, renderAssistantSkillsHeaderStatus, renderAssistantSkillsPanel } from './assistant-skills-panel';
import type { PetSkillRegistryClient } from '../skills/pet-skill-registry-client';
import { createTauriSkillRegistryClient } from '../skills/pet-skill-registry-client';
import type { PetSkillRegistrySnapshot } from '../skills/pet-skill-contract';

function snapshot(overrides: Partial<PetSkillRegistrySnapshot> = {}): PetSkillRegistrySnapshot {
	return {
		format: 'z-pet-skills-registry',
		version: 1,
		policy: { externalDiscovery: false },
		sources: [
			{ sourceId: 'builtin', label: 'builtin', kind: 'builtin', path: '', enabled: true, state: 'ready' },
			{ sourceId: 'global:agents', label: 'agents', kind: 'global', path: '/x/.agents/skills', enabled: false, state: 'disabled' },
		],
		skills: [
			{
				descriptor: {
					skillId: 'builtin/zpet-character-production',
					name: 'zpet-character-production',
					description: 'Design, make and maintain a desktop pet.',
					sourceKind: 'builtin',
					sourceLabel: 'builtin',
					directoryPath: '/app/skills/zpet-character-production',
					fingerprint: 'a'.repeat(64),
					entryBytes: 100,
					updatedAt: 1,
					hasScripts: false,
					unknownFrontmatter: {
						'x-zpet-display-name-zh-CN': '制作桌宠',
						'x-zpet-display-description-zh-CN': '按需整理角色、设计交互，或按选定画风生成、质检并安装桌宠。',
					},
				},
				diagnostic: 'ready',
			},
			{
				descriptor: {
					skillId: 'builtin/zpet-guide',
					name: 'zpet-guide',
					description: 'Route z-pet operations and references.',
					sourceKind: 'builtin',
					sourceLabel: 'builtin',
					directoryPath: '/app/skills/zpet-guide',
					fingerprint: 'c'.repeat(64),
					entryBytes: 120,
					updatedAt: 1,
					hasScripts: false,
					unknownFrontmatter: {
						'x-zpet-display-name-zh-CN': 'z-pet 使用指南',
						'x-zpet-display-description-zh-CN': '按需查找操作、数据和历史资料。',
					},
				},
				diagnostic: 'ready',
			},
			{
				descriptor: {
					skillId: 'import/example-image-gen',
					name: 'example-image-gen',
					description: 'Generate images.',
					sourceKind: 'import',
					sourceLabel: 'import',
					directoryPath: '/app/skills/imported/example-image-gen',
					fingerprint: 'b'.repeat(64),
					entryBytes: 200,
					updatedAt: 2,
					hasScripts: true,
					unknownFrontmatter: {},
				},
				diagnostic: 'ready',
			},
		],
		imports: [
			{
				skillId: 'import/example-image-gen',
				name: 'example-image-gen',
				originPath: '/Users/x/.agents/skills/example-image-gen',
				mode: 'copy',
				importedAt: 5,
			},
		],
		scannedAt: 5,
		...overrides,
	};
}

function createMockClient(snap: PetSkillRegistrySnapshot) {
	return {
		registrySnapshot: vi.fn(async () => snap),
		refresh: vi.fn(async () => snap),
		setExternalDiscovery: vi.fn(async (enabled: boolean) => ({ externalDiscovery: enabled })),
		chatSnapshot: vi.fn(async () => undefined),
	} as unknown as PetSkillRegistryClient;
}

function createToast() {
	return { show: vi.fn() };
}

async function mountPanel(client: PetSkillRegistryClient) {
	const root = document.createElement('div');
	root.innerHTML = renderAssistantSkillsPanel();
	const cleanup = mountAssistantSkillsPanelInteractions({
		root,
		client,
		toastController: createToast(),
		getActiveSuiteId: () => 'suite-1',
	});
	await vi.waitFor(() => {
		expect(root.querySelector('[data-skills-list]')).not.toBeNull();
	});
	return { root, cleanup };
}

describe('assistant skills console panel', () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', {
			getItem: () => null,
			setItem: () => undefined,
			removeItem: () => undefined,
		});
		(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = { mock: true };
	});

	it('explains that Skill management requires the desktop runtime when no client is available', () => {
		const root = document.createElement('div');
		root.innerHTML = renderAssistantSkillsPanel();
		const cleanup = mountAssistantSkillsPanelInteractions({
			root,
			client: null,
			toastController: createToast(),
			getActiveSuiteId: () => 'suite-1',
		});
		expect(root.textContent).toContain('Skill 管理需要桌面运行环境');
		cleanup();
	});

	it('renders the registry snapshot with source metadata and import controls', async () => {
		const { root, cleanup } = await mountPanel(createMockClient(snapshot()));
		expect(root.querySelectorAll('[data-skill-invocation]')).toHaveLength(0);
		expect(root.querySelectorAll('[data-skill-invocation-menu]')).toHaveLength(0);
		expect(root.textContent).toContain('制作桌宠');
		expect(root.textContent).toContain('z-pet 使用指南');
		expect(root.textContent).not.toContain('$zpet-character-production');
		expect(root.textContent).not.toContain('$skill-name');
		expect(root.querySelector('.pet-assistant-skills__skill-token')).toBeNull();
		expect(root.textContent).not.toContain('Design, make and maintain a desktop pet.');
		expect(root.textContent).toContain('example-image-gen');
		expect(root.textContent).toContain('复制快照');
		expect(root.textContent).toContain('全局目录当前关闭');
		expect(root.querySelector('.pet-assistant-skills__skill-list')).not.toBeNull();
		expect(root.textContent).not.toContain('/Users/x/.agents/skills/example-image-gen');
		cleanup();
	});

	it('publishes the registry count into the workspace header status', async () => {
		const snap = snapshot();
		snap.skills[0].diagnostic = 'missing-dependency';
		const root = document.createElement('div');
		root.innerHTML = `${renderAssistantSkillsHeaderStatus()}${renderAssistantSkillsPanel()}`;
		const cleanup = mountAssistantSkillsPanelInteractions({
			root,
			client: createMockClient(snap),
			toastController: createToast(),
			getActiveSuiteId: () => 'suite-1',
		});
		await vi.waitFor(() => {
			expect(root.querySelector('[data-skills-header-count]')?.textContent).toBe('3 个 Skill · 2 个可用');
		});
		cleanup();
	});

	it('toggling the external source calls the policy command', async () => {
		const client = createMockClient(snapshot());
		const { root, cleanup } = await mountPanel(client);
		root.querySelector<HTMLButtonElement>('[data-skills-toggle-external]')?.click();
		await vi.waitFor(() => {
			expect(client.setExternalDiscovery).toHaveBeenCalledWith(true);
		});
		cleanup();
	});

	it('shows discovered globals as available skills without per-item invocation controls', async () => {
		const skillId = 'global:agents/example-image-gen';
		const snap = snapshot({ policy: { externalDiscovery: true }, imports: [] });
		const imported = snap.skills.find((skill) => skill.descriptor.name === 'example-image-gen')!;
		imported.descriptor = {
			...imported.descriptor,
			skillId,
			sourceKind: 'global',
			sourceLabel: 'agents',
		};
		const call = vi.fn(async (command: string) => {
			if (command === 'skills_registry_snapshot') return snap;
			throw new Error(`Unexpected command: ${command}`);
		});
		const client = createTauriSkillRegistryClient(call as Parameters<typeof createTauriSkillRegistryClient>[0]);
		const { root, cleanup } = await mountPanel(client);
		try {
			expect(root.textContent).toContain('已开启');
			expect(root.textContent).toContain('根据你的描述按需选择相关 Skill');
			expect(root.textContent).not.toContain('$example-image-gen');
			expect(root.querySelector(`[data-skill-id="${skillId}"]`)).toBeNull();
			expect(Array.from(root.querySelectorAll('.pet-assistant-skills__skill-row')).find((row) => row.textContent?.includes('example-image-gen'))?.textContent).toContain('全局');
		} finally {
			cleanup();
		}
	});

	it('retains diagnostic failures while keeping the row visible', async () => {
		const snap = snapshot();
		snap.skills[0].diagnostic = 'missing-dependency';
		const client = createMockClient(snap);
		const { root, cleanup } = await mountPanel(client);
		const row = root.querySelector('.pet-assistant-skills__skill-row')!;
		expect(row.textContent).toContain('声明的依赖路径缺失');
		expect(row.querySelector('[data-skill-invocation]')).toBeNull();
		cleanup();
	});

	it('searching filters the visible skill rows', async () => {
		const { root, cleanup } = await mountPanel(createMockClient(snapshot()));
		const search = root.querySelector<HTMLInputElement>('[data-skills-search]');
		expect(search).not.toBeNull();
		search!.value = 'example-image';
		search!.dispatchEvent(new Event('input'));
		const list = root.querySelector('[data-skills-list]');
		expect(list?.textContent).toContain('example-image-gen');
		expect(list?.textContent).not.toContain('zpet-character-production');
		search!.value = '制作桌宠';
		search!.dispatchEvent(new Event('input'));
		expect(list?.textContent).toContain('制作桌宠');
		expect(list?.textContent).not.toContain('example-image-gen');
		cleanup();
	});

	it('filters registered skills by source and combines the filter with search', async () => {
		const snap = snapshot();
		snap.skills.push({
			...snap.skills[2],
			descriptor: {
				...snap.skills[2].descriptor,
				skillId: 'global:agents/global-image-gen',
				name: 'global-image-gen',
				sourceKind: 'global',
				sourceLabel: 'agents',
			},
		});
		const { root, cleanup } = await mountPanel(createMockClient(snap));
		const select = root.querySelector<HTMLSelectElement>('[data-skills-source-filter]');
		const trigger = root.querySelector<HTMLButtonElement>('[data-skills-source-filter-menu] [data-select-menu-trigger]');
		expect(select?.value).toBe('all');
		expect(trigger?.textContent).toContain('全部来源');

		root.querySelector<HTMLButtonElement>('[data-skills-source-filter-menu] [data-select-menu-value="builtin"]')?.click();
		let list = root.querySelector('[data-skills-list]');
		expect(select?.value).toBe('builtin');
		expect(list?.textContent).toContain('制作桌宠');
		expect(list?.textContent).toContain('z-pet 使用指南');
		expect(list?.textContent).not.toContain('example-image-gen');

		root.querySelector<HTMLButtonElement>('[data-skills-source-filter-menu] [data-select-menu-value="global"]')?.click();
		list = root.querySelector('[data-skills-list]');
		expect(list?.textContent).toContain('global-image-gen');
		expect(list?.textContent).not.toContain('制作桌宠');

		root.querySelector<HTMLButtonElement>('[data-skills-source-filter-menu] [data-select-menu-value="builtin"]')?.click();

		const search = root.querySelector<HTMLInputElement>('[data-skills-search]');
		search!.value = 'z-pet';
		search!.dispatchEvent(new Event('input'));
		list = root.querySelector('[data-skills-list]');
		expect(list?.textContent).toContain('z-pet 使用指南');
		expect(list?.textContent).not.toContain('制作桌宠');

		root.querySelector<HTMLButtonElement>('[data-skills-source-filter-menu] [data-select-menu-value="import"]')?.click();
		list = root.querySelector('[data-skills-list]');
		expect(list?.textContent).toContain('没有匹配的 Skill');
		expect(list?.textContent).not.toContain('z-pet 使用指南');
		cleanup();
	});

	it('removing an import asks for a second confirming click', async () => {
		const client = createMockClient(snapshot());
		const toast = createToast();
		const root = document.createElement('div');
		root.innerHTML = renderAssistantSkillsPanel();
		const cleanup = mountAssistantSkillsPanelInteractions({
			root,
			client,
			toastController: toast,
			getActiveSuiteId: () => 'suite-1',
		});
		await vi.waitFor(() => {
			expect(root.querySelector('[data-skill-remove]')).not.toBeNull();
		});
		const remove = root.querySelector<HTMLButtonElement>('[data-skill-remove]');
		expect(remove?.textContent).toContain('移除');
		remove?.click();
		await vi.waitFor(() => {
			expect(root.querySelector<HTMLButtonElement>('[data-skill-remove]')?.textContent).toContain('确认移除');
		});
		invokeMock.mockClear();
		root.querySelector<HTMLButtonElement>('[data-skill-remove]')?.click();
		await vi.waitFor(() => {
			expect(invokeMock).toHaveBeenCalledWith('skills_remove_import', { skillId: 'import/example-image-gen' });
		});
		await vi.waitFor(() => {
			expect(toast.show).toHaveBeenCalledWith(expect.objectContaining({ title: '已移除导入的 Skill' }));
		});
		cleanup();
	});
});
