import { open } from "@tauri-apps/plugin-dialog";
import {
	createIntentAiCredentialStore,
	type AiCredentialStore,
	type HatchProviderCredentialRef,
} from "../ai/ai-credential-store";
import { createTauriLocalFileAiCredentialIntentDriver } from "../ai/ai-tauri-credential-persistence";
import {
	createDefaultSuitePackageImporter,
	type OpenedPetSuitePackageReview,
	type PetSuitePackageImportFailureReason,
	type PetSuitePackageImporter,
	type PetSuitePackageOpenForReviewResult,
} from "../console/suite-package-actions";
import {
	createDefaultHatchGenerationTaskRequest,
	resolveHatchGenerationTaskActions,
	summarizeHatchGenerationTask,
	HATCH_NEUTRAL_MINIMAL_REQUIRED_APPEARANCE_SLOTS,
	type HatchGenerationTaskCreateRequest,
	type HatchGenerationReferenceInput,
	type HatchGenerationTaskExecutionStage,
	type HatchGenerationTaskRunner,
	type HatchGenerationTaskRunnerResult,
	type HatchGenerationTaskSnapshot,
} from "../hatch/hatch-generation-task";
import { openHatchTaskPackageForReview } from "../hatch/hatch-task-package-review";
import { createTauriHatchGenerationTaskRunner } from "../hatch/hatch-tauri-task-runner";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { mountPetTheme } from "../pet-theme";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";

interface LabWorkflowStep {
	id: string;
	title: string;
	description: string;
	status: "ready" | "active" | "review";
}

export interface PetLabPreferencesContext {
	repositoryService: PetPreferencesRepositoryService;
	operations: PetPreferencesOperations;
}

export interface PetLabAppOptions {
	chrome?: "standalone" | "embedded";
	taskRunner?: HatchGenerationTaskRunner;
	credentialStore?: AiCredentialStore | Promise<AiCredentialStore>;
	preferences?: PetLabPreferencesContext;
	suitePackageImporter?: PetSuitePackageImporter;
	taskPackageReviewer?: HatchTaskPackageReviewer;
}

export type HatchTaskPackageReviewer = (
	taskId: string,
) => Promise<PetSuitePackageOpenForReviewResult>;

const HATCH_PROVIDER_EMAIL_REF: HatchProviderCredentialRef = "hatch-provider:email";
const HATCH_PROVIDER_PASSWORD_REF: HatchProviderCredentialRef = "hatch-provider:password";

const labWorkflowSteps: LabWorkflowStep[] = [
	{
		id: "concept",
		title: "描述与参考图",
		description: "收集桌宠名字、角色设定、风格和参考图，形成生成请求。",
		status: "ready",
	},
	{
		id: "slots",
		title: "动作槽位规划",
		description: "按 z-pet 当前语义槽位生成必需素材和候选图库清单。",
		status: "ready",
	},
	{
		id: "generation",
		title: "素材生成",
		description: "通过 native 后台任务调用 hatch 管线生成各槽位候选素材。",
		status: "active",
	},
	{
		id: "qa",
		title: "检查与修复",
		description: "生成 contact sheet、slot coverage 和透明素材质量报告。",
		status: "active",
	},
	{
		id: "package",
		title: "安装为套组",
		description: "把最终素材打包为 .zpet，经安装前审阅后写入本机套组库。",
		status: "review",
	},
];

const slotGroups = [
	{
		title: "基础状态",
		slots: ["idle", "working"],
	},
	{
		title: "自由活动",
		slots: ["free-activity"],
	},
	{
		title: "交互反馈",
		slots: ["feedback-head-pat", "feedback-shy", "feedback-phone-call"],
	},
	{
		title: "表情扩展",
		slots: [
			"expression",
			"expression-singing",
			"expression-happy",
			"expression-angry",
			"expression-crying",
			"expression-sleepy",
			"expression-smug",
			"expression-confused",
		],
	},
];

function renderWorkflowStep(step: LabWorkflowStep, index: number): string {
	const statusLabelByStepStatus: Record<LabWorkflowStep["status"], string> = {
		ready: "已就绪",
		active: "可执行",
		review: "需审阅",
	};
	const statusLabel = statusLabelByStepStatus[step.status];

	return `
		<li class="pet-ui-list-row pet-lab-step" data-lab-step="${step.id}" data-lab-step-status="${step.status}">
			<span class="pet-lab-step__index">${index + 1}</span>
			<div class="pet-lab-step__copy">
				<div class="pet-lab-step__header">
					<h3>${step.title}</h3>
					<span>${statusLabel}</span>
				</div>
				<p>${step.description}</p>
			</div>
		</li>
	`.trim();
}

function renderSlotCoverage(): string {
	return slotGroups
		.map(
			(group) => `
				<section class="pet-lab-slot-group">
					<h3>${group.title}</h3>
					<ul class="pet-lab-slot-list">
						${group.slots
							.map((slot) => `
								<li class="pet-ui-list-row pet-lab-slot-row">
									<span class="pet-ui-list-row__copy">
										<span class="pet-ui-list-row__title pet-lab-slot">${slot}</span>
										<span class="pet-ui-list-row__meta">single image slot</span>
									</span>
									<span class="pet-ui-list-row__value">required</span>
								</li>
							`)
							.join("")}
					</ul>
				</section>
			`,
		)
		.join("");
}

