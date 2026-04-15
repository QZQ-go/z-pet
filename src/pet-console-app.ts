import {
	getPetSlotBindings,
	type PetAppearanceConfig,
	type PetVisualSlot,
	replacePetAssetSource,
	resolveAssetForSlot,
} from "./pet-appearance";
import {
	clampDividerPercent,
	clampIdleRestDelayMs,
	clampRestDurationMs,
	loadPetPreferences,
	PREFERENCES_KEY,
	savePetPreferences,
} from "./pet-preferences";
import { DEFAULT_PET_REST_CONFIG } from "./pet-runtime-contract";
import {
	createDesktopPetTerminalModel,
	type PetTerminalStateGroup,
} from "./pet-terminal-model";

type PetTerminalStateGroupId = PetTerminalStateGroup["id"];

const PET_TERMINAL_STATE_GROUP_IDS: readonly PetTerminalStateGroupId[] = [
	"idle",
	"free-activity",
	"user-feedback",
	"working",
];

const PET_CONSOLE_SECTIONS = [
	{
		id: "overview",
		title: "概览",
		eyebrow: "Overview",
		summary: "当前状态、覆盖情况与关键入口。",
	},
	{
		id: "assets",
		title: "桌宠终端",
		eyebrow: "Assets",
		summary: "按状态组查看并编辑动作组。",
	},
	{
		id: "parameters",
		title: "节奏控制",
		eyebrow: "Rhythm",
		summary: "调整待机与摸鱼节奏。",
	},
	{
		id: "divider",
		title: "高级设置",
		eyebrow: "Advanced",
		summary: "低频技术项与分割线调整。",
	},
] as const;

type PetConsoleSection = (typeof PET_CONSOLE_SECTIONS)[number]["id"];

interface MountPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	storage?: Storage;
}

function createFallbackStorage(): Pick<Storage, "getItem" | "setItem"> {
	const map = new Map<string, string>();

	return {
		getItem(key: string): string | null {
			return map.get(key) ?? null;
		},
		setItem(key: string, value: string): void {
			map.set(key, value);
		},
	};
}

function resolveStorage(
	candidate: Storage | undefined,
): Pick<Storage, "getItem" | "setItem"> {
	if (
		candidate &&
		typeof candidate.getItem === "function" &&
		typeof candidate.setItem === "function"
	) {
		return candidate;
	}

	if (
		window.localStorage &&
		typeof window.localStorage.getItem === "function"
	) {
		return window.localStorage;
	}

	return createFallbackStorage();
}

function applySavedAppearanceSources(
	baseAppearance: PetAppearanceConfig,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
): PetAppearanceConfig {
	const slotBindings = getPetSlotBindings(baseAppearance);

	return Object.entries(appearanceSources).reduce(
		(appearanceConfig, [slot, source]) => {
			if (!source) {
				return appearanceConfig;
			}

			return replacePetAssetSource(
				appearanceConfig,
				slotBindings[slot as PetVisualSlot],
				{
					src: source,
					hitTestSrc: source,
				},
			);
		},
		baseAppearance,
	);
}

function readFileAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();

		reader.addEventListener(
			"load",
			() => {
				if (typeof reader.result === "string") {
					resolve(reader.result);
					return;
				}

				reject(new Error("Unsupported file reader result"));
			},
			{ once: true },
		);
		reader.addEventListener(
			"error",
			() => reject(reader.error ?? new Error("Failed to read image file")),
			{ once: true },
		);
		reader.readAsDataURL(file);
	});
}

function formatDuration(milliseconds: number): string {
	const seconds = milliseconds / 1000;
	return Number.isInteger(seconds)
		? `${seconds.toFixed(0)}s`
		: `${seconds.toFixed(1)}s`;
}

function isPetConsoleSection(value: string | undefined): value is PetConsoleSection {
	return PET_CONSOLE_SECTIONS.some((section) => section.id === value);
}

