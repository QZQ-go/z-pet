ID: ZP-2026-0091
Kind: feature
Priority: P1
Title: AI 设置首配界面与服务商选择简化
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-27
Scope: console, ai, ui
Source: 2026-09-27 AI 模型配置开源发行审计；OpenBitFun / ZCode 对标
Depends-On: ZP-2026-0086, ZP-2026-0087, ZP-2026-0088
Related: ZP-2026-0029, ZP-2026-0033

# AI 设置首配界面与服务商选择简化

## 目标

降低第一次选择服务商、填写 Key、选择模型和处理失败的认知负担，让设置页优先回答“桌宠现在是否能聊天、下一步该做什么”。

## 当前事实与入口

- [provider picker](../../../src/console/ai-settings-provider-picker.ts) 首屏展示大量云端服务，搜索只匹配 ID、名称和分组。
- [form dialog](../../../src/console/ai-settings-form-dialog.ts) 同时包含连接名、Key、地址、模型管理和兼容模式。
- 连接卡片显示测试历史，但没有直接的“开始聊天 / 修复连接”主动作。[configuration card](../../../src/console/ai-settings-configuration-card.ts)

## 计划分步交付

1. 首屏只展示少量推荐路径，完整服务商通过搜索和“更多服务”进入。
2. 搜索扩展到描述、模型、认证方式和本地 / 云端标签。
3. 将“连接首配”和“模型管理”“高级兼容设置”拆成渐进式步骤。
4. 连接列表显示“可聊天 / 未验证 / 缺 Key / 地址错误 / 最近失败”，提供直接修复入口。
5. 对已保存连接提供“开始聊天”“测试”“编辑”“删除并清除凭据”等清晰动作。

## 验收标准

- [ ] 首次用户无需理解 provider id、apiFormat 或 endpoint path 即可完成推荐路径。
- [ ] 560×420、820×620、1100×760 下首配表单不产生横向溢出，焦点和返回路径可用。
- [ ] 高级字段不会阻塞普通云端和本地服务首配。
- [ ] 失败状态都有就地恢复动作，不要求用户重新创建连接。
- [ ] 视觉验收遵守 [z-pet UI workflow](../../../.agents/skills/z-pet-ui-workflow/SKILL.md)。

## 非目标、风险与回滚

- 不复制 OpenBitFun 或 ZCode 的完整界面，只借鉴短列表、集中编辑、模型管理分离和首启入口。
- 不改变已经完成的多连接和会话级选模语义。