function renderPetLabMarkup({
	chrome = "standalone",
}: {
	chrome?: PetLabAppOptions["chrome"];
} = {}): string {
	const isEmbedded = chrome === "embedded";
	const shellClass = isEmbedded
		? "pet-lab-shell pet-lab-shell--embedded"
		: "pet-lab-shell";
	const titlebarMarkup = isEmbedded
		? ""
		: '<div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>';
	const sidebarMarkup = isEmbedded
		? ""
		: `
			<section class="pet-lab-sidebar" aria-label="桌宠实验室导航">
				<div class="pet-lab-sidebar__intro" data-tauri-drag-region>
					<p class="pet-lab-eyebrow">Pet Lab</p>
					<h1>桌宠实验室</h1>
					<p>Hatch authoring workspace</p>
				</div>
				<nav class="pet-lab-nav" aria-label="实验室模块">
					<a class="pet-ui-sidebar-row" href="#persona" aria-current="page" data-lab-page-link="persona">人设图</a>
					<a class="pet-ui-sidebar-row" href="#assets" data-lab-page-link="assets">槽位素材</a>
					<a class="pet-ui-sidebar-row" href="#settings" data-lab-page-link="settings">配置</a>
				</nav>
				<div class="pet-ui-status-strip pet-lab-sidebar__status" data-lab-status-strip>
					<span class="pet-ui-status-strip__label">Workspace</span>
					<span class="pet-ui-status-strip__meta">local hatch</span>
				</div>
			</section>
		`;
	const embeddedHeaderMarkup = isEmbedded
		? `
			<header class="pet-lab-embedded-header">
				<div>
					<p class="pet-lab-eyebrow">Pet Lab</p>
					<h1>桌宠实验室</h1>
					<p>从描述、参考图和 Hatch 任务生成一只可安装的桌宠套组。</p>
				</div>
				<nav class="pet-lab-nav pet-lab-nav--inline" aria-label="实验室模块">
					<a class="pet-ui-sidebar-row" href="#persona" aria-current="page" data-lab-page-link="persona">人设图</a>
					<a class="pet-ui-sidebar-row" href="#assets" data-lab-page-link="assets">槽位素材</a>
					<a class="pet-ui-sidebar-row" href="#settings" data-lab-page-link="settings">配置</a>
				</nav>
			</header>
		`
		: "";

	return `
		<main class="${shellClass}">
			${titlebarMarkup}
			${sidebarMarkup}
			${embeddedHeaderMarkup}
			<section class="pet-lab-main" id="persona" data-lab-page="persona">
				<header class="pet-lab-toolbar" data-lab-task-summary-toolbar>
					<div class="pet-lab-toolbar__copy">
						<p class="pet-lab-eyebrow">Persona Image</p>
						<h2>生成桌宠人设图</h2>
						<p>先确定角色名字、设定、画风和参考图。</p>
					</div>
					<div class="pet-lab-toolbar__actions" data-lab-action-row>
						<span class="pet-ui-tag pet-lab-task__badge">等待生成</span>
						<button class="pet-ui-button pet-ui-button--primary" type="button" data-lab-create-task>创建人设任务</button>
					</div>
				</header>
				<div class="pet-lab-workspace">
					<section class="pet-lab-canvas pet-lab-persona-preview" aria-label="人设图预览" data-lab-canvas-preview>
						<div class="pet-lab-canvas__header">
							<div>
								<p class="pet-lab-eyebrow">Canvas</p>
								<h3>人设草稿</h3>
							</div>
							<span class="pet-ui-tag pet-lab-task__badge">Persona</span>
						</div>
						<div class="pet-lab-persona-preview__frame">
							<div>
								<strong>Persona</strong>
								<span>等待创建任务</span>
							</div>
						</div>
					</section>
					<aside class="pet-lab-inspector" data-lab-inspector>
						<div class="pet-lab-section-heading">
							<p class="pet-lab-eyebrow">Inspector</p>
							<h3>创作请求</h3>
						</div>
						<label class="pet-ui-field pet-lab-field">
							<span class="pet-ui-field__title">桌宠名字</span>
							<input class="pet-ui-text-input" type="text" placeholder="例如：小云团" autocomplete="off" data-lab-pet-name />
						</label>
						<label class="pet-ui-field pet-lab-field">
							<span class="pet-ui-field__title">想要的桌宠</span>
							<textarea class="pet-ui-textarea" placeholder="描述角色、气质、画风、服装、动作偏好。" data-lab-description></textarea>
						</label>
						<label class="pet-ui-field pet-lab-field">
							<span class="pet-ui-field__title">画风</span>
							<input class="pet-ui-text-input" type="text" placeholder="例如：Q版动漫、柔和水彩、像素风" autocomplete="off" data-lab-style />
						</label>
						<div class="pet-ui-surface-card pet-lab-upload">
							<div>
								<strong>参考图</strong>
								<span data-lab-reference-status>选择 PNG、JPG 或 WebP，用于锁定 canonical identity</span>
							</div>
							<button class="pet-ui-button pet-ui-button--ghost" type="button" data-lab-reference-select>选择图片</button>
						</div>
					</aside>
				</div>
			</section>
			<section class="pet-lab-main" id="assets" data-lab-page="assets" hidden>
				<header class="pet-lab-toolbar" data-lab-task-summary-toolbar>
					<div class="pet-lab-toolbar__copy">
						<p class="pet-lab-eyebrow">Slot Assets</p>
						<h2>生成动作槽位素材</h2>
						<p>继续执行 generate、bgremove、QA 和 package。</p>
					</div>
					<div class="pet-lab-toolbar__actions" data-lab-action-row>
						<span class="pet-ui-tag pet-lab-task__badge">17 slots</span>
					</div>
				</header>
				<div class="pet-lab-workspace pet-lab-workspace--assets">
					<section class="pet-lab-canvas" data-lab-canvas-preview>
						<div class="pet-lab-canvas__header">
							<div>
								<p class="pet-lab-eyebrow">Pipeline</p>
								<h3>素材生成流程</h3>
							</div>
							<span class="pet-ui-tag pet-lab-task__badge">task</span>
						</div>
						<div class="pet-lab-task" data-lab-task-status aria-live="polite">
							<p class="pet-lab-task__empty">还没有生成任务。先在人设图页面创建任务，再继续生成槽位素材。</p>
						</div>
					</section>
					<aside class="pet-lab-summary">
						<div class="pet-lab-section-heading">
							<p class="pet-lab-eyebrow">Summary</p>
							<h3>阶段进度</h3>
						</div>
						<ol class="pet-lab-steps" data-lab-stage-progress>
							${labWorkflowSteps.map(renderWorkflowStep).join("")}
						</ol>
					</aside>
				</div>
				<section class="pet-lab-coverage" data-lab-slot-coverage-row-list>
					<div class="pet-lab-section-heading">
						<p class="pet-lab-eyebrow">Slot Profile</p>
						<h3>默认素材覆盖</h3>
					</div>
					<div class="pet-lab-slot-grid">
						${renderSlotCoverage()}
					</div>
				</section>
			</section>
			<section class="pet-lab-main" id="settings" data-lab-page="settings" hidden>
				<header class="pet-lab-toolbar" data-lab-task-summary-toolbar>
					<div class="pet-lab-toolbar__copy">
						<p class="pet-lab-eyebrow">Configuration</p>
						<h2>配置</h2>
						<p>管理 Hatch provider 凭据和本机生成环境。</p>
					</div>
					<div class="pet-lab-toolbar__actions" data-lab-action-row>
						<span class="pet-ui-tag pet-lab-task__badge">local secret boundary</span>
					</div>
				</header>
				<div class="pet-lab-workspace pet-lab-workspace--settings">
					<section class="pet-lab-config-detail" data-lab-credential-section>
						<div class="pet-lab-object-header">
							<div>
								<p class="pet-lab-eyebrow">Provider</p>
								<h3>Hatch Provider</h3>
								<span data-lab-credential-status>正在读取凭据状态…</span>
							</div>
							<button class="pet-ui-button pet-ui-button--danger" type="button" data-lab-credential-clear>清除</button>
						</div>
						<div class="pet-lab-credential__fields">
							<label class="pet-ui-field pet-lab-field">
								<span class="pet-ui-field__title">账号</span>
								<input class="pet-ui-text-input" type="text" autocomplete="username" data-lab-provider-email />
							</label>
							<label class="pet-ui-field pet-lab-field">
								<span class="pet-ui-field__title">密码</span>
								<input class="pet-ui-text-input" type="password" autocomplete="current-password" data-lab-provider-password />
							</label>
						</div>
						<div class="pet-lab-action-row" data-lab-action-row>
							<button class="pet-ui-button pet-ui-button--primary" type="button" data-lab-credential-save>保存凭据</button>
						</div>
					</section>
					<aside class="pet-lab-environment" data-lab-status-strip>
						<details class="pet-ui-disclosure" open>
							<summary class="pet-ui-disclosure__summary">本机生成环境</summary>
							<div class="pet-ui-disclosure__body">
								<div class="pet-ui-status-strip">
									<span class="pet-ui-status-strip__label">凭据边界</span>
									<span class="pet-ui-status-strip__meta">native only</span>
								</div>
								<div class="pet-ui-status-strip">
									<span class="pet-ui-status-strip__label">产物</span>
									<span class="pet-ui-status-strip__meta">.zpet review before install</span>
								</div>
							</div>
						</details>
					</aside>
				</div>
			</section>
		</main>
	`.trim();
}

