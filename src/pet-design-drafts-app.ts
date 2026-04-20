import { BUNDLED_SYSTEM_GALLERY_ITEMS } from './pet-bundled-assets';

interface DesignDraftPickerItem {
	id: string;
	label: string;
	imageSrc: string;
}

interface DesignDraftDefinition {
	id: 'apple-quiet' | 'floating-glass' | 'floating-glass-quiet-search';
	name: string;
	note: string;
	selectedItemId: string;
	items: DesignDraftPickerItem[];
}

type DesignDraftId = DesignDraftDefinition['id'];

const designDraftRootControllers = new WeakMap<HTMLElement, AbortController>();

function createDesignDraftPickerItem(itemId: string, label = ''): DesignDraftPickerItem {
	const bundledItem = BUNDLED_SYSTEM_GALLERY_ITEMS.find((item) => item.id === itemId);

	if (!bundledItem) {
		throw new Error(`Missing bundled gallery item for design draft: ${itemId}`);
	}

	return {
		id: bundledItem.id,
		label: label || bundledItem.title,
		imageSrc: bundledItem.src,
	};
}

const DESIGN_DRAFTS: DesignDraftDefinition[] = [
	{
		id: 'apple-quiet',
		name: 'Apple Quiet',
		note: 'Quiet baseline for a picker-first review pass with softer hierarchy.',
		selectedItemId: 'bundled-qxiaowu-idle',
		items: [
			createDesignDraftPickerItem('bundled-qxiaowu-idle', 'Quiet Idle'),
			createDesignDraftPickerItem('bundled-qxiaowu-rest-looking', 'Quiet Look'),
			createDesignDraftPickerItem('bundled-qxiaowu-rest-phone', 'Quiet Pause'),
		],
	},
	{
		id: 'floating-glass',
		name: 'Floating Glass',
		note: 'Same picker skeleton with a glass-leaning review hook for comparison.',
		selectedItemId: 'bundled-qxiaowu-expression-starry-eyes',
		items: [
			createDesignDraftPickerItem('bundled-qxiaowu-expression-starry-eyes', 'Glass Highlight'),
			createDesignDraftPickerItem('bundled-qxiaowu-working', 'Glass Motion'),
			createDesignDraftPickerItem('bundled-qxiaowu-feedback-phone-call', 'Glass Accent'),
		],
	},
	{
		id: 'floating-glass-quiet-search',
		name: 'Floating Glass · Quiet Search',
		note: 'Floating Glass panel treatment with the Apple Quiet search box for side-by-side review.',
		selectedItemId: 'bundled-qxiaowu-expression-starry-eyes',
		items: [
			createDesignDraftPickerItem('bundled-qxiaowu-expression-starry-eyes', 'Glass Highlight'),
			createDesignDraftPickerItem('bundled-qxiaowu-working', 'Glass Motion'),
			createDesignDraftPickerItem('bundled-qxiaowu-feedback-phone-call', 'Glass Accent'),
		],
	},
];

function resolveSelectedDraftItem(
	draft: DesignDraftDefinition,
	selectedItemId: string,
): DesignDraftPickerItem {
	const selectedItem = draft.items.find((item) => item.id === selectedItemId);

	if (!selectedItem) {
		throw new Error(
			`Selected design draft item "${selectedItemId}" was not found for "${draft.id}".`,
		);
	}

	return selectedItem;
}

function isDesignDraftId(value: string): value is DesignDraftId {
	return DESIGN_DRAFTS.some((draft) => draft.id === value);
}

function resolveDesignDraftDefinition(draftId: DesignDraftId): DesignDraftDefinition {
	const draft = DESIGN_DRAFTS.find((candidate) => candidate.id === draftId);

	if (!draft) {
		throw new Error(`Unknown design draft: ${draftId}`);
	}

	return draft;
}

function updateDraftSelectionMarkup(
	draftElement: HTMLElement,
	draft: DesignDraftDefinition,
	selectedItemId: string,
): void {
	const selectedItem = resolveSelectedDraftItem(draft, selectedItemId);
	const selectedItems = Array.from(
		draftElement.querySelectorAll<HTMLElement>('[data-design-draft-item]'),
	);

	selectedItems.forEach((itemElement) => {
		const isSelected = itemElement.dataset.designDraftItem === selectedItem.id;
		itemElement.dataset.selected = isSelected ? 'true' : 'false';
		itemElement.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
	});

	const selectedImage = draftElement.querySelector<HTMLImageElement>(
		'[data-design-draft-selected-image]',
	);
	const selectedLabel = draftElement.querySelector<HTMLElement>(
		'[data-design-draft-selected-label]',
	);

	if (!selectedImage || !selectedLabel) {
		throw new Error(`Design draft selection summary failed to mount for "${draft.id}".`);
	}

	selectedImage.src = selectedItem.imageSrc;
	selectedImage.alt = selectedItem.label;
	selectedLabel.textContent = selectedItem.label;
}

