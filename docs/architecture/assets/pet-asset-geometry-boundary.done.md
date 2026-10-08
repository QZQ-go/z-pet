# Pet Asset Geometry Boundary

> 状态：done
> 维护人：qzq
> 最后更新：2026-09-24
> 更新触发：PetStageViewport 开始消费 visual bounds / geometry status，聊天 rail-stage 接入 idle 素材真实几何与 suite chatStage profile 变换

## 职责

`Pet Asset Geometry Boundary` 负责定义桌宠素材如何产出稳定的视觉几何事实，并让 runtime、hit-test 和 resize overlay 在不同图片套组下共享同一套可回退的几何结果。

它回答下面这些问题：

1. 图片尺寸、透明边界和 fallback frame 应该由哪一层负责。
2. 几何计算 pending、失败或素材损坏时，resize UI 如何继续可用。
3. system / user / imported asset 如何通过同一条解析链路进入几何计算。
4. 套组切换后如何刷新素材几何，同时保留本机 pet scale 与窗口状态。

它不负责定义图库 UI、完整 `.zpet` 导入导出流程、asset 删除引用计数、公开分享市场或套组管理视觉样式。

## 背景

甘雨套组切换后触发了一个通用问题：不同图片套组可能拥有不同尺寸、透明边界、加载时机和可读性。当前 resize overlay 曾经把「视觉几何不可用」解释成「隐藏 resize frame 和 actions」，导致用户进入调整大小后 UI 直接消失。

这不是单纯算法问题。透明边界计算本身是算法，但彻底修复涉及四个边界：

- asset registry 如何提供可加载素材。
- geometry resolver 如何计算、缓存和回退。
- resize overlay 如何消费几何状态。
- suite switching 如何只切换套组事实而不重置 local app state。

因此本问题应作为架构边界处理，而不是放入 `docs/learning/` 或临时历史计划。

## 长期目标

1. **Resize UI 永远可用**：几何 pending、计算失败、非透明图、超宽图、超高图都不能让保存、取消和 resize handles 消失。
2. **几何成为素材事实**：图片尺寸与透明边界应成为 runtime-facing asset 解析结果的一部分，而不是 resize overlay 的临时 DOM 副作用。
3. **套组切换不重置本机状态**：active suite 只改变素材、动作组与节奏投影；`localAppState.petScale` 和窗口策略继续属于本机应用状态。
4. **统一 asset 链路**：system、user、imported asset 都通过同一条 `slot -> asset snapshot -> geometry snapshot` 链路进入 runtime 和控制面。
5. **失败得安全**：缺失或损坏素材 fallback 到完整 subject frame 或默认素材，不让 UI 隐身。

## 当前链路

当前运行时视觉几何链路是：

```text
PetVisualSlot
  -> PetImageManager.resolveSnapshot(slot)
  -> { src, hitTestSrc }
  -> PetAssetGeometryResolver.resolve(hitTestSrc, alphaThreshold, stageBaseSize)
  -> PetAssetGeometrySnapshot
  -> PetVisualFrameController.applyGeometrySnapshot()
  -> CSS vars for resize overlay
```

主要代码位置：

