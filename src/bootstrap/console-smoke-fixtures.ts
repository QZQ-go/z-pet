import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { getAiConnectionApiFormat, getAiConnectionEndpointKind } from "../ai/ai-connection-diagnostic";
import { createMemoryAiSettingsStore, type AiConnectionModel } from "../ai/ai-settings-store";
import { getAiCredentialPolicyForSettings } from "../ai/ai-service-preset-catalog";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import { BUNDLED_SYSTEM_GALLERY_ITEMS, DEFAULT_BUNDLED_PET_ASSET_SOURCES, resolveBundledSystemGalleryItemAssetId } from "../asset-store/pet-bundled-assets";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { DEFAULT_INSTALLED_ASSET_STORE_INDEX } from "../asset-store/pet-installed-asset-store";
import type { PetConsoleAiConnectionTester, PetConsoleAiModelDiscoverer } from "../console/ai-settings-wiring";
import { clipMaterials, selectMaterialClip, setMaterialClipEnabled } from "../console/action-editor-clip-draft";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";
import { type PetGalleryItem, type PetSuite } from "../state/pet-preferences";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetSuiteActionGroupV2 } from "../suite/pet-action-group-v2";
import { createPetActionRouteId, derivePetActionRoutesFromLegacy, type PetActionRouteV1 } from "../suite/pet-action-routes";
import type { AssistantSpaceAdminClient } from "../assistant/assistant-space-client";
import type { PetSkillRegistryClient } from "../skills/pet-skill-registry-client";
import type { PetSkillRegistrySkill, PetSkillRegistrySnapshot, PetSkillSourceStatus } from "../skills/pet-skill-contract";
import type { ConsoleSmokeScenarioId } from "./console-smoke-scenarios";

/** 图库 smoke：被示例用户套组外观引用，用于展示「使用中」锁定态的用户资产。 */
const SMOKE_GALLERY_LOCKED_ASSET_ID = "user:smoke-gallery/phone-alt";

function createSmokeGalleryImageSrc(hue: number): string {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="18" fill="hsl(${hue} 68% 64%)"/><circle cx="34" cy="40" r="9" fill="rgba(255,255,255,0.85)"/><circle cx="62" cy="40" r="9" fill="rgba(255,255,255,0.85)"/><path d="M30 62q18 14 36 0" stroke="rgba(255,255,255,0.9)" stroke-width="5" fill="none" stroke-linecap="round"/></svg>`;
	// 偏好清洗只接受 base64 data URL；SVG 内容为纯 ASCII，可直接 btoa。
	return `data:image/svg+xml;base64,${btoa(svg)}`;
}

const SMOKE_SUITE_PREVIEW_SHAPES = [
	{ width: 150, height: 200, x: 21, y: 92, subjectWidth: 108, subjectHeight: 95, hue: 28 },
	{ width: 150, height: 200, x: 46, y: 17, subjectWidth: 58, subjectHeight: 178, hue: 145 },
	null, // No preview.
	{ width: 150, height: 200, x: 7, y: 112, subjectWidth: 136, subjectHeight: 59, hue: 208 },
	{ width: 338, height: 130, x: 221, y: 10, subjectWidth: 108, subjectHeight: 95, hue: 28 },
] as const;

function createSmokeSuitePreview(shape: NonNullable<(typeof SMOKE_SUITE_PREVIEW_SHAPES)[number]>): string {
	const { width, height, x, y, subjectWidth, subjectHeight, hue } = shape;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><ellipse cx="${x + subjectWidth / 2}" cy="${y + subjectHeight / 2}" rx="${subjectWidth / 2}" ry="${subjectHeight / 2}" fill="hsl(${hue} 56% 66%)"/></svg>`;
	return `data:image/svg+xml;base64,${btoa(svg)}`;
}

function createSmokeGalleryUserItems(suiteId: string): PetGalleryItem[] {
	const candidates: {
		id: string;
		name: string;
		originalImageName: string;
		assetId?: string;
	}[] = [
		{ id: "smoke-gallery-nap", name: "打个盹", originalImageName: "nap.svg" },
		{ id: "smoke-gallery-bird", name: "看鸟", originalImageName: "bird.svg" },
		{ id: "smoke-gallery-desk", name: "整理桌面", originalImageName: "desk.svg" },
		{ id: "smoke-gallery-haircut", name: "新发型", originalImageName: "haircut.svg" },
		{ id: "smoke-gallery-snack", name: "吃点心", originalImageName: "snack.svg" },
		{ id: "smoke-gallery-music", name: "听歌", originalImageName: "music.svg" },
		{ id: "smoke-gallery-rain", name: "听雨", originalImageName: "rain.svg" },
		{ id: "smoke-gallery-ball", name: "追球", originalImageName: "ball.svg" },
		{
			id: "smoke-gallery-phone-alt",
			name: "玩手机候选",
			originalImageName: "phone-alt.svg",
			assetId: SMOKE_GALLERY_LOCKED_ASSET_ID,
		},
	];
	return candidates.map((candidate, index) => ({
		id: candidate.id,
		...(candidate.assetId ? { assetId: candidate.assetId } : {}),
		name: candidate.name,
		originalImageName: candidate.originalImageName,
		userImageName: "",
		src: createSmokeGalleryImageSrc(28 + index * 32),
		suiteId,
	}));
}

