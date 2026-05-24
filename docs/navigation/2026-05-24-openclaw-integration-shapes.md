# OpenClaw 接入形态调查报告

> 类型：navigation research report
> 调查日期：2026-05-24
> 适用范围：评估 `z-pet` 如果接入 OpenClaw，可能采用哪些产品与架构形态
> 状态：research

## 结论摘要

OpenClaw 更像一个本机个人 AI assistant / agent 控制平面，而不是一个普通 LLM provider SDK。它以本地 Gateway 为中心，把模型、会话、渠道、工具、节点、插件、技能、自动化和远程设备连接到同一套运行体系里。

对 `z-pet` 来说，最稳的接入路线不是把 OpenClaw 直接嵌进桌宠运行时，也不是把它作为第一阶段默认依赖，而是把它作为可选高级集成：

1. 短期：把本机 OpenClaw Gateway 当作一个可选 AI / agent backend，先走只读状态、聊天和事件展示。
2. 中期：让 `z-pet` 作为 OpenClaw App SDK 客户端或轻量 node adapter，把桌宠动作能力暴露为最小白名单。
3. 长期：如果需要更深生态，可以提供 OpenClaw plugin / channel / skill，但仍要通过 `AI Gateway -> PetActionIntent -> Dispatcher -> Scheduler / Orchestrator -> Runtime` 的受控链路。

一句话建议：**OpenClaw 可以成为高级用户的外部 agent 控制平面；`z-pet` 应继续拥有桌宠人格、动作、素材和运行时边界。**

## OpenClaw 是什么

公开资料显示，OpenClaw 是一个用户运行在自己设备上的个人 AI assistant。它的 README 把自己描述为 personal AI assistant，支持用户已经使用的渠道，并列出 WhatsApp、Telegram、Slack、Discord、Google Chat、Signal、iMessage、Matrix、Feishu、WeChat、QQ、WebChat 等渠道；它还能在 macOS / iOS / Android 上处理语音，并渲染由用户控制的 live Canvas。

OpenClaw 的核心是 Gateway。官方架构文档说明：

- Gateway 是长驻控制平面，拥有消息渠道、provider 连接和事件路由。
- 控制面客户端、CLI、Web UI、自动化和节点通过 WebSocket 连接 Gateway。
- 默认 Gateway 地址是 `127.0.0.1:18789`。
- 节点同样通过 WebSocket 连接，但以 `role: "node"` 声明能力和命令。
- Gateway 还可以暴露 OpenAI-compatible HTTP endpoint，例如 `/v1/chat/completions`、`/v1/responses`、`/v1/models` 和 `/v1/embeddings`。

能力层面，OpenClaw 文档把 capability 分成 tools、skills 和 plugins：

- tools 是 agent 可调用的结构化动作，例如命令、文件、浏览器、消息、会话、自动化、Gateway / nodes、媒体等。
- skills 是注入给 agent 的 `SKILL.md` 指令包。
- plugins 可以注册 provider、channel、tool、hook、HTTP route、Gateway method、background service 等运行时能力。
- App SDK `@openclaw/sdk` 面向 OpenClaw 进程外的外部应用，用于连接 Gateway、启动 agent run、流式读取事件、操作 session / tools / approvals / models 等。

因此，OpenClaw 的价值不只在“让模型说话”，而是在用户本机组织一个个人 agent 操作系统：多渠道输入、agent 会话、工具调用、节点能力、权限和后台任务都由 Gateway 管起来。

## 和 z-pet 的当前边界

`z-pet` 当前已经有自己的 AI Gateway、聊天窗口、suite-scoped persona、动作触发绑定和受控 `PetActionIntent` 链路。现有架构文档已经明确：OpenClaw / MCP / provider-native tool call 这类外部输入都只能先收口成应用级事件或 `PetActionIntent`，再进入 dispatcher / scheduler / orchestrator / runtime。

这意味着 OpenClaw 不应该直接拥有以下内容：

- `Pet Runtime` 内部协议；
- 桌宠图片槽位、素材路径或动作组配置；
- 桌宠套组导入导出 schema；
- Tauri 窗口命令；
- 普通偏好设置或本机凭据存储。

OpenClaw 更适合位于 `AI Gateway` 外侧或旁侧，作为外部 agent backend、事件来源、动作意图来源或生态插件来源。

推荐保留的内部链路是：

```text
OpenClaw Gateway / SDK / Node / Plugin
  -> z-pet OpenClaw Adapter
  -> AiChatEvent / PetActionIntent
  -> Pet Action Dispatcher
  -> Pet Scheduler / Pet Orchestrator
  -> Pet Runtime
```

