ID: ZP-2026-0005
Kind: feature
Priority: P2
Title: Open Zpet Format v1 Migration Roadmap
Owner: qzq
Created: 2026-06-10
Updated: 2026-09-26
Scope: package-format
Source: docs/development/deferred/2026-06-10-open-zpet-package-format-roadmap.md
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/product/开放桌宠包格式.md

# Open Zpet Format v1 Migration Roadmap

> 进展：主应用 v1 迁移、目录 / `.zip` / `.zpet` 导入与审阅体验，以及 `tools/z-pet-tool` 创作者 CLI 已落地；Wave 3 示例包未单独交付，2026-09-26 用户决定收尾关闭（见收尾记录）
> 结论：新的开放桌宠包格式只维护一套 authoring directory 结构；目录、`.zip` 和 `.zpet` 是同一结构的不同载体，其中 `.zpet` 是 Z-Pet branded zip extension。v1 移除 `sha256`、允许重复导入创建新副本、保留 PNG/WebP 白名单，并通过工具链处理打包、校验、预览和旧格式转换。主应用和 Hatch package builder 必须同步切换到 v1，不能留下主应用只认新格式而 Hatch 仍写旧格式的中间状态。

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

`.zip` 和 `.zpet` 都是这个目录结构的 zip 包形态，而不是另一套 schema；`.zpet` 只是面向 Z-Pet 用户和系统文件关联心智的 branded extension。

主应用导入入口已经支持选择 authoring directory、标准 `.zip` 和 `.zpet` 文件。三者都必须先走同一套 package validation，不能直接让 runtime、preferences 或 asset store 消费作者目录或 zip entry。主应用导出默认仍写 `.zpet`，外部 CLI / 脚本可以按需要打包为 `.zip` 或 `.zpet`。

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
`size` 是 v1 必填字段，但通常应由 CLI / Hatch / App 导出器生成；手写作者可以先用工具打包或 validate 来补齐和检查。

### 4. 重复导入创建新副本

v1 不做内容级重复导入检测。用户重复导入同一个目录、`.zip` 或 `.zpet` 时，主应用创建新的本地 suite 副本，并保持当前 active suite 不变。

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

`metadata.id` 只是面向分享、审阅、社区索引和工具输出的公开标识，不参与本机 suite id、asset id、重复导入判断或覆盖策略。v1 不对它做全局唯一性硬规范；导入器可以 sanitize 后展示或保留 provenance，但不能把它当成本机写入 namespace。

metadata 不允许携带 API key、访问令牌、账号凭据、本机绝对路径、`file://`、blob URL、Vite 构建 URL 或私密上下文。

v1 manifest 允许未知字段。主应用和 CLI 只解析、校验和写出自己理解的字段；未知字段不得进入 runtime、preferences、asset store 或低敏 review summary，也不得影响导入结果。

metadata v1 schema：

- `metadata` 是必填对象。
- `metadata.name` 是必填非空字符串，sanitize 后最大 80 字符；缺失或清洗为空时导入失败。
- `metadata.id` 是必填非空字符串，sanitize 后最大 80 字符；允许 `[A-Za-z0-9._~-]`，不要求全局唯一，不参与本机 namespace。缺失或清洗为空时导入失败。
- `metadata.author` 是可选字符串，sanitize 后最大 80 字符；缺失时写出为空字符串。
- `metadata.version` 是可选字符串，sanitize 后最大 40 字符；缺失时写出为空字符串。v1 不强制 SemVer。
- `metadata.description` 是可选字符串，sanitize 后最大 1000 字符；缺失时写出为空字符串。
- `metadata.name` 用于 package review 的包展示名；`suite.name` 仍用于导入后新建本地 suite 的默认名称。`suite.name` 缺失或清洗为空时可 fallback 到 `metadata.name`。
- sanitizer 必须拒绝控制字符、NUL、协议 URL、本机绝对路径和明显敏感字段值；不能把未知 metadata 子字段带入 review summary、preferences 或 asset store。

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

运行时、scheduler、orchestrator 和 image manager 仍然只消费导入后生成的本机 suite / asset refs，不直接读取 `.zpet`、`.zip` 或 authoring directory。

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

### Portable 字段规则

- `package` ref 只能引用同一 manifest `assets` 中声明的 asset id。
- `system` ref 只能引用主应用稳定支持的 system asset id，不复制进 `.zpet`。
- `user` ref、`src`、`suiteId`、本机 asset store id、blob URL、`file://` 和 Vite dev/build URL 不属于 v1 portable manifest。导入旧格式或旧导出物时，转换脚本可以 best-effort 读取这些字段，但新 v1 package / export 不写出。
- `galleryItems` 的 portable 形态只保留审阅和恢复图库所需字段：`id`、`name`、`originalImageName`、可选 `userImageName`、以及可选 `assetRef`。导入后由主应用生成本机 `assetId`、`src` 和 `suiteId`。
- `aiPersona` 只允许通过现有 persona sanitizer 后的非敏感字段；provider 凭据、模型连接配置、系统私密上下文和运行时 trace 不进入 `.zpet`。