/** 图库 smoke：示例用户套组补充用户资产，其中一项被外观引用（锁定态）。 */
function seedSmokeGalleryAssets(suite: PetSuite): void {
	suite.galleryItems = [
		...suite.galleryItems,
		...createSmokeGalleryUserItems(suite.id),
	];
	// 用显式外观引用建立「使用中」锁定态。
	suite.appearanceRefs = {
		...suite.appearanceRefs,
		"free-activity": { type: "user", assetId: SMOKE_GALLERY_LOCKED_ASSET_ID },
	};
}

/** 图库分页 smoke：补足到三页用户资产（24/24/10），承接分页控件与页码跳转的视觉验收。 */
function seedSmokeGalleryPagedAssets(suite: PetSuite): void {
	const extraItems: PetGalleryItem[] = Array.from({ length: 49 }, (_, index) => {
		const order = index + 10;
		return {
			id: `smoke-gallery-page-${order}`,
			name: `分页样本 ${order}`,
			originalImageName: `page-${order}.svg`,
			userImageName: "",
			// 小数 hue 避开基础样本的整数色相：内联图按内容指纹去重，同色会被合并。
			src: createSmokeGalleryImageSrc(((order * 47) % 360) + 0.5),
			suiteId: suite.id,
		};
	});
	suite.galleryItems = [...suite.galleryItems, ...extraItems];
}

/** Browser QA fixture only: canonical groups stay isolated in this smoke suite. */
function createSmokeActionTemplateSuite(template: PetSuite): PetSuite {
	const suite = structuredClone(template);
	suite.id = "smoke-action-template-suite";
	suite.name = "动作模板素材浏览验收桌宠";
	suite.provenance = { type: "user" };
	const templateId = "user/smoke-material-browser";
	suite.actionTemplates = [...(suite.actionTemplates ?? []), {
		schemaVersion: 1,
		id: templateId,
		display: { label: "轻轻弹起再落下——跨状态组与长名称素材浏览验收模板", description: "同一模板在自由活动、点击反馈与工作场景中使用。" },
		baseSlot: "free-activity",
		motion: { effectPresets: ["scale-pulse"], playbackType: "once", motionCycleMs: 1200 },
	}];
	const group = (
		id: string,
		name: string,
		stateGroupId: PetSuiteActionGroupV2["behavior"]["stateGroupId"],
		slotRef: PetSuiteActionGroupV2["visual"]["slotRef"],
		materials: PetSuiteActionGroupV2["visual"]["materialPool"]["materials"],
		selectedAppliedActionId = templateId,
	): PetSuiteActionGroupV2 => ({
		id, source: "user", lifecycle: { state: "active" }, display: { name },
		behavior: {
			stateGroupId, trigger: { triggerRef: null }, motion: { selectedAppliedActionId },
			duration: { type: "fixed", durationMs: stateGroupId === "user-feedback" ? 2400 : 5000 },
			returnTarget: { type: stateGroupId === "user-feedback" ? "previous" : "idle" },
		},
		visual: { slotRef, materialPool: { coverMaterialId: materials[0]?.id, materials } },
	});
	const material = (id: string, assetId: string, label: string, enabled = true) => ({
		id, assetRef: { type: "system" as const, assetId }, enabled, label,
	});
	const baseline = suite.actionGroupsV2?.groups.find((entry) => entry.id === "idle");
	suite.actionGroupsV2 = { version: 2, groups: [
		...(baseline ? [baseline] : []),
		group("smoke-phone", "午后拿起手机查看新消息并轻轻点头——长动作组名称验收", "free-activity", "free-activity", [
			material("phone-primary", "default-pet/rest-phone", "手机正面——当前启用素材"),
			material("phone-disabled", "bundled/xiaoz-rest-phone-2", "手机侧面与认真阅读的表情——已停用但仍可独立预览的长素材名称", false),
			material("phone-same-url", "default-pet/rest-phone", "手机正面副本——同一图片的另一素材条目"),
			material("phone-unresolved", "smoke/missing-material", "无法解析的素材，不进入选择器"),
		]),
		group("smoke-feedback", "摸头后的短暂回应", "user-feedback", "feedback-head-pat", [
			material("feedback-primary", "default-pet/feedback-head-pat", "摸头回应"),
		]),
		group("smoke-disabled-only", "仅保留停用素材的工作场景", "working", "working", [
			material("working-disabled", "default-pet/working", "工作素材——已停用，仅供预览", false),
		]),
		group("smoke-empty", "没有素材的动作组，不进入列表", "free-activity", "free-activity", []),
		group("smoke-unresolved", "只有无法解析素材的动作组，不进入列表", "expression", "expression-happy", [
			material("missing-only", "smoke/missing-only", "无法解析的停用素材", false),
		]),
		group("smoke-sway", "开心摇摆", "expression", "expression-happy", [
			material("sway-primary", "default-pet/expression-happy", "开心表情"),
		], "happy-sway"),
	] };
	return suite;
}