export async function mountPetLabApp(
	root: HTMLElement,
	options: PetLabAppOptions = {},
): Promise<() => void> {
	const taskRunner = options.taskRunner ?? createTauriHatchGenerationTaskRunner();
	let preferences = options.preferences;

	if (!preferences) {
		// 与其他窗口一致：Tauri → 用户 profile 的 canonical 数据；纯浏览器 → sandbox。
		const bootstrap = await bootstrapPetPreferences();

		if (bootstrap.status !== "ready") {
			root.replaceChildren();
			root.innerHTML = `<div class="pet-lab-bootstrap-failure" data-lab-bootstrap-failure>偏好设置暂不可用（${bootstrap.status}）。Lab 保持只读，请重试或从备份恢复。</div>`.trim();
			return () => {
				root.replaceChildren();
			};
		}

		preferences = {
			repositoryService: bootstrap.service,
			operations: bootstrap.operations,
		};
	}

	const preferencesContext = preferences;
	const unmountPetTheme = mountPetTheme(preferencesContext.repositoryService);
	const readPreferencesSnapshot = () =>
		preferencesContext.repositoryService.getSnapshot() ?? createDefaultPetPreferences();
	const suitePackageImporter =
		options.suitePackageImporter ?? createDefaultSuitePackageImporter();
	const taskPackageReviewer =
		options.taskPackageReviewer ?? createDefaultHatchTaskPackageReviewer();
	let credentialStore: AiCredentialStore | null = null;
	let currentSnapshot: HatchGenerationTaskSnapshot | null = null;
	let openedTaskPackage: OpenedPetSuitePackageReview | null = null;
	let packageStatusMessage: LabPackageStatusMessage | null = null;
	let pipelinePollTimer: number | null = null;
	let isTaskActionPending = false;
	let isCredentialActionPending = false;
	let isPackageActionPending = false;

	root.replaceChildren();
	root.innerHTML = renderPetLabMarkup({ chrome: options.chrome });
	const createTaskAction = getRequiredLabElement<HTMLButtonElement>(
		root,
		"[data-lab-create-task]",
	);
	const petNameInput = getRequiredLabElement<HTMLInputElement>(
		root,
		"[data-lab-pet-name]",
	);
	const descriptionInput = getRequiredLabElement<HTMLTextAreaElement>(
		root,
		"[data-lab-description]",
	);
	const styleInput = getRequiredLabElement<HTMLInputElement>(
		root,
		"[data-lab-style]",
	);
	const referenceStatus = getRequiredLabElement<HTMLElement>(
		root,
		"[data-lab-reference-status]",
	);
	const referenceSelectAction = getRequiredLabElement<HTMLButtonElement>(
		root,
		"[data-lab-reference-select]",
	);
	const credentialStatus = getRequiredLabElement<HTMLElement>(
		root,
		"[data-lab-credential-status]",
	);
	const providerEmailInput = getRequiredLabElement<HTMLInputElement>(
		root,
		"[data-lab-provider-email]",
	);
	const providerPasswordInput = getRequiredLabElement<HTMLInputElement>(
		root,
		"[data-lab-provider-password]",
	);
	const credentialSaveAction = getRequiredLabElement<HTMLButtonElement>(
		root,
		"[data-lab-credential-save]",
	);
	const credentialClearAction = getRequiredLabElement<HTMLButtonElement>(
		root,
		"[data-lab-credential-clear]",
	);
	const taskStatus = getRequiredLabElement<HTMLElement>(
		root,
		"[data-lab-task-status]",
	);
	const pageLinks = Array.from(
		root.querySelectorAll<HTMLAnchorElement>("[data-lab-page-link]"),
	);
	const pages = Array.from(
		root.querySelectorAll<HTMLElement>("[data-lab-page]"),
	);

	const showLabPage = (pageId: string): void => {
		pages.forEach((page) => {
			page.hidden = page.dataset.labPage !== pageId;
		});
		pageLinks.forEach((link) => {
			if (link.dataset.labPageLink === pageId) {
				link.setAttribute("aria-current", "page");
				return;
			}
			link.removeAttribute("aria-current");
		});
	};

	const setTaskActionPending = (pending: boolean): void => {
		isTaskActionPending = pending;
		createTaskAction.disabled = pending;
		referenceSelectAction.disabled = pending;
	};

	const syncTaskStatus = (): void => {
		taskStatus.innerHTML = renderTaskStatus({
			snapshot: currentSnapshot,
			taskPending: isTaskActionPending,
			packagePending: isPackageActionPending,
			openedPackage: openedTaskPackage,
			message: packageStatusMessage,
		});
	};

	const updateTaskStatus = (snapshot: HatchGenerationTaskSnapshot | null): void => {
		currentSnapshot = snapshot;
		openedTaskPackage = null;
		packageStatusMessage = null;
		syncTaskStatus();
	};

	const stopPipelinePolling = (): void => {
		if (pipelinePollTimer !== null) {
			window.clearTimeout(pipelinePollTimer);
			pipelinePollTimer = null;
		}
	};

	const schedulePipelinePolling = (taskId: string): void => {
		stopPipelinePolling();
		pipelinePollTimer = window.setTimeout(() => {
			void pollLabPipelineStatus({
				taskRunner,
				taskId,
				onLoaded: updateTaskStatus,
				setMessage: (message) => {
					packageStatusMessage = message;
				},
				setPending: setTaskActionPending,
				syncTaskStatus,
				scheduleNext: schedulePipelinePolling,
			});
		}, LAB_PIPELINE_POLL_INTERVAL_MS);
	};

	const setCredentialActionPending = (pending: boolean): void => {
		isCredentialActionPending = pending;
		credentialSaveAction.disabled = pending || !credentialStore;
		credentialClearAction.disabled = pending || !credentialStore;
		providerEmailInput.disabled = pending || !credentialStore;
		providerPasswordInput.disabled = pending || !credentialStore;
	};

	const updateCredentialStatus = (): void => {
		if (!credentialStore) {
			credentialStatus.textContent = "正在读取凭据状态…";
			setCredentialActionPending(true);
			return;
		}
		const hasEmail =
			credentialStore.getCredentialStatus(HATCH_PROVIDER_EMAIL_REF).status === "configured";
		const hasPassword =
			credentialStore.getCredentialStatus(HATCH_PROVIDER_PASSWORD_REF).status === "configured";
		credentialStatus.textContent = hasEmail && hasPassword
			? "已配置，生成时会只在 native 子进程边界使用"
			: "未完整配置，生成阶段可继续使用宿主环境变量 fallback";
		setCredentialActionPending(false);
	};

	let selectedReference: HatchGenerationReferenceInput | undefined;

	pageLinks.forEach((link) => {
		link.addEventListener("click", (event) => {
			const pageId = link.dataset.labPageLink;
			if (!pageId) {
				return;
			}
			event.preventDefault();
			showLabPage(pageId);
		});
	});

	updateCredentialStatus();
	void resolveLabCredentialStore(options.credentialStore)
		.then((store) => {
			credentialStore = store;
			updateCredentialStatus();
		})
		.catch(() => {
			credentialStatus.textContent = "凭据状态读取失败，请稍后重试";
			setCredentialActionPending(true);
		});

	referenceSelectAction.addEventListener("click", () => {
		if (isTaskActionPending) {
			return;
		}
		void open({
			multiple: false,
			filters: [
				{
					name: "参考图",
					extensions: ["png", "jpg", "jpeg", "webp"],
				},
			],
		})
			.then((path) => {
				if (typeof path !== "string") {
					return;
				}
				selectedReference = createLabReferenceInput(path);
				referenceStatus.textContent = `${selectedReference.displayName} 已选择`;
			})
			.catch(() => {
				referenceStatus.textContent = "参考图选择失败，请重试";
			});
	});

	createTaskAction.addEventListener("click", () => {
		const request = createLabTaskRequest({
			petName: petNameInput.value,
			description: descriptionInput.value,
			style: styleInput.value,
			reference: selectedReference,
		});
		if (!request) {
			updateTaskStatus(null);
			taskStatus.innerHTML = renderTaskError("请先填写桌宠名字。");
			petNameInput.focus();
			return;
		}

		setTaskActionPending(true);
		taskStatus.innerHTML = renderTaskPending("正在创建本地任务…");
		void taskRunner
			.createTask(request)
			.then((snapshot) => {
				setTaskActionPending(false);
				updateTaskStatus(snapshot);
				showLabPage("assets");
			})
			.catch(() => {
				setTaskActionPending(false);
				taskStatus.innerHTML = renderTaskError("任务创建失败，请稍后重试。");
			});
	});

	credentialSaveAction.addEventListener("click", () => {
		const store = credentialStore;
		if (!store || isCredentialActionPending) {
			return;
		}
		const email = providerEmailInput.value.trim();
		const password = providerPasswordInput.value.trim();
		if (!email || !password) {
			credentialStatus.textContent = "请填写账号和密码后保存";
			return;
		}
		void runLabCredentialAction({
			message: "正在保存 Hatch provider 凭据…",
			action: async () => {
				await store.setCredential(HATCH_PROVIDER_EMAIL_REF, email);
				await store.setCredential(HATCH_PROVIDER_PASSWORD_REF, password);
				providerPasswordInput.value = "";
			},
			onDone: updateCredentialStatus,
			setPending: setCredentialActionPending,
			statusElement: credentialStatus,
			failureMessage: "凭据保存失败，请稍后重试",
		});
	});

	credentialClearAction.addEventListener("click", () => {
		const store = credentialStore;
		if (!store || isCredentialActionPending) {
			return;
		}
		void runLabCredentialAction({
			message: "正在清除 Hatch provider 凭据…",
			action: async () => {
				await store.deleteCredential(HATCH_PROVIDER_EMAIL_REF);
				await store.deleteCredential(HATCH_PROVIDER_PASSWORD_REF);
				providerEmailInput.value = "";
				providerPasswordInput.value = "";
			},
			onDone: updateCredentialStatus,
			setPending: setCredentialActionPending,
			statusElement: credentialStatus,
			failureMessage: "凭据清除失败，请稍后重试",
		});
	});

	taskStatus.addEventListener("click", (event) => {
		const target = event.target;
		if (!(target instanceof HTMLElement) || !currentSnapshot) {
			return;
		}
		const isCancelAction = Boolean(target.closest("[data-lab-cancel-task]"));
		if (isTaskActionPending && !isCancelAction) {
			return;
		}
		if (target.closest("[data-lab-refresh-task]")) {
			const snapshot = currentSnapshot;
			void runLabTaskAction({
				message: { tone: "info", text: "正在刷新任务状态…" },
				action: () => taskRunner.getTaskStatus({ taskId: snapshot.taskId }),
				onLoaded: updateTaskStatus,
				setPending: setTaskActionPending,
				setMessage: (message) => {
					packageStatusMessage = message;
				},
				syncTaskStatus,
			});
			return;
		}
		if (target.closest("[data-lab-run-task]")) {
			const snapshot = currentSnapshot;
			void runLabTaskAction({
				message: { tone: "info", text: "正在执行生成流程…" },
				action: () =>
					runLabHatchPipeline({
						taskRunner,
						snapshot,
						onProgress: updateTaskStatus,
						schedulePolling: schedulePipelinePolling,
					}),
				onLoaded: updateTaskStatus,
				setPending: setTaskActionPending,
				setMessage: (message) => {
					packageStatusMessage = message;
				},
				syncTaskStatus,
			});
			return;
		}
		if (target.closest("[data-lab-cancel-task]")) {
			const snapshot = currentSnapshot;
			void runLabTaskAction({
				message: { tone: "info", text: "正在取消生成任务…" },
				action: async () => ({
					status: "loaded",
					snapshot: await taskRunner.cancelTask(snapshot.taskId),
				}),
				onLoaded: updateTaskStatus,
				setPending: setTaskActionPending,
				setMessage: (message) => {
					packageStatusMessage = message;
				},
				syncTaskStatus,
			});
			stopPipelinePolling();
			return;
		}
		if (target.closest("[data-lab-retry-task]")) {
			const snapshot = currentSnapshot;
			const slotId = snapshot.failure?.retryScope?.slotId;
			void runLabTaskAction({
				message: { tone: "info", text: "正在重试任务…" },
				action: async () => ({
					status: "loaded",
					snapshot: await taskRunner.retryTask(snapshot.taskId, { slotId }),
				}),
				onLoaded: updateTaskStatus,
				setPending: setTaskActionPending,
				setMessage: (message) => {
					packageStatusMessage = message;
				},
				syncTaskStatus,
			});
			return;
		}
		if (target.closest("[data-lab-cleanup-task]")) {
			const snapshot = currentSnapshot;
			void runLabTaskAction({
				message: { tone: "info", text: "正在清理可再生产物…" },
				action: () => taskRunner.cleanupTask({ taskId: snapshot.taskId }),
				onLoaded: updateTaskStatus,
				setPending: setTaskActionPending,
				setMessage: (message) => {
					packageStatusMessage = message;
				},
				syncTaskStatus,
			});
			return;
		}
		if (target.closest("[data-lab-open-package-review]")) {
			const snapshot = currentSnapshot;
			void runLabPackageOpenAction({
				taskId: snapshot.taskId,
				reviewer: taskPackageReviewer,
				onOpened: (openedPackage) => {
					openedTaskPackage = openedPackage;
				},
				setMessage: (message) => {
					packageStatusMessage = message;
				},
				setPending: (pending) => {
					isPackageActionPending = pending;
					syncTaskStatus();
				},
				syncTaskStatus,
			});
			return;
		}
		if (target.closest("[data-lab-install-package]")) {
			const snapshot = currentSnapshot;
			if (!snapshot) {
				return;
			}
			void runLabPackageInstallAction({
				taskId: snapshot.taskId,
				openedPackage: openedTaskPackage,
				readPreferencesSnapshot,
				preferencesContext,
				suitePackageImporter,
				onInstalled: () => {
					openedTaskPackage = null;
				},
				setMessage: (message) => {
					packageStatusMessage = message;
				},
				setPending: (pending) => {
					isPackageActionPending = pending;
					syncTaskStatus();
				},
				syncTaskStatus,
			});
		}
	});

	return () => {
		stopPipelinePolling();
		unmountPetTheme();
		root.replaceChildren();
	};
}