## 导入边界

主应用导入 authoring directory、`.zip` 或 `.zpet` 时必须：

1. 从目录或 zip 读取 package entries，确认规范化 package root 下存在 `manifest.json`。
2. 只接受 `manifest.json`、`assets/` 下被 manifest 声明的 PNG/WebP，以及可选 `thumbnails/preview.webp`；zip 或目录中存在任何额外 entry 时必须拒绝，不能静默忽略。
3. 拒绝绝对路径、`../`、反斜杠路径、NUL、协议 URL、超长路径和隐藏逃逸路径。
4. 校验 JSON 顶层 `format/version`、metadata、suite 和 assets；未知字段允许存在但忽略。
5. 校验每个资产的 path、mime、扩展名、size、实际文件长度、文件头和图片尺寸。
6. 校验 suite 中所有 `{ type: "package", assetId }` 都能在 `assets` 中找到，所有 `{ type: "system", assetId }` 都能在主应用 system asset registry 中找到，并拒绝新 v1 manifest 中的 `{ type: "user" }` portable ref。
7. 由 import service 为本次导入生成新的本机 package instance id，将 package asset 安装为新的本机 `user:imported/<package-instance-id>/<asset-id>`；这个 instance id 不来自 `metadata.id`，不由 UI / Hatch caller 传入，也不用于判断重复导入。测试可以通过注入 id generator 固定输出。
8. 把 suite 中 package refs 重写为本机 user refs。
9. 创建新的本地 suite，不改变 active suite。
10. 任一步失败都不得追加 suite、不得切换 active suite，并清理本次已写入的资源。

MVP 校验常量需要在实现中集中定义，并被主应用、Hatch、CLI 和测试共享或对齐。初始值如下，后续如果产品需要扩大，必须同步更新主应用、工具链和测试：

- manifest JSON 最大字节数：256 KiB。
- 单个图片最大字节数：8 MiB。
- 包内图片总字节数：64 MiB，不含可选 preview。
- zip 解压后总大小上限：80 MiB，包含 manifest、assets 和 preview。
- asset 数量上限：128。
- 图片最大宽高：4096 x 4096。
- 包内路径最大长度：160 字符。
- asset id 最大长度：80 字符。
- `metadata.name` / `metadata.id` / `metadata.author` 最大长度：80 字符。
- `metadata.version` 最大长度：40 字符。
- `metadata.description` 最大长度：1000 字符。

路径规则必须按 zip entry 的规范化相对路径判断。不能接受绝对路径、空段、`.`、`..`、反斜杠、NUL、协议 URL、隐藏逃逸路径或目录 entry 冒充文件 entry。`assets/` 下只允许 manifest 声明过的 PNG/WebP 文件；`thumbnails/preview.webp` 只能作为可选 preview，且必须校验 WebP 文件头、非空和大小上限。

## 导出边界

主应用导出当前 suite 时：

- 写出 `format: "zpet"` / `version: 1`。
- 写出 metadata。
- 打包当前 suite 实际引用的 user/imported assets。
- 打包当前 suite gallery space 中的非系统素材。
- system asset 继续通过稳定 system asset id 引用，不复制进每个包。
- 不写 `sha256`。
- 不导出本机 suite id、gallery `src`、本机 asset store id、窗口状态、控制台草稿、运行时临时 URL、API key、访问令牌、账号凭据或本机私有路径。
- 导出结果必须能被同版本主应用重新导入；主应用 import/export 不应长期停留在不同格式。

## CLI 与工具链

当前运维侧已提供轻量 legacy 转换入口：

```text
npm run ops:convert-legacy-zpet -- OldPet.zpet
npm run ops:convert-legacy-zpet -- OldA.zpet OldB.zpet --output-dir ./dist/converted-zpet
npm run ops:convert-legacy-zpet -- OldPet.zpet --output-format zip --output ./dist/converted-zpet/OldPet.v1.zip
npm run ops:convert-legacy-zpet -- OldPet.zpet --output-format directory --output ./dist/authoring/OldPet
npm run ops:zpet-to-directory -- NewPet.zpet --output ./dist/authoring/NewPet
```

`ops/convert-legacy-zpet.mjs` 用于 best-effort 将旧 `format: "z-pet-suite"` / `version: 1` 包转换为当前开放 v1，并可通过 `--output-format zpet|zip|directory` 写出 `.zpet`、标准 `.zip` 或 authoring directory 三种载体；`ops/zpet-to-directory.mjs` 用于把开放 `.zpet` / `.zip` 或旧 `z-pet-suite` v1 包转换为 authoring directory。它们仍作为仓库运维和存量包迁移入口保留；面向创作者的日常入口已经落到 `tools/z-pet-tool` 的 `zpet` CLI。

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
- 写出策略：CLI package 会先按主应用当前 v1 规则校验 authoring directory，再把校验后的 package entries 写成 `.zpet` / `.zip` 载体；App 导出器继续只写出 v1 明确支持字段，避免把本机状态或未来草稿字段重新传播。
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

