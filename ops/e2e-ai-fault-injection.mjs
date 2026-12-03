import { closeSync, chmodSync, lstatSync, openSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { platform } from "node:os";

/**
 * ZP-2026-0084 / ZP-2026-0093：隔离 profile 上的真实文件系统故障注入。
 *
 * 读故障针对 `<profile>/data/settings/ai-settings.json`。POSIX 写故障禁止在
 * 设置目录建立临时文件，和原子提交的写入路径一致。
 *
 * 每个注入在生效后都会**自检**（用同一用户的读写尝试必须被拒绝）。自检失败
 * 说明该平台/用户下注入无效（例如以 root 运行），此时门禁必须失败而不是把
 * "没注入成功"当成"通过"。
 */

export const AI_SETTINGS_STORE_FILE_NAME = "ai-settings.json";

/** 支持的注入类型：读权限失败 / 写（磁盘）失败。 */
export const AI_RELEASE_FAULT_MODES = ["read-denied", "write-denied"];

/** Everyone 的著名 SID；deny ACE 对文件所有者同样生效。 */
const WINDOWS_EVERYONE_SID = "*S-1-1-0";

function runIcacls(args, execFile) {
	execFile("icacls", args, { stdio: "ignore", windowsHide: true });
}

/**
 * 在 `file` 上应用注入。返回 `{ applied, effective, detail }`；
 * `applied` 表示系统调用成功，`effective` 表示自检确认读写真的被拒绝。
 */
export function applyAiSettingsFault(file, mode, options = {}) {
	if (!AI_RELEASE_FAULT_MODES.includes(mode)) throw new Error(`unknown AI settings fault mode: ${mode}`);
	const targetPlatform = options.targetPlatform ?? platform();
	const execFile = options.execFile ?? execFileSync;
	const faultPath = targetPlatform !== "win32" && mode === "write-denied" ? dirname(file) : file;
	const previousMode = targetPlatform === "win32" ? undefined : statSync(faultPath).mode & 0o7777;
	if (targetPlatform === "win32") {
		if (mode === "read-denied") {
			runIcacls([file, "/deny", `${WINDOWS_EVERYONE_SID}:(R)`], execFile);
		} else {
			// 只读属性让 CREATE/OPEN-for-write 直接返回 access denied。
			execFile("attrib", ["+R", file], { stdio: "ignore", windowsHide: true });
		}
	} else {
		chmodSync(faultPath, mode === "read-denied" ? 0o000 : previousMode & ~0o222);
	}
	return { applied: true, previousMode, ...verifyAiSettingsFault(file, mode, { targetPlatform }) };
}

/** 恢复原始权限（编排脚本在动作结束后总要调用，避免后续动作被上一次注入影响）。 */
export function clearAiSettingsFault(file, mode, options = {}) {
	const targetPlatform = options.targetPlatform ?? platform();
	const execFile = options.execFile ?? execFileSync;
	if (targetPlatform === "win32") {
		try {
			runIcacls([file, "/remove:d", WINDOWS_EVERYONE_SID], execFile);
		} catch {
			// 没有 deny ACE 时 remove 会报错；这不影响恢复只读属性。
		}
		execFile("attrib", ["-R", file], { stdio: "ignore", windowsHide: true });
	} else {
		const faultPath = mode === "write-denied" ? dirname(file) : file;
		chmodSync(faultPath, options.previousMode);
	}
}

/**
 * 自检：读注入必须让读取失败，写注入必须让写打开失败。
 * 返回 `{ effective, detail }`，`detail` 只含错误码，不含文件内容。
 */
export function verifyAiSettingsFault(file, mode, options = {}) {
	const targetPlatform = options.targetPlatform ?? platform();
	const expectDenied = (attempt) => {
		try {
			attempt();
			return { effective: false, detail: "operation was still permitted" };
		} catch (error) {
			const code = typeof error?.code === "string" ? error.code : `errno-${error?.errno ?? "unknown"}`;
			// Windows 返回 EPERM/EACCES；POSIX 返回 EACCES。其它错误码说明注入
			// 没有产生"权限拒绝"，同样不能算作有效注入。
			const denied = targetPlatform === "win32"
				? code === "EACCES" || code === "EPERM"
				: code === "EACCES";
			return { effective: denied, detail: code };
		}
	};
	if (mode === "read-denied") return expectDenied(() => readFileSync(file));
	if (targetPlatform === "win32") return expectDenied(() => closeSync(openSync(file, "r+")));
	const temporaryPath = join(dirname(file), `.write-check-${randomUUID()}`);
	let descriptor;
	try {
		return expectDenied(() => { descriptor = openSync(temporaryPath, "wx"); });
	} finally {
		if (descriptor !== undefined) {
			closeSync(descriptor);
			unlinkSync(temporaryPath);
		}
	}
}

/**
 * 在给定的候选根目录里定位 canonical AI 设置文件（ZP-2026-0181 起位于
 * `<profile>/data/settings/`，调用方传入该目录）。
 *
 * 先在各候选根下直接拼文件名，再退化为有界递归查找——平台差异不应让门禁
 * 静默跳过注入。返回 `{ file }` 或 `{ error }`。
 */
export function findAiSettingsFile(roots) {
	const direct = roots.map((root) => join(root, AI_SETTINGS_STORE_FILE_NAME)).filter((file) => {
		try {
			return statSync(file).isFile();
		} catch {
			return false;
		}
	});
	if (direct.length === 1) return { file: direct[0] };
	if (direct.length > 1) return { error: "multiple canonical AI settings files" };
	const found = [];
	for (const root of roots) {
		try {
			if (!lstatSync(root).isDirectory()) continue;
		} catch {
			continue;
		}
		walk(root, 0, found);
	}
	if (found.length === 1) return { file: found[0] };
	return { error: found.length ? "multiple canonical AI settings files" : "canonical AI settings file not found" };
}

function walk(directory, depth, found) {
	if (depth > 3 || found.length > 1) return;
	let entries;
	try {
		entries = readdirSync(directory, { withFileTypes: true });
	} catch {
		return;
	}
	for (const entry of entries) {
		const path = join(directory, entry.name);
		if (entry.isFile() && entry.name === AI_SETTINGS_STORE_FILE_NAME) {
			found.push(path);
			if (found.length > 1) return;
			continue;
		}
		if (entry.isDirectory() && !entry.isSymbolicLink()) walk(path, depth + 1, found);
	}
}