function isPetTerminalStateGroupId(
	value: string | undefined,
): value is PetTerminalStateGroupId {
	return PET_TERMINAL_STATE_GROUP_IDS.some((groupId) => groupId === value);
}

function renderTerminalOverview({
	stateGroups,
}: {
	stateGroups: PetTerminalStateGroup[];
}): string {
	return `
		<div class="pet-terminal-state-group-list" aria-label="Terminal state groups">
			${stateGroups
				.map(
					(group) => `
						<button
							class="pet-terminal-state-group-entry"
							type="button"
							data-terminal-state-group-entry="${group.id}"
							data-terminal-open-group="${group.id}"
						>
							<span class="pet-terminal-state-group-entry__copy">
								<span class="pet-terminal-state-group-entry__head">
									<span class="pet-console-section__eyebrow">${group.id}</span>
									<strong>${group.name}</strong>
								</span>
								<span class="pet-terminal-state-group-entry__description">${group.description}</span>
							</span>
							<span class="pet-terminal-state-group-entry__meta" aria-hidden="true">
								<span>${group.actionGroupCount} 个动作组</span>
								<span>${group.resourceOverrideCount === 0 ? "默认素材" : `${group.resourceOverrideCount} 个覆盖`}</span>
							</span>
						</button>
					`,
				)
				.join("")}
		</div>
	`.trim();
}

function renderTerminalStateGroupDetail({
	group,
	appearance,
	appearanceSources,
	expandedActionGroups,
}: {
	group: PetTerminalStateGroup;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	expandedActionGroups: ReadonlySet<PetVisualSlot>;
}): string {
	return `
		<div class="pet-terminal-state-group-detail" data-terminal-state-group-detail="${group.id}">
			<div class="pet-terminal-state-group-detail__header">
				<button
					class="pet-console-button pet-terminal-state-group-detail__back"
					type="button"
					data-terminal-back
					aria-label="返回状态组"
					title="返回状态组"
				>
					<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
						<path d="M10.5 3.5 6 8l4.5 4.5" />
					</svg>
				</button>
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Terminal / ${group.id}</p>
					<h2>${group.name}</h2>
					<p class="pet-console-section__caption">${group.description} 当前仍保持两层结构：状态组外层浏览，动作组在详情页内折叠编辑。</p>
				</div>
			</div>
			<div class="pet-terminal-action-group-list">
				${group.actionGroups
					.map((actionGroup) => {
						const previewSrc = resolveAssetForSlot(appearance, actionGroup.slot).src;
						const statusLabel = appearanceSources[actionGroup.slot]
							? "Custom"
							: "Default";

						return `
							<details class="pet-terminal-action-group" data-terminal-action-group="${actionGroup.slot}"${expandedActionGroups.has(actionGroup.slot) ? " open" : ""}>
								<summary>
									<span class="pet-terminal-action-group__summary-copy">
										<strong>${actionGroup.name}</strong>
										<small>${actionGroup.description}</small>
									</span>
									<span class="pet-terminal-action-group__summary-meta">${formatDuration(actionGroup.durationMs)} · ${actionGroup.actionType} · ${statusLabel}</span>
								</summary>
								<div class="pet-terminal-action-group__body">
									<div class="pet-console-asset-card__preview-wrap pet-terminal-action-group__preview-wrap">
										<p class="pet-console-asset-card__preview-label">Preview</p>
										<img class="pet-console-asset-card__preview pet-terminal-action-group__preview" data-settings-preview="${actionGroup.slot}" src="${previewSrc}" alt="${actionGroup.name}" />
									</div>
									<div class="pet-terminal-action-group__controls">
										<div class="pet-terminal-action-group__toolbar">
											<strong data-settings-status="${actionGroup.slot}">${statusLabel}</strong>
											<label class="pet-console-button pet-console-button--primary">
												<span>导入图片</span>
												<input data-settings-input="${actionGroup.slot}" type="file" accept="image/*" />
											</label>
											<button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-terminal-asset" data-slot="${actionGroup.slot}"${appearanceSources[actionGroup.slot] ? "" : " disabled"}>恢复默认</button>
										</div>
										<div class="pet-terminal-action-group__field-grid">
											<label class="pet-console-field" for="terminal-duration-${actionGroup.slot}">
												<div class="pet-console-field__header">
													<span class="pet-console-field__title">停留时长</span>
													<output data-terminal-duration-output="${actionGroup.slot}">${formatDuration(actionGroup.durationMs)}</output>
												</div>
												<input id="terminal-duration-${actionGroup.slot}" data-terminal-duration="${actionGroup.slot}" type="range" min="2000" max="20000" step="500" value="${actionGroup.durationMs}" />
												<span class="pet-console-field__hint">v1 里先写入终端偏好，保留当前运行时的共享节奏契约。</span>
											</label>
											<label class="pet-console-field" for="terminal-action-type-${actionGroup.slot}">
												<div class="pet-console-field__header">
													<span class="pet-console-field__title">动作类型</span>
												</div>
												<select id="terminal-action-type-${actionGroup.slot}" class="pet-terminal-action-group__select" data-terminal-action-type="${actionGroup.slot}">
													<option value="sway"${actionGroup.actionType === "sway" ? " selected" : ""}>Sway</option>
												</select>
												<span class="pet-console-field__hint">当前批准的动作类型只有 sway，先把结构固定下来。</span>
											</label>
										</div>
									</div>
								</div>
							</details>
						`;
					})
					.join("")}
			</div>
		</div>
	`.trim();
}

