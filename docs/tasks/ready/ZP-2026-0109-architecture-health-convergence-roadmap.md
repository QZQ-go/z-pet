ID: ZP-2026-0109
Kind: maintenance
Priority: P1
Title: 核心架构健康收敛路线
Owner: qzq
Created: 2026-10-06
Updated: 2026-10-07
Scope: architecture-governance, action-runtime, contracts, ipc, persistence
Source: user-request-2026-10-06
Parent: -
Children: ZP-2026-0109.1, ZP-2026-0109.2, ZP-2026-0109.3, ZP-2026-0109.4, ZP-2026-0109.5, ZP-2026-0109.6, ZP-2026-0109.7, ZP-2026-0109.8, ZP-2026-0109.9, ZP-2026-0109.10, ZP-2026-0109.11
Depends-On: -
Related: ZP-2026-0013, ZP-2026-0068, ZP-2026-0083, ZP-2026-0106

# 核心架构健康收敛路线

## 目标

把 2026-10-06 架构健康审计拆成可以独立开发、独立验收、独立回滚的工作包。父任务只负责边界、顺序和证据汇总；实现代码、迁移和发布决策进入子任务。

## 当前判断

- 动作模板 V1 registry 已经是健康基础，后续工作不重新设计模板本体。
- 最大风险集中在动作组 / route / trigger / runtime projection 的多份事实源，以及兼容投影长期留在公共类型层。
- 跨语言契约、Tauri IPC 权限、套组资产身份和持久化原子性是独立风险面，不与动作模板迁移绑定成一个大改动。

## 交付波次

1. **域边界**：0109.1、0109.2、0109.3，先确定 runtime DTO、V2 canonical schema 和 action capability compiler。
2. **跨边界一致性**：0109.4、0109.5、0109.6、0109.7，可在域边界冻结后并行推进。
3. **产品与治理收尾**：0109.8、0109.9、0109.10，处理 sidecar 决策、文档门禁和聊天持久化边界。
4. **独立可靠性修复**：0109.11 先修复诊断文本的 UTF-8 截断崩溃风险。

## 父任务验收

- 十个子任务均有独立目标、非目标、验收标准、依赖和回滚说明。
- 子任务不重复打开已完成的 0013、0068、0083、0106，而是明确扩展范围和兼容边界。
- 每个实现子任务至少执行 `npm test`、`npm run build`、`npm run docs:check`；涉及 Rust / IPC / 包格式时补充对应专项测试。
- 完成后把稳定边界回填到 `docs/architecture/`，并将父任务与子任务的证据互相链接。

## 非目标

- 本父任务不直接改动产品行为、公开 `.zpet` 版本或权限策略。
- 不把所有债务合并成一次大迁移；每个子任务必须能单独回滚。

## 第二波验收（2026-10-07）

[0109.4 跨语言契约](../done/ZP-2026-0109.4-cross-language-contract-parity.md)、[0109.5 包构建与素材身份](../done/ZP-2026-0109.5-zpet-package-and-asset-identity.md)、[0109.6 IPC / Capability](../done/ZP-2026-0109.6-tauri-ipc-policy-and-capability-isolation.md) 与 [0109.7 持久化恢复](../done/ZP-2026-0109.7-persistence-atomicity-and-corruption-recovery.md) 已完成，长期边界已回填至相应 architecture 文档。全量前端 319 files、3925 passed、1 skipped（4 workers），Rust 487 passed、13 ignored，外部 z-pet-tool Python 64 passed；构建与文档门禁通过。真实 WebView IPC 138 checks 和 AI 配置冷重启验收通过；DComp 按默认范围排除。外部 z-pet-tool 配套提交为 `eabfbf6`；IPC 权限变更合并需维护者人工确认。其余子任务仍以各自状态目录为准，父任务尚未整体完成。