interface LabPackageStatusMessage {
	tone: "info" | "success" | "error";
	text: string;
}

const LAB_PIPELINE_STAGES: readonly HatchGenerationTaskExecutionStage[] = [
	"generate",
	"bgremove",
	"qa",
	"package",
];
const LAB_PIPELINE_POLL_INTERVAL_MS = 1500;

const LAB_STAGE_START_INDEX: Partial<Record<string, number>> = {
	prepare: 0,
	generate: 0,
	"background-removal": 1,
	qa: 2,
	package: 3,
};

function resolveLabCredentialStore(
	store: PetLabAppOptions["credentialStore"],
): Promise<AiCredentialStore> {
	if (store) {
		return Promise.resolve(store);
	}

	return createIntentAiCredentialStore(
		createTauriLocalFileAiCredentialIntentDriver(),
	);
}

function createDefaultHatchTaskPackageReviewer(): HatchTaskPackageReviewer {
	return (taskId) =>
		openHatchTaskPackageForReview({
			taskId,
			context: {
				requiredAppearanceSlots: HATCH_NEUTRAL_MINIMAL_REQUIRED_APPEARANCE_SLOTS,
			},
		});
}

async function runLabPackageOpenAction({
	taskId,
	reviewer,
	onOpened,
	setMessage,
	setPending,
	syncTaskStatus,
}: {
	taskId: string;
	reviewer: HatchTaskPackageReviewer;
	onOpened: (openedPackage: OpenedPetSuitePackageReview) => void;
	setMessage: (message: LabPackageStatusMessage | null) => void;
	setPending: (pending: boolean) => void;
	syncTaskStatus: () => void;
}): Promise<void> {
	setMessage({ tone: "info", text: "正在读取 Hatch .zpet 产物…" });
	setPending(true);
	try {
		const result = await reviewer(taskId);
		if (result.status === "opened") {
			onOpened(result.package);
			setMessage({ tone: "info", text: "请确认生成结果后安装为本机套组。" });
			return;
		}
		if (result.status === "cancelled") {
			setMessage(null);
			return;
		}
		setMessage({
			tone: "error",
			text: resolveLabPackageOpenFailureMessage(result.reason),
		});
	} catch {
		setMessage({
			tone: "error",
			text: "生成结果读取失败，请重新运行 package 后重试。",
		});
	} finally {
		setPending(false);
		syncTaskStatus();
	}
}