function renderConsoleMetrics({
	petScale,
	idleRestDelayMs,
	restDurationMs,
	customizedCount,
}: {
	petScale: number;
	idleRestDelayMs: number;
	restDurationMs: number;
	customizedCount: number;
}): string {
	return `
		<dl class="pet-console-metrics">
			<div class="pet-console-metric">
				<dt>Scale</dt>
				<dd data-console-metric="scale">${petScale.toFixed(2)}x</dd>
			</div>
			<div class="pet-console-metric">
				<dt>Idle Loop</dt>
				<dd data-console-metric="idle-rest-delay">${formatDuration(idleRestDelayMs)}</dd>
			</div>
			<div class="pet-console-metric">
				<dt>Break Stay</dt>
				<dd data-console-metric="rest-duration">${formatDuration(restDurationMs)}</dd>
			</div>
			<div class="pet-console-metric">
				<dt>Overrides</dt>
				<dd data-console-metric="override-count">${customizedCount}</dd>
			</div>
		</dl>
	`.trim();
}

function renderConsoleMarkup({
	petScale,
	idleRestDelayMs,
	restDurationMs,
	dividerPercent,
	appearance,
	appearanceSources,
	terminalActionGroupSettings,
	activeSection,
	activeTerminalGroupId,
	expandedActionGroups,
}: {
	petScale: number;
	idleRestDelayMs: number;
	restDurationMs: number;
	dividerPercent: number;
	appearance: PetAppearanceConfig;
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	terminalActionGroupSettings: Partial<Record<PetVisualSlot, { durationMs: number; actionType: "sway" }>>;
	activeSection: PetConsoleSection;
	activeTerminalGroupId: PetTerminalStateGroupId | null;
	expandedActionGroups: ReadonlySet<PetVisualSlot>;
}): string {
	const customizedCount = Object.keys(appearanceSources).length;
	const terminalModel = createDesktopPetTerminalModel({
		appearanceSources,
		actionGroupSettings: terminalActionGroupSettings,
	});
	const terminalOverrideSummary = `${terminalModel.stateGroups.length} 组 · ${customizedCount} 个图片覆盖`;
	const activeTerminalGroup =
		activeTerminalGroupId === null
			? null
			: terminalModel.stateGroups.find((group) => group.id === activeTerminalGroupId) ?? null;
	const overrideSummary =
		customizedCount === 0
			? "Ready with default kit"
			: terminalOverrideSummary;
	const metricsMarkup = renderConsoleMetrics({
		petScale,
		idleRestDelayMs,
		restDurationMs,
		customizedCount,
	});
	const idlePreviewSrc = resolveAssetForSlot(appearance, "idle").src;
	const shyAreaPercent = 100 - dividerPercent;
	const overviewSummaryRows = PET_CONSOLE_SECTIONS.map((section) => {
		const summaryMeta =
			section.id === "assets"
				? overrideSummary
				: section.id === "parameters"
					? `Idle ${formatDuration(idleRestDelayMs)} · Break ${formatDuration(restDurationMs)}`
					: section.id === "divider"
						? `Head ${dividerPercent}% · Other ${100 - dividerPercent}%`
						: `Scale ${petScale.toFixed(2)}x`;

		return `
			<button
				class="pet-console-summary-row"
				type="button"
				data-console-target="${section.id}"
				data-console-summary-row
			>
				<span class="pet-console-summary-row__copy">
					<strong>${section.title}</strong>
					<small>${section.summary}</small>
				</span>
				<span class="pet-console-summary-row__meta">${summaryMeta}</span>
			</button>
		`;
	}).join("");
	const panelMarkup =
		activeSection === "overview"
			? `
				<section class="pet-console-panel pet-console-panel--overview" data-console-panel="overview">
					<div class="pet-console-summary-hero" data-console-summary="hero">
						<p class="pet-console-section__eyebrow">Overview</p>
						<h2>Control Panel</h2>
						<p class="pet-console-section__caption">先看当前状态，再进入图片、节奏或高级设置。</p>
					</div>
					<div class="pet-console-summary-list" aria-label="Current configuration summary">
						${overviewSummaryRows}
					</div>
				</section>
			`.trim()
			: activeSection === "assets"
				? `
					<section class="pet-console-panel" data-console-panel="assets">
						<div class="pet-console-section__header">
							<div class="pet-console-section__heading">
								<p class="pet-console-section__eyebrow">Assets</p>
								<h2>桌宠终端</h2>
								<p class="pet-console-section__caption">先看状态组，再在详情页里折叠编辑动作组。图片覆盖继续即时写入偏好并同步到当前桌宠外观。</p>
							</div>
						</div>
						${activeTerminalGroup
							? renderTerminalStateGroupDetail({
								group: activeTerminalGroup,
								appearance,
								appearanceSources,
								expandedActionGroups,
							})
							: renderTerminalOverview({ stateGroups: terminalModel.stateGroups })}
					</section>
				`.trim()
				: activeSection === "parameters"
					? `
					<section class="pet-console-panel" data-console-panel="parameters">
						<div class="pet-console-section__header">
							<div class="pet-console-section__heading">
								<p class="pet-console-section__eyebrow">Rhythm</p>
								<h2>节奏控制</h2>
								<p class="pet-console-section__caption">微调桌宠何时进入摸鱼状态，以及每次停留多久后回到待机。</p>
							</div>
						</div>
						${metricsMarkup}
						<div class="pet-console-section__summary" data-console-summary="parameters">
							<p>先调整两条核心节奏滑杆；重置全部属于低频操作，收纳在下方高级设置中。</p>
						</div>
						<div class="pet-console-slider-grid" data-console-primary-controls="parameters">
							<label class="pet-console-field" for="console-idle-rest-delay">
								<div class="pet-console-field__header">
									<span class="pet-console-field__title">空闲切换频率</span>
									<output data-setting-output="idle-rest-delay">${formatDuration(idleRestDelayMs)}</output>
								</div>
								<input id="console-idle-rest-delay" data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="${idleRestDelayMs}" />
								<span class="pet-console-field__hint">控制桌宠从待机切换到休息循环的节奏。</span>
							</label>
							<label class="pet-console-field" for="console-rest-duration">
								<div class="pet-console-field__header">
									<span class="pet-console-field__title">摸鱼停留时长</span>
									<output data-setting-output="rest-duration">${formatDuration(restDurationMs)}</output>
								</div>
								<input id="console-rest-duration" data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="${restDurationMs}" />
								<span class="pet-console-field__hint">决定每次摸鱼动作维持多久后再回到待机姿态。</span>
							</label>
						</div>
						<details data-console-advanced="parameters">
							<summary>高级操作</summary>
							<p>恢复默认会清空所有素材覆盖，并将休息节奏恢复为预设值，同时保留当前缩放与分割线设置。</p>
							<button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-all">恢复默认</button>
						</details>
					</section>
				`.trim()
					: `
						<section class="pet-console-panel" data-console-panel="divider" data-console-panel-tone="advanced">
							<div class="pet-console-section__header">
								<div class="pet-console-section__heading">
									<p class="pet-console-section__eyebrow">Advanced</p>
									<h2>高级设置</h2>
									<p class="pet-console-section__caption">这里收纳低频技术项。当前保留分割线位置调节，并继续提供实时预览、输出标签与本地持久化。</p>
								</div>
							</div>
							<div class="pet-console-section__summary" data-console-summary="divider">
								<p>拖动滑杆时会保持当前输入节点稳定，并同步更新待机预览中的分割线、Head pat 标签与 Shy zone 标签。</p>
							</div>
							<div class="pet-console-divider-grid">
								<div class="pet-console-divider-preview" data-divider-preview style="--divider-percent: ${dividerPercent}">
									<p class="pet-console-asset-card__preview-label">Idle preview</p>
									<div class="pet-console-divider-preview__frame">
										<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--head" aria-hidden="true"></div>
										<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--body" aria-hidden="true"></div>
										<img
											class="pet-console-divider-preview__image"
											data-divider-preview-image
											src="${idlePreviewSrc}"
											alt="Idle divider preview"
										/>
										<div class="pet-console-divider-preview__line" aria-hidden="true"></div>
										<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--head" data-divider-preview-head>
											<span>Head pat</span>
											<strong>${dividerPercent}%</strong>
										</div>
										<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--body" data-divider-preview-body>
											<span>Shy zone</span>
											<strong>${shyAreaPercent}%</strong>
										</div>
									</div>
								</div>
								<div class="pet-console-slider-grid pet-console-slider-grid--single">
									<label class="pet-console-field" for="console-divider-percent">
										<div class="pet-console-field__header">
											<span class="pet-console-field__title">分割线位置</span>
											<output data-setting-output="divider-head">Head area ${dividerPercent}%</output>
										</div>
										<input id="console-divider-percent" data-setting="divider-percent" type="range" min="0" max="100" step="1" value="${dividerPercent}" />
										<span class="pet-console-field__hint">Drag the split to preview the head-pat zone against the shy zone on the idle thumbnail.</span>
										<output data-setting-output="divider-body">Shy area ${shyAreaPercent}%</output>
									</label>
								</div>
							</div>
						</section>
					`.trim();

	return `
	    <div class="pet-console-shell">
	      <aside class="pet-console-sidebar">
	        <div class="pet-console-sidebar__intro">
	          <p class="pet-console-sidebar__eyebrow">z-pet</p>
	          <h1 class="pet-console-sidebar__title">Control Panel</h1>
	          <p class="pet-console-sidebar__lead">轻量导航，只负责在各设置区之间跳转。</p>
	        </div>
	        <nav class="pet-console-nav" aria-label="Control panel sections">
	          ${PET_CONSOLE_SECTIONS.map(
					(section) => `
						<button
							class="pet-console-nav__action"
							type="button"
							data-console-nav="${section.id}"
							data-console-target="${section.id}"
							aria-current="${activeSection === section.id ? "page" : "false"}"
						>
							<span data-console-nav-label>${section.title}</span>
						</button>
					`,
				).join("")}
	        </nav>
	      </aside>
	      <main class="pet-console-main">
	        ${panelMarkup}
	      </main>
	    </div>
	  `.trim();
}

