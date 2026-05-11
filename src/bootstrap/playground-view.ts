export async function mountPlaygroundView(root: HTMLElement): Promise<void> {
	const { mountPetPlaygroundApp } = await import("../playground/pet-playground-app");

	mountPetPlaygroundApp(root);
}
