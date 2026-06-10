# Open Zpet Format v1 Migration Roadmap

> 状态：active
> 维护人：qzq
> 创建日期：2026-06-10
> 结论：新的开放 `.zpet` 格式只维护一套 authoring directory 结构；`.zpet` 是该目录结构的 zip 包形态。v1 移除 `sha256`、允许重复导入创建新副本、保留 PNG/WebP 白名单，并通过工具链处理打包、校验、预览和旧格式转换。

## 背景

上一轮文档已经把 `.zpet` 从内部导出物提升为开放桌宠包格式，但当时仍沿用了当前代码中的 manifest 语义，包括 asset `sha256`、重复导入检测和偏运行时实现的字段组织。

本轮决策进一步收敛：开放格式应该优先服务用户、创作者、社区脚本、Agent skill 和 Hatch 工具链。它不应要求创作者手写或理解哈希，也不应长期维护“源目录格式”和“发布包格式”两套协议。

历史 roadmap 和旧格式说明继续保留为可追溯资料，不回写成“从未发生过”。新的事实源从本文档开始。

## 核心决策

### 1. 只维护一套目录结构

v1 的事实结构是普通目录：

```text
my-pet/
  manifest.json
  assets/
    idle.webp
    rest-phone.webp
    feedback-happy.png
  thumbnails/
    preview.webp
```

`.zpet` 是这个目录结构的 zip 包形态，而不是另一套 schema。

主应用短期只导入 `.zpet` 文件；外部 CLI / 脚本负责把目录打包成 `.zpet`。未来如果主应用支持选择目录，也必须先走同一套 package validation，不能直接让 runtime、preferences 或 asset store 消费作者目录。

### 2. 新格式标识

v1 使用新的顶层标识，避免和旧 `z-pet-suite` v1 混淆：

```json
{
  "format": "zpet",
  "version": 1
}
```

旧格式不再作为主应用长期兼容目标继续演进。后续提供 best-effort 运维脚本，把旧包或旧目录转换为新 v1 结构；转换失败时给出可理解的修复提示。

### 3. 不再使用 sha256

开放 manifest 不包含 `sha256`。安全边界由导入时的结构校验、JSON sanitize、图片类型校验、大小限制、路径限制和失败回滚承担。

理由：

- manifest 内的 hash 不是强安全机制；能篡改包的人也能同时篡改 hash。
- 手写 JSON 或社区脚本不应被迫计算 hash。
- 包损坏可以通过 zip 读取、文件结构、声明资产集合、实际文件头、MIME / 扩展名、尺寸与大小上限发现。
- 本机缓存和 asset 身份应依赖导入后的本机 asset id 与不可原地覆盖约束，而不是 portable manifest hash。

v1 asset metadata 推荐为：

```json
{
  "assets": {
    "idle": {
      "path": "assets/idle.webp",
      "mime": "image/webp",
      "size": 123456
    }
  }
}
```

`size` 仍保留，用于快速发现空文件、明显不一致文件和作者打包错误。

### 4. 重复导入创建新副本

v1 不做内容级重复导入检测。用户重复导入同一个 `.zpet` 时，主应用创建新的本地 suite 副本，并保持当前 active suite 不变。

如果 suite 名称冲突，suite library 可以通过现有命名策略区分本地副本；导入链路不需要判断两个 package 是否“内容相同”。

### 5. 最小 metadata

v1 manifest 增加面向审阅、分享和 CLI 展示的 metadata：

```json
{
  "metadata": {
    "id": "example-pet",
    "name": "Example Pet",
    "author": "Z-Pet",
    "version": "1.0.0",
    "description": ""
  }
}
```

`metadata.name` 是包展示名，`suite.name` 是导入后的默认桌宠套组名。通常两者相同，但允许工具保留不同语义。

metadata 不允许携带 API key、访问令牌、账号凭据、本机绝对路径、`file://`、blob URL、Vite 构建 URL 或私密上下文。

### 6. 动作能力先覆盖当前模型

v1 不引入脚本化动作系统、插件运行时或任意状态机。第一版只公开当前主应用已经能消费的能力：

- `appearanceRefs`
- `actionGroups`
- `createdActionGroups`
- `durationMs`
- `selectedAppliedActionId`
- `removedActionEditorActionGroupIds`
- `triggerBindings`
- `galleryItems`
- 非敏感 `aiPersona`

