import { mountPetLabApp } from "../lab/app";

export async function mountLabView(root: HTMLElement): Promise<void> {
	await mountPetLabApp(root);
}