async function runLabPackageInstallAction({
	taskId,
	openedPackage,
	readPreferencesSnapshot,
	preferencesContext,
	suitePackageImporter,
	onInstalled,
	setMessage,
	setPending,
	syncTaskStatus,
}: {
	taskId: string;
	openedPackage: OpenedPetSuitePackageReview | null;
	readPreferencesSnapshot: () => ReturnType<typeof createDefaultPetPreferences>;
	preferencesContext: PetLabPreferencesContext;
	suitePackageImporter: PetSuitePackageImporter;
	onInstalled: () => void;
	setMessage: (message: LabPackageStatusMessage | null) => void;
	setPending: (pending: boolean) => void;
	syncTaskStatus: () => void;
}): Promise<void> {
	if (!suitePackageImporter.installHatchTask) {
		setMessage({
			tone: "error",
			text: "当前环境暂不支持安装已生成的桌宠包。",
		});
		syncTaskStatus();
		return;
	}

	// One app-owned job: the same service the console and chat submit to, so the
	// lab never commits a second copy of the suite.
	setMessage({ tone: "info", text: "正在安装为本机桌宠套组…" });
	setPending(true);
	try {
		const result = await suitePackageImporter.installHatchTask(
			readPreferencesSnapshot(),
			taskId,
			{
				refreshPreferences: async () => {
					await preferencesContext.repositoryService.reload();
					return readPreferencesSnapshot();
				},
					requiredAppearanceSlots: HATCH_NEUTRAL_MINIMAL_REQUIRED_APPEARANCE_SLOTS,
			},
		);
		if (result.status === "pending") {
			setMessage({
				tone: "info",
				text: "已提交安装，应用正在后台处理；可回到套组库查看进度。",
			});
			return;
		}
		if (result.status === "failed") {
			setMessage({
				tone: "error",
				text: resolveLabPackageInstallFailureMessage(result.reason),
			});
			return;
		}
		if (result.status === "cancelled") {
			setMessage(null);
			return;
		}
		setMessage({
			tone: "success",
			text: `已安装 ${result.summary?.suiteName ?? openedPackage?.summary.suiteName ?? "新桌宠套组"}，可回到控制台继续编辑。`,
		});
		onInstalled();
	} catch {
		setMessage({
			tone: "error",
			text: "生成结果安装失败，请确认 .zpet 完整后重试。",
		});
	} finally {
		setPending(false);
		syncTaskStatus();
	}
}