- `src/asset-store/pet-asset-geometry.ts`：定义 `PetAssetGeometrySnapshot`、resolver 边界、ready geometry 内存 cache、runtime computed callback 与 fallback snapshot。
- `src/asset-store/pet-geometry.ts`：读取图片、计算 alpha bounds、计算 contained image rect，并保留 loader 层缓存。
- `src/asset-store/pet-visual-frame.ts`：把 geometry 写入 CSS vars，控制 pending / unavailable 状态。
- `src/runtime/pet-stage-viewport.ts`：消费 visual bounds ratio 与 visual geometry status，计算嵌入式舞台的 available rect、scale、subject frame、offset、visual rect、overflow 和 unfit reason；它不读取素材 URL、不查询 DOM、不直接解析图片。
- `src/runtime/pet-stage-diagnostics.ts`：记录 stage fit trace 与 layout health snapshot，用于验证 geometry fallback / ready 状态下 visual rect 是否仍在 viewport 内。
- `src/pet-app.ts`：在 mode、appearance、scale 变化后触发 visual bounds refresh。
- `src/asset-store/pet-image-manager.ts`：从 visual slot 解析当前 `src` / `hitTestSrc` snapshot。
- `src/asset-store/pet-asset-registry.ts`：把 suite refs 解析成 runtime-facing image URLs。
- `src/asset-store/pet-installed-asset-store.ts`、`src/asset-store/pet-app-data-asset-store.ts`、`src/asset-store/pet-app-data-asset-geometry.ts`：本机 user asset index、transparent bounds metadata、安装/导入阶段预计算与落盘回写边界。
- `src/state/pet-preferences.ts`、`src/state/pet-preferences-service.ts`：suite library、active suite projection 与 local app state 边界。

## 当前状态

- `PetAssetGeometrySnapshot` / resolver 已有运行时边界和显式 ready geometry 内存 cache；installed asset store 会持久化新安装 user asset 的 `imageSize`，并通过 installed asset registry 暴露给 resolver，作为 decode 失败时的 full-frame fallback 尺寸事实。
- geometry pending 状态仍由 `pet-visual-frame.ts` 在刷新请求期间设置；resolver 主要产出 ready / cached / fallback snapshot。
- `AssetRegistryEntry` 当前提供 `src` / `hitTestSrc` 和可选 `geometryMetadata.imageSize` / `geometryMetadata.transparentBounds`；透明 bounds metadata 必须携带 `imageSha256`、`alphaThreshold` 和 `algorithmVersion`，resolver 只消费匹配当前阈值与算法版本的记录。
- suite 切换后几何计算仍优先依赖可信 metadata 或 webview 即时读取图片；失败已通过 resolver full-frame fallback 兜底，并能复用导入时生成的 `imageSize` metadata。透明 bounds 的持久化 schema、消费、runtime 成功计算后的回填，以及安装/导入时预生成 bounds 均已建立。
- CSS 曾经把 geometry unavailable 与 resize actions 的可用性绑定在一起，这是错误边界；当前测试已固定 pending / fallback / failed 不隐藏 resize actions。
- Ganyu 中文文件名 gallery id 碰撞已单独收口：导入计划会为 gallery item id 和非绑定 user asset id 使用带 hash 的稳定 fragment，避免多个中文文件名归一成同一 ASCII 片段。

## 方案选择

### 方案 A：仅保留 resize fallback

维持当前最小修复：几何失败时使用 full-frame fallback，其他链路不动。

优点是改动小，风险低。缺点是 geometry 仍是 UI 临时能力，不同图片套组的尺寸、透明边界、缓存和诊断没有统一边界。

### 方案 B：几何边界优先（推荐）

新增明确的 asset geometry resolver / cache 边界，让 app 装配层拿到 `PetAssetGeometrySnapshot`。resize overlay 只消费 geometry snapshot：`ready` 使用精确 bounds，`fallback` 使用完整 frame，`pending` 保持上一帧或 fallback，但 UI 始终可操作。

优点是直接解决不同图片套组下 resize 稳定性，范围可控，不要求一次性完成完整 `.zpet` 流水线。

### 方案 C：完整资产链路一次性收口

同时推进 package manifest、installed asset store、geometry metadata、导入 staging、图库展示和 suite refs 全链路。

这是最终形态的一部分，但范围过大，容易把 resize、图库、导入导出和控制台 UI 混成一个大改，不适合作为当前问题的下一步。

长期采用方案 B，后续再逐步吸收方案 C 中的 asset metadata 能力。

## Geometry Snapshot

已引入稳定几何快照的初始运行时形态：

