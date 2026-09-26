ID: ZP-2026-0080
Kind: decision
Priority: P2
Title: 旧 native AI 聊天 adapter 退场裁决
Owner: qzq
Created: 2026-09-26
Updated: 2026-09-26
Scope: ai, chat, tauri
Source: ZP-2026-0019 收尾分流（三类残余流量需产品/架构裁决后才能删除旧实现）
Depends-On: ZP-2026-0019
Related: ZP-2026-0017, ZP-2026-0022

# 旧 native AI 聊天 adapter 退场裁决

## 目标

裁决 genai 迁移后旧 native HTTP adapter（`src-tauri/src/commands/ai/providers/` 四文件与流式 `build_request` 分支）承接的三类残余流量的去向，完成删除或确认永久保留。

## 待裁决项

1. **pet action 工具请求**（仅非流式 `ai_complete_text_chat`；流式从不发送工具 schema）：`suggest_pet_action` 由 `AI_PET_ACTION_TOOL_CALLS_ENABLED` 控制且默认关闭，从未真实服务验证。选项：迁移到 genai（schema 注入 + ToolCallChunk 解析 + 拒绝后无工具重试，loopback 可锁定行为）/ 放弃该高级切片（表情反馈不依赖它）/ 永久保留 legacy。
2. **SDK 改写形状**：`::` 命名空间、Go 根地址 `minimax-` 前缀、OpenAI/Gemini/Responses 的 `-<effort>`（及 Gemini `-zero`）后缀模型。genai 按定义无法忠实发送这些 ID；删除旧实现即放弃原样上屏承诺或接受行为回归（`qwen3-max` 等是真实模型名）。
3. **隐式默认 endpoint**（未配置根地址时的 wecodemaster 兜底；本机凭据已失效 401）。选项：恢复凭据验证后迁入 genai / 改为显式报错消灭隐式兜底（老配置行为变化）/ 保留。

## 前置条件

- ZP-2026-0019 的 live 补验完成（OpenCode Go 与 Responses 入口已备；Anthropic / Gemini 需凭据）：限流期间仅 loopback 覆盖。
- 涉及删除的合并按治理规则需要维护者人工确认。

## 背景事实源

- 迁移现状与边界：[ZP-2026-0019](../done/ZP-2026-0019-rust-genai-chat-transport.md) 的"旧实现保留边界"、[Provider Integration](../../architecture/ai/ai-provider-integration.done.md#rust-genai-native-transport)。
