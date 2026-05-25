# 聊天应用数据库存储调研

> 类型：navigation research report
> 调查日期：2026-05-25
> 适用范围：评估成熟 AI 聊天应用的数据存储选择，并判断 `z-pet` 是否应引入 SQLite
> 状态：research

## 结论摘要

成熟聊天应用并不都是 SQLite，但基本都会把聊天历史、会话索引、消息块、附件元数据、工具调用记录和记忆摘要当成数据库问题处理。

更准确的模式是：

- 本地单机 / 桌面 / self-hosted 默认形态常用 SQLite、LibSQL 或 IndexedDB / Dexie。
- 服务端多用户 / 多副本 / 跨设备同步形态常用 PostgreSQL、MongoDB 等服务端数据库。
- 简单键值存储只适合配置、窗口偏好、最近选项和小型状态，不适合长期增长的聊天消息库。

对 `z-pet` 来说，产品是 Tauri 桌面、本地优先、单用户为主，并且需要把桌宠表现、AI Gateway、动作事件和未来记忆串起来。因此判断是：**应引入 SQLite 作为聊天域数据库，但通过 typed repository / conversation store 隔离 SQL，不把任意 SQL 查询暴露给前端 UI。**

当前 `localStorage` JSON snapshot 适合作为第一阶段验证与迁移来源，不适合作为长期对话底座。

## 调查来源

本次调研结合已有 Cherry Studio 调查、当前 `z-pet` 代码与官方公开资料。

已有本地调查：

- `docs/navigation/2026-05-25-cherry-studio-research.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
- `src/chat/pet-chat-history-store.ts`

外部资料：

- Open WebUI Database Schema：`https://docs.openwebui.com/reference/database-schema/`
- Open WebUI Scaling：`https://docs.openwebui.com/getting-started/advanced-topics/scaling/`
- LibreChat MongoDB 文档：`https://www.librechat.ai/docs/user_guides/mongodb`
- Tauri SQL Plugin：`https://v2.tauri.app/plugin/sql/`
- Tauri Store Plugin：`https://v2.tauri.app/plugin/store/`

## 样本判断

### Cherry Studio

Cherry Studio 不是单一 SQLite 架构，而是分层持久化：

- Redux Persist / localStorage 保存 settings、assistant、provider、MCP 等配置切片；
- Dexie / IndexedDB 保存普通聊天、文件、知识库笔记、翻译历史、message blocks 等；
- Drizzle ORM + LibSQL / SQLite 保存 agents、sessions、session messages、skills、scheduled tasks、channels 等 agent 数据。

这说明成熟桌面聊天应用不会把所有状态都塞进同一种存储。它会区分：

- 小型配置状态；
- 高增长聊天 / 文件 / 消息块数据；
- 更强关系约束的 agent / task / channel 数据。

对 `z-pet` 的启发是：SQLite 应优先承接聊天域和未来记忆 / 工具事件，而不是替代所有偏好设置和凭据存储。

### Open WebUI

Open WebUI 官方文档把内部数据库描述为用户管理、聊天历史、文件存储和应用配置等核心能力的基础。默认本地形态使用 SQLite 数据库文件；在扩容场景中，官方建议个人、小团队、单实例可以继续使用 SQLite，而高并发、多 worker、多副本部署应迁移到 PostgreSQL。

这印证了一个常见路线：SQLite 是本地 / 小规模默认底座，PostgreSQL 是服务端扩展路线。

`z-pet` 当前不是多用户 Web 服务，也没有跨设备同步默认目标，因此 SQLite 比 PostgreSQL 更符合产品形态。

### LibreChat

LibreChat 属于偏服务端、多用户、跨设备的聊天系统。它选择 MongoDB 保存 conversation histories、用户资料、presets、API keys 等服务端应用数据。

这说明成熟聊天应用不一定选择 SQLite；数据库选择由部署形态决定。服务端产品天然需要网络数据库、多用户隔离、备份、扩容和运维方案。`z-pet` 当前不需要把这些能力作为默认复杂度引入。

### Tauri 生态

Tauri 官方 SQL 插件支持 SQLite，并提供迁移能力；Tauri Store 插件适合 key-value 应用状态。

这和 `z-pet` 的分层需求吻合：

- SQL / SQLite：聊天历史、消息块、分支、工具事件、诊断摘要、记忆摘要。
- Store / localStorage：窗口偏好、轻量 UI 状态、最近使用选项。
- 文件系统 app data：附件原文件、素材文件、asset store。
- 现有 credential boundary：API key 和令牌，不进入聊天数据库。

## z-pet 当前状态

当前第一阶段聊天历史由 `src/chat/pet-chat-history-store.ts` 保存为 `localStorage` JSON snapshot：

- key：`z-pet.chat-history.v1`
- session 上限：50
- 每 session message 上限：200
- 支持 `parentId` 与 `currentMessageId`，为分支对话留下结构基础
- 只保存用户可见消息和低敏 metadata

架构文档也明确把它定义为第一阶段聊天 surface 的本地应用状态，而不是长期记忆系统。

这套方案的优点是简单、可测试、迁移成本低；缺点也很明确：

- 每次读写都围绕完整 snapshot，数据增长后性能和失败面变差；
- 搜索、分页、按时间范围加载、按 suite / provider / model 聚合都不自然；
- 分支对话、消息块、工具调用结果、附件 metadata、诊断摘要会让 JSON 越来越臃肿；
- 多窗口同时修改时缺少事务、锁和一致性策略；
- schema migration 只能靠手写 sanitize，很难支撑长期演进；
- localStorage 容量和浏览器环境差异不适合作为产品级聊天历史。

因此它适合保留为兼容迁移来源，不适合作为下一阶段的主存储。

## 对 z-pet 的路线判断

`z-pet` 应引入数据库，但要守住三个边界：

1. **数据库是聊天域底座，不是全局状态垃圾桶。**
   聊天、消息、分支、工具事件、记忆摘要进入 SQLite；窗口偏好、简单设置、素材文件和凭据继续走各自边界。

2. **前端 UI 不直接操作任意 SQL。**
   UI 应调用 typed API，例如 `ChatRepository` / `ConversationStore`，由它暴露创建会话、追加消息、列会话、加载分支、搜索消息、删除会话等领域方法。

3. **SQLite 只保存应用级、脱敏后的数据。**
   API key、Authorization header、provider raw stream、完整请求 / 响应 payload、本机敏感路径和可分享套组不应携带的私密数据不得进入聊天库。

推荐长期形态：

```text
Chat UI / Workspace
  -> ConversationStore typed API
    -> SQLite chat database

AI Gateway
  -> application-level chat events
  -> ConversationStore appends visible messages and sanitized metadata

Pet Runtime
  -> controlled PetActionIntent only
  -> no provider raw payload

Credential Boundary
  -> existing local credential persistence / keychain-oriented boundary
  -> no secrets in chat database
```

## 建议沉淀

本调研只负责路线判断。后续开发计划应进入 `docs/development/`，并在实现稳定后回填：

- `docs/architecture/ai/ai-chat-runtime-events.done.md`：更新 Chat History Persistence 的长期存储事实；
- `docs/architecture/overview.md`：补充聊天数据库代码落点；
- 必要时新增 `docs/architecture/state/` 或 `docs/architecture/ai/` 下的聊天数据库边界文档。

