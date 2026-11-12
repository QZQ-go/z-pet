import type { HatchActionPlan } from "./hatch-action-plan";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { ImportedPetSuitePackageSummary } from "../suite/pet-suite-package-import";
import { validateHatchInteractionProfile } from "./hatch-interaction-contract";

export const HATCH_NEUTRAL_MINIMAL_PROFILE_ID = "neutral-minimal";
export const HATCH_ACTION_PLAN_PROFILE_ID = "role-action-plan";
export const HATCH_TASK_SNAPSHOT_FORMAT = "z-pet-hatch-task-snapshot";
export const HATCH_TASK_SNAPSHOT_VERSION = 1;

export const HATCH_NEUTRAL_MINIMAL_REQUIRED_APPEARANCE_SLOTS = ["idle"] as const satisfies readonly PetVisualSlot[];

export type HatchGenerationProfileId = typeof HATCH_NEUTRAL_MINIMAL_PROFILE_ID | typeof HATCH_ACTION_PLAN_PROFILE_ID | "single-image-suite";

export type HatchGenerationTaskStatus =
	| "queued"
	| "running"
	| "needs-review"
	| "failed"
	| "cancelled"
	| "completed";

export type HatchGenerationTaskStage =
	| "prepare"
	| "generate"
	| "background-removal"
	| "qa"
	| "package"
	| "import"
	| "cleanup";

export type HatchGenerationTaskFailureReason =
	| "invalid-request"
	| "provider-unavailable"
	| "credential-unavailable"
	| "generation-failed"
	| "qa-blocked"
	| "package-failed"
	| "import-failed"
	| "cleanup-failed"
	| "cancelled"
	| "unknown";

export type HatchGenerationCleanupStatus =
	| "not-started"
	| "running"
	| "completed"
	| "failed";

export type HatchGenerationTaskAction =
	| "cancel"
	| "retry"
	| "review"
	| "import"
	| "cleanup";

export type HatchGenerationRetryKind = "retry-slot" | "resume-submission" | "rerun-qa" | "repackage";
export type HatchGenerationTaskExecutionStage = "generate" | "bgremove" | "qa" | "package";

export interface HatchGenerationReferenceSummary {
	kind: "image";
	displayName: string;
	mime?: "image/png" | "image/jpeg" | "image/webp";
	size?: number;
	sha256?: string;
}

export interface HatchGenerationReferenceInput extends HatchGenerationReferenceSummary {
	sourcePath: string;
}

/** Bounded role-aware interaction decisions (ZP-2026-0083). */
export interface HatchGenerationInteractionProfile {
	relationship?: string;
	upperBodyClick?: string;
	lowerBodyClick?: string;
	freeActivity?: string[];
	forbiddenStates?: string[];
}

export interface HatchGenerationTaskRequest {
	profileId: HatchGenerationProfileId;
	petName: string;
	description?: string;
	style?: string;
	reference?: HatchGenerationReferenceSummary;
	interaction?: HatchGenerationInteractionProfile;
	actionPlan?: HatchActionPlan;
}

/** Native-only generation intent. Never copied into a public task snapshot. */
export interface HatchGenerationPlan {
	format: "z-pet-generation-plan";
	version: 1;
	packageVersion: string;
	provider: { id: string; model: string; endpoint: string; credentialRef: string };
	parameters: { quality: "auto" | "low" | "medium" | "high" | "xhigh" | "max"; dimensions: string; background: "transparent"; outputFormat: "png" };
	references: { role: "identity" | "style" | "pose" | "composition" | "detail"; sourcePath: string }[];
	outputs: { groupId: string; materialId: string; prompt: string }[];
	budget: { maxRequests: number; maxAttemptsPerOutput: number };
}

export interface HatchGenerationTaskCreateRequest
	extends Omit<HatchGenerationTaskRequest, "reference"> {
	actionPlan?: HatchActionPlan;
	generationPlan?: HatchGenerationPlan;
	reference?: HatchGenerationReferenceInput;
}

export interface HatchGenerationTaskProgress {
	stage: HatchGenerationTaskStage;
	completedSlots?: number;
	totalSlots?: number;
	providerPending?: number;
	providerCompleted?: number;
	providerTotal?: number;
	message?: string;
}