## 可能接入形态

### 形态 A：OpenClaw 作为可选 OpenAI-compatible backend

`z-pet` 可以把本机 OpenClaw Gateway 暴露的 `/v1/chat/completions` 或 `/v1/responses` 当作一个高级 provider route。这样做能最快验证“让 OpenClaw agent 回答聊天”的体验。

适合：

- 复用现有 `AI Gateway` provider / model / credential / chat event 管线；
- 不新增 OpenClaw 协议客户端；
- 让高级用户手动填 `http://127.0.0.1:18789` 和 token / password。

限制：

- OpenClaw 的 HTTP endpoint 文档明确它是 Gateway operator-access surface，不是窄权限普通用户 API；
- OpenAI-compatible route 会把 `model` 理解成 agent target，而不是普通 provider model id；
- 只能获得聊天与有限兼容事件，不能自然承接 OpenClaw 的 run lifecycle、tool call、approval 和 node 状态。

建议定位：**最低成本实验路径**，不作为长期深度集成的唯一形态。

### 形态 B：z-pet 作为 OpenClaw App SDK 客户端

`z-pet` 前端或 Tauri sidecar 通过 `@openclaw/sdk` 连接本机 Gateway，启动 agent run，流式消费 normalized run events，并把部分事件投影成桌宠表现。

可映射的体验包括：

- agent 正在思考 -> 桌宠进入 thinking / busy 表现；
- assistant delta / message -> 聊天窗口流式文本；
- tool.call.started / completed / failed -> 桌宠显示“在处理任务”的状态；
- approval.requested -> 桌宠提醒用户需要确认；
- run.completed / failed / cancelled -> 回到 idle 或错误表情。

优点：

- 比 OpenAI-compatible HTTP route 更接近 OpenClaw 原生 agent 模型；
- 不需要 `z-pet` 变成 OpenClaw plugin；
- 可以保持 `z-pet` 的 Tauri 和 TypeScript 应用形态。

风险：

- 需要处理 Gateway 配对、token / password、本机服务健康和断线重连；
- SDK / Gateway 协议仍可能演进；
- 需要明确哪些 OpenClaw 事件可以影响桌宠，哪些只展示在聊天或诊断 UI。

建议定位：**最适合作为 z-pet 可选高级集成的主路线**。

### 形态 C：z-pet 作为 OpenClaw node / capability host

`z-pet` 可以实现一个 node 客户端，向 OpenClaw Gateway 声明极小的桌宠能力，例如：

- `pet.message.show`
- `pet.emotion.set`
- `pet.action.play`
- `pet.action.suggest`
- `pet.notification.show`

这些能力不能直接操作 DOM、素材路径或 Tauri command，而应转换为 `PetActionIntent` 或 control-surface command，再由 z-pet 本地裁决。

优点：

- OpenClaw agent 可以“调用桌宠”，让桌宠变成外部 agent 的可爱表现层；
- 与 OpenClaw node / command allowlist 心智一致；
- 桌宠动作能力可被其他 OpenClaw channel 间接触发。

风险：

- node 是 execution surface，必须设计双层 allowlist：OpenClaw 侧 command allowlist + z-pet 侧 dispatcher allowlist；
- 不能暴露 screen、filesystem、clipboard、browser、shell 等高风险能力作为第一版 node commands；
- 需要处理 pairing、device identity、权限升级和 node presence。

建议定位：**中期实验形态**。第一版只暴露低风险桌宠表现命令，不暴露系统级能力。

### 形态 D：z-pet 作为 OpenClaw channel

把桌宠聊天视为 OpenClaw 的一个本地 channel：用户在 `z-pet` 聊天窗口输入消息，消息进入 OpenClaw Gateway 的会话和 agent 路由；OpenClaw 负责 agent、模型、技能、工具和记忆，`z-pet` 负责显示对话和桌宠表现。

优点：

- 产品心智清楚：桌宠是用户与个人 assistant 互动的一种渠道；
- 可以复用 OpenClaw 的多 agent routing、session 和技能生态；
- 比 node 形态更偏用户体验，权限面相对可控。

风险：

- channel plugin 通常属于 OpenClaw 进程内扩展；`z-pet` 如果只是外部 Tauri app，不一定适合承担内置 channel plugin 维护；
- channel 消息语义、附件、用户身份和 session routing 需要额外契约；
- 对 `z-pet` 现有 AI chat 产品线侵入更大。

建议定位：**后续生态形态**。如果未来希望 OpenClaw 用户把 z-pet 安装为一个正式渠道，再考虑 plugin / channel 包。

### 形态 E：z-pet 托管或内置 OpenClaw Gateway