export function mountPetConsoleApp(
	root: HTMLElement,
	{ appearance, storage }: MountPetConsoleAppOptions,
): () => void {
	const preferencesStorage = resolveStorage(storage);
	let preferences = loadPetPreferences(preferencesStorage);
	let appearanceConfig = applySavedAppearanceSources(
		appearance,
		preferences.appearanceSources,
	);
	let activeSection: PetConsoleSection = "overview";
	let activeTerminalGroupId: PetTerminalStateGroupId | null = null;
	let expandedTerminalActionGroups = new Set<PetVisualSlot>();

	function persist(): void {
		savePetPreferences(preferencesStorage, preferences);
	}

	function syncConsoleMetrics(): void {
		const scaleMetric = root.querySelector<HTMLElement>('[data-console-metric="scale"]');
		const idleRestDelayMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="idle-rest-delay"]',
		);
		const restDurationMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="rest-duration"]',
		);
		const overrideCountMetric = root.querySelector<HTMLElement>(
			'[data-console-metric="override-count"]',
		);

		if (scaleMetric) {
			scaleMetric.textContent = `${preferences.petScale.toFixed(2)}x`;
		}

		if (idleRestDelayMetric) {
			idleRestDelayMetric.textContent = formatDuration(
				preferences.restConfig.idleRestDelayMs,
			);
		}

		if (restDurationMetric) {
			restDurationMetric.textContent = formatDuration(
				preferences.restConfig.restDurationMs,
			);
		}

		if (overrideCountMetric) {
			overrideCountMetric.textContent = String(
				Object.keys(preferences.appearanceSources).length,
			);
		}
	}

	function syncParameterPanel(): void {
		const idleRestDelayOutput = root.querySelector<HTMLOutputElement>(
			'[data-setting-output="idle-rest-delay"]',
		);
		const restDurationOutput = root.querySelector<HTMLOutputElement>(
			'[data-setting-output="rest-duration"]',
		);

		if (idleRestDelayOutput) {
			idleRestDelayOutput.textContent = formatDuration(
				preferences.restConfig.idleRestDelayMs,
			);
		}

		if (restDurationOutput) {
			restDurationOutput.textContent = formatDuration(
				preferences.restConfig.restDurationMs,
			);
		}

		syncConsoleMetrics();
	}

	function syncTerminalActionGroupPanel(slot: PetVisualSlot): void {
		const actionType =
			preferences.terminalActionGroupSettings[slot]?.actionType === "sway"
				? "sway"
				: "sway";
		const durationMs = clampRestDurationMs(
			preferences.terminalActionGroupSettings[slot]?.durationMs,
		);
		const statusLabel = preferences.appearanceSources[slot] ? "Custom" : "Default";
		const summaryMeta = root.querySelector<HTMLElement>(
			`[data-terminal-action-group="${slot}"] .pet-terminal-action-group__summary-meta`,
		);
		const durationOutput = root.querySelector<HTMLOutputElement>(
			`[data-terminal-duration-output="${slot}"]`,
		);
		const durationInput = root.querySelector<HTMLInputElement>(
			`[data-terminal-duration="${slot}"]`,
		);
		const actionTypeSelect = root.querySelector<HTMLSelectElement>(
			`[data-terminal-action-type="${slot}"]`,
		);

		if (summaryMeta) {
			summaryMeta.textContent = `${formatDuration(durationMs)} · ${actionType} · ${statusLabel}`;
		}

		if (durationOutput) {
			durationOutput.textContent = formatDuration(durationMs);
		}

		if (durationInput) {
			durationInput.value = String(durationMs);
		}

		if (actionTypeSelect) {
			actionTypeSelect.value = actionType;
		}
	}

	function syncDividerPanel(): void {
		const dividerPreview = root.querySelector<HTMLElement>(
			"[data-divider-preview]",
		);
		const dividerHeadOutput = root.querySelector<HTMLOutputElement>(
			'[data-setting-output="divider-head"]',
		);
		const dividerBodyOutput = root.querySelector<HTMLOutputElement>(
			'[data-setting-output="divider-body"]',
		);
		const dividerHeadLabel = root.querySelector<HTMLElement>(
			"[data-divider-preview-head] strong",
		);
		const dividerBodyLabel = root.querySelector<HTMLElement>(
			"[data-divider-preview-body] strong",
		);
		const shyAreaPercent = 100 - preferences.dividerPercent;

		dividerPreview?.style.setProperty(
			"--divider-percent",
			String(preferences.dividerPercent),
		);

		if (dividerHeadOutput) {
			dividerHeadOutput.textContent = `Head area ${preferences.dividerPercent}%`;
		}

		if (dividerBodyOutput) {
			dividerBodyOutput.textContent = `Shy area ${shyAreaPercent}%`;
		}

		if (dividerHeadLabel) {
			dividerHeadLabel.textContent = `${preferences.dividerPercent}%`;
		}

		if (dividerBodyLabel) {
			dividerBodyLabel.textContent = `${shyAreaPercent}%`;
		}
	}

	function syncMarkup(): void {
		root.innerHTML = renderConsoleMarkup({
			petScale: preferences.petScale,
			idleRestDelayMs: preferences.restConfig.idleRestDelayMs,
			restDurationMs: preferences.restConfig.restDurationMs,
			dividerPercent: preferences.dividerPercent,
			appearance: appearanceConfig,
			appearanceSources: preferences.appearanceSources,
			terminalActionGroupSettings: preferences.terminalActionGroupSettings,
			activeSection,
			activeTerminalGroupId,
			expandedActionGroups: expandedTerminalActionGroups,
		});

		const sectionActions = Array.from(
			root.querySelectorAll<HTMLElement>("[data-console-target]"),
		);

		sectionActions.forEach((action) => {
			action.addEventListener("click", () => {
				const target = action.dataset.consoleTarget;

				if (!isPetConsoleSection(target) || target === activeSection) {
					return;
				}

				activeSection = target;
				if (target === "assets") {
					activeTerminalGroupId = null;
					expandedTerminalActionGroups = new Set<PetVisualSlot>();
				}
				syncMarkup();
			});
		});

		if (activeSection === "parameters") {
			const idleRestDelayInput = root.querySelector<HTMLInputElement>(
				'[data-setting="idle-rest-delay"]',
			);
			const restDurationInput = root.querySelector<HTMLInputElement>(
				'[data-setting="rest-duration"]',
			);
			const resetAllAction = root.querySelector<HTMLElement>(
				'[data-action="reset-all"]',
			);

			if (!idleRestDelayInput || !restDurationInput || !resetAllAction) {
				throw new Error("Console parameter controls failed to mount");
			}

			const handleRestConfigChange = (): void => {
				preferences = {
					...preferences,
					restConfig: {
						...preferences.restConfig,
						idleRestDelayMs: clampIdleRestDelayMs(
							Number(idleRestDelayInput.value),
						),
						restDurationMs: clampRestDurationMs(
							Number(restDurationInput.value),
						),
					},
				};
				persist();
				syncParameterPanel();
			};

			idleRestDelayInput.addEventListener("input", handleRestConfigChange);
			restDurationInput.addEventListener("input", handleRestConfigChange);

			resetAllAction.addEventListener("click", () => {
				const currentScale = preferences.petScale;
				preferences = {
					petScale: currentScale,
					restConfig: { ...DEFAULT_PET_REST_CONFIG },
					appearanceSources: {},
					terminalActionGroupSettings: {},
					dividerPercent: preferences.dividerPercent,
				};
				appearanceConfig = appearance;
				persist();
				syncMarkup();
			});
		}

		if (activeSection === "divider") {
			const dividerInput = root.querySelector<HTMLInputElement>(
				'[data-setting="divider-percent"]',
			);

			if (!dividerInput) {
				throw new Error("Console divider controls failed to mount");
			}

			dividerInput.addEventListener("input", () => {
				preferences = {
					...preferences,
					dividerPercent: clampDividerPercent(Number(dividerInput.value)),
				};
				persist();
				syncDividerPanel();
			});
		}

		if (activeSection === "assets") {
			if (activeTerminalGroupId === null) {
				const openGroupActions = Array.from(
					root.querySelectorAll<HTMLElement>("[data-terminal-open-group]"),
				);

				openGroupActions.forEach((action) => {
					action.addEventListener("click", () => {
						const target = action.dataset.terminalOpenGroup;

						if (!isPetTerminalStateGroupId(target)) {
							return;
						}

						activeTerminalGroupId = target;
						expandedTerminalActionGroups = new Set<PetVisualSlot>();
						syncMarkup();
					});
				});
			} else {
				const backAction = root.querySelector<HTMLElement>("[data-terminal-back]");
				const actionGroups = Array.from(
					root.querySelectorAll<HTMLDetailsElement>("[data-terminal-action-group]"),
				);

				backAction?.addEventListener("click", () => {
					activeTerminalGroupId = null;
					expandedTerminalActionGroups = new Set<PetVisualSlot>();
					syncMarkup();
				});

				actionGroups.forEach((actionGroup) => {
					const slot = actionGroup.dataset.terminalActionGroup as PetVisualSlot | undefined;

					if (!slot) {
						return;
					}

					const input = root.querySelector<HTMLInputElement>(`[data-settings-input="${slot}"]`);
					const resetAction = root.querySelector<HTMLButtonElement>(`[data-action="reset-terminal-asset"][data-slot="${slot}"]`);
					const durationInput = root.querySelector<HTMLInputElement>(`[data-terminal-duration="${slot}"]`);
					const actionTypeSelect = root.querySelector<HTMLSelectElement>(`[data-terminal-action-type="${slot}"]`);

					if (!input || !resetAction || !durationInput || !actionTypeSelect) {
						throw new Error(`Console terminal controls for ${slot} failed to mount`);
					}

					actionGroup.addEventListener("toggle", () => {
						if (actionGroup.open) {
							expandedTerminalActionGroups.add(slot);
							return;
						}

						expandedTerminalActionGroups.delete(slot);
					});

					const persistActionGroupSettings = (): void => {
						preferences = {
							...preferences,
							terminalActionGroupSettings: {
								...preferences.terminalActionGroupSettings,
								[slot]: {
									durationMs: clampRestDurationMs(Number(durationInput.value)),
									actionType: actionTypeSelect.value === "sway" ? "sway" : "sway",
								},
							},
						};
						persist();
						syncTerminalActionGroupPanel(slot);
					};

					input.addEventListener("change", async () => {
						const file = input.files?.[0];

						if (!file) {
							return;
						}

						const dataUrl = await readFileAsDataUrl(file);
						preferences = {
							...preferences,
							appearanceSources: {
								...preferences.appearanceSources,
								[slot]: dataUrl,
							},
						};
						appearanceConfig = applySavedAppearanceSources(
							appearance,
							preferences.appearanceSources,
						);
						persist();
						syncMarkup();
					});

					resetAction.addEventListener("click", () => {
						preferences = {
							...preferences,
							appearanceSources: Object.fromEntries(
								Object.entries(preferences.appearanceSources).filter(
									([currentSlot]) => currentSlot !== slot,
								),
							) as Partial<Record<PetVisualSlot, string>>,
						};
						appearanceConfig = applySavedAppearanceSources(
							appearance,
							preferences.appearanceSources,
						);
						persist();
						syncMarkup();
					});

					durationInput.addEventListener("input", persistActionGroupSettings);
					actionTypeSelect.addEventListener("change", persistActionGroupSettings);
				});
			}
		}
	}

	syncMarkup();

	const handleStorage = (event: StorageEvent): void => {
		if (event.key && event.key !== PREFERENCES_KEY) {
			return;
		}

		preferences = loadPetPreferences(preferencesStorage);
		appearanceConfig = applySavedAppearanceSources(
			appearance,
			preferences.appearanceSources,
		);
		syncMarkup();
	};

	window.addEventListener("storage", handleStorage);

	return () => {
		window.removeEventListener("storage", handleStorage);
	};
}
