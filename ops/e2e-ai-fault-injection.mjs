import { closeSync, chmodSync, lstatSync, openSync, readdirSync, readFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { platform } from "node:os";

/**
 * ZP-2026-0084 / ZP-2026-0093：隔离 profile 上的真实文件系统故障注入。
 *
 * 注入对象是插件 store 的 canonical 文件 `<AppLocalData>/ai-settings.json`：
 * 它是 AI 配置的唯一事实源，而插件 store 的读 / 写都是**直接** fs 调用
 * （`fs::read` / `fs::write`），不会像本机凭据文件那样在读写前把权限重设成
 * 0600 / 0700，所以权限故障不会被应用自己"治好"，能真实复现。
 *
 * 每个注入在生效后都会**自检**（用同一用户的读写尝试必须被拒绝）。自检失败
 * 说明该平台/用户下注入无效（例如以 root 运行），此时门禁必须失败而不是把
 * "没注入成功"当成"通过"。
 */

export const AI_SETTINGS_STORE_FILE_NAME = "ai-settings.json";

/** 支持的注入类型：读权限失败 / 写（磁盘）失败。 */
export const AI_RELEASE_FAULT_MODES = ["read-denied", "write-denied"];

const POSIX_MODES = { "read-denied": 0o000, "write-denied": 0o400 };
const POSIX_CLEARED_MODE = 0o600;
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
	// 记录原始权限，恢复时按原值还原，而不是把测试文件的模式留在 0600。
	const previousMode = targetPlatform === "win32" ? undefined : statSync(file).mode & 0o7777;
	if (targetPlatform === "win32") {
		if (mode === "read-denied") {
			runIcacls([file, "/deny", `${WINDOWS_EVERYONE_SID}:(R)`], execFile);
		} else {
			// 只读属性让 CREATE/OPEN-for-write 直接返回 access denied。
			execFile("attrib", ["+R", file], { stdio: "ignore", windowsHide: true });
		}
	} else {
		chmodSync(file, POSIX_MODES[mode]);
	}
	return { applied: true, previousMode, ...verifyAiSettingsFault(file, mode, { targetPlatform }) };
}

/** 恢复原始权限（编排脚本在动作结束后总要调用，避免后续动作被上一次注入影响）。 */
export function clearAiSettingsFault(file, options = {}) {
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
		chmodSync(file, options.previousMode ?? POSIX_CLEARED_MODE);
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
	return expectDenied(() => {
		const descriptor = openSync(file, "r+");
		closeSync(descriptor);
	});
}

/**
 * 在隔离 AppLocalData 根目录里定位 canonical AI 设置文件。
 *
 * 先按 Tauri `BaseDirectory::AppData` 的两种候选（macOS Application Support /
 * Windows Roaming 与 Local）直接拼路径，再退化为有界递归查找——平台差异不应
 * 让门禁静默跳过注入。返回 `{ file }` 或 `{ error }`。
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
