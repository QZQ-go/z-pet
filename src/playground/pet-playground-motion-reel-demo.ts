/**
 * 「动效片段」——给 README / 宣传物料用的桌宠动效场景。
 *
 * 这里刻意不自己模拟动画：舞台、翻牌、动作素材与节拍全部来自应用运行时
 * （createActionWorkflowPreviewData + mountActionWorkflowPreview，与「交互蓝图」
 * 的实时预览同一套），所以看到的翻牌就是 `.pet-card__flip-layer` 的
 * 680ms cubic-bezier(0.22, 1, 0.36, 1) transition，摸头也是真实的
 * 翻牌入场 → 姿态保持 → 翻牌回静息，而不是换图。
 *
 * 时间轴只负责「按真实状态推进」：等 phase 从 trigger/action 走完再决定下一步，
 * 不写死任何动画时长。
 */
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from '../state/pet-system-suite-template';
import { createActionWorkflowPreviewData, mountActionWorkflowPreview } from '../action-authoring/pet-action-workflow-preview';
import type { PetActionWorkflowActionGroup } from '../action-authoring/pet-action-orchestration-workflow-view-model';
import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

/** 场景节拍：等待真实播放推进，不参与动画计算。 */
const SCENE = {
	idleInMs: 900,
	patHoldMs: 800,
	idleBetweenMs: 600,
	workHoldMs: 800,
	idleOutMs: 900,
};

/** 单步等待上限；运行时没给出预期状态就中止本轮，避免空转。 */
const STEP_TIMEOUT_MS = 5000;

const HEAD_PAT_ACTION_ID = 'feedback-head-pat';
const WORKING_ACTION_ID = 'working';

interface MotionReelController {
	/** 已完成的完整循环数；抓帧脚本据此判断一轮走完。 */
	cycleCount(): number;
	/** 本轮开始至今的毫秒数。 */
	elapsedMs(): number;
	/** 最近一轮的实测总时长；未跑完时先给估算值。 */
	sceneDurationMs(): number;
	/** 阶段时间线（毫秒，相对本轮开始），抓帧脚本用它给翻牌段加密采样。 */
	phaseLog(): readonly { at: number; phase: string }[];
	/** 从静息重新开始一轮。 */
	restart(): void;
	/** 最近一次状态文本，便于抓帧脚本等待就绪。 */
	readonly lastError: string | null;
}

interface MotionReelImages {
	idle?: string;
	'head-pat'?: string;
	working?: string;
}

/**
 * 自定义桌宠：只覆盖外观槽位素材，其余（动作组、模板、节拍）沿用系统套组。
 *
 * 身份解析里 ref 优先于 rawSource，所以覆盖槽位时要把 appearanceRefs 换成解析不到的
 * user ref，原始 src 才会生效；否则系统套组的 assetRef 仍会指向内置素材。
 */
function createSceneSuite(images: MotionReelImages) {
	const suite = DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
	const appearanceSources = { ...suite.appearanceSources };
	const appearanceRefs = { ...suite.appearanceRefs };
	for (const [slot, src] of Object.entries(images) as [keyof MotionReelImages, string | undefined][]) {
		if (!src) continue;
		const visualSlot = slot === 'head-pat' ? 'feedback-head-pat' : slot;
		appearanceSources[visualSlot] = src;
		appearanceRefs[visualSlot] = { type: 'user', assetId: `readme-motion-reel-${visualSlot}` };
	}
	return { ...suite, appearanceSources, appearanceRefs };
}

function readImagesFromQuery(): MotionReelImages {
	if (typeof window === 'undefined') return {};
	const params = new URLSearchParams(window.location.search);
	const images: MotionReelImages = {};
	const idle = params.get('idle');
	const headPat = params.get('headPat');
	const working = params.get('working');
	if (idle) images.idle = idle;
	if (headPat) images['head-pat'] = headPat;
	if (working) images.working = working;
	return images;
}

export function renderMotionReel(): string {
	return `
		<section class="pet-playground-motion-reel" data-motion-reel>
			<div class="pet-playground-motion-reel__stage-host" data-motion-reel-stage-host></div>
			<div class="pet-playground-motion-reel__copy">
				<p class="pet-playground-motion-reel__title">桌宠动效片段</p>
				<p class="pet-playground-motion-reel__hint">
					静息呼吸 → 摸头回应 → 翻牌回静息 → 翻牌到「工作中」→ 再翻回静息。
					舞台、翻牌与动作节拍都跑的是应用运行时（与交互蓝图同一套），
					没有为物料另写动画。
				</p>
				<p class="pet-playground-motion-reel__phase" data-motion-reel-phase>准备中</p>
				<p class="pet-playground-motion-reel__meta" data-motion-reel-meta></p>
			</div>
		</section>
	`;
}

