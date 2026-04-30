# Installed Asset Store Foundation Design

> 日期：2026-04-27
> 状态：draft-for-implementation
> 来源架构：`docs/architecture/assets/pet-suite-package-and-asset-store.md`

## 背景

`docs/architecture/assets/pet-suite-package-and-asset-store.md` 已经把桌宠套组素材分成 `system` 与 `user` 两类稳定引用。当前代码中，`src/pet-asset-registry.ts` 已能把 `SuiteAssetRef` 解析成 runtime-facing URL，`src/pet-preferences.ts` 也已经保存 `appearanceRefs` 并提供 suite package 的基础导入导出函数。

但现状里 `installedAssetRegistry` 仍只是 resolver 的调用参数，没有真实的本机 user asset registry 数据结构。也就是说，代码已经知道“如何消费 user asset ref”，但还没有稳定表达“本机已安装了哪些 user asset，以及它们如何变成可加载 URL”。

本轮设计目标是补上这条中间层，为后续 `.zpet` reader/writer、Tauri app data 落盘和导入 staging 做准备。

## 目标

本轮落地一个最小、纯 TypeScript、可单元测试的 installed asset store foundation：

1. 定义 installed user asset index 的数据结构。
2. 约束 user asset id、相对路径、mime、size、sha256 等可恢复事实。
3. 从 installed asset index 构建现有 resolver 可消费的 `AssetRegistry`。
4. 保持 runtime、image manager、console UI 不直接理解 asset store。
5. 同步架构文档中的当前代码位置。

## 非目标

本轮不实现：

- `.zpet` zip 容器读写。
- Tauri `AppLocalData` 文件系统安装、删除或原子移动。
- 文件选择、拖拽、控制台导入导出按钮。
- 图片真实文件头、尺寸、hash 计算与安全校验。
- 引用计数和垃圾回收策略。

这些能力会在本层稳定后继续接入，避免一次性把 package I/O、native FS、UI 和 resolver 绑成大块胶水。

## 推荐方案

新增 `src/pet-installed-asset-store.ts` 作为 installed user asset registry 的纯数据边界。

该模块不读写磁盘，只负责整理、校验和投影数据：

```text
InstalledAssetStoreIndex
  -> sanitizeInstalledAssetStoreIndex()
  -> buildInstalledUserAssetRegistry()
  -> resolveSuiteAppearanceSources(..., installedRegistry)
```

这样既能承接当前 `src/pet-asset-registry.ts` 的 resolver，又不会提前承诺具体 Tauri 文件系统 API。

## 数据模型

核心模型建议如下：

```ts
interface InstalledAssetStoreIndex {
  version: 1;
  assets: InstalledUserAssetEntry[];
}

interface InstalledUserAssetEntry {
  assetId: string;
  src: string;
  hitTestSrc?: string;
  originalName?: string;
  mime: "image/png" | "image/webp";
  size: number;
  sha256?: string;
  source: "upload" | "imported";
  packageId?: string;
}
```

其中：

- `assetId` 是本机稳定逻辑 ID，应形如 `user:upload/<id>` 或 `user:imported/<package-id>/<asset-id>`。
- `src` / `hitTestSrc` 在本轮先表示 resolver 可加载的 runtime URL 或后续由 Tauri 转换后的 webview URL；它们不能是 portable suite package 的事实来源。
- `mime` 先收窄到 `image/png` 与 `image/webp`，与架构文档的 portable package 白名单一致。
- `sha256` 本轮可选，因为当前不做真实文件读取；后续导入 staging 层必须在安装前计算并校验。
- `packageId` 仅用于 imported asset pack 的来源追踪，不参与 runtime 投影。

## 模块职责

`src/pet-installed-asset-store.ts` 负责：

- 提供 `DEFAULT_INSTALLED_ASSET_STORE_INDEX`。
- 提供 `sanitizeInstalledAssetStoreIndex(value)`，保证外部输入不会把非法 entry 带入 resolver。
- 提供 `buildInstalledUserAssetRegistry(index)`，输出现有 `AssetRegistry` 兼容结构。
- 提供轻量 helper，例如 `isUserAssetId()`、`isSupportedInstalledAssetMime()`。

它不负责：

- 读取 zip 或 manifest。
- 将 package asset ref 重写为 user asset ref。
- 写入 `PetSuiteLibrary`。
- 调用 Tauri FS 或 `convertFileSrc()`。
- 决定 UI 文案和导入反馈。

## 与现有模块的关系

- `src/pet-asset-registry.ts` 继续负责 system/user ref 的统一解析，不保存 installed index。
- `src/pet-preferences.ts` 继续保存 suite facts 和 `SuiteAssetRef`，不保存图片内容。
- `src/pet-preferences-service.ts` 继续负责 suite CRUD 与 active suite 投影，不直接读写 package。
- `src/pet-image-manager.ts` 继续只消费 runtime-facing `PetAppearanceConfig`。
- `src/pet-console-app.ts` 本轮不改 UI，避免入口先于底层边界稳定。

## 测试策略

新增 `src/pet-installed-asset-store.test.ts`，覆盖：

1. 默认 index 是 version 1 且 assets 为空。
2. sanitize 会丢弃非法 asset id、非法 mime、非正数 size、缺失 src 的 entry。
3. sanitize 会保留合法 upload 与 imported asset entry。
4. registry builder 会生成 `AssetRegistry`，并保留 `src` / `hitTestSrc`。
5. 与 `resolveSuiteAppearanceSources()` 组合时，`{ type: "user" }` ref 能解析为 runtime URL。
6. 缺失 user asset 时仍按现有 resolver fallback 规则安全退回。

## 后续扩展点

本轮完成后，下一步可以顺序接入：

1. `.zpet` manifest reader/writer：把 package asset ref 与 manifest assets schema 独立出来。
2. Tauri app data installed store：把 installed index 和真实文件写入 `AppLocalData/pet-assets/`。
3. 导入 staging：校验 zip 路径、mime、size、sha256 后再安装。
4. 控制台入口：在底层链路可验证后增加导入/导出按钮。

## 自检

- 没有把 package I/O、native FS 和 UI 放入同一轮实现。
- 没有要求 runtime、image manager 或 renderer 理解 asset store。
- 没有把本机私有路径作为 portable package 事实。
- 没有引入未定义的长期 schema 版本策略；本轮只定义 installed index version 1。
- 本轮产物可以通过单元测试验证，不依赖真实 Tauri 环境。
