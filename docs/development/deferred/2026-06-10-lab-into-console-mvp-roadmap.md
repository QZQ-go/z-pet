# Lab Into Console MVP Roadmap

> 状态：deferred / cancelled
> 维护人：qzq
> 创建日期：2026-06-10
> 结论：不继续把桌宠实验室迁入控制台作为产品入口；Lab 代码仅保留为开发 fallback，后续创作路线转向 skill-first。

## 背景

当前 `?view=lab` 曾作为独立窗口承接 Hatch 生成桌宠流程，控制台 `?view=console` 承接套组、动作编辑、图库、AI 设置和高级诊断。原计划是把 Lab 迁入控制台，降低 MVP 窗口与 chrome 维护成本。

2026-06-10 重新评估后，判断 App 内桌宠实验室已经偏重：它会继续吞掉页面设计、任务流、provider 配置和 authoring 工具维护成本。MVP 不再继续开发这个界面，转向 `docs/development/deferred/2026-06-10-hatch-skill-and-mcp-route.md` 中的 skill-first 路线。

## 当前处理

- 主桌宠右键菜单和聊天态菜单隐藏“桌宠实验室”。
- 控制台侧边栏不再显示 `实验室 / 生成桌宠`。
- 历史 `?view=console&section=lab` 回落到默认控制台 section。
- `src/lab/` 与 `?view=lab` 暂时保留为开发 fallback / 历史验证入口，不作为用户产品入口。
- 控制台套组面板中的 `.zpet` / Hatch 结果安装入口继续保留。

## 不再推进

- 不继续迁移 Lab 到控制台 section。
- 不继续为 Lab 扩展页面 IA、内部导航或 provider 设置 UI。
- 不把 App 做成素材生产 IDE。
- 不通过 Lab 证明 Hatch pipeline 的长期产品价值。

后续如需恢复 App 内 authoring UI，应先证明 skill-only 路线不足，并重新写产品 / 架构方案。
