# Pet Suite Gallery Space Design

> 日期：2026-05-02
> 状态：draft-for-review
> 相关长期文档：
> - `docs/product/桌宠套组产品说明.md`
> - `docs/product/桌宠素材编辑流程.md`
> - `docs/architecture/assets/pet-suite-package-and-asset-store.md`
> - `docs/architecture/state/pet-suite-profile-boundary.md`

## 背景

当前桌宠套组已经被定义为一只可切换、可编辑、可导入导出、可分享的完整桌宠。已有长期文档强调：动作组设置、用户新增动作组、动作素材替换结果应随套组切换；图库负责素材浏览和选择，套组负责承接当前桌宠实际使用的素材事实。

但如果导出套组时只打包“当前动作组实际引用到的素材”，社区分享价值会不足。一个作者分享的桌宠不只是一份固定成品，也可能包含一组同风格、同角色、同主题的可替换素材。导入者应能在保留作者风格边界的前提下，继续替换动作素材、调整动作组，做出自己的版本。

因此，本设计把“套组图库空间”提升为一等产品对象：每个桌宠套组拥有自己的图片库空间。这个空间既包含正在被动作组使用的图片，也包含作者明确放入、供后续替换和二创使用的候选图片。

## 目标

本设计目标是明确产品与架构边界：

1. 每个桌宠套组拥有独立的 `Suite Gallery Space`。
2. 套组图库空间随套组保存、复制、导入和导出。
3. `.zpet` 分享包应携带套组图库空间内的非系统素材，而不只携带当前动作正在使用的素材。
4. 系统内置素材仍通过稳定 system asset id 引用，不在每个套组包里重复打包。
5. 本机上传区或全局素材来源可以作为素材入口，但素材一旦加入某个套组图库，就成为该套组的一部分。
6. 导入套组时，导入包内图库素材应成为新套组的私有图库空间，不污染用户已有套组图库。

## 非目标

本设计不要求：

- 把所有本机图库素材都自动塞进每个套组。
- 把系统内置素材复制成每个套组的私有文件。
- 现在就设计社区市场、账号体系、云同步或在线素材分发。
- 现在就实现图片去重、素材版权标记、内容审核或引用计数垃圾回收。
- 让 runtime、image manager 或 renderer 直接理解 `.zpet`、zip、图库空间或 asset store。

## 推荐方案：套组绑定图库空间

采用“套组私有图库 + 系统共享图库 + 本机素材入口”的三层模型。

### 1. 套组私有图库

套组私有图库是当前设计的核心。它表示“这只桌宠随身携带的一组可用图片素材”。

它包含两类图片：

- **已使用素材**：当前动作组、外观槽位或动作模板实际引用到的素材。
- **候选替换素材**：未被任何动作组使用，但作者明确放入套组图库，用来给导入者继续替换和二创的素材。

这两类素材都属于这只桌宠的创作空间。导出套组时，二者都应进入 `.zpet` 的素材包边界。

### 2. 系统共享图库

系统内置素材属于应用 bundle 或 system registry。它们适合承载默认桌宠、官方示例和通用系统素材。

系统素材不需要在每个 `.zpet` 里重复打包。套组只需要保存稳定引用，例如：

```ts
{ type: "system", assetId: "default-pet/idle" }
```

导入后由本机应用的 system registry 解析。如果某个 system asset id 无法解析，应按现有 resolver 规则安全回退到默认占位或默认系统素材。

### 3. 本机素材入口

本机上传、reimport、拖拽或后续素材管理入口可以作为素材来源，但它不是最终分享边界。

当用户把一张本机素材加入当前桌宠图库时，这张图应获得稳定 user asset id，并成为当前套组图库空间的一部分。之后：

- 当前套组可以在动作编辑中引用它。
- 复制套组时，它应随复制结果保留。
- 导出套组时，它应进入 `.zpet` 包。
- 删除或切换其他套组时，不应把它误认为其他套组的默认素材。

## 数据归属

### Suite-scoped

以下内容应随套组保存、复制、导入和导出：

- `galleryItems`：套组图库条目，包括名称、显示顺序、来源信息和对应 asset ref。
- 套组图库空间内的非系统素材文件。
- `appearanceRefs`：动作/外观槽位实际使用的素材引用。
- `actionEditorActionGroupSettings`：动作组设置。
- `createdActionGroups`：用户新增动作组。

### App-scoped

以下内容不属于套组：

- 当前 active suite id。
- 控制台最近打开的区域。
- 窗口位置和布局偏好。
- 临时上传、导入 staging、未确认表单草稿。
- 全局素材浏览筛选条件或排序偏好。

### System-scoped

以下内容属于系统共享层：

- built-in assets。
- system suite templates。
- system gallery item 默认名称和默认排序。
- 默认动作组定义。

## `.zpet` 包格式影响

当前 portable suite 包只需要恢复一只桌宠的表现；本设计要求它进一步恢复“这只桌宠可继续创作的素材空间”。

推荐 manifest 中的 suite 部分显式包含图库空间：

