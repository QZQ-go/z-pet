import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke, listen } = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));

vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen, emitTo: vi.fn() }));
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
	it('listens on the same label that the host invalidates when reusing a window', async () => {
		const { quickInputHost } = await import('./pet-quick-input-window');
		const refresh = vi.fn();
		await quickInputHost.listen(refresh);
		expect(listen).toHaveBeenCalledWith('z-pet://quick-input/intent-changed', refresh, { target: 'pet-quick-input' });
	});

	it('cancels only the requested meeting once its asynchronous open has settled', async () => {
		const { openPetQuickInputSurface, cancelFirstMeetingInput } = await import('./pet-quick-input-window');
		const request = { requestId: 'first', suiteId: 'default-suite', ribbon: true };
		let finish!: () => void;
		invoke.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
		const pending = openPetQuickInputSurface(request);
		const cancelled = cancelFirstMeetingInput(request);
		await Promise.resolve();
		expect(invoke).toHaveBeenCalledExactlyOnceWith('open_pet_quick_input_surface', { request });
		finish();
		await pending;
		await cancelled;
		expect(invoke).toHaveBeenLastCalledWith('cancel_first_meeting_input', { request });
	});

	it('propagates failed opens and sends only the preview choice and revision when closing', async () => {
		const { openPetQuickInputSurface, quickInputHost } = await import('./pet-quick-input-window');
		invoke.mockRejectedValueOnce(new Error('open failed'));
		await expect(openPetQuickInputSurface({ requestId: 'id', suiteId: 'default-suite', ribbon: false })).rejects.toThrow('open failed');
		invoke.mockResolvedValueOnce(false);
		await expect(quickInputHost.close(3, 'hello')).resolves.toBe(false);
		expect(invoke).toHaveBeenLastCalledWith('close_quick_input_intent', { revision: 3, choice: 'hello' });
	});
});
