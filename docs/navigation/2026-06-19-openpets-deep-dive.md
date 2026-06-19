# OpenPets Deep Dive

> 类型：navigation research report
> 调查日期：2026-06-19
> 适用范围：为 `z-pet` 深拆 OpenPets 的模型 / agent 调用方式与图片素材来源
> 状态：research

## 结论摘要

OpenPets 是一个 Electron + TypeScript 的桌面伴侣平台。它的关键设计不是让模型直接操作桌宠 UI，而是让外部 agent 通过 MCP / hooks / CLI 发送少量高层命令，再由桌面宿主把这些命令映射成动画、气泡和窗口行为。

对 `z-pet` 最重要的两点结论：

1. **模型调用方式比较优雅。**
   OpenPets 暴露给 MCP 模型的工具很少，只有 `openpets_status`、`openpets_react` 和 `openpets_say`。模型只表达“当前是什么状态”和“说一句安全短句”，不接触窗口、图片、坐标、动画帧或插件内部实现。真正的渲染、reaction 映射、speech 过滤、lease 路由和窗口生命周期都由宿主掌控。

2. **图片素材格式和 Codex Pets 高度相似，和 `z-pet` 当前套组路线只在底层素材层相似。**
   OpenPets 的 pet package 核心是 `pet.json + spritesheet.webp`，固定消费 Codex-style 8 列 x 9 行 spritesheet。它没有 `z-pet` 意义上的完整 `.zpet` 套组、动作组 authoring、套组图库空间或非敏感 persona。OpenPets 更像“Codex pet player + catalog + agent reaction layer + plugin platform”；`z-pet` 更适合把这类固定素材包作为可导入底层素材，再提升为完整桌宠套组。

一句话判断：**OpenPets 的外部调用抽象值得借鉴，素材格式应作为兼容输入参考，但不应把 `z-pet` 降级成同类 spritesheet player。**

## 调查来源

本次主要阅读：

- OpenPets README: https://github.com/alvinunreal/openpets
- Architecture: https://github.com/alvinunreal/openpets/blob/main/docs/architecture.md
- Agent integrations: https://github.com/alvinunreal/openpets/blob/main/docs/agent-integrations.md
- IPC protocol: https://github.com/alvinunreal/openpets/blob/main/docs/ipc.md
- Pets model: https://github.com/alvinunreal/openpets/blob/main/docs/pets.md
- Catalog model: https://github.com/alvinunreal/openpets/blob/main/docs/catalog.md
- MCP server code: https://github.com/alvinunreal/openpets/tree/main/packages/mcp/src
- IPC client code: https://github.com/alvinunreal/openpets/tree/main/packages/client/src
- Pet install / Codex import / reaction mapping code: https://github.com/alvinunreal/openpets/tree/main/apps/desktop/src
- Live catalog index: https://openpets.dev/pets/catalog.v3.json

GitHub API 一度触发 rate limit，后续改用 raw.githubusercontent.com 和公开 catalog URL 读取关键文件。此前尝试将仓库 sparse clone 到 `local/reference/openpets`，该目录只作为本机参考资料，不属于 `z-pet` 工程。

## OpenPets 产品形态

OpenPets 的官方一句话是：桌面上有一个动画 companion，插件可以把它变成 focus buddy、reminder system、小游戏、launcher 或 coding-agent sidekick。

它分三层：

- **桌面宿主：** Electron app，拥有 tray、Control Center、默认宠物窗口、agent 宠物窗口、插件运行时、本地 IPC server、catalog 安装。
- **agent-side integrations：** MCP server、Claude Code hooks、OpenCode plugin、Cursor config、Pi extension、CLI 等，负责把 agent 活动转换成 OpenPets 命令。
- **web catalog：** `openpets.dev` 提供 pet / plugin catalog，ZIP 在 `zip.openpets.dev`。

这意味着 OpenPets 不是单纯“外接桌宠素材包”，而是一个有本地宿主、外部控制协议、插件 SDK 和线上素材 catalog 的 companion platform。

## 模型如何调用桌宠

### MCP 工具面

OpenPets 的 MCP server 包是 `@open-pets/mcp`，可用下面的配置挂到 MCP client：

