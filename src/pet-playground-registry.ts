import { petPlaygroundGalleryImageDetailWindowDemo } from './pet-playground-gallery-image-detail-window-demo';

export interface PetPlaygroundDemoDefinition {
	id: string;
	label: string;
	description: string;
	render(): string;
	setup(container: HTMLElement): () => void;
}

export const PET_PLAYGROUND_DEFAULT_DEMO_ID = 'starter-counter';

export const PET_PLAYGROUND_DEMOS: PetPlaygroundDemoDefinition[] = [
	{
		id: PET_PLAYGROUND_DEFAULT_DEMO_ID,
		label: 'Starter Counter',
		description: 'A tiny local-state demo that proves the playground registry and stage work.',
		render: () => `
			<section class="pet-playground-demo" data-playground-demo-root>
				<p class="pet-playground-demo__eyebrow">Starter demo</p>
				<h2 class="pet-playground-demo__title">Local counter</h2>
				<p class="pet-playground-demo__copy">This starter keeps all state inside the playground page.</p>
				<div class="pet-playground-demo__card">
					<p class="pet-playground-demo__value" data-playground-counter-value>0</p>
					<button class="pet-playground-demo__button" type="button" data-playground-counter-increment>Increment</button>
				</div>
			</section>
		`.trim(),
		setup: (container) => {
			const value = container.querySelector<HTMLElement>('[data-playground-counter-value]');
			const button = container.querySelector<HTMLButtonElement>('[data-playground-counter-increment]');

			if (!value || !button) {
				throw new Error('Starter playground demo failed to mount');
			}

			let count = 0;
			const handleClick = (): void => {
				count += 1;
				value.textContent = String(count);
			};

			button.addEventListener('click', handleClick);

			return () => {
				button.removeEventListener('click', handleClick);
			};
		},
	},
	petPlaygroundGalleryImageDetailWindowDemo,
];

export function getPetPlaygroundDemoById(id: string | null): PetPlaygroundDemoDefinition | undefined {
	if (!id) {
		return undefined;
	}

	return PET_PLAYGROUND_DEMOS.find((demo) => demo.id === id);
}