function resolveLabPackageOpenFailureMessage(
	reason: PetSuitePackageImportFailureReason | undefined,
): string {
	if (reason === "required-appearance-missing") {
		return "Hatch .zpet 缺少必需动作素材，请重新运行 QA 和 package。";
	}
	if (reason === "archive-invalid") {
		return "Hatch .zpet 内容无效，请重新运行 QA 和 package。";
	}
	return "无法读取 Hatch .zpet，请重新打包生成结果后重试。";
}

function resolveLabPackageInstallFailureMessage(reason: unknown): string {
	if (reason === "required-appearance-missing") {
		return "Hatch .zpet 缺少必需动作素材，请重新运行 QA 和 package。";
	}
	return "生成结果无法安装，请确认 .zpet 完整后重试。";
}

async function runLabHatchPipeline({
	taskRunner,
	snapshot,
	onProgress,
	schedulePolling,
}: {
	taskRunner: HatchGenerationTaskRunner;
	snapshot: HatchGenerationTaskSnapshot;
	onProgress: (snapshot: HatchGenerationTaskSnapshot) => void;
	schedulePolling?: (taskId: string) => void;
}): Promise<HatchGenerationTaskRunnerResult> {
	if (taskRunner.startPipeline) {
		const result = await taskRunner.startPipeline(snapshot.taskId);
		if (result.status === "loaded") {
			onProgress(result.snapshot);
			if (result.snapshot.status === "queued" || result.snapshot.status === "running") {
				schedulePolling?.(snapshot.taskId);
			}
		}
		return result;
	}

	const startIndex = LAB_STAGE_START_INDEX[snapshot.progress?.stage ?? "prepare"] ?? 0;
	let current = snapshot;
	for (const stage of LAB_PIPELINE_STAGES.slice(startIndex)) {
		const result = await taskRunner.executeTask(current.taskId, { stage });
		if (result.status === "failed") {
			return result;
		}
		current = result.snapshot;
		onProgress(current);
		if (current.status === "failed" || current.status === "needs-review") {
			return { status: "loaded", snapshot: current };
		}
	}

	return { status: "loaded", snapshot: current };
}