```json
{
  "mcpServers": {
    "openpets": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@open-pets/mcp@latest"]
    }
  }
}
```

也支持指定目标 pet：

```bash
open-pets-mcp --pet <petId>
```

MCP 只注册三个工具：

| 工具 | 作用 | 输入 |
| --- | --- | --- |
| `openpets_status` | 查询 OpenPets 是否可达、当前 MCP 事件实际路由到哪只 pet | 无 |
| `openpets_react` | 设置短期 reaction 动画 | `{ "reaction": "<enum>" }` |
| `openpets_say` | 显示一条短安全气泡，可选附带 reaction | `{ "message": "...", "reaction": "<enum>?" }` |

允许的 reaction 是封闭枚举：

```text
idle
thinking
working
editing
running
testing
waiting
waving
success
error
celebrating
```

`openpets_say` 的消息限制很明确：

- 1 到 140 字符；
- 单行；
- 禁止 code-like 内容；
- 禁止 URL 和路径；
- 禁止 secret / token / password / private key 等敏感形态。

MCP server 的 instruction 也要求模型先用 `openpets_status`，并强调 `openpets_say` 只能用于短状态 / personality message，不能发送代码、日志、secret、URL 或路径。

### Agent-side 到桌面宿主的链路

端到端链路是：

```text
MCP tool / Claude hook / OpenCode plugin / Cursor MCP
  -> @open-pets/client
  -> local IPC socket / named pipe / private TCP
  -> Electron desktop main process
  -> lease manager
  -> default pet or agent pet window
  -> reaction mapping + sprite animation + bubble
```

这个链路有几层值得注意：

1. **本地 IPC 而不是公网 HTTP。**
   OpenPets app 启动本地 IPC server。macOS / Linux 用 Unix domain socket，Windows 用 named pipe，WSL 场景可用 private TCP。

2. **发现文件 + token。**
   desktop app 写 discovery file，里面有 endpoint 和 token。client 读取后带 token 发请求。IPC message 是 line-delimited JSON，最大 16KB，请求和响应都有超时。

3. **lease model。**
   MCP server 启动时会 acquire lease，之后每 5 秒 heartbeat，退出时 best-effort release。lease TTL 是 15 秒。显式 `--pet <id>` 会请求一只 agent pet；如果没指定，则走默认 pet。多 agent 可以通过 lease 分开，不直接抢同一个窗口。

4. **失败不阻塞 agent。**
   文档反复强调 runtime 是 fire-and-forget：OpenPets 不可达时集成降级，不让桌宠拖慢或破坏 agent 工作。

### 是否优雅

我认为它是比较优雅的，原因是：

- **模型只看到语义动作。** 模型只选择 reaction 和短句，不知道 spritesheet、窗口、动画行列、坐标或 DOM。
- **宿主保留最终解释权。** `thinking -> review`、`success -> jumping` 这类映射由 host 控制，并且用户可覆盖。模型不能无限制改写表现。
- **安全边界清楚。** say 的输入被 MCP schema 和 `agent-events` 双重限制；自动 hook speech 来自固定短句池，不使用 raw prompt / output。
- **多 agent 路由清楚。** lease 让多个 agent 可以各自占有 target pet，默认 pet 和 agent pet 角色分离。
- **可被普通 MCP client 使用。** stdio MCP server + `npx -y @open-pets/mcp@latest` 的接入方式很通用。

不够优雅或需要警惕的点：

- **语义很偏 coding-agent。** reaction enum 是 thinking/editing/testing/waiting/success/error 这类工程状态，不是通用桌宠情绪 / 行为系统。
- **动作表达很窄。** 模型不能请求“摸头反馈”“生气”“害羞”“睡觉”等更宠物化表现，除非宿主把这些塞进 reaction 或插件 API。
- **MCP 工具只有 react/say/status。** 这保证安全，但也意味着模型不能做更丰富的 controlled action proposal。对 `z-pet` 来说可能需要比 OpenPets 稍丰富的“受控动作入口”，但仍应保持封闭 schema。

## 图片素材从哪里来

OpenPets 的素材来源有三类：

1. **Built-in pet。**
   内置 fallback，id 是 `builtin`，显示名是 `Professor Hoot`，即使离线也能显示。

