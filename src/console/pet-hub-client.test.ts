import { describe, expect, it, vi } from "vitest";
import { createPetHubClient } from "./pet-hub-client";

const release = {
	id: "bbdf23c4-1415-470e-8ec3-99a8e10f3162",
	status: "published",
	sha256: "A".repeat(64),
	manifest_version: 3,
	size_bytes: 2000,
	previews: [{ position: 1, slot: null }, { position: 0, slot: "idle" }, { position: 6 }, null],
};
const pet = {
	id: "9351a286-95af-4e74-b78b-53ec88be23af",
	status: "published",
	name: " 山团团 ",
	tags: ["原创", null, 0],
	releases: [release],
};
const catalogPage = (data: unknown[], page = 1, total = data.length) =>
	({ data, meta: { page, page_size: 100, total }, error: null });

describe("官方桌宠目录", () => {
	it("按发布顺序选取首个兼容版本，保留各已发布版本摘要以识别本机副本", async () => {
		const clipRelease = {
			...release, id: "ba9687b0-e299-48f3-a009-e071e5269c02", manifest_version: 4,
			sha256: "F".repeat(64),
		};
		const releases = [
			{ ...release, status: "withdrawn", sha256: "d".repeat(64) },
			{ ...release, manifest_version: 5, sha256: "e".repeat(64) },
			clipRelease,
			release,
		];
		const imagePet = { ...pet, id: "9751a286-95af-4e74-b78b-53ec88be23af" };
		const client = createPetHubClient(async () => catalogPage([{ ...pet, releases }, imagePet]));
		await expect(client.catalog()).resolves.toMatchObject([
			{
				id: pet.id, name: "山团团", author: "", description: "", tags: ["原创"],
				releaseId: clipRelease.id, sizeBytes: 2000, sha256: "f".repeat(64),
				hashes: ["e".repeat(64), "f".repeat(64), "a".repeat(64)],
				previews: [{ position: 0, slot: "idle" }, { position: 1, slot: "" }],
			},
			{ id: imagePet.id, releaseId: release.id, sha256: "a".repeat(64) },
		]);
	});

	it("丢弃未上架、不兼容或损坏的条目，跨页按作品去重", async () => {
		const data = [
			null, { ...pet, status: "draft" }, { ...pet, id: "../" }, { ...pet, releases: [
				{ ...release, status: "draft" }, { ...release, manifest_version: 2 },
				{ ...release, manifest_version: 5 }, { ...release, manifest_version: "4" },
				{ ...release, size_bytes: 0 }, { ...release, size_bytes: 100_000_000 },
				{ ...release, sha256: "bad" }, null,
			] },
			pet,
		];
		const nextPet = { ...pet, id: "9751a286-95af-4e74-b78b-53ec88be23af" };
		const call = vi.fn().mockResolvedValueOnce(catalogPage(data, 1, 102))
			.mockResolvedValueOnce(catalogPage([pet, nextPet], 2, 102));
		const entries = await createPetHubClient(call).catalog();
		expect(entries.map((entry) => entry.id)).toEqual([pet.id, nextPet.id]);
		expect(call.mock.calls).toEqual([["pet_hub_catalog", { page: 1 }], ["pet_hub_catalog", { page: 2 }]]);
	});

	it("区分空目录与无效响应，限制翻页次数", async () => {
		await expect(createPetHubClient(async () => catalogPage([])).catalog()).resolves.toEqual([]);
		await expect(createPetHubClient(async () => catalogPage([], 2)).catalog()).rejects.toThrow("hub-invalid-response");
		const call = vi.fn(async (_command, { page }) => catalogPage([pet], page, 100_000));
		await createPetHubClient(call).catalog();
		expect(call).toHaveBeenCalledTimes(10);
	});

	it("预览只接收原生返回的静态图片，安装只传三项身份", async () => {
		const image = "data:image/webp;base64,AAAA";
		const job = { operationId: "install-1", status: "received" };
		const call = vi.fn().mockResolvedValueOnce(image).mockResolvedValueOnce(job)
			.mockResolvedValueOnce("https://example.com/preview.png");
		const client = createPetHubClient(call);
		await expect(client.preview(release.id, 1)).resolves.toBe(image);
		expect(call).toHaveBeenCalledWith("pet_hub_preview", { releaseId: release.id, position: 1 });
		await expect(client.install(pet.id, release.id, job.operationId)).resolves.toBe(job);
		expect(call).toHaveBeenCalledWith("pet_hub_install", { petId: pet.id, releaseId: release.id, operationId: job.operationId });
		await expect(client.preview(release.id, 0)).rejects.toThrow("hub-invalid-response");
	});
});