type BlueprintPoolScenario = Extract<ConsoleSmokeScenarioId, `blueprint-pool-${string}`>;

function isBlueprintPoolScenario(scenario: ConsoleSmokeScenarioId | undefined): scenario is BlueprintPoolScenario {
	return scenario?.startsWith("blueprint-pool-") ?? false;
}

/** Recreates the legacy package's route and material cardinalities with public bundled images. */
function createSmokeBlueprintPoolSuite(template: PetSuite, scenario: BlueprintPoolScenario): PetSuite {
	const idle = template.actionGroupsV2?.groups.find((group) => group.id === "idle");
	if (!idle) throw new Error("smoke blueprint pool fixture missing idle group");
	const images = BUNDLED_SYSTEM_GALLERY_ITEMS.filter((item) => item.id.startsWith("bundled-xiaoz-rest-") || item.id.startsWith("bundled-xiaoz-expression-"));
	const materialCount = scenario === "blueprint-pool-empty" ? 0 : scenario === "blueprint-pool-small" ? 2 : 19;
	const materials = images.slice(0, materialCount).map((item, index) => ({
		id: `material-${index + 1}`,
		assetRef: { type: "system" as const, assetId: resolveBundledSystemGalleryItemAssetId(item).slice("system:".length) },
		label: item.title,
		enabled: true,
	}));
	const pools = scenario === "blueprint-pool-materials" ? [materials] : materials.map((material) => [material]);
	const groups = pools.map<PetSuiteActionGroupV2>((pool, index) => ({
		id: `smoke-expression-${index + 1}`,
		source: "imported",
		lifecycle: { state: "active" },
		display: { name: scenario === "blueprint-pool-materials" ? "表情合集" : `表情 ${index + 1}` },
		behavior: {
			stateGroupId: "free-activity",
			trigger: { triggerRef: null },
			motion: { selectedAppliedActionId: null },
			duration: { type: "fixed", durationMs: 5000 },
			returnTarget: { type: "idle" },
		},
		visual: { slotRef: "free-activity", materialPool: { coverMaterialId: pool[0]?.id, materials: pool } },
	}));
	const routes: PetActionRouteV1[] = [{
		id: createPetActionRouteId("scheduler.free-activity"),
		trigger: { token: "scheduler.free-activity" },
		selection: { type: "pool", actionGroupIds: groups.map((group) => group.id), policy: "shuffle-bag", avoidImmediateRepeat: true },
		completion: { type: "return", target: "idle" },
	}];
	if (scenario === "blueprint-pool-large") {
		routes.push({
			id: createPetActionRouteId("pet-click.head"),
			trigger: { token: "pet-click.head" },
			selection: { type: "single", actionGroupId: groups[0].id },
			completion: { type: "return", target: "idle" },
		});
	}
	return {
		id: `smoke-${scenario}`,
		name: "自由活动池样本",
		provenance: { type: "imported" },
		appearanceSources: {},
		appearanceRefs: { idle: template.appearanceRefs.idle },
		actionEditorActionGroupSettings: {},
		createdActionGroups: [],
		galleryItems: [],
		actionGroupsV2: { version: 2, groups: [idle, ...groups] },
		actionRoutes: { version: 1, routes },
	};
}

function createConsoleSmokeStorage(): Storage {
	const map = new Map<string, string>();
	return {
		get length() { return map.size; },
		clear() { map.clear(); },
		getItem(key) { return map.get(key) ?? null; },
		key(index) { return Array.from(map.keys())[index] ?? null; },
		removeItem(key) { map.delete(key); },
		setItem(key, value) { map.set(key, value); },
	};
}

