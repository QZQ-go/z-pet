# 小Z单章剧情原型边界

> 本文记录第一篇固定剧情原型；共同探索第二篇的当前实现见[第二版架构](./companion-adventure-v2.done.md)。
> 状态：done（单章原型，确定性测试与浏览器视觉验证通过）
> 最后更新：2026-12-31
> 异闻簿入口已冻结，以下记录封存代码的行为。[ADR 0007](../../KB/decisions/0007-freeze-story-product-line.md)

产品范围见[小Z剧情体验](../../product/小Z剧情体验.md)，交付记录见 [ZP-2026-0031](../../tasks/done/ZP-2026-0031-xiao-z-story-prototype.md)。

## 职责

| 模块 | 职责 |
| --- | --- |
| `src/story/pet-story-model.ts` | 内置章节内容、当前选择白名单、线索和结局推进、已揭露上下文、公开档案投影 |
| `src/story/pet-story-store.ts` | 按 suite 隔离本机存档；通过重放选择验证进度和作者正文；长度限制与并发写入检查 |
| `src/story/pet-story-controller.ts` | 剧情列表、正文、摘要与输入；流取消、终态与迟到结果隔离；保存异常的恢复 |
| `src/story/pet-story-responder.ts` | 复用现有 persona / Gateway responder，在 native transport 前移除文件助理所需的 suite identity |
| `src/story/pet-story-app.ts`、`pet-story-hub.ts` | 独立异闻窗口中的第一篇目录和旧存档，Demo 采用无舞台模式 |
| `src/bootstrap/story-view.ts` | 按同行绑定定位本机存档，提交前捕获本轮人格并按需创建剧情 responder |
| `src/styles/chat-story.css` | 剧情领域布局，复用共享控件与色彩 |

## 事实与模型

`StoryState` 固定 `version: 1`、`storyId: seventh-reminder`、`runId`、`suiteId`、称呼、beat、clues、可选 ending、摘要编辑标记、消息和选择记录。`advanceStory` 只接受当前节点的显式选择；重复、提前和结束后的选择无效。消息文本与自定义摘要不能授予事实。

模型请求包含本篇同行桌宠人格、最多 4000 字符的场景上下文和最近至多 24 条 / 12000 字符剧情消息。上下文仅投影当前及已揭露的作者事实，不加载另一结局或未来正文。称呼与摘要以有限 JSON 数据标注，不能覆盖应用边界；模型可以误述事实，但不能改写持久进度。

固定剧情属于本地内容，不冒充模型生成。自由输入只接真实 responder；失败或无完整终态不提交 assistant 消息，可重试原用户消息。停止或退出使用 AbortController 并增加轮次版本，迟到文本、反馈和完成事件全部丢弃。请求期间不可推进剧情、删改摘要或另开存档；桌面套组切换不再销毁故事 controller，同行角色与本次存档归属由异闻窗口维持。

## 存储与分享

第一篇使用异闻窗口的 localStorage，键为 `z-pet.story.v1.<encodeURIComponent(suiteId)>`。`story-view` 把同行绑定的 `saveSuiteId` 传给存档接口作为 `suiteId`，这样即使原同行桌宠已删除，也能在原空间继续旅途。存档独立于 ConversationStore 与套组 manifest。每份存档保存版本、选择记录与正文，读写时重放选择，验证 beat / clues / ending 和作者消息是否一致。字段按白名单重建，拒绝未知版本、重复 ID、非法推进、超长内容与矛盾状态。

每套组最多 20 份存档、每份最多 160 条消息、单消息最多 6000 字符、摘要最多 2000 字符、整体序列化存储最多 200 万字符。写入前比较本 controller 上次读到的原文，避免覆盖另一窗口的更新。存储错误保留待保存内存状态并显式提示，不继续修改进度；未知 / 损坏存档不被空数组覆盖。

公开档案从内置内容和合法结局重建，不复用用户摘要或对话。这是本机展示与复制功能，没有新增文件写入命令、`.zpet` 字段或云端传输。删除剧情存档与删除普通聊天分别执行。

## 工具与表现

事件仍保留 `suiteId` 以维持 persona 和桌宠反馈归属，但 `createStoryTextStreamRunner` 在调用 native runner 前移除请求的 `suiteId` 并设置 `disablePetActionTools: true`。当前 native `streaming/mod.rs` 只有在 `pet-chat` owner、suite identity 等条件齐备时才进入文件助理分支；剧情请求不满足该前提。这里没有修改 Tauri capabilities、凭据策略或文件权限。

作者节点仍保留受控情绪回调接口。2026-09-17 的 Demo 精简后，独立异闻窗口不挂载舞台，宿主不消费节点情绪和模型动作反馈，也不发送到桌面或日常聊天。正文、自由输入与原存档继续使用本篇 controller；当前窗口边界见[第二版架构](./companion-adventure-v2.done.md)。

## 原型限制

两篇共用同行解析规则。桌面当前选中内置小 Z 时，以稳定 ID `default-suite` 开启旅途。其他情况下优先沿用本机记住的同行绑定，缺少有效绑定时查找内置身份。已记录的同行桌宠缺失时，用默认人格接续原存档。名称、包来源和头像都不参与识别。[同行角色与默认内容](./companion-adventure-v2.done.md#同行角色与默认内容)

本机存储和消息容量属于原型限制。验证范围尚未覆盖真实模型叙事质量、原生桌面实时请求与用户留存。修改 native 助理准入条件时，须回归剧情请求的工具隔离。
