export async function mountPlaygroundView(root: HTMLElement): Promise<void> {
	const { mountPetPlaygroundApp } = await import("../pet-playground-app");

	mountPetPlaygroundApp(root);
}