```ts
type PetAssetGeometryStatus = 'ready' | 'fallback' | 'pending' | 'failed';

interface PetAssetGeometrySnapshot {
  status: PetAssetGeometryStatus;
  imageUrl: string;
  alphaThreshold: number;
  geometry: PetVisualGeometry;
  source: 'computed' | 'cached' | 'metadata-cache' | 'metadata-fallback' | 'full-frame-fallback' | 'default-fallback';
}
```

约束：

- `ready` 表示真实图片尺寸和 alpha bounds 可用；它可以来自 runtime compute、resolver 内存 cache，或匹配当前算法版本 / alpha threshold / asset hash 的 persisted transparent bounds metadata。
- `fallback` 必须提供完整 subject frame geometry，控制面仍可继续操作；若 installed asset registry 提供 `imageSize` metadata，fallback 应保留真实图片宽高，只把 bounds 设为完整 frame。
- `pending` 不允许隐藏 resize UI；消费方应保留上一帧或使用 fallback。
- `failed` 是诊断状态，不直接决定 UI 隐藏。

`PetStageViewport` 消费的是 `geometry.bounds` 的 ratio 形状和 `status` 摘要，而不是图片 URL 或 resolver 内部来源。聊天 `rail-stage` 已接入当前 idle 素材的真实几何（ZP-2026-0075）：挂载先用 `DEFAULT_PET_VISUAL_GEOMETRY.bounds` fallback fit，随后通过 resolver（含 installed metadata cache）异步解析 idle 素材透明边界，ready 后先通过 `resolveContainedImageRect()` 把 source-image alpha bounds 映射到 320×440 subject frame（包含 `object-fit: contain` 的留白），再以 `geometry-update` reason 重算 fit；pending / failed / fallback 保持默认几何，不隐藏舞台。聊天侧参考几何固定为挂载时 idle 素材，动作切换不重算，避免舞台跳动；切换套组则以 suite ID 重建 runtime 和几何基线。CSS 保留算法给出的完整 frame 尺寸，允许透明画布越界，不用 max-width/max-height 二次压缩；floor 宽度取最终 visualRect。suite 级展示覆盖由 `PetSuite.chatStage` 在 `resolvePetStageViewportProfileLayout()` 中于 auto fit 之后应用。

## Geometry Resolver / Cache

Geometry resolver 的输入应至少包含：

```text
imageUrl + alphaThreshold + stageBaseSize + geometryAlgorithmVersion
```

缓存 key 必须包含 image URL、alpha threshold 和 geometry algorithm version，避免同一图片在不同阈值或算法版本下复用错误结果。当前 resolver 已拥有显式 ready geometry 内存 cache：首次成功解析返回 `source: 'computed'`，同 key 后续命中返回 `source: 'cached'`；fallback snapshot 不进入 ready cache，避免临时 decode 失败污染后续恢复。

installed asset store 已为新安装 asset 持久化 `imageSize`，并已支持可信 transparent bounds metadata：

```ts
interface InstalledAssetTransparentBounds {
  imageSha256: string;
  alphaThreshold: number;
  algorithmVersion: number;
  bounds: PetVisualBounds;
}
```

resolver 只在 `alphaThreshold` 与当前请求一致、`algorithmVersion` 与当前 resolver 算法版本一致、`imageSha256` 为合法 hash 且 registry 投影来自同一 asset hash 时消费该 metadata，并返回 `source: 'metadata-cache'`。当 runtime loader 成功计算出 `computed` geometry 时，resolver 会发出 computed event；`src/pet-app.ts` 根据当前 `hitTestSrc` 映射 installed asset id，`src/asset-store/pet-app-data-asset-store.ts` 再以现有 asset `sha256` 写回 transparent bounds metadata。安装/导入流程也会通过 `src/asset-store/pet-app-data-asset-geometry.ts` 预生成 bounds，减少首次运行时计算。

geometry metadata 不应直接成为 portable suite fact，除非它随 asset hash 和算法版本一起校验。否则跨设备导入后可能因为图片内容变化或算法升级产生失真。

## Resize Overlay 状态规则

resize overlay 的可见性只由 `isResizeEditing` 决定。geometry 状态只能影响框线精度，不能影响操作可用性。