async function seedPreferences(storage: Storage, scenario: ConsoleSmokeScenarioId | undefined, dark: boolean): Promise<void> {
	const preferences = createDefaultPetPreferences();
	preferences.themePreference = dark ? "dark" : "light";
	const template = preferences.suiteLibrary.suites[0];
	const names = [
		"午后小Z",
		"陪你整理桌面与记录灵感的小Z——用于检查长名称换行和当前状态的位置",
		"尚未添加预览",
		"夜间陪伴",
		"阅读搭子",
		"周末散步",
	];
	const suites: PetSuite[] = names.map((name, index) => ({
		...structuredClone(template),
		id: `smoke-suite-${index + 1}`,
		name,
		provenance: { type: "user" },
		...(index === 2 ? {
			appearanceSources: {}, appearanceRefs: {}, galleryItems: [],
			actionGroups: [], actionGroupsV2: undefined, createdActionGroups: [],
			actionEditorActionGroupSettings: {}, actionGroupMaterialPools: [],
		} : {}),
		// 角色知识 Skill 展示样本（ZP-2026-0074）
		...(index === 3 ? {
			knowledgeSkill: {
				schemaVersion: 1,
				kind: "lore",
				text: "# 星穹列车\n\n流萤在星穹列车上担任见习队员，随身带着一台老式摄像机。\n\n# 匹诺康尼\n\n她在梦境酒店里学会了骑旋转木马。",
				source: "作者手记",
				spoilerPolicy: "safe",
			},
		} : {}),
	}));
	if (scenario === "suite-list") {
		SMOKE_SUITE_PREVIEW_SHAPES.forEach((shape, index) => {
			if (!shape) return;
			delete suites[index].appearanceRefs.idle;
			suites[index].appearanceSources.idle = createSmokeSuitePreview(shape);
		});
		preferences.suiteLibrary.suites.push(...suites);
	}
	if (scenario === "space-management") {
		for (const [id, name] of [["smoke-suite-space", "夜间陪伴"], ["smoke-suite-absent", "周末散步"]] as const) {
			preferences.suiteLibrary.suites.push({
				...structuredClone(template),
				id,
				name,
				provenance: { type: "user" },
			});
		}
	}
	// 内置桌宠由应用投影，可编辑的图库和蓝图样例只挂在用户套组上。
	const example = suites[0];
	if (scenario === "gallery-clips") {
		// A portable user suite can reuse a clip on two actions and disable only one binding.
		const phone = clipMaterials(example).find(entry => entry.actionGroupId === "rest-phone")!;
		const shared = selectMaterialClip(example, phone, { id: "butterfly", clip: example.clips!.butterfly });
		const suite = setMaterialClipEnabled(shared, phone, false);
		suite.galleryItems = [{
			id: "smoke-portrait", suiteId: suite.id, name: "待机代表图", userImageName: "", originalImageName: "idle.webp",
			assetRef: phone.material.assetRef, src: BUILT_IN_ASSET_REGISTRY[phone.material.assetRef.assetId].src,
		}];
		preferences.suiteLibrary.suites.push(suite);
		preferences.suiteLibrary.activeSuiteId = suite.id;
	}
	if (scenario === undefined || scenario === "gallery-assets" || scenario === "gallery-pages" || scenario === "blueprint-notices") {
		preferences.suiteLibrary.suites.push(example);
		preferences.suiteLibrary.activeSuiteId = example.id;
		seedSmokeGalleryAssets(example);
		if (scenario === "gallery-pages") seedSmokeGalleryPagedAssets(example);
	}
	if (scenario === "action-templates") {
		const actionTemplateSuite = createSmokeActionTemplateSuite(template);
		preferences.suiteLibrary.suites.push(actionTemplateSuite);
		preferences.suiteLibrary.activeSuiteId = actionTemplateSuite.id;
	}
	if (scenario === "blueprint-notices") {
		const routes = example.actionRoutes ?? derivePetActionRoutesFromLegacy(example);
		example.actionRoutes = {
			...routes,
			routes: routes.routes.filter(({ trigger }) => trigger.token !== "ai.expression.shy" && trigger.token !== "ai.presence.thinking"),
		};
		const feedbackGroup = example.actionGroupsV2?.groups.find((group) => group.behavior.stateGroupId === "user-feedback");
		if (!feedbackGroup) throw new Error("smoke blueprint fixture missing user-feedback group");
		for (const material of feedbackGroup.visual.materialPool.materials) material.enabled = false;
		// ZP-2026-0229：两个说话候选跨状态组，蓝图 inspector 可核对候选顺序、频率与说话线路。
		example.speechPose = { version: 1, actionGroupIds: [feedbackGroup.id, "feedback-shy"], frequency: "reply" };
	}
	if (isBlueprintPoolScenario(scenario)) {
		const blueprintSuite = createSmokeBlueprintPoolSuite(template, scenario);
		preferences.suiteLibrary.suites.push(blueprintSuite);
		preferences.suiteLibrary.activeSuiteId = blueprintSuite.id;
	}

	// ZP-2026-0070：legacy localStorage 不再自动采集，smoke 种子直接写 sandbox canonical。
	const repository = createBrowserSandboxPreferencesRepository({ storage, eventTarget: null });
	const initialization = await repository.initializeDefault();
	if (initialization.status !== "ready") {
		throw new Error(`smoke seed initialization failed: ${initialization.status}`);
	}
	const outcome = await repository.commit({
		expectedRevision: 0,
		operationId: "console-smoke:seed-suite-list",
		mutation: { kind: "app-field", fingerprint: "console-smoke-seed" },
		nextPreferences: preferences,
	});
	if (outcome.status !== "committed") {
		throw new Error(`smoke seed commit failed: ${outcome.status}`);
	}
}