export function setupMotionReel(container: HTMLElement): () => void {
	const host = container.querySelector<HTMLElement>('[data-motion-reel-stage-host]');
	const phaseLabel = container.querySelector<HTMLElement>('[data-motion-reel-phase]');
	const meta = container.querySelector<HTMLElement>('[data-motion-reel-meta]');
	if (!host) return () => {};

	const data = createActionWorkflowPreviewData(createSceneSuite(readImagesFromQuery()));
	const actionsById = new Map<string, PetActionWorkflowActionGroup>(
		data.viewModel.stateGroups.flatMap((group) => group.actions).map((action) => [action.id, action]),
	);

	const phaseText: Record<string, string> = {
		idle: '静息',
		trigger: '翻牌入场',
		action: '动作执行',
		hold: '姿态保持',
		fallback: '翻牌回静息',
		error: '试演失败',
	};

	let phase: string = 'idle';
	let errorMessage: string | null = null;
	let waiter: {
		match: (state: string) => boolean;
		resolve: () => void;
		reject: (error: Error) => void;
		timeoutId: number;
	} | null = null;
	let generation = 0;
	let cycleStartedAt = 0;
	let cycles = 0;
	let lastCycleMs = 0;
	let disposed = false;
	/** 本轮内的阶段切换记录，供抓帧脚本判断哪几段是翻牌。 */
	let phaseLog: { at: number; phase: string }[] = [];

	const preview = mountActionWorkflowPreview(host, data, (state) => {
		if (phase !== state.phase && cycleStartedAt > 0) {
			phaseLog.push({ at: performance.now() - cycleStartedAt, phase: state.phase });
		}
		phase = state.phase;
		errorMessage = state.message;
		if (phaseLabel) phaseLabel.textContent = `${phaseText[state.phase] ?? state.phase}${state.message ? ` · ${state.message}` : ''}`;
		if (waiter?.match(state.phase)) {
			const pending = waiter;
			waiter = null;
			window.clearTimeout(pending.timeoutId);
			pending.resolve();
		}
	});

	const clearWaiter = (): void => {
		if (!waiter) return;
		window.clearTimeout(waiter.timeoutId);
		const pending = waiter;
		waiter = null;
		pending.reject(new Error('场景已重置'));
	};

	const waitForPhase = (match: (state: string) => boolean): Promise<void> =>
		new Promise((resolve, reject) => {
			clearWaiter();
			if (match(phase)) {
				resolve();
				return;
			}
			const timeoutId = window.setTimeout(() => {
				if (waiter) waiter = null;
				reject(new Error(`等待状态超时：${phase}`));
			}, STEP_TIMEOUT_MS);
			waiter = {
				match,
				resolve,
				reject,
				timeoutId,
			};
		});

	const sleep = (ms: number): Promise<void> =>
		new Promise((resolve) => {
			window.setTimeout(resolve, ms);
		});

	const playAction = async (actionId: string): Promise<void> => {
		const action = actionsById.get(actionId);
		if (!action) throw new Error(`套组里没有 ${actionId}`);
		preview.playAction(action);
		// trigger 是翻牌过程，落到 action/hold 说明翻牌结束、素材已就位。
		await waitForPhase((state) => state === 'action' || state === 'hold' || state === 'idle');
	};

	const stopAndSettle = async (): Promise<void> => {
		preview.stop();
		await waitForPhase((state) => state === 'idle');
	};

	const runCycle = async (current: number): Promise<void> => {
		// 每步都核对 generation：restart() 之后旧循环必须立刻退出，否则会重复播放、
		// 甚至替新循环调 stop() 把保持段掐断。
		const ensureCurrent = (): void => {
			if (disposed || current !== generation) throw new Error('场景已重置');
		};
		await sleep(SCENE.idleInMs);
		ensureCurrent();
		await playAction(HEAD_PAT_ACTION_ID);
		ensureCurrent();
		await sleep(SCENE.patHoldMs);
		ensureCurrent();
		await stopAndSettle();
		ensureCurrent();
		await sleep(SCENE.idleBetweenMs);
		ensureCurrent();
		await playAction(WORKING_ACTION_ID);
		ensureCurrent();
		await sleep(SCENE.workHoldMs);
		ensureCurrent();
		await stopAndSettle();
		ensureCurrent();
		await sleep(SCENE.idleOutMs);
		ensureCurrent();
	};

	const runLoop = (): void => {
		const current = ++generation;
		phaseLog = [];
		cycleStartedAt = performance.now();
		const tick = async (): Promise<void> => {
			if (disposed || current !== generation) return;
			try {
				await runCycle(current);
				if (disposed || current !== generation) return;
				lastCycleMs = performance.now() - cycleStartedAt;
				cycles += 1;
				cycleStartedAt = performance.now();
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				// 重置/销毁会主动打断等待，不是场景故障。
				if (message === '场景已重置' || disposed || current !== generation) return;
				errorMessage = message;
				if (meta) meta.textContent = `场景中断：${message}`;
				return;
			}
			if (meta) {
				meta.textContent = `第 ${cycles} 轮 · 实测 ${Math.round(lastCycleMs)}ms`;
			}
			void tick();
		};
		void tick();
	};

	const controller: MotionReelController = {
		cycleCount: () => cycles,
		elapsedMs: () => (cycleStartedAt === 0 ? 0 : performance.now() - cycleStartedAt),
		sceneDurationMs: () => Math.round(lastCycleMs || estimateSceneMs()),
		phaseLog: () => phaseLog,
		restart(): void {
			generation += 1;
			cycles = 0;
			lastCycleMs = 0;
			clearWaiter();
			preview.stop();
			runLoop();
		},
		get lastError() {
			return errorMessage;
		},
	};

	(window as unknown as { __zpetMotionReel?: MotionReelController }).__zpetMotionReel = controller;
	runLoop();

	return () => {
		disposed = true;
		generation += 1;
		clearWaiter();
		preview.destroy();
		if ((window as unknown as { __zpetMotionReel?: MotionReelController }).__zpetMotionReel === controller) {
			delete (window as unknown as { __zpetMotionReel?: MotionReelController }).__zpetMotionReel;
		}
	};
}

/** 没有实测数据时的估算值，只用于展示。 */
function estimateSceneMs(): number {
	return (
		SCENE.idleInMs + SCENE.patHoldMs + SCENE.idleBetweenMs + SCENE.workHoldMs + SCENE.idleOutMs
	);
}

export const petPlaygroundMotionReelDemo: PetPlaygroundDemoDefinition = {
	id: 'motion-reel',
	label: '动效片段',
	description: '运行时真实的翻牌与摸头回应',
	render: renderMotionReel,
	setup: setupMotionReel,
};
