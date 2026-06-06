import { describe, expect, it } from 'vitest';
import {
	DEFAULT_PET_CHAT_LAYOUT_VARIANT,
	isPetChatLayoutVariant,
	PET_CHAT_LAYOUT_STORAGE_KEY,
	resolvePetChatLayoutVariant,
} from './pet-chat-layout-variant';

function createMemoryStorage(initialValue?: string) {
	const values = new Map<string, string>();
	if (initialValue !== undefined) {
		values.set(PET_CHAT_LAYOUT_STORAGE_KEY, initialValue);
	}

	return {
		values,
		getItem(key: string) {
			return values.get(key) ?? null;
		},
		setItem(key: string, value: string) {
			values.set(key, value);
		},
	};
}

describe('pet chat layout variant', () => {
	it('defaults to rail-stage without URL or stored selection', () => {
		expect(resolvePetChatLayoutVariant({ search: '', storage: null })).toBe(
			DEFAULT_PET_CHAT_LAYOUT_VARIANT,
		);
	});

	it('accepts the classic URL variant and persists it', () => {
		const storage = createMemoryStorage();

		expect(resolvePetChatLayoutVariant({ search: '?chatLayout=classic', storage })).toBe('classic');
		expect(storage.values.get(PET_CHAT_LAYOUT_STORAGE_KEY)).toBe('classic');
	});

	it('accepts the rail-stage URL variant and persists it', () => {
		const storage = createMemoryStorage();

		expect(resolvePetChatLayoutVariant({ search: '?chatLayout=rail-stage', storage })).toBe('rail-stage');
		expect(storage.values.get(PET_CHAT_LAYOUT_STORAGE_KEY)).toBe('rail-stage');
	});

	it('uses the stored variant when the URL does not specify one', () => {
		expect(resolvePetChatLayoutVariant({
			search: '?view=chat',
			storage: createMemoryStorage('rail-stage'),
		})).toBe('rail-stage');
	});

	it('falls back to the default rail-stage layout for unknown URL variants', () => {
		expect(resolvePetChatLayoutVariant({
			search: '?chatLayout=unknown',
			storage: createMemoryStorage('classic'),
		})).toBe('rail-stage');
	});

	it('ignores storage read failures', () => {
		expect(resolvePetChatLayoutVariant({
			search: '',
			storage: {
				getItem() {
					throw new Error('storage-blocked');
				},
			},
		})).toBe('rail-stage');
	});

	it('recognizes supported variants', () => {
		expect(isPetChatLayoutVariant('classic')).toBe(true);
		expect(isPetChatLayoutVariant('rail-stage')).toBe(true);
		expect(isPetChatLayoutVariant('floating')).toBe(false);
		expect(isPetChatLayoutVariant(null)).toBe(false);
	});
});
