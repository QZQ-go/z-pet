# Pet Image Manager Design

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-08（ZP-2026-0203：主窗口活动套组素材按需解析）
> 更新触发：补充主窗口活动套组素材按需解析与索引 revision 刷新边界
> Verified: 2026-12-08
> Code-Anchor: `src/bootstrap/default-pet-context.ts#resolveSuiteAssets`
> Code-Anchor: `src/asset-store/pet-image-manager.ts#createPetImageManager`
> Code-Anchor: `src/runtime/pet-hit-test.ts#createAlphaHitTester`

## 1. Purpose

这份文档用于定义 `z-pet` 中**桌宠图片管理器**的长期设计规范。

这里的“桌宠图片管理器”负责承接桌宠编排器输出的表演语义，并把它稳定解析成可渲染、可命中的图片结果。

它关注的是图片素材如何被抽象、组织、绑定和解析，使桌宠 UI 能稳定读取“外观结果”，而不是直接耦合到底层资源细节。

---

## 2. Scope

本文只约束以下内容：

- 图片层应提供哪些核心抽象
- 素材条目与语义槽位应如何解耦
- 渲染与 hit-test 应如何共享同一份图片事实来源
- 编排器输出的表演语义应如何映射到图片层输入

本文不负责：

- 业务状态机
- 动画时机与切换编排
- 管理面板的具体交互
- 持久化格式的最终落地方案

也就是说，本文不定义**行为决策**，只定义**行为结果如何映射成图片结果**。

---

## 3. Design Goals

### 3.1 Semantic Slots Must Stay Independent from Raw Assets

上层描述“当前要表达哪一种视觉语义”，图片管理器负责把这份语义解析成具体素材。

### 3.2 Rendering and Interaction Must Share One Source of Truth

显示图与 hit-test 图必须来自同一份配置和同一条解析链路。

### 3.3 Image Config Must Be Pure Data

图片配置应是稳定、可序列化、可替换的数据模型，不依赖 DOM 状态或某次切换中的临时变量。

### 3.4 Image Resolution Must Stay Downstream of Runtime Decisions

图片层只能承接编排器已经决定好的表演语义，不能反过来决定桌宠是否应该进入某种行为态。

---

## 4. Core Concepts

### 4.1 PetVisualSlot

`PetVisualSlot` 表示图片层中的语义槽位。

当前 `src/asset-store/pet-appearance.ts` 中 `PetVisualSlot = PetMode`，因此图片层槽位与 runtime mode 保持同一组语义：

- `idle`
- `working`
- `rest-phone`、`rest-tiptoe`、`rest-popsicle`、`rest-looking`
- `feedback-head-pat`、`feedback-shy`、`feedback-phone-call`、`feedback-thinking`
- `expression`、`expression-singing`、`expression-crying`、`expression-angry`、`expression-happy`、`expression-sleepy`、`expression-smug`、`expression-confused`

这不表示图片层拥有行为裁决权；它只表示当 runtime / orchestrator 已经选择某个 mode 后，图片层可以用同一个 token 解析对应视觉素材。

### 4.2 PetAssetKey

`PetAssetKey` 表示一个具体素材条目的稳定标识。

### 4.3 PetAssetEntry

`PetAssetEntry` 表示单个素材条目，至少包含：

- `key`
- `src`
- 可选 `hitTestSrc`

### 4.4 PetAppearanceConfig

图片层的核心配置对象，包含素材库与语义绑定表。

当前 `createDefaultPetAppearanceConfig()` 会为所有 `PetVisualSlot` 建立默认 asset 与 slot binding。`expression-*` 槽位有受控回退：具体 `expression-*` 没有独立素材时回退到 `expression`，`expression` 没有独立素材时回退到 `idle`。

### 4.5 Resolved Appearance Snapshot

图片层对消费方输出的，应是一个“已经解析完成的图片快照”，其中至少应包含：

- 当前显示图
- 当前 hit-test 图
- 当前结果来自哪个素材条目

