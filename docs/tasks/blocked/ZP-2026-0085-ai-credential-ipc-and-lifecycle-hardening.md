ID: ZP-2026-0085
Kind: security
Priority: P1
Title: AI 凭据 IPC、存储与生命周期加固
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-25
Review-After: 2026-11-01
Scope: ai, tauri, security, persistence
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: ZP-2026-0084
Related: ZP-2026-0057, ZP-2026-0036

# AI 凭据 IPC、存储与生命周期加固

## 当前交接摘要（2026-10-25）

- 已完成：凭据单项 intent IPC、窗口白名单、refs-only 前端状态、删除连接 / 换 Key 生命周期、存储健康提示及自动化防线；既有实现与 2026-09-28 回执见历史记录。
- 当前阻塞：原预验收列出的安全取舍仍缺本任务可追溯的维护者确认——系统钥匙串 / keyring 不作为默认后端、Windows 明文文件 + ACL 风险文案、pet-lab mutation 白名单；Windows ACL 与 Linux 权限失败的实机证据也未补齐。实现已存在或长期文档已描述，不等于这些人工确认已完成。
- 已解除的旧等待：[ZP-2026-0129](../done/ZP-2026-0129-ai-upstream-runtime-convergence.md) 已记录 macOS / Windows 安装运行时、WebView 与真实 provider 验收，且已退役 WebView SDK 和 native/genai 执行层；不再以“缺 Windows 随包 Node / installer smoke”阻塞本任务，也不再要求恢复旧 SDK 明文解析路径。普通安装与聊天通过不替代 ACL / 权限负例。
- 解除条件：qzq 关联已有安全批准记录或明确接受 / 调整上述三项边界，并安排 Windows ACL 与 Linux 权限负例验收；完成后按验收缺口恢复执行，不因本次整理自动关单。
- 复查：qzq 于 **2026-11-01** 检查决策记录、平台验证条件及证据归属；这是记录复查日期，不是完成承诺，也未创建自动提醒。本轮只核对文档，任务转入 blocked。

## 当前剩余验收

- [ ] 关联维护者对默认凭据后端、Windows 风险文案与 pet-lab mutation 白名单的明确确认；若选择修改，另记录实现与回滚范围。
- [ ] 在 Windows 实测凭据文件 / 用户目录 ACL、权限失败和存储健康提示；普通用户进程可读取的威胁边界不误述为加密隔离。
- [ ] 在 Linux 实测目录 / 文件权限收紧与读取 / 写入失败反馈；不以其他平台测试结果替代。

## 历史实施记录（2026-09-28）

实现已完成并全部自验通过，等待维护者验收。核心交付（dev 分支提交 `85dfdaf4` → `590a3599` → `0d7c29df`）：

- **凭据 IPC 收敛为单项 intent 命令**：移除公开注册的 `ai_get_credential`、`ai_set_credential`、`ai_delete_credential`、`ai_read_local_credentials`（批量明文读取）、`ai_write_local_credentials`（整表覆盖写入）；新增 `ai_save_local_credential`（单项保存，空白=删除）、`ai_delete_local_credential`（连接级 ref + 旧 provider id fallback key）、`ai_list_local_credential_refs`（仅 ref 无值）、`ai_resolve_local_credential`（发起 provider 请求前的单项明文解析，窗口受限）。任意普通 WebView 无法再获取全部 Key 或任意写入凭据表。
- **窗口 / capability 边界与参数校验**：mutation 白名单（pet-console / main / pet-lab），resolve 白名单（main / pet-chat / pet-quick-input / pet-story）；credential ref 白名单格式校验；越权返回 `ai-credential-window-not-allowed`（Rust 测试覆盖全部窗口组合）。
- **前端 intent credential store**（`createIntentAiCredentialStore`）：只持有"已配置 ref 集合"，`getSnapshot` 永不暴露明文；AI Gateway native 路径只用存在性状态，仅 sdk fetch 路径按需解析单个明文；保存回滚检查改用存在性；删除连接 / 换 Key 全部走单项命令。
- **删除连接与换 Key 生命周期**：删除改为确认框，默认勾选"同时删除本机保存的 API Key（含旧版共享 Key）"，保留时 toast 明确显示保留原因；清理失败不静默（连接仍删除但明确告知残留 Key 与后续动作）；编辑表单新增"清除已保存的 Key"。视觉验证过 console-smoke ai-list / ai-edit（1100x760 与 560x420@2x，无溢出）。
- **存储策略显性化与 keychain 评估**：新增只读 `ai_get_credential_storage_health`（平台策略 / 权限实测 / 风险提示 key）；控制台 AI 高级页显示"本机凭据存储"风险说明（Windows 明文 + ACL 依赖明示）。系统钥匙串评估结论为不作为默认后端（Linux headless 不可用、无确认迁移违反回滚约束），keyring 依赖已移除；结论与约束已回填 [credential boundary](../../architecture/ai/ai-credential-boundary.done.md)。
- **脱敏静态防线**（`src/ai/ai-provider-runtime-boundary.test.ts`）：invoke handler 只注册 intent 凭据命令；已移除的批量命令名与旧实现工厂不得回到任何前端源码；Rust 命令诊断 payload 只含 ref 名与布尔存在性信号。

验证基线（2026-09-28，dev 分支）：`npm test` 282 文件 3200 例零失败；`npm run build`、`npm run docs:check`、`npm run check:submodules`、`cargo test --lib`（424 通过）全绿；桌面重启 E2E `npm run ops:ai-persistence-e2e` 在新 intent 命令路径下 `ALL CHECKS PASSED`（save 进程走 main 窗口单项保存，冷启动读回同一 credentialRef / 模型 / 状态 configured / 原生凭据可用）。

## 历史维护者预验收（2026-09-28）

