// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStorageStub } from '../console/test-helpers';
import { getPetPlaygroundDemoById } from '../playground/pet-playground-registry';
import { mockPetClip } from '../runtime/pet-clip-test-helpers';
import { PET_FLIP_TRANSITION_MS } from '../runtime/pet-runtime-contract';
import { createBuiltinPetSuite } from '../state/pet-system-suite-template';
import { createPetActionRouteId } from '../suite/pet-action-routes';
import { sanitizeSuite } from '../suite/pet-suite-normalization';
import {
	SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
	sanitizePetTriggerBindings,
} from '../state/pet-trigger-bindings';
import type { PetSuite } from '../state/pet-preferences-types';
import { createActionWorkflowPreviewData } from './pet-action-workflow-preview';
import {
	createDefaultActionWorkflowWorkspaceState,
	mountActionWorkflowWorkspace,
	renderActionWorkflowWorkspace,
	ACTION_WORKFLOW_NAVIGATE_EVENT,
	ACTION_WORKFLOW_BEHAVIOR_EVENT,
	ACTION_WORKFLOW_TRIGGER_EVENT,
	ACTION_WORKFLOW_SPEECH_POSE_EVENT,
	type ActionWorkflowBehaviorUpdateDetail,
	type ActionWorkflowSpeechPoseUpdateDetail,
	type ActionWorkflowTriggerUpdateDetail,
} from './action-workflow-workspace';

const cleanups: Array<() => void> = [];
beforeEach(() => {
	vi.spyOn(window, 'localStorage', 'get').mockReturnValue(createStorageStub());
});
afterEach(() => {
	cleanups.splice(0).forEach((cleanup) => cleanup());
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function mountDemo(): { root: HTMLElement; cleanup: () => void } {
	const demo = getPetPlaygroundDemoById('action-orchestration-workflow');
	expect(demo).toBeDefined();

	const root = document.createElement('div');
	root.innerHTML = demo?.render() ?? '';
	const cleanup = demo?.setup(root) ?? (() => {});
	root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="user-feedback"]')?.click();
	cleanups.push(cleanup);

	return { root, cleanup };
}

function mountEditableDemo(suite?: PetSuite): { root: HTMLElement; cleanup: () => void } {
	const data = createActionWorkflowPreviewData(suite);
	const root = document.createElement('div');
	const workspaceState = { ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' as const };
	root.innerHTML = renderActionWorkflowWorkspace(
		data,
		workspaceState,
		{ behaviorEditable: true },
	);
	const cleanup = mountActionWorkflowWorkspace(
		root,
		data,
		workspaceState,
		{ behaviorEditable: true },
	);
	cleanups.push(cleanup);

	return { root, cleanup };
}

/** standalone 只读帧：同样的工作区，不开启 behaviorEditable。 */
function mountReadonlyDemo(suite?: PetSuite): { root: HTMLElement; cleanup: () => void } {
	const data = createActionWorkflowPreviewData(suite);
	const root = document.createElement('div');
	const workspaceState = { ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' as const };
	root.innerHTML = renderActionWorkflowWorkspace(data, workspaceState);
	const cleanup = mountActionWorkflowWorkspace(root, data, workspaceState);
	cleanups.push(cleanup);

	return { root, cleanup };
}

function mountStillHeadPatDemo() {
	const suite = createBuiltinPetSuite();
	const headPat = suite.actionGroupsV2!.groups.find(group => group.id === 'feedback-head-pat')!;
	for (const material of headPat.visual.materialPool.materials) delete material.clipRef;
	return mountReadonlyDemo(suite);
}

function speechSuite(actionGroupIds: string[], frequency: 'reply' | 'paragraph' = 'reply'): PetSuite {
	return {
		...createBuiltinPetSuite(),
		speechPose: { version: 1, actionGroupIds, frequency },
	};
}

function pointer(target: EventTarget, type: string, x: number, y: number): void {
	const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
	Object.defineProperty(event, 'pointerId', { value: 1 });
	target.dispatchEvent(event);
}

function selectAction(root: HTMLElement, actionGroupId = 'feedback-head-pat'): void {
	const node = root.querySelector<HTMLButtonElement>(`[data-action-workflow-node="${actionGroupId}"]`);
	expect(node).not.toBeNull();
	node!.click();
}

function openNotices(root: HTMLElement): HTMLElement {
	const trigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-notices-trigger]');
	expect(trigger).not.toBeNull();
	trigger!.click();
	const panel = root.querySelector<HTMLElement>('[data-action-workflow-notices-panel]');
	expect(panel?.hidden).toBe(false);
	return panel!;
}

function gesture(target: EventTarget, type: string, scale: number): Event {
	const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: 220, clientY: 130 });
	target.dispatchEvent(event);
	return event;
}

function bounds(left: number, top: number, width: number, height: number): DOMRect {
	return { left, top, right: left + width, bottom: top + height, width, height } as DOMRect;
}

/** 可变的视口尺寸桩：jsdom 不做布局，画布尺寸需要显式给出。 */
function stubViewportSize(viewport: HTMLElement, size: { width: number; height: number }): void {
	Object.defineProperties(viewport, {
		clientWidth: { configurable: true, get: () => size.width },
		clientHeight: { configurable: true, get: () => size.height },
	});
}

