# Pi 收敛切片真实调用与随包验收

日期：2026-10-19（UTC+8）。归属：[ZP-2026-0129](../../tasks/doing/ZP-2026-0129-ai-upstream-runtime-convergence.md) / [ZP-2026-0036](../../tasks/doing/ZP-2026-0036-pi-provider-credential-productization.md)。

本轮验证 operation/auth-status/probe 基础、兼容 Chat 的真实文本与一次受控工具往返，并修复验收发现的路由、认证策略和原生 EOF 问题。P2a 仍未闭环，默认连接测试尚未迁入 Pi。

这是 2026-10-19 的验收快照，记录当日提交前后的状态。2026-10-20 后续切片已将 Pi 已接管的兼容 Chat `ai_test_connection` 接入 protocol-7 probe，并让同范围 auth-status 通过一次性 stdin 临时 CredentialStore 调用 Pi `checkAuth()`；本报告中的“尚未”措辞仅适用于本快照时点。

## 环境与方法

- macOS 27.0.1 / Apple Silicon；基于 `4608ef7291d535a2adf5b42acb39e5e55ff8a84d` 加本轮未提交工作区。
- Pi AI / Agent Core 1.3.0；随包私有 Node 24.21.0（最低 22.19）；chat protocol 6，catalog / operation protocol 7。
- 用户已授权使用现有 API 做本任务实测。凭据仅在内存中读取并通过子进程 stdin 注入；子进程不继承用户环境凭据、CLI 配置或 HOME。未修改用户连接、凭据存储或默认模型。
- 每次固定短 prompt，`maxRetries=0`。文本输出上限 512 token；工具请求每轮上限 1,024 token、最多允许一次 `read`，成功样例共两轮模型调用；probe 固定 16 token、关闭全部工具。上限不是实际用量或费用。
- 工具宿主是本机验收 harness，只允许读取临时合成文件，拒绝其他工具与路径；随机文件内容不出现在原始 prompt，模型必须经工具结果正确回传。该实测覆盖 worker RPC；Rust broker 权限由独立 loopback 验证。
- stdout 严格检查 ready、帧版本、唯一终态、最后帧、EOF 和退出码；检查 stdout/stderr 不含实际 Key。只保留脱敏摘要，不保留真实凭据、原始回复、请求正文或供应商原始错误体。

## 真实调用结果

| 场景 | 实际模型 / 预算 | 观察与结果 |
| --- | --- | --- |
| DeepSeek 官方短文本 | `deepseek-flash` / 512 | HTTP 200，回复精确匹配 `OK`，唯一 completed，exit 0；895 ms，ready 81 ms |
| Go 短文本 | `deepseek-v4.1-flash` / 512 | HTTP 200，回复精确匹配 `OK`，唯一 completed，exit 0；2,899 ms，ready 82 ms |
| Go 受控读取 | `deepseek-v4.1-flash` / 每轮 1,024 | 两次 HTTP 200，恰好一次 read，最终完整回传随机文件内容，唯一 completed，exit 0；7,914 ms，ready 68 ms |
| DeepSeek 固定 probe | `deepseek-flash` / 16 | 有限 error，exit 1；额外内存采样确认 HTTP 200、16 个 completion token 全用于推理、可见文本为 0、finish_reason=length，未记成功 |
| Go 固定 probe | `deepseek-v4.1-flash`、`glm-5.3-flash` / 各 16 | 均返回有限 provider-unavailable error、exit 1，协议完整；尚无成功的真实 16-token probe 证据，不把文本512成功外推到probe |
| Go 目录与 Haiku 候选 | `/models`；`claude-haiku-5-5` | 目录 HTTP 200、列出 37 项；Haiku probe 失败，工具请求 HTTP 400，无工具执行。目录出现不证明当前套餐和 Chat 路线可执行 |

上述首轮正例来自生成后的 worker。对应非敏感 requestId：`live-deepseek-text-1792383762342`、`live-go-text-1792383811698`、`live-go-tool-1792383814599`。probe 的窄错误结果不包含 HTTP 状态；表中 DeepSeek 的 HTTP / 推理原因来自另一次注入 fetch 的内存观察，不外推到 Go。

最终将修复后的 macOS 调试 app 复制到 checkout 外，隔离 HOME/PATH 后使用其中的私有 Node 和 worker 复测：

| 场景 | requestId | 结果 |
| --- | --- | --- |
| DeepSeek 文本 | `live-deepseek-text-1792384133504` | HTTP 200、OK、completed、exit 0；743 ms，ready 44 ms |
| Go 文本 | `live-go-text-1792384134250` | HTTP 200、OK、completed、exit 0；3,242 ms，ready 51 ms |
| Go 受控读取 | `live-go-tool-1792384137508` | 两次 HTTP 200、恰好一次 read、完整随机内容、completed、exit 0；9,040 ms，ready 46 ms |
| Go 固定16-token probe | `live-go-probe-flash-1792384146549` | 有限 provider-unavailable、exit 1；3,326 ms，ready 44 ms，保留为失败 |

