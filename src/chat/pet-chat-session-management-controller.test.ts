// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPetChatSessionDialogStateController } from './pet-chat-session-dialog-state';
import { createPetChatSessionManagementController } from './pet-chat-session-management-controller';
import type { PetChatSession } from './pet-chat-session-state';

function session(id: string): PetChatSession {
	return { id, titleSource: 'default', createdAt: 1, updatedAt: 1, messages: [] };
}

function setup(overrides: Partial<Parameters<typeof createPetChatSessionManagementController>[0]> = {}) {
	const root = document.createElement('div');
	document.body.append(root);
	const sessions = [session('active'), session('background')];
	const state = createPetChatSessionDialogStateController();
	const stopSession = vi.fn(async (_sessionId: string) => {});
	const persistSessionDeleted = vi.fn();
	const closeConversationManagement = vi.fn();
	let managementController: ReturnType<typeof createPetChatSessionManagementController> | undefined;
	const effectiveStopSession = overrides.stopSession ?? stopSession;
		const render = vi.fn(() => {
			root.innerHTML = state.renameSessionId
				? `<div data-chat-rename-dialog><form data-chat-rename-form><input data-chat-rename-input value="${state.renameDraft}" /><button data-chat-rename-save type="submit">Save</button></form></div>`
				: state.deleteSessionId
					? `<div data-chat-delete-dialog><section role="dialog" tabindex="-1"><p data-delete-error>${managementController?.getDeleteState().error ?? ''}</p><button data-chat-delete-cancel${managementController?.getDeleteState().busy ? ' disabled' : ''}>Cancel</button><button data-chat-delete-confirm${managementController?.getDeleteState().busy ? ' disabled' : ''}>Delete</button></section></div>`
					: '<button data-chat-session-row data-chat-session-id="active">Active</button>';
			managementController?.bindDialogs();
		});
	managementController = createPetChatSessionManagementController({
		root,
		sessionDialogState: state,
		sessions,
		getActiveSessionId: () => 'active',
		setActiveSessionId: vi.fn(),
		isSessionBusy: () => true,
		stopSession: effectiveStopSession,
		getSessionById: (id) => sessions.find((item) => item.id === id),
		createSession: () => session('replacement'),
		closeConversationManagement,
		render,
		clearSessionDraft: vi.fn(),
		resetRuntimeStatus: vi.fn(),
		onDeletedActiveSessionResolved: vi.fn(),
		persistence: {
			persistActiveSession: vi.fn(),
			persistSessionCreated: vi.fn(),
			persistSessionDeleted,
			persistSessionRenamed: vi.fn(),
		},
		...overrides,
	});
	managementController.bindDialogs();
	return { root, sessions, state, controller: managementController, stopSession: effectiveStopSession, persistSessionDeleted, closeConversationManagement, render };
}

describe('pet-chat-session-management-controller deletion', () => {
	beforeEach(() => document.body.replaceChildren());

	it.each(['active', 'background'])('confirms and stops busy %s session before deleting it', async (target) => {
		const h = setup();
		h.controller.openDeleteDialog(target);
		expect(h.state.deleteSessionId).toBe(target);
		h.root.querySelector<HTMLButtonElement>('[data-chat-delete-confirm]')!.click();
		await vi.waitFor(() => expect(h.persistSessionDeleted).toHaveBeenCalledOnce());
		expect(h.stopSession).toHaveBeenCalledOnce();
		expect(h.stopSession).toHaveBeenCalledWith(target);
		expect(h.sessions.some((item) => item.id === target)).toBe(false);
		expect(h.sessions.some((item) => item.id === (target === 'active' ? 'background' : 'active'))).toBe(true);
	});

	it('keeps the session and confirmation open when stop is not confirmed and retries only the target', async () => {
		let rejects = true;
		const h = setup({
			stopSession: vi.fn(async () => {
				if (rejects) throw new Error('request-stop-timeout');
			}),
		});
		h.controller.openDeleteDialog('background');
		h.root.querySelector<HTMLButtonElement>('[data-chat-delete-confirm]')!.click();
		await vi.waitFor(() => expect(h.root.querySelector('[data-delete-error]')?.textContent).toContain('尚未确认停止'));
		expect(h.sessions.map((item) => item.id)).toEqual(['active', 'background']);
		expect(h.persistSessionDeleted).not.toHaveBeenCalled();
		expect(h.closeConversationManagement).not.toHaveBeenCalled();
		rejects = false;
		h.root.querySelector<HTMLButtonElement>('[data-chat-delete-confirm]')!.click();
		await vi.waitFor(() => expect(h.persistSessionDeleted).toHaveBeenCalledOnce());
		expect(h.stopSession).toHaveBeenCalledTimes(2);
		expect(h.stopSession).toHaveBeenNthCalledWith(1, 'background');
		expect(h.stopSession).toHaveBeenNthCalledWith(2, 'background');
	});

		it('does not stop or delete when the user cancels confirmation', () => {
			const h = setup();
			h.controller.openDeleteDialog('active');
			h.root.querySelector<HTMLButtonElement>('[data-chat-delete-cancel]')!.click();
			expect(h.stopSession).not.toHaveBeenCalled();
			expect(h.sessions.map((item) => item.id)).toEqual(['active', 'background']);
			expect(h.persistSessionDeleted).not.toHaveBeenCalled();
		});

		it('deletes idle sessions synchronously without calling stopSession', () => {
			const onSessionDeleted = vi.fn();
			const h = setup({ isSessionBusy: () => false, onSessionDeleted });
			h.controller.openDeleteDialog('background');
			h.root.querySelector<HTMLButtonElement>('[data-chat-delete-confirm]')!.click();
			expect(h.stopSession).not.toHaveBeenCalled();
			expect(h.persistSessionDeleted).toHaveBeenCalledOnce();
			expect(onSessionDeleted).toHaveBeenCalledWith('background');
			expect(h.sessions.map((item) => item.id)).toEqual(['active']);
		});

		it('allows renaming a running session without stopping it', () => {
			const persistSessionRenamed = vi.fn();
			const h = setup({
				isSessionBusy: () => true,
				persistence: {
					persistActiveSession: vi.fn(),
					persistSessionCreated: vi.fn(),
					persistSessionDeleted: vi.fn(),
					persistSessionRenamed,
				},
			});
			h.controller.openRenameDialog('active');
			const input = h.root.querySelector<HTMLInputElement>('[data-chat-rename-input]')!;
			expect(input).not.toBeNull();
			input.value = '运行中的新名称';
			h.root.querySelector<HTMLFormElement>('[data-chat-rename-form]')!.dispatchEvent(new Event('submit', { cancelable: true }));
			expect(h.stopSession).not.toHaveBeenCalled();
			expect(persistSessionRenamed).toHaveBeenCalledOnce();
			expect(h.sessions[0]?.title).toBe('运行中的新名称');
		});
	});
