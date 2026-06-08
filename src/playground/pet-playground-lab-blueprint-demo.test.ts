// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { getPetPlaygroundDemoById } from './pet-playground-registry';

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const demo = getPetPlaygroundDemoById('lab-blueprint');
	expect(demo).toBeDefined();

	const root = document.createElement('div');
	root.innerHTML = demo?.render() ?? '';
	const cleanup = demo?.setup(root) ?? (() => {});

	return { root, cleanup };
}

describe('pet-playground-lab-blueprint-demo', () => {
	it('registers the Lab blueprint playground demo', () => {
		const demo = getPetPlaygroundDemoById('lab-blueprint');

		expect(demo?.label).toBe('Lab 蓝图');
		expect(demo?.description).toContain('v2');
	});

	it('renders the persona input blueprint with shared primitives', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-lab-blueprint-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-state="persona-input"]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-version="v2"]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-topbar]')).not.toBeNull();
		expect(root.textContent).toContain('桌宠实验室');
		expect(root.textContent).toContain('modern authoring system');
		expect(root.textContent).toContain('Blueprint v2');
		expect(root.textContent).toContain('人设图输入');
		expect(root.textContent).toContain('等待生成');
		expect(root.textContent).toContain('创建任务');
		expect(root.textContent).toContain('选择参考图');
		expect(root.textContent).toContain('Chatbox shell');
		expect(root.textContent).toContain('0 / 17 slots');
		expect(root.querySelector('[data-lab-blueprint-persona-preview]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-inspector]')).not.toBeNull();
		expect(root.querySelector('.pet-lab-blueprint__asset-dock')).not.toBeNull();
		expect(root.querySelector('.pet-lab-blueprint__inspector-header')).not.toBeNull();
		expect(root.querySelector('.pet-lab-blueprint__reference-dropzone')).not.toBeNull();
		expect(root.querySelectorAll('.pet-ui-status-strip')).toHaveLength(3);
		expect(root.querySelectorAll('.pet-ui-field')).toHaveLength(3);
		expect(root.querySelectorAll('.pet-ui-text-input')).toHaveLength(1);
		expect(root.querySelectorAll('.pet-ui-textarea')).toHaveLength(1);
		expect(root.querySelectorAll('.pet-ui-select')).toHaveLength(1);
		expect(root.querySelector('.pet-ui-button--primary')).not.toBeNull();
		expect(root.querySelector('.pet-ui-button--ghost')).not.toBeNull();

		cleanup();
	});

	it('documents the standard, compact, and tiny desktop layout contracts', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-lab-blueprint-layout-size="1100x760"]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-layout-size="820x620"]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-layout-size="560x420"]')).not.toBeNull();
		expect(root.textContent).toContain('split workspace');
		expect(root.textContent).toContain('stacked inspector');
		expect(root.textContent).toContain('sticky action row');

		cleanup();
	});

	it('switches between the four Lab blueprint states without business dependencies', () => {
		const { root, cleanup } = mountDemo();
		const stateButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lab-blueprint-state-nav]'));

		expect(stateButtons).toHaveLength(4);
		expect(stateButtons.map((button) => button.dataset.labBlueprintStateNav)).toEqual([
			'persona-input',
			'slot-task-running',
			'package-review',
			'configuration',
		]);

		stateButtons[1]?.click();
		expect(root.querySelector('[data-lab-blueprint-state="slot-task-running"]')).not.toBeNull();
		expect(root.textContent).toContain('槽位素材任务中');
		expect(root.textContent).toContain('生成中');
		expect(root.textContent).toContain('继续生成');
		expect(root.textContent).toContain('Open WebUI canvas');
		expect(root.textContent).toContain('8 / 17 slots');
		expect(root.querySelector('[data-lab-blueprint-task-preview]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-slot-coverage]')).not.toBeNull();
		expect(root.querySelector('.pet-lab-blueprint__timeline')).not.toBeNull();
		expect(root.querySelectorAll('[data-lab-blueprint-slot-state]')).toHaveLength(5);
		expect(root.querySelectorAll('.pet-ui-list-row.pet-lab-blueprint__slot-row')).toHaveLength(5);
		expect(root.textContent).toContain('失败可重试');

		const nextStateButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lab-blueprint-state-nav]'));
		nextStateButtons[2]?.click();
		expect(root.querySelector('[data-lab-blueprint-state="package-review"]')).not.toBeNull();
		expect(root.textContent).toContain('安装前审阅');
		expect(root.textContent).toContain('needs-review');
		expect(root.textContent).toContain('.zpet package');
		expect(root.textContent).toContain('确认安装');
		expect(root.querySelector('[data-lab-blueprint-review-summary]')).not.toBeNull();

		const reviewStateButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lab-blueprint-state-nav]'));
		reviewStateButtons[3]?.click();
		expect(root.querySelector('[data-lab-blueprint-state="configuration"]')).not.toBeNull();
		expect(root.textContent).toContain('配置页');
		expect(root.textContent).toContain('已保存凭据');
		expect(root.textContent).toContain('安装成功后下一步入口');
		expect(root.textContent).toContain('OpenAI Compatible');
		expect(root.textContent).toContain('Cherry Studio detail');
		expect(root.textContent).toContain('provider object header');
		expect(root.querySelector('[data-lab-blueprint-credential-section]')).not.toBeNull();
		expect(root.querySelector('[data-lab-blueprint-environment-summary]')).not.toBeNull();
		expect(root.querySelector('.pet-lab-blueprint__object-header')).not.toBeNull();
		expect(root.querySelector('.pet-lab-blueprint__credential-section')).not.toBeNull();
		expect(root.querySelector('.pet-ui-disclosure')).not.toBeNull();

		cleanup();
	});

	it('uses Lab domain classes without replacing shared primitive shells', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelectorAll('.pet-lab-blueprint__window')).toHaveLength(1);
		expect(root.querySelectorAll('.pet-ui-surface-card')).toHaveLength(0);

		root.querySelector<HTMLButtonElement>('[data-lab-blueprint-state-nav="slot-task-running"]')?.click();
		expect(root.querySelectorAll('.pet-ui-surface-card')).toHaveLength(0);
		expect(root.querySelector('.pet-lab-blueprint__summary-panel')).not.toBeNull();
		expect(root.querySelector('.pet-lab-blueprint__summary-card')).toBeNull();

		root.querySelector<HTMLButtonElement>('[data-lab-blueprint-state-nav="package-review"]')?.click();
		expect(root.querySelector('.pet-lab-blueprint__review-summary.pet-ui-surface-card')).not.toBeNull();

		cleanup();
	});
});
