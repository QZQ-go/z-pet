# 小Z单章剧情原型边界

> 本文记录第一篇固定剧情原型；共同探索第二篇的当前实现见[第二版架构](./companion-adventure-v2.done.md)。
> 状态：done（单章原型，确定性测试与浏览器视觉验证通过）
> 最后更新：2026-09-15

产品范围见[小Z剧情体验](../../product/小Z剧情体验.md)，交付记录见 [ZP-2026-0031](../../tasks/done/ZP-2026-0031-xiao-z-story-prototype.md)。

## 职责

| 模块 | 职责 |
| --- | --- |
| `src/story/pet-story-model.ts` | 内置章节内容、当前选择白名单、线索和结局推进、已揭露上下文、公开档案投影 |
| `src/story/pet-story-store.ts` | 按 suite 隔离本机存档；通过重放选择验证进度和作者正文；长度限制与并发写入检查 |
| `src/story/pet-story-controller.ts` | 剧情列表、正文、摘要与输入；流取消、终态与迟到结果隔离；保存异常的恢复 |
| `src/story/pet-story-responder.ts` | 复用现有 persona / Gateway responder，在 native transport 前移除文件助理所需的 suite identity |
| `src/chat/pet-chat-app.ts`、`pet-chat-layout.ts` | 剧情入口和可替换工作区，复用同一个 companion stage 与反馈队列 |
| `src/chat/pet-chat-bootstrap.ts` | 惰性创建真实剧情 responder，不因打开目录就创建模型请求 |
| `src/styles/chat-story.css` | 剧情领域布局，复用共享控件与色彩 |

## 事实与模型

`StoryState` 固定 `version: 1`、`storyId: seventh-reminder`、`runId`、`suiteId`、称呼、beat、clues、可选 ending、摘要编辑标记、消息和选择记录。`advanceStory` 只接受当前节点的显式选择；重复、提前和结束后的选择无效。消息文本与自定义摘要不能授予事实。

模型请求包含当前套组人格、最多 4000 字符的场景上下文和最近至多 24 条 / 12000 字符剧情消息。上下文仅投影当前及已揭露的作者事实，不加载另一结局或未来正文。称呼与摘要以有限 JSON 数据标注，不能覆盖应用边界；模型可以误述事实，但不能改写持久进度。

固定剧情属于本地内容，不冒充模型生成。自由输入只接真实 responder；失败或无完整终态不提交 assistant 消息，可重试原用户消息。停止或退出使用 AbortController 并增加轮次版本，迟到文本、反馈和完成事件全部丢弃。请求期间不可推进剧情、删改摘要或另开存档；套组切换销毁当前 controller。

## 存储与分享

存储键为 `z-pet.story.v1.<encodeURIComponent(suiteId)>`，位于聊天 WebView 的 localStorage，完全独立于 ConversationStore 与 suite manifest。每份存档保存版本、选择记录与正文；读写时重放选择，验证 beat / clues / ending 和作者消息是否一致。字段按白名单重建，拒绝未知版本、重复 ID、非法推进、超长内容与矛盾状态。

每套组最多 20 份存档、每份最多 160 条消息、单消息最多 6000 字符、摘要最多 2000 字符、整体序列化存储最多 200 万字符。写入前比较本 controller 上次读到的原文，避免覆盖另一窗口的更新。存储错误保留待保存内存状态并显式提示，不继续修改进度；未知 / 损坏存档不被空数组覆盖。

公开档案从内置内容和合法结局重建，不复用用户摘要或对话。这是本机展示与复制功能，没有新增文件写入命令、`.zpet` 字段或云端传输。删除剧情存档与删除普通聊天分别执行。

## 工具与表现

事件仍保留 `suiteId` 以维持 persona 和桌宠反馈归属，但 `createStoryTextStreamRunner` 在调用 native runner 前移除请求的 `suiteId` 并设置 `disablePetActionTools: true`。当前 native `streaming/mod.rs` 只有在 `pet-chat` owner、suite identity 等条件齐备时才进入文件助理分支；剧情请求不满足该前提。这里没有修改 Tauri capabilities、凭据策略或文件权限。

作者节点使用 `source: local-rule` 的受控情绪建议进入已有反馈队列，不直接切换素材。模型事件复用 presence / emoji 路由；实际执行仍经过 suite binding、dispatcher 与 runtime。debug-only Pi pet feedback 的既有开关不因该原型扩权。

## 原型限制

本机存储、消息容量和名称包含“小Z”的入口条件是当前原型限制，不是通用场景引擎的长期协议。未覆盖真实模型叙事质量、原生桌面实时请求与用户留存；未来若修改 native 助理准入条件，必须同步回归剧情请求的工具隔离。