2. **Catalog pets。**
   desktop app 从 `https://openpets.dev/pets/catalog.v3.json` 获取分页 catalog，再从 `zip.openpets.dev` 下载 ZIP。2026-06-19 查询时，catalog v3 显示：

```text
version: 3
generatedAt: 2026-06-14T17:11:35.672Z
total: 1176
pageSize: 100
categories:
  western: 376
  asian: 634
originalsCount: 46
featuredCount: 166
```

每个 catalog entry 主要包含：

```json
{
  "id": "example",
  "displayName": "Example",
  "description": "...",
  "thumbnail": "https://openpets.dev/pets/.../thumb.webp",
  "spritesheet": "https://openpets.dev/pets/.../spritesheet.webp",
  "zip": "https://zip.openpets.dev/pets/.../example.zip",
  "category": "western",
  "subcategory": "...",
  "featured": true,
  "original": true
}
```

3. **Codex pets local authoring。**
   OpenPets 会扫描 `~/.codex/pets/<pet-id>/`，读取 `pet.json` 和 `spritesheet.webp`，并可导入安装。这说明它直接把 Codex custom pet 作为 authoring / compatibility source。

## Pet package 格式

OpenPets 文档和代码确认，一个 pet package 很小：

```text
pet.json
spritesheet.webp
```

`pet.json` 的核心字段：

```json
{
  "id": "pet-id",
  "displayName": "Pet Name",
  "description": "Short description.",
  "spritesheetPath": "spritesheet.webp"
}
```

OpenPets 文档还提到可选 `category`、`subcategory`、`sourceUrl`、`xHandle`，但桌面安装校验的核心仍是 id / displayName / description / spritesheetPath。

校验规则：

- `id` 必须匹配 `^[a-z0-9][a-z0-9_-]{0,63}$`，不能是 `builtin`；
- `pet.json` 最大 128KB；
- `spritesheet.webp` 最大 100MB；
- ZIP 下载最大 50MB，解压总量最大 200MB，最多 500 个文件，单文件最大 100MB；
- ZIP 必须含 `pet.json` 和 `spritesheet.webp`；
- ZIP 只接受 HTTPS 且 host 是 `zip.openpets.dev`；
- 拒绝路径穿越、symlink、特殊文件、加密 entry、异常压缩方式等。

## Spritesheet / 动画协议

OpenPets 使用 Codex-style spritesheet：

```text
spritesheet.webp
8 columns x 9 rows
frame: 192 x 208
```

动画状态：

| State | Row | Frames | 默认用途 |
| --- | ---: | ---: | --- |
| `idle` | 0 | 6 | 空闲 |
| `running-right` | 1 | 8 | 右向移动 |
| `running-left` | 2 | 8 | 左向移动 |
| `waving` | 3 | 4 | 注意 / 通知 |
| `jumping` | 4 | 5 | 成功 / 庆祝 |
| `failed` | 5 | 8 | 失败 |
| `waiting` | 6 | 6 | 等待 / 权限 / 测试 |
| `running` | 7 | 6 | 工作 / 编辑 / 执行 |
| `review` | 8 | 6 | 思考 / 阅读 / review |

reaction 默认映射：

| Reaction | Default sprite state |
| --- | --- |
| `idle` | `idle` |
| `thinking` | `review` |
| `working` | `running` |
| `editing` | `running` |
| `running` | `running` |
| `testing` | `waiting` |
| `waiting` | `waiting` |
| `waving` | `waving` |
| `success` | `jumping` |
| `error` | `failed` |
| `celebrating` | `jumping` |

用户可以覆盖 reaction -> animation mapping，但可选动画仍限制在 `idle`、`review`、`running`、`waiting`、`waving`、`jumping`、`failed` 等宿主定义状态中。左右移动动画由 motion state 使用，不作为普通用户可选 reaction 目标。

## 和 z-pet 的相似与不同

### 相似点

- 都是透明桌面窗口里的动画 pet。
- 都关心外部 AI / agent 如何触发桌宠表现。
- 都需要素材包、导入、安装、校验、预览。
- 都可以借鉴 Codex Pets 的固定 spritesheet / `pet.json` 生态。
- 都强调本地运行和凭据 / 隐私边界。

