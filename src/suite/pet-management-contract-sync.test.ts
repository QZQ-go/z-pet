import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	PET_MANAGEMENT_COMMANDS,
	PET_MANAGEMENT_ERROR_CODES,
	PET_MANAGEMENT_EXIT_CODES,
	PET_MANAGEMENT_LIMITS,
	PET_MANAGEMENT_PROTOCOL_VERSION,
	PET_MANAGEMENT_SCHEMA_VERSION,
	PET_MANAGEMENT_TERMINAL_STATUSES,
	isPetManagementTerminalStatus,
	petManagementExitCodeForStatus,
} from './pet-management-contract';

/**
 * ZP-2026-0155：管理协议常量在 TS 契约、CLI（ops/pet-control.mjs）与原生模块
 * （src-tauri/src/commands/pet_management.rs）三方镜像；本测试防止漂移。
 */

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function importPetControlCli() {
	return await import(path.join(repositoryRoot, 'ops/pet-control.mjs'));
}

describe('pet-management contract mirrors', () => {
	it('CLI constants match the TS contract', async () => {
		const cli = await importPetControlCli();
		const cliSource = readFileSync(path.join(repositoryRoot, 'ops/pet-control.mjs'), 'utf8');

		expect(cli.MANAGEMENT_SCHEMA_VERSION).toBe(PET_MANAGEMENT_SCHEMA_VERSION);
		expect(cli.MANAGEMENT_PROTOCOL_VERSION).toBe(PET_MANAGEMENT_PROTOCOL_VERSION);
		expect(cli.MANAGEMENT_EXIT_CODES).toEqual({
			confirmed: PET_MANAGEMENT_EXIT_CODES.confirmed,
			failed: PET_MANAGEMENT_EXIT_CODES.failed,
			invalidArguments: PET_MANAGEMENT_EXIT_CODES.invalidArguments,
			pending: PET_MANAGEMENT_EXIT_CODES.pending,
		});
		// parseArgs / 传输限制在 CLI 内联；同步关键上限。
		expect(cliSource).toContain('16 * 1024');
		expect(cliSource).toContain('64 * 1024');
		expect(cliSource).toContain('{1,128}');
		expect(cliSource).toContain('{1,160}');
	});

	it('native module constants match the TS contract', () => {
		const rust = readFileSync(
			path.join(repositoryRoot, 'src-tauri/src/commands/pet_management.rs'),
			'utf8',
		);

		expect(rust).toContain(`MANAGEMENT_SCHEMA_VERSION: u8 = ${PET_MANAGEMENT_SCHEMA_VERSION}`);
		expect(rust).toContain(`MANAGEMENT_PROTOCOL_VERSION: u64 = ${PET_MANAGEMENT_PROTOCOL_VERSION}`);
		// 字节上限在 Rust 侧以 `n * 1024` 表达，与 TS 契约的数值等价。
		expect(rust).toContain(`MAX_REQUEST_BYTES: usize = ${PET_MANAGEMENT_LIMITS.requestBytes / 1024} * 1024`);
		expect(rust).toContain(`MAX_RESULT_BYTES: usize = ${PET_MANAGEMENT_LIMITS.resultBytes / 1024} * 1024`);
		expect(rust).toContain(`MAX_PENDING_WRITES: usize = ${PET_MANAGEMENT_LIMITS.pendingWrites}`);
		expect(rust).toContain(`MAX_PENDING_QUERIES: usize = ${PET_MANAGEMENT_LIMITS.pendingQueries}`);
		expect(rust).toContain(`RESPONSES_RETAINED: usize = ${PET_MANAGEMENT_LIMITS.responsesRetained}`);

		for (const command of PET_MANAGEMENT_COMMANDS) {
			expect(rust).toContain(`"${command}"`);
		}
	});

	it('status helpers map every write status to the documented exit codes', () => {
		expect(isPetManagementTerminalStatus('committed')).toBe(true);
		expect(isPetManagementTerminalStatus('running')).toBe(false);

		expect(petManagementExitCodeForStatus('committed')).toBe(0);
		expect(petManagementExitCodeForStatus('unchanged')).toBe(0);
		expect(petManagementExitCodeForStatus('failed')).toBe(1);
		expect(petManagementExitCodeForStatus('received')).toBe(3);
		expect(petManagementExitCodeForStatus('running')).toBe(3);
		expect(petManagementExitCodeForStatus('outcome-unknown')).toBe(3);

		for (const status of PET_MANAGEMENT_TERMINAL_STATUSES) {
			expect(PET_MANAGEMENT_ERROR_CODES.length).toBeGreaterThan(0);
			expect(typeof status).toBe('string');
		}
	});
});
