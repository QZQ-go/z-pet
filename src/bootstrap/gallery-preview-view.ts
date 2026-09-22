export async function mountGalleryPreviewView(root: HTMLElement): Promise<void> {
	const { mountPetGalleryPreviewApp } = await import("../gallery/pet-gallery-preview-app");

	await mountPetGalleryPreviewApp(root);
}
