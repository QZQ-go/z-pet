ID: ZP-2026-0016
Kind: security
Priority: P1
Title: Production dependency security audit
Owner: qzq
Created: 2026-09-10
Updated: 2026-09-10
Scope: production-dependencies
Source: user-reported npm audit findings
Parent: -
Children: -
External-Issue: GHSA-v245-v573-v5vm; GHSA-866g-f22w-33x8
Severity: high + low
Depends-On: -
Related: docs/architecture/ai/ai-provider-integration.done.md; docs/architecture/ai/ai-chat-runtime-events.done.md

# 目标

核对生产依赖审计中 `linkify-it` 与 `@ai-sdk/provider-utils` 两项风险是否真实存在、在 z-pet 中是否可达，并完成兼容范围内的安全升级与回归验证。

# 当前事实与入口

- `npm audit --omit=dev` 当前报告 9 项生产漏洞，其中 `linkify-it@5.0.1` 为 GHSA-v245-v573-v5vm / CVE-2026-59887，高危；`@ai-sdk/provider-utils` 的 `4.0.24` 与 `4.0.26` 副本受 GHSA-866g-f22w-33x8 / CVE-2026-8769 影响。
- `src/chat/pet-chat-message-rendering.ts` 使用 `markdown-it`，并显式设置 `linkify: false`。这能阻止当前聊天 Markdown 渲染路径调用 linkify-it，但不能消除生产安装树中的漏洞。
- 当时的浏览器 AI SDK fallback 入口（ai-sdk-text-stream-runner，文件已随 ZP-2026-0129 的执行层收敛退役删除）OpenAI、OpenRouter 及显式 fallback 路线会动态加载 `ai` 与 provider SDK。
- 当前锁文件把多个 AI SDK 包固定在受影响版本；当前 package.json 的主版本范围允许提升到安全补丁版本。

# 验收标准

- `markdown-it` 的生产依赖解析到 `linkify-it >= 5.0.2`，且 `npm ls linkify-it` 不再出现受影响版本。
- 所有生产树中的 `@ai-sdk/provider-utils` 解析到 `>= 4.0.33`，且不再保留 `4.0.24` / `4.0.26` 副本。
- `npm audit --omit=dev` 不再报告这两项生产漏洞。
- Markdown 安全渲染、AI SDK fallback、连接测试和项目既有测试通过。
- `npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。

# 修复与回滚

优先采用当前主版本内的安全补丁升级，不引入 npm override，也不改变 provider 路由或聊天 Markdown 配置。若回归失败，回滚 `package.json` 与 `package-lock.json` 到本任务前版本，再单独评估 override 或更窄版本组合。

# 证据与回执

- 官方 advisory：[GHSA-v245-v573-v5vm](https://github.com/advisories/GHSA-v245-v573-v5vm) / CVE-2026-59887 指出 `linkify-it <= 5.0.1` 的 `mailto:` 扫描循环会导致二次复杂度 DoS，首个修复版本为 `5.0.2`；[GHSA-866g-f22w-33x8](https://github.com/advisories/GHSA-866g-f22w-33x8) / CVE-2026-8769 指出 `@ai-sdk/provider-utils` 的 4.x 版本在 `4.0.33` 前的 JSON / status response handler 无共享响应体大小限制。
- 初始 `npm audit --omit=dev`：9 项生产漏洞（1 high、8 low）。初始依赖树包含 `linkify-it@5.0.1`、`@ai-sdk/provider-utils@4.0.24` 和 `4.0.26`。
- 可达性核对：聊天 Markdown 在 `src/chat/pet-chat-message-rendering.ts` 中设置 `linkify: false`；markdown-it 的 linkify 规则在该配置下直接跳过，实际渲染 140 KB 重复 `mailto:` 输入未调用 linkifier、未生成自动链接。但独立 `linkify-it@5.0.1` 处理同输入约耗时 1.4 秒，说明依赖中的缺陷真实存在，配置只是当前路径缓解。
- AI SDK fallback（当时的 ai-sdk-text-stream-runner 入口，已随 ZP-2026-0129 退役删除）动态加载 `ai` 与 provider SDK；OpenAI、OpenRouter 及显式 SDK fallback 路线会进入该路径。升级前的 provider-utils response handler 直接调用 `response.text()`；升级后实际安装的 `@ai-sdk/provider-utils@4.0.51` 通过 `readResponseWithSizeLimit` 读取 JSON/status response，并可在超出 `2 GiB` `Content-Length` 时提前拒绝。
- 修复结果：`markdown-it` 解析到 `14.3.1` / `linkify-it@5.0.2`；AI SDK 相关包在当前主版本内更新，生产树统一到 `@ai-sdk/provider-utils@4.0.51`。未使用 npm override，未改变 provider route 或 `linkify: false` 配置。
- 验证：`npm audit --omit=dev` 为 0 vulnerabilities；相关 AI / Markdown 回归 106 tests 通过；完整 `npm test` 为 201 files / 1951 tests 通过；`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过；`git diff --check` 通过。

# 结论

两项风险均真实存在，应修复。`linkify-it` 在当前聊天入口不是已知可达触发面，但生产依赖仍包含高危缺陷，且未来配置变化可能重新开放；`@ai-sdk/provider-utils` 位于实际可用的浏览器 SDK fallback 路径，远端异常响应可能造成客户端内存资源消耗。当前修复已完成，生产依赖审计恢复通过。

# 收尾记录

- 结果：完成。两项生产依赖漏洞已在当前主版本范围内升级修复，`npm audit --omit=dev` 清零，完整测试、构建、文档和子模块门禁通过。
- 遗留：审计同时确认 Tauri native AI 路径仍有未设上限的响应体读取；该风险不由 npm 依赖升级覆盖，已单独登记为 [ZP-2026-0017](../done/ZP-2026-0017-native-ai-response-budget.md)（2026-09-26 完成归档）。
