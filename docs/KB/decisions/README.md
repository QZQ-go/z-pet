# Decisions

全局性轻量 ADR（Architecture Decision Record），承接影响系统边界、跨模块契约或产品方向的、已由人类确认的决策。

子域级决策继续放在对应目录（如 [design/action-orchestration-workspace/decisions/](../../design/action-orchestration-workspace/decisions/README.md)）；只有跨越单个子域、需要全局可检索的决策进入本目录。

## 命名

当前决策：

- [0001 — z-pet 自有桌宠聊天框架](./0001-own-companion-chat-framework.md)（accepted，2026-09-12）
- [0002 — z-pet 代码与角色素材许可证](./0002-project-and-asset-licenses.md)（accepted，2026-09-14）
- [0003 — Pi Provider 与凭据职责边界](./0003-pi-provider-and-credential-ownership.md)（accepted，2026-09-14）
- [0004 — 桌宠助理、自有空间与极简权限体验](./0004-companion-assistant-workspace-and-permissions.md)（accepted，2026-09-15）
- [0005 — macOS 仅支持 Apple Silicon](./0005-macos-apple-silicon-only.md)（accepted，2026-09-17）
- [0006 — Agent 型开源产品对标基线](./0006-agent-product-benchmark-baseline.md)（accepted，2026-09-20）
- [0007 — 冻结风铃镇（异闻簿）附加产品线](./0007-freeze-story-product-line.md)（accepted，2026-10-02）
- [0008 — Character Context 保持研究与编写阶段 Sidecar](./0008-character-context-research-sidecar.md)（accepted，2026-10-07）
- [0009 — 快速开发期不做旧版数据兼容](./0009-no-legacy-data-compatibility.md)（accepted，2026-10-24）
- [0010 — 桌宠包在线安装：MVP 自动入库，不增加最终确认](./0010-live-zpet-install-without-confirmation.md)（accepted，2026-10-27）
- [0011 — 受管 Python：首版随应用分发，保持组件化](./0011-managed-python-distribution.md)（accepted，2026-11-01）
- [0012 — 桌宠套组包显式升级与单槽恢复](./0012-suite-package-upgrade-recovery.md)（accepted，2026-11-21）
- [0013 — 共享工作区、单宠专属绑定与用户 profile 分区](./0013-shared-workspace-and-profile-partitions.md)（accepted，2026-11-28）
- [0014 — 会话执行生命周期独立化](./0014-conversation-execution-lifecycle.md)（accepted，2026-12-02）
- [0015 — Pi 托管独立版聊天会话，Tauri 管理宿主生命周期](./0015-pi-session-kernel-and-host-control.md)（accepted，2026-12-04）
- [0016 — 桌宠体验优先，Agent 能力从属](./0016-desktop-pet-first-agent.md)（accepted，2026-12-19）
- [0017 — 单屏工作区覆盖层沿用 WebView，暂缓 NSH 迁移](./0017-webview-single-display-overlay.md)（accepted，2026-12-24）
- [0018 — 每只桌宠一条主聊天，按需另开独立对话](./0018-companion-and-work-chat.md)（accepted，2026-12-24，2026-12-25 修订）
- [0019 — 自定义桌宠按动作素材携带静息衔接与翻牌演出](./0019-portable-pet-clips.md)（accepted，2026-12-29）
- [0020 — 应用内置小 Z 与可编辑副本分离](./0020-app-owned-default-xiaoz.md)（accepted，2026-12-30）

```text
NNNN-slug.md
```

编号从 `0001` 顺序分配，不复用已删除决策的编号。

## 模板

```markdown
# <决策标题>

- Status: accepted | superseded by NNNN | deprecated
- Date: YYYY-MM-DD
- Deciders: <谁裁决>
- Sources: <任务 ID、调研报告、讨论入口>

## Context

为什么现在需要做这个决策；约束与备选背景。

## Decision

做了什么选择，边界划在哪里。

## Consequences

带来的影响、后续义务与风险。

## Alternatives

考虑过但放弃的方案及原因。
```

`Status: superseded` 的决策不删除，保留追溯链。
