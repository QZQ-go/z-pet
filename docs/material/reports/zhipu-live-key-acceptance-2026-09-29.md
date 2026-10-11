# 智谱 BigModel / Z.ai 真实 Key 联调验收（ZP-2026-0090）

- 验收日期：2026-09-29
- 验收方式：从本机凭据文件读取 Key，仅在内存中注入请求；未输出、保存或写入仓库任何 secret
- 目标：补齐带 Key 的 `/models`、Coding Plan 权限与真实余额可用性证据
- 凭据范围：单个用户提供的智谱 Key；无法仅凭 Key 判定其产品套餐归属

## 结果

### 带 Key 的模型发现

以下四个官方根地址均返回 HTTP 200，响应为 OpenAI 兼容的 `{ object, data[] }` 形状；每个返回 11 个模型，目录中包含 `glm-5.3`、`glm-5.3-flash`、`glm-5.3-flashx` 以及 `glm-4.5` 至 `glm-5.2` 的其他模型：

| 路线 | `/models` 结果 |
| --- | --- |
| BigModel 通用 `https://open.bigmodel.cn/api/paas/v4` | 200，11 个模型 |
| BigModel Coding `https://open.bigmodel.cn/api/coding/paas/v4` | 200，11 个模型 |
| Z.ai 通用 `https://api.z.ai/api/paas/v4` | 200，11 个模型 |
| Z.ai Coding `https://api.z.ai/api/coding/paas/v4` | 200，11 个模型 |

这验证了 z-pet 使用 `GET /models` 的真实返回结构，前端目录可以按 `data[]` 解析。实际 Coding 目录比任务创建时记录的“仅套餐内两个模型”更宽，不能再把模型 ID 是否出现在目录中当作 Coding Plan 权限证明。

### 最小聊天探针

每次请求均为非流式、`max_tokens: 1`、短提示，仅观察 HTTP 结果、响应形状和 usage，不记录正文：

| 路线 / 模型 | 结果 | usage |
| --- | --- | --- |
| BigModel 通用 / `glm-5.3` | 200，assistant 响应 | total 20 tokens |
| BigModel Coding / `glm-5.3-flash` | 200，assistant 响应 | total 20 tokens |
| BigModel Coding / `glm-4.5` | 200，assistant 响应 | total 20 tokens |
| Z.ai 通用 / `glm-5.3` | 200，assistant 响应 | total 20 tokens |
| Z.ai Coding / `glm-5.3-flash` | 200，assistant 响应 | total 20 tokens |

因此当前 Key 在本次验收时可同时访问 BigModel / Z.ai 两个域名的通用和 Coding Chat Completions 路线；Coding 端点对 `glm-4.5` 也没有返回模型权限错误。这个实测结果覆盖了真实连接和真实权限行为，但不能反推出账号购买了哪一种套餐，也不能把目录或一次成功请求解释为未来始终有权限。

### 余额行为边界

- 通用端点的真实聊天请求成功，并返回 `usage.total_tokens=20`，证明本次调用时账号余额或资源额度可用。
- 本次没有触发服务端的 1113 / 余额不足响应，因此不能声称已用真实账号验证“余额耗尽后的 HTTP 状态和 body”。
- 对四条路线尝试的 `/usage` 与 `/balance` 路径均返回 404；当前 OpenAI 兼容 API 没有可直接读取账户余额的公开接口。余额扣费与套餐余量需要在 BigModel / Z.ai 控制台查看，不能由 z-pet 的 `/models` 或 Chat Completions 响应推断。
- z-pet 的 1113、HTTP 402/403 和中英文余额错误归类仍由 Rust 映射与 loopback 测试覆盖；这部分是合成证据，不替代真实耗尽账号。

### OAuth 范围确认

本次没有 OAuth 或账号登录流程。实现只使用用户提供的 API Key、显式服务预设和 OpenAI 兼容 endpoint；不读取 ZCode 本地配置或登录态。OAuth / 账号授权继续属于 ZP-2026-0090 的明确非目标，需另行决策，不因本次 Key 联调引入。

## 可复现入口

- 真实探针：本次使用一次性 Node `fetch` 脚本，Key 仅从本机凭据文件读入内存，输出仅包含状态、模型 ID、响应结构和 token 数。
- 应用侧 TypeScript：`npx vitest run src/ai/ai-zhipu-route.test.ts src/ai/ai-service-preset-catalog.test.ts src/console/ai-settings-panel.test.ts src/console/ai-settings-wiring.test.ts`（4 files / 118 tests passed）。
- Rust 智谱专项：`cargo test --manifest-path src-tauri/Cargo.toml --lib commands::ai::tests::zhipu`（5 passed）。

