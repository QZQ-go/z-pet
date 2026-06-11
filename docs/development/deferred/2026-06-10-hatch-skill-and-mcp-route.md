# Hatch Skill And MCP Route

> 状态：deferred
> 维护人：qzq
> 创建日期：2026-06-10
> 结论：冻结 App 内桌宠实验室产品化；短期默认只做外部 Agent 可调用的 `z-pet` skill / toolchain，MCP 仅保留为后续窄接口候选。

> 历史说明：本文保留 skill-first / MCP 取舍背景；`.zpet` v1 格式细节以后续 active migration roadmap、开放包产品文档和 asset/package 架构文档为准。

## 背景

桌宠实验室最初参考 Codex `hatch-pet` skill，希望把“生成一整套桌宠素材”做进 App 内 authoring 表面。但随着 Lab 承接人设图、槽位任务、安装前审阅、provider 凭据、页面导航和控制台迁移，复杂度已经明显偏离 MVP 重心。

当前产品重心应回到：

- 桌宠运行时体验稳定、可爱、低打扰；
- 套组导入、动作编辑、图库和聊天陪伴可靠；
- 创作链路输出确定性的 `.zpet` 包，而不是把 App 本身做成完整素材生产 IDE。

## 当前决定

- 隐藏主桌宠右键菜单和聊天态菜单中的“桌宠实验室”入口。
- 移除控制台侧边栏中的 `实验室 / 生成桌宠` 产品入口；历史 `section=lab` 路由回落到默认控制台 section。
- 保留 `src/lab/`、`?view=lab`、Lab 单元测试和 playground 蓝图作为开发 fallback / 历史验证资产，但不再继续产品化。
- 控制台套组面板中的“安装 Hatch 结果”保留，因为它只消费外部工具链生成的 `.zpet` 包，符合 skill-first 路线。

## 路线 A：Skill-only（默认）

默认路线是创建一份 `z-pet` authoring skill，让用户在 Codex、Claude Code、OpenCode 或其它 Agent 产品中生成桌宠：

```text
用户概念 / 参考图
  -> Agent skill
  -> tools/z-pet-tool / zpet-hatch
  -> run folder / QA / contact sheet
  -> .zpet package
  -> 用户在 z-pet 控制台导入
```

这条路线的好处：

- App 不需要内置复杂生成 UI、provider 表单、任务流和页面状态。
- 生成过程天然适合 Agent：读写文件、调用工具、审阅 contact sheet、修复单个 slot、最终打包。
- 凭据、provider 差异和图像生成失败都留在外部 Agent / toolchain 边界，不污染桌宠 runtime。
- 主应用只消费 `.zpet`，安全边界更清楚，也更容易测试。

短期 skill 应覆盖：

- 查询或内置当前 slot profile；
- 准备 hatch run；
- 生成候选素材；
- 抠图 / normalize；
- deterministic QA；
- contact sheet / review summary；
- package `.zpet`；
- 给出导入说明与修复建议。

## 路线 B：Skill + MCP（候选）

MCP 可以作为后续高级集成，但不应开放成“桌宠可直接调用任意 App 页面 / 槽位 / 控制流程”的大平台。

如果做 MCP，建议只做窄接口：

- `get_slot_profile`：返回当前 `.zpet` / suite slot 协议。
- `validate_zpet_package`：校验 `.zpet` 包和 slot coverage。
- `preview_zpet_package`：返回 package summary / contact sheet 预览元数据。
- `install_zpet_package`：经用户确认后导入 `.zpet`。
- `play_action_preview`：只触发受控动作预览，不暴露内部 runtime 状态机。

不建议开放：

- 任意页面创建或导航；
- 直接读取 / 修改 Lab run folder；
- 直接写 preferences 大对象；
- 直接调用 provider、生图 API 或本机凭据；
- 让桌宠 runtime 自己成为通用 agent host。

MCP 的价值只有在外部 Agent 需要和正在运行的 `z-pet` App 做低摩擦导入、校验或预览时才成立。否则它会把项目推向 agent platform，和“主项目专注桌宠体验”的目标冲突。

## 后续触发条件

只有满足下面条件时，才考虑重启 MCP 或 App 内 authoring UI：

- skill-only 已经能稳定产出可导入 `.zpet`；
- 用户明确需要从外部 Agent 一键安装 / 校验到正在运行的 App；
- `.zpet` 导入链路、suite package schema 和 slot profile 已经稳定；
- 能用少量只读 / 受控写入 MCP tool 完成目标，而不引入页面级或运行时级自由控制。

在此之前，不继续扩展桌宠实验室 UI。