/** 空间管理 smoke：只服务布局与状态检查，不连接任何真实本机空间。 */
function createSmokeSpaceAdminClient(): AssistantSpaceAdminClient {
	// 专属工作区用 12 位短 ID；共享工作区固定为 `shared`，所有桌宠共用、只占一条（ZP-2026-0181）。
	const spaceId = (seed: string): string => seed.repeat(12).slice(0, 12);
	const shared = "shared";
	const attached = spaceId("a");
	const preserved = spaceId("b");
	const unconfirmed = spaceId("c");
	const unsafe = spaceId("d");
	const at = Date.UTC(2026, 9, 31, 12, 30);
	const location = (id: string): string =>
		id === shared ? "/Users/smoke/.zpet/workspace" : `/Users/smoke/.zpet/workspace-${id}`;
	return {
		listSpaces: async () => ({
			canonical: "ready",
			revision: 7,
			truncated: false,
			unreadableCount: 1,
			spaces: [
				{ spaceId: shared, binding: "shared", shortId: shared, suiteId: null, name: null, suites: [{ suiteId: "smoke-suite-space", name: "陪伴与创作专用套组——用于检查名称在窄窗口中的省略与菜单" }], ownership: "shared", reason: null, workspacePath: location(shared), lastActivityAt: at, activityCoverage: "exact", registeredAt: null, viewable: true },
				{ spaceId: attached, binding: "dedicated", suites: [], shortId: attached.slice(0, 8), suiteId: "default-suite", name: "猫娘小Z", ownership: "attached", reason: null, workspacePath: location(attached), lastActivityAt: at, activityCoverage: "exact", registeredAt: null, viewable: true },
				{ spaceId: preserved, binding: "dedicated", suites: [], shortId: preserved.slice(0, 8), suiteId: "suite-gone", name: "陪伴与创作专用套组——用于检查名称在窄窗口中的省略与菜单", ownership: "preserved", reason: null, workspacePath: location(preserved), lastActivityAt: at - 86_400_000, activityCoverage: "partial", registeredAt: at - 7 * 86_400_000, viewable: true },
				{ spaceId: unconfirmed, binding: "dedicated", suites: [], shortId: unconfirmed.slice(0, 8), suiteId: null, name: null, ownership: "unconfirmed", reason: "metadata-corrupt", workspacePath: location(unconfirmed), lastActivityAt: null, activityCoverage: "unknown", registeredAt: null, viewable: true },
				{ spaceId: unsafe, binding: "dedicated", suites: [], shortId: unsafe.slice(0, 8), suiteId: null, name: null, ownership: "unconfirmed", reason: "unsafe-space", workspacePath: null, lastActivityAt: null, activityCoverage: "unknown", registeredAt: null, viewable: false },
			],
		}),
		probeSuiteSpace: async (suiteId) => suiteId === "smoke-suite-space"
			? { status: "exists", binding: "shared", spaceId: shared, location: location(shared) }
			: { status: "absent", binding: "dedicated", spaceId: spaceId("0"), location: null },
		spaceSnapshot: async () => { throw new Error("fixture-read-only"); },
		openSpaceFolder: async () => { throw new Error("desktop-required"); },
		openSpaceResult: async () => { throw new Error("desktop-required"); },
		revealSpaceResult: async () => { throw new Error("desktop-required"); },
	};
}

/**
 * 助理 Skill smoke：39 个 Skill（内置 2 + 导入 1 含诊断失败 + 全局 36），
 * 页头计数与列表行布局对应真实桌面形态；开关切换会实时改变来源与计数。
 */
