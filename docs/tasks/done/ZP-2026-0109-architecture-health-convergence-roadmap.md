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

## 当前交接摘要

11 个子任务均已独立验收并进入 done。三个波次及独立 UTF-8 修复的长期边界已回填 architecture；末次统一前端测试 324 files、4006 passed、1 skipped，构建、文档门禁与聊天 SQLite 专项通过。父任务完成边界、顺序与证据汇总，具体实现和验证限制以各子任务记录为准。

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

- 十一个子任务均有独立目标、非目标、验收标准、依赖和回滚说明。
- 子任务不重复打开已完成的 0013、0068、0083、0106，而是明确扩展范围和兼容边界。
- 每个实现子任务至少执行 `npm test`、`npm run build`、`npm run docs:check`；涉及 Rust / IPC / 包格式时补充对应专项测试。
- 完成后把稳定边界回填到 `docs/architecture/`，并将父任务与子任务的证据互相链接。

## 非目标

- 本父任务不直接改动产品行为、公开 `.zpet` 版本或权限策略。
- 不把所有债务合并成一次大迁移；每个子任务必须能单独回滚。

## 第二波验收（历史，2026-10-07）

[0109.4 跨语言契约](./ZP-2026-0109.4-cross-language-contract-parity.md)、[0109.5 包构建与素材身份](./ZP-2026-0109.5-zpet-package-and-asset-identity.md)、[0109.6 IPC / Capability](./ZP-2026-0109.6-tauri-ipc-policy-and-capability-isolation.md) 与 [0109.7 持久化恢复](./ZP-2026-0109.7-persistence-atomicity-and-corruption-recovery.md) 已完成，长期边界已回填至相应 architecture 文档。该阶段全量前端 319 files、3925 passed、1 skipped（4 workers），Rust 487 passed、13 ignored，外部 z-pet-tool Python 64 passed；构建与文档门禁通过。真实 WebView IPC 138 checks 和 AI 配置冷重启验收通过；DComp 按默认范围排除。外部 z-pet-tool 配套提交为 `eabfbf6`；IPC 权限变更合并需维护者人工确认。第二波验收时其余子任务尚未整体完成，此处保留该阶段证据。

## 第三波与整体验收（2026-10-07）

- [0109.8 Character Context](./ZP-2026-0109.8-character-context-contract-decision.md)：ADR 0008 确认研究 / authoring sidecar，通过独立 lint 阻止将其当作运行时 schema；persona/lore 仍按现有 schema 人工映射，Hatch 只接受已有 interaction profile。
- [0109.9 文档门禁](./ZP-2026-0109.9-architecture-doc-and-task-freshness-gates.md)：日期、代码声明锚点和 done 当前交接摘要门禁已落地；73 项专项通过，包括交叉审查发现的注释 / 字符串旧锚点和历史标题漏报反例。
- [0109.10 聊天持久化](./ZP-2026-0109.10-chat-persistence-boundary.md)：桌面 SQLite 为唯一默认事实源，初始化失败阻断发送、重试保草稿，异步写失败按会话提示；browser-only、demo 与注入 store 各有明确边界。真实 SQLite 专项 31 项通过；浏览器受控故障下 1100 x 760、820 x 620、560 x 420 核验均无横向溢出，DComp 排除。
- 末次统一 `npm test -- --maxWorkers=4`：324 files、4006 passed、1 skipped；`npm run build`、`npm run docs:index`、`npm run docs:check` 和 `git diff --check` 通过。文档门禁保留 0037 将实体触控板实测交给独立 doing 0010 的一条人工复核 warning，不影响本路线验收。

2026-10-07：第一波 0109.1 / .2 / .3、第二波 .4 / .5 / .6 / .7、第三波 .8 / .9 / .10 和独立 .11 均已进入 done，父任务同步关闭。本轮未提交或推送；既有 IPC 权限变更的合并确认要求仍按 .6 记录执行。
