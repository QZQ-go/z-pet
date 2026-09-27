ID: ZP-2026-0084
Kind: bug
Priority: P0
Title: AI 配置 bootstrap 状态与持久化一致性
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-27
Scope: ai, bootstrap, persistence, tauri
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: -
Related: ZP-2026-0067, ZP-2026-0026, ZP-2026-0035

# AI 配置 bootstrap 状态与持久化一致性

## 目标

消除 AI 设置、凭据和聊天窗口之间的静默降级。应用必须明确知道配置处于加载中、已持久化、降级或不可用状态；用户不能在只写入内存或 localStorage 时看到正常保存成功。

## 当前事实与入口

- [console bootstrap](../../../src/bootstrap/console-app.ts) 在凭据和设置加载上使用 1500ms 超时，失败后传入 `undefined`。
- [console app](../../../src/console/app.ts) 缺失凭据 store 时创建内存 store。
- [AI wiring](../../../src/console/ai-settings-wiring.ts) 缺失设置 store 时回退浏览器存储。
- [chat bootstrap](../../../src/chat/pet-chat-bootstrap.ts) 可能稍后读取另一份 Tauri AppLocalData store。
- [bootstrap timeout](../../../src/bootstrap/bootstrap-timeout.ts) 会在超时后丢弃晚到结果。

## 计划分步交付

1. 定义统一的 AI bootstrap state 和错误类别，区分加载超时、读取失败、只读降级和已持久化。
2. 让控制台和聊天共享同一组已解析的 settings / credential service，避免各自创建 fallback。
3. 生产环境禁止自动使用 memory credential store；测试和浏览器 demo 继续显式注入内存实现。
4. 保存前确认凭据和设置写入完成；失败时保留草稿并提供重试，不把降级状态标记为成功。
5. 增加超时、权限失败、晚到结果、重启和跨 WebView 读取一致性回归。

## 验收标准

- [ ] 任何 Tauri 持久化失败都会显示可修正状态，不能静默回退为正常可用。
- [ ] 控制台保存后，聊天窗口立即读取同一条连接、同一 `credentialRef` 和同一模型。
- [ ] 应用重启后，成功保存的设置和凭据仍可用；未成功落盘的内容不会伪装成已保存。
- [ ] bootstrap 超时不会产生“当前窗口可用、聊天窗口不可用”的双状态。
- [ ] 测试和浏览器 demo 可继续使用显式 memory store，生产代码路径没有隐式 memory fallback。
- [ ] 新增单元、集成和至少一条桌面重启验收；`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。

## 非目标、风险与回滚

- 本任务不决定最终使用系统 Keychain 还是加密文件；只先保证状态和持久化语义可靠。
- 若真实设备的持久化加载普遍超过 1500ms，应延长为可观测的异步加载，而不是继续缩短超时。
- 回滚可保留现有 fallback，但必须恢复显式 degraded 状态和阻断保存。