规则：

- `isResizeEditing=false`：overlay hidden。
- `isResizeEditing=true && geometry.ready`：显示精确视觉框。
- `isResizeEditing=true && geometry.pending`：显示上一帧或 full-frame fallback，可标记为测量中，但不隐藏保存、取消和 handles。
- `isResizeEditing=true && geometry.failed/fallback`：显示 full-frame fallback，可选显示轻量提示，但不阻止拖拽、保存或取消。

CSS 不应通过 `data-visual-geometry-unavailable` 把 `.pet-resize-actions` 设为不可见或 `pointer-events: none`。这类状态只能影响框线精度或提示文案。

## 与 Image Manager / Asset Registry 的关系

`PetImageManager` 继续负责 `PetVisualSlot -> Resolved Appearance Snapshot`，不读取 suite library、package 或 asset store。

几何能力应在 app 装配层接入：

```text
imageManager.resolveSnapshot(slot)
  -> { src, hitTestSrc }
  -> geometryResolver.resolve(hitTestSrc, alphaThreshold)
  -> visualFrameController.applyGeometrySnapshot(snapshot)
```

这样 image manager 保持纯粹，runtime 仍只消费整理后的视觉配置，不理解导入文件或本机 asset store。

## 与 Suite Switching / Local App State 的关系

套组切换仍应走：

```text
preferencesService.setActiveSuiteId(suiteId)
  -> sanitizePetPreferences()
  -> active suite projected to runtime-facing appearance config
  -> imageManager.updateAppearance()
  -> geometryResolver refreshes current slot
```

切换 suite 不应改变：

- `localAppState.petScale`
- 当前窗口尺寸策略
- 本机窗口位置或布局
- 控制台临时草稿

如果新套组素材几何仍在 pending，resize overlay 使用 fallback 或上一帧，不等待图片完成加载才允许用户操作。

## 测试策略

后续实现必须覆盖：

1. `src/asset-store/pet-geometry.test.ts`：cache key 包含 alpha threshold，同一 URL 不同 threshold 不复用错误结果。
2. `src/asset-store/pet-visual-frame.test.ts`：pending / failed / fallback 不隐藏 resize actions。
3. `src/pet-app/visual-geometry.integration.test.ts`：custom asset geometry 返回 null 时，resize overlay 使用 full-frame ratios，保存和取消保持可见。
4. `src/pet-app/app.integration.test.ts`：切换 suite 后保留 `petScale`，并触发当前 slot 的 geometry refresh。
5. `src/asset-store/pet-asset-registry.test.ts`：system / user refs 均解析为 runtime-facing src / hitTestSrc，缺失 ref 不让 runtime 接触坏路径。
6. 单独任务：`src/suite/pet-ganyu-suite-import.test.ts` 覆盖中文文件名 id 唯一性，作为导入数据完整性修复，不耦合进 resize 几何改造。（历史路径：该测试随 ZP-2026-0111 退役临时导入通道一并删除；id 唯一性事实由打包工具链的 stable id 规则延续。）

## 实施阶段

### Phase 1：保持 full-frame fallback

保留当前最小修复：几何失败时回退完整 frame，不隐藏 resize 操作层。这是用户可用性的底线。

### Phase 2：抽出 Geometry Resolver（初始完成）

新增 geometry snapshot / resolver，修正 cache key，让 visual frame controller 消费 snapshot，而不是直接拥有 pending / unavailable 的业务语义。

当前完成范围：

- `src/asset-store/pet-asset-geometry.ts` 提供 resolver / snapshot / ready geometry 内存 cache / full-frame fallback。
- `src/asset-store/pet-visual-frame.ts` 消费 snapshot，并保留 `applyVisualGeometry()` 兼容入口。
- `src/pet-app.ts` 在装配层创建 resolver，并通过 `resolveGeometry()` 刷新当前 slot。

此阶段不包含 installed asset store metadata 持久化。

