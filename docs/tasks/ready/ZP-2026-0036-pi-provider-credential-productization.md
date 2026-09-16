ID: ZP-2026-0036
Kind: feature
Priority: P1
Title: Pi provider 与凭据产品化
Owner: qzq
Created: 2026-09-14
Updated: 2026-09-16
Scope: ai, settings, credentials, tauri, pi
Source: follow-up from ZP-2026-0024 and ADR 0003
Depends-On: ZP-2026-0022
Related: ZP-2026-0024, docs/KB/decisions/0003-pi-provider-and-credential-ownership.md

# Pi provider 与凭据产品化

2026-09-16：修正任务编号冲突，本任务改用 ZP-2026-0036；右键菜单定位任务保留原编号。历史提交不改写，关联本任务时使用新 ID。

## 目标

落实 ADR 0003 已接受的职责边界：z-pet 继续拥有连接、凭据 UX、安全存储与审计边界，Pi 负责 provider / model catalog、wire protocol、API key resolution 和 provider-specific OAuth refresh。把当前仅供 OpenCode Go 验收的窄 Pi 路线升级为可维护的连接级产品能力，同时避免把 Pi CLI 的 `auth.json` 变成应用运行时依赖。

## 当前事实

- 当前 Pi worker 仍由 z-pet 为每次请求解析并传入单个 API key，provider route 固定在已验收的 OpenCode Go chat-completions 路径。
- 设置页、连接测试和模型发现仍有 native provider 事实源；若聊天先迁移到 Pi 而这些能力不迁移，会产生连接状态和实际执行不一致。
- z-pet 已有 connection-scoped `credentialRef`、0600 本机凭据文件和 provider fallback；该文件权限不是加密，也不能直接承担长期 OAuth refresh token 的强隔离承诺。
- Pi `CredentialStore` 以 provider 为键，而 z-pet 允许同一 provider 多连接；适配器必须绑定当前 `connectionId`，不能把 Pi 的 provider scope 直接升级为应用全局数据模型。

## 包含

- 以锁定 Pi 版本的 `Models` / provider factory 取代新增的 z-pet provider wire adapter，并建立受支持 provider / model 能力子集。
- 设计 connection-scoped typed secret record，以及适配 Pi `CredentialStore` 的 `get` / `set` / 原子 `modify` / 删除 contract。
- 在可用平台接入 OS secure credential storage；明确当前本机文件迁移、fallback、恢复和删除语义。
- 设置页提供用户可理解的 API key / OAuth 配置状态、登录、重连和删除流程；renderer 不读回 secret payload。
- 让聊天、连接测试、认证状态与模型发现逐步使用同一 Pi provider 事实源，并保留明确的 native 回滚矩阵。
- 对 secret 日志脱敏、并发 refresh、连接切换、进程退出、迁移失败和回滚补齐自动化与少量真实 provider smoke。

## 不包含

- 修改 `PetActionIntent`、thinking / working / expression 生命周期或 Runtime 动作裁决。
- 直接读取、同步或接管用户的 OpenCode CLI `auth.json`。
- 因 Pi catalog 存在某 provider 就默认宣布 z-pet 支持它。
- 在本任务中删除全部 native provider fallback；每条路线须在能力与真实网络验收后逐项退场。
- 修改成员权限、CI secret、正式发布设置或自动迁移未确认的第三方凭据。

## 交付切片

- [ ] 固定 Pi provider / model capability schema、受支持矩阵、版本升级与 fail-closed contract。
- [ ] 定义 connection-scoped typed secret 格式和 Pi `CredentialStore` adapter，覆盖原子 `modify` 与并发 refresh。
- [ ] 落地 secure backend 与旧 0600 文件的显式迁移 / fallback；任何失败都不得丢失现有可用凭据。
- [ ] 让 Pi `Models` 驱动聊天、连接测试、auth status 和模型发现的同一事实源。
- [ ] 完成设置页 API key / OAuth 状态、登录、重连、删除与错误恢复流程，不向 renderer 回填 secret。
- [ ] 为已验收 provider 建立文本、图片、tool calling、取消、refresh 和错误分类矩阵；未验收能力保持关闭。
- [ ] 记录 native fallback 退场条件与回滚步骤，更新 AI 架构和用户配置文档。

## 验收标准

- [ ] 同一 provider 的两条连接可以持有彼此隔离的 typed secret；切换连接不会串用 key 或 OAuth record。
- [ ] Pi refresh 通过连接内串行、原子的 `modify` 持久化，崩溃或并发请求不会覆盖较新的 token。
- [ ] renderer、聊天数据库、preferences、套组、diagnostics 和日志均不包含 API key、refresh token 或 provider 原始 auth payload。
- [ ] API key 保存、OAuth 登录 / refresh、删除、旧文件迁移失败和 secure backend 不可用都有可恢复的产品状态。
- [ ] 聊天、连接测试、auth status 和模型发现对同一连接给出一致结果；native fallback 只能按已记录门控启用。
- [ ] OpenCode Go 至少完成一次短文本与一次受控 tool smoke，响应走 Go endpoint 且不误用 Zen 按量通道。
- [ ] 相关 Vitest、Rust tests、`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 和 `git diff --check` 通过。

## 风险与回滚

credential migration 和 OAuth refresh 涉及用户长期 secret，必须通过 Pull Request 明确风险并等待维护者人工确认。迁移采用保留旧记录、验证新 backend、再切换读取优先级的顺序；任何一步失败都回到原有 connection ref，不自动删除旧凭据。

Pi 版本升级可能改变 model catalog、auth record 或 refresh 语义。保持版本锁定、contract fixtures 和受支持子集；若新 Pi 路线回归，按 provider 关闭对应门控并恢复已验收 native fallback，不回滚用户的连接或聊天数据。
