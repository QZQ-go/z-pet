import { describe, expect, test, vi } from "vitest"

import {
	createTauriAiCredentialStorageNoticeReader,
	formatAiCredentialStorageNotice,
} from "./ai-credential-storage-notice"

describe("AI credential storage notice (ZP-2026-0085)", () => {
	test("explains the unix file policy and the shared-user risk", () => {
		const notice = formatAiCredentialStorageNotice({
			platform: "macos",
			policy: "unix-user-file-0600",
			risk_notice: "unix-user-file-shared-user-risk",
			directory_private: true,
			file_private: true,
		})

		expect(notice).toContain("0700")
		expect(notice).toContain("0600")
		expect(notice).toContain("同一系统用户下的其他进程仍可能读取明文")
		expect(notice).not.toContain("权限异常")
	})

	test("explains the windows ACL policy and its plaintext risk", () => {
		const notice = formatAiCredentialStorageNotice({
			platform: "windows",
			policy: "windows-user-profile-acl",
			risk_notice: "windows-user-profile-acl-plaintext-risk",
			directory_private: null,
			file_private: null,
		})

		expect(notice).toContain("用户目录 ACL")
		expect(notice).toContain("同一用户下的进程可读取明文")
		expect(notice).not.toContain("0700")
	})

	test("flags loose permissions without hiding the base policy", () => {
		const notice = formatAiCredentialStorageNotice({
			platform: "linux",
			policy: "unix-user-file-0600",
			risk_notice: "unix-user-file-shared-user-risk",
			directory_private: false,
			file_private: false,
		})

		expect(notice).toContain("0700")
		expect(notice).toContain("权限异常")
		expect(notice).toContain("自动收紧")
	})

	test("reads the native health command without secrets", async () => {
		const invoke = vi.fn(async () => ({
			platform: "macos",
			policy: "unix-user-file-0600",
			risk_notice: "unix-user-file-shared-user-risk",
			directory_private: true,
			file_private: true,
		}))
		const reader = createTauriAiCredentialStorageNoticeReader(invoke)

		await expect(reader()).resolves.toContain("0700")
		expect(invoke).toHaveBeenCalledWith("ai_get_credential_storage_health")
	})
})