### Phase 3：接入 App 装配层（初始完成）

`src/pet-app.ts` 在 mode、appearance、scale 变化时刷新 geometry snapshot。pending 和 failed 不影响 resize 操作层。

### Phase 4：Asset Metadata 增强（完成）

installed asset store 先保存并消费 `imageSize` 与可信 `transparentBounds` schema。上传或导入 PNG / WebP asset 时复用现有 header 解析得到尺寸，并写入 installed asset index；index sanitize 会保留合法尺寸 metadata，丢弃坏 metadata，但继续兼容没有 `imageSize` 或 `transparentBounds` 的旧记录。

当前完成范围：

- `src/asset-store/pet-installed-asset-store.ts` 会把合法 `imageSize` 投影成 `AssetRegistryEntry.geometryMetadata.imageSize`。
- `src/asset-store/pet-installed-asset-store.ts` 会清洗并保留与 asset `sha256` 匹配的 `transparentBounds`，并投影成 `AssetRegistryEntry.geometryMetadata.transparentBounds`。
- `src/pet-app.ts` 在刷新当前 slot 几何时，根据 resolved `hitTestSrc` 从 installed asset registry 查找 metadata 并传给 resolver。
- `src/asset-store/pet-asset-geometry.ts` 在 metadata 的 `alphaThreshold` / `algorithmVersion` 匹配当前请求时，使用 persisted transparent bounds 生成 `metadata-cache` ready snapshot；在 runtime decode 失败或返回 `null` 时，使用 `imageSize` metadata 生成 `metadata-fallback` snapshot，bounds 仍是完整 frame；在 runtime 成功计算 bounds 时，通过 computed event 触发 app-data index 回写。
- `src/asset-store/pet-app-data-asset-store.ts` 提供 `persistAppDataAssetTransparentBounds()`，只为存在合法 `sha256` 的 installed user asset 写入 bounds；asset 缺失、缺少 hash、bounds 非法或写盘失败时安全 no-op。
- `src/asset-store/pet-app-data-asset-geometry.ts` 负责在安装/导入阶段调用 browser 几何 loader，并把成功结果回写到 app-data index。
- `src/suite/pet-suite-package-import.ts` 已在安装流程中接入预计算，优先在素材导入落盘时生成 transparent bounds。（历史：`pet-ganyu-suite-import.ts` / `pet-firefly-suite-import.ts` 两条临时导入链路也曾接入，随 ZP-2026-0111 退役删除。）

安装/导入时自动预生成 transparent bounds 已完成；`.zpet` 导入仍然只信任 package 内 manifest / asset 对应关系，不直接携带外部几何事实。

### Phase 5：导入数据完整性单独收口

已单独修复 Ganyu 中文文件名 gallery id 碰撞，避免和 resize 几何边界改造耦合。当时由历史路径 `src/suite/pet-ganyu-suite-import.test.ts` 覆盖 Ganyu source file name 生成的 gallery item id 与 asset id 唯一性；该测试随 ZP-2026-0111 退役临时导入通道删除，id 唯一性由 `.zpet` 打包工具链的 stable id 规则与导入侧 package manifest 索引延续。

## Invariants

- Resize 操作层不能因为素材几何 pending、失败或缺失而消失。
- Geometry fallback 是正常状态，不是异常 UI。
- Gallery 不拥有 suite switching 或 runtime geometry 的事实。
- Runtime 不读取 asset store、不理解 suite library、不消费 package 原始结构。
- Ganyu 只能作为回归样例，不能成为特殊分支。
- Suite 中记录稳定 asset refs；local app state 记录 pet scale 和窗口使用习惯。

## Related Docs

- `docs/architecture/assets/pet-image-manager-design.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/architecture/state/pet-suite-profile-boundary.done.md`
- `docs/architecture/runtime/pet-runtime.done.md`
- `docs/architecture/state/control-surface.done.md`
- `docs/issue/closed/2026-04-27-pet-suite-resize-geometry-fallback.md`
