ID: ZP-2026-0085
Kind: security
Priority: P1
Title: AI 凭据 IPC、存储与生命周期加固
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-27
Scope: ai, tauri, security, persistence
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: ZP-2026-0084
Related: ZP-2026-0057, ZP-2026-0036

# AI 凭据 IPC、存储与生命周期加固

## 目标

收窄 API Key 的访问边界，补齐连接删除、换 Key、迁移和跨平台存储语义，使开源发行版不会向普通 WebView 暴露全部明文凭据。

## 当前事实与入口

- [Tauri handler](../../../src-tauri/src/lib.rs) 公开注册 `ai_get_credential`、`ai_read_local_credentials`、`ai_write_local_credentials` 等命令。
- [AI commands](../../../src-tauri/src/commands/ai.rs) 中读取命令会返回明文凭据表。
- 默认凭据存储是 `~/.zpet/credentials.json`，当前仅依赖 Unix `0700/0600` 权限。[credential boundary](../../architecture/ai/ai-credential-boundary.done.md)
- [delete connection](../../../src/console/ai-settings-panel.ts) 目前只删除 settings，不同步删除 credential。

## 计划分步交付

1. 将公开 IPC 收敛为保存、删除、存在性检查、发起请求等 intent API；删除或隔离全部 secret-return API。
2. 为凭据命令增加窗口 / capability 边界和参数校验，确保其他 WebView 无法批量读取或写入。
3. 删除连接时提供“同时删除本机凭据”语义，换 Key 时可显式清除旧 Key，并处理旧 provider key fallback。
4. 评估并实现 macOS Keychain、Windows Credential Manager、Linux Secret Service 或加密文件迁移；在无法使用系统存储时明确提示风险。
5. 对保存、删除、迁移、备份和恢复增加 secret 不进入日志、诊断、导出包的静态和运行时检查。

## 验收标准

- [ ] 任意普通 renderer 都不能通过 IPC 获取全部 Key 或任意写入凭据表。
- [ ] 删除连接后，用户选择删除的 credential ref 不再存在；保留凭据时 UI 明确显示保留原因。
- [ ] 设置页不需要读取明文 Key 即可显示“已配置 / 缺少 / 不可用”。
- [ ] Windows、macOS、Linux 分别有存储策略、权限和迁移测试；权限失败不会静默成功。
- [ ] 诊断、聊天历史、suite 导出和备份 UI 均不包含明文 Key。
- [ ] Rust / TypeScript 测试、`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。

## 非目标、风险与回滚

- 不在本任务中实现 OAuth provider；只保证现有 API Key 生命周期安全。
- 同一 OS 用户下本地进程仍可能读取应用可用的秘密，安全文案不能承诺绝对隔离。
- 存储迁移必须保留旧文件备份和可回滚路径，禁止无确认删除用户已有凭据。

