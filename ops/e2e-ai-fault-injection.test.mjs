import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
	AI_SETTINGS_STORE_FILE_NAME,
	applyAiSettingsFault,
	clearAiSettingsFault,
	findAiSettingsFile,
	verifyAiSettingsFault,
} from "./e2e-ai-fault-injection.mjs";

function settingsFile(content = '{"state":{"configurations":[]}}') {
	const root = mkdtempSync(join(tmpdir(), "zpet-fault-"));
	mkdirSync(root, { recursive: true });
	const file = join(root, AI_SETTINGS_STORE_FILE_NAME);
	writeFileSync(file, content);
	return { root, file };
}

const posixOnly = process.platform === "win32" ? test.skip : test;

// Probe chmod independently of the helper under test: root/CAP_DAC_OVERRIDE and
// some filesystems still permit access, which cannot validate a denied operation.
function supportsPosixPermissionDenial(mode) {
	const { root, file } = settingsFile();
	try {
		if (mode === "read-denied") chmodSync(file, 0o000);
		else chmodSync(root, 0o500);
		try {
			if (mode === "read-denied") readFileSync(file);
			else closeSync(openSync(join(root, "probe.tmp"), "wx"));
			return false;
		} catch (error) {
			if (error?.code === "EACCES") return true;
			throw error;
		}
	} finally {
		chmodSync(root, 0o700);
		chmodSync(file, 0o600);
		rmSync(root, { recursive: true, force: true });
	}
}

describe("隔离 profile 故障注入（真实文件权限）", () => {
	test("未知注入类型直接报错，不能静默不注入", () => {
		const { file } = settingsFile();
		expect(() => applyAiSettingsFault(file, "disk-full")).toThrow(/unknown AI settings fault/);
	});

	test("定位 canonical 设置文件：直接命中、缺失与重复", () => {
		const found = settingsFile();
		expect(findAiSettingsFile([found.root])).toEqual({ file: found.file });
		const empty = mkdtempSync(join(tmpdir(), "zpet-fault-empty-"));
		expect(findAiSettingsFile([empty])).toMatchObject({ error: "canonical AI settings file not found" });

		const nested = mkdtempSync(join(tmpdir(), "zpet-fault-nested-"));
		mkdirSync(join(nested, "com.example.app"), { recursive: true });
		writeFileSync(join(nested, "com.example.app", AI_SETTINGS_STORE_FILE_NAME), "{}");
		expect(findAiSettingsFile([nested]).file).toBe(join(nested, "com.example.app", AI_SETTINGS_STORE_FILE_NAME));

		const duplicate = mkdtempSync(join(tmpdir(), "zpet-fault-dupe-"));
		for (const name of ["a", "b"]) {
			mkdirSync(join(duplicate, name), { recursive: true });
			writeFileSync(join(duplicate, name, AI_SETTINGS_STORE_FILE_NAME), "{}");
		}
		expect(findAiSettingsFile([duplicate])).toMatchObject({ error: "multiple canonical AI settings files" });
	});

	posixOnly("读权限注入让真实读取失败，恢复后按原模式可读", ({ skip }) => {
		if (!supportsPosixPermissionDenial("read-denied")) skip("当前用户或文件系统绕过 chmod 读权限，无法验证真实拒绝。");
		const { file } = settingsFile();
		chmodSync(file, 0o644);
		const applied = applyAiSettingsFault(file, "read-denied", { targetPlatform: "linux" });
		expect(applied).toMatchObject({ applied: true, effective: true });
		expect(statSync(file).mode & 0o777).toBe(0o000);
		expect(verifyAiSettingsFault(file, "read-denied", { targetPlatform: "linux" }).effective).toBe(true);

		clearAiSettingsFault(file, "read-denied", { targetPlatform: "linux", previousMode: applied.previousMode });
		expect(statSync(file).mode & 0o777).toBe(0o644);
		expect(readFileSync(file, "utf8")).toContain("configurations");
	});

	posixOnly("写权限注入阻止同目录创建临时文件，仍允许读取设置", ({ skip }) => {
		if (!supportsPosixPermissionDenial("write-denied")) skip("当前用户或文件系统绕过 chmod 写权限，无法验证真实拒绝。");
		const { file, root } = settingsFile();
		chmodSync(file, 0o600);
		chmodSync(root, 0o750);
		const applied = applyAiSettingsFault(file, "write-denied", { targetPlatform: "linux" });
		try {
			expect(applied).toMatchObject({ applied: true, effective: true });
			expect(statSync(root).mode & 0o777).toBe(0o550);
			expect(statSync(file).mode & 0o777).toBe(0o600);
			expect(readFileSync(file, "utf8")).toContain("configurations");
			expect(() => openSync(join(root, "probe.tmp"), "wx")).toThrow(/EACCES/);
		} finally {
			clearAiSettingsFault(file, "write-denied", { targetPlatform: "linux", previousMode: applied.previousMode });
		}
		expect(statSync(root).mode & 0o777).toBe(0o750);
		rmSync(root, { recursive: true, force: true });
	});

	test("注入无效时自检必须报 effective=false（例如权限未生效）", () => {
		const { file } = settingsFile();
		// 未注入时的自检结果：读写都还能成功。
		chmodSync(file, 0o600);
		expect(verifyAiSettingsFault(file, "read-denied", { targetPlatform: "linux" })).toEqual({
			effective: false, detail: "operation was still permitted",
		});
		expect(verifyAiSettingsFault(file, "write-denied", { targetPlatform: "linux" })).toEqual({
			effective: false, detail: "operation was still permitted",
		});
	});

	test("Windows 路径使用 icacls / attrib，而不是 POSIX chmod", () => {
		const calls = [];
		const execFile = (command, args) => { calls.push([command, ...args].join(" ")); };
		const { file } = settingsFile();
		// verify 会在 Windows 分支上用真实读取自检；这里只关心命令形态，
		// 因此用会抛错的读实现绕过实际权限（文件本身可读）。
		expect(() => applyAiSettingsFault(file, "read-denied", { targetPlatform: "win32", execFile })).not.toThrow();
		clearAiSettingsFault(file, "read-denied", { targetPlatform: "win32", execFile });
		expect(calls).toEqual([
			`icacls ${file} /deny *S-1-1-0:(R)`,
			`icacls ${file} /remove:d *S-1-1-0`,
			`attrib -R ${file}`,
		]);
	});
});
