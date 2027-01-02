// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import type { AppUpdateSnapshot } from "../update/app-update-service";
import { describeAppUpdateSettings } from "./app-update-settings";

function snapshot(patch: Partial<AppUpdateSnapshot>): AppUpdateSnapshot {
	return {
		status: "idle",
		currentVersion: "0.2.1",
		autoCheckEnabled: true,
		...patch,
	};
}

describe("describeAppUpdateSettings", () => {
	it("describes an installed app that has not checked for updates yet", () => {
		const model = describeAppUpdateSettings(
			snapshot({ status: "idle", autoCheckEnabled: false }),
		);

		expect(model.statusLabel).toBe("尚未检查更新");
		expect(model.actionKind).toBe("check");
		expect(model.actionLabel).toBe("检查更新");
		expect(model.autoCheckDisabled).toBe(false);
		expect(model.autoCheckLabel).toBe("已关闭");
	});

	it("describes the checking state without an action", () => {
		const model = describeAppUpdateSettings(snapshot({ status: "checking" }));

		expect(model.statusLabel).toBe("正在检查更新");
		expect(model.actionKind).toBeUndefined();
	});

	it("offers the download action with date and notes for an available update", () => {
		const model = describeAppUpdateSettings(
			snapshot({
				status: "available",
				available: { version: "0.2.2", date: "2026-10-30", notes: "修复滚动" },
			}),
		);

		expect(model.statusLabel).toBe("可更新至 0.2.2");
		expect(model.details).toBe("2026-10-30 · 修复滚动");
		expect(model.actionKind).toBe("download");
		expect(model.actionLabel).toBe("下载更新");
	});

	it("keeps notes unescaped so render and in-place refresh can escape once", () => {
		const model = describeAppUpdateSettings(
			snapshot({
				status: "available",
				available: { version: "0.2.2", notes: "<img src=x onerror=alert(1)>" },
			}),
		);

		expect(model.details).toBe("<img src=x onerror=alert(1)>");
	});

	it("shows download progress when the total is known", () => {
		const model = describeAppUpdateSettings(
			snapshot({
				status: "downloading",
				available: { version: "0.2.2" },
				progress: { downloaded: 45, total: 180 },
			}),
		);

		expect(model.statusLabel).toBe("正在下载 25%");
		expect(model.actionKind).toBeUndefined();
	});

	it("shows plain download text when the total is unknown", () => {
		const model = describeAppUpdateSettings(
			snapshot({ status: "downloading", progress: { downloaded: 45 } }),
		);

		expect(model.statusLabel).toBe("正在下载");
	});

	it("offers the restart action for a downloaded update", () => {
		const model = describeAppUpdateSettings(
			snapshot({ status: "ready", available: { version: "0.2.2" } }),
		);

		expect(model.statusLabel).toBe("已下载 0.2.2");
		expect(model.actionKind).toBe("install");
		expect(model.actionLabel).toBe("重启更新");
	});

	it("offers a retry with the reported error message", () => {
		const model = describeAppUpdateSettings(
			snapshot({
				status: "error",
				error: { code: "update-failed", message: "网络不可达", retryable: true },
			}),
		);

		expect(model.statusLabel).toBe("网络不可达");
		expect(model.actionKind).toBe("check");
		expect(model.actionLabel).toBe("重试");
	});

	it("offers a manual check when the installed build is up to date", () => {
		const model = describeAppUpdateSettings(snapshot({ status: "up-to-date" }));

		expect(model.statusLabel).toBe("已是最新版本");
		expect(model.actionKind).toBe("check");
		expect(model.actionLabel).toBe("检查更新");
	});

	it("reports the browser preview as unsupported and disables auto check", () => {
		const model = describeAppUpdateSettings(undefined);

		expect(model.statusLabel).toBe("浏览器预览不提供应用内更新");
		expect(model.actionKind).toBeUndefined();
		expect(model.autoCheckDisabled).toBe(true);
		expect(model.autoCheckHint).toBe("仅已安装发行版支持后台检查");
		expect(model.autoCheckLabel).toBe("已开启");
	});

	it("reflects a disabled auto check switch", () => {
		const model = describeAppUpdateSettings(
			snapshot({ status: "up-to-date", autoCheckEnabled: false }),
		);

		expect(model.autoCheckLabel).toBe("已关闭");
		expect(model.autoCheckHint).toContain("每 12 小时检查一次");
		expect(model.autoCheckHint).toContain("每个新版本只提醒一次");
	});
});
