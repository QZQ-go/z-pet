ID: ZP-2026-0087
Kind: feature
Priority: P1
Title: AI 服务预设认证模式与 API 地址灵活性
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-25
Scope: ai, console, provider
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: ZP-2026-0084
Related: ZP-2026-0036

# AI 服务预设认证模式与 API 地址灵活性

## 当前交接摘要（2026-10-25）

- 已完成：连接级 required / optional / none、可修改 endpoint、地址校验、预设切换隔离与表单入口；2026-09-28 的实现和视觉 / 自动化回执保留于历史章节。
- 当前执行层已由 [ZP-2026-0129](../done/ZP-2026-0129-ai-upstream-runtime-convergence.md) 统一为 Pi。共享认证适配与 keyless 出站无 Authorization 已有 fixture / 宿主 loopback 证据，见 [Responses 切片报告](../../material/reports/pi-responses-slice-acceptance-2026-10-20.md)；旧 genai 测试只证明当时实现，不能作为当前执行层验收。
- 当前剩余：在真实无鉴权 Responses 服务上完成桌面保存 → 模型发现 → 聊天闭环，并记录实际地址 / 协议与无认证头证据；区域 / 代理网关按所选受支持连接核对最终 endpoint，优先复用 0129 已记录的真实网关回执，仅补缺项，不要求穷举任意网关。Basic/custom headers 仍不在本任务范围。
- 下一步：qzq 选定可验收服务后，与 [ZP-2026-0093](../verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) 的六动作发行矩阵对齐证据。本轮未访问真实服务、未重跑 E2E，保留 verifying；不存在尚未完成的认证模式表单开发。

## 当前剩余验收

- [ ] 当前 Pi 路线的真实无鉴权 Responses 服务完成保存、发现与聊天，明确 fixture 与真实服务证据边界。
- [ ] 记录所选区域 / 代理网关与 0129 既有回执的逐项映射；补齐尚无证据的目标地址，明确未覆盖范围。

## 目标

让服务预设准确表达认证、协议和 endpoint，而不是把所有服务都压缩成“必填 API Key + 隐藏默认地址”。

## 初始问题基线（历史，2026-09-27）

以下限制已被本任务实现修复，保留作为需求来源，不是当前表单行为。

- [service preset catalog](../../../src/ai/ai-service-preset-catalog.ts) 将自定义 OpenAI-compatible 固定为 `required` Key。
- [render utils](../../../src/console/ai-settings-render-utils.ts) 对多数必填 Key 的云服务隐藏 API 地址输入。
- [settings panel](../../../src/console/ai-settings-panel.ts) 只对 custom 空地址做测试阻断。
- 智谱 Coding Plan、区域 endpoint、企业网关和无鉴权内网服务都无法被同一套表单自然表达。

## 计划分步交付

1. 把认证模式建模为 `required / optional / none`，允许自定义服务选择认证模式。
2. 让所有支持自定义 endpoint 的服务都能在不丢失 service preset 语义的情况下编辑地址。
3. 增加 URL 规范化、协议、origin、路径和 endpoint 组合的保存前校验。
4. 将服务商账号类型、协议格式、API 地址和 Key 输入组织成连续的连接步骤。
5. 对无 Key 本地服务、代理服务、区域地址和错误路径增加测试。

## 进度