function createSmokeSkillRegistryClient(): PetSkillRegistryClient {
	let externalDiscovery = true;

	const builtinSkills: PetSkillRegistrySkill[] = [
		{
			descriptor: {
				skillId: "builtin/zpet-character-production",
				name: "zpet-character-production",
				description: "Design, make and maintain a desktop pet.",
				sourceKind: "builtin",
				sourceLabel: "builtin",
				directoryPath: "/app/skills/zpet-character-production",
				fingerprint: "a".repeat(64),
				entryBytes: 100,
				updatedAt: 1,
				hasScripts: true,
				unknownFrontmatter: {
					"x-zpet-display-name-zh-CN": "制作桌宠",
					"x-zpet-display-description-zh-CN": "按需整理角色、设计交互，或按选定画风生成、质检并安装桌宠。",
				},
			},
			diagnostic: "ready",
		},
		{
			descriptor: {
				skillId: "builtin/zpet-guide",
				name: "zpet-guide",
				description: "Route z-pet operations and references.",
				sourceKind: "builtin",
				sourceLabel: "builtin",
				directoryPath: "/app/skills/zpet-guide",
				fingerprint: "b".repeat(64),
				entryBytes: 120,
				updatedAt: 1,
				hasScripts: false,
				unknownFrontmatter: {
					"x-zpet-display-name-zh-CN": "z-pet 使用指南",
					"x-zpet-display-description-zh-CN": "解释 z-pet 的常用操作、Skill 可见性、数据边界，并按需查找旧会话。",
				},
			},
			diagnostic: "ready",
		},
	];

	const importSkills: PetSkillRegistrySkill[] = [
		{
			descriptor: {
				skillId: "import/example-image-gen",
				name: "example-image-gen",
				description: "Generate sample images from text prompts.",
				sourceKind: "import",
				sourceLabel: "import",
				directoryPath: "/app/skills/imported/example-image-gen",
				fingerprint: "c".repeat(64),
				entryBytes: 200,
				updatedAt: 2,
				hasScripts: true,
				unknownFrontmatter: {
					"x-zpet-display-name-zh-CN": "示例生图",
					"x-zpet-display-description-zh-CN": "按提示词批量生成图片，输出到当前桌宠空间。描述较长时用于检查列表两行截断与省略展示效果。",
				},
			},
			diagnostic: "missing-dependency",
		},
	];

	const GLOBAL_SKILL_NAMES: readonly { name: string; zh?: string; description: string }[] = [
		{ name: "web-page-capture", zh: "网页采集", description: "打开网页、截图并提取页面数据。" },
		{ name: "illustration-board", zh: "插画画布", description: "整理草稿并按批次导出插画。" },
		{ name: "storage-inventory", zh: "存储清点", description: "汇总目录占用与文件类型。" },
		{ name: "http-response-check", description: "Check HTTP response times and status codes." },
		{ name: "device-inventory", zh: "设备清单", description: "按设备类型整理资产记录。" },
		{ name: "mail-draft", zh: "邮件草稿", description: "根据要点起草邮件并保存文本。" },
		{ name: "service-health", zh: "服务巡检", description: "汇总服务状态和最近的异常。" },
		{ name: "project-index", zh: "项目索引", description: "按主题维护工程文档和参考链接。" },
		{ name: "reference-archive", zh: "资料归档", description: "检索、下载与归档公开资料。" },
		{ name: "time-zone-planner", zh: "时区排期", description: "按参与者时区整理会议时段。" },
		{ name: "image-batch-resize", description: "Resize a batch of images for web publishing." },
		{ name: "deployment-notes", description: "Collect changes and verification notes for a deployment." },
		{ name: "asset-inventory", zh: "素材清单", description: "核对素材目录与授权编号。" },
		{ name: "note-library-sync", zh: "笔记同步", description: "同步并整理 Markdown 笔记库。" },
		{ name: "archive-browser", zh: "归档浏览", description: "浏览归档目录并按名称查找文件。" },
		{ name: "annotation-review", zh: "标注复核", description: "汇总标注差异与待复核条目。" },
		{ name: "video-transcribe", description: "Transcribe long videos into timestamped notes." },
		{ name: "wallpaper-weekly", zh: "每周壁纸", description: "按周收集与替换桌面壁纸。" },
		{ name: "podcast-digest", description: "Digest new podcast episodes into short briefs." },
		{ name: "rss-daily", zh: "RSS 日报", description: "汇总订阅源更新为每日简报。" },
		{ name: "photo-dedupe", description: "Find and merge duplicate photos across libraries." },
		{ name: "invoice-filing", zh: "发票归档", description: "按月归档电子发票并生成清单。" },
		{ name: "font-backup", description: "Back up licensed font files with their receipts." },
		{ name: "docker-lab", description: "Spin up throwaway containers for quick experiments." },
		{ name: "home-assistant-bridge", zh: "家居桥接", description: "查询与控制家庭自动化设备。" },
		{ name: "reading-notes", zh: "读书笔记", description: "整理划线与想法为结构化笔记。" },
		{ name: "git-morning-report", zh: "仓库晨报", description: "汇总多个仓库前一天的提交与待办。" },
		{ name: "desktop-tidy", zh: "桌面整理", description: "按规则归置桌面与下载目录文件。" },
		{ name: "screenshot-rename", description: "Rename screenshots by content and date." },
		{ name: "music-library-tag", description: "Fix tags across the local music library." },
		{ name: "backup-verify", zh: "备份抽检", description: "定期抽检备份可读性并记录结果。" },
		{ name: "wifi-diagnostics", description: "Diagnose home network latency and drops." },
		{ name: "clipboard-history", zh: "剪贴板历史", description: "检索近期剪贴板文本片段。" },
		{ name: "meeting-notes-polish", zh: "会议纪要润色", description: "把速记整理为可发送的会议纪要。" },
		{ name: "code-review-weekly", description: "Collect weekly diffs worth a second look." },
		{ name: "a-very-long-skill-name-for-checking-row-truncation", zh: "超长名称截断检查", description: "名称与描述都很长时，列表应保持单行省略而不撑开行高。" },
	];

	const globalSkills: PetSkillRegistrySkill[] = GLOBAL_SKILL_NAMES.map((entry, index) => {
		const ecosystem = index % 2 === 0 ? "agents" : "codex";
		const unknownFrontmatter: Readonly<Record<string, string>> = entry.zh
			? { "x-zpet-display-name-zh-CN": entry.zh, "x-zpet-display-description-zh-CN": entry.description }
			: {};
		return {
			descriptor: {
				skillId: `global:${ecosystem}/${entry.name}`,
				name: entry.name,
				description: entry.description,
				sourceKind: "global" as const,
				sourceLabel: ecosystem,
				directoryPath: `/Users/smoke/.${ecosystem}/skills/${entry.name}`,
				fingerprint: (index + 1).toString(16).padStart(2, "0").repeat(32),
				entryBytes: 100 + index,
				updatedAt: 3 + index,
				hasScripts: false,
				unknownFrontmatter,
			},
			diagnostic: "ready" as const,
		};
	});

	const snapshot = (): PetSkillRegistrySnapshot => {
		const sources: PetSkillSourceStatus[] = [
			{ sourceId: "builtin", label: "builtin", kind: "builtin", path: "", enabled: true, state: "ready" },
			{ sourceId: "import", label: "import", kind: "import", path: "/app/skills/imported", enabled: true, state: "ready" },
			{ sourceId: "global:agents", label: "agents", kind: "global", path: "/Users/smoke/.agents/skills", enabled: externalDiscovery, state: externalDiscovery ? "ready" : "disabled" },
			{ sourceId: "global:codex", label: "codex", kind: "global", path: "/Users/smoke/.codex/skills", enabled: externalDiscovery, state: externalDiscovery ? "ready" : "disabled" },
		];
		return {
			format: "z-pet-skills-registry",
			version: 1,
			policy: { externalDiscovery },
			sources,
			skills: [...builtinSkills, ...importSkills, ...(externalDiscovery ? globalSkills : [])],
			imports: [
				{ skillId: "import/example-image-gen", name: "example-image-gen", originPath: "/Users/smoke/.agents/skills/example-image-gen", mode: "copy", importedAt: 5 },
			],
			scannedAt: 5,
		};
	};

	return {
		registrySnapshot: async () => snapshot(),
		refresh: async () => snapshot(),
		setExternalDiscovery: async (enabled) => {
			externalDiscovery = enabled;
			return { externalDiscovery };
		},
		chatSnapshot: async () => undefined,
	};
}

