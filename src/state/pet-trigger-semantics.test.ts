import { describe, expect, it } from 'vitest';
import { ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS } from '../console/action-editor-trigger-field';
import {
	PET_TRIGGER_SEMANTICS,
	PET_TRIGGER_TOKENS,
} from './pet-trigger-semantics';
import { PET_ACTION_WORKFLOW_TRIGGER_OPTIONS } from '../action-authoring/pet-action-orchestration-workflow-view-model';

describe('pet trigger semantics', () => {
	it('keeps the shared trigger token order stable', () => {
		expect(PET_TRIGGER_TOKENS).toEqual(
			PET_TRIGGER_SEMANTICS.map(({ token }) => token),
		);
		expect(PET_TRIGGER_TOKENS).toHaveLength(16);
	});

	it('uses the same labels in the editor and interaction blueprint', () => {
		const expected = PET_TRIGGER_SEMANTICS.map(({ token, label }) => ({
			token,
			label,
		}));

		expect(
			ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS.map(({ token, label }) => ({
				token,
				label,
			})),
		).toEqual(expected);
		expect(
			PET_ACTION_WORKFLOW_TRIGGER_OPTIONS.map(({ token, label }) => ({
				token,
				label,
			})),
		).toEqual(expected);
	});
});
