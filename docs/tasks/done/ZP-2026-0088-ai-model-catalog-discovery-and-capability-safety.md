ID: ZP-2026-0088
Kind: maintenance
Priority: P1
Title: AI 模型目录、发现与能力安全
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-02
Scope: ai, console, provider, models
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: ZP-2026-0087
Related: ZP-2026-0019, ZP-2026-0035

# AI 模型目录、发现与能力安全

## 目标

降低静态模型 ID 漂移造成的首配失败，明确远端模型的来源、权限和能力，避免一次刷新就把所有远端模型自动启用。

## 当前事实与入口

- [service preset catalog](../../../src/ai/ai-service-preset-catalog.ts) 直接维护大量推荐模型，部分 Provider 禁用 discovery。
- [model discovery controller](../../../src/console/ai-settings-model-discovery-controller.ts) 在模型管理页面会把远端模型全部加入并启用。
- readiness 主要检查模型已启用、地址合法和凭据存在，不检查模型是否真的存在或账号是否有权使用。[ai-chat-readiness.ts](../../../src/ai/ai-chat-readiness.ts)

## 计划分步交付

1. 将“内置推荐、远端发现、用户手动添加、最近可用”分成明确来源。
2. 发现结果默认展示为候选，不自动启用全部模型；用户可批量或逐项启用。
3. 保存模型目录版本、最后发现时间和失效原因；远端刷新不删除手动模型。
4. 对模型 ID、权限、上下文、视觉和工具能力建立 unknown 状态，不从名称猜测真实能力。
5. 为静态推荐增加版本、更新时间和远端失败后的手动 / 上次可用回退。

## 进度

- 2026-09-28 步骤 1-5 实现完成，进入 verifying：
  - 来源分层沿用 `AiConnectionModelSource`（recommended / remote / manual / legacy），模型管理与默认模型选择器按“当前连接 / 远端发现 / 推荐 / 手动”分组；远端发现确认过的模型把 `lastSeenAt` 与来源升级为 remote（“最近可用”事实）。
  - discovery controller 重写：刷新结果一律先落为候选 metadata（`enabled:false`、`source:"remote"`），不加入启用列表、不自动选中；模型管理与连接表单统一语义。候选区渲染合并“本次结果 + 持久化候选”，重开可见；提供“启用全部候选（N）”批量按钮与逐项勾选。刷新从不删除或禁用既有模型。
  - 连接级 `discovery` 记录（`AiConnectionDiscoveryRecord`：lastSeenAt / lastRefreshAt / errorKind / statusCode / modelCount / catalogVersion）随草稿与保存持久化，端点 / 凭据 / 协议变化时清除；`computeAiModelCatalogVersion` 按排序去重模型 ID 生成 FNV-1a 目录版本；失败只记录原因不清成功事实。
  - 能力安全：删除 `ai-model-routing.ts` 的模型名视觉推断（gpt-4o/4.1/5 前缀），route vision 只认显式 `supportsVision === true`，unknown 保守为 false——图片附件在能力未知时保持阻断提示；模型行能力标签显式区分“视觉/工具/上下文 未知 | 不支持 | 已知”，推荐区展示内置目录版本 `AI_RECOMMENDED_MODEL_CATALOG_REVISION`（2026-09-28.1）与“未逐一验证”说明，手动输入说明未验证状态。
  - 发现失败 / 空结果按 errorKind + statusCode 输出分类可恢复文案（401/403→Key 被拒、404→接口不存在、429→限流、超时、空列表），均声明“已保存模型保持不变”。
  - readiness 新增非阻断 `note`：无匹配 connectionTest 时提示“模型尚未验证”，上次测试失败时给出错误类别；聊天 composer 在 ready 状态下显示 `data-chat-model-verification` 状态行，不阻断发送。
  - Rust `ai_discover_models` 的 `lastSeenAt` 改为 ISO 8601 UTC（前端 `formatAiModelLastSeenLabel` 兼容旧 `unix:<secs>` 持久化）。
- 2026-09-28 验证：`npm test` 3260 passed / 1 skipped（新增 store / discovery helper / readiness note / 面板候选与批量启用 / 持久化候选重开 / 空列表 / 失败记录持久化测试，改写旧“自动启用”断言为新候选语义）；`npm run build`、`npm run docs:check`、`npm run check:submodules` 全绿；`cargo check` + Rust ai 测试 157 passed / 8 discovery passed。视觉 QA（console-smoke `ai-models` / `ai-edit`，DPR 2）：1100x760 / 820x620 / 560x420 均无水平溢出（对话框与文档流），发现区宽度 671/671/455px；刷新后候选未勾选、批量启用 10→12 项、按钮消失，能力标签显示“视觉未知/工具未知/上下文未知/未验证”，目录说明与手动未验证说明可见；截图在本环境超时不可用（同 ZP-2026-0087），以 DOM 度量为证。
- 架构事实回填 `docs/architecture/ai/ai-provider-configuration.done.md`（候选发现语义、连接级 discovery 记录、能力 unknown 与 readiness note、代码位置）。

## 验收标准

- [x] 刷新远端模型不会静默启用或删除现有模型。（面板测试：刷新后列表项数不变、候选未勾选；失败刷新保留手动模型）
- [x] 用户能看到模型来源、最近发现时间和能力未知状态。（模型行来源/能力未知标签 + 发现区“上次刷新”与目录版本 + 连接总览“模型目录”行）
- [x] 远端列表为空、401、403、404、429、超时和返回异常时都有可恢复提示。（`getAiModelDiscoveryStatusMessage` 按 errorKind + statusCode 分类；空列表有专门提示；面板测试覆盖 401/429/空列表）
- [x] 内置推荐失效时仍可手动输入模型并获得明确的“未验证”状态。（推荐区标注目录版本与未逐一验证；手动添加说明未验证；无 discovery 服务的手动路径测试既有覆盖）
- [x] 聊天前能区分“结构上已配置”和“已验证模型可用”。（readiness `note` + composer 非阻断状态行；readiness 测试覆盖未验证 / 上次失败 / 已验证 / 其他模型记录四种）

## 非目标、风险与回滚

- 不承诺模型目录永远准确；UI 必须承认服务端权限和模型列表是最终事实。
- 能力未知时不能为了顺利发送而偷偷发送图片或工具请求。

## 收尾记录（2026-10-02）

- 审核结论：验收通过，移入 `done/`。
- 审核依据：五项验收标准均已勾选；候选模型、能力 unknown、失败恢复和 readiness 提示均有单测、Rust 检查、构建 / 文档门禁及三档 DOM 验证，架构事实已回填。截图通道超时已明确记录，未被当作截图证据使用。