export async function createConsoleSmokeFixtures(scenario?: ConsoleSmokeScenarioId, dark = false) {
	const storage = createConsoleSmokeStorage();
	// 套组、图库、动作模板和蓝图场景、dark 主题，以及无 scenario 的默认
	// smoke 视图都走种子数据；?view=console-smoke&section=gallery 依赖这条路径拿到用户图库条目。
	if (scenario === undefined || scenario === "suite-list" || scenario === "space-management" || scenario.startsWith("gallery-") || scenario === "action-templates" || scenario.startsWith("blueprint-") || scenario === "assistant-skills" || dark) {
		await seedPreferences(storage, scenario, dark);
	}
	const aiCredentialStore = createMemoryAiCredentialStore();
	const focusedAiScenario = ["ai-empty", "ai-single", "ai-accounts", "ai-disabled", "ai-zero-service"].includes(scenario ?? "");
	const aiSettingsStore = createMemoryAiSettingsStore(focusedAiScenario ? undefined : {
		providerId: "openai-compatible",
		servicePresetId: "ollama",
		serviceName: "Local endpoint",
		modelId: "local-model",
		modelIds: ["local-model", "local-fast"],
		baseURL: "http://localhost:11434/v1",
	});
	if (focusedAiScenario && scenario !== "ai-empty") {
		const exampleModelId = scenario === "ai-single" ? "deepseek-flash" : "deepseek-chat";
		const exampleModelName = scenario === "ai-single" ? "DeepSeek Flash" : "DeepSeek Chat";
		const saved = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible", servicePresetId: "deepseek", serviceName: "DeepSeek · 个人账号",
			modelId: exampleModelId, apiFormat: "openai-chat-completions", baseURL: "https://api.deepseek.com",
			models: scenario === "ai-zero-service" ? [] : [
				{ id: exampleModelId, displayName: exampleModelName, enabled: scenario !== "ai-disabled", added: true, source: "recommended" },
				...(scenario === "ai-disabled" ? [
					{ id: "deepseek-reasoner", enabled: true, added: true, source: "manual" },
					{ id: "catalog-only", enabled: false, added: false, source: "remote" },
				] : []),
			],
		});
		aiCredentialStore.setCredential(saved.credentialRef, "ui-fixture-personal-placeholder");
		if (scenario === "ai-accounts") {
			const second = aiSettingsStore.saveConfiguration({ ...saved, id: "smoke-work-account", credentialRef: "ai-connection:smoke-work-account", serviceName: "DeepSeek · 工作账号" });
			aiCredentialStore.setCredential(second.credentialRef, "ui-fixture-work-placeholder");
		}
		if (scenario === "ai-disabled") aiSettingsStore.recordConnectionTest(saved.id, { modelId: "deepseek-reasoner", testedAt: "2026-10-18T12:00:00Z", ok: false, errorKind: "model-unavailable" }, saved.testRevision);
	}
	if (scenario?.startsWith("ai-") && !focusedAiScenario) {
		const longName = "陪伴与创作专用连接——用于检查名称、模型和行内操作在紧凑窗口中的排布";
		const models = Array.from({ length: scenario === "ai-overview" ? 5 : 14 }, (_, index) => ({
			id: index === 0 ? "companion-model-with-a-long-name-for-layout-checking" : `companion-model-${index + 1}`,
			enabled: index < (scenario === "ai-overview" ? 3 : 10),
			source: "manual",
		}));
		// The isolated browser fixture exercises the same controls as desktop settings.
		const reasoningProfiles: Record<number, AiConnectionModel["reasoningProfile"]> = {};
		if (scenario === "ai-overview") {
			const route = {
				source: "manual", capability: "supported", apiFormat: "openai-responses",
				servicePresetId: "openai", endpointProfile: "openai-api", baseURL: "https://api.openai.com/v1",
			} as const;
			reasoningProfiles[1] = { ...route, modelId: models[1].id, control: "effort",
				thinkingLevelMap: { low: "low", medium: "medium", high: "high" },
				requestMapping: { intensity: { path: "reasoning.effort", values: { light: "low", medium: "medium", high: "high" } } },
			};
			reasoningProfiles[2] = { ...route, modelId: models[2].id, control: "token-budget",
				tokenBudget: { min: 1024, max: 8192, step: 1024 },
				requestMapping: { budget: { path: "reasoning.budget_tokens" } },
			};
		}
		const configured = aiSettingsStore.saveConfiguration({
			providerId: "openai", ...(scenario === "ai-overview" ? { servicePresetId: "openai" } : {}), serviceName: longName,
			baseURL: "https://configured.example.invalid/v1",
			modelId: models[0].id, models: models.map((model, index) => ({ ...model, reasoningProfile: reasoningProfiles[index] })),
		});
		aiCredentialStore.setCredential(configured.credentialRef, "ui-fixture-placeholder");
		if (scenario !== "ai-overview") aiSettingsStore.saveConfiguration({
			providerId: "openai", serviceName: "待配置的备用连接",
			baseURL: "https://missing.example.invalid/v1", modelId: "backup-model",
		});
		if (scenario === "ai-overview") aiSettingsStore.recordConnectionTest(configured.id, {
			modelId: models[1].id, testedAt: "2026-10-10T12:00:00Z", ok: true,
		}, configured.testRevision);
		aiSettingsStore.setLastUsedModel({ configurationId: configured.id, modelId: configured.modelId });
	}

	// Use the real save/test/discovery flows with local results, never a provider.
	const aiConnectionTester: PetConsoleAiConnectionTester = async (input) => {
		const required = getAiCredentialPolicyForSettings(input) === "required";
		const configured = !!input.credentialRef
			&& aiCredentialStore.getCredentialStatus(input.credentialRef).status === "configured";
		return {
			ok: !required || configured,
			providerId: input.providerId, modelId: input.modelId, baseURL: input.baseURL,
			apiFormat: getAiConnectionApiFormat(input.providerId, input.modelId, input.apiFormat),
			endpointKind: getAiConnectionEndpointKind(input.providerId, input.modelId, input.apiFormat),
			credentialSource: required ? configured ? "stored" : "missing" : "not-required",
			...(!required || configured ? { statusCode: 200 } : { errorKind: "missing-credential" as const }),
		};
	};
	const aiModelDiscoverer: PetConsoleAiModelDiscoverer = async (input) => ({
		ok: true, providerId: input.providerId,
		apiFormat: getAiConnectionApiFormat(input.providerId, input.modelId, input.apiFormat),
		models: ["discovered-companion", "discovered-vision"].map((id) => ({ id, source: "remote" })),
	});
	return {
		...(scenario === "space-management"
			? { spaceAdminClient: createSmokeSpaceAdminClient() }
			: {}),
		...(scenario === "assistant-skills"
			? { skillRegistryClient: createSmokeSkillRegistryClient() }
			: {}),
		appearance: createDefaultPetAppearanceConfig({ ...DEFAULT_BUNDLED_PET_ASSET_SOURCES }),
		storage, aiCredentialStore, aiSettingsStore, aiConnectionTester, aiModelDiscoverer,
		aiFailureDiagnosticsProvider: async () => [],
		bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
		installedAssetRegistry: BUILT_IN_ASSET_REGISTRY,
		installedAssetStoreIndex: DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	};
}
