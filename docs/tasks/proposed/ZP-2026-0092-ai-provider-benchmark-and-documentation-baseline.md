ID: ZP-2026-0092
Kind: maintenance
Priority: P2
Title: AI Provider 开源对标与长期文档基线
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-27
Scope: docs, ai, product, architecture
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: -
Related: ZP-2026-0006, ZP-2026-0084, ZP-2026-0090

# AI Provider 开源对标与长期文档基线

## 目标

把 OpenBitFun、OpenCode 和智谱 ZCode 的对标边界写入长期资料，避免后续把 UI 参考、Provider 架构、账号服务和桌宠产品语义混在一起。

## 当前事实与入口

- [benchmark baseline](../../KB/decisions/0006-agent-product-benchmark-baseline.md) 当前固定的是 OpenBitFun、OpenClaw、OpenCode，没有 ZCode。
- OpenBitFun 研究已经覆盖 Provider vault、ACP 和设置 UI。
- ZCode 官方文档补充了首启账号连接、Coding Plan endpoint、模型权限和自定义 Provider 事实。

## 计划分步交付

1. 新增 ZCode 专项 material report，固定官方仓库 / 文档链接和核对日期。
2. 更新 benchmark baseline，明确四个项目分别用于产品形态、Provider 分层、首启配置和账号连接参考。
3. 更新 AI provider configuration / credential boundary 文档，标记当前实现与目标任务的差异。
4. 为每个未实现结论链接对应任务，避免长期文档把 proposed 方案写成 done 事实。

## 验收标准

- [ ] 文档明确 OpenBitFun、OpenCode、ZCode 的适用范围和不可照搬部分。
- [ ] 所有外部事实带版本、commit 或核对日期。
- [ ] 当前代码事实、目标方案和历史调查不会混用。
- [ ] `npm run docs:index`、`npm run docs:check` 通过。

## 非目标、风险与回滚

- 本任务不修改运行时代码，也不因为对标资料自动引入 OAuth 或外部 harness。
- 外部项目快速变化时，过期结论必须标记为待复核，而不是直接删除历史证据。

