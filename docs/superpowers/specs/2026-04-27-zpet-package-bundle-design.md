# Zpet Package Bundle Design

> 日期：2026-04-27
> 状态：draft-for-review
> 来源架构：`docs/architecture/assets/pet-suite-package-and-asset-store.md`

## 背景

当前 `Pet Suite Package / Asset Store` 主线已经完成三层纯数据基础：

1. `src/pet-preferences.ts` 保存 suite facts 与 `SuiteAssetRef`。
2. `src/pet-installed-asset-store.ts` 表达本机 installed user asset index，并能投影成 resolver registry。
3. `src/pet-suite-package-manifest.ts` 表达 portable `.zpet` 的 `manifest.json`，校验 package asset refs、包内相对路径、mime、sha256 与 size。

但 `.zpet` manifest 仍然只是 manifest 自身的 schema 边界。下一步需要补上 manifest 与“包内素材内容”之间的纯 TypeScript 一致性层，作为后续 zip reader/writer、import staging 和 app data asset store 安装的前置基础。

## 目标

本轮新增一个纯 TypeScript `PetSuitePackageBundle` 边界，用来表达一份 portable package 在内存中的最小可验证形态：

```text
PetSuitePackageManifest
  + package asset payload metadata/content handle
  -> PetSuitePackageBundle
```

该层要保证：

- manifest 中出现的每个 `{ type: "package" }` ref 都有对应 asset entry。
- package asset entry 有对应 payload。
- payload 的 path、mime、sha256、size 与 manifest assets 表一致。
- system refs 不要求 package asset payload。
- bundle 不携带本机私有路径、runtime URL、Tauri staging 路径或 UI 状态。

## 非目标

本轮不实现：

- zip 容器读写。
- Tauri `AppLocalData` 写入、删除、原子移动或 `convertFileSrc()`。
- 真实图片文件头、尺寸读取或 hash 计算。
- package asset ref 到本机 `user:*` asset ref 的重写。
- suite library 写入。
- 控制台导入/导出按钮。

这些能力依赖 bundle 边界稳定后再接入，避免把 package I/O、native FS、安装策略和 UI 混成一个不可测试的大块。

## 推荐方案

新增 `src/pet-suite-package-bundle.ts`，只处理内存中的 manifest 与 package asset payload 描述。

建议核心类型：

```ts
interface PetSuitePackageAssetPayload {
  path: string;
  mime: "image/png" | "image/webp";
  sha256: string;
  size: number;
  bytes: Uint8Array;
}

interface PetSuitePackageBundle {
  manifest: PetSuitePackageManifest;
  assets: Record<string, PetSuitePackageAssetPayload>;
}
```

`bytes` 在本轮只作为内存 payload，不代表文件系统路径。后续 zip reader 可以把 zip entry 读成 `Uint8Array` 后交给本模块校验；zip writer 可以从 bundle 中取出 manifest 与 assets 写入容器。

## 模块职责

`src/pet-suite-package-bundle.ts` 负责：

- `createPetSuitePackageBundle(manifest, assets)`：校验 manifest 与 payload 一致后返回 bundle，否则返回 `null`。
- `listPackageAssetRefs(manifest)`：列出 suite 实际引用的 package asset ids。
- `validatePackageAssetPayload(assetMeta, payload)`：确认 path、mime、sha256、size 与 payload 描述一致。
- 拒绝 manifest 未引用的多余 payload。当前架构要求 suite export 只打包当前 suite 实际使用的 user assets，因此本层默认不允许“图库里有但 suite 没用”的素材混入 bundle。

它不负责：

- 读取 zip 或文件系统。
- 计算 sha256。
- 判断图片尺寸。
- 安装文件到 app data。
- 改写 suite library。

## 数据流

导出方向的长期数据流会是：

```text
active PetSuite
  -> PetSuitePackageManifest
  -> collect user asset payloads from installed asset store
  -> PetSuitePackageBundle
  -> zip writer
```

导入方向的长期数据流会是：

```text
zip reader
  -> PetSuitePackageManifest + payloads
  -> PetSuitePackageBundle
  -> import staging validation
  -> app data asset store install
  -> rewrite package refs to user refs
  -> importPetSuitePackage / suite library append
```

本轮只落地中间的 `PetSuitePackageBundle`，不越界到 zip 或 app data。

## 错误处理

本层保持和 manifest 边界一致的安全失败策略：输入不满足约束时返回 `null`，不抛出面向用户的错误文案。

后续 UI 或 import staging 可以把失败原因映射为用户可读提示，例如“套组文件无法识别”或“套组素材损坏”。本层只负责做 deterministic validation。

## 测试策略

新增 `src/pet-suite-package-bundle.test.ts`，覆盖：

1. happy path：manifest 中一个 package ref + 一个匹配 payload，可以创建 bundle。
2. system refs 不要求 payload。
3. manifest 引用缺失 payload 时返回 `null`。
4. payload 多于实际 package refs 时返回 `null`。
5. path / mime / sha256 / size 任一不匹配时返回 `null`。
6. payload bytes 长度与 size 不一致时返回 `null`。
7. `listPackageAssetRefs()` 只列出 `{ type: "package" }` refs，不列 system refs。

## 后续扩展点

本轮完成后，下一步可以顺序推进：

1. zip reader/writer：把 `.zpet` 容器解析成 manifest JSON 与 payload bytes，并从 bundle 写回 zip。
2. import staging：校验 zip 条目路径、数量、总大小、单文件大小、hash 与 mime/header。
3. app data asset store：安装 payload 到 `AppLocalData/pet-assets/imported/<pack-id>/`，生成本机 `user:imported/...` ids。
4. suite import：把 package refs 重写成本机 user refs，并追加 imported suite。

## 自检

- 设计只新增纯 TypeScript bundle 边界，没有引入 zip、Tauri、UI 或文件系统。
- 设计延续了架构文档中“只打包当前 suite 实际使用素材”的 invariant。
- system refs 与 package refs 的职责区分明确：system refs 依赖内置 registry，package refs 才需要 bundle payload。
- 返回 `null` 的失败策略与当前 manifest sanitizer 风格一致。
- 下一步实现可以通过单元测试验证，不依赖真实桌面环境。