async function pollLabPipelineStatus({
	taskRunner,
	taskId,
	onLoaded,
	setMessage,
	setPending,
	syncTaskStatus,
	scheduleNext,
}: {
	taskRunner: HatchGenerationTaskRunner;
	taskId: string;
	onLoaded: (snapshot: HatchGenerationTaskSnapshot) => void;
	setMessage: (message: LabPackageStatusMessage | null) => void;
	setPending: (pending: boolean) => void;
	syncTaskStatus: () => void;
	scheduleNext: (taskId: string) => void;
}): Promise<void> {
	try {
		const result = await taskRunner.getTaskStatus({ taskId });
		if (result.status !== "loaded") {
			setPending(false);
			setMessage({ tone: "error", text: "后台生成状态不可用，请稍后刷新。" });
			syncTaskStatus();
			return;
		}

		onLoaded(result.snapshot);
		if (result.snapshot.status === "queued" || result.snapshot.status === "running") {
			setPending(true);
			setMessage({ tone: "info", text: "后台生成流程仍在执行…" });
			syncTaskStatus();
			scheduleNext(taskId);
			return;
		}

		setPending(false);
		syncTaskStatus();
	} catch {
		setPending(false);
		setMessage({ tone: "error", text: "后台生成状态读取失败，请稍后刷新。" });
		syncTaskStatus();
	}
}

async function runLabCredentialAction({
	message,
	action,
	onDone,
	setPending,
	statusElement,
	failureMessage,
}: {
	message: string;
	action: () => Promise<void>;
	onDone: () => void;
	setPending: (pending: boolean) => void;
	statusElement: HTMLElement;
	failureMessage: string;
}): Promise<void> {
	setPending(true);
	statusElement.textContent = message;
	try {
		await action();
		onDone();
	} catch {
		statusElement.textContent = failureMessage;
		setPending(false);
	}
}

function getRequiredLabElement<T extends Element>(
	root: HTMLElement,
	selector: string,
): T {
	const element = root.querySelector<T>(selector);
	if (!element) {
		throw new Error(`Pet lab element failed to mount: ${selector}`);
	}

	return element;
}

function createLabTaskRequest(input: {
	petName: string;
	description: string;
	style: string;
	reference?: HatchGenerationReferenceInput;
}): HatchGenerationTaskCreateRequest | null {
	const petName = input.petName.trim();
	if (!petName) {
		return null;
	}

	return createDefaultHatchGenerationTaskRequest({
		petName,
		description: input.description,
		style: input.style,
		reference: input.reference,
	});
}

function createLabReferenceInput(sourcePath: string): HatchGenerationReferenceInput {
	const displayName = sourcePath.split(/[\\/]/u).pop()?.trim() || "reference image";
	const mime = resolveReferenceMime(displayName);

	return {
		kind: "image",
		displayName,
		sourcePath,
		...(mime ? { mime } : {}),
	};
}

function resolveReferenceMime(fileName: string): HatchGenerationReferenceInput["mime"] | undefined {
	const lower = fileName.toLowerCase();
	if (lower.endsWith(".png")) {
		return "image/png";
	}
	if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
		return "image/jpeg";
	}
	if (lower.endsWith(".webp")) {
		return "image/webp";
	}
	return undefined;
}

async function runLabTaskAction({
	message,
	action,
	onLoaded,
	setPending,
	setMessage,
	syncTaskStatus,
}: {
	message: LabPackageStatusMessage;
	action: () => Promise<
		| { status: "loaded"; snapshot: HatchGenerationTaskSnapshot }
		| { status: "failed"; reason: string }
	>;
	onLoaded: (snapshot: HatchGenerationTaskSnapshot) => void;
	setPending: (pending: boolean) => void;
	setMessage: (message: LabPackageStatusMessage | null) => void;
	syncTaskStatus: () => void;
}): Promise<void> {
	setMessage(message);
	setPending(true);
	try {
		const result = await action();
		setPending(false);
		if (result.status === "loaded") {
			onLoaded(result.snapshot);
			return;
		}
		setMessage({ tone: "error", text: "任务状态不可用，请稍后重试。" });
		syncTaskStatus();
	} catch {
		setPending(false);
		setMessage({ tone: "error", text: "任务操作失败，请稍后重试。" });
		syncTaskStatus();
	}
}