export interface HatchGenerationTaskFailure {
	stage: HatchGenerationTaskStage;
	reason: HatchGenerationTaskFailureReason;
	message: string;
	retryable: boolean;
	retryScope?: {
		kind: "task" | "slot";
		slotId?: string;
	};
}

export interface HatchGenerationRetryAction {
	id: string;
	kind: HatchGenerationRetryKind;
	slotId?: string;
}

export interface HatchGenerationTaskPackageResult {
	kind: "zpet-package";
	packageId: string;
	summary?: ImportedPetSuitePackageSummary;
	hasPreview: boolean;
}

export interface HatchGenerationTaskCleanup {
	status: HatchGenerationCleanupStatus;
	retention: "keep-review-artifacts" | "delete-transient-artifacts" | "keep-all-artifacts";
	failureReason?: string;
}

export interface HatchGenerationTaskSnapshot {
	taskId: string;
	status: HatchGenerationTaskStatus;
	request: HatchGenerationTaskRequest;
	progress?: HatchGenerationTaskProgress;
	failure?: HatchGenerationTaskFailure;
	retryActions: readonly HatchGenerationRetryAction[];
	packageResult?: HatchGenerationTaskPackageResult;
	cleanup: HatchGenerationTaskCleanup;
	updatedAt?: string;
}

export interface HatchGenerationTaskStatusSummary {
	status: HatchGenerationTaskStatus;
	stage: HatchGenerationTaskStage | null;
	title: string;
	detail: string;
	progressLabel: string | null;
	actions: readonly HatchGenerationTaskAction[];
	isTerminal: boolean;
}

export interface HatchGenerationTaskRunner {
	createTask(request: HatchGenerationTaskCreateRequest): Promise<HatchGenerationTaskSnapshot>;
	startPipeline?(taskId: string): Promise<HatchGenerationTaskRunnerResult>;
	executeTask(
		taskId: string,
		options: { stage: HatchGenerationTaskExecutionStage },
	): Promise<HatchGenerationTaskRunnerResult>;
	getTaskStatus(input: {
		runDir?: string;
		taskId?: string;
		packageOutput?: string;
	}): Promise<HatchGenerationTaskRunnerResult>;
	cancelTask(taskId: string): Promise<HatchGenerationTaskSnapshot>;
	retryTask(
		taskId: string,
		options?: { slotId?: string; retryKind?: HatchGenerationRetryKind },
	): Promise<HatchGenerationTaskSnapshot>;
	cleanupTask(input: {
		runDir?: string;
		taskId?: string;
		packageOutput?: string;
	}): Promise<HatchGenerationTaskRunnerResult>;
}

export type HatchGenerationTaskRunnerResult =
	| {
			status: "loaded";
			snapshot: HatchGenerationTaskSnapshot;
	  }
	| {
			status: "failed";
			reason: "native-command-failed" | HatchGenerationTaskSnapshotParseFailureReason;
	  };

export type HatchGenerationTaskSnapshotParseFailureReason =
	| "not-object"
	| "format-unsupported"
	| "version-unsupported"
	| "status-unsupported"
	| "profile-unsupported"
	| "interaction-unsupported";

export type HatchGenerationTaskSnapshotParseResult =
	| {
			status: "parsed";
			snapshot: HatchGenerationTaskSnapshot;
	  }
	| {
			status: "invalid";
			reason: HatchGenerationTaskSnapshotParseFailureReason;
	  };

const TASK_STATUS_TITLE: Record<HatchGenerationTaskStatus, string> = {
	queued: "等待生成",
	running: "生成中",
	"needs-review": "等待审阅",
	failed: "生成失败",
	cancelled: "已取消",
	completed: "已完成",
};

const TASK_STAGE_LABEL: Record<HatchGenerationTaskStage, string> = {
	prepare: "准备任务",
	generate: "生成素材",
	"background-removal": "背景移除",
	qa: "QA 检查",
	package: "打包 .zpet",
	import: "安装套组",
	cleanup: "清理临时文件",
};