WebView renderer 为每个 face 保存写入图片节点时的 resolved snapshot 副本，`getHitTestVisual()` 连同可见图片、revision 和翻牌状态交给 runtime。hit-test 必须直接消费这个快照；同 mode 的 material pool 可以更换素材，不能重新调用随机 resolver 后误用另一张素材的 alpha。raster cache 以 `assetKey + src + hitTestSrc` 为键，图片未加载完成或实际 `src` / `currentSrc` 与快照不符时按未命中处理。翻牌过渡保守穿透，完成后用当前 face 快照重新采样；坐标与失效策略见 [Pet Runtime](../runtime/pet-runtime.done.md#webview-透明像素命中与输入同步)。

---

## 5. Resolution Contract

图片读取链路应始终保持为：

`PetVisualSlot -> PetAssetKey -> PetAssetEntry -> Resolved Appearance Snapshot`

这条链路的含义是：

1. 编排器或其他上游传入语义槽位
2. 图片层通过绑定表找到素材 key
3. 图片层通过素材 key 取到素材条目
4. 图片层输出统一的图片快照给渲染与交互使用

当前实现中，`src/asset-store/pet-image-manager.ts` 仍只持有 `PetAppearanceConfig`，并通过 `resolveSnapshot(slot)` 输出 `{ slot, assetKey, src, hitTestSrc }`。它不读取 suite package、installed asset store、zip archive 或 Tauri 文件系统。

当素材来自套组或本机安装素材时，上游解析链路是：

```text
SuiteAppearanceRefs / action group assetRef
  -> SuiteAssetRef(system/user)
  -> AssetRegistryEntry lookup
  -> runtime-facing src / hitTestSrc
  -> PetAppearanceConfig
  -> Pet Image Manager snapshot
```

相关代码位置：

- `src/asset-store/pet-asset-registry.ts`：`AssetRegistryEntry`、`InstalledAssetRegistry`、内置 system asset registry 与 `SuiteAppearanceRefs` 解析
- `src/suite/pet-suite-asset-resolver.ts`：将 suite appearance refs 和 action group asset refs 投影成 runtime-facing image sources
- `src/asset-store/pet-installed-asset-store.ts`：把 app data asset store index 构造成 installed user asset registry

主桌宠窗口先读取已安装素材索引与用户偏好，再按活动套组的立绘、头像和动作素材引用解析运行时路径。路径解析结果写入同一个 registry 对象，偏好投影和图片管理器继续消费标准的 `{ assetKey, src, hitTestSrc }` 快照。套组切换会核对最新索引中被引用素材的几何身份，只刷新缺失或版本变化的条目；控制台等需要图库目录的窗口继续使用完整 registry 装配路径。索引未解析或单项文件失效时，偏好规范化和视觉槽位保留既有回退行为。

主窗口启动跳过全库路径解析和图库目录收敛写回。索引快照用于发现活动引用，未活动素材留待其套组首次激活时解析，因此大收藏不会带来整库的路径查询或启动后补扫。

Windows native renderer 也必须沿用同一条解析链路。native-renderer-frame-projection（2026-08-28 已剔除） 不绕过 image manager 读取本机路径或 suite package，而是用 `resolveSnapshot(slot)` 获得 runtime-facing `src` / `hitTestSrc`，再把它们整理成可提交给 native adapter 的 frame projection plan。frame projection 可以记录 `assetSrcKind`、action token、playback kind、frame count、duration、transition from / to token 和 hit-test threshold 等低敏 manifest，但 diagnostic manifest 不应包含真实 `src`、data URL 或本机绝对路径。这个 manifest 是 renderer cache / diagnostics 的运行时摘要，不是新的 suite 持久化格式。

native renderer frame projection 的职责是“把已解析视觉结果预烘焙成 native surface 可缓存帧计划”，不是新的图片管理器。图片层仍然只负责 slot 到 resolved snapshot 的事实；native adapter 负责缓存 / 提交帧，runtime 负责动作语义。`flip-handoff` 需要同时携带 source visual source 和 target visual source，例如 `idle -> working` 与 `working -> idle`，但这两个 visual source 仍来自同一 image manager / action group material resolution chain，不允许 native renderer 新增独立素材查找规则。`hitTestSrc` 与 alpha hit-test threshold 是 renderer 输入，不改变 image manager 的 resolved snapshot contract。若某个 action group 缺少可解析视觉源，projection 应失败并让装配层 fallback 到 WebView，而不是让 native renderer 自行猜测 fallback 图片。

---

## 6. Binding Rules

设计上必须允许：

- 一个槽位绑定到不同素材 key
- 多个槽位在必要时复用同一素材 key
- 新增素材 key 时不要求新增消费层分支

在与编排层协作时，还应允许：

- 当前同一行为语义在不同桌宠皮肤下绑定到不同素材 key
- 某个临时反馈语义先复用已有素材 key，再逐步替换成独立资源
- 新增行为语义时，优先通过扩展槽位和绑定完成，而不是要求上游直接改图片 `src`

---

## 7. Consumer Contract

所有消费图片层的模块都应遵守以下约束：

- 通过语义槽位请求图片结果
- 通过解析后的快照进行渲染和 hit-test
- 通过修改绑定关系表达“这类视觉现在换成另一份素材”

所有消费方都不应：

- 自己维护一份槽位到文件路径的映射
- 绕过图片层直接替换图片节点
- 单独为 hit-test 维护另一套资源绑定
- 为 native renderer 新建独立的素材 registry、suite 读取路径或 hit-test source 解析规则

---

## 8. Boundary with the Pet Orchestrator

如果从“桌宠编排器”的角度回看本文，可以把它理解为：

- 编排器负责决定“这次表演该如何组织”
- 图片管理器负责决定“这段要用什么资源来演”
- 渲染层负责把已经解析好的结果显示出来

因此：

- 动作组中的资源部分，落在本文的职责范围内
- 动作组中的姿态 / 动效语义，可以在本文中保留接口预期，但具体调度仍属于编排层
- 状态组的优先级、抢占资格与触发时机，不属于本文，而属于桌宠调度器设计

---

## 9. Non-Goals

这层设计当前明确不负责：

- 业务行为规则
- 翻牌动画实现
- 编辑器或管理界面的具体布局
- `Control Surface` 如何发命令给运行时
- 未来 `AI Gateway` 如何把 provider 响应规范化为应用级信号

---

## 10. Summary

桌宠图片管理器的核心原则是：**把行为语义稳定映射为图片资源结果，并让渲染与交互共享同一份解析事实来源。**

只有把这层稳定下来，桌宠 UI 才能长期保持可替换、可扩展、可维护。
