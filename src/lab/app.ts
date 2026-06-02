interface LabWorkflowStep {
	id: string;
	title: string;
	description: string;
	status: "ready" | "planned";
}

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
		status: "planned",
	},
	{
		id: "generation",
		title: "素材生成",
		description: "调用 authoring pipeline 生成 canonical identity 与各槽位候选。",
		status: "planned",
	},
	{
		id: "qa",
		title: "检查与修复",
		description: "生成 contact sheet、slot coverage 和透明素材质量报告。",
		status: "planned",
	},
	{
		id: "package",
		title: "安装为套组",
		description: "把最终素材打包为 .zpet，或直接导入为新的本机桌宠套组。",
		status: "planned",
	},
];

const slotGroups = [
	{
		title: "基础状态",
		slots: ["idle", "working"],
	},
	{
		title: "自由活动",
		slots: ["rest-phone", "rest-tiptoe", "rest-popsicle", "rest-looking"],
	},
	{
		title: "交互反馈",
		slots: ["feedback-head-pat", "feedback-shy", "feedback-phone-call", "feedback-thinking"],
	},
	{
		title: "表情扩展",
		slots: [
			"expression-happy",
			"expression-angry",
			"expression-crying",
			"expression-sleepy",
			"expression-confused",
		],
	},
];

function renderWorkflowStep(step: LabWorkflowStep, index: number): string {
	const statusLabel = step.status === "ready" ? "可填写" : "待接入";

	return `
		<li class="pet-lab-step" data-lab-step="${step.id}" data-lab-step-status="${step.status}">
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
					<div class="pet-lab-slot-list">
						${group.slots
							.map((slot) => `<span class="pet-lab-slot">${slot}</span>`)
							.join("")}
					</div>
				</section>
			`,
		)
		.join("");
}

function renderPetLabMarkup(): string {
	return `
		<main class="pet-lab-shell">
			<div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>
			<section class="pet-lab-sidebar" aria-label="桌宠实验室导航">
				<div class="pet-lab-sidebar__intro" data-tauri-drag-region>
					<p class="pet-lab-eyebrow">Pet Lab</p>
					<h1>桌宠实验室</h1>
					<p>从一句描述或参考图开始，生成一只可安装、可继续编辑、可分享的桌宠套组。</p>
				</div>
				<nav class="pet-lab-nav" aria-label="实验室模块">
					<a href="#create" aria-current="page">生成桌宠</a>
					<a href="#runs">运行记录</a>
					<a href="#packages">套组产物</a>
				</nav>
				<div class="pet-lab-sidebar__status">
					<span>Authoring Pipeline</span>
					<strong>框架就绪</strong>
				</div>
			</section>
			<section class="pet-lab-main" id="create">
				<div class="pet-lab-hero">
					<div class="pet-lab-hero__copy">
						<p class="pet-lab-eyebrow">One-click Pet Draft</p>
						<h2>生成新的桌宠草稿</h2>
						<p>第一版先搭入口和创作框架；真实生图、QA、打包会接到 tools/z-pet-tool 的 hatch 管线。</p>
					</div>
					<div class="pet-lab-hero__actions">
						<button class="pet-lab-button pet-lab-button--primary" type="button" disabled>开始生成</button>
						<button class="pet-lab-button" type="button" disabled>导入运行记录</button>
					</div>
				</div>
				<div class="pet-lab-grid">
					<section class="pet-lab-panel pet-lab-panel--form">
						<div class="pet-lab-section-heading">
							<p class="pet-lab-eyebrow">Request</p>
							<h2>创作请求</h2>
						</div>
						<label class="pet-lab-field">
							<span>桌宠名字</span>
							<input type="text" placeholder="例如：小云团" autocomplete="off" />
						</label>
						<label class="pet-lab-field">
							<span>想要的桌宠</span>
							<textarea placeholder="描述角色、气质、画风、服装、动作偏好。"></textarea>
						</label>
						<div class="pet-lab-upload">
							<div>
								<strong>参考图</strong>
								<span>后续用于锁定 canonical identity</span>
							</div>
							<button class="pet-lab-button" type="button" disabled>选择图片</button>
						</div>
					</section>
					<section class="pet-lab-panel">
						<div class="pet-lab-section-heading">
							<p class="pet-lab-eyebrow">Pipeline</p>
							<h2>生成流程</h2>
						</div>
						<ol class="pet-lab-steps">
							${labWorkflowSteps.map(renderWorkflowStep).join("")}
						</ol>
					</section>
				</div>
				<section class="pet-lab-panel pet-lab-panel--wide">
					<div class="pet-lab-section-heading">
						<p class="pet-lab-eyebrow">Slot Profile</p>
						<h2>默认素材覆盖</h2>
						<p>实验室第一阶段按当前运行时的单张语义素材套组来组织，不引入动画 atlas。</p>
					</div>
					<div class="pet-lab-slot-grid">
						${renderSlotCoverage()}
					</div>
				</section>
			</section>
		</main>
	`.trim();
}

export function mountPetLabApp(root: HTMLElement): void {
	root.replaceChildren();
	root.innerHTML = renderPetLabMarkup();
}
