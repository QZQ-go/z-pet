import { describe, expect, it } from "vitest";
import {
	HATCH_NEUTRAL_MINIMAL_REQUIRED_APPEARANCE_SLOTS,
	createDefaultHatchGenerationTaskRequest,
	findHatchGenerationLowSensitivityViolations,
	parseHatchGenerationTaskSnapshot,
	resolveHatchGenerationTaskActions,
	summarizeHatchGenerationTask,
	type HatchGenerationTaskSnapshot,
	type HatchGenerationPlan,
} from "./hatch-generation-task";

function createTaskSnapshot(
	overrides: Partial<HatchGenerationTaskSnapshot> = {},
): HatchGenerationTaskSnapshot {
	return {
		taskId: "hatch-task-1",
		status: "queued",
		request: createDefaultHatchGenerationTaskRequest({
			petName: " 小Z ",
			description: "  认真陪伴   写代码 ",
			style: " Q版动漫 ",
		}),
		retryActions: [],
		cleanup: {
			status: "not-started",
			retention: "delete-transient-artifacts",
		},
		...overrides,
	};
}

describe("hatch generation task contract", () => {
	it("preserves the exact native generation intent without rewriting prompts or reference order", () => {
		const plan: HatchGenerationPlan = {
			format: "z-pet-generation-plan", version: 1, packageVersion: "1.0.0",
			provider: { id: "grsai", model: "gpt-image-2.5-sunburst", endpoint: "https://grsai.dakka.com.cn", credentialRef: "ai-connection:acceptance-images" },
			parameters: { quality: "xhigh", dimensions: "2880x2880", background: "transparent", outputFormat: "png" },
			references: [{ role: "identity", sourcePath: "/input/identity.png" }, { role: "style", sourcePath: "/input/style.png" }],
			outputs: [{ groupId: "idle", materialId: "rest", prompt: "Full prompt\nPreserve this second line." }],
			budget: { maxRequests: 2, maxAttemptsPerOutput: 2 },
		};
		const request = createDefaultHatchGenerationTaskRequest({ petName: "续作", generationPlan: plan });
		expect(request.generationPlan).toEqual(plan);
	});

	it("uses one neutral idle image when no role action plan is supplied", () => {
		expect(HATCH_NEUTRAL_MINIMAL_REQUIRED_APPEARANCE_SLOTS).toEqual(["idle"]);
	});

	it("normalizes app task requests without provider or run-folder details", () => {
		const request = createDefaultHatchGenerationTaskRequest({
			petName: "  小Z   ",
			description: "  会提醒我休息\n也会吐槽 bug  ",
			style: "  软萌  Q 版  ",
			reference: {
				kind: "image",
				displayName: "  ref.png  ",
				mime: "image/png",
				sourcePath: "/Users/example/Pictures/ref.png",
			},
		});

		expect(request).toEqual({
			profileId: "neutral-minimal",
			petName: "小Z",
			description: "会提醒我休息 也会吐槽 bug",
			style: "软萌 Q 版",
			reference: {
				kind: "image",
				displayName: "ref.png",
				mime: "image/png",
				sourcePath: "/Users/example/Pictures/ref.png",
			},
		});
		expect(JSON.stringify(request)).not.toContain("api");
	});

	it("uses the action-plan profile only for an explicit plan", () => {
		const request = createDefaultHatchGenerationTaskRequest({
			petName: "四足猫",
			actionPlan: {
				format: "z-pet-action-plan",
				version: 1,
				groups: [{
					id: "idle-cat",
					behavior: { stateGroupId: "idle" },
					visual: { slotRef: "idle", materials: [{ id: "idle-pose", prompt: "A cat rests naturally." }] },
				}],
			},
		});

		expect(request.profileId).toBe("role-action-plan");
		expect(request.actionPlan?.groups[0].id).toBe("idle-cat");
		expect(createDefaultHatchGenerationTaskRequest({ petName: "四足猫" }).profileId).toBe("neutral-minimal");
	});

	it("keeps action plans on the create request but out of low-sensitive snapshots", () => {
		const actionPlan = {
			format: "z-pet-action-plan" as const,
			version: 1 as const,
			groups: [{ id: "idle-cat", behavior: { stateGroupId: "idle" as const }, visual: { slotRef: "idle" as const, materials: [{ id: "idle-image", prompt: "Natural resting pose" }] } }],
		};
		const request = createDefaultHatchGenerationTaskRequest({ petName: "Cat", actionPlan });
		expect(request).toMatchObject({ profileId: "role-action-plan", actionPlan });
		const parsed = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot", version: 1, taskId: "hatch-plan",
			status: "queued", phase: "prepare", profileId: "role-action-plan", petName: "Cat",
			progress: { requiredCovered: 0, requiredTotal: 1 }, retryActions: [], artifact: { kind: "zpet-package", available: false, hasPreview: false },
			cleanup: { retention: "delete-transient-artifacts" },
		});
		expect(parsed.status).toBe("parsed");
		if (parsed.status === "parsed") {
			expect(parsed.snapshot.request.profileId).toBe("role-action-plan");
			expect(JSON.stringify(parsed.snapshot)).not.toContain("Natural resting pose");
		}
	});

	it("summarizes running progress through coarse app-owned task stages", () => {
		const summary = summarizeHatchGenerationTask(
			createTaskSnapshot({
				status: "running",
				progress: {
					stage: "generate",
					completedSlots: 4,
					totalSlots: 17,
					message: "正在生成素材",
				},
			}),
		);

		expect(summary).toEqual({
			status: "running",
			stage: "generate",
			title: "生成中",
			detail: "生成素材，主应用只消费任务状态和最终 .zpet 结果。",
			progressLabel: "生成素材 4/17",
			actions: ["cancel"],
			isTerminal: false,
		});
	});

	it("summarizes provider polling progress without provider payload details", () => {
		const summary = summarizeHatchGenerationTask(
			createTaskSnapshot({
				status: "running",
				progress: {
					stage: "generate",
					completedSlots: 4,
					totalSlots: 17,
					providerCompleted: 1,
					providerPending: 2,
					providerTotal: 3,
					message: "Waiting for provider generation",
				},
			}),
		);

		expect(summary.progressLabel).toBe("生成素材 provider 1/3");
	});

	it("parses only low-sensitivity reference metadata from native snapshots", () => {
		const parsed = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot",
			version: 1,
			taskId: "hatch-reference",
			status: "queued",
			phase: "prepare",
			profileId: "single-image-suite",
			petName: "Hatch 小Z",
			reference: {
				kind: "image",
				displayName: "ref.png",
				mime: "image/png",
				size: 12,
				sha256: "abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
				path: "reference/reference.png",
			},
			progress: {
				requiredCovered: 0,
				requiredTotal: 17,
				providerCompleted: 1,
				providerPending: 0,
				providerTotal: 1,
				message: "Background removal asset exported",
			},
			retryActions: [],
			artifact: {
				kind: "zpet-package",
				available: false,
				hasPreview: false,
			},
			cleanup: {
				retention: "delete-transient-artifacts",
			},
		});

		expect(parsed.status).toBe("parsed");
		if (parsed.status !== "parsed") {
			return;
		}
		expect(parsed.snapshot.request.reference).toEqual({
			kind: "image",
			displayName: "ref.png",
			mime: "image/png",
			size: 12,
			sha256: "abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
		});
		expect(parsed.snapshot.progress?.message).toBe(
			"Background removal asset exported",
		);
		expect(parsed.snapshot.progress?.providerCompleted).toBe(1);
		expect(parsed.snapshot.progress?.providerPending).toBe(0);
		expect(parsed.snapshot.progress?.providerTotal).toBe(1);
		expect(JSON.stringify(parsed.snapshot)).not.toContain("reference/reference.png");
	});

	it("rejects malformed interaction snapshots instead of silently dropping them", () => {
		const result = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot",
			version: 1,
			taskId: "hatch-invalid-interaction",
			status: "queued",
			profileId: "single-image-suite",
			petName: "小Z",
			interaction: { upperBodyClick: "unknown-route" },
		});
		expect(result).toEqual({ status: "invalid", reason: "interaction-unsupported" });
	});

	it("accepts a native applied-profile report without claiming a requested profile", () => {
		const result = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot", version: 1, taskId: "hatch-profile-report",
			status: "needs-review", profileId: "single-image-suite", petName: "fixture",
			interaction: { origin: "hatch-profile", appliedRoutes: [{ token: "pet-click.head", actionGroupId: "idle", source: "profile" }], unapplied: [] },
		});
		expect(result).toMatchObject({ status: "parsed", snapshot: { request: { interaction: undefined } } });
	});

	it("applies the shared Unicode/control and conflict interaction matrix", () => {
		const valid = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot", version: 1, taskId: "hatch-valid-interaction",
			status: "queued", profileId: "single-image-suite", petName: "小Z",
			interaction: { relationship: "高冷\u2003同事", upperBodyClick: "observe", forbiddenStates: ["shy"] },
		});
		expect(valid.status).toBe("parsed");
		for (const relationship of ["bad\u0000value", "bad\u007fvalue", "长".repeat(201)]) {
			const result = parseHatchGenerationTaskSnapshot({
				format: "z-pet-hatch-task-snapshot", version: 1, taskId: "hatch-invalid-interaction",
				status: "queued", profileId: "single-image-suite", petName: "小Z",
				interaction: { relationship },
			});
			expect(result.status).toBe("invalid");
		}
		expect(parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot", version: 1, taskId: "hatch-empty-relationship",
			status: "queued", profileId: "single-image-suite", petName: "小Z", interaction: { relationship: "   " },
		}).status).toBe("invalid");
		const conflict = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot", version: 1, taskId: "hatch-conflict",
			status: "queued", profileId: "single-image-suite", petName: "小Z",
			interaction: { lowerBodyClick: "shy", forbiddenStates: ["shy"] },
		});
		expect(conflict.status).toBe("invalid");
	});

	it("exposes review, import, retry and cleanup actions for generated packages", () => {
		const snapshot = createTaskSnapshot({
			status: "needs-review",
			packageResult: {
				kind: "zpet-package",
				packageId: "package-hatch-xiaoz",
				hasPreview: true,
				summary: {
					suiteName: "Hatch 小Z",
					assetCount: 17,
					galleryItemCount: 18,
					hasPreview: true,
				},
			},
		});

		expect(resolveHatchGenerationTaskActions(snapshot)).toEqual([
			"review",
			"import",
			"retry",
			"cleanup",
		]);
		expect(summarizeHatchGenerationTask(snapshot).detail).toBe(
			"已生成 Hatch 小Z，包含 17 个素材、18 个图库项，确认后可安装为本地套组。",
		);
	});

	it("parses the tool task snapshot v1 into the app-owned task contract", () => {
		const result = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot",
			version: 1,
			taskId: "hatch-abc123",
			status: "needs-review",
			phase: "package",
			profileId: "single-image-suite",
			petName: "Hatch 小Z",
			progress: {
				requiredCovered: 17,
				requiredTotal: 17,
				assetOk: 17,
				assetTotal: 18,
			},
			retryActions: [
				{ id: "rerun-qa", kind: "rerun-qa" },
				{ id: "unknown", kind: "delete-run-folder", path: "/Users/example/private" },
			],
			artifact: {
				kind: "zpet-package",
				available: true,
				packageId: "hatch-package-abc123",
				hasPreview: true,
			},
			cleanup: {
				canCleanIntermediates: true,
				canDeleteTask: true,
				retention: "delete-transient-artifacts",
			},
		});

		expect(result).toEqual({
			status: "parsed",
			snapshot: {
				taskId: "hatch-abc123",
				status: "needs-review",
				request: {
					profileId: "single-image-suite",
					petName: "Hatch 小Z",
					description: undefined,
					style: undefined,
					reference: undefined,
				},
				progress: {
					stage: "package",
					completedSlots: 17,
					totalSlots: 17,
				},
				failure: undefined,
				retryActions: [{ id: "rerun-qa", kind: "rerun-qa" }],
				packageResult: {
					kind: "zpet-package",
					packageId: "hatch-package-abc123",
					hasPreview: true,
				},
				cleanup: {
					status: "not-started",
					retention: "delete-transient-artifacts",
				},
			},
		});
	});

	it("parses the requested interaction profile from snapshots and flags sensitive relationship text", () => {
		const result = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot",
			version: 1,
			taskId: "hatch-guard1",
			status: "running",
			phase: "generate",
			profileId: "single-image-suite",
			petName: "守夜人",
			interaction: {
				origin: "hatch-profile",
				relationship: "高冷的男性守夜人，公事公办",
				upperBodyClick: "observe",
				lowerBodyClick: "none",
				freeActivity: ["rest-tiptoe", "rest-looking"],
				forbiddenStates: ["shy"],
			},
			progress: null,
			cleanup: {
				canCleanIntermediates: true,
				canDeleteTask: true,
				retention: "delete-transient-artifacts",
			},
		});

		expect(result).toMatchObject({
			status: "parsed",
			snapshot: {
				request: {
					petName: "守夜人",
					interaction: {
						relationship: "高冷的男性守夜人，公事公办",
						upperBodyClick: "observe",
						lowerBodyClick: "none",
						freeActivity: ["rest-tiptoe", "rest-looking"],
						forbiddenStates: ["shy"],
					},
				},
			},
		});
		expect(findHatchGenerationLowSensitivityViolations(result.status === "parsed" ? result.snapshot : {
			taskId: "",
			status: "queued",
			request: { profileId: "single-image-suite", petName: "" },
			retryActions: [],
			cleanup: { status: "not-started", retention: "delete-transient-artifacts" },
		})).toEqual([]);

		const sensitive = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot",
			version: 1,
			taskId: "hatch-leak1",
			status: "queued",
			phase: "prepare",
			profileId: "single-image-suite",
			petName: "小Z",
			interaction: {
				origin: "hatch-profile",
				relationship: "密码在 https://example.test/secret",
			},
			cleanup: {
				canCleanIntermediates: true,
				canDeleteTask: true,
				retention: "delete-transient-artifacts",
			},
		});
		expect(sensitive).toEqual({ status: "invalid", reason: "interaction-unsupported" });

		// Default-origin or applied-report projections do not claim a profile.
		expect(parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot",
			version: 1,
			taskId: "hatch-default1",
			status: "running",
			phase: "qa",
			profileId: "single-image-suite",
			petName: "小Z",
			interaction: { origin: "hatch-default", appliedRoutes: [], unapplied: [] },
			cleanup: {
				canCleanIntermediates: true,
				canDeleteTask: true,
				retention: "delete-transient-artifacts",
			},
		})).toMatchObject({
			status: "parsed",
			snapshot: { request: { interaction: undefined } },
		});
	});

	it("maps missing required slot snapshots to retryable QA failures", () => {
		const result = parseHatchGenerationTaskSnapshot({
			format: "z-pet-hatch-task-snapshot",
			version: 1,
			taskId: "hatch-abc123",
			status: "failed",
			phase: "qa",
			profileId: "single-image-suite",
			petName: "Hatch 小Z",
			progress: {
				requiredCovered: 1,
				requiredTotal: 17,
			},
			failure: {
				stage: "qa",
				code: "missing-required-slot",
				slotId: "working",
				retryAction: "retry-slot",
			},
			retryActions: [
				{ id: "retry-slot:working", kind: "retry-slot", slotId: "working" },
				{ id: "resume-submission:pending", kind: "resume-submission", slotId: "pending" },
				{ id: "broken-slot", kind: "retry-slot" },
			],
			artifact: {
				kind: "zpet-package",
				available: false,
				hasPreview: false,
			},
			cleanup: {
				retention: "delete-transient-artifacts",
			},
		});

		expect(result.status).toBe("parsed");
		if (result.status !== "parsed") {
			return;
		}
		expect(result.snapshot.failure).toEqual({
			stage: "qa",
			reason: "qa-blocked",
			message: "必需素材槽位 working 缺失。",
			retryable: true,
			retryScope: {
				kind: "slot",
				slotId: "working",
			},
		});
		expect(result.snapshot.retryActions).toEqual([
			{ id: "retry-slot:working", kind: "retry-slot", slotId: "working" },
			{ id: "resume-submission:pending", kind: "resume-submission", slotId: "pending" },
		]);
		expect(resolveHatchGenerationTaskActions(result.snapshot)).toEqual([
			"retry",
			"cleanup",
		]);
	});

	it("rejects unsupported tool task snapshots conservatively", () => {
		expect(parseHatchGenerationTaskSnapshot(null)).toEqual({
			status: "invalid",
			reason: "not-object",
		});
		expect(parseHatchGenerationTaskSnapshot({ format: "other", version: 1 })).toEqual({
			status: "invalid",
			reason: "format-unsupported",
		});
		expect(
			parseHatchGenerationTaskSnapshot({
				format: "z-pet-hatch-task-snapshot",
				version: 2,
			}),
		).toEqual({
			status: "invalid",
			reason: "version-unsupported",
		});
		expect(
			parseHatchGenerationTaskSnapshot({
				format: "z-pet-hatch-task-snapshot",
				version: 1,
				status: "teleporting",
			}),
		).toEqual({
			status: "invalid",
			reason: "status-unsupported",
		});
		expect(
			parseHatchGenerationTaskSnapshot({
				format: "z-pet-hatch-task-snapshot",
				version: 1,
				status: "queued",
				profileId: "animated-suite",
			}),
		).toEqual({
			status: "invalid",
			reason: "profile-unsupported",
		});
	});

	it("only exposes retry for failed tasks when the task failure is retryable", () => {
		expect(
			resolveHatchGenerationTaskActions(
				createTaskSnapshot({
					status: "failed",
					failure: {
						stage: "qa",
						reason: "qa-blocked",
						message: "必需素材缺失",
						retryable: true,
						retryScope: {
							kind: "slot",
							slotId: "expression-confused",
						},
					},
				}),
			),
		).toEqual(["retry", "cleanup"]);

		expect(
			resolveHatchGenerationTaskActions(
				createTaskSnapshot({
					status: "failed",
					failure: {
						stage: "prepare",
						reason: "invalid-request",
						message: "请求无效",
						retryable: false,
					},
				}),
			),
		).toEqual(["cleanup"]);
	});

	it("hides task actions while cleanup is running and after cleanup is complete", () => {
		expect(
			resolveHatchGenerationTaskActions(
				createTaskSnapshot({
					status: "completed",
					cleanup: {
						status: "running",
						retention: "delete-transient-artifacts",
					},
				}),
			),
		).toEqual([]);

		expect(
			resolveHatchGenerationTaskActions(
				createTaskSnapshot({
					status: "completed",
					cleanup: {
						status: "completed",
						retention: "delete-transient-artifacts",
					},
				}),
			),
		).toEqual([]);
	});

	it("flags sensitive task snapshot fields before they reach the console UI", () => {
		const snapshot = createTaskSnapshot({
			taskId: "hatch-task-1",
			progress: {
				stage: "generate",
				message: "running at /Users/example/private/run",
			},
			failure: {
				stage: "generate",
				reason: "provider-unavailable",
				message: "provider failed with api key sk-secret123456",
				retryable: true,
			},
			packageResult: {
				kind: "zpet-package",
				packageId: "file:///tmp/output.zpet",
				hasPreview: false,
			},
		});

		expect(findHatchGenerationLowSensitivityViolations(snapshot)).toEqual([
			"progress.message",
			"failure.message",
			"packageResult.packageId",
		]);
	});
});
