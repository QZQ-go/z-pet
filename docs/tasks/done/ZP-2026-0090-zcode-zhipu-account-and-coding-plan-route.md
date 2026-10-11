ID: ZP-2026-0090
Kind: feature
Priority: P1
Title: 智谱 ZCode 对标的 BigModel / Z.ai 连接路线
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-29
Scope: ai, provider, console, product
Source: 智谱 ZCode 官方模型连接文档（2026-09-27 核对）
Depends-On: ZP-2026-0087, ZP-2026-0088
Related: ZP-2026-0012, ZP-2026-0036, ZP-2026-0091, ZP-2026-0093

# 智谱 ZCode 对标的 BigModel / Z.ai 连接路线

## 当前交接摘要（2026-09-29）

已完成：智谱连接拆成四个用户可见服务预设（BigModel 通用 / BigModel Coding Plan / Z.ai 通用 / Z.ai Coding Plan），全部走 `openai-compatible + openai-chat-completions + 显式根地址`，复用既有 service preset、credential policy、native transport 与 ZP-2026-0088 的远端模型候选机制；新增 `src/ai/ai-zhipu-route.ts` 输出端点错配 / Key 类型 / 模型权限的脱敏修复建议契约，并最小接线到连接表单字段反馈与连接测试 toast；Rust 侧补齐智谱计费类拒绝的错误归类与 5 个 loopback 测试。2026-09-29 使用用户提供的真实 Key 完成四条 `/models` 和五次最小聊天探针，结果与限制见 [真实联调验收报告](../../material/reports/zhipu-live-key-acceptance-2026-09-29.md)。

收尾：真实 Key 已完成联调；当前账号未触发 1113 / 余额不足，官方兼容 API 也没有公开余额查询端点，因此耗尽余额后的处理以 loopback smoke 和发行契约测试作为可重复门禁，不伪造真实账单耗尽证据。连接卡片大规模重排由 ZP-2026-0091 承接（本任务只提供可消费契约，见「给 0091 / 0093 的接口」）；OAuth / 账号登录维持不实现（见下）。

下一步：无。任务验收已按“真实 Key 正常调用 + 合成 1113 处理 smoke”口径收口；发行级 E2E 的独立 fresh 启动问题归 ZP-2026-0093 继续处理。

## 目标

参考 ZCode 的首启账号连接、Coding Plan / 通用 API 区分和远端模型权限机制，为 z-pet 提供可理解的智谱连接路径；不把 ZCode 的桌面账号服务直接变成 z-pet 的运行时依赖。

## 当前事实与外部参考

外部官方事实（全部带核对日期，详见 [material 报告](../../material/reports/zhipu-bigmodel-zai-api-endpoint-research-2026-09-28.md)）：

- BigModel（国内，docs.bigmodel.cn，2026-09-28 核对）：
  - 通用 API 根地址 `https://open.bigmodel.cn/api/paas/v4`（OpenAI Chat Completions 兼容，Bearer Key）。
  - GLM Coding Plan 专用根地址 `https://open.bigmodel.cn/api/coding/paas/v4`；官方明确 Coding 端点不能替换为通用端点，通用端点调用会按量扣余额、余额不足时报 1113。
  - 套餐 Key 在编程套餐页面创建；团队套餐 Key 与平台其他 Key 不通用。
  - 官方 FAQ 当前列出所有套餐支持的模型为 GLM-5.3 / GLM-5.3-Flash；套餐额度按每 5 小时 + 每周限额恢复，耗尽后不扣其他余额。
- Z.ai（海外，docs.z.ai，2026-09-28 核对）：通用根地址 `https://api.z.ai/api/paas/v4`，Coding 根地址 `https://api.z.ai/api/coding/paas/v4`，账号规则与 BigModel 对应一致。
- 实测探测（2026-09-28，无凭据 GET）：四个根地址下的 `/models` 均返回 401 而非 404，说明模型列表端点存在且需要 Key。2026-09-29 带用户提供的真实 Key 重测，四个地址均返回 200 和 11 个 `data[]` 模型；Coding 目录包含通用模型，不能仅凭目录判断套餐权限。
- ZCode 首启提供 Z.ai、BigModel 账号连接和 API Key 三条入口；z-pet 不读取 ZCode 本地配置、登录态或私有运行时。
- z-pet 实现前：`zhipu-glm` 只有一个通用预设，discovery 为 `none`，推荐目录是旧快照。

## 实现说明

- `src/ai/ai-service-preset-catalog.ts`：新增 `zhipu-glm-coding`、`zai-glm`、`zai-glm-coding` 三个预设；`zhipu-glm` 更新展示名、推荐快照（glm-5.3 / glm-5.2 / glm-5.1 / glm-5v-turbo）并把 discovery 从 `none` 切到 `openai-models`。四个预设都允许通过既有「修改 API 地址」入口改自定义兼容地址。推荐目录版本升至 `2026-09-28.2`。
- Coding 预设只推荐官方套餐事实源列出的 glm-5.3 / glm-5.3-flash；订阅外模型由远端 `/models` 候选承接（默认不启用，勾选后才启用）。
- `src/ai/ai-zhipu-route.ts`：非敏感路线描述 + 端点错配检测 + 错误类别到修复建议的映射；只输出静态文案与已知端点路径。
- 接线：连接表单字段反馈（`ai-settings-form-dialog.ts`，含无诊断时的端点错配前置提示与地址输入的就地更新）、已保存连接测试 toast（`ai-settings-connection-test-toast.ts` + `ai-settings-panel.ts` 传入连接上下文）。
- Rust `routing.rs` `map_ai_http_status`：中文「余额不足 / 欠费」与英文 insufficient/credit balance 类 body、以及 HTTP 402，归入现有 `invalid-credential` 类别（key 存在但 provider 拒绝该账号），不再落入误导性的 `unsupported-capability`。
- 不新增 OAuth / 账号登录：首启向导账号路径继续走通用服务商选择；是否做 OAuth 由单独决策记录确认，本次不隐式承诺（验收项 5）。
- 不复制 ZCode 的套餐购买、额度展示或账号服务；套餐额度恢复规则只作为限流错误的修复文案出现。

