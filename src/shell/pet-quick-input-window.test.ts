import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ WebviewWindow: { getByLabel: vi.fn() } }));
vi.mock('../diagnostics/local-diagnostic-producer', () => ({ recordRendererDiagnostic: vi.fn() }));

describe('pet quick input window', () => {
	beforeEach(() => {
		vi.resetModules();
		invoke.mockReset().mockResolvedValue(undefined);
	});

	it('opens the host quick input surface through the main-window command', async () => {
		const { openPetQuickInputSurface } = await import('./pet-quick-input-window');

		await openPetQuickInputSurface();

		expect(invoke).toHaveBeenCalledWith('open_pet_quick_input_surface', undefined);
	});
});
