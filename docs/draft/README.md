# Draft Docs

`docs/draft/` 存放协作过程中形成、但尚未进入正式产品定义、长期架构或开发路线的方案草稿。

这里的文档回答的是：

- 当前讨论中的方案是什么
- 它解决哪个还没有完全定型的问题
- 主要取舍、风险和开放问题有哪些
- 如果继续推进，应该提升到哪些正式文档目录

## 目录边界

`draft/` 不是当前实现事实来源，也不是已经承诺的产品范围。

- 已经稳定的用户能力定义应提升到 `docs/product/`
- 已经稳定的职责、数据边界和代码落点应提升到 `docs/architecture/`
- 已经拆成波次并准备执行的工程计划应提升到 `docs/development/`
- 具体视觉、布局和交互规范应提升到 `docs/design/`

草稿被提升后，应在原文中标注状态或迁移去向，保留讨论脉络但避免让读者误以为它仍是唯一事实来源。

## 当前草稿

- [AI 可触发动作目录与动态 Tool Call 草案](./ai-callable-action-catalog-dynamic-tool-call.md)
- [AI 动作 Sidecar 双流 Hook 草案](./ai-action-sidecar-dual-stream-hook.md)
- [聊天窗口外置桌宠陪伴草案](./chat-window-external-pet-companion.md)
