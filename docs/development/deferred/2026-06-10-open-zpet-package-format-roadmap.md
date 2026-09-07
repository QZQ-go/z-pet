# Open Zpet Package Format Roadmap

> 状态：deferred
> 维护人：qzq
> 创建日期：2026-06-10
> 结论：桌宠实验室暂停产品化后，继续把自定义桌宠能力沉到开放 `.zpet` 包格式；后续恢复开发时优先做 schema、示例包、校验器和导入体验，而不是重启完整 App 内素材生产 IDE。

> 历史说明：本文是 v1 migration 前的 deferred 路线记录，其中关于 `sha256`、重复导入提示和波次顺序的内容已被 `docs/tasks/doing/ZP-2026-0005-open-zpet-format-v1-migration-roadmap.md` 取代。后续实现应以 active v1 migration roadmap 和长期 product / architecture 文档为准。

## 背景

当前 App 内桌宠实验室已经暂停产品化，路线转向 skill-first：外部 Agent / toolchain 生成 `.zpet`，主应用负责审阅、导入和运行。

但这不意味着自定义桌宠能力暂停。更稳的方向是把 `z-pet` 的创作协议公开化：一只桌宠可以由图片文件和 manifest JSON 组成，再被打包成 `.zpet` 导入主应用。

这条路线把桌宠实验室从“唯一创作入口”降级为“未来可视化编辑器候选”，把 `.zpet` 包格式提升为长期协议。

## 目标

- 明确 `.zpet` 是开放桌宠包格式，而不是私有工程文件。
- 让用户、社区脚本、Agent skill、Hatch 工具链和未来桌宠实验室都能围绕同一包格式生产桌宠。
- 保持主应用导入边界保守：manifest / assets 必须先校验，再安装到 app data asset store 和 suite library。
- 为后续示例包、目录模板、schema 文档、校验 CLI 和预览工具留下清晰路线。

## 非目标

- 不重启 App 内桌宠实验室产品化。
- 不把主应用变成素材生产 IDE。
- 不允许外部工具直接写 preferences、suite library、runtime state 或本机 asset store。
- 不承诺在线市场、账号体系、云同步或第三方插件运行时。
- 不放宽当前 portable package 图片安全白名单。

## 推荐波次

### Wave 0：文档定位

当前已完成产品与架构定位：

- `docs/product/开放桌宠包格式.md` 说明开放格式的用户心智、开源协作价值和创作层级。
- `docs/product/桌宠套组产品说明.md` 说明 `.zpet` 导入后仍是一只普通桌宠套组。
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md` 说明开放 authoring directory、archive、manifest、assets 和 import boundary 的技术边界。

### Wave 1：示例包与目录模板

新增最小示例桌宠包，覆盖：

- `manifest.json`
- `assets/` 中的 PNG / WebP 素材
- 可选 `thumbnails/preview.webp`
- README，说明如何替换图片、修改名称并打包

示例包应尽量放在不会被运行时误认为内置资产的位置，例如 `examples/zpet-packages/<name>/`。如果示例目录进入测试扫描范围，需要明确排除或只放纯静态资产。

验收：

- 示例目录可以被打包为 `.zpet`。
- 打包结果能通过现有 package archive / manifest / bundle 校验。
- 导入后创建普通本地 suite，不覆盖 active suite。

### Wave 2：公开 schema 与校验说明

把当前 manifest 语义整理成面向创作者的轻量文档或 JSON Schema。

这一波不要求暴露所有内部字段，而是先覆盖创作者最需要的稳定字段：

- package format / version
- suite name / metadata
- appearance refs
- action groups / duration / asset refs
- gallery items
- aiPersona 的非敏感字段
- assets 表、mime、size、sha256 和包内相对路径

验收：

- 文档说明哪些字段必填、哪些字段可选、哪些字段由工具生成。
- 明确禁止本机绝对路径、`file://`、blob URL、Vite 构建 URL 和敏感凭据。
- schema 或文档能和 `src/suite/pet-suite-package-manifest.ts` 的 sanitize / parse 行为对齐。

### Wave 3：打包与校验工具

给外部创作者提供轻量 CLI 或脚本：

```text
zpet package ./my-pet --output MyPet.zpet
zpet validate MyPet.zpet
zpet preview MyPet.zpet
```

工具可以优先落在 `tools/z-pet-tool`，但主应用 runtime 不应直接依赖该子模块。主应用只消费生成后的 `.zpet`。

验收：

- 工具可以从 authoring directory 生成 archive bytes。
- 工具复用或对齐主应用 manifest / archive 规则。
- validate 输出面向创作者的错误，例如缺少素材、hash 不匹配、不支持图片格式或路径非法。

### Wave 4：主应用导入体验增强

在控制台套组面板中增强 `.zpet` 导入体验：

- 显示包名、作者、版本、预览图和素材数量。
- 对不兼容包给出面向用户的错误。
- 支持重复导入提示。
- 保持导入失败不改变 active suite，不留下半安装资产。

验收：

- 导入、取消、失败和重复导入都有保守反馈。
- package preview payload 不进入 suite gallery，也不安装为 runtime 素材。
- UI 仍通过 import staging / package validation，不直接读取 authoring directory。

### Wave 5：未来桌宠实验室回归

只有在开放格式和外部工具链已经稳定后，才考虑恢复 App 内桌宠实验室。

恢复时应遵守：

- Lab 读写 `.zpet` 或同构 authoring directory。
- Lab 不定义私有项目格式。
- Lab 不绕过 package validation 直接写 suite library。
- Lab 的生成任务、provider 凭据、run folder 和临时素材仍不进入 `.zpet`。

验收：

- 同一只桌宠可以由 Lab、CLI、Agent skill 互相读写，不产生三套格式。
- Lab 导出的 `.zpet` 能被普通导入链路安装。
- 普通用户仍可不打开 Lab，直接导入社区 `.zpet`。

## 恢复条件

这份 deferred 文档应在下面情况之一发生时恢复为 active：

- 准备发布官方 `.zpet` 示例包或模板；
- 准备对外说明 manifest / schema；
- 准备做外部 `zpet package / validate / preview` 工具；
- 准备增强主应用 `.zpet` 导入审阅体验；
- 准备重启桌宠实验室，并要求它读写开放包格式。

## 长期文档回填

实现任一波次后，需要同步核对：

- `docs/product/开放桌宠包格式.md`
- `docs/product/桌宠套组产品说明.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md`
- `docs/development/deferred/2026-06-10-hatch-skill-and-mcp-route.md`

如果开放格式开始对外发布独立 schema，还应新增或提升一份专门的 schema / authoring 文档，避免把完整字段说明塞进产品文档。