### Wave 1：主应用与 Hatch 同步迁移

实现状态：已完成。主应用 import / export / archive / bundle / review 链路和 Hatch package builder 已同步切换到 `format: "zpet"` / `version: 1`；后续 CLI、示例包和普通导入审阅体验仍按 Wave 2+ 推进。

- 将 manifest parser / serializer 切到 `format: "zpet"` / `version: 1`。
- 新增 `metadata` sanitizer。
- 明确未知字段允许但忽略。
- 移除 asset `sha256` 必填与写出。
- Bundle 校验改为 path / mime / size / bytes length / refs 对齐。
- Archive parser 改为显式拒绝额外 zip entry，而不是用 unzip filter 静默忽略。
- Import 移除内容级重复检测，重复导入创建新 suite。
- Import service 为每次导入生成新的 package instance id，不使用 caller 传入值或 `metadata.id` 作为本机 asset namespace。
- 主应用导出写新 v1 manifest，并确保导出结果可由同版本主应用重新导入。
- Hatch package builder 同步写新 v1 manifest。
- Hatch review 继续只展示低敏 package summary / preview，并读取 v1 metadata。

验收：

- 新 v1 包可以导入并创建本地 suite。
- 主应用导出的 `.zpet` 可重新导入。
- Hatch 生成的 `.zpet` 可通过主应用导入。
- 旧包不作为主路径继续兼容；后续由转换脚本处理。
- 主应用导出包和 Hatch 生成包都不包含 `sha256`，也不包含本机 gallery `src`、suite id 或 user asset store id。
- 测试覆盖缺失 assets、额外 assets、额外 zip entry、路径逃逸、size 不一致、文件头不匹配、图片尺寸超限、package ref 缺失、system ref 不存在、portable user ref 被拒绝、metadata sanitize、未知字段被忽略、重复导入创建新 suite。

### Wave 2：CLI

实现状态：已完成。仓库 `ops/convert-legacy-zpet.mjs` 已覆盖 legacy `.zpet` 到开放 v1 `.zpet` / `.zip` / authoring directory 三种载体的运维转换，并通过当前 v1 manifest / asset package 校验语义回归；`ops/zpet-to-directory.mjs` 已覆盖 `.zpet` / `.zip` 到 authoring directory 的运维转换，并会先把 legacy 包升级为开放 v1 目录。`tools/z-pet-tool` 已新增面向创作者的 `zpet package / validate / preview / convert-legacy` CLI，复用同一套 v1 package source、manifest、asset payload、preview 和 legacy conversion 规则。

- 在 `tools/z-pet-tool` 增加 `zpet package / validate / preview / convert-legacy`。
- validate 错误面向创作者，而不是暴露内部 sanitizer 细节。
- CLI 与主应用对齐路径、MIME、size、图片尺寸、引用和安全上限规则。

验收：

- CLI 能验证主应用导出的包。
- CLI 能从最小 authoring directory 打包 `.zpet`。
- legacy 转换脚本能处理至少当前仓库已知旧格式样例。

### Wave 3：示例包与公开说明

实现状态：未单独交付，随任务收尾关闭（2026-09-26）。公开 authoring 说明由 `docs/product/开放桌宠包格式.md`（active）承担；`examples/zpet-packages/` 示例目录未创建，后续如需要另开新任务并在 `Related` 关联本任务。

- 新增 `examples/zpet-packages/<name>/` 示例目录。
- 示例 README 说明如何替换图片、修改 metadata、打包和导入。
- 增加最小 schema / authoring 文档，说明必填、可选、工具生成字段、未知字段策略和敏感字段禁区。

验收：

- 示例目录能被 CLI 打包为 `.zpet`。
- 打包结果能被主应用 parser / importer 接受。

### Wave 4：普通导入审阅体验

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

Wave 1 实现后已同步核对：

- `docs/product/开放桌宠包格式.md`
- `docs/product/桌宠套组产品说明.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md`
- `docs/development/deferred/2026-06-10-open-zpet-package-format-roadmap.md`
- `docs/development/deferred/2026-06-10-hatch-skill-and-mcp-route.md`

旧文档如与 v1 冲突，应注明“历史路线 / 已被 v1 migration roadmap 取代”，而不是静默改写历史决策。

## 收尾记录

2026-09-26，用户决定直接收尾关闭本任务。事实依据：

- Wave 0 / 1 / 2 已完成，Wave 4（普通导入复用审阅体验）已落地；开放 v1 格式在主应用导入 / 导出 / 审阅、Hatch 与 `tools/z-pet-tool` CLI 中长期使用。
- 格式已被后续工作实际依赖：ZP-2026-0068 便携动作链契约、ZP-2026-0074 角色知识 Skill 的 `.zpet` 分享、ZP-2026-0066 素材打包均建立在该格式之上。
- 剩余的 Wave 3（`examples/zpet-packages/` 示例包）不再作为本任务交付推进；公开 authoring 说明由 `docs/product/开放桌宠包格式.md` 承担。未来需要示例包时另开新任务，并在 `Related` 关联本任务。