### 不同点

OpenPets 的 pet 更像：

```text
pet skin = pet.json + spritesheet.webp
```

`z-pet` 的 suite 更像：

```text
desktop pet suite =
  metadata
  assets
  thumbnails
  action groups
  action material pools
  gallery space
  runtime bindings
  non-sensitive persona
  future chat behavior preferences
```

OpenPets 的素材包目前不表达：

- 动作组 authoring；
- 每个动作组的素材池；
- 套组图库空间；
- `.zpet` 这种完整可分享桌宠对象；
- 聊天内桌宠舞台；
- suite-scoped persona；
- AI 情绪 / 动作入口由用户重定向或禁用的 authoring 语义。

所以两者最相似的是**底层素材格式**，而不是产品对象。

## 对 z-pet 的建议

### 借鉴 OpenPets 的调用抽象

`z-pet` 后续如果做 MCP / agent integration，可以采用类似分层：

```text
外部模型 / agent
  -> 少量 MCP tools
  -> z-pet local IPC / Tauri command bridge
  -> controlled action intents
  -> 当前套组 trigger binding
  -> runtime / scheduler
```

建议保持几点：

- 工具入参只表达受控语义，不暴露窗口和素材内部细节；
- reaction / action intent 必须是封闭枚举或 suite-declared action ids；
- say/message 必须做长度、单行、secret、path、code-like 过滤；
- 模型建议只进入受控入口，最终执行权仍在 z-pet runtime / 当前套组配置；
- 支持 lease / session 概念，避免多个 agent 同时抢同一个桌宠 presence。

### 不要照搬 OpenPets 的 reaction enum

OpenPets reaction 适合 coding agent 状态宠，但 `z-pet` 的长期目标更偏“有生命感的桌宠 + AI 聊天 + 动作 authoring”。可以借鉴它的 `react/say/status` 三件套，但 action set 应更贴近 `z-pet`：

- chat lifecycle：thinking、responding、error；
- controlled emotion：happy、sad、angry、shy、sleepy、curious 等；
- suite action trigger：用户在动作编辑中可重定向 / 禁用的 action intent；
- agent status：editing、testing、waiting、success、failure 可以作为后续 coding integration 里的一组来源，而不是全产品默认核心。

### 把 Codex/OpenPets pet package 当成导入输入

OpenPets 证明 `pet.json + spritesheet.webp` 已经有大量公开素材和 catalog。`z-pet` 可以考虑：

1. 支持导入 Codex / OpenPets-style pet folder 或 zip；
2. 导入时转换成 `.zpet` 套组草稿；
3. 自动把 9 行状态映射到默认动作组或系统动作入口；
4. 在安装前审阅中提示“这是基础 spritesheet 包，缺少 z-pet 动作组 / persona / 图库空间，可继续完善”；
5. 不把 `.zpet` 的长期格式缩成单个 spritesheet。

### 继续保留 z-pet 的更高层对象优势

OpenPets 的强项是：

- MCP / agent integration 很轻；
- catalog 数量巨大；
- 插件平台叙事强；
- 素材安装链路安全成熟。

`z-pet` 的机会是：

- 更强 authoring：动作组、素材池、动作编辑；
- 更完整分享对象：`.zpet` suite；
- 更强 AI 陪伴体验：聊天内桌宠舞台、persona、情绪动作；
- 更清晰的 suite / credential / local state 边界。

换句话说，OpenPets 是“外部 agent 状态层 + pet catalog + plugin platform”，`z-pet` 应继续做“可创作、可分享、会聊天、有动作表现的桌宠套组”。

## 后续验证项

- 深拆 OpenPets `packages/claude`，确认 Claude hooks 如何把具体事件映射到 reaction。
- 深拆 OpenPets plugin SDK 的 `ctx.pet` / `ctx.pets`，判断插件能力是否会侵蚀核心桌宠 authoring。
- 下载一个 catalog ZIP，验证真实包里是否只有 `pet.json + spritesheet.webp`，以及可选字段是否被保留。
- 设计一个 Codex/OpenPets package -> `.zpet` 的转换草案。
- 设计 `z-pet` MCP tools 草案，对比 OpenPets 的 `status/react/say` 是否足够。