function renderDraftColumn(draft: DesignDraftDefinition, selectedItemId: string): string {
	const selectedItem = resolveSelectedDraftItem(draft, selectedItemId);
	const headingId = `design-draft-heading-${draft.id}`;

	const thumbnails = draft.items
		.map(
			(item) => `
				<button
					type="button"
					data-design-draft-thumbnail
					data-design-draft-item="${item.id}"
					data-selected="${item.id === selectedItem.id ? 'true' : 'false'}"
					aria-pressed="${item.id === selectedItem.id ? 'true' : 'false'}"
				>
					<img
						data-design-draft-thumbnail-image
						src="${item.imageSrc}"
						alt="${item.label}"
					/>
					<span data-design-draft-thumbnail-label>${item.label}</span>
				</button>
			`,
		)
		.join('');

	return `
		<section data-design-draft="${draft.id}" aria-labelledby="${headingId}">
			<header data-design-draft-header>
				<h2 id="${headingId}" data-design-draft-title>${draft.name}</h2>
				<p data-design-draft-note>${draft.note}</p>
			</header>
			<div data-design-draft-search-row>
				<label data-design-draft-search-label>
					<span data-design-draft-search-copy>Search</span>
					<input
						type="search"
						data-design-draft-search
						placeholder="Search poses"
						value=""
					/>
				</label>
			</div>
			<p data-design-draft-helper-copy>Use this static picker skeleton to review layout, copy, and selected-state visibility.</p>
			<div data-design-draft-thumbnails data-design-draft-grid>
				${thumbnails}
			</div>
			<div data-design-draft-selected>
				<strong data-design-draft-selected-heading>Selected</strong>
				<img
					data-design-draft-selected-image
					src="${selectedItem.imageSrc}"
					alt="${selectedItem.label}"
				/>
				<span data-design-draft-selected-label>${selectedItem.label}</span>
			</div>
		</section>
	`;
}

export function mountPetDesignDraftsApp(root: HTMLElement): () => void {
	designDraftRootControllers.get(root)?.abort();

	const selectedItemsByDraft = new Map<DesignDraftId, string>(
		DESIGN_DRAFTS.map((draft) => [draft.id, draft.selectedItemId]),
	);

	const render = (): void => {
		root.innerHTML = `
			<main data-design-drafts-root>
				<header data-design-drafts-header>
					<h1 data-design-drafts-title>Pet Design Drafts</h1>
					<p data-design-drafts-copy>
						Temporary internal review page for comparing three draft directions with the same picker skeleton.
					</p>
				</header>
				<div data-design-drafts-columns>
					${DESIGN_DRAFTS.map((draft) => renderDraftColumn(draft, selectedItemsByDraft.get(draft.id) ?? draft.selectedItemId)).join('')}
				</div>
			</main>
		`.trim();
	};

	document.title = 'Pet Design Drafts';
	render();

	const rootEventsController = new AbortController();
	designDraftRootControllers.set(root, rootEventsController);

	root.addEventListener('click', (event) => {
		const target = event.target;

		if (!(target instanceof Element)) {
			return;
		}

		const itemButton = target.closest<HTMLElement>('[data-design-draft-item]');

		if (!itemButton) {
			return;
		}

		const draftElement = itemButton.closest<HTMLElement>('[data-design-draft]');
		const draftId = draftElement?.dataset.designDraft;
		const itemId = itemButton.dataset.designDraftItem;

		if (!draftId || !itemId || !isDesignDraftId(draftId)) {
			return;
		}

		const draft = resolveDesignDraftDefinition(draftId);

		if (!draft.items.some((item) => item.id === itemId)) {
			return;
		}

		if (selectedItemsByDraft.get(draftId) === itemId) {
			return;
		}

		selectedItemsByDraft.set(draftId, itemId);
		updateDraftSelectionMarkup(draftElement, draft, itemId);
	}, { signal: rootEventsController.signal });

	return () => {
		rootEventsController.abort();
		designDraftRootControllers.delete(root);
	};
}
