ID: ZP-2026-0090
Kind: feature
Priority: P1
Title: 智谱 ZCode 对标的 BigModel / Z.ai 连接路线
Owner: qzq
Created: 2026-09-27
Updated: 2026-09-27
Scope: ai, provider, console, product
Source: 智谱 ZCode 官方模型连接文档（2026-09-27 核对）
Depends-On: ZP-2026-0087, ZP-2026-0088
Related: ZP-2026-0012, ZP-2026-0036

# 智谱 ZCode 对标的 BigModel / Z.ai 连接路线

## 目标

参考 ZCode 的首启账号连接、Coding Plan / 通用 API 区分和远端模型权限机制，为 z-pet 提供可理解的智谱连接路径；不把 ZCode 的桌面账号服务直接变成 z-pet 的运行时依赖。

## 当前事实与外部参考

- ZCode 首次启动提供 Z.ai、BigModel 账号连接和 API Key 三条入口。
- ZCode 明确区分 Coding Plan 专属 endpoint 与通用余额 endpoint，并根据账号权限返回模型。[ZCode 官方文档](https://zcode.z.ai/cn/docs/configuration)
- z-pet 当前 `zhipu-glm` 只面向通用 API，默认模型和 discovery 仍是静态配置。[service preset catalog](../../../src/ai/ai-service-preset-catalog.ts)

## 计划分步交付

1. 先实现“通用智谱 API / Coding Plan API”两个明确服务模式，展示对应地址和模型范围。
2. 允许用户选择 BigModel 国内、Z.ai 海外或自定义兼容地址，避免靠隐藏字段猜测。
3. 使用远端模型列表和账号返回的权限作为候选事实，默认不启用订阅外模型。
4. 评估 OAuth / 账号登录是否值得单独实现；若不实现，明确标注为 API Key 路线。
5. 为 Coding endpoint、通用 endpoint、错误账号类型和模型无权限增加 loopback / mock 测试。

## 验收标准

- [ ] 用户能在界面上理解 Coding Plan 和通用余额不是同一 API 地址。
- [ ] 两类 endpoint 都能独立保存、发现模型并聊天。
- [ ] 错误 endpoint、错误账号类型和模型权限不足能给出具体修复建议。
- [ ] 不依赖 ZCode 本地配置文件、登录状态或私有运行时。
- [ ] 是否加入 OAuth 由单独决策记录确认，不因 API Key 路线实现而隐式承诺。

## 非目标、风险与回滚

- 不复制 ZCode 的套餐购买、额度展示或账号服务。
- 智谱 API、模型和套餐变化很快，所有内置推荐必须允许远端列表和手动模型覆盖。