const SENSITIVE_TEXT_PATTERNS: readonly RegExp[] = [
	/api[-_ ]?key/i,
	/authorization/i,
	/bearer\s+[A-Za-z0-9._-]+/i,
	/sk-[A-Za-z0-9_-]{8,}/i,
	/file:\/\//i,
	/blob:/i,
	/https?:\/\//i,
	/(^|[\s"'])\/Users\//,
	/(^|[\s"'])\/home\//,
	/(^|[\s"'])\/var\/folders\//,
	/[A-Za-z]:\\/,
];

const TOOL_FAILURE_CODE_MAP: Record<string, HatchGenerationTaskFailureReason> = {
	"missing-required-slot": "qa-blocked",
	"blocking-asset-failed": "qa-blocked",
	"qa-failed": "qa-blocked",
};

export function createDefaultHatchGenerationTaskRequest(
	input: {
		petName: string;
		description?: string;
		style?: string;
		reference?: HatchGenerationReferenceSummary | HatchGenerationReferenceInput;
		interaction?: HatchGenerationInteractionProfile;
		actionPlan?: HatchActionPlan;
		generationPlan?: HatchGenerationPlan;
	},
): HatchGenerationTaskCreateRequest {
	return {
		...createHatchGenerationTaskRequestSummary(input),
		...(input.actionPlan ? { actionPlan: input.actionPlan } : {}),
		...(input.generationPlan ? { generationPlan: input.generationPlan } : {}),
		reference: isReferenceInput(input.reference)
			? {
					...input.reference,
					displayName: normalizeHatchTaskText(input.reference.displayName),
				}
			: undefined,
	};
}

function isReferenceInput(
	reference: HatchGenerationReferenceSummary | HatchGenerationReferenceInput | undefined,
): reference is HatchGenerationReferenceInput {
	return (
		typeof reference === "object" &&
		reference !== null &&
		"sourcePath" in reference &&
		typeof reference.sourcePath === "string" &&
		reference.sourcePath.trim() !== ""
	);
}

function createHatchGenerationTaskRequestSummary(input: {
	petName: string;
	description?: string;
	style?: string;
	reference?: HatchGenerationReferenceSummary;
	interaction?: HatchGenerationInteractionProfile;
	actionPlan?: HatchActionPlan;
}): HatchGenerationTaskRequest {
	const interaction = input.interaction === undefined ? undefined : validateHatchInteractionProfile(input.interaction);
	if (input.interaction !== undefined && interaction === undefined) {
		throw new Error("Invalid hatch interaction profile");
	}
	return {
		profileId: input.actionPlan ? HATCH_ACTION_PLAN_PROFILE_ID : HATCH_NEUTRAL_MINIMAL_PROFILE_ID,
		petName: normalizeHatchTaskText(input.petName) || "未命名 Hatch 桌宠",
		description: normalizeOptionalHatchTaskText(input.description),
		style: normalizeOptionalHatchTaskText(input.style),
		reference: input.reference
			? {
					...input.reference,
					displayName: normalizeHatchTaskText(input.reference.displayName),
				}
			: undefined,
		interaction,
		actionPlan: input.actionPlan,
	};
}

export function parseHatchGenerationTaskSnapshot(
	value: unknown,
): HatchGenerationTaskSnapshotParseResult {
	if (!isRecord(value)) {
		return { status: "invalid", reason: "not-object" };
	}
	if (value.format !== HATCH_TASK_SNAPSHOT_FORMAT) {
		return { status: "invalid", reason: "format-unsupported" };
	}
	if (value.version !== HATCH_TASK_SNAPSHOT_VERSION) {
		return { status: "invalid", reason: "version-unsupported" };
	}
	if (!isHatchGenerationTaskStatus(value.status)) {
		return { status: "invalid", reason: "status-unsupported" };
	}
	if (![HATCH_NEUTRAL_MINIMAL_PROFILE_ID, HATCH_ACTION_PLAN_PROFILE_ID, "single-image-suite"].includes(value.profileId as string)) {
		return { status: "invalid", reason: "profile-unsupported" };
	}
	const interactionForValidation = isRecord(value.interaction) && value.interaction.origin === "hatch-profile"
		? Object.fromEntries(Object.entries(value.interaction).filter(([key]) => key !== "origin"))
		: value.interaction;
	const isInteractionReport = isRecord(value.interaction)
		&& (value.interaction.origin === "hatch-default" || value.interaction.origin === "hatch-profile")
		&& Object.keys(value.interaction).every((key) => ["origin", "appliedRoutes", "unapplied"].includes(key))
		&& Array.isArray(value.interaction.appliedRoutes) && Array.isArray(value.interaction.unapplied);
	if (value.interaction !== undefined && !isInteractionReport && validateHatchInteractionProfile(interactionForValidation) === undefined) {
		return { status: "invalid", reason: "interaction-unsupported" };
	}

	return {
		status: "parsed",
		snapshot: {
			taskId: readString(value.taskId) || "hatch-task",
			status: value.status,
			request: { ...createHatchGenerationTaskRequestSummary({
				petName: readString(value.petName) || "Hatch 桌宠",
				reference: parseToolReference(value.reference),
				interaction: parseToolInteraction(value.interaction),
			}), profileId: value.profileId as HatchGenerationProfileId },
			progress: parseToolTaskProgress(value.progress, value.phase),
			failure: parseToolTaskFailure(value.failure),
			retryActions: parseToolRetryActions(value.retryActions),
			packageResult: parseToolPackageResult(value.artifact),
			cleanup: parseToolCleanup(value.cleanup),
		},
	};
}

export function summarizeHatchGenerationTask(
	snapshot: HatchGenerationTaskSnapshot,
): HatchGenerationTaskStatusSummary {
	const stage = snapshot.progress?.stage ?? snapshot.failure?.stage ?? null;
	const title = TASK_STATUS_TITLE[snapshot.status];
	const progressLabel = createHatchGenerationProgressLabel(snapshot.progress);
	const detail = createHatchGenerationTaskDetail(snapshot, stage);

	return {
		status: snapshot.status,
		stage,
		title,
		detail,
		progressLabel,
		actions: resolveHatchGenerationTaskActions(snapshot),
		isTerminal: snapshot.status === "cancelled" || snapshot.status === "completed",
	};
}

export function resolveHatchGenerationTaskActions(
	snapshot: HatchGenerationTaskSnapshot,
): readonly HatchGenerationTaskAction[] {
	if (snapshot.cleanup.status === "running") {
		return [];
	}

	if (snapshot.status === "queued" || snapshot.status === "running") {
		return ["cancel"];
	}

	if (snapshot.status === "needs-review") {
		return [
			"review",
			...(snapshot.packageResult ? (["import"] as const) : []),
			"retry",
			"cleanup",
		];
	}

	if (snapshot.status === "failed") {
		return [
			...(snapshot.failure?.retryable || snapshot.retryActions.length > 0 ? (["retry"] as const) : []),
			"cleanup",
		];
	}

	if (snapshot.cleanup.status === "completed") {
		return [];
	}

	return ["cleanup"];
}

export function findHatchGenerationLowSensitivityViolations(
	snapshot: HatchGenerationTaskSnapshot,
): readonly string[] {
	const checks: Array<[string, string | undefined]> = [
		["taskId", snapshot.taskId],
		["request.petName", snapshot.request.petName],
		["request.description", snapshot.request.description],
		["request.style", snapshot.request.style],
		["request.reference.displayName", snapshot.request.reference?.displayName],
		["request.interaction.relationship", snapshot.request.interaction?.relationship],
		["progress.message", snapshot.progress?.message],
		["failure.message", snapshot.failure?.message],
		["packageResult.packageId", snapshot.packageResult?.packageId],
		["cleanup.failureReason", snapshot.cleanup.failureReason],
	];

	return checks
		.filter(([, value]) => value && containsSensitiveHatchTaskText(value))
		.map(([field]) => field);
}

function createHatchGenerationProgressLabel(
	progress: HatchGenerationTaskProgress | undefined,
): string | null {
	if (!progress) {
		return null;
	}

	if (
		progress.stage === "generate" &&
		typeof progress.providerCompleted === "number" &&
		typeof progress.providerTotal === "number" &&
		progress.providerTotal > 0
	) {
		return `${TASK_STAGE_LABEL[progress.stage]} provider ${clampProgressCount(progress.providerCompleted, progress.providerTotal)}/${progress.providerTotal}`;
	}

	if (
		typeof progress.completedSlots === "number" &&
		typeof progress.totalSlots === "number" &&
		progress.totalSlots > 0
	) {
		return `${TASK_STAGE_LABEL[progress.stage]} ${clampProgressCount(progress.completedSlots, progress.totalSlots)}/${progress.totalSlots}`;
	}

	return TASK_STAGE_LABEL[progress.stage];
}

function createHatchGenerationTaskDetail(
	snapshot: HatchGenerationTaskSnapshot,
	stage: HatchGenerationTaskStage | null,
): string {
	if (snapshot.status === "failed") {
		const failureMessage = snapshot.failure?.message.trim();
		return failureMessage || "生成任务失败，可查看失败原因后重试。";
	}

	if (snapshot.status === "needs-review") {
		const packageSummary = snapshot.packageResult?.summary;
		if (packageSummary) {
			return `已生成 ${packageSummary.suiteName}，包含 ${packageSummary.assetCount} 个素材、${packageSummary.galleryItemCount} 个图库项，确认后可安装为本地套组。`;
		}

		return "生成结果已准备好，确认后可安装为本地套组。";
	}

	if (snapshot.status === "completed") {
		return "生成结果已安装，临时文件可按策略清理。";
	}

	if (snapshot.status === "cancelled") {
		return "生成任务已取消，临时文件可按策略清理。";
	}

	const stageLabel = stage ? TASK_STAGE_LABEL[stage] : "等待任务接口返回进度";
	return `${stageLabel}，主应用只消费任务状态和最终 .zpet 结果。`;
}

function clampProgressCount(completedSlots: number, totalSlots: number): number {
	if (!Number.isFinite(completedSlots)) {
		return 0;
	}

	return Math.min(Math.max(Math.trunc(completedSlots), 0), totalSlots);
}

function normalizeOptionalHatchTaskText(value: string | undefined): string | undefined {
	const normalized = value ? normalizeHatchTaskText(value) : "";
	return normalized || undefined;
}

function normalizeHatchTaskText(value: string): string {
	return value.trim().replace(/\s+/g, " ");
}

function containsSensitiveHatchTaskText(value: string): boolean {
	return SENSITIVE_TEXT_PATTERNS.some((pattern) => pattern.test(value));
}

function parseToolTaskProgress(
	value: unknown,
	phase: unknown,
): HatchGenerationTaskProgress | undefined {
	if (!isRecord(value) && !isHatchGenerationTaskStage(phase)) {
		return undefined;
	}

	return {
		stage: isHatchGenerationTaskStage(phase) ? phase : "prepare",
		completedSlots: isRecord(value)
			? readNonNegativeNumber(value.requiredCovered)
			: undefined,
		totalSlots: isRecord(value)
			? readNonNegativeNumber(value.requiredTotal)
			: undefined,
		providerPending: isRecord(value)
			? readNonNegativeNumber(value.providerPending)
			: undefined,
		providerCompleted: isRecord(value)
			? readNonNegativeNumber(value.providerCompleted)
			: undefined,
		providerTotal: isRecord(value)
			? readNonNegativeNumber(value.providerTotal)
			: undefined,
		message: isRecord(value)
			? normalizeOptionalHatchTaskText(readString(value.message))
			: undefined,
	};
}

function parseToolInteraction(value: unknown): HatchGenerationInteractionProfile | undefined {
	if (!isRecord(value) || (value.origin !== undefined && value.origin !== "hatch-profile")) {
		return undefined;
	}
	return validateHatchInteractionProfile(Object.fromEntries(Object.entries(value).filter(([key]) => key !== "origin")));
}

function parseToolReference(value: unknown): HatchGenerationReferenceSummary | undefined {
	if (!isRecord(value) || value.kind !== "image") {
		return undefined;
	}
	const displayName = readString(value.displayName);
	if (!displayName) {
		return undefined;
	}
	const mime = readReferenceMime(value.mime);
	const size = readNonNegativeNumber(value.size);
	const sha256 = readString(value.sha256);

	return {
		kind: "image",
		displayName,
		...(mime ? { mime } : {}),
		...(typeof size === "number" ? { size } : {}),
		...(isSha256Hex(sha256) ? { sha256 } : {}),
	};
}

function readReferenceMime(value: unknown): HatchGenerationReferenceSummary["mime"] | undefined {
	return value === "image/png" || value === "image/jpeg" || value === "image/webp"
		? value
		: undefined;
}

function isSha256Hex(value: string): boolean {
	return /^[a-f0-9]{64}$/iu.test(value);
}

function parseToolTaskFailure(value: unknown): HatchGenerationTaskFailure | undefined {
	if (!isRecord(value)) {
		return undefined;
	}

	const stage = isHatchGenerationTaskStage(value.stage) ? value.stage : "qa";
	const code = readString(value.code);
	const reason = code ? TOOL_FAILURE_CODE_MAP[code] ?? "unknown" : "unknown";
	const slotId = readString(value.slotId);
	const retryable = readString(value.retryAction) !== "";

	return {
		stage,
		reason,
		message: formatToolTaskFailureMessage({ code, slotId }),
		retryable,
		retryScope: slotId
			? {
					kind: "slot",
					slotId,
				}
			: retryable
				? { kind: "task" }
				: undefined,
	};
}

function parseToolPackageResult(value: unknown): HatchGenerationTaskPackageResult | undefined {
	if (!isRecord(value) || value.kind !== "zpet-package" || value.available !== true) {
		return undefined;
	}
	const packageId = readString(value.packageId) || "hatch-package";

	return {
		kind: "zpet-package",
		packageId,
		hasPreview: value.hasPreview === true,
	};
}

function parseToolCleanup(value: unknown): HatchGenerationTaskCleanup {
	if (!isRecord(value)) {
		return {
			status: "not-started",
			retention: "delete-transient-artifacts",
		};
	}

	return {
		status: readCleanupStatus(value.status),
		retention: readCleanupRetention(value.retention),
	};
}

function parseToolRetryActions(value: unknown): readonly HatchGenerationRetryAction[] {
	if (!Array.isArray(value)) {
		return [];
	}

	return value.flatMap((item): HatchGenerationRetryAction[] => {
		if (!isRecord(item) || !isHatchGenerationRetryKind(item.kind)) {
			return [];
		}

		const id = readString(item.id) || item.kind;
		const slotId = readString(item.slotId);
		if ((item.kind === "retry-slot" || item.kind === "resume-submission") && !slotId) {
			return [];
		}

		return [
			{
				id,
				kind: item.kind,
				...(slotId ? { slotId } : {}),
			},
		];
	});
}

function formatToolTaskFailureMessage({
	code,
	slotId,
}: {
	code: string;
	slotId: string;
}): string {
	if (code === "missing-required-slot" && slotId) {
		return `必需素材槽位 ${slotId} 缺失。`;
	}
	if (code === "blocking-asset-failed" && slotId) {
		return `必需素材槽位 ${slotId} 未通过 QA。`;
	}
	if (code === "qa-failed") {
		return "生成结果未通过 QA。";
	}

	return "生成任务失败。";
}

function readCleanupRetention(value: unknown): HatchGenerationTaskCleanup["retention"] {
	if (
		value === "keep-review-artifacts" ||
		value === "delete-transient-artifacts" ||
		value === "keep-all-artifacts"
	) {
		return value;
	}

	return "delete-transient-artifacts";
}

function readCleanupStatus(value: unknown): HatchGenerationCleanupStatus {
	if (
		value === "not-started" ||
		value === "running" ||
		value === "completed" ||
		value === "failed"
	) {
		return value;
	}

	return "not-started";
}

function readString(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

function readNonNegativeNumber(value: unknown): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return undefined;
	}

	return Math.max(0, Math.trunc(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isHatchGenerationTaskStatus(value: unknown): value is HatchGenerationTaskStatus {
	return (
		value === "queued" ||
		value === "running" ||
		value === "needs-review" ||
		value === "failed" ||
		value === "cancelled" ||
		value === "completed"
	);
}

function isHatchGenerationTaskStage(value: unknown): value is HatchGenerationTaskStage {
	return (
		value === "prepare" ||
		value === "generate" ||
		value === "background-removal" ||
		value === "qa" ||
		value === "package" ||
		value === "import" ||
		value === "cleanup"
	);
}

function isHatchGenerationRetryKind(value: unknown): value is HatchGenerationRetryKind {
	return value === "retry-slot" || value === "resume-submission" || value === "rerun-qa" || value === "repackage";
}
