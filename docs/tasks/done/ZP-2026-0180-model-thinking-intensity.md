ID: ZP-2026-0180
Kind: feature
Priority: P1
Title: 按模型调整思考强度
Owner: qzq
Created: 2026-11-26
Updated: 2026-11-26
Scope: ai-settings, ai-runtime
Source: 用户要求在模型行参考 OpenBitFun 加入思考强度下拉
Related: docs/architecture/ai/ai-provider-configuration.done.md, docs/design/control-console-ui-design.md

# 按模型调整思考强度

## 目标

在 AI 设置的模型池行内为当前明确支持 reasoning 的 DeepSeek Chat Completions 推荐模型提供「思考强度」下拉，统一呈现自动、关闭、轻、高、最大，并把所选项持久化到对应模型及真实聊天请求。

## 验收标准

- 新旧模型设置均可读取，旧配置缺少字段时保持 provider 默认行为。
- 下拉只出现在已知支持的 DeepSeek 推荐模型上，操作无需打开编辑窗口。
- 自动省略 reasoning 覆盖，关闭发出明确的 DeepSeek thinking disabled 参数，其他档位进入 provider 原生映射。
- 交互可键盘操作，窄窗口无横向溢出，选项保存后保持焦点。
- 前端、native worker 与 Pi 运行资源契约同步，测试和必需构建 / 文档门禁通过。

## 当前交接摘要

配置字段、模型池控件、Pi 请求 plumbing、DeepSeek 关闭映射及 product / architecture / design 文档已完成。思考强度按模型保存；标题任务与普通聊天共用这一模型设置。

## 验收证据

- 控制台真实 smoke 页面 `http://127.0.0.1:1420/?view=console-smoke&scenario=ai-single` 于 2026-11-26 在 1100×760、820×620、560×420，DPR 1 验收；三个尺寸的文档与主滚动区均无横向溢出。逐项选择「最大」后，模型行显示更新值且焦点留在原下拉。测试按钮仍留在行内，操作组宽度在最窄窗口也完整容纳。
- `npm test`：422 个测试文件通过，6,077 项通过，2 项跳过。
- `npm run build`：Pi protocol 10 资源、authoring 组件、TypeScript 和 Vite 生产构建通过。Vite 输出已有大块 chunk 提示。
- `npm run docs:check` 通过。
- `npx vitest run ops/pi/agent.test.mjs ops/pi/worker-runtime.test.mjs`：135 项通过，覆盖 DeepSeek 开关 / 强度请求体与 worker 参数传递。
- `cargo test --manifest-path src-tauri/Cargo.toml --lib route_supports_configured_completions_and_request_preserves_text_priority --no-fail-fast` 通过，验证 native 到 Pi 的 reasoning payload 白名单。
