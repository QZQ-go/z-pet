ID: ZP-2026-0156
Kind: maintenance
Priority: P1
Title: 桌宠制作工作流与 Skill 同源治理
Owner: qzq
Created: 2026-10-31
Updated: 2026-10-31
Scope: authoring, skills, docs
Source: 维护者确认六块制作方法归一，并要求将 hatch-pet 合并为统一的 zpet-character-production 身份
Related: docs/tasks/proposed/ZP-2026-0152-zpet-v2-package-assembly-convergence.md

# 桌宠制作工作流与 Skill 同源治理

## 当前交接摘要

公共六块制作核心、工程规范、画风母版与宿主适配已完成。按维护者进一步要求，`hatch-pet` 合并为统一的 `zpet-character-production` 身份：应用使用 `builtin/zpet-character-production` 和同名资源目录，个人环境使用同名 Skill；应用安装副本继续同源分发，不是第二套制作逻辑，不保留旧 Skill 入口。应用内置优先以避免双加载，个人本机私有配置独立保存、不进入应用分发；工具缺口继续由 ZP-2026-0152 承接。本轮身份合并：全量前端测试 5,309 项通过、1 skipped，构建通过；Pi 工具 106 项通过，Rust skills 47 项通过、1 既有 ignored，两个原生 app-tool 定向用例通过。新名称直接调用、旧 token 不回退、同名个人副本不双加载及真实内置目录检查均通过。未生成或安装真实桌宠，也未迁移历史素材。

## 范围

- 入口按必要能力、完整桌宠、创作工程、画风方法、执行工具、经验六块按需路由；角色性格与互动设计属于核心流程。
- 提升已有创作工程草案为公共规范，保持自由创作文件与简短工作记录。
- 将公共制作正文及画风母版集中管理，以同一 `zpet-character-production` 身份生成应用与个人副本并校验来源、内容及引用，退役旧 `hatch-pet` Skill。保留角色研究 sidecar 与运行时 persona/lore 的边界。
- 修正旧 Hatch/v1、通用校验器、画风禁令和安装确认说明；区分宿主实际能力。
- 私人位置、provider、素材库和原有历史脚本保留在私人配置；项目只记录个人接入的验证结果。

## 非目标

不生成或安装真实桌宠、不迁移历史素材、不改运行时权限或包格式。`.zpet` 携带可执行 Skill 留待独立产品决定；自定义槽位、通用 v2 构包校验与外部素材接入继续由 ZP-2026-0152 承接。

## 验收

- [x] 六块正文均可按需发现，应用与个人入口保持同源且适配各自宿主。
- [x] 工程规范已提升并关联导航；研究/设计、已有图片续作均不被生图条件误阻断。
- [x] 当前工具能力、单/多参考图限制、persona/lore 与安装边界描述准确。
- [x] 画风母版、路线与验收无已知规则冲突；兼容副本具有可检查来源。
- [x] 同步、引用、大小与边界检查通过；独立 Agent 场景审阅完成。
- [x] `npm test`、`npm run build`、`npm run docs:check` 与 diff 检查通过，长期文档已回填。


## 验收证据（2026-10-31）

- `npm test`：379 文件通过，5,306 测试通过、1 skipped；随后同步器碰撞修复增加 2 项，相关 5 文件重新验证为 129 项通过（sync 17、docs-health 62、context-boundary 14、package-boundary 2、skill-contract 34）。
- `npm run build`：通过（含 Pi runtime、TypeScript、Vite）；仅现有 bundle chunk 大小提示，无构建失败。
- `npm run docs:check`、`git diff --check`：通过。文档检查接入同源分发验证；新文件以 intent-to-add 进入检查视野，未提交或推送。
- `npm run skills:check` 追加显式个人与工具目标：core/app/personal/tool 全部一致、0 files changed。个人环境、UI 元数据与无关变更保留，公共分发无个人绝对路径。
- 两位 Agent 交叉场景审阅：已有 3 张透明图不生图、两张参考制作一个贴纸 idle、旧包只补 lore、只做背景研究、新 3D 路线探索。没有固定 18 槽误阻断、重复创作审批或虚报应用能力；review 发现的背景色占位、历史实测尺寸与私人同名文件碰撞均修正并复验。
- 入口低于宿主 16 KiB，所有 Markdown 引用闭合；route JSON 自动生成 Markdown，应用 reader 可读且无需读取 JSON。现有项目 frontmatter/parser 与 ADR 0008 检查通过；通用 skill-creator validator 不支持 x-zpet 扩展，未删除项目字段来迎合它。
- 画风迁入时保留原有候选状态、三批 2/3/8 张样本及并行补充的 idle 经验，模型缺失记录保持 unknown；原始素材与历史脚本不变。

## 长期结论与维护入口

- [公共制作入口](../../../.agents/skills/zpet-character-production/SKILL.md) 与 [工程规范](../../product/桌宠创作工程规范.md)承载方法；同日收尾移除了画风与角色上下文的独立维护包装，维护约定并入下述同源分发文档。
- [同源分发约定](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md#制作知识与分发)说明唯一来源、生成命令、回执、首次迁移与碰撞保护。
- `.zpet` 携带可执行 Skill、真实角色工程迁移和生产验收属于后续独立范围，不由本任务改变运行时协议。

## 收尾记录

公共核心和本机个人接入均已完成。应用资源在当前 checkout 中更新；应用安装版需后续正常构建/更新才带上新 bundled 资源，本次未替换用户日常应用。未提交、推送或发布。
