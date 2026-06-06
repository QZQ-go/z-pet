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
	it('defaults to classic without URL or stored selection', () => {
		expect(resolvePetChatLayoutVariant({ search: '', storage: null })).toBe(
			DEFAULT_PET_CHAT_LAYOUT_VARIANT,
		);
	});

	it('accepts the classic URL variant and persists it', () => {
		const storage = createMemoryStorage();

		expect(resolvePetChatLayoutVariant({ search: '?chatLayout=classic', storage })).toBe('classic');
		expect(storage.values.get(PET_CHAT_LAYOUT_STORAGE_KEY)).toBe('classic');
	});

	it('uses the stored variant when the URL does not specify one', () => {
		expect(resolvePetChatLayoutVariant({
			search: '?view=chat',
			storage: createMemoryStorage('classic'),
		})).toBe('classic');
	});

	it('falls back to classic for unknown URL variants', () => {
		expect(resolvePetChatLayoutVariant({
			search: '?chatLayout=unknown',
			storage: createMemoryStorage('classic'),
		})).toBe('classic');
	});

	it('ignores storage read failures', () => {
		expect(resolvePetChatLayoutVariant({
			search: '',
			storage: {
				getItem() {
					throw new Error('storage-blocked');
				},
			},
		})).toBe('classic');
	});

	it('recognizes supported variants', () => {
		expect(isPetChatLayoutVariant('classic')).toBe(true);
		expect(isPetChatLayoutVariant('floating')).toBe(false);
		expect(isPetChatLayoutVariant(null)).toBe(false);
	});
});
