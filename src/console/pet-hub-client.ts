import { invoke } from "@tauri-apps/api/core";
import type { InstallJobSummary } from "../suite/pet-install-job-client";
import { isSupportedZpetPackageVersion, ZPET_PACKAGE_LIMITS } from "../suite/pet-suite-package-format";

export interface PetHubPet {
	id: string;
	name: string;
	author: string;
	description: string;
	tags: string[];
	releaseId: string;
	sha256: string;
	hashes: string[];
	sizeBytes: number;
	previews: { position: number; slot: string }[];
}

export interface PetHubClient {
	catalog(): Promise<PetHubPet[]>;
	preview(releaseId: string, position: number): Promise<string>;
	install(petId: string, releaseId: string, operationId: string): Promise<InstallJobSummary>;
}

const MAX_PAGES = 10;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, limit = 80): string {
	return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function parsePreviews(value: unknown): PetHubPet["previews"] {
	const slots = new Map<number, string>();
	if (Array.isArray(value)) {
		for (const item of value) {
			if (!isRecord(item)) continue;
			const position = item.position;
			if (typeof position === "number" && Number.isInteger(position) && position >= 0 && position < 6) {
				slots.set(position, text(item.slot));
			}
		}
	}
	return [...slots].sort(([a], [b]) => a - b).map(([position, slot]) => ({ position, slot }));
}

function parsePet(value: unknown): PetHubPet | null {
	if (!isRecord(value) || value.status !== "published" || !Array.isArray(value.releases)) return null;
	const { id, tags } = value;
	const name = text(value.name);
	if (!name || typeof id !== "string" || !UUID.test(id)) return null;

	// 官网按发布时间倒序返回。旧版摘要也可识别本机副本，但只提供兼容的发行下载。
	const hashes = new Set<string>();
	let selected: Pick<PetHubPet, "releaseId" | "sizeBytes" | "sha256" | "previews"> | undefined;
	for (const release of value.releases) {
		if (!isRecord(release) || release.status !== "published") continue;
		const { id: releaseId, sha256, size_bytes: sizeBytes } = release;
		if (typeof releaseId !== "string" || !UUID.test(releaseId)
			|| typeof sha256 !== "string" || !SHA256.test(sha256)) continue;
		hashes.add(sha256.toLowerCase());
		if (selected || !isSupportedZpetPackageVersion(release.manifest_version)
			|| typeof sizeBytes !== "number" || !Number.isSafeInteger(sizeBytes)
			|| sizeBytes < 1 || sizeBytes > ZPET_PACKAGE_LIMITS.archiveMaxBytes) continue;
		selected = { releaseId, sizeBytes, sha256: sha256.toLowerCase(), previews: parsePreviews(release.previews) };
	}
	if (!selected) return null;
	return {
		id, name, ...selected, hashes: [...hashes],
		author: text(value.author),
		description: text(value.description, ZPET_PACKAGE_LIMITS.metadataDescriptionMaxLength),
		tags: Array.isArray(tags) ? tags.slice(0, 16).map((tag) => text(tag, 40)).filter(Boolean) : [],
	};
}

export function createPetHubClient(
	call: (command: string, args: Record<string, unknown>) => Promise<unknown> = invoke,
): PetHubClient {
	return {
		async catalog() {
			const pets = new Map<string, PetHubPet>();
			for (let page = 1; page <= MAX_PAGES; page++) {
				const result = await call("pet_hub_catalog", { page });
				if (!isRecord(result) || result.error != null || !Array.isArray(result.data)
					|| !isRecord(result.meta) || result.meta.page !== page
					|| result.meta.page_size !== 100 || result.data.length > 100
					|| typeof result.meta.total !== "number" || !Number.isSafeInteger(result.meta.total)
					|| result.meta.total < 0) throw new Error("hub-invalid-response");
				for (const entry of result.data) {
					const pet = parsePet(entry);
					if (pet && !pets.has(pet.id)) pets.set(pet.id, pet);
				}
				if (result.data.length === 0 || page * result.meta.page_size >= result.meta.total) break;
			}
			return [...pets.values()];
		},
		async preview(releaseId, position) {
			const url = await call("pet_hub_preview", { releaseId, position });
			if (typeof url !== "string" || !/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(url)) {
				throw new Error("hub-invalid-response");
			}
			return url;
		},
		install: (petId, releaseId, operationId) =>
			call("pet_hub_install", { petId, releaseId, operationId }) as Promise<InstallJobSummary>,
	};
}