## 给 0091 / 0093 的接口

- `resolveAiZhipuRouteDescriptor({ servicePresetId?, baseURL? })` → `{ region: "bigmodel" | "zai", mode: "general" | "coding", servicePresetId, baseURL } | undefined`。
- `getAiZhipuEndpointMismatch({ servicePresetId?, baseURL? })` → `{ expectedBaseURL, actualBaseURL, message } | undefined`（仅当实际地址命中另一条已知智谱官方端点时返回；自定义代理不误报）。
- `getAiZhipuRouteRepairAdvice({ errorKind?, servicePresetId?, baseURL? })` → `{ field: "credential" | "baseURL" | "modelId" | "summary", message } | undefined`。
- 0091 连接卡片重排可直接消费 `field` 定位可修正位置；0093 聊天失败摘要可复用同一映射（诊断契约里的 baseURL 只有 origin，路径级判断需附带连接上下文）。

## 验收标准

- [x] 用户能在界面上理解 Coding Plan 和通用余额不是同一 API 地址。四个预设展示名携带平台 + 模式，预设 note 说明专用地址与计费差异；表单在错配时给出具体提示。
- [x] 两类 endpoint 都能独立保存、发现模型并聊天。预设即连接合并边界的一部分（服务商 + 兼容模式 + API 根路径）；两类端点的发现与连接测试有 Rust loopback 覆盖（`/api/coding/paas/v4/chat/completions`、`/api/coding/paas/v4/models` 等）；聊天走既有 `openai-compatible + openai-chat-completions` native/genai 路线（该路线已有独立测试矩阵）。真实账号端到端联调留给人工验收。
- [x] 错误 endpoint、错误账号类型和模型权限不足能给出具体修复建议。见 `ai-zhipu-route.test.ts` 与 panel 测试；Rust loopback 覆盖 401 拒 Key、1113 余额不足、套餐外模型三类归类。
- [x] 不依赖 ZCode 本地配置文件、登录状态或私有运行时。实现只消费公开文档端点；无任何 ZCode 路径引用。
- [x] 是否加入 OAuth 由单独决策记录确认，不因 API Key 路线实现而隐式承诺。本次未实现 OAuth，也未在 UI 承诺账号登录。

## 非目标、风险与回滚

- 不复制 ZCode 的套餐购买、额度展示或账号服务。
- 智谱 API、模型和套餐变化很快，所有内置推荐必须允许远端列表和手动模型覆盖。
- 风险：当前 Key 的真实 `/models` 结构已确认是 OpenAI `data[]`，但 Coding 目录比静态套餐模型快照更宽，不能把目录当作权限证明；本次真实请求未触发 1113，且 `/usage` / `/balance` 均为 404，余额耗尽响应仍无法用该账号直接复现（loopback 按 400 模拟，402 / 403 也已归类）。
- 回滚：删除三个新预设与 `ai-zhipu-route.ts` 即回到单一 `zhipu-glm` 通用预设；`map_ai_http_status` 的计费归类改动独立且向后兼容。

## 证据与回执

- TypeScript：`src/ai/ai-zhipu-route.test.ts`（10 例）、`src/ai/ai-service-preset-catalog.test.ts`（快照 + 端点推断）、`src/console/ai-settings-panel.test.ts`（预设默认值、Coding Key 拒绝建议、已保存连接 toast 建议、端点错配前置提示）、`src/console/ai-settings-wiring.test.ts`（推荐模型）。
- Rust：`src-tauri/src/commands/ai/tests.rs` 五个 `zhipu_*` loopback 测试（连接测试、模型发现、401 拒 Key、1113 余额、套餐外模型）。
- 全量：`npm test`（288 files / 3277 通过）、`cargo test --lib`（446 通过）、`npm run build`（tsc + vite + pi 资源）、`npm run docs:check`、`npm run check:submodules` 在本 worktree 通过。
- 外部证据：[docs/material/reports/zhipu-bigmodel-zai-api-endpoint-research-2026-09-28.md](../../material/reports/zhipu-bigmodel-zai-api-endpoint-research-2026-09-28.md)。
- 真实联调证据：[docs/material/reports/zhipu-live-key-acceptance-2026-09-29.md](../../material/reports/zhipu-live-key-acceptance-2026-09-29.md)。
- 收尾 smoke：`npx vitest run ops/ai-loopback-provider-fixture.test.mjs ops/run-ai-release-e2e.test.mjs`（43 tests passed，含 `zhipu-balance` 1113 与 `invalid-credential` 归类契约）。

## 收尾记录（2026-09-29）

- 真实 Key 已验证四条官方 `/models`、通用 / Coding Chat Completions 和 `data[]` 响应形状；真实调用未触发余额不足。
- 余额耗尽不是可安全构造的真实账号场景，且官方兼容 API 没有余额查询端点；采用 loopback `zhipu-balance`（HTTP 400、code `1113`、中文余额错误）和发行契约测试验证产品行为。
- 本任务不引入 OAuth、账号登录、套餐购买或额度展示；这些仍是明确非目标。
- 发行级 E2E 本次单独尝试在 `fresh` 阶段因缺少 `ZPET_E2E_RESULT` 失败，未产生智谱请求；该问题属于 ZP-2026-0093，不影响本任务的 0090 smoke 收口。
