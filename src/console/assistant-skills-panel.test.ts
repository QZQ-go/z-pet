// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn(async () => ({ ok: true, code: 'ok' }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

import { mountAssistantSkillsPanelInteractions, renderAssistantSkillsPanel } from './assistant-skills-panel';
import type { PetSkillRegistryClient } from '../skills/pet-skill-registry-client';
import type { PetSkillRegistrySnapshot, PetSkillInvocationMode } from '../skills/pet-skill-contract';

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
					skillId: 'builtin/hatch-pet',
					name: 'hatch-pet',
					description: 'Hatch a new pet.',
					sourceKind: 'builtin',
					sourceLabel: 'builtin',
					directoryPath: '/app/skills/hatch-pet',
					fingerprint: 'a'.repeat(64),
					entryBytes: 100,
					updatedAt: 1,
					hasScripts: false,
					unknownFrontmatter: {
						'x-zpet-display-name-zh-CN': '创建桌宠',
						'x-zpet-display-description-zh-CN': '从一张参考图生成桌宠，包含交互澄清、生成、抠图、质检、打包、预览和安装确认。',
					},
				},
				diagnostic: 'ready',
			},
			{
				descriptor: {
					skillId: 'import/banana-image-gen',
					name: 'banana-image-gen',
					description: 'Generate images.',
					sourceKind: 'import',
					sourceLabel: 'import',
					directoryPath: '/app/skills/imported/banana-image-gen',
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
				skillId: 'import/banana-image-gen',
				name: 'banana-image-gen',
				originPath: '/Users/x/.agents/skills/banana-image-gen',
				mode: 'copy',
				importedAt: 5,
			},
		],
		scannedAt: 5,
		invocationBySkill: { 'builtin/hatch-pet': 'explicit', 'import/banana-image-gen': 'off' },
		...overrides,
	};
}

function createMockClient(snap: PetSkillRegistrySnapshot) {
	return {
		registrySnapshot: vi.fn(async () => snap),
		refresh: vi.fn(async () => snap),
		setExternalDiscovery: vi.fn(async (enabled: boolean) => ({ externalDiscovery: enabled })),
		setInvocation: vi.fn(async (suiteId: string, skillId: string, invocation: PetSkillInvocationMode) => ({
			suiteId,
			skillId,
			invocation,
		})),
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
		getActiveSuiteName: () => '风铃',
	});
	await vi.waitFor(() => {
		expect(root.querySelector('[data-skill-invocation]')).not.toBeNull();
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

	it('renders the registry snapshot with invocation selects and import metadata', async () => {
		const { root, cleanup } = await mountPanel(createMockClient(snapshot()));
		const selects = root.querySelectorAll<HTMLSelectElement>('[data-skill-invocation]');
		expect(selects).toHaveLength(2);
		expect(selects[0].value).toBe('explicit');
		expect(selects[1].value).toBe('off');
		expect(root.textContent).toContain('创建桌宠');
		expect(root.textContent).toContain('$hatch-pet');
		expect(root.textContent).not.toContain('Hatch a new pet.');
		expect(root.textContent).toContain('banana-image-gen');
		expect(root.textContent).toContain('复制快照');
		expect(root.textContent).toContain('全局目录当前关闭');
		expect(root.querySelector('.pet-assistant-skills__skill-list')).not.toBeNull();
		expect(root.textContent).not.toContain('/Users/x/.agents/skills/banana-image-gen');
		cleanup();
	});

	it('changing an invocation select calls the native set command for the active suite', async () => {
		const client = createMockClient(snapshot());
		const { root, cleanup } = await mountPanel(client);
		const select = root.querySelectorAll<HTMLSelectElement>('[data-skill-invocation]')[1];
		select.value = 'auto';
		select.dispatchEvent(new Event('change'));
		await vi.waitFor(() => {
			expect(client.setInvocation).toHaveBeenCalledWith('suite-1', 'import/banana-image-gen', 'auto');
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

	it('searching filters the visible skill rows', async () => {
		const { root, cleanup } = await mountPanel(createMockClient(snapshot()));
		const search = root.querySelector<HTMLInputElement>('[data-skills-search]');
		expect(search).not.toBeNull();
		search!.value = 'banana';
		search!.dispatchEvent(new Event('input'));
		const list = root.querySelector('[data-skills-list]');
		expect(list?.textContent).toContain('banana-image-gen');
		expect(list?.textContent).not.toContain('hatch-pet');
		search!.value = '创建桌宠';
		search!.dispatchEvent(new Event('input'));
		expect(list?.textContent).toContain('创建桌宠');
		expect(list?.textContent).not.toContain('banana-image-gen');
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
			getActiveSuiteName: () => '风铃',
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
			expect(invokeMock).toHaveBeenCalledWith('skills_remove_import', { skillId: 'import/banana-image-gen' });
		});
		await vi.waitFor(() => {
			expect(toast.show).toHaveBeenCalledWith(expect.objectContaining({ title: '已移除导入的 Skill' }));
		});
		cleanup();
	});
});