运行时、scheduler、orchestrator 和 image manager 仍然只消费导入后生成的本机 suite / asset refs，不直接读取 `.zpet` 或 authoring directory。

### 7. 图片格式继续收窄

v1 portable package 只允许：

- `image/png`
- `image/webp`

不支持 SVG、JPEG、GIF、AVIF 或任意远程 URL。桌宠素材需要透明通道和稳定静态表现，PNG/WebP 足够覆盖当前创作需求，也能降低导入校验和运行时表现复杂度。

## v1 Manifest 草案

示例：

```json
{
  "format": "zpet",
  "version": 1,
  "metadata": {
    "id": "example-pet",
    "name": "Example Pet",
    "author": "Z-Pet",
    "version": "1.0.0",
    "description": "A minimal open Z-Pet package example."
  },
  "suite": {
    "name": "Example Pet",
    "schedulerConfig": {
      "freeActivityDelayMs": 20000,
      "freeActivityDelayJitterMs": 2000
    },
    "appearanceRefs": {
      "idle": { "type": "package", "assetId": "idle" },
      "rest-phone": { "type": "package", "assetId": "rest-phone" }
    },
    "actionEditorActionGroupSettings": {},
    "actionGroups": [
      {
        "id": "rest-phone",
        "stateGroupId": "free-activity",
        "visualSlot": "rest-phone",
        "durationMs": 5000,
        "selectedAppliedActionId": null,
        "assetRef": { "type": "package", "assetId": "rest-phone" }
      }
    ],
    "createdActionGroups": [],
    "removedActionEditorActionGroupIds": [],
    "triggerBindings": {},
    "galleryItems": [
      {
        "id": "gallery-idle",
        "name": "Idle",
        "originalImageName": "idle.webp",
        "userImageName": "",
        "src": "",
        "assetRef": { "type": "package", "assetId": "idle" }
      }
    ],
    "aiPersona": {
      "name": "Example Pet"
    }
  },
  "assets": {
    "idle": {
      "path": "assets/idle.webp",
      "mime": "image/webp",
      "size": 123456
    },
    "rest-phone": {
      "path": "assets/rest-phone.webp",
      "mime": "image/webp",
      "size": 123456
    }
  }
}
```

### 字段边界

- `format` / `version`：导入入口，必须精确匹配 v1。
- `metadata`：包级展示信息，服务导入审阅、示例包、CLI 和社区分享。
- `suite`：导入后创建本地桌宠套组所需的可恢复事实。
- `assets`：manifest 声明的包内图片表。只有被 suite 引用或 gallery 收录的 package asset 才应出现在这里。
- `thumbnails/preview.webp`：可选审阅图，不进入 `assets`，不安装为 runtime 素材。

## 导入边界

主应用导入 `.zpet` 时必须：

1. 读取 zip，确认存在 `manifest.json`。
2. 只接受 `manifest.json`、`assets/` 下被 manifest 声明的 PNG/WebP，以及可选 `thumbnails/preview.webp`。
3. 拒绝绝对路径、`../`、反斜杠路径、NUL、协议 URL、超长路径和隐藏逃逸路径。
4. 校验 JSON 顶层 `format/version`、metadata、suite 和 assets。
5. 校验每个资产的 path、mime、扩展名、size、实际文件长度、文件头和图片尺寸。
6. 校验 suite 中所有 `{ type: "package", assetId }` 都能在 `assets` 中找到。
7. 将 package asset 安装为新的本机 `user:imported/<package-id>/<asset-id>`。
8. 把 suite 中 package refs 重写为本机 user refs。
9. 创建新的本地 suite，不改变 active suite。
10. 任一步失败都不得追加 suite、不得切换 active suite，并清理本次已写入的资源。

## 导出边界

主应用导出当前 suite 时：

- 写出 `format: "zpet"` / `version: 1`。
- 写出 metadata。
- 打包当前 suite 实际引用的 user/imported assets。
- 打包当前 suite gallery space 中的非系统素材。
- system asset 继续通过稳定 system asset id 引用，不复制进每个包。
- 不写 `sha256`。
- 不导出本机窗口状态、控制台草稿、运行时临时 URL、API key、访问令牌、账号凭据或本机私有路径。