```json
{
  "format": "z-pet-suite",
  "version": 1,
  "suite": {
    "name": "Example Pet",
    "appearanceRefs": {
      "idle": { "type": "package", "assetId": "idle" }
    },
    "galleryItems": [
      {
        "id": "gallery-idle",
        "name": "Idle",
        "assetRef": { "type": "package", "assetId": "idle" }
      },
      {
        "id": "gallery-alt-smile",
        "name": "Alt Smile",
        "assetRef": { "type": "package", "assetId": "alt-smile" }
      },
      {
        "id": "gallery-system-default",
        "name": "System Default",
        "assetRef": { "type": "system", "assetId": "default-pet/idle" }
      }
    ],
    "actionEditorActionGroupSettings": {},
    "createdActionGroups": []
  },
  "assets": {
    "idle": {
      "path": "assets/idle.webp",
      "mime": "image/webp",
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "size": 123456
    },
    "alt-smile": {
      "path": "assets/alt-smile.webp",
      "mime": "image/webp",
      "sha256": "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
      "size": 123456
    }
  }
}
```

关键规则：

1. `galleryItems` 可以引用 `package` asset，也可以引用 `system` asset。
2. `assets/` 应包含套组图库空间中所有 `package` asset 的真实文件。
3. `appearanceRefs` 和动作组设置引用的 package asset 必须能在 `galleryItems` 或 `assets` 中恢复。
4. 未被动作组使用但出现在 `galleryItems` 中的 package asset 也必须被打包。
5. 不导出本机绝对路径、blob URL、Vite hash URL、临时 staging 路径或敏感凭据。

## 导出流程

导出当前套组时，应按下面的语义收集素材：

1. 读取当前 active suite。
2. 读取该 suite 的 `galleryItems`。
3. 收集图库空间内所有非系统 user/imported asset。
4. 补充收集动作/外观实际引用但尚未出现在图库条目里的 user asset，避免历史数据丢失。
5. 对 system asset：在 manifest 中保留稳定 system asset id。
6. 对 user/imported asset：从 installed asset store 读取文件，写入 package `assets/`。
7. 生成包含 suite metadata、动作组设置、created action groups、galleryItems 和 assets 的 `.zpet`。

这意味着导出包的边界从“当前使用中的素材”扩展为“当前套组图库空间”。

## 导入流程

导入 `.zpet` 时，应创建新本地套组和新的 imported asset pack：

1. 校验 archive、manifest、资产路径、mime、大小和 hash。
2. 将 package asset 安装到 app data asset store，生成新的本机 `user:imported/<package-id>/<asset-id>`。
3. 将 manifest 中的 `package` refs 重写成本机 user refs。
4. 创建新的 `PetSuite`，保留导入包中的 `galleryItems`，并把每个 package asset 指向新 user ref。
5. 不覆盖已有套组，不污染已有套组图库，不改变当前 active suite，除非后续产品明确要求导入后自动切换。

导入后，用户看到的是一只新桌宠，以及这只桌宠随身携带的素材库。

## 与动作编辑的关系

动作编辑仍然编辑当前 active suite。素材替换流程应优先从当前套组图库空间中选择素材。

推荐用户心智：

- “我正在编辑这只桌宠。”
- “这些图片是这只桌宠自己的素材库。”
- “我可以从这只桌宠的素材库里替换动作图片。”
- “如果我导出这只桌宠，别人也能获得这些可替换素材。”

后续可以允许用户从系统图库或本机素材入口把新图加入当前套组图库，但动作编辑默认不应把用户带离当前桌宠上下文。

## 与现有代码边界的关系

当前代码已有部分基础：

- `src/pet-preferences.ts` 已有 `PetSuite.galleryItems`，但 `PetPortableSuite` 尚未包含 `galleryItems`。
- `src/pet-preferences-service.ts` 已通过 `updateActiveSuiteGalleryItems()` 把图库变更写回 active suite，并同步本机投影。
- `src/pet-suite-package-manifest.ts` 当前 manifest suite 包含 `appearanceRefs`、`actionEditorActionGroupSettings` 和 `createdActionGroups`，尚未包含图库空间。
- `src/pet-suite-package-export.ts` 当前导出重点是 active suite 实际使用的 user asset refs；后续应扩展为收集 suite gallery space 内的 package assets。
- `src/pet-suite-package-import.ts` 当前导入会重写 package asset refs 并创建新 suite；后续应恢复导入包中的 gallery items。

本设计不要求 runtime 或 image manager 改变职责。它们仍只消费解析后的 runtime-facing image URL。

## 测试策略

后续实现应至少覆盖：

1. 套组 A 与套组 B 拥有互相独立的 `galleryItems`。
2. 未被任何动作组使用、但位于套组图库中的 user asset 会进入导出包。
3. system asset 只作为 system ref 进入 manifest，不重复写入 `assets/`。
4. 导入 `.zpet` 后，新 suite 恢复 gallery items，并把 package refs 重写为本机 user refs。
5. 导入不会修改已有 suite 的 gallery items，也不会改变 active suite。
6. 历史数据中动作实际引用但缺失 gallery item 的 user asset，导出时仍会被补充打包。
7. 非法 package asset path、非法 mime、hash 不匹配或缺失 payload 会导致导入安全失败。

## 决策摘要

本设计确认：**桌宠套组应绑定自己的图片库空间。**

这不是把全局图库变成套组管理器，而是让每只桌宠拥有一组随身携带、可分享、可继续创作的素材。社区分享时，`.zpet` 不只是一份固定表现配置，而是一只可继续二创的桌宠作品：它包含当前动作表现，也包含作者准备的可替换素材池。

## 自检

- 本设计没有把系统默认素材复制进每个套组。
- 本设计没有要求导出用户整个本机图库。
- 本设计明确允许未使用但被作者放入套组图库的素材随包导出。
- 本设计保留 runtime、image manager、asset resolver 的既有职责边界。
- 本设计明确导入不会污染已有套组图库。