function renderTaskStatus(
	{
		snapshot,
		taskPending,
		packagePending,
		openedPackage,
		message,
	}: {
		snapshot: HatchGenerationTaskSnapshot | null;
		taskPending: boolean;
		packagePending: boolean;
		openedPackage: OpenedPetSuitePackageReview | null;
		message: LabPackageStatusMessage | null;
	},
): string {
	if (!snapshot) {
		return `<p class="pet-lab-task__empty">还没有生成任务。填写请求后会创建本机 queued task，并通过低敏 snapshot 跟踪后台进度。</p>`;
	}

	const pending = taskPending || packagePending;
	const summary = summarizeHatchGenerationTask(snapshot);
	const actions = resolveHatchGenerationTaskActions(snapshot);
	const progress = summary.progressLabel
		? `<span class="pet-ui-tag">${escapeHtml(summary.progressLabel)}</span>`
		: "";
	const packageResult = snapshot.packageResult
		? `<span class="pet-ui-tag">${snapshot.packageResult.hasPreview ? "含预览" : "待生成预览"}</span>`
		: "";
	const resumeOnly = snapshot.retryActions.length > 0
		&& snapshot.retryActions.every((action) => action.kind === "resume-submission");
	const labRetryAvailable = actions.includes("retry") && !resumeOnly;
	const retryAction = labRetryAvailable
		? `<button class="pet-ui-button pet-ui-button--ghost" type="button" data-lab-retry-task ${pending ? "disabled" : ""}>重试</button>`
		: "";
	const runAction = canRunHatchPipeline(snapshot)
		? `<button class="pet-ui-button pet-ui-button--primary" type="button" data-lab-run-task ${pending ? "disabled" : ""}>继续生成</button>`
		: "";
	const cleanupAction = actions.includes("cleanup")
		? `<button class="pet-ui-button pet-ui-button--ghost" type="button" data-lab-cleanup-task ${pending ? "disabled" : ""}>清理</button>`
		: "";
	const cancelAction = actions.includes("cancel")
		? `<button class="pet-ui-button pet-ui-button--ghost" type="button" data-lab-cancel-task ${packagePending ? "disabled" : ""}>取消生成</button>`
		: "";
	const reviewAction = snapshot.status === "needs-review" && snapshot.packageResult
		? `<button class="pet-ui-button pet-ui-button--primary" type="button" data-lab-open-package-review ${pending ? "disabled" : ""}>审阅安装</button>`
		: "";
	const packageReview = openedPackage
		? renderLabPackageReview(openedPackage, packagePending)
		: "";
	const packageMessage = message
		? `<p class="pet-lab-task__message pet-lab-task__message--${message.tone}">${escapeHtml(message.text)}</p>`
		: "";

	return `
		<div class="pet-lab-task__header">
			<div>
				<p class="pet-lab-eyebrow">Task</p>
				<h3>${escapeHtml(summary.title)}</h3>
			</div>
			<span class="pet-ui-tag pet-lab-task__badge">${escapeHtml(snapshot.taskId)}</span>
		</div>
		<p>${escapeHtml(summary.detail)}</p>
		<div class="pet-lab-task__meta">
			<span class="pet-ui-tag">${escapeHtml(snapshot.request.petName)}</span>
			${progress}
			${packageResult}
		</div>
		<div class="pet-lab-task__actions">
			${reviewAction}
			${runAction}
			<button class="pet-ui-button pet-ui-button--ghost" type="button" data-lab-refresh-task ${pending ? "disabled" : ""}>刷新</button>
			${cancelAction}
			${retryAction}
			${cleanupAction}
		</div>
		${packageReview}
		${packageMessage}
	`.trim();
}

function renderLabPackageReview(
	openedPackage: OpenedPetSuitePackageReview,
	pending: boolean,
): string {
	const summary = openedPackage.summary;
	const preview = openedPackage.preview
		? `<span class="pet-ui-tag">含 WebP 预览</span>`
		: `<span class="pet-ui-tag">无预览</span>`;

	return `
		<section class="pet-ui-surface-card pet-lab-package-review" data-lab-package-review>
			<div>
				<p class="pet-lab-eyebrow">Package Review</p>
				<h4>${escapeHtml(summary.suiteName)}</h4>
				<div class="pet-lab-task__meta">
					<span class="pet-ui-tag">${summary.assetCount} 个素材</span>
					<span class="pet-ui-tag">${summary.galleryItemCount} 个图库项</span>
					${preview}
					<span class="pet-ui-tag">${escapeHtml(openedPackage.packageId)}</span>
				</div>
			</div>
			<button class="pet-ui-button pet-ui-button--primary" type="button" data-lab-install-package ${pending ? "disabled" : ""}>安装为套组</button>
		</section>
	`.trim();
}

function canRunHatchPipeline(snapshot: HatchGenerationTaskSnapshot): boolean {
	if (snapshot.cleanup.status === "running") {
		return false;
	}
	if (snapshot.status !== "queued" && snapshot.status !== "running") {
		return false;
	}
	return (snapshot.progress?.stage ?? "prepare") !== "cleanup";
}

function renderTaskPending(message: string): string {
	return `<p class="pet-lab-task__empty">${escapeHtml(message)}</p>`;
}

function renderTaskError(message: string): string {
	return `<p class="pet-lab-task__error">${escapeHtml(message)}</p>`;
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}