describe('pet-playground-action-orchestration-workflow-demo', () => {
	it('folds only the referenced scheduler members, and keeps original action IDs through selection, trial and collapse', () => {
		const suite = createBuiltinPetSuite();
		const seed = suite.actionGroupsV2!.groups.find((action) => action.id === 'rest-phone')!;
		const idle = suite.actionGroupsV2!.groups.find((action) => action.id === 'idle')!;
		const members = Array.from({ length: 19 }, (_, index) => ({
			...seed,
			id: `legacy-activity-${index + 1}`,
			display: { name: `表情 ${index + 1}` },
		}));
		const direct = { ...seed, id: 'outside-pool', display: { name: '池外动作' } };
		const normalized = sanitizeSuite({
			...suite,
			id: 'legacy-activity-test',
			provenance: { type: 'imported' },
			actionGroups: undefined,
			actionGroupMaterialPools: undefined,
			actionGroupsV2: { version: 2, groups: [idle, ...members, direct] },
			actionRoutes: {
				version: 1,
				routes: [{
					id: createPetActionRouteId('scheduler.free-activity'),
					trigger: { token: 'scheduler.free-activity' },
					selection: { type: 'pool', actionGroupIds: members.map((member) => member.id), policy: 'shuffle-bag', avoidImmediateRepeat: true },
					completion: { type: 'return', target: 'idle' },
				}, {
					id: createPetActionRouteId('pet-click.head'),
					trigger: { token: 'pet-click.head' },
					selection: { type: 'single', actionGroupId: members[0].id },
					completion: { type: 'return', target: 'idle' },
				}],
			},
		}, suite);
		expect(normalized).toBeDefined();
		const data = createActionWorkflowPreviewData(normalized!);
		const size = { width: 820, height: 620 };
		for (const [property, axis] of [['clientWidth', 'width'], ['clientHeight', 'height']] as const) {
			vi.spyOn(HTMLElement.prototype, property, 'get').mockImplementation(function (this: HTMLElement) {
				return this.hasAttribute('data-action-workflow-graph-viewport') ? size[axis] : 0;
			});
		}
		const root = document.createElement('div');
		document.body.append(root);
		cleanups.push(() => root.remove());
		const mutation = vi.fn();
		root.addEventListener(ACTION_WORKFLOW_BEHAVIOR_EVENT, mutation);
		root.addEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, mutation);
		const state = createDefaultActionWorkflowWorkspaceState();
		const options = { behaviorEditable: true };
		root.innerHTML = renderActionWorkflowWorkspace(data, state, options);
		cleanups.push(mountActionWorkflowWorkspace(root, data, state, options));
		const entry = () => root.querySelector<HTMLButtonElement>('[data-action-workflow-pool-toggle]');
		const collapse = root.querySelector<HTMLButtonElement>('[data-action-workflow-pool-collapse]')!;
		expect(data.viewModel.stateGroups.find((group) => group.id === 'free-activity')?.actions.map((action) => action.id)).toHaveLength(20);
		expect(state.stateGroupId).toBe('free-activity');
		expect(root.querySelector('[data-action-workflow-graph-viewport]')?.clientHeight).toBe(620);
		expect(entry()?.textContent).toContain('19 个动作');
		expect(root.querySelectorAll('[data-action-workflow-pool-edge]')).toHaveLength(1);
		expect(root.querySelectorAll('[data-action-workflow-node]')).toHaveLength(2);
		expect(root.querySelector('[data-action-workflow-node="outside-pool"]')).toMatchObject({ dataset: expect.objectContaining({ actionWorkflowConnected: 'false' }) });
		expect(root.querySelector('[data-action-workflow-edge="chain-pet-click.head-legacy-activity-1"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node="legacy-activity-1"]')).not.toBeNull();
		expect(collapse.hidden).toBe(true);

		size.height = 3_200;
		window.dispatchEvent(new Event('resize'));
		expect(entry()).toBeNull();
		expect(root.querySelectorAll('[data-action-workflow-node]')).toHaveLength(20);
		size.height = 620;
		window.dispatchEvent(new Event('resize'));
		expect(entry()?.getAttribute('aria-expanded')).toBe('false');
		entry()!.click();
		expect(document.activeElement).toMatchObject({ dataset: expect.objectContaining({ actionWorkflowNode: 'legacy-activity-1' }) });
		expect(root.querySelectorAll('[data-action-workflow-node]')).toHaveLength(20);
		expect(collapse.hidden).toBe(false);
		selectAction(root, 'legacy-activity-19');
		expect(state.selectedActionGroupId).toBe('legacy-activity-19');
		expect(root.querySelector('[data-action-workflow-edit-assets="legacy-activity-19"]')).not.toBeNull();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')!.click();
		expect(root.querySelector('[data-action-workflow-edge="chain-pool-legacy-activity-19"]')?.classList.contains('is-active')).toBe(true);
		collapse.click();
		expect(document.activeElement).toBe(entry());
		expect(state.selectedActionGroupId).toBe('legacy-activity-19');
		expect(root.querySelector('[data-action-workflow-pool-edge]')?.classList.contains('is-active')).toBe(true);
		expect(root.querySelector('[data-action-workflow-edit-assets="legacy-activity-19"]')).not.toBeNull();
		entry()!.click();
		expect(document.activeElement).toMatchObject({ dataset: expect.objectContaining({ actionWorkflowNode: 'legacy-activity-19' }) });
		expect(mutation).not.toHaveBeenCalled();
		const navigate = vi.fn();
		root.addEventListener(ACTION_WORKFLOW_NAVIGATE_EVENT, navigate);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-edit-assets="legacy-activity-19"]')!.click();
		expect(navigate).toHaveBeenCalledWith(expect.objectContaining({
			detail: { section: 'assets', actionGroupId: 'legacy-activity-19', stateGroupId: 'free-activity' },
		}));
	});

	it('keeps two contextual playback controls', () => {
		const { root } = mountEditableDemo();
		expect(root.querySelector('[data-action-workflow-toggle-pause]')).toBeNull();
		expect(root.querySelectorAll('[data-action-workflow-replay], [data-action-workflow-stop]')).toHaveLength(2);
		expect(root.querySelector('[data-action-workflow-play-selected]')).toBeNull();
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')?.getAttribute('aria-label')).toBe('播放当前节点线路');
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')?.querySelector('span')?.textContent).toBe('▶');
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')?.disabled).toBe(true);
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')?.disabled).toBe(true);
		expect(root.querySelector('[data-action-workflow-preview-action]')).toBeNull();
		selectAction(root);
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')?.disabled).toBe(false);
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-preview-action="feedback-head-pat"]')?.textContent).toBe('试演动作');
	});

	it('plays the selected action node through its bound route from the preview toolbar', async () => {
		vi.useFakeTimers();
		mockPetClip(60, 'idle');
		const { root, cleanup } = mountDemo();
		selectAction(root);
		const playbackButton = root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]');
		expect(playbackButton?.disabled).toBe(false);

		playbackButton?.click();
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('trigger');
		expect(root.querySelector('[data-action-workflow-runtime-action]')?.textContent).toBe('摸头反馈组');
		expect(root.querySelector('[data-action-workflow-edge="chain-pet-click.head-feedback-head-pat"][data-action-workflow-edge-kind="trigger"]')?.classList.contains('is-active')).toBe(true);
		expect(playbackButton?.getAttribute('aria-label')).toBe('重播上次试演');
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"][aria-current="true"]')).not.toBeNull();
		expect(root.querySelector('canvas.pet-clip')).not.toBeNull();

		cleanup();
	});

	it('renders one action node for multiple triggers and inspects each binding', () => {
		const { root } = mountEditableDemo();
		expect(root.querySelectorAll('[data-action-workflow-node="feedback-shy"]')).toHaveLength(1);
		expect(root.querySelectorAll('[data-action-workflow-edge-kind="trigger"][data-action-workflow-edge$="feedback-shy"]')).toHaveLength(2);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-shy"]')!.click();
		const controls = Array.from(root.querySelectorAll<HTMLSelectElement>('[data-action-workflow-trigger="feedback-shy"]'));
		expect(controls.map((control) => control.value)).toEqual(['pet-click.body', 'ai.expression.shy', '']);
	});

	it('selects and previews a disconnected action without inventing a trigger connection', async () => {
		vi.useFakeTimers();
		mockPetClip(60, 'idle');
		const suite = createBuiltinPetSuite();
		const { root } = mountEditableDemo({
			...suite,
			triggerBindings: { ...sanitizePetTriggerBindings(suite.triggerBindings), 'pet-click.head': null },
		});
		const bindings = vi.fn();
		root.addEventListener('pet-action-workflow:update-trigger', bindings);
		const node = root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]')!;
		expect(node.dataset.actionWorkflowConnected).toBe('false');
		expect(root.querySelector('[data-action-workflow-node^="unbound-"]')).toBeNull();
		node.click();
		// 未连接动作在节点上不显示状态 chip，头部保留单个「未连接」标记。
		const disconnectedChip = root.querySelector('[data-action-workflow-inspector-triggers] .pet-ui-tag.pet-action-workflow__chip');
		expect(disconnectedChip?.textContent).toBe('未连接');
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')?.disabled).toBe(true);
		expect(root.querySelector('[data-action-workflow-duration="feedback-head-pat"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-edit-assets="feedback-head-pat"]')).not.toBeNull();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-preview-action="feedback-head-pat"]')!.click();
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('canvas.pet-clip')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute('aria-current')).toBe('true');
		expect(root.querySelector('.pet-action-workflow__graph-edge.is-active')).toBeNull();
		expect(bindings).not.toHaveBeenCalled();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
	});
	it('registers the action orchestration workflow demo', () => {
		const demo = getPetPlaygroundDemoById('action-orchestration-workflow');

		expect(demo?.label).toBe('交互蓝图');
		expect(demo?.description).toContain('触发入口');
	});

	it('renders the workspace skeleton with stable anchors', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-action-workflow-demo-root]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-workspace] [data-action-workflow-menu-container]')).not.toBeNull();
		expect(root.querySelector('nav[aria-label="蓝图状态组"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-state-select]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-canvas]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-inspector]')).toBeNull();
		expect(root.querySelector<HTMLElement>('[data-action-workflow-inspector-host]')?.hidden).toBe(true);
		expect(root.querySelector('[data-action-workflow-status-strip]')).not.toBeNull();
		expect(root.querySelector('.pet-ui-status-strip')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-runtime]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-runtime-pet]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-create-action-anchor]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-create-action]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-runtime-pet]')?.classList.contains('pet-action-workflow__live-pet')).toBe(true);
		expect(root.querySelector('.pet-action-workflow__live-stage > .pet-action-workflow__live-status')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-runtime-pet] .pet-action-workflow__live-status')).toBeNull();
		expect(root.querySelector('[data-action-workflow-route-overview]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-graph-viewport]')).not.toBeNull();
		expect(root.querySelectorAll('.pet-action-workflow__graph-edge').length).toBeGreaterThanOrEqual(4);
		expect(root.querySelector('.pet-action-workflow__chain-list')).toBeNull();
		expect(root.querySelector('[data-action-workflow-hub]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-hub] img')).toBeNull();
		expect(root.querySelectorAll('[data-embedded-pet-stage]')).toHaveLength(1);
		expect(root.querySelectorAll('[data-action-workflow-runtime-pet] .pet-card__face')).toHaveLength(2);

		cleanup();
	});

	it('switches state groups from the route overview', () => {
		const { root, cleanup } = mountDemo();

		root.querySelector<HTMLButtonElement>('[data-action-workflow-route-state="expression"]')?.click();
		expect(root.querySelector('[data-action-workflow-state="expression"]')).not.toBeNull();
		expect(root.querySelector('.pet-action-workflow__route-lane[data-action-workflow-route-state="expression"]')?.classList.contains('is-current')).toBe(true);

		cleanup();
	});

	it('keeps the command menu floating inside the canvas in the standalone frame and keeps its events connected', () => {
		const demo = getPetPlaygroundDemoById('action-orchestration-workflow');
		const shell = document.createElement('div');
		shell.setAttribute('data-playground-shell', '');
		shell.innerHTML = `
			<div data-playground-standalone-titlebar><div data-playground-titlebar-slot></div></div>
			<main data-playground-demo-stage></main>
		`;
		const stage = shell.querySelector<HTMLElement>('[data-playground-demo-stage]')!;
		stage.innerHTML = demo?.render() ?? '';
		const cleanup = demo?.setup(stage) ?? (() => {});
		cleanups.push(cleanup);

		const slot = shell.querySelector<HTMLElement>('[data-playground-titlebar-slot]')!;
		expect(slot.querySelector('[data-action-workflow-menu-container]')).toBeNull();
		expect(stage.querySelector('[data-action-workflow-workspace] [data-action-workflow-menu-container]')).not.toBeNull();
		expect(stage.querySelector('[data-action-workflow-menu-trigger] svg')).not.toBeNull();
		expect(stage.querySelector('[data-action-workflow-canvas-toolbar] nav[aria-label="蓝图状态组"]')).not.toBeNull();
		expect(stage.querySelector('[data-action-workflow-zoom-in]')).not.toBeNull();
		const navigate = vi.fn();
		stage.addEventListener('pet-action-workflow:navigate-editor', navigate);

		const stateSelect = stage.querySelector<HTMLSelectElement>('[data-action-workflow-canvas-toolbar] [data-action-workflow-state-select]');
		expect(stateSelect).not.toBeNull();
		if (stateSelect) {
			stateSelect.value = 'expression';
			stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		}
		expect(stage.querySelector('[data-action-workflow-state="expression"]')).not.toBeNull();
		expect(stateSelect?.value).toBe('expression');
		stage.querySelector<HTMLButtonElement>('[data-action-workflow-menu-trigger]')!.click();
		expect(stage.querySelector('[data-action-workflow-create-action]')).toBeNull();
		stage.querySelector<HTMLButtonElement>('[data-action-workflow-preview-visibility]')!.click();
		expect(stage.querySelector('[data-action-workflow-preview-toggle]')?.getAttribute('aria-expanded')).toBe('false');
		expect(navigate).not.toHaveBeenCalled();
		cleanup();
	});

	it('zooms the graph without changing the workflow selection', () => {
		const { root, cleanup } = mountDemo();
		const zoomIn = root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]');
		zoomIn?.click();
		expect(root.querySelector('[data-action-workflow-zoom]')?.textContent).toBe('110%');
		expect(root.querySelector('[data-action-workflow-graph]')?.getAttribute('style')).toContain('scale(1.1)');
		cleanup();
	});

	it('anchors wheel zoom at the pointer without rebuilding the graph or live preview', () => {
		const { root } = mountDemo();
		selectAction(root);
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const stage = root.querySelector('[data-action-workflow-runtime-pet]')!.firstElementChild;
		vi.spyOn(graph, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 30 } as DOMRect);
		const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, metaKey: true, clientX: 220, clientY: 130, deltaY: -100 });
		graph.dispatchEvent(wheel);
		const scale = Number(graph.style.transform.match(/scale\(([^)]+)\)/)?.[1]);
		const [x, y] = graph.parentElement!.style.transform.match(/-?[\d.]+/g)!.map(Number);
		expect(scale).toBeCloseTo(1.12);
		expect(20 + x + 200 * scale).toBeCloseTo(220);
		expect(30 + y + 100 * scale).toBeCloseTo(130);
		expect(wheel.defaultPrevented).toBe(true);
		expect(root.querySelector('[data-action-workflow-graph]')).toBe(graph);
		expect(root.querySelector('[data-action-workflow-runtime-pet]')!.firstElementChild).toBe(stage);
		const outsideWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 });
		root.querySelector('[data-action-workflow-inspector-host]')!.dispatchEvent(outsideWheel);
		expect(outsideWheel.defaultPrevented).toBe(false);
		expect(viewport.scrollTop).toBe(0);
	});

	it.each(['ctrlKey', 'metaKey'] as const)('zooms with %s for line and page deltas, clamps zoom, and resets pan', (modifier) => {
		const { root } = mountDemo();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		Object.defineProperty(viewport, 'clientHeight', { value: 400 });
		viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, [modifier]: true, deltaY: -3, deltaMode: 1 }));
		expect(root.querySelector('[data-action-workflow-zoom]')?.textContent).toBe('112%');
		for (let i = 0; i < 10; i++) viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, [modifier]: true, deltaY: -1, deltaMode: 2 }));
		expect(root.querySelector('[data-action-workflow-zoom]')?.textContent).toBe('200%');
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]')!.disabled).toBe(true);
		for (let i = 0; i < 20; i++) viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, [modifier]: true, deltaY: 1, deltaMode: 2 }));
		expect(root.querySelector('[data-action-workflow-zoom]')?.textContent).toBe('25%');
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-out]')!.disabled).toBe(true);
		pointer(viewport, 'pointerdown', 100, 100);
		pointer(window, 'pointermove', 170, 80);
		pointer(window, 'pointerup', 170, 80);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-reset]')!.click();
		expect(root.querySelector('[data-action-workflow-zoom]')?.textContent).toBe('100%');
		expect(root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!.style.transform).toBe('translate(0px, 0px)');
	});

	it.each(['MacIntel', 'Win32'])('uses the same scroll rules on %s even with a saved device preference', (platform) => {
		vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
		window.localStorage.setItem('z-pet.action-workflow.input-mode', 'mouse');
		const { root } = mountDemo();
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		graph.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));
		expect(graph.style.transform).toBe('scale(1)');
		expect(graph.parentElement!.style.transform).toBe('translate(0px, -100px)');
		expect(root.querySelector('[data-action-workflow-input-mode]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-view-menu]')).toBeNull();
	});

	it('supports scrolling without access to local storage', () => {
		vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('Storage blocked'); });
		const { root } = mountDemo();
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		graph.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));
		expect(graph.parentElement!.style.transform).toBe('translate(0px, -100px)');
	});

	it('normalizes line and page scrolling and Shift-wheel without double-swapping axes', () => {
		const { root } = mountDemo();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		Object.defineProperties(viewport, { clientWidth: { value: 600 }, clientHeight: { value: 400 } });
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-reset]')!.click();
		const initialScale = graph.style.transform;
		const pan = (): number[] => graph.parentElement!.style.transform.match(/-?[\d.]+/g)!.map(Number);
		// 初始平移由内容居中推导，这里只验证每次滚动的增量。
		const [baseX, baseY] = pan();
		viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX: 2, deltaY: 3, deltaMode: 1 }));
		expect(pan()[0]).toBeCloseTo(baseX - 32);
		expect(pan()[1]).toBeCloseTo(baseY - 48);
		viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX: 1, deltaY: 1, deltaMode: 2 }));
		expect(pan()[0]).toBeCloseTo(baseX - 632);
		expect(pan()[1]).toBeCloseTo(baseY - 448);
		viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, shiftKey: true, deltaY: 25 }));
		expect(pan()[0]).toBeCloseTo(baseX - 657);
		expect(pan()[1]).toBeCloseTo(baseY - 448);
		viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, shiftKey: true, deltaX: 25 }));
		expect(pan()[0]).toBeCloseTo(baseX - 682);
		expect(pan()[1]).toBeCloseTo(baseY - 448);
		expect(graph.style.transform).toBe(initialScale);
	});

	it('centers the graph content in the canvas instead of hugging the top-left corner', () => {
		const { root } = mountDemo();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const size = root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!;
		const canvas = { width: 1400, height: 900 };
		stubViewportSize(viewport, canvas);
		window.dispatchEvent(new Event('resize'));
		const pan = (): number[] => size.style.transform.match(/-?[\d.]+/g)!.map(Number);
		const [panX, panY] = pan();
		expect(panX).toBeGreaterThan(0);
		expect(panY).toBeGreaterThan(0);
		// 居中意味着视口每扩大 1px，内容左右（上下）留白各让出 0.5px。
		canvas.width = 1600;
		canvas.height = 1000;
		window.dispatchEvent(new Event('resize'));
		expect(pan()[0]).toBeCloseTo(panX + 100);
		expect(pan()[1]).toBeCloseTo(panY + 50);
	});

	it('keeps the graph top-aligned once the content fills the canvas height', () => {
		const { root } = mountDemo();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const size = root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!;
		stubViewportSize(viewport, { width: 600, height: 400 });
		window.dispatchEvent(new Event('resize'));
		const pan = size.style.transform.match(/-?[\d.]+/g)!.map(Number);
		expect(pan[1]).toBe(0);
	});

	it('keeps a manual pan across resizes and restores the centered view on reset', () => {
		const { root } = mountDemo();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const size = root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!;
		const canvas = { width: 1400, height: 900 };
		stubViewportSize(viewport, canvas);
		window.dispatchEvent(new Event('resize'));
		const centered = size.style.transform;
		expect(centered).not.toBe('translate(0px, 0px)');
		viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX: -40, deltaY: 20 }));
		const panned = size.style.transform;
		expect(panned).not.toBe(centered);
		canvas.width = 1500;
		canvas.height = 950;
		window.dispatchEvent(new Event('resize'));
		expect(size.style.transform).toBe(panned);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-reset]')!.click();
		canvas.width = 1400;
		canvas.height = 900;
		window.dispatchEvent(new Event('resize'));
		expect(size.style.transform).toBe(centered);
	});

	it('reveals a selected node when resizing puts it behind the floating inspector, without changing manual zoom', () => {
		const { root } = mountDemo();
		selectAction(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]')!.click();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const node = root.querySelector<HTMLElement>('[data-action-workflow-node="feedback-head-pat"]')!;
		const inspector = root.querySelector<HTMLElement>('[data-action-workflow-inspector-host]')!;
		vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(bounds(0, 40, 820, 580));
		vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(bounds(520, 100, 280, 150));
		vi.spyOn(inspector, 'getBoundingClientRect').mockReturnValue(bounds(538, 100, 270, 468));
		window.dispatchEvent(new Event('resize'));
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		expect(graph.style.transform).toBe('scale(1.1)');
		expect(graph.parentElement!.style.transform).toBe('translate(-274px, 0px)');
		expect(node.getAttribute('aria-pressed')).toBe('true');
	});

	it('keeps the add button off the next expanded pool card without moving the graph or covering zoom tools', () => {
		const data = createActionWorkflowPreviewData(createBuiltinPetSuite());
		const state = {
			...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'free-activity' as const,
			freeActivityPoolExpanded: true, autoCenterPan: false, autoFitZoom: false, canvasPanX: -156,
		};
		const root = document.createElement('div');
		const options = { behaviorEditable: true };
		root.innerHTML = renderActionWorkflowWorkspace(data, state, options);
		cleanups.push(mountActionWorkflowWorkspace(root, data, state, options));
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const workspace = root.querySelector<HTMLElement>('[data-action-workflow-workspace]')!;
		const anchor = root.querySelector<HTMLElement>('[data-action-workflow-create-action-anchor]')!;
		const tools = root.querySelector<HTMLElement>('.pet-action-workflow__canvas-tools')!;
		const size = { width: 880, height: 728 };
		for (const element of [viewport, workspace]) stubViewportSize(element, size);
		Object.defineProperties(anchor, { offsetTop: { value: 664 }, offsetHeight: { value: 44 }, offsetWidth: { value: 44 } });
		Object.defineProperties(tools, { offsetLeft: { value: 20 }, offsetWidth: { value: 180 } });
		window.dispatchEvent(new Event('resize'));
		// Fifth card starts at x=324, after the zoom strip ending at x=200.
		expect(anchor.style.left).toBe('262px');
		expect(root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!.style.transform).toBe('translate(-156px, 0px)');
		size.width = 1300;
		window.dispatchEvent(new Event('resize'));
		expect(anchor.style.left).toBe('');
		size.width = 880;
		window.dispatchEvent(new Event('resize'));
		expect(anchor.style.left).toBe('262px');
		const pan = (deltaX: number, deltaY: number) =>
			viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX, deltaY }));
		pan(0, 100);
		expect(anchor.style.left).toBe('262px'); // sixth card now crosses the button
		pan(0, 148);
		expect(anchor.style.left).toBe('');
		pan(90, -248);
		expect(anchor.style.left).toBe('520px'); // only 34px beside the tools, use the right edge
		const inspector = root.querySelector<HTMLElement>('[data-action-workflow-inspector-host]')!;
		inspector.hidden = false;
		Object.defineProperties(inspector, {
			offsetLeft: { value: 530 }, offsetTop: { value: 44 }, offsetHeight: { value: 632 },
		});
		window.dispatchEvent(new Event('resize'));
		expect(anchor.style.translate).toBe('0 12px');
		pan(-90, 0);
		expect(anchor.style.left).toBe('262px');
		expect(anchor.style.translate).toBe('');
		root.querySelector<HTMLButtonElement>('[data-action-workflow-pool-collapse]')!.click();
		expect(anchor.style.left).toBe('');
	});

	it('fits the graph to the full canvas width while the preview docks in the corner', () => {
		const { root } = mountDemo();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const preview = root.querySelector<HTMLElement>('[data-action-workflow-runtime]')!;
		Object.defineProperties(viewport, { clientWidth: { value: 1000 }, clientHeight: { value: 600 } });
		vi.spyOn(preview, 'getBoundingClientRect').mockReturnValue(bounds(12, 12, 300, 246));
		window.dispatchEvent(new Event('resize'));
		expect(root.querySelector('[data-action-workflow-zoom]')?.textContent).toBe('100%');
	});

	it('reveals a selected node from under the docked preview without changing manual zoom', () => {
		const { root } = mountDemo();
		selectAction(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]')!.click();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		const node = root.querySelector<HTMLElement>('[data-action-workflow-node="feedback-head-pat"]')!;
		const preview = root.querySelector<HTMLElement>('[data-action-workflow-runtime]')!;
		vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(bounds(0, 40, 820, 580));
		vi.spyOn(preview, 'getBoundingClientRect').mockReturnValue(bounds(12, 52, 300, 246));
		vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(bounds(40, 160, 260, 150));
		window.dispatchEvent(new Event('resize'));
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		expect(graph.style.transform).toBe('scale(1.1)');
		expect(graph.parentElement!.style.transform).toBe('translate(284px, 0px)');
	});

	it('keeps the state anchor clear of the docked preview in the fitted view', () => {
		const { root } = mountDemo();
		const hub = root.querySelector<HTMLElement>('[data-action-workflow-node-kind="hub"]')!;
		const preview = root.querySelector<HTMLElement>('[data-action-workflow-runtime]')!;
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		vi.spyOn(preview, 'getBoundingClientRect').mockReturnValue(bounds(12, 12, 300, 246));
		const hubRect = vi.spyOn(hub, 'getBoundingClientRect').mockReturnValue(bounds(44, 200, 240, 88));
		window.dispatchEvent(new Event('resize'));
		expect(graph.parentElement!.style.transform).toBe('translate(0px, 70px)');
		hubRect.mockReturnValue(bounds(44, 400, 240, 88));
		window.dispatchEvent(new Event('resize'));
		expect(graph.parentElement!.style.transform).toBe('translate(0px, 70px)');
	});

	it('dismisses a child menu with Escape before clearing the current node', () => {
		const { root } = mountEditableDemo();
		selectAction(root);
		const menu = root.querySelector<HTMLDetailsElement>('[data-action-workflow-action-menu]')!;
		menu.open = true;
		menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(menu.open).toBe(false);
		expect(root.querySelector('[data-action-workflow-inspector]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute('aria-pressed')).toBe('true');
	});

	it('pans two-finger scroll on both axes at screen-pixel speed without zooming or selecting', () => {
		const { root } = mountDemo();
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		const node = graph.querySelector('[data-action-workflow-node="feedback-shy"]')!;
		const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 24.5, deltaY: -48.25 });
		node.dispatchEvent(wheel);
		expect(wheel.defaultPrevented).toBe(true);
		expect(graph.parentElement!.style.transform).toBe('translate(-24.5px, 48.25px)');
		expect(graph.style.transform).toBe('scale(1)');
		expect(node.getAttribute('aria-pressed')).toBe('false');
		expect(root.querySelector('[data-action-workflow-runtime]')!.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]')!.click();
		const previousPan = graph.parentElement!.style.transform.match(/-?[\d.]+/g)!.map(Number);
		graph.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX: 24.5, deltaY: -48.25 }));
		const nextPan = graph.parentElement!.style.transform.match(/-?[\d.]+/g)!.map(Number);
		expect(nextPan[0] - previousPan[0]).toBeCloseTo(-24.5);
		expect(nextPan[1] - previousPan[1]).toBeCloseTo(48.25);
	});

	it('restores the encoded ctrl-wheel pinch ratio and keeps its pointer anchor', () => {
		const { root } = mountDemo();
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		vi.spyOn(graph, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 30 } as DOMRect);
		graph.dispatchEvent(new WheelEvent('wheel', { bubbles: true, ctrlKey: true, clientX: 220, clientY: 130, deltaY: -100 * Math.log(1.5) }));
		expect(graph.style.transform).toBe('scale(1.5)');
		expect(graph.parentElement!.style.transform).toBe('translate(-100px, -50px)');
		expect(root.querySelector('[data-action-workflow-runtime]')!.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
	});

	it('handles cumulative WebKit pinch scales once and resumes after gestureend', () => {
		const { root } = mountDemo();
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		expect(gesture(graph, 'gesturestart', 1).defaultPrevented).toBe(true);
		expect(gesture(window, 'gesturechange', 1.2).defaultPrevented).toBe(true);
		expect(gesture(window, 'gesturechange', 1.3).defaultPrevented).toBe(true);
		expect(graph.style.transform).toBe('scale(1.3)');
		const duplicateWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100 });
		graph.dispatchEvent(duplicateWheel);
		expect(duplicateWheel.defaultPrevented).toBe(true);
		expect(graph.style.transform).toBe('scale(1.3)');
		gesture(window, 'gesturechange', 0);
		gesture(window, 'gesturechange', NaN);
		expect(graph.style.transform).toBe('scale(1.3)');
		expect(gesture(window, 'gestureend', 1.3).defaultPrevented).toBe(true);
		expect(gesture(window, 'gestureend', 1.3).defaultPrevented).toBe(false);
		graph.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
		expect(graph.style.transform).toBe('scale(1.3)');
	});

	it('keeps WebKit pinch alive across preview rerenders and stops it on blur or cleanup', () => {
		vi.useFakeTimers();
		const { root, cleanup } = mountStillHeadPatDemo();
		selectAction(root);
		const inspector = root.querySelector('[data-action-workflow-inspector-host]')!;
		expect(gesture(inspector, 'gesturestart', 1).defaultPrevented).toBe(false);
		expect(gesture(window, 'gesturechange', 1.2).defaultPrevented).toBe(false);
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger-chain]')!.click();
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		gesture(graph, 'gesturestart', 1);
		gesture(window, 'gesturechange', 1.2);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		const nextGraph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		expect(nextGraph).not.toBe(graph);
		gesture(window, 'gesturechange', 1.3);
		expect(nextGraph.style.transform).toBe('scale(1.3)');
		window.dispatchEvent(new Event('blur'));
		expect(gesture(window, 'gesturechange', 1.6).defaultPrevented).toBe(false);
		expect(nextGraph.style.transform).toBe('scale(1.3)');
		gesture(nextGraph, 'gesturestart', 1);
		cleanup();
		expect(gesture(window, 'gesturechange', 1.6).defaultPrevented).toBe(false);
		expect(gesture(root.querySelector('[data-action-workflow-graph]')!, 'gesturestart', 1).defaultPrevented).toBe(false);
	});

	it('pans from nodes and edges without selecting or triggering on drag release', () => {
		const { root } = mountDemo();
		selectAction(root);
		const selected = root.querySelector('[data-action-workflow-node][aria-pressed="true"]')!.getAttribute('data-action-workflow-node');
		for (const selector of ['[data-action-workflow-node="feedback-phone-call"]', '[data-action-workflow-edge-trigger-chain]']) {
			const target = root.querySelector(selector)!;
			pointer(target, 'pointerdown', 100, 100);
			pointer(window, 'pointermove', 160, 140);
			expect(root.querySelector('.is-panning')).not.toBeNull();
			pointer(window, 'pointerup', 160, 140);
			const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
			target.dispatchEvent(click);
			expect(click.defaultPrevented).toBe(true);
			expect(root.querySelector('.is-panning')).toBeNull();
			expect(root.querySelector('[data-action-workflow-node][aria-pressed="true"]')!.getAttribute('data-action-workflow-node')).toBe(selected);
			expect(root.querySelector('[data-action-workflow-runtime]')!.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
		}
		expect(root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!.style.transform).toBe('translate(120px, 80px)');
		const node = root.querySelector('[data-action-workflow-node="feedback-phone-call"]')!;
		pointer(node, 'pointerdown', 100, 100);
		pointer(window, 'pointermove', 102, 101);
		pointer(window, 'pointerup', 102, 101);
		node.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
		expect(root.querySelector('[data-action-workflow-node="feedback-phone-call"]')!.getAttribute('aria-pressed')).toBe('true');
		expect(root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!.style.transform).toBe('translate(120px, 80px)');
	});

	it('continues dragging across playback rerenders and clears pointer handlers on cancel and cleanup', () => {
		vi.useFakeTimers();
		const { root, cleanup } = mountStillHeadPatDemo();
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger-chain]')!.click();
		const viewport = root.querySelector('[data-action-workflow-graph-viewport]')!;
		pointer(viewport, 'pointerdown', 100, 100);
		pointer(window, 'pointermove', 120, 110);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-graph-viewport]')).not.toBe(viewport);
		pointer(window, 'pointermove', 150, 140);
		expect(root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!.style.transform).toBe('translate(50px, 40px)');
		pointer(window, 'pointercancel', 150, 140);
		pointer(window, 'pointermove', 180, 180);
		expect(root.querySelector('.is-panning')).toBeNull();
		expect(root.querySelector<HTMLElement>('.pet-action-workflow__graph-size')!.style.transform).toBe('translate(50px, 40px)');
		cleanup();
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		const transform = graph.style.transform;
		graph.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -120 }));
		expect(graph.style.transform).toBe(transform);
	});

	it('defaults to the state group with the most action nodes', () => {
		const demo = getPetPlaygroundDemoById('action-orchestration-workflow');
		const root = document.createElement('div');
		root.innerHTML = demo?.render() ?? '';
		const cleanup = demo?.setup(root) ?? (() => {});
		cleanups.push(cleanup);
		const data = createActionWorkflowPreviewData();
		const expected = data.viewModel.stateGroups.reduce((best, group) =>
			group.actions.length > best.actions.length
				|| (group.actions.length === best.actions.length && best.id === 'idle' && group.id !== 'idle')
				? group
				: best,
		data.viewModel.stateGroups[0]!);

		expect(root.querySelector<HTMLElement>('[data-action-workflow-state]')?.dataset.actionWorkflowState).toBe(expected.id);
		expect(root.querySelector<HTMLButtonElement>(`[data-action-workflow-state-option="${expected.id}"]`)?.getAttribute('aria-selected')).toBe('true');
	});

	it('renders and edits the user feedback group when its tab is selected', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-action-workflow-state="user-feedback"]')).not.toBeNull();
		expect(root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!.value).toBe('user-feedback');
		expect(root.textContent).toContain('点击上半身');
		expect(root.textContent).toContain('摸头反馈组');
		expect(root.textContent).toContain('回到静息');

		const headPatNode = root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-head-pat"]');
		expect(headPatNode).not.toBeNull();
		headPatNode?.click();
		const inspector = root.querySelector('[data-action-workflow-inspector]');
		expect(inspector?.textContent).toContain('回落目标');
		expect(inspector?.textContent).toContain('回到静息');
		expect(root.querySelector('[data-action-workflow-edge="chain-pet-click.head-feedback-head-pat"][data-action-workflow-edge-kind="trigger"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-edge-trigger="trigger-pet-click.head"]')?.textContent).toContain('点击上半身');

		cleanup();
	});

	it('keeps every line idle until a trigger edge is activated', () => {
		vi.useFakeTimers();
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-action-workflow-runtime]')?.textContent).toContain('待命');
		expect(root.querySelector('.pet-action-workflow__graph-edge.is-active')).toBeNull();
		expect(root.querySelector('[data-action-workflow-hub]')?.textContent).toContain('静息状态');
		expect(root.querySelector('[data-action-workflow-hub][aria-current="true"]')).not.toBeNull();
		expect(root.querySelectorAll('.pet-action-workflow__graph-node.is-active')).toHaveLength(1);

		vi.advanceTimersByTime(60_000);
		expect(root.querySelector('.pet-action-workflow__graph-edge.is-active')).toBeNull();

		cleanup();
		vi.useRealTimers();
	});

	it('runs only the clicked trigger edge and returns its looping action to the hub at the group hold', () => {
		vi.useFakeTimers();
		const { root, cleanup } = mountStillHeadPatDemo();
		const chainId = 'chain-pet-click.head-feedback-head-pat';
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-shy"]')?.click();
		const edge = root.querySelector<SVGPathElement>(`[data-action-workflow-edge-trigger-chain="${chainId}"]`);
		expect(edge).not.toBeNull();

		edge?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(root.querySelector(`[data-action-workflow-edge="${chainId}"].is-active`)).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('trigger');
		expect(root.querySelector(`[data-action-workflow-traveler="outbound"][data-action-workflow-traveler-chain="${chainId}"]`)).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-hub][aria-current="true"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute('aria-current')).toBe('false');
		expect(root.querySelector('[data-action-workflow-node="feedback-shy"]')?.classList.contains('pet-action-workflow__node--selected')).toBe(true);
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.classList.contains('pet-action-workflow__node--selected')).toBe(false);

		expect(root.querySelector('.pet-stage')?.classList.contains('pet--feedback-head-pat')).toBe(true);
		expect(root.querySelector('.pet-card')?.classList.contains('pet-card--flipping')).toBe(true);
		expect(root.querySelector('.pet-card__face--back .pet-image')?.getAttribute('src')).toContain('feedback-head-pat');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		expect(root.querySelector('[data-action-workflow-traveler]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-hub]')?.getAttribute('aria-current')).toBe('false');
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"][aria-current="true"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-shy"]')?.getAttribute('aria-current')).toBe('false');
		expect(root.querySelectorAll('.pet-action-workflow__graph-node.is-active')).toHaveLength(1);
		vi.advanceTimersByTime(4999 - PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('.pet-stage')?.classList.contains('pet--feedback-head-pat')).toBe(true);
		expect(root.querySelector('.pet-stage')?.getAttribute('data-pet-playback-mode')).toBe('loop');
		// The authored hold — not an unbounded presence lease — ends the loop.
		vi.advanceTimersByTime(1);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('fallback');
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"][aria-current="true"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-hub]')?.getAttribute('aria-current')).toBe('false');
		expect(root.querySelector(`[data-action-workflow-traveler="inbound"][data-action-workflow-traveler-chain="${chainId}"]`)).not.toBeNull();
		expect(root.querySelector(`[data-action-workflow-edge="${chainId}"].is-active`)).toBeNull();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
		expect(root.querySelector('.pet-action-workflow__graph-edge.is-active')).toBeNull();
		expect(root.querySelector('[data-action-workflow-traveler]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-hub][aria-current="true"]')).not.toBeNull();
		expect(root.querySelectorAll('.pet-action-workflow__graph-node.is-active')).toHaveLength(1);

		cleanup();
		vi.useRealTimers();
	});

	it('keeps discrete phase feedback without the traveler under reduced motion', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('matchMedia', (query: string) => ({
			matches: true,
			media: query,
			onchange: null,
			addEventListener() { },
			removeEventListener() { },
			addListener() { },
			removeListener() { },
			dispatchEvent: () => false,
		}));
		const { root, cleanup } = mountDemo();
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger="trigger-pet-click.head"]')!.click();
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('trigger');
		expect(root.querySelector('[data-action-workflow-traveler]')).toBeNull();
		expect(root.querySelector('.pet-action-workflow__graph-edge.is-active')).not.toBeNull();
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"][aria-current="true"]')).not.toBeNull();
		expect(root.querySelector('canvas.pet-clip')).toBeNull();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')!.click();
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('fallback');
		expect(root.querySelector('[data-action-workflow-traveler]')).toBeNull();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
		expect(root.querySelector('[data-action-workflow-hub][aria-current="true"]')).not.toBeNull();

		cleanup();
		vi.unstubAllGlobals();
	});

	it('keeps the hub current when an entrance is interrupted before landing', () => {
		vi.useFakeTimers();
		const { root } = mountStillHeadPatDemo();
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger="trigger-pet-click.head"]')!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS / 2);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')!.click();
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('fallback');
		expect(root.querySelector('[data-action-workflow-hub][aria-current="true"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute('aria-current')).toBe('false');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-hub][aria-current="true"]')).not.toBeNull();
		expect(root.querySelectorAll('.pet-action-workflow__graph-node.is-active')).toHaveLength(1);
	});

	it('exposes bound edges and labels as the same trigger control', () => {
		const { root, cleanup } = mountDemo();

		const edgeTriggers = root.querySelectorAll('path[data-action-workflow-edge-trigger-chain][aria-hidden="true"]');
		const labelTriggers = root.querySelectorAll('button.pet-action-workflow__edge-label[data-action-workflow-edge-trigger-chain]');
		expect(edgeTriggers.length).toBeGreaterThan(0);
		expect(labelTriggers).toHaveLength(edgeTriggers.length);
		expect(labelTriggers[0]?.getAttribute('data-action-workflow-edge-trigger-chain')).toBe(
			edgeTriggers[0]?.getAttribute('data-action-workflow-edge-trigger-chain'),
		);

		cleanup();
	});

	it('switches state groups and projects the scheduler random pool', () => {
		const { root, cleanup } = mountDemo();

		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		stateSelect.value = 'free-activity';
		stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(root.querySelector('[data-action-workflow-state="free-activity"]')).not.toBeNull();
		expect(root.querySelectorAll('[data-action-workflow-chain]').length).toBeGreaterThan(1);
		expect(root.textContent).toContain('随机自由活动池');
		expect(root.textContent).toContain('回到静息');

		// 中心辐射结构：所有触发边共享同一个 hub 出发点；随机池触发只渲染一个边标签
		const chainCount = root.querySelectorAll('[data-action-workflow-chain]').length;
		expect(root.querySelectorAll('[data-action-workflow-edge-kind="trigger"]')).toHaveLength(chainCount);
		expect(root.querySelectorAll('[data-action-workflow-edge-trigger="trigger-scheduler-pool"]')).toHaveLength(1);
		expect(root.querySelectorAll('[data-action-workflow-traveler]')).toHaveLength(0);
		expect(root.querySelectorAll('[data-action-workflow-node-kind="trigger"]')).toHaveLength(0);

		const idleSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		idleSelect.value = 'idle';
		idleSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(root.querySelector('[data-action-workflow-state="idle"]')).not.toBeNull();
		expect(root.textContent).toContain('默认动作组');
		expect(root.querySelector('[data-action-workflow-node-status="静息回落"]')).not.toBeNull();

		cleanup();
	});

	it('opens the general settings interval from the editable free-activity workspace', () => {
		const { root, cleanup } = mountEditableDemo();
		const openSettings = root.querySelector<HTMLButtonElement>('[data-action-workflow-general-settings]')!;
		const navigation = vi.fn();
		root.addEventListener(ACTION_WORKFLOW_NAVIGATE_EVENT, navigation);

		expect(openSettings.hidden).toBe(true);
		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		stateSelect.value = 'free-activity';
		stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(openSettings.hidden).toBe(false);
		openSettings.click();
		expect(navigation).toHaveBeenCalledWith(expect.objectContaining({ detail: { section: 'general' } }));

		stateSelect.value = 'idle';
		stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(openSettings.hidden).toBe(true);
		cleanup();
	});

	it('selects an action group node and syncs the inspector', () => {
		const { root, cleanup } = mountDemo();

		expect(root.querySelector('[data-action-workflow-inspector]')).toBeNull();

		const feedbackSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		feedbackSelect.value = 'user-feedback';
		feedbackSelect.dispatchEvent(new Event('change', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-shy"]')?.click();
		expect(root.querySelector('.pet-action-workflow__node--selected[data-action-workflow-node="feedback-shy"]')).not.toBeNull();
		expect(root.textContent).toContain('害羞反馈组');
		expect(root.querySelector('[data-action-workflow-inspector] .pet-action-workflow__inspector-section input.pet-ui-text-input')?.hasAttribute('readonly')).toBe(true);
		expect(root.querySelector('[data-action-workflow-duration]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-edit-behavior]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-edit-trigger]')).toBeNull();

		cleanup();
	});

	it.each([null, 'missing-action'])('restores %s as no selection instead of inspecting the first action', (selectedActionGroupId) => {
		const data = createActionWorkflowPreviewData();
		const state = { ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' as const, selectedActionGroupId };
		const root = document.createElement('div');
		root.innerHTML = renderActionWorkflowWorkspace(data, state);
		cleanups.push(mountActionWorkflowWorkspace(root, data, state));

		expect(root.querySelector('[data-action-workflow-node][aria-pressed="true"]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-inspector]')).toBeNull();
		expect(root.querySelector<HTMLElement>('[data-action-workflow-inspector-host]')!.hidden).toBe(true);
		expect(state.selectedActionGroupId).toBeNull();
		selectAction(root);
		expect(state.selectedActionGroupId).toBe('feedback-head-pat');
		root.querySelector<HTMLButtonElement>('[data-action-workflow-inspector-close]')!.click();
		expect(state.selectedActionGroupId).toBeNull();
	});

	it.each(['button', 'Escape', 'canvas'] as const)('dismisses the inspector using %s without changing playback or the canvas transform', (dismiss) => {
		vi.useFakeTimers();
		const { root } = mountStillHeadPatDemo();
		const stage = root.querySelector('.pet-stage');
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger="trigger-pet-click.head"]')!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		selectAction(root, 'feedback-shy');
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]')!.click();
		const viewport = root.querySelector<HTMLElement>('[data-action-workflow-graph-viewport]')!;
		pointer(viewport, 'pointerdown', 100, 100);
		pointer(window, 'pointermove', 150, 120);
		pointer(window, 'pointerup', 150, 120);
		// Consume the click generated by the drag release before a deliberate dismissal.
		viewport.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
		const graph = root.querySelector<HTMLElement>('[data-action-workflow-graph]')!;
		const zoom = graph.style.transform;
		const pan = graph.parentElement!.style.transform;
		expect(root.querySelector<HTMLElement>('[data-action-workflow-inspector-host]')!.hidden).toBe(false);
		if (dismiss === 'button') root.querySelector<HTMLButtonElement>('[data-action-workflow-inspector-close]')!.click();
		else if (dismiss === 'Escape') root.querySelector('[data-action-workflow-inspector]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		else viewport.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

		expect(root.querySelector('[data-action-workflow-inspector]')).toBeNull();
		expect(root.querySelector<HTMLElement>('[data-action-workflow-inspector-host]')!.hidden).toBe(true);
		expect(root.querySelector('[data-action-workflow-node][aria-pressed="true"]')).toBeNull();
		expect(root.querySelector<HTMLElement>('[data-action-workflow-graph]')!.style.transform).toBe(zoom);
		expect(root.querySelector<HTMLElement>('[data-action-workflow-graph]')!.parentElement!.style.transform).toBe(pan);
		expect(root.querySelector('.pet-stage')).toBe(stage);
		expect(root.querySelector('[data-action-workflow-runtime]')!.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		expect(root.querySelector('[data-action-workflow-runtime-action]')!.textContent).toBe('摸头反馈组');
	});

	it('opens one inspector at a time and leaves a newly selected state group unselected', () => {
		const { root } = mountDemo();
		selectAction(root);
		selectAction(root, 'feedback-shy');
		expect(root.querySelectorAll('[data-action-workflow-inspector]')).toHaveLength(1);
		expect(root.querySelector('[data-action-workflow-inspector] h3')!.textContent).toBe('害羞反馈组');
		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		stateSelect.value = 'expression';
		stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(root.querySelector('[data-action-workflow-node][aria-pressed="true"]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-inspector]')).toBeNull();
		expect(root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')!.disabled).toBe(true);
	});

	it('folds and restores the preview without restarting its looping playback', () => {
		vi.useFakeTimers();
		const { root } = mountStillHeadPatDemo();
		const stage = root.querySelector('.pet-stage');
		const toggle = root.querySelector<HTMLButtonElement>('[data-action-workflow-preview-toggle]')!;
		expect(toggle.getAttribute('aria-expanded')).toBe('true');
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger="trigger-pet-click.head"]')!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		toggle.click();
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		expect(root.querySelector('.pet-stage')).toBe(stage);
		expect(root.querySelector('[data-action-workflow-runtime]')!.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		vi.advanceTimersByTime(4_000);
		expect(root.querySelector('[data-action-workflow-runtime]')!.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		toggle.click();
		expect(toggle.getAttribute('aria-expanded')).toBe('true');
		expect(root.querySelector('.pet-stage')).toBe(stage);
		expect(root.querySelectorAll('[data-embedded-pet-stage]')).toHaveLength(1);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')!.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
	});

	it('exposes contextual editor actions from the selected inspector', () => {
		const { root, cleanup } = mountEditableDemo();
		selectAction(root);
		const events: Array<{ section: string; actionGroupId?: string; stateGroupId: string }> = [];
		root.addEventListener('pet-action-workflow:navigate-editor', (event) => {
			events.push((event as CustomEvent<{ section: string; actionGroupId: string; stateGroupId: string }>).detail);
		});

		const editAssets = root.querySelector<HTMLButtonElement>('[data-action-workflow-edit-assets="feedback-head-pat"]');
		expect(editAssets).not.toBeNull();
		editAssets?.click();
		expect(events).toEqual([{ section: 'assets', actionGroupId: 'feedback-head-pat', stateGroupId: 'user-feedback' }]);

		expect(root.querySelector('[data-action-workflow-open-assets-overview]')).toBeNull();

		cleanup();
	});

	it('shows the material pool as image-first cards with an inline preview', () => {
		const { root, cleanup } = mountEditableDemo();
		selectAction(root, 'feedback-shy');
		const materialSection = root.querySelector<HTMLElement>('[aria-label="动作素材"]');
		expect(materialSection).not.toBeNull();
		expect(materialSection?.querySelector('[data-action-workflow-edit-assets]')).not.toBeNull();
		expect(root.querySelectorAll('[data-action-workflow-edit-assets]')).toHaveLength(1);
		expect(materialSection?.querySelectorAll('.pet-action-workflow__material-item')).toHaveLength(3);
		expect(materialSection?.textContent).not.toContain('已启用');
		const ordinaryItem = Array.from(materialSection?.querySelectorAll<HTMLElement>('.pet-action-workflow__material-item') ?? [])
			.find((item) => !item.querySelector('.is-disabled') && !item.querySelector('.pet-action-workflow__material-badge--cover'));
		expect(ordinaryItem?.textContent).toBe('');

		const thumb = materialSection?.querySelector<HTMLButtonElement>('.pet-action-workflow__material-thumb:not([disabled])');
		expect(thumb).not.toBeNull();
		thumb?.click();
		expect(root.querySelector<HTMLElement>('[data-action-workflow-material-preview]')?.hidden).toBe(false);
		expect(root.querySelector<HTMLImageElement>('[data-action-workflow-material-preview-image]')?.src).toContain('pet-xiaoz');

		root.querySelector<HTMLElement>('[data-action-workflow-material-preview-close]')?.click();
		expect(root.querySelector<HTMLElement>('[data-action-workflow-material-preview]')?.hidden).toBe(true);
		cleanup();
	});

	it('keeps cover, disabled, missing and additional materials visible in the material grid', () => {
		const data = createActionWorkflowPreviewData();
		const group = data.viewModel.stateGroups.find((candidate) => candidate.id === 'user-feedback')!;
		const action = group.actions.find((candidate) => candidate.id === 'feedback-shy')!;
		const first = action.materials[0]!;
		const second = action.materials[1]!;
		const third = action.materials[2]!;
		action.materialCount = 4;
		action.enabledCount = 2;
		action.materials = [
			{ ...first, name: '封面素材', enabled: false, isCover: true },
			{ ...second, name: '普通素材', enabled: true, isCover: false },
			{ ...third, name: '缺图素材', enabled: false, isCover: false, src: null },
			{ ...second, name: '第四张素材', enabled: true, isCover: false },
		];
		const state = { ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' as const, selectedActionGroupId: action.id };
		const root = document.createElement('div');
		root.innerHTML = renderActionWorkflowWorkspace(data, state, { behaviorEditable: true });

		const materialSection = root.querySelector<HTMLElement>('[aria-label="动作素材"]')!;
		const items = materialSection.querySelectorAll<HTMLElement>('.pet-action-workflow__material-item');
		expect(materialSection.querySelector('h4')?.textContent).toContain('2 / 4 启用');
		expect(items).toHaveLength(4);
		expect(items[0]?.textContent).toContain('封面');
		expect(items[0]?.textContent).toContain('已禁用');
		expect(items[0]?.querySelector<HTMLButtonElement>('.pet-action-workflow__material-thumb')?.title).toContain('封面素材');
		expect(items[0]?.querySelector<HTMLButtonElement>('.pet-action-workflow__material-thumb')?.title).toContain('已禁用');
		expect(items[1]?.textContent).toBe('');
		expect(items[1]?.querySelector<HTMLButtonElement>('.pet-action-workflow__material-thumb')?.getAttribute('aria-label')).toContain('普通素材');
		expect(items[2]?.querySelector<HTMLButtonElement>('.pet-action-workflow__material-thumb')?.disabled).toBe(true);
		expect(items[2]?.textContent).toContain('无图');
		expect(items[3]?.querySelector<HTMLButtonElement>('.pet-action-workflow__material-thumb')?.title).toContain('第四张素材');
	});

	it('keeps derived facts in a collapsed disclosure without repeating trigger entries in the header', () => {
		const { root, cleanup } = mountDemo();
		selectAction(root);

		const inspector = root.querySelector<HTMLElement>('[data-action-workflow-inspector]')!;
		// 旧的只读摘要段与头部逐入口 chips 都被取消：触发入口由行为参数的触发方式选择器承接。
		expect(inspector.querySelector('[aria-label="触发摘要"]')).toBeNull();
		expect(inspector.querySelector('[aria-label="动作模板摘要"]')).toBeNull();
		expect(inspector.querySelector('[data-action-workflow-inspector-triggers]')).toBeNull();

		const info = inspector.querySelector<HTMLDetailsElement>('[data-action-workflow-blueprint-action-inspector]');
		expect(info).not.toBeNull();
		expect(info?.getAttribute('aria-label')).toBe('动作信息');
		expect(info?.open).toBe(false);
		expect(info?.textContent).toContain('动作信息');
		expect(info?.textContent).toContain('播放类型');
		expect(info?.textContent).toContain('回落目标');
		expect(info?.textContent).toContain('回到静息');

		cleanup();
	});

	it('orders the inspector by action content before derived metadata', () => {
		const { root, cleanup } = mountDemo();
		selectAction(root);

		const inspector = root.querySelector<HTMLElement>('[data-action-workflow-inspector]')!;
		const materials = inspector.querySelector<HTMLElement>('[aria-label="动作素材"]')!;
		const behavior = inspector.querySelector<HTMLElement>('[aria-label="行为参数"]')!;
		const info = inspector.querySelector<HTMLElement>('[data-action-workflow-blueprint-action-inspector]')!;
		const preview = inspector.querySelector<HTMLElement>('[data-action-workflow-preview-action]')!;
		const precedes = (first: Node, next: Node): boolean =>
			Boolean(first.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING);

		expect(precedes(materials, behavior)).toBe(true);
		expect(precedes(behavior, info)).toBe(true);
		expect(precedes(info, preview)).toBe(true);

		cleanup();
	});

	it('does not repeat the playback type inside the info disclosure when the behavior controls already show it', () => {
		const { root, cleanup } = mountEditableDemo();
		selectAction(root, 'feedback-shy');

		expect(root.querySelector<HTMLElement>('[aria-label="行为参数"]')?.textContent).toContain('播放类型');
		expect(root.querySelector<HTMLElement>('[data-action-workflow-blueprint-action-inspector]')?.textContent)
			.not.toContain('播放类型');

		cleanup();
	});

	it('gives a material repair direction above the material pool when no usable material is enabled', () => {
		const data = createActionWorkflowPreviewData();
		const group = data.viewModel.stateGroups.find((candidate) => candidate.id === 'user-feedback')!;
		const action = group.actions.find((candidate) => candidate.id === 'feedback-head-pat')!;
		action.materialCount = 0;
		action.enabledCount = 0;
		action.materials = [];
		const root = document.createElement('div');
		const state = { ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' as const };
		root.innerHTML = renderActionWorkflowWorkspace(data, state, { behaviorEditable: false });
		const cleanup = mountActionWorkflowWorkspace(root, data, state, { behaviorEditable: false });
		cleanups.push(cleanup);
		selectAction(root);

		const inspector = root.querySelector<HTMLElement>('[data-action-workflow-inspector]')!;
		const repair = inspector.querySelector<HTMLElement>('[data-action-workflow-inspector-repair]');
		expect(repair?.textContent).toContain('请进入“管理素材”启用至少一张可用素材');
		// 异常提示属于最高优先级信息，位于素材区之前，且不再被折叠进动作信息。
		expect(root.querySelector('[data-action-workflow-blueprint-action-inspector] [data-action-workflow-inspector-repair]')).toBeNull();
		const materials = inspector.querySelector<HTMLElement>('[aria-label="动作素材"]')!;
		expect(Boolean(repair!.compareDocumentPosition(materials) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

		cleanup();
	});

	it('opens action creation with the active state group context', () => {
		const { root, cleanup } = mountEditableDemo();
		const events: Array<{ section: string; stateGroupId: string }> = [];
		root.addEventListener('pet-action-workflow:navigate-editor', (event) => {
			events.push((event as CustomEvent<{ section: string; stateGroupId: string }>).detail);
		});

		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		stateSelect.value = 'expression';
		stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		const createAction = root.querySelector<HTMLButtonElement>('[data-action-workflow-create-action]');
		expect(createAction).not.toBeNull();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-menu-trigger]')!.click();
		expect(root.querySelector('[data-action-workflow-create-context]')?.textContent).toBe('表情');
		createAction?.click();

		expect(events).toEqual([{ section: 'action-create', stateGroupId: 'expression' }]);
		expect(root.querySelector<HTMLElement>('[data-action-workflow-menu]')!.hidden).toBe(true);
		cleanup();
	});

	it('keeps a visible floating action-group creation affordance in the canvas context', () => {
		const { root, cleanup } = mountEditableDemo();
		const events: Array<{ section: string; stateGroupId: string }> = [];
		root.addEventListener('pet-action-workflow:navigate-editor', (event) => {
			events.push((event as CustomEvent<{ section: string; stateGroupId: string }>).detail);
		});
		const createAction = root.querySelector<HTMLButtonElement>('[data-action-workflow-create-action-float]')!;

		expect(createAction.type).toBe('button');
		expect(createAction.getAttribute('aria-label')).toBe('添加动作组 · 用户反馈');
		expect(createAction.getAttribute('title')).toBeNull();
		expect(root.querySelector<HTMLElement>('[data-action-workflow-create-action-anchor]')?.hidden).toBe(false);
		createAction.click();

		expect(events).toEqual([{ section: 'action-create', stateGroupId: 'user-feedback' }]);
		expect(root.querySelector<HTMLElement>('[data-action-workflow-menu]')!.hidden).toBe(true);
		cleanup();
	});

	it('hides the floating creation affordance for idle and refreshes its state context', () => {
		const { root, cleanup } = mountEditableDemo();
		const events: Array<{ section: string; stateGroupId: string }> = [];
		root.addEventListener('pet-action-workflow:navigate-editor', (event) => {
			events.push((event as CustomEvent<{ section: string; stateGroupId: string }>).detail);
		});
		const anchor = root.querySelector<HTMLElement>('[data-action-workflow-create-action-anchor]')!;
		const createAction = root.querySelector<HTMLButtonElement>('[data-action-workflow-create-action-float]')!;
		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;

		stateSelect.value = 'idle';
		stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(anchor.hidden).toBe(true);
		createAction.click();
		expect(events).toHaveLength(0);
		stateSelect.value = 'expression';
		stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(anchor.hidden).toBe(false);
		expect(createAction.ariaLabel).toBe('添加动作组 · 表情');
		expect(createAction.getAttribute('title')).toBeNull();
		cleanup();
	});

	it('navigates the title menu by keyboard and dismisses it before clearing the selected node', () => {
		const { root, cleanup } = mountEditableDemo();
		document.body.append(root);
		try {
			selectAction(root);
			const trigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-menu-trigger]')!;
			const menu = root.querySelector<HTMLElement>('[data-action-workflow-menu]')!;
			const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
			trigger.focus();
			trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
			expect(menu.hidden).toBe(false);
			expect(document.activeElement).toBe(items[0]);
			items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
			expect(document.activeElement).toBe(items[1]);
			items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
			expect(document.activeElement).toBe(items[2]);
			items[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			expect(menu.hidden).toBe(true);
			expect(document.activeElement).toBe(trigger);
			expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute('aria-pressed')).toBe('true');
			trigger.click();
			root.querySelector('[data-action-workflow-state-select]')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
			expect(menu.hidden).toBe(true);
			cleanup();
			trigger.click();
			expect(menu.hidden).toBe(true);
		} finally {
			root.remove();
		}
	});

	it('keeps only view commands in the idle title menu and skips hidden creation when focusing', () => {
		const { root } = mountEditableDemo();
		document.body.append(root);
		try {
			const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
			stateSelect.value = 'idle';
			stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
			root.querySelector<HTMLButtonElement>('[data-action-workflow-menu-trigger]')!.click();
			const menu = root.querySelector<HTMLElement>('[data-action-workflow-menu]')!;
			expect(menu.querySelector<HTMLButtonElement>('[data-action-workflow-create-action]')!.hidden).toBe(true);
			expect(menu.querySelector<HTMLElement>('[role="separator"]')!.hidden).toBe(true);
			expect(document.activeElement).toBe(menu.querySelector('[data-action-workflow-zoom-reset]'));
			root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option][aria-selected="true"]')!.focus();
			expect(menu.hidden).toBe(true);
			expect(root.querySelector<HTMLElement>('[data-action-workflow-create-action-anchor]')?.hidden).toBe(true);
		} finally {
			root.remove();
		}
	});

	it('shares preview visibility and reset commands with the existing canvas controls', () => {
		const { root } = mountEditableDemo();
		selectAction(root);
		const trigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-menu-trigger]')!;
		const menuPreview = root.querySelector<HTMLButtonElement>('[data-action-workflow-preview-visibility]')!;
		const previewToggle = root.querySelector<HTMLButtonElement>('[data-action-workflow-preview-toggle]')!;
		const stage = root.querySelector('[data-action-workflow-runtime-pet]')!.firstElementChild;
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]')!.click();
		const transform = root.querySelector('[data-action-workflow-graph]')!.getAttribute('style');
		trigger.click();
		menuPreview.click();
		expect(menuPreview.textContent).toBe('展开实时预览');
		expect(previewToggle.getAttribute('aria-expanded')).toBe('false');
		expect(root.querySelector('[data-action-workflow-runtime-pet]')!.firstElementChild).toBe(stage);
		expect(root.querySelector('[data-action-workflow-graph]')!.getAttribute('style')).toBe(transform);
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')?.getAttribute('aria-pressed')).toBe('true');
		previewToggle.click();
		expect(menuPreview.textContent).toBe('收起实时预览');
		trigger.click();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-menu] [data-action-workflow-zoom-reset]')!.click();
		expect(root.querySelector('[data-action-workflow-zoom]')!.textContent).toBe('100%');
		expect(root.querySelector<HTMLElement>('[data-action-workflow-menu]')!.hidden).toBe(true);
	});

	it('switches state groups from tabs and keeps creation context in sync', () => {
		const { root } = mountEditableDemo();
		selectAction(root);
		const expressionTab = root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="expression"]')!;
		expect(expressionTab.getAttribute('role')).toBe('tab');
		expect(expressionTab.getAttribute('aria-selected')).toBe('false');
		expressionTab.click();
		expect(root.querySelector('[data-action-workflow-node="feedback-head-pat"]')).toBeNull();
		expect(expressionTab.getAttribute('aria-selected')).toBe('true');
		expect(expressionTab.tabIndex).toBe(0);
		expect(root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!.value).toBe('expression');
		expect(root.querySelector('[data-action-workflow-create-context]')!.textContent).toBe('表情');
		expect(root.querySelector('[data-action-workflow-state="expression"]')).not.toBeNull();
	});

	it('supports roving arrow, Home, and End keys across state tabs', () => {
		const { root } = mountEditableDemo();
		document.body.append(root);
		try {
		const feedbackTab = root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="user-feedback"]')!;
		feedbackTab.focus();
		feedbackTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
		const expressionTab = root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="expression"]')!;
		expect(document.activeElement).toBe(expressionTab);
		expect(expressionTab.getAttribute('aria-selected')).toBe('true');
		expect(root.querySelector('[data-action-workflow-state="expression"]')).not.toBeNull();

		expressionTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
		expect(root.querySelector('[data-action-workflow-state="idle"]')).not.toBeNull();
		const idleTab = root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="idle"]')!;
		idleTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
		expect(document.activeElement).toBe(root.querySelector('[data-action-workflow-state-option="working"]'));
		expect(root.querySelector('[data-action-workflow-state="working"]')).not.toBeNull();
		} finally {
			root.remove();
		}
	});

	it('preserves the live stage and playback while selecting nodes and zooming', () => {
		vi.useFakeTimers();
		const { root } = mountStillHeadPatDemo();
		const stage = root.querySelector('.pet-stage');
		const zoomIn = root.querySelector('[data-action-workflow-zoom-in]');
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger="trigger-pet-click.head"]')!.click();
		vi.advanceTimersByTime(1000);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-node="feedback-shy"]')!.click();
		root.querySelector<HTMLButtonElement>('[data-action-workflow-zoom-in]')!.click();
		expect(root.querySelector('.pet-stage')).toBe(stage);
		expect(root.querySelector('[data-action-workflow-zoom-in]')).toBe(zoomIn);
		expect(stage?.classList.contains('pet--feedback-head-pat')).toBe(true);
		expect(root.querySelector('[data-action-workflow-runtime-action]')?.textContent).toBe('摸头反馈组');
		expect(root.querySelector('[data-action-workflow-inspector] h3')?.textContent).toBe('害羞反馈组');
		vi.advanceTimersByTime(3000 + PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		root.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
	});

	it('restarts the latest requested line after returning, without an old return timer interrupting it', () => {
		vi.useFakeTimers();
		const { root } = mountDemo();
		const trigger = (token: string) => root.querySelector<HTMLButtonElement>(`button[data-action-workflow-edge-trigger="trigger-${token}"]`)!.click();
		trigger('pet-click.head');
		vi.advanceTimersByTime(1000);
		trigger('pet-click.body');
		trigger('context-menu.feedback');
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('.pet-stage')?.classList.contains('pet--feedback-phone-call')).toBe(true);
		expect(root.querySelector('[data-action-workflow-runtime-action]')?.textContent).toBe('电话反馈组');
		vi.advanceTimersByTime(4000);
		expect(root.querySelector('.pet-stage')?.classList.contains('pet--feedback-phone-call')).toBe(true);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-stop]')!.click();
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
		root.querySelector<HTMLButtonElement>('[data-action-workflow-replay]')!.click();
		expect(root.querySelector('.pet-stage')?.classList.contains('pet--feedback-phone-call')).toBe(true);
	});

	it('keeps working active until stopped and cancels playback when changing state groups', () => {
		vi.useFakeTimers();
		const { root } = mountDemo();
		const stage = root.querySelector('.pet-stage');
		const stateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		stateSelect.value = 'working';
		stateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger="trigger-working-signal"]')!.click();
		vi.advanceTimersByTime(30_000);
		expect(stage?.classList.contains('pet--working')).toBe(true);
		const feedbackSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-state-select]')!;
		feedbackSelect.value = 'user-feedback';
		feedbackSelect.dispatchEvent(new Event('change', { bubbles: true }));
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('.pet-stage')).toBe(stage);
		expect(stage?.classList.contains('pet--idle')).toBe(true);
		expect(root.querySelector('.pet-action-workflow__graph-edge.is-active')).toBeNull();
	});

	it('cleans up animation and return timers when unmounted during a flip', () => {
		vi.useFakeTimers();
		const { root, cleanup } = mountDemo();
		root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger="trigger-pet-click.head"]')!.click();
		cleanup();
		expect(vi.getTimerCount()).toBe(0);
		expect(root.querySelector('.pet-stage')).toBeNull();
	});

	it('uses shared primitives for status, rows, and fields', () => {
		const { root, cleanup } = mountDemo();
		selectAction(root);

		// 头部逐触发 chips 已移除；chip 共享类的保留用法由未连接动作的「未连接」标记锁定。
		expect(root.querySelectorAll('.pet-ui-list-row').length).toBeGreaterThanOrEqual(3);
		// 动作模板、时长，以及只读帧里保留禁用态的快捷回复说话池卡。
		expect(root.querySelectorAll('.pet-ui-field')).toHaveLength(3);

		cleanup();
	});

	it('renders editable behavior controls in the inspector when behavior editing is enabled', () => {
		const { root, cleanup } = mountEditableDemo();
		selectAction(root);

		const durationInput = root.querySelector<HTMLInputElement>('[data-action-workflow-duration="feedback-head-pat"]');
		expect(durationInput).not.toBeNull();
		expect(durationInput?.type).toBe('range');
		expect(durationInput?.disabled).toBe(false);
		expect(root.querySelector('[data-action-workflow-duration-output="feedback-head-pat"]')).not.toBeNull();

		const templateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-template="feedback-head-pat"]');
		expect(templateSelect).not.toBeNull();
		expect(templateSelect?.disabled).toBe(false);
		expect((templateSelect?.options.length ?? 0) > 1).toBe(true);
		const templateGroups = Array.from(templateSelect?.querySelectorAll('optgroup') ?? []);
		expect(templateGroups.length).toBe(3);
		expect(templateGroups.map((group) => group.label)).toEqual([
			'当前动作组模板',
			'共享代表模板',
			'其他动作组模板',
		]);
		expect(templateGroups[1]?.querySelector('option[value="expression-pop"]')?.textContent).toBe('弹起回落');

		const triggerSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-trigger="feedback-head-pat"]');
		expect(triggerSelect).not.toBeNull();
		expect(triggerSelect?.value).toBe('pet-click.head');
		expect(triggerSelect?.querySelectorAll('optgroup').length).toBeGreaterThanOrEqual(2);

		expect(root.querySelector('[data-action-workflow-edit-behavior]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-edit-trigger]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-edit-assets="feedback-head-pat"]')).not.toBeNull();

		cleanup();
	});

	it('emits behavior update events from the inspector duration and template controls', () => {
		const { root, cleanup } = mountEditableDemo();
		selectAction(root);
		const events: ActionWorkflowBehaviorUpdateDetail[] = [];
		root.addEventListener('pet-action-workflow:update-behavior', (event) => {
			events.push((event as CustomEvent<ActionWorkflowBehaviorUpdateDetail>).detail);
		});

		const durationInput = root.querySelector<HTMLInputElement>('[data-action-workflow-duration="feedback-head-pat"]')!;
		durationInput.value = '8000';
		durationInput.dispatchEvent(new Event('input', { bubbles: true }));
		expect(events[events.length - 1]).toMatchObject({
			actionGroupId: 'feedback-head-pat',
			actionName: '摸头反馈组',
			kind: 'duration',
			phase: 'preview',
			patch: { durationMs: 8000 },
		});
		expect(root.querySelector('[data-action-workflow-duration-output="feedback-head-pat"]')?.textContent).toBe('8 秒');

		durationInput.dispatchEvent(new Event('change', { bubbles: true }));
		expect(events[events.length - 1]).toMatchObject({
			actionGroupId: 'feedback-head-pat',
			kind: 'duration',
			phase: 'commit',
			corrected: false,
			patch: { durationMs: 8000 },
		});
		expect(events[events.length - 1]?.patch.selectedAppliedActionId).toBe(
			root.querySelector<HTMLSelectElement>('[data-action-workflow-template="feedback-head-pat"]')?.value || null,
		);

		const templateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-template="feedback-head-pat"]')!;
		const nextOption = Array.from(templateSelect.options).find(
			(option) => option.value !== '' && option.value !== templateSelect.value,
		)!;
		templateSelect.value = nextOption.value;
		templateSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(events[events.length - 1]).toMatchObject({
			actionGroupId: 'feedback-head-pat',
			kind: 'template',
			phase: 'commit',
			patch: { selectedAppliedActionId: nextOption.value },
			templateLabel: nextOption.textContent?.trim(),
		});

		cleanup();
	});

	it('emits a trigger update event from the inspector trigger control', () => {
		const { root, cleanup } = mountEditableDemo();
		selectAction(root);
		const events: ActionWorkflowTriggerUpdateDetail[] = [];
		root.addEventListener('pet-action-workflow:update-trigger', (event) => {
			events.push((event as CustomEvent<ActionWorkflowTriggerUpdateDetail>).detail);
		});

		const triggerSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-trigger="feedback-head-pat"]')!;
		triggerSelect.value = '';
		triggerSelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(events).toEqual([{
			actionGroupId: 'feedback-head-pat',
			previousToken: 'pet-click.head',
			nextToken: null,
			nextActionGroupId: null,
			label: '摸头反馈组',
		}]);

		cleanup();
	});

	it('renders grouped custom menus over hidden native proxies in the inspector', () => {
		const { root, cleanup } = mountEditableDemo();
		selectAction(root);

		const templateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-template="feedback-head-pat"]')!;
		expect(templateSelect.classList.contains('pet-ui-native-select-proxy')).toBe(true);
		expect(templateSelect.getAttribute('aria-hidden')).toBe('true');
		expect(templateSelect.tabIndex).toBe(-1);
		const templateMenu = root.querySelector<HTMLElement>('[data-action-workflow-template-menu="feedback-head-pat"]')!;
		expect(Array.from(templateMenu.querySelectorAll('.pet-ui-select-menu__group-label')).map((label) => label.textContent)).toEqual([
			'当前动作组模板',
			'共享代表模板',
			'其他动作组模板',
		]);
		const templateOptions = Array.from(templateMenu.querySelectorAll<HTMLButtonElement>('[data-select-menu-option]'));
		expect(templateOptions.map((option) => option.dataset.selectMenuValue)).toEqual(
			Array.from(templateSelect.options).filter((option) => !option.disabled).map((option) => option.value),
		);
		expect(templateOptions.find((option) => option.dataset.selectMenuValue === templateSelect.value)?.getAttribute('aria-selected')).toBe('true');

		const triggerMenu = root.querySelector<HTMLElement>('[data-action-workflow-trigger-menu="feedback-head-pat"][data-action-workflow-trigger-menu-current="pet-click.head"]')!;
		expect(Array.from(triggerMenu.querySelectorAll('.pet-ui-select-menu__group-label')).map((label) => label.textContent)).toEqual(['用户互动', 'AI 聊天']);
		expect(triggerMenu.querySelector('[data-select-menu-option][data-select-menu-value=""]')?.textContent).toContain('解除此触发');
		const addMenu = root.querySelector<HTMLElement>('[data-action-workflow-trigger-menu="feedback-head-pat"][data-action-workflow-trigger-menu-current=""]')!;
		expect(addMenu.querySelector('[data-select-menu-option][data-select-menu-value=""]')?.textContent).toContain('添加触发');
		expect(addMenu.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')?.textContent).toContain('添加触发');
		expect(addMenu.querySelector('.pet-ui-select-menu__group-label')?.textContent).toBe('用户互动');

		cleanup();
	});

	it('commits template and trigger choices from the custom menus through the hidden proxies', () => {
		const { root, cleanup } = mountEditableDemo();
		document.body.append(root);
		try {
			selectAction(root);
			const behaviorEvents: ActionWorkflowBehaviorUpdateDetail[] = [];
			root.addEventListener('pet-action-workflow:update-behavior', (event) => {
				behaviorEvents.push((event as CustomEvent<ActionWorkflowBehaviorUpdateDetail>).detail);
			});
			const triggerEvents: ActionWorkflowTriggerUpdateDetail[] = [];
			root.addEventListener('pet-action-workflow:update-trigger', (event) => {
				triggerEvents.push((event as CustomEvent<ActionWorkflowTriggerUpdateDetail>).detail);
			});

			const templateMenu = root.querySelector<HTMLElement>('[data-action-workflow-template-menu="feedback-head-pat"]')!;
			const templateTrigger = templateMenu.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')!;
			templateTrigger.click();
			expect(templateTrigger.getAttribute('aria-expanded')).toBe('true');
			templateMenu.querySelector<HTMLButtonElement>('[data-select-menu-option][data-select-menu-value="expression-pop"]')!.click();
			const templateSelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-template="feedback-head-pat"]')!;
			expect(templateSelect.value).toBe('expression-pop');
			expect(behaviorEvents[behaviorEvents.length - 1]).toMatchObject({
				actionGroupId: 'feedback-head-pat',
				kind: 'template',
				phase: 'commit',
				patch: { selectedAppliedActionId: 'expression-pop' },
				templateLabel: '弹起回落',
			});
			expect(templateTrigger.getAttribute('aria-expanded')).toBe('false');
			expect(document.activeElement).toBe(templateTrigger);
			expect(templateTrigger.textContent).toContain('弹起回落');

			const triggerMenu = root.querySelector<HTMLElement>('[data-action-workflow-trigger-menu="feedback-head-pat"][data-action-workflow-trigger-menu-current="pet-click.head"]')!;
			triggerMenu.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')!.click();
			triggerMenu.querySelector<HTMLButtonElement>('[data-select-menu-option][data-select-menu-value=""]')!.click();
			expect(triggerEvents).toEqual([{
				actionGroupId: 'feedback-head-pat',
				previousToken: 'pet-click.head',
				nextToken: null,
				nextActionGroupId: null,
				label: '摸头反馈组',
			}]);
		} finally {
			root.remove();
			cleanup();
		}
	});

	it('rebuilds trigger menus across selection changes without stale listeners', () => {
		const { root, cleanup } = mountEditableDemo();
		document.body.append(root);
		try {
			selectAction(root, 'feedback-shy');
			const shyMenus = Array.from(root.querySelectorAll<HTMLElement>('[data-action-workflow-trigger-menu="feedback-shy"]'));
			expect(shyMenus).toHaveLength(3);
			const openTrigger = shyMenus[0]!.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')!;
			openTrigger.click();
			expect(openTrigger.getAttribute('aria-expanded')).toBe('true');

			selectAction(root, 'feedback-head-pat');
			expect(root.querySelector('[data-action-workflow-trigger-menu="feedback-shy"]')).toBeNull();
			expect(shyMenus[0]!.isConnected).toBe(false);
			expect(openTrigger.getAttribute('aria-expanded')).toBe('false');
			expect(root.querySelector('[data-action-workflow-select-menu] [aria-expanded="true"]')).toBeNull();

			// 旧菜单已随重绘 dispose：再触发旧 trigger 不影响新 DOM。
			openTrigger.click();
			expect(root.querySelector('[data-action-workflow-select-menu] [aria-expanded="true"]')).toBeNull();

			const headPatTrigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-trigger-menu="feedback-head-pat"][data-action-workflow-trigger-menu-current="pet-click.head"] [data-select-menu-trigger]')!;
			headPatTrigger.click();
			expect(headPatTrigger.getAttribute('aria-expanded')).toBe('true');
			expect(headPatTrigger.closest('.pet-ui-select-menu')!.querySelector<HTMLElement>('.pet-ui-select-menu__list')!.hidden).toBe(false);

			document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
			expect(headPatTrigger.getAttribute('aria-expanded')).toBe('false');
		} finally {
			root.remove();
			cleanup();
		}
	});

	it('restores focus to the matching inspector menu trigger when the selection re-renders', () => {
		const { root, cleanup } = mountEditableDemo();
		document.body.append(root);
		try {
			selectAction(root);
			const templateTrigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-template-menu="feedback-head-pat"] [data-select-menu-trigger]')!;
			templateTrigger.focus();
			expect(document.activeElement).toBe(templateTrigger);
			selectAction(root, 'feedback-shy');
			const nextTrigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-template-menu="feedback-shy"] [data-select-menu-trigger]');
			expect(nextTrigger).not.toBeNull();
			expect(document.activeElement).toBe(nextTrigger);

			// 动态触发实例按 token 键恢复：同一节点重绘（再次点击选中节点）后回到同一实例。
			const shyAiTrigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-trigger-menu="feedback-shy"][data-action-workflow-trigger-menu-current="ai.expression.shy"] [data-select-menu-trigger]')!;
			shyAiTrigger.focus();
			selectAction(root, 'feedback-shy');
			expect(document.activeElement).toBe(
				root.querySelector('[data-action-workflow-trigger-menu="feedback-shy"][data-action-workflow-trigger-menu-current="ai.expression.shy"] [data-select-menu-trigger]'),
			);
			// 目标菜单键在新选中对象上不存在时不强行恢复焦点。
			root.querySelector<HTMLButtonElement>('[data-action-workflow-trigger-menu="feedback-shy"][data-action-workflow-trigger-menu-current="ai.expression.shy"] [data-select-menu-trigger]')!.focus();
			selectAction(root, 'feedback-head-pat');
			expect(root.querySelector('[data-action-workflow-trigger-menu-current="ai.expression.shy"]')).toBeNull();
			expect(document.activeElement).toBe(document.body);
		} finally {
			root.remove();
			cleanup();
		}
	});

	it('supports keyboard interaction and mutual exclusion between inspector menus', () => {
		const { root, cleanup } = mountEditableDemo();
		document.body.append(root);
		try {
			selectAction(root);
			const templateTrigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-template-menu="feedback-head-pat"] [data-select-menu-trigger]')!;
			templateTrigger.focus();
			templateTrigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
			expect(templateTrigger.getAttribute('aria-expanded')).toBe('true');
			const templateMenu = templateTrigger.closest('.pet-ui-select-menu')!;
			expect(document.activeElement).toBe(templateMenu.querySelector('[data-select-menu-option][aria-selected="true"]'));

			const addTriggerTrigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-trigger-menu="feedback-head-pat"][data-action-workflow-trigger-menu-current=""] [data-select-menu-trigger]')!;
			addTriggerTrigger.click();
			expect(templateTrigger.getAttribute('aria-expanded')).toBe('false');
			expect(addTriggerTrigger.getAttribute('aria-expanded')).toBe('true');

			const addMenu = addTriggerTrigger.closest('.pet-ui-select-menu')!;
			const focusedOption = addMenu.querySelector<HTMLElement>('[data-select-menu-option]')!;
			expect(document.activeElement).toBe(focusedOption);
			focusedOption.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			expect(addTriggerTrigger.getAttribute('aria-expanded')).toBe('false');
			expect(document.activeElement).toBe(addTriggerTrigger);
			expect(root.querySelector('[data-action-workflow-inspector]')).not.toBeNull();

			// 菜单已关闭时 Escape 维持既有行为：清空选中并把焦点交还画布节点。
			addTriggerTrigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			expect(root.querySelector('[data-action-workflow-inspector]')).toBeNull();
			expect(document.activeElement).toBe(root.querySelector('[data-action-workflow-node="feedback-head-pat"]'));
		} finally {
			root.remove();
			cleanup();
		}
	});

	it('keeps the no-trigger empty option when an action has no bindings', () => {
		const suite = createBuiltinPetSuite();
		const { root, cleanup } = mountEditableDemo({
			...suite,
			triggerBindings: { ...sanitizePetTriggerBindings(suite.triggerBindings), 'pet-click.head': null },
		});
		selectAction(root);

		const addMenu = root.querySelector<HTMLElement>('[data-action-workflow-trigger-menu="feedback-head-pat"][data-action-workflow-trigger-menu-current=""]')!;
		const firstOption = addMenu.querySelector<HTMLButtonElement>('[data-select-menu-option]')!;
		expect(firstOption.dataset.selectMenuValue).toBe('');
		expect(firstOption.textContent).toContain('无触发');
		expect(addMenu.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')!.textContent).toContain('无触发');
		expect(root.querySelectorAll('[data-action-workflow-trigger-menu="feedback-head-pat"]')).toHaveLength(1);

		cleanup();
	});

	it('shows a disabled template display that never opens a menu', () => {
		const { root, cleanup } = mountDemo();
		selectAction(root);

		const display = root.querySelector<HTMLElement>('[data-action-workflow-template-display="feedback-head-pat"]');
		expect(display).not.toBeNull();
		const trigger = display!.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')!;
		expect(trigger.disabled).toBe(true);
		trigger.click();
		expect(trigger.getAttribute('aria-expanded')).toBe('false');
		expect(display!.querySelector<HTMLElement>('.pet-ui-select-menu__list')!.hidden).toBe(true);
		expect(root.querySelector('[data-action-workflow-template="feedback-head-pat"]')).toBeNull();

		cleanup();
	});

	it('shows a disabled template display in the editable inspector when templates are locked', () => {
		const data = createActionWorkflowPreviewData();
		const group = data.viewModel.stateGroups.find((candidate) => candidate.id === 'user-feedback')!;
		const action = group.actions.find((candidate) => candidate.id === 'feedback-head-pat')!;
		action.canEditTemplate = false;
		const root = document.createElement('div');
		root.innerHTML = renderActionWorkflowWorkspace(
			data,
			{ ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' },
			{ behaviorEditable: true },
		);
		const cleanup = mountActionWorkflowWorkspace(
			root,
			data,
			{ ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' },
			{ behaviorEditable: true },
		);
		cleanups.push(cleanup);
		selectAction(root);

		const display = root.querySelector<HTMLElement>('[data-action-workflow-template-display="feedback-head-pat"]');
		expect(display).not.toBeNull();
		const trigger = display!.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')!;
		expect(trigger.disabled).toBe(true);
		trigger.click();
		expect(trigger.getAttribute('aria-expanded')).toBe('false');
		expect(root.querySelector('[data-action-workflow-template="feedback-head-pat"]')).toBeNull();

		cleanup();
	});

	it('binds an unbound trigger to the group chosen from the custom menu', () => {
		const suite = createBuiltinPetSuite();
		const { root, cleanup } = mountEditableDemo({
			...suite,
			triggerBindings: { ...sanitizePetTriggerBindings(suite.triggerBindings), 'pet-click.head': null },
		});
		document.body.append(root);
		try {
			const triggerEvents: ActionWorkflowTriggerUpdateDetail[] = [];
			root.addEventListener('pet-action-workflow:update-trigger', (event) => {
				triggerEvents.push((event as CustomEvent<ActionWorkflowTriggerUpdateDetail>).detail);
			});

			openNotices(root);
			root.querySelector<HTMLButtonElement>('[data-action-workflow-edge-unavailable][aria-label*="点击上半身"]')!.click();
			const menu = root.querySelector<HTMLElement>('[data-action-workflow-bind-target-menu]')!;
			expect(menu.querySelectorAll('.pet-ui-select-menu__group-label').length).toBeGreaterThanOrEqual(2);
			const menuTrigger = menu.querySelector<HTMLButtonElement>('[data-select-menu-trigger]')!;
			expect(document.activeElement).toBe(menuTrigger);
			menuTrigger.click();
			menu.querySelector<HTMLButtonElement>('[data-select-menu-option][data-select-menu-value="feedback-shy"]')!.click();
			const proxy = root.querySelector<HTMLSelectElement>('[data-action-workflow-bind-target]')!;
			expect(proxy.value).toBe('feedback-shy');
			root.querySelector<HTMLButtonElement>('[data-action-workflow-bind-trigger="pet-click.head"]')!.click();
			expect(triggerEvents).toEqual([{
				actionGroupId: 'feedback-shy',
				previousToken: null,
				nextToken: 'pet-click.head',
				nextActionGroupId: 'feedback-shy',
				label: '害羞反馈组',
			}]);
		} finally {
			root.remove();
			cleanup();
		}
	});

	it('opens a context menu for an editable edge and emits an unbind update', () => {
		const { root, cleanup } = mountEditableDemo();
		const events: ActionWorkflowTriggerUpdateDetail[] = [];
		root.addEventListener('pet-action-workflow:update-trigger', (event) => {
			events.push((event as CustomEvent<ActionWorkflowTriggerUpdateDetail>).detail);
		});
		const edge = root.querySelector<SVGPathElement>(
			'path[data-action-workflow-edge-context-chain="chain-ai.expression.shy-feedback-shy"]',
		);
		expect(edge).not.toBeNull();
		const contextMenuEvent = new MouseEvent('contextmenu', {
			bubbles: true,
			cancelable: true,
			clientX: 320,
			clientY: 180,
		});
		edge!.dispatchEvent(contextMenuEvent);

		expect(contextMenuEvent.defaultPrevented).toBe(true);
		const menu = root.querySelector<HTMLElement>('[data-action-workflow-edge-menu]');
		expect(menu?.hidden).toBe(false);
		expect(menu?.textContent).toContain('AI 情绪 · 害羞 · 害羞反馈组');
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');

		menu?.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]')?.click();
		expect(events).toEqual([{
			actionGroupId: 'feedback-shy',
			previousToken: 'ai.expression.shy',
			nextToken: null,
			nextActionGroupId: null,
			label: '害羞反馈组',
			operation: 'unbind',
		}]);
		expect(menu?.hidden).toBe(true);

		cleanup();
	});

	it('opens the same edge context menu with Shift+F10 and keeps standalone read-only', () => {
		const editable = mountEditableDemo();
		document.body.appendChild(editable.root);
		const label = editable.root.querySelector<HTMLButtonElement>(
			'button[data-action-workflow-edge-context-chain="chain-pet-click.head-feedback-head-pat"]',
		)!;
		label.focus();
		const keyEvent = new KeyboardEvent('keydown', {
			bubbles: true,
			cancelable: true,
			key: 'F10',
			shiftKey: true,
		});
		label.dispatchEvent(keyEvent);
		expect(keyEvent.defaultPrevented).toBe(true);
		expect(editable.root.querySelector<HTMLElement>('[data-action-workflow-edge-menu]')?.hidden).toBe(false);
		expect(document.activeElement).toBe(editable.root.querySelector('[data-action-workflow-unbind-edge]'));
		document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(editable.root.querySelector<HTMLElement>('[data-action-workflow-edge-menu]')?.hidden).toBe(true);
		expect(document.activeElement).toBe(label);
		label.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }));
		expect(editable.root.querySelector<HTMLElement>('[data-action-workflow-edge-menu]')?.hidden).toBe(false);
		document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		expect(editable.root.querySelector<HTMLElement>('[data-action-workflow-edge-menu]')?.hidden).toBe(true);
		editable.cleanup();
		editable.root.remove();

		const standalone = mountDemo();
		expect(standalone.root.querySelector('[data-action-workflow-edge-menu]')).toBeNull();
		expect(standalone.root.querySelector('[data-action-workflow-edge-context-chain]')).toBeNull();
		standalone.cleanup();
	});

	it('allows unbinding a route without playable materials and excludes system pool lines', () => {
		const data = createActionWorkflowPreviewData();
		for (const group of data.viewModel.stateGroups) {
			for (const chain of group.chains) chain.action.enabledCount = 0;
		}
		const root = document.createElement('div');
		root.innerHTML = renderActionWorkflowWorkspace(
			data,
			{ ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' },
			{ behaviorEditable: true },
		);
		const workspaceState = { ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' as const };
		const cleanup = mountActionWorkflowWorkspace(root, data, workspaceState, { behaviorEditable: true });
		cleanups.push(cleanup);
		const label = root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-context-chain="chain-ai.expression.shy-feedback-shy"]')!;
		expect(label.getAttribute('data-action-workflow-edge-unavailable')).toBe('chain-ai.expression.shy-feedback-shy');
		expect(root.querySelector('path[data-action-workflow-edge-context-chain="chain-ai.expression.shy-feedback-shy"]')).not.toBeNull();
		label.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(root.querySelector<HTMLElement>('[data-action-workflow-edge-menu]')?.hidden).toBe(false);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="free-activity"]')!.click();
		expect(root.querySelector('[data-action-workflow-edge-context-chain]')).toBeNull();
		expect(root.querySelector<HTMLElement>('[data-action-workflow-edge-menu]')?.hidden).toBe(true);
	});

	it('keeps the unbound trigger inspector focused on binding instead of action metadata', () => {
		const suite = createBuiltinPetSuite();
		const { root, cleanup } = mountEditableDemo({
			...suite,
			triggerBindings: { ...sanitizePetTriggerBindings(suite.triggerBindings), 'pet-click.head': null },
		});

		openNotices(root);
		root.querySelector<HTMLButtonElement>('[data-action-workflow-edge-unavailable][aria-label*="点击上半身"]')!.click();

		const inspector = root.querySelector<HTMLElement>('[data-action-workflow-inspector]')!;
		expect(inspector.getAttribute('data-action-workflow-selected')).toBe('trigger');
		// 触发属性只保留标题与绑定控件；来源 chip 不再重复，动作信息折叠区与修复提示属于动作对象。
		expect(inspector.querySelector('[data-action-workflow-inspector-triggers]')).toBeNull();
		expect(inspector.querySelector('[data-action-workflow-bind-trigger]')).not.toBeNull();
		expect(inspector.querySelector('[data-action-workflow-blueprint-action-inspector]')).toBeNull();
		expect(inspector.querySelector('[data-action-workflow-inspector-repair]')).toBeNull();

		cleanup();
	});

	it('binds an unbound trigger inline without dispatching a navigation event', () => {
		const suite = createBuiltinPetSuite();
		const { root, cleanup } = mountEditableDemo({
			...suite,
			triggerBindings: { ...sanitizePetTriggerBindings(suite.triggerBindings), 'pet-click.head': null },
		});
		const navigateEvents: unknown[] = [];
		root.addEventListener('pet-action-workflow:navigate-editor', (event) => {
			navigateEvents.push((event as CustomEvent).detail);
		});
		const triggerEvents: ActionWorkflowTriggerUpdateDetail[] = [];
		root.addEventListener('pet-action-workflow:update-trigger', (event) => {
			triggerEvents.push((event as CustomEvent<ActionWorkflowTriggerUpdateDetail>).detail);
		});

		openNotices(root);
		const unavailableLabel = root.querySelector<HTMLButtonElement>('[data-action-workflow-edge-unavailable][aria-label*="点击上半身"]');
		expect(unavailableLabel).not.toBeNull();
		unavailableLabel!.click();

		const bindTarget = root.querySelector<HTMLSelectElement>('[data-action-workflow-bind-target]');
		expect(bindTarget).not.toBeNull();
		expect(bindTarget?.value).toBe('feedback-head-pat');
		expect(bindTarget?.querySelectorAll('optgroup').length).toBeGreaterThanOrEqual(2);
		expect(root.querySelector('[data-action-workflow-inspector]')?.getAttribute('data-action-workflow-selected')).toBe('trigger');
		expect(root.querySelector<HTMLElement>('[data-action-workflow-notices-panel]')?.hidden).toBe(true);

		root.querySelector<HTMLButtonElement>('[data-action-workflow-bind-trigger="pet-click.head"]')?.click();
		expect(triggerEvents).toEqual([{
			actionGroupId: 'feedback-head-pat',
			previousToken: null,
			nextToken: 'pet-click.head',
			nextActionGroupId: 'feedback-head-pat',
			label: '摸头反馈组',
		}]);
		expect(navigateEvents).toEqual([]);

		cleanup();
	});

	it('keeps unbound triggers in the bottom notice panel and refreshes them across state groups', () => {
		const suite = createBuiltinPetSuite();
		const { root, cleanup } = mountEditableDemo({
			...suite,
			triggerBindings: { ...sanitizePetTriggerBindings(suite.triggerBindings), 'pet-click.head': null },
		});

		const notices = root.querySelector<HTMLElement>('[data-action-workflow-notices]')!;
		expect(notices.hidden).toBe(false);
		expect(openNotices(root).textContent).toContain('点击上半身');
		expect(root.querySelector('[data-action-workflow-graph-viewport] [data-action-workflow-notices]')).toBeNull();

		const select = root.querySelector<HTMLSelectElement>('[data-action-workflow-canvas-toolbar] [data-action-workflow-state-select]')!;
		select.value = 'idle';
		select.dispatchEvent(new Event('change', { bubbles: true }));

		const refreshed = root.querySelector<HTMLElement>('[data-action-workflow-notices]')!;
		expect(refreshed.hidden).toBe(true);
		expect(refreshed.textContent).not.toContain('点击上半身');
		expect(refreshed.querySelector<HTMLElement>('[data-action-workflow-notices-panel]')?.hidden).toBe(true);

		cleanup();
	});

	it('aggregates action warnings, dismisses the panel, and opens the action inspector', () => {
		const suite = createBuiltinPetSuite();
		const data = createActionWorkflowPreviewData({
			...suite,
			triggerBindings: { ...sanitizePetTriggerBindings(suite.triggerBindings), 'pet-click.head': null },
		});
		const group = data.viewModel.stateGroups.find((candidate) => candidate.id === 'user-feedback')!;
		const warningAction = group.actions[0]!;
		warningAction.tone = 'warning';
		warningAction.statusLabel = '无素材';
		warningAction.materialCount = 2;
		warningAction.enabledCount = 0;
		const expectedCount = group.chains.filter((chain) => !chain.trigger.bound).length
			+ group.actions.filter((action) => action.tone === 'warning' || action.tone === 'danger').length;
		const root = document.createElement('div');
		const workspaceState = { ...createDefaultActionWorkflowWorkspaceState(), stateGroupId: 'user-feedback' as const };
		root.innerHTML = renderActionWorkflowWorkspace(data, workspaceState, { behaviorEditable: true });
		const cleanup = mountActionWorkflowWorkspace(root, data, workspaceState, { behaviorEditable: true });
		cleanups.push(cleanup);
		document.body.append(root);
		try {
			const trigger = root.querySelector<HTMLButtonElement>('[data-action-workflow-notices-trigger]')!;
			expect(trigger.getAttribute('aria-label')).toBe(`查看 ${expectedCount} 项待处理事项`);
			expect(root.querySelector<HTMLElement>('[data-action-workflow-notices-count]')?.textContent).toBe(String(expectedCount));
			const panel = openNotices(root);
			expect(panel.textContent).toContain('未绑定触发');
			expect(panel.textContent).toContain('动作提醒');
			expect(panel.textContent).toContain(warningAction.name);
			expect(panel.textContent).toContain('没有启用素材');

			panel.querySelector<HTMLButtonElement>('button')!.dispatchEvent(new KeyboardEvent('keydown', {
				key: 'Escape', bubbles: true, cancelable: true,
			}));
			expect(panel.hidden).toBe(true);
			expect(trigger.getAttribute('aria-expanded')).toBe('false');
			expect(document.activeElement).toBe(trigger);

			openNotices(root);
			document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
			expect(panel.hidden).toBe(true);

			openNotices(root);
			panel.querySelector<HTMLButtonElement>(`[data-action-workflow-notice-action="${warningAction.id}"]`)!.click();
			expect(panel.hidden).toBe(true);
			const inspector = root.querySelector<HTMLElement>('[data-action-workflow-inspector]')!;
			expect(inspector.getAttribute('data-action-workflow-selected')).toBe('action');
			expect(inspector.textContent).toContain(warningAction.name);
			expect(document.activeElement).toBe(inspector.querySelector('[data-action-workflow-inspector-close]'));
		} finally {
			root.remove();
			cleanup();
		}
	});

	it('binds the scheduler free-activity pool inline from an unbound pool edge', () => {
		const suite = createBuiltinPetSuite();
		const { root, cleanup } = mountEditableDemo({
			...suite,
			triggerBindings: { ...sanitizePetTriggerBindings(suite.triggerBindings), 'scheduler.free-activity': null },
		});
		const triggerEvents: ActionWorkflowTriggerUpdateDetail[] = [];
		root.addEventListener('pet-action-workflow:update-trigger', (event) => {
			triggerEvents.push((event as CustomEvent<ActionWorkflowTriggerUpdateDetail>).detail);
		});

		root.querySelector<HTMLButtonElement>('[data-action-workflow-route-state="free-activity"]')?.click();
		openNotices(root);
		const unavailablePoolEdge = root.querySelector<HTMLButtonElement>('[data-action-workflow-edge-unavailable]');
		expect(unavailablePoolEdge).not.toBeNull();
		unavailablePoolEdge!.click();

		const poolButton = root.querySelector<HTMLButtonElement>(
			'[data-action-workflow-bind-pool="scheduler.free-activity"]',
		);
		expect(poolButton).not.toBeNull();
		expect(root.textContent).toContain('绑定后，自由活动状态组的全部动作参与空闲随机播放');
		poolButton!.click();

		expect(triggerEvents).toEqual([{
			actionGroupId: null,
			previousToken: null,
			nextToken: 'scheduler.free-activity',
			nextActionGroupId: SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
			label: '随机自由活动池',
		}]);

		cleanup();
	});

	it('toggles speech pool membership from the inspector and shows the member summary', () => {
		const { root, cleanup } = mountEditableDemo(speechSuite(['feedback-shy']));
		const speechEvents: ActionWorkflowSpeechPoseUpdateDetail[] = [];
		root.addEventListener(ACTION_WORKFLOW_SPEECH_POSE_EVENT, (event) => {
			speechEvents.push((event as CustomEvent<ActionWorkflowSpeechPoseUpdateDetail>).detail);
		});
		const triggerEvents = vi.fn();
		root.addEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, triggerEvents);

		selectAction(root, 'feedback-shy');
		const memberToggle = root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pool="feedback-shy"]')!;
		expect(memberToggle.dataset.member).toBe('true');
		expect(memberToggle.textContent).toBe('退出说话池');
		expect(memberToggle.classList.contains('pet-ui-button--ghost')).toBe(true);
		expect(memberToggle.disabled).toBe(false);
		const summary = root.querySelector<HTMLElement>('[data-action-workflow-speech-pool-section]')!;
		expect(summary.textContent).toContain('快捷回复说话池');
		expect(summary.textContent).toContain('害羞反馈组');
		expect(summary.textContent).toContain('当前');
		expect(summary.textContent).toContain('表情段落优先用 AI 表情；没有可用说话动作时回到待机。');
		const frequencySelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-speech-pose-frequency]')!;
		expect(frequencySelect.value).toBe('reply');
		expect(Array.from(frequencySelect.options).map((option) => option.textContent)).toEqual(['每次回复选一次', '每个自然段重新选']);
		expect(summary.querySelector('.pet-ui-select-menu__trigger')?.textContent?.trim()).toBe('每次回复选一次');
		// 成员线路在自己的状态组里画成普通 hub→动作线，标签是「快捷回复说话」。
		expect(root.querySelector('[data-action-workflow-edge="chain-speech-feedback-shy"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-edge="chain-speech-feedback-shy"][data-action-workflow-edge-kind="trigger"]')).not.toBeNull();
		expect(root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger-chain="chain-speech-feedback-shy"]')?.textContent).toBe('快捷回复说话');

		memberToggle.click();
		expect(speechEvents).toEqual([{ actionGroupId: 'feedback-shy', member: false }]);
		expect(triggerEvents).not.toHaveBeenCalled();

		selectAction(root, 'feedback-head-pat');
		const joinToggle = root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pool="feedback-head-pat"]')!;
		expect(joinToggle.dataset.member).toBe('false');
		expect(joinToggle.textContent).toBe('加入说话池');
		// 非成员没有候选摘要与频率控件，也没有说话线路。
		expect(root.querySelector('[data-action-workflow-speech-pose-frequency]')).toBeNull();
		expect(root.querySelector('[data-action-workflow-edge="chain-speech-feedback-head-pat"]')).toBeNull();
		joinToggle.click();
		expect(speechEvents).toEqual([
			{ actionGroupId: 'feedback-shy', member: false },
			{ actionGroupId: 'feedback-head-pat', member: true },
		]);
		expect(triggerEvents).not.toHaveBeenCalled();

		cleanup();
	});

	it('lists every speech pool candidate in order and marks only the selected one', () => {
		const { root, cleanup } = mountEditableDemo(speechSuite(['feedback-head-pat', 'rest-phone', 'feedback-shy'], 'paragraph'));
		// Both feedback members need a keyboard target, even though their trigger id is shared.
		const labels = root.querySelectorAll<HTMLButtonElement>('button[data-action-workflow-edge-trigger="trigger-speech-pool"]');
		expect(Array.from(labels, (label) => label.dataset.actionWorkflowEdgeContextChain))
			.toEqual(['chain-speech-feedback-head-pat', 'chain-speech-feedback-shy']);
		selectAction(root, 'feedback-shy');
		const candidates = Array.from(root.querySelectorAll<HTMLLIElement>('[data-action-workflow-speech-pool-section] .pet-action-workflow__speech-pool-candidate'));
		expect(candidates.map((candidate) => candidate.querySelector('.pet-ui-list-row__title')?.textContent)).toEqual(['摸头反馈组', '玩手机', '害羞反馈组']);
		expect(candidates.map((candidate) => candidate.getAttribute('aria-current'))).toEqual([null, null, 'true']);
		expect(root.querySelector<HTMLSelectElement>('[data-action-workflow-speech-pose-frequency]')?.value).toBe('paragraph');

		cleanup();
	});

	it('dispatches a frequency change from the speech pose select without touching triggers', () => {
		const { root, cleanup } = mountEditableDemo(speechSuite(['feedback-head-pat']));
		const speechEvents: ActionWorkflowSpeechPoseUpdateDetail[] = [];
		root.addEventListener(ACTION_WORKFLOW_SPEECH_POSE_EVENT, (event) => {
			speechEvents.push((event as CustomEvent<ActionWorkflowSpeechPoseUpdateDetail>).detail);
		});
		const triggerEvents = vi.fn();
		root.addEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, triggerEvents);
		selectAction(root);
		const frequencySelect = root.querySelector<HTMLSelectElement>('[data-action-workflow-speech-pose-frequency]')!;
		frequencySelect.value = 'paragraph';
		frequencySelect.dispatchEvent(new Event('change', { bubbles: true }));
		expect(speechEvents).toEqual([{ frequency: 'paragraph' }]);
		expect(triggerEvents).not.toHaveBeenCalled();

		cleanup();
	});

	it('keeps the speech pool toggle disabled but visible in the standalone read-only frame', () => {
		const readonly = mountReadonlyDemo(speechSuite(['feedback-shy']));
		const speechEvents = vi.fn();
		readonly.root.addEventListener(ACTION_WORKFLOW_SPEECH_POSE_EVENT, speechEvents);
		selectAction(readonly.root, 'feedback-shy');
		const toggle = readonly.root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pool="feedback-shy"]')!;
		expect(toggle.disabled).toBe(true);
		expect(toggle.dataset.member).toBe('true');
		expect(toggle.textContent).toBe('退出说话池');
		const frequencySelect = readonly.root.querySelector<HTMLSelectElement>('[data-action-workflow-speech-pose-frequency]')!;
		expect(frequencySelect.disabled).toBe(true);
		expect(frequencySelect.value).toBe('reply');
		expect(readonly.root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pose-frequency-menu] [data-select-menu-trigger]')?.disabled).toBe(true);
		// 只读帧不画线路右键菜单入口。
		expect(readonly.root.querySelector('[data-action-workflow-edge-context-chain]')).toBeNull();
		toggle.click();
		expect(speechEvents).not.toHaveBeenCalled();

		selectAction(readonly.root, 'feedback-head-pat');
		const joinToggle = readonly.root.querySelector<HTMLButtonElement>('[data-action-workflow-speech-pool="feedback-head-pat"]')!;
		expect(joinToggle.disabled).toBe(true);
		expect(joinToggle.dataset.member).toBe('false');
		expect(readonly.root.querySelector('[data-action-workflow-speech-pose-frequency]')).toBeNull();

		// 静息动作组不支持触发绑定，也不显示说话池控件。
		readonly.root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="idle"]')!.click();
		selectAction(readonly.root, 'idle');
		expect(readonly.root.querySelector('[data-action-workflow-speech-pool]')).toBeNull();
	});

	it('leaves a speech pool line for an idle action out of the inspector controls', () => {
		// 数据层照实标记成员；只有 canBindToTriggers 的动作组才提供加入 / 退出控件。
		const { root, cleanup } = mountEditableDemo(speechSuite(['idle']));
		root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="idle"]')!.click();
		expect(root.querySelector('[data-action-workflow-edge="chain-speech-idle"]')).not.toBeNull();
		expect(root.querySelector('[data-action-workflow-edge-context-chain="chain-speech-idle"]')).toBeNull();
		selectAction(root, 'idle');
		expect(root.querySelector('[data-action-workflow-inspector]')?.textContent).toContain('这个动作组暂不支持触发绑定');
		expect(root.querySelector('[data-action-workflow-speech-pool]')).toBeNull();

		cleanup();
	});

	it('unbinds a speech pool line from the edge context menu as a membership change', () => {
		const { root, cleanup } = mountEditableDemo(speechSuite(['feedback-shy']));
		document.body.append(root);
		const speechEvents: ActionWorkflowSpeechPoseUpdateDetail[] = [];
		root.addEventListener(ACTION_WORKFLOW_SPEECH_POSE_EVENT, (event) => {
			speechEvents.push((event as CustomEvent<ActionWorkflowSpeechPoseUpdateDetail>).detail);
		});
		const triggerEvents = vi.fn();
		root.addEventListener(ACTION_WORKFLOW_TRIGGER_EVENT, triggerEvents);
		const label = root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-context-chain="chain-speech-feedback-shy"]');
		expect(label).not.toBeNull();
		expect(root.querySelector('path[data-action-workflow-edge-context-chain="chain-speech-feedback-shy"]')).not.toBeNull();
		const menu = root.querySelector<HTMLElement>('[data-action-workflow-edge-menu]')!;

		try {
			label!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 320, clientY: 180 }));
			expect(menu.hidden).toBe(false);
			expect(menu.textContent).toContain('快捷回复说话 · 害羞反馈组');
			expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('idle');
			menu.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]')!.click();
			expect(speechEvents).toEqual([{ actionGroupId: 'feedback-shy', member: false }]);
			expect(triggerEvents).not.toHaveBeenCalled();
			expect(menu.hidden).toBe(true);

			// 线路标签聚焦后 Shift+F10 / 上下文菜单键走同一菜单，结果同样是退出说话池。
			expect(document.activeElement).toBe(label);
			label!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }));
			expect(menu.hidden).toBe(false);
			menu.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]')!.click();
			label!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }));
			expect(menu.hidden).toBe(false);
			menu.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]')!.click();
			expect(speechEvents).toEqual([
				{ actionGroupId: 'feedback-shy', member: false },
				{ actionGroupId: 'feedback-shy', member: false },
				{ actionGroupId: 'feedback-shy', member: false },
			]);
			expect(triggerEvents).not.toHaveBeenCalled();

			// 普通触发线路的同一菜单仍派发触发解绑，两者互不串线。
			root.querySelector<SVGPathElement>('path[data-action-workflow-edge-context-chain="chain-ai.expression.shy-feedback-shy"]')!
				.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
			expect(menu.textContent).toContain('AI 情绪 · 害羞 · 害羞反馈组');
			menu.querySelector<HTMLButtonElement>('[data-action-workflow-unbind-edge]')!.click();
			expect(speechEvents).toHaveLength(3);
			expect(triggerEvents).toHaveBeenCalledTimes(1);
		} finally {
			root.remove();
			cleanup();
		}
	});

	it('previews the member action from a speech pool line click like other chains', () => {
		vi.useFakeTimers();
		const { root, cleanup } = mountEditableDemo(speechSuite(['feedback-head-pat']));
		const speechEvents = vi.fn();
		root.addEventListener(ACTION_WORKFLOW_SPEECH_POSE_EVENT, speechEvents);
		const label = root.querySelector<HTMLButtonElement>('button[data-action-workflow-edge-trigger-chain="chain-speech-feedback-head-pat"]')!;
		expect(label).not.toBeNull();
		expect(label.hasAttribute('data-action-workflow-edge-unavailable')).toBe(false);
		label.click();
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('trigger');
		expect(root.querySelector('[data-action-workflow-runtime-action]')?.textContent).toBe('摸头反馈组');
		expect(root.querySelector('[data-action-workflow-edge="chain-speech-feedback-head-pat"]')?.classList.contains('is-active')).toBe(true);
		vi.advanceTimersByTime(PET_FLIP_TRANSITION_MS);
		expect(root.querySelector('[data-action-workflow-runtime]')?.getAttribute('data-action-workflow-runtime-phase')).toBe('action');
		expect(speechEvents).not.toHaveBeenCalled();

		cleanup();
	});
});