## CLI 与工具链

v1 工具优先放在 `tools/z-pet-tool`，主应用 runtime 不直接依赖该子模块。

推荐命令：

```text
zpet package ./my-pet --output MyPet.zpet
zpet validate MyPet.zpet
zpet preview MyPet.zpet
zpet convert-legacy OldPet.zpet --output ./my-pet
```

工具职责：

- `package`：从 v1 authoring directory 打包 `.zpet`。
- `validate`：输出面向创作者的错误，例如缺少素材、路径非法、MIME 不匹配、图片尺寸超限或 package ref 找不到。
- `preview`：读取 metadata、suite name、素材数量、图库项数量和 preview 状态。
- `convert-legacy`：best-effort 把旧 `z-pet-suite` 包或旧目录转换为 v1 authoring directory；失败时不修改源文件。

主应用只消费 `.zpet` 的最终 package bytes。Hatch、Agent skill、社区脚本和未来桌宠实验室都必须回到同一 v1 目录 / `.zpet` 结构。

## 迁移波次

### Wave 0：文档与旧路线收口

- 新增本文档作为 active 路线。
- 保留旧 deferred roadmap 作为历史资料。
- 在 development README 中指向本文档。

验收：

- 后续实现引用本文档，而不是继续扩展旧 `z-pet-suite` v1 语义。

### Wave 1：主应用 manifest 迁移

- 将 manifest parser / serializer 切到 `format: "zpet"` / `version: 1`。
- 新增 `metadata` sanitizer。
- 移除 asset `sha256` 必填与写出。
- Bundle 校验改为 path / mime / size / bytes length / refs 对齐。
- Import 移除内容级重复检测，重复导入创建新 suite。

验收：

- 新 v1 包可以导入并创建本地 suite。
- 旧包不作为主路径继续兼容；后续由转换脚本处理。
- 测试覆盖缺失 assets、额外 assets、路径逃逸、size 不一致和 package ref 缺失。

### Wave 2：导出与 Hatch 迁移

- 主应用导出写新 v1 manifest。
- Hatch package builder 写新 v1 manifest。
- Hatch review 继续只展示低敏 package summary / preview。

验收：

- 主应用导出的 `.zpet` 可重新导入。
- Hatch 生成的 `.zpet` 可通过主应用导入。
- 导出包不包含 `sha256`。

### Wave 3：示例包与公开说明

- 新增 `examples/zpet-packages/<name>/` 示例目录。
- 示例 README 说明如何替换图片、修改 metadata、打包和导入。
- 增加最小 schema / authoring 文档，说明必填、可选和工具生成字段。

验收：

- 示例目录能被 CLI 打包为 `.zpet`。
- 打包结果能被主应用 parser / importer 接受。

### Wave 4：CLI

- 在 `tools/z-pet-tool` 增加 `zpet package / validate / preview / convert-legacy`。
- validate 错误面向创作者，而不是暴露内部 sanitizer 细节。

验收：

- CLI 能打包示例目录。
- CLI 能验证主应用导出的包。
- legacy 转换脚本能处理至少当前仓库已知旧格式样例。

### Wave 5：普通导入审阅体验

- 普通 `.zpet` 导入复用安装前 review。
- 展示 metadata name / author / version、suite name、素材数量、图库项数量、preview。
- 取消、失败、重复导入都不改变 active suite。

验收：

- 普通导入和 Hatch 导入共享同一 package review 心智。
- 无 preview 的包仍可审阅并导入。

## 非目标

- 不维护两套开放格式。
- 不把主应用变成素材生产 IDE。
- 不在主应用内执行第三方脚本。
- 不支持在线市场、账号体系、云同步或远程插件运行时。
- 不允许外部工具直接写 preferences、suite library、runtime state 或本机 asset store。
- 不扩大 portable package 图片白名单。

## 待回填文档

实现稳定后需要同步核对：

- `docs/product/开放桌宠包格式.md`
- `docs/product/桌宠套组产品说明.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md`
- `docs/development/deferred/2026-06-10-open-zpet-package-format-roadmap.md`
- `docs/development/deferred/2026-06-10-hatch-skill-and-mcp-route.md`

旧文档如与 v1 冲突，应注明“历史路线 / 已被 v1 migration roadmap 取代”，而不是静默改写历史决策。