全部复测均只有一个终态、无额外终态帧或 Key 输出，临时文件与 app 副本已清理。

## 验收中发现并修复

1. **Go 被 resolver 错判为 provider mismatch。** 产品保存 `providerId=openai-compatible`，对应 binding 的上游身份为 `opencode-go`；补齐这一合法组合。26 个产品预设的 provider 身份、Go 原 endpoint 与跨 provider 拒绝均补回归。
2. **无 preset 的兼容连接忽略显式认证策略。** resolver 现在为此路线遵守 `required` / `optional` / `none`。`none` 即使收到非空 Key 也不向执行器或 HTTP 转发，`required` 缺 Key 在请求前失败；auth-status 与 probe 结果一致。未提供策略仍为 legacy optional，固定套餐的策略不受覆盖。
3. **Rust 未向单请求 worker 发送 EOF。** Tokio Unix `ChildStdin.shutdown()` 不关闭管道，严格等 EOF 的 operation worker 因此超时。operation 和 catalog 的写入完成后显式释放 stdin；保留严格 ready / 结果 / EOF / exit 校验。旧 Node 22.15 会提前跳过的测试，在私有 Node 24.21 下实际暴露该故障。

## 随包与工程验证

- `npm test`：私有 Node 24.21.0 下 356 个文件、4,633 项全部通过、0 skipped；包含最新 resolver/auth-status/probe 回归。
- `npm run build`：由最终 Tauri build 的 beforeBuildCommand 执行，通过类型检查、Pi 资源构建与 Vite 构建。
- macOS debug `.app` 已包含 Rust EOF 修复；未签名，未发布。`check-installed-runtime.mjs` 的 15 项检查全部通过：checkout 外启动、无系统 Node/用户配置、污染 PATH/NODE_OPTIONS、应用 entitlements 下 hardened Node 真实本地 HTTP，以及资源/架构/版本/损坏恢复边界。
- 同一个 checkout 外 app 的 auth-status / catalog-list / probe 都完成 ready + 唯一 operation-result + EOF + exit 0；目录非空；probe 本地 HTTP fixture 实际收到 `max_tokens=16`、无 tools、无 Authorization，即便请求提供了合成假 Key。分别耗时957 / 57 / 95 ms。
- 完整 `cargo test`：563 passed / 13 ignored，main/doc 各0项；`pi_transport` 私有 Node 回归为 23 passed / 2 ignored。另行显式运行三个原生 `bundled_worker_` loopback（批准/拒绝/取消、七工具与命令失败、搜索生命周期）和跨进程诊断 journal 的 HTTP 失败脱敏用例，四项全部通过。其他 ignored 入口涉及真实凭据、平台或个人环境，本轮没有无差别启用。
- `npm run docs:check` 与 `git diff --check` 通过；未提交或推送本轮工作区。

macOS 自检复现入口（先按 [ZP-2026-0128](../../tasks/verifying/ZP-2026-0128-pi-sdk-upgrade.md) 构建 debug app）：

```bash
src-tauri/binaries/zpet-node-aarch64-apple-darwin ops/pi/check-installed-runtime.mjs \
  --app "$PWD/src-tauri/target/debug/bundle/macos/z-pet.app" \
  --unsupported-node /usr/local/bin/node
```

生成资源的 worker SHA-256：

| 工件 | SHA-256 |
| --- | --- |
| `worker.mjs` | `c0869282785952603cc167b1cd663895d521a88028c52affe3b3609ae1bd6711` |
| `probe-worker.mjs` | `6edfd9520f11792b14e7f5c566fce9b0a107a2be5898669ff3950446ebba1dba` |
| `auth-status-worker.mjs` | `a2870250fc03769050978c838ee1ed7876136e83e61c341c38e9302163db9607` |

## 后续边界

- chat / title 尚未共用新 resolver/auth adapter；Pi CredentialStore / `checkAuth()`、auth-status UI、默认 `ai_test_connection` 和 probe 诊断接线仍待完成。
- 真实 16-token probe 兼容性仍需解决；本轮没有放宽非空文本要求或增加 probe 预算。
- Windows x64、Responses、Anthropic / Gemini、图片、其他付费 provider 和正式签名发布未覆盖。没有据此切换默认路由或删除旧执行层。
- 临时合成文件与安装包副本在验收后清理；本机 `local/` 仅保留忽略的 harness 与脱敏 JSON 摘要，关键结论以本报告为持久证据。