- 2026-09-28 步骤 1 完成：`AiSettingsSnapshot.authPolicy` 连接级认证模式（仅 `custom-openai-compatible` 持久化非默认值），`getAiCredentialPolicyForSettings` / `resolveAiServicePresetCredentialPolicy` 解析覆盖，表单新增“认证方式”选择，readiness、网关、标题任务与连接卡片全链路生效；新增 catalog / store / panel / readiness 测试。
- 2026-09-28 步骤 2 完成：连接表单为支持自定义 endpoint 的服务（`requiresBaseUrl`）显示“API 地址”摘要行与“修改 API 地址”入口，展开后地址输入预填默认地址并显示“当前生效”摘要（随输入就地更新）；`aiSettingsFormEditingApiAddress` 编辑态进入 ConsoleAiSettingsState 并在切换服务商 / 重开表单时复位；切换 preset 后地址替换为新预设默认且不沿用旧值。视觉 QA（`?view=console-smoke&section=ai`，DPR 2）：1100x760 / 820x620 / 560x420 均无水平溢出，地址输入宽度 532/517/425px，对话框正文纵向滚动为设计行为；ego-browser 截图在本环境超时不可用，以 DOM 度量为证。注：`?view=console` 普通浏览器视图的 AI 区交互在基线同样不生效（非本任务引入），QA 走 console-smoke 表面。
- 2026-09-28 步骤 3 完成：`validateAiApiBaseURLInput` 在保存/测试前校验协议（仅 http/https）、URL 可解析性与主机名，错误地址禁用“测试并保存”、阻断“仅保存”（toast + 字段反馈，不落盘）；端点后缀/尾斜杠以非阻断说明展示（按原始输入校验，草稿地址已规范化）；测试覆盖错误路径与规范化说明。
- 2026-09-28 步骤 4/5 完成：连接表单字段序为 服务商 → 认证方式 → Key → API 地址 → 模型（高级兼容折叠）；切换 service preset / provider 时清理草稿 credentialRef 与已输入 Key，编辑态下切换预设分离为新建连接（toast 明确说明），原连接与已保存 Key 保持不变；自定义无鉴权服务补齐模型发现断言（credentialPolicy none 全链路）。测试覆盖区域地址、无 Key 本地/代理服务、preset 切换与错误路径。
- 2026-09-28 实现完成进入 verifying：`npm test`（3207+ 通过）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 全绿；架构事实回填 `docs/architecture/ai/ai-provider-configuration.done.md`（自定义服务 authPolicy 覆盖、地址入口与校验、编辑切换预设分离语义、代码位置）与 `docs/product/AI桌宠聊天产品说明.md`（首配流表述）。

## 历史维护者预验收（2026-09-28）

- 已补齐自定义 OpenAI-compatible 无 Key 的 Responses 连接测试、聊天和流式请求，确认不会发送空 `Authorization`。
- API 地址校验已在前端和 Rust native 层同时拒绝 userinfo、query、fragment，旧配置或导入数据不能绕过 UI 校验进入错误请求。
- 自动证据：Rust genai transport 23 passed、6 ignored；AI 命令相关 79 passed；前端 console 地址/面板测试 81 passed；完整 `npm test` 283 文件 3214 passed、1 skipped；构建、文档、子模块、持久化 E2E 全通过。
- 待维护者实机确认：真实无鉴权 Responses 服务上的桌面保存、模型发现和聊天；真实区域/代理网关的可达性。Basic/custom headers 仍属于本任务明确排除的 provider 私有参数范围。

## 已有实现与自动化验收（2026-09-28）

以下勾选记录当时的自动化覆盖；当前 Pi 与真实服务验收范围见顶部摘要和剩余清单。

- [x] 自定义无鉴权 OpenAI-compatible 服务可以保存、发现模型和聊天。（面板测试：authPolicy none 保存 + 发现请求 credentialPolicy none + 无 Key 凭据存储为空；readiness 测试：无 Key ready 且不触发凭据读取；聊天链路与 ollama 同走 credentialPolicy none 的 Rust 分支，真机 E2E 留待 ZP-2026-0093 门禁）
- [x] 用户可以为云服务修改区域、代理或企业网关地址，并看到当前生效地址摘要。（面板测试 + console-smoke 视觉 QA）
- [x] 空地址、错误协议、错误 endpoint 后缀和不支持的组合在保存或测试前被明确指出。（面板测试：缺协议/错误协议禁用测试并保存、仅保存被拦截不落盘、端点后缀非阻断说明）
- [x] 切换 service preset 时旧地址和旧 Key 不会被静默复用到不兼容服务。（面板测试：地址替换为新预设默认；编辑切换预设分离为新连接，旧 Key 原样保留、新 Key 独立）
- [x] 表单仍能隐藏高级字段，但存在明确的“修改 API 地址 / 认证方式”入口。（云服务摘要行 + 修改按钮；自定义服务认证方式选择；高级兼容保持折叠）

## 非目标、风险与回滚

- 不在本任务中维护每个 Provider 的全部私有参数；只建立通用认证和 endpoint contract。
- 服务端仍可能要求额外 header 或特殊协议，需通过兼容模式或自定义配置表达并在诊断中说明。