Tauri 应用负责检测 Node、安装 `openclaw`、运行 `openclaw onboard --install-daemon`、管理 launchd / systemd / Windows 启动项，并在控制台里展示 Gateway 健康、更新和权限。

优点：

- 对普通用户更一体化；
- 可以把“安装桌宠就是安装个人 assistant”的体验做完整。

风险最高：

- OpenClaw 推荐 Node 24 或 Node 22.19+，Windows 推荐 WSL2；
- 打包 Node / npm 全局包 / daemon / 更新 / 回滚会显著增加产品复杂度；
- 一旦内置 Gateway，安全公告、插件供应链、配置损坏恢复和后台服务生命周期都会成为 `z-pet` 的维护责任；
- 与当前“轻量桌宠 + 受控 AI 动作”的产品路线不匹配。

建议定位：**暂不推荐**。除非产品明确转向完整个人 assistant 套件，否则不要作为近期路线。

### 形态 F：OpenClaw plugin / skill 生态中的 z-pet 能力包

另一种方向是为 OpenClaw 提供 z-pet 相关 plugin / skill，而不是让 z-pet 直接深度依赖 OpenClaw。例如：

- 一个 skill：教 OpenClaw 如何把提醒、陪伴、任务状态转成桌宠可表达的语言；
- 一个 plugin：注册 `zpet_show_message`、`zpet_suggest_action` 等 tool；
- 一个 hook：把 OpenClaw run lifecycle 转发到本机 z-pet adapter。

优点：

- 对 OpenClaw 用户友好；
- z-pet 可以作为一个可被 agent 发现和调用的外部表现层；
- plugin / skill 可以独立版本化。

风险：

- 需要维护 OpenClaw plugin SDK 兼容性；
- plugin 运行在 OpenClaw 进程内，z-pet 仍要提供本机 bridge；
- 会形成两个发布物：z-pet app 与 OpenClaw 集成包。

建议定位：**生态集成后半程**。等 App SDK / node adapter 验证价值后再做。

## 推荐分阶段路线

### Phase 0：不接入，只沉淀边界

目标是避免文档和代码提前耦合。

- 保持 `AI Gateway` 是外部 agent / provider 的唯一入口；
- 明确 OpenClaw 不能直接调用 `Pet Runtime`；
- 把 OpenClaw 相关结论放在 navigation / draft / architecture 的合适层级；
- 不新增运行时依赖。

验收：

- 后续开发者能从文档判断 OpenClaw 属于 adapter，不属于 runtime 内部协议。

### Phase 1：手动配置的 OpenClaw HTTP backend 实验

目标是验证用户是否真的需要“让桌宠使用已有 OpenClaw agent 回复”。

- 在 AI 设置中允许高级用户手动配置 OpenClaw Gateway HTTP endpoint；
- 默认只走聊天文本，不默认开启系统工具；
- 把 Gateway token / password 放入现有本机凭据边界；
- 明确 UI 标识这是 operator-level 外部 Gateway 连接。

验收：

- 能用 OpenClaw agent 产生聊天回复；
- 缺失 Gateway、认证失败、endpoint 未启用时有清楚诊断；
- 不新增任何桌宠动作直接执行路径。

### Phase 2：App SDK 事件桥

目标是把 OpenClaw agent run 状态变成桌宠生命感，而不是只当作文本 provider。

- 新增 `z-pet OpenClaw Adapter`，通过 SDK 连接 Gateway；
- 消费 run events，转成 `AiChatEvent` 与受控 `PetActionIntent`；
- 把 tool call、approval、run lifecycle 做成桌宠状态提示；
- 不开放高风险系统能力。

验收：

- OpenClaw 运行状态可被桌宠低风险表现承接；
- 所有动作仍经过 dispatcher allowlist、trigger binding 和 scheduler；
- 断线、权限不足、未配对和 Gateway 不存在都有可恢复状态。

### Phase 3：低风险 node adapter

目标是让 OpenClaw agent 可以调用桌宠表现能力。

- `z-pet` 作为 node 或本机 bridge 暴露少量 `pet.*` 命令；
- 命令只表达语义动作，不携带素材路径、DOM selector、Tauri command、文件路径或配置 patch；
- z-pet 本地再做 schema 校验、频率限制、冷却、降级和审计。

验收：

- OpenClaw agent 可以请求桌宠显示消息或播放受控动作；
- 禁用某个 suite trigger 后，OpenClaw 不能绕过它播放同名动作；
- 所有命令都有用户可见开关和日志。

### Phase 4：plugin / channel / skill 生态包

目标是让 OpenClaw 用户能把 z-pet 当作正式桌面 companion surface。