- 已修复清除旧 Key 与保存新 Key 的异步竞态：清除 pending 期间锁定 save/test-save/clear，锁跨表单重挂载保留，成功、失败和同步异常都会解锁。
- 已修复 `legacy_provider_id` 可注入任意凭据表 key 的边界漏洞；低层读取现在强制验证 provider id，并有回归测试。
- 自动证据：凭据相关 Rust 测试 30/30、credential boundary 28/28、完整 `npm test` 283 文件 3214 passed、Rust `cargo test --lib` 427 passed、13 ignored；构建、文档、子模块、持久化 E2E 全通过。
- 待维护者裁决/实机确认：是否接受移除 keychain/keyring 作为默认后端；Windows 明文文件 + ACL 风险文案；`pet-lab` 凭据 mutation 白名单；Windows ACL、installer/runtime smoke 与 Linux 权限路径尚未在本机实测，Windows 交叉检查还缺 bundled `zpet-node-x86_64-pc-windows-gnu.exe`。

待维护者裁决的风险点：keychain 后端与 keyring 依赖的移除（凭据安全决策）、Windows 平台明文文件 + ACL 风险提示策略、pet-lab 进入凭据 mutation 白名单（hatch provider 账号凭据只写不读）。

## 目标

收窄 API Key 的访问边界，补齐连接删除、换 Key、迁移和跨平台存储语义，使开源发行版不会向普通 WebView 暴露全部明文凭据。

## 初始问题基线（历史，2026-09-27）

以下为修复前现象；公开批量凭据 IPC 与仅删除 settings 的旧路径已被本任务替代。当前实现入口以 [credential boundary](../../architecture/ai/ai-credential-boundary.done.md) 和顶部摘要为准。

- [Tauri handler](../../../src-tauri/src/lib.rs) 公开注册 `ai_get_credential`、`ai_read_local_credentials`、`ai_write_local_credentials` 等命令。
- [AI commands](../../../src-tauri/src/commands/ai.rs) 中读取命令会返回明文凭据表。
- 默认凭据存储是 `~/.zpet/credentials.json`，当前仅依赖 Unix `0700/0600` 权限。[credential boundary](../../architecture/ai/ai-credential-boundary.done.md)
- [delete connection](../../../src/console/ai-settings-panel.ts) 目前只删除 settings，不同步删除 credential。

## 计划分步交付

1. [x] 将公开 IPC 收敛为保存、删除、存在性检查、发起请求等 intent API；删除或隔离全部 secret-return API。（4 个 intent 命令 + `ai_has_chat_credential` 保留；批量命令移除并加静态防线）
2. [x] 为凭据命令增加窗口 / capability 边界和参数校验，确保其他 WebView 无法批量读取或写入。（mutation / resolve 双白名单 + credential ref 校验 + 全窗口组合测试）
3. [x] 删除连接时提供“同时删除本机凭据”语义，换 Key 时可显式清除旧 Key，并处理旧 provider key fallback。（确认框默认勾选清理、保留原因 toast、编辑表单清除按钮、`ai_delete_local_credential(ref, legacy)` 双清理）
4. [x] 评估并实现 macOS Keychain、Windows Credential Manager、Linux Secret Service 或加密文件迁移；在无法使用系统存储时明确提示风险。（评估结论：不默认迁移 keychain（理由见交接摘要与 boundary 文档）；实现存储策略健康检查命令 + 控制台风险提示行 + 三平台策略/权限/迁移测试）
5. [x] 对保存、删除、迁移、备份和恢复增加 secret 不进入日志、诊断、导出包的静态和运行时检查。（静态边界测试 3 例新增；诊断 payload 只含 ref/布尔；intent store 快照无明文；既有 redaction 测试保留）

## 已有实现与自动化验收（2026-09-28）

以下勾选不替代顶部“当前剩余验收”中的安全确认和平台实测。

- [x] 任意普通 renderer 都不能通过 IPC 获取全部 Key 或任意写入凭据表。（批量命令移除 + 窗口边界 + `ai-provider-runtime-boundary.test.ts` 静态检查 + `credential_commands_authorize_only_intended_windows`）
- [x] 删除连接后，用户选择删除的 credential ref 不再存在；保留凭据时 UI 明确显示保留原因。（`ai-settings-panel.test.ts` 删除语义测试：取消勾选保留 Key + 保留原因 toast；勾选清理连接级与 legacy key）
- [x] 设置页不需要读取明文 Key 即可显示“已配置 / 缺少 / 不可用”。（配置卡片/概览基于 `getCredentialStatus`（refs 集合）；intent store 同步接口不持有明文）
- [x] Windows、macOS、Linux 分别有存储策略、权限和迁移测试；权限失败不会静默成功。（`credential_storage_health_reports_platform_policy_and_unix_permissions` 按 cfg 分支覆盖三平台策略 + 权限实测 + 写路径收紧；迁移语义测试；所有 fs 错误 map_err 传播）
- [x] 诊断、聊天历史、suite 导出和备份 UI 均不包含明文 Key。（诊断 payload 静态检查；既有 gateway/trace redaction、suite 导出排除、备份加密测试全部保留并通过）
- [x] Rust / TypeScript 测试、`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。（3200 例零失败；cargo 424 通过；四门禁全绿；桌面重启 E2E 通过）

## 非目标、风险与回滚

- 不在本任务中实现 OAuth provider；只保证现有 API Key 生命周期安全。
- 同一 OS 用户下本地进程仍可能读取应用可用的秘密，安全文案不能承诺绝对隔离。
- 存储迁移必须保留旧文件备份和可回滚路径，禁止无确认删除用户已有凭据。（据此评估否决默认 keychain 迁移；未来引入系统存储必须用户显式触发并单独立项，已写入 boundary Invariants）
