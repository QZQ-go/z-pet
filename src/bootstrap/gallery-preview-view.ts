export async function mountGalleryPreviewView(root: HTMLElement): Promise<void> {
	const { mountPetGalleryPreviewApp } = await import("../pet-gallery-preview-app");

	mountPetGalleryPreviewApp(root);
}