- 视情况提供 OpenClaw skill 或 plugin；
- 把 channel / node / tool 语义和 z-pet adapter 版本化；
- 把安全策略、权限说明和卸载恢复写清楚。

验收：

- OpenClaw 集成包可以独立安装、升级和移除；
- z-pet app 不因 OpenClaw 插件失败而影响基础桌宠运行。

## 安全与产品风险

OpenClaw 官方安全文档明确采用个人助手信任模型：一个 Gateway 对应一个可信 operator 边界，不是多个互不信任用户共享同一 agent / gateway 的 hostile multi-tenant 安全边界。它还提示应关注谁能触发 bot、bot 能在哪里行动、bot 能接触什么。

对 `z-pet` 来说，主要风险是“可爱的桌宠 UI”会天然降低用户对后台 agent 权限的警觉：

- **凭据风险**：OpenClaw Gateway token / password 是 operator-level 凭据，不能随套组导出，不能写入普通偏好设置或日志。
- **权限错觉**：桌宠只显示一个表情，但背后的 agent 可能拥有 shell、文件、浏览器、消息渠道或节点能力。UI 必须明确当前连接是不是外部 agent gateway。
- **prompt injection**：来自聊天渠道、网页、文件、消息的内容都可能诱导工具调用。z-pet 不能把 OpenClaw 的 tool call 结果无条件转成桌宠动作或本机命令。
- **双重权限面**：Tauri command 权限和 OpenClaw command/tool 权限是两套系统，不能互相绕过。
- **常驻隐私**：桌宠在桌面常驻；任何屏幕、剪贴板、文件、浏览器、通知、麦克风能力都必须默认关闭并显式授权。
- **供应链**：OpenClaw plugin / skill / npm 包更新会引入额外依赖审查面。
- **平台差异**：Node 版本、macOS 权限、Windows WSL2、后台服务、登录项和网络绑定都会影响普通用户体验。

第一版集成应坚持最小权限：

- 默认只连接 loopback Gateway；
- 默认只做聊天和状态展示；
- 默认不暴露 shell、文件、屏幕、剪贴板、浏览器、麦克风、摄像头；
- 所有 `pet.*` command 必须经过 z-pet 本地 allowlist；
- 对外部 Gateway 连接显示清楚的健康、来源和权限状态。

## 对当前文档系统的影响

本报告只是 navigation 层调查结论，不直接改变产品承诺。

如果后续启动 Phase 1，应新增或更新：

- `docs/product/AI桌宠聊天产品说明.md`：说明 OpenClaw 是高级可选连接，不是默认聊天前置条件。
- `docs/architecture/ai/ai-gateway.done.md`：补 OpenClaw adapter / credential / event 边界。
- `docs/architecture/ai/ai-pet-action-intents.done.md`：补 OpenClaw source 的 intent 映射和禁止字段。
- `docs/development/<date>-openclaw-adapter.md`：拆分实际开发波次和验收清单。

如果只停留在研究阶段，不需要更新长期事实源。

## 开放问题

- `z-pet` 应该优先走 OpenAI-compatible HTTP backend，还是直接走 App SDK？
- OpenClaw Gateway 的 pairing / token 引导是否适合放在 `z-pet` 控制台里？
- 桌宠动作能力暴露给 OpenClaw 时，命令命名应跟随 `pet.*` 还是 `zpet.*`？
- 是否需要为 OpenClaw 事件单独设计一个诊断面板？
- OpenClaw plugin / skill 是否值得成为独立发布物，还是仅保留 app 内 adapter？
- 用户如何一眼看懂“这是本地普通 LLM chat”与“这是外部 agent gateway，可能拥有工具能力”的区别？

## 参考来源

- [OpenClaw GitHub 仓库](https://github.com/openclaw/openclaw)
- [OpenClaw README](https://github.com/openclaw/openclaw/blob/main/README.md)
- [OpenClaw Gateway architecture](https://docs.openclaw.ai/concepts/architecture)
- [OpenClaw Gateway protocol](https://docs.openclaw.ai/gateway/protocol)
- [OpenClaw OpenAI chat completions endpoint](https://docs.openclaw.ai/gateway/openai-http-api)
- [OpenClaw App SDK](https://docs.openclaw.ai/concepts/openclaw-sdk)
- [OpenClaw Nodes](https://docs.openclaw.ai/nodes)
- [OpenClaw Tools overview](https://docs.openclaw.ai/tools)
- [OpenClaw Plugin SDK overview](https://docs.openclaw.ai/plugins/sdk-overview)
- [OpenClaw Security](https://docs.openclaw.ai/gateway/security)
