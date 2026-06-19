# Desktop Pet Competitor Research

> 类型：navigation research report
> 调查日期：2026-06-19
> 适用范围：为 `z-pet` 调研 GitHub 上类似桌宠、AI 桌宠、Codex pet、agent companion 与桌宠平台项目
> 状态：research

## 结论摘要

GitHub 上已经形成了几条和 `z-pet` 相关但重心不同的路线：

1. 传统桌宠 / 互动桌宠已经有高热度成熟项目，例如 `BongoCat`、`VPet`、`Mate-Engine`、`DyberPet`。
2. 2026 年以后出现了一批 `AI coding agent status pet`，用桌宠展示 Claude Code、Codex、Cursor、OpenClaw、opencode 等工具的运行状态，例如 `clawd-on-desk`、`oc-claw`、`agentpet`、`Hopet`。
3. `OpenPets` 这类项目正在把桌宠升级成插件平台，提供官方插件、SDK、权限模型、MCP / agent 集成和 pet gallery。
4. `NekoAI`、`yuns-desktop-pet`、`Desktop-pet` 这类项目更接近 `AI 桌宠助手`：桌面宠物 + 多 provider AI 聊天 + 个性 / 语音 / MCP / 素材切换。
5. Codex Pets 已经带动了独立包生态和画廊生态，出现了 Petdex、Codex-Pets.net、OpenPets.sh、自定义 pet package、spritesheet generator 等项目。

对 `z-pet` 来说，直接竞品不是某一个“会动的小挂件”，而是下面这个交叉区域：

```text
可长期使用的桌面宠物
  + 可导入 / 导出 / 分享的宠物包或素材体系
  + 动作或表现 authoring
  + AI 聊天 / AI agent / MCP 接入
  + 本地控制面、设置、隐私和凭据边界
```

当前最值得持续跟踪的项目是：

- `alvinunreal/openpets`：桌宠平台 + 插件 SDK + agent integration，平台化威胁最强。
- `LorisYounger/VPet`：成熟度、动画规模、创意工坊和插件生态强，是传统桌宠方向的头部参考。
- `rullerzhou-afk/clawd-on-desk`：AI coding agent 状态宠热度最高，说明“桌宠作为 agent 状态层”有真实关注度。
- `X-T-E-R/OpenPet`：本地桌宠运行时 + 宠物导入 + CLI / MCP / HTTP API，和 `z-pet` 未来外部控制面有明显交集。
- `JianguSheng/yuns-desktop-pet`、`git2968/Desktop-pet`、`nucket/NekoAI`：AI 聊天、persona、Live2D / Hatch-Pet / MCP 等能力组合接近 `z-pet` 的长期方向，但当前体量较小或仍早期。

一句话建议：**`z-pet` 应避免只和高热度传统桌宠比“可爱程度”，而要把差异化压在“开放 `.zpet` 套组、动作编辑 authoring、聊天内桌宠舞台、非敏感 persona、素材生产工具链和隐私边界”上。**

## 调查方法

本次通过 GitHub API 直接查询，直连可访问，未使用 `7890` 代理。主要搜索关键词包括：

- `topic:desktop-pet`
- `desktop pet tauri`
- `desktop pet electron ai`
- `codex pets desktop`
- `claude code desktop pet`
- `mcp desktop pet`
- `desktop pet package`
- `spritesheet desktop pet`
- `shimeji desktop pet`
- `openclaw desktop pet`
- 中文关键词：`桌宠 AI`、`AI 桌面宠物`

仓库数据为 2026-06-19 查询时的 GitHub API 返回结果，star、fork、license、pushed date 都会随时间变化。

## 竞品分层

### A. 直接或近直接竞品

这些项目和 `z-pet` 的用户心智或长期路线有明显重叠。

| 项目 | 热度 | 主要定位 | 与 z-pet 的重叠 |
| --- | ---: | --- | --- |
| [`alvinunreal/openpets`](https://github.com/alvinunreal/openpets) | 786 stars | Desktop companion platform，动画宠物、官方插件、Plugin SDK v3、可选 coding-agent integration | 平台化、插件化、本地 companion、agent / MCP 接入和 pet gallery 都与 `z-pet` 后续路线接近 |
| [`LorisYounger/VPet`](https://github.com/LorisYounger/VPet) | 6373 stars | 虚拟桌宠模拟器，WPF，可上 Steam，支持创意工坊、MOD、插件和大量动画 | 传统桌宠成熟度强；在互动、动画量、社区素材生态上是强参考 |
| [`X-T-E-R/OpenPet`](https://github.com/X-T-E-R/OpenPet) | 49 stars | 本地桌宠运行时，支持宠物导入与 CLI / MCP / HTTP API 控制 | 和 `z-pet` 未来把桌宠暴露给外部 AI / agent 控制的方向重叠 |
| [`JianguSheng/yuns-desktop-pet`](https://github.com/JianguSheng/yuns-desktop-pet) | 135 stars | Electron AI 桌面宠物助手，多模型对话、MCP 工具调用、视觉分析 | AI 聊天 + MCP + 桌宠助手心智接近，但更像助手壳，套组 / authoring 生态暂不明显 |
| [`git2968/Desktop-pet`](https://github.com/git2968/Desktop-pet) | 4 stars | 支持 Live2D、Codex Hatch-Pet 模型、AI 对话、人设配置、语音输入和 MCP 工具扩展 | 功能关键词和 `z-pet` 高度重合，但当前热度和成熟度较低 |
| [`nucket/NekoAI`](https://github.com/nucket/NekoAI) | 3 stars | Tauri + Rust AI-powered desktop pet，多 provider、聊天、pet personality、memory | 早期项目，但在 Tauri、AI provider、persona、pet.json、桌面游走方面值得盯 |

`alvinunreal/openpets` 是当前最值得重点拆解的直接竞品。它不只是宠物播放器，而是把桌宠做成可扩展平台：官方插件、SDK、权限、quota、storage、schedule、host-rendered UI、agent integrations 和 MCP layer 都已经明确写入 README。它的方向和 `z-pet` 的长期“控制面 + 套组 + AI + 外部集成”会越来越接近。

`VPet` 虽然不是 AI agent 产品，但它的成熟度和社区玩法强：Steam 分发、创意工坊、MOD 制作器、代码插件、大量动画和互动。它会影响用户对桌宠产品“该有多少互动和自定义”的预期。

### B. AI coding agent 状态宠

这类项目通常不主打完整桌宠 authoring，而是把桌宠作为 AI 编码代理的可视状态层。

| 项目 | 热度 | 主要定位 | 对 z-pet 的意义 |
| --- | ---: | --- | --- |
| [`rullerzhou-afk/clawd-on-desk`](https://github.com/rullerzhou-afk/clawd-on-desk) | 4515 stars | Pixel desktop pet，监控 Claude Code、Codex、Cursor 等 AI coding agents | 热度极高，证明 agent 状态宠是近期爆点 |
| [`rainnoon/oc-claw`](https://github.com/rainnoon/oc-claw) | 296 stars | 监控 OpenClaw、Claude Code、Codex、Cursor、Gemini CLI、opencode、Hermes | 更泛化的 agent 状态层，与 OpenClaw 生态相关 |
| [`ntd4996/agentpet`](https://github.com/ntd4996/agentpet) | 245 stars | macOS / Windows agent monitor pet，编码越多宠物成长、排行榜 | 把使用量、成长、激励体系和桌宠结合 |
| [`Shellishack/vibebud`](https://github.com/Shellishack/vibebud) | 81 stars | Floating AI virtual pets for Codex, Claude Code and more | 横跨桌面 / web / Android 的 companion presence |
| [`BinaryFroggy/Hopet`](https://github.com/BinaryFroggy/Hopet) | 51 stars | macOS pixel AI desktop pet，映射 Claude Code / Codex CLI 状态，支持导入自定义素材 | 和 Codex-compatible pet 生态相邻，适合作为素材导入体验参考 |
| [`funAgent/ai-bubu`](https://github.com/funAgent/ai-bubu) | 26 stars | Tauri + Vue，追踪 Cursor、Claude Code、Codex、Trae 活动并转成步数 | 用活动量 gamification 连接桌宠状态 |
| [`ChanceYu/CoPet`](https://github.com/ChanceYu/CoPet) | 10 stars | Rust 桌宠，实时响应 Claude Code、Codex、Antigravity、OpenCode、Cursor、Copilot、Gemini | 小体量但和多 agent adapter 方向相关 |

这些项目的共同点：

- 快速绑定一个清晰场景：AI coding agent 正在做什么。
- 重点不是宠物管理和素材编辑，而是状态感、陪伴感和提醒感。
- 经常复用 Codex Pets / Hatch-Pet / pixel sprite 视觉资产路线。
- 很多项目选择轻量跨平台栈或原生 macOS，强调本地、快速、低打扰。

对 `z-pet` 的启发是：如果后续接 AI agent，不一定要把 agent 能力做成完整工作台；可以先把 agent lifecycle 映射成 `z-pet` 的受控动作入口和聊天舞台 presence。

### C. 传统桌宠、3D / Live2D / Shimeji 参考

这些项目不一定是直接产品竞品，但会塑造用户对桌宠质量、互动和素材自由度的预期。

| 项目 | 热度 | 主要定位 | 可借鉴点 |
| --- | ---: | --- | --- |
| [`ayangweb/BongoCat`](https://github.com/ayangweb/BongoCat) | 21483 stars | Tauri / Vue 跨平台互动 BongoCat | 分发、跨平台、轻量互动和视觉传播力 |
| [`shinyflvre/Mate-Engine`](https://github.com/shinyflvre/Mate-Engine) | 3285 stars | Desktop Mate alternative，VRM 支持 | 3D / VRM 桌宠与角色资产方向 |
| [`ChaozhongLiu/DyberPet`](https://github.com/ChaozhongLiu/DyberPet) | 826 stars | PySide6 Desktop Cyber Pet Framework | Python 桌宠框架、桌面行为 |
| [`pixelomer/Shijima-Qt`](https://github.com/pixelomer/Shijima-Qt) | 193 stars | Qt6 cross-platform Shimeji desktop pet runner | Shimeji 包 / 行为生态、跨平台窗口问题；项目已归档 |
| [`gil/shimeji-ee`](https://github.com/gil/shimeji-ee) | 52 stars | Shimeji-ee fork | 老牌 Shimeji 生态兼容性参考 |

`BongoCat` 的 star 数说明桌宠赛道天然依赖视觉传播和低门槛体验。`z-pet` 如果只把能力藏在控制台里，会输给这类项目的第一眼吸引力。

`Mate-Engine` 和 Live2D / VRM 项目说明另一条路线是“高表现角色资产”。`z-pet` 当前更适合先稳住 2D 动作组、开放包和素材 authoring，不宜过早把 3D / Live2D 作为默认主线；但需要保留长期扩展空间。

### D. Codex pet 包、画廊和生成生态

`alterhq/awesome-codex-pets-projects` 已经整理出 Codex pet 周边生态，说明 Codex-compatible pet package 已经不只是官方设置项，而是有社区画廊、生成工具和播放器。

重点项目 / 站点：

- [`alterhq/awesome-codex-pets-projects`](https://github.com/alterhq/awesome-codex-pets-projects)：Codex pet 项目索引。
- [OpenPets.sh](https://openpets.sh)：Codex pet registry，含浏览、上传、安装和桌面信号插件。
- [Codex-Pets.net](https://codex-pets.net/)：基于 [`portons/codex-pet-share`](https://github.com/portons/codex-pet-share) 的社区分享站。
- [Petdex](https://petdex.crafter.run/) / [`crafter-station/petdex`](https://github.com/crafter-station/petdex)：Codex pet 画廊和包浏览。
- [`BinaryFroggy/codex-pet-generator-skill`](https://github.com/BinaryFroggy/codex-pet-generator-skill)：生成 compliant Codex pet spritesheet 和 `pet.json` package 的 skill。
- OpenAI 官方 [`hatch-pet`](https://github.com/openai/skills/blob/main/skills/.curated/hatch-pet/SKILL.md)：生成、修复、验证、预览和打包 Codex-compatible animated pets。

这条生态对 `z-pet` 很重要，因为 `z-pet` 的 `.zpet` 如果想成为开放分享格式，就需要回答两个问题：

1. 是否兼容或可导入 Codex-style `pet.json + spritesheet.webp`？
2. 是否能提供比 Codex pet 包更强的 authoring 能力，例如动作组、素材池、套组图库、persona、聊天表现和导入前审阅？

如果只支持固定 atlas 播放，`z-pet` 会被 Codex pet player / gallery 吃掉。`z-pet` 的差异化应是把素材包升级成完整“桌宠套组”：可编辑、可分享、可聊天、可绑定动作入口、可携带非敏感 persona。

## 关键项目观察

### OpenPets

来源：[`alvinunreal/openpets`](https://github.com/alvinunreal/openpets)

项目定位是 “desktop companion platform with pets, plugins, and optional local agent integrations”。README 明确列出：

- 桌面宠物：idle、wander、react；
- 官方插件：focus timer、reminder、mood check-in、mini game、launcher、hydration、virtual-pet stats；
- Plugin SDK v3：sandboxed JS / TS runtime、permissions、quota、storage、schedule、commands、panels、events、audio、notifications；
- agent layer：Claude Code、OpenCode、Cursor、Pi、MCP clients 可以驱动本地宠物反应；
- pet gallery：管理和预览已安装宠物。

对 `z-pet` 的风险：

- 它把“桌宠 + 插件 + agent”包装成平台，生态叙事比单一桌宠应用更强。
- MIT license，开发者扩展门槛低。
- README 已经强调隐私：不把 prompts、code、paths、logs、secrets 暴露进 speech bubbles。

对 `z-pet` 的机会：

- `z-pet` 当前文档对套组、动作组、图库空间、`.zpet`、非敏感 persona 和凭据边界定义更细。
- 可以把 authoring 和导入导出做成比 OpenPets 更强的核心，而不是在插件数量上硬拼。

### VPet

来源：[`LorisYounger/VPet`](https://github.com/LorisYounger/VPet)

项目定位是“虚拟桌宠模拟器”，提供 Steam 版本、NuGet core、WPF 内嵌能力、创意工坊、MOD 制作器和代码插件。README 中强调：

- 大量互动和动画；
- 可制作人物桌宠动画并上传创意工坊；
- MOD 可添加动画、物品、工作、说话文本、主题和代码插件；
- 核心可嵌入 WPF 应用。

对 `z-pet` 的风险：

- 桌宠用户可能期待创意工坊级别的内容生态和丰富互动。
- VPet 已有成熟 Windows 桌宠用户心智。

对 `z-pet` 的机会：

- VPet 不是 AI companion / agent-first 产品。
- `z-pet` 可用开放 `.zpet` + Hatch 生成 + AI 个性，把“制作一只属于自己的 AI 桌宠”做得更轻。

### Clawd on Desk

来源：[`rullerzhou-afk/clawd-on-desk`](https://github.com/rullerzhou-afk/clawd-on-desk)

项目描述是 “A pixel desktop pet that watches Claude Code, Codex, Cursor & other AI coding agents”。这是本次调查中 AI coding agent 状态宠方向 star 最高的项目。

对 `z-pet` 的启发：

- 用户对“AI agent 正在工作，桌宠帮我看着”的场景有明显兴趣。
- 状态宠不需要复杂编辑器也能传播，因为它绑定了 AI coding agent 的高频焦虑：等待、失败、需要确认、完成。
- `z-pet` 的 AI 聊天和动作入口可以补充这种状态反馈，但不应让 agent 监控喧宾夺主。

### NekoAI

来源：[`nucket/NekoAI`](https://github.com/nucket/NekoAI)

项目定位是 Tauri + Rust 的 AI-powered desktop pet。README 显示其能力包括：

- 桌面游走、窗口响应、右键菜单、系统托盘；
- Claude / OpenAI / Gemini / NVIDIA NIM / Ollama 等多 provider；
- per-pet `pet.json` system prompt；
- SQLite memory；
- mood engine；
- 多宠物、pet house、可调尺寸；
- custom pet 创建文档。

虽然当前 star 很低，但路线和 `z-pet` 的 AI 桌宠聊天、persona、provider 设置、Tauri 桌面壳层很接近。值得持续跟踪其 pet format、memory 边界和 provider 配置体验。

## 与 z-pet 的差异化判断

`z-pet` 当前长期产品定义中已有几块值得强化的差异化：

1. **完整桌宠套组，而不是单一 pet skin。**
   `.zpet` 可以包含动作组、素材使用结果、套组图库空间、节奏、名称和非敏感 AI 个性，而不只是 `pet.json + spritesheet.webp`。

2. **动作编辑 authoring。**
   很多竞品只提供导入素材或切换角色；`z-pet` 可以让用户围绕动作组持续编辑一只桌宠如何表演。

3. **聊天内桌宠舞台。**
   `z-pet` 文档强调聊天打开时桌宠进入聊天窗口、关闭后回到桌面。这个“同一只桌宠 presence 转场”比普通聊天气泡更有产品识别度。

4. **非敏感 persona 与凭据隔离。**
   竞品常常只说本地保存 key；`z-pet` 已经把套组可分享内容和 API key / 本机路径 / 私密上下文分开定义，适合做成可信任卖点。

5. **Hatch / 素材生产工具链。**
   Codex Pets 生态证明固定 spritesheet + 生成工具有市场。`z-pet` 可以在导入前审阅、动作槽位绑定、素材池管理和 `.zpet` packaging 上做更完整。

6. **Tauri + Web UI 控制面。**
   相比 Electron 竞品，Tauri 轻量是优势；相比原生 Swift / WPF 项目，Web UI authoring 表面更容易快速迭代。

## 风险

- **平台化竞争风险：** OpenPets 这类项目如果把插件 SDK 和 gallery 生态跑起来，会把用户和开发者锁进它的 companion platform。
- **高热度传统桌宠预期风险：** BongoCat / VPet 证明用户对“可爱、流畅、易上手”的第一眼要求很高。`z-pet` 不能只靠架构完整。
- **Codex pet 格式吸附风险：** 社区已围绕 Codex-compatible `pet.json + spritesheet.webp` 建画廊和工具。如果 `.zpet` 不提供清晰增量，可能显得过重。
- **AI coding agent 状态宠同质化风险：** 近期大量项目都在监控 Claude Code / Codex / Cursor。`z-pet` 若进入这个方向，需要用套组、动作和聊天 presence 做区隔，而不是再做一个状态图标。
- **许可证约束风险：** 部分高相关项目是 AGPL / GPL / license unknown，只能调研和借鉴产品形态，不能直接复用代码或素材。

## 建议后续动作

1. 深拆 `alvinunreal/openpets` 的 plugin manifest、pet gallery、agent integration 和 permission model，形成单独报告。
2. 深拆 `VPet` 的 MOD / 创意工坊 / 动画组织，判断哪些 authoring 心智适合迁移到 `.zpet`。
3. 选 3 个 AI coding agent 状态宠，比较它们如何获取 Codex / Claude Code / Cursor 状态，判断 `z-pet` 是否需要 MCP / CLI adapter。
4. 验证 Codex pet package 与 `.zpet` 的可互操作策略：直接导入、转换导入、或作为 Hatch compatibility mode。
5. 为 `z-pet` 产品页或 README 明确一句差异化：不是“又一个桌宠”，而是“可创作、可分享、会聊天、有动作表现的开放桌宠套组”。

## 参考链接

- Desktop pet topic search: https://github.com/topics/desktop-pet
- BongoCat: https://github.com/ayangweb/BongoCat
- VPet: https://github.com/LorisYounger/VPet
- OpenPets desktop platform: https://github.com/alvinunreal/openpets
- Clawd on Desk: https://github.com/rullerzhou-afk/clawd-on-desk
- OC Claw: https://github.com/rainnoon/oc-claw
- AgentPet: https://github.com/ntd4996/agentpet
- NekoAI: https://github.com/nucket/NekoAI
- Agentic Desktop Pet: https://github.com/jihe520/Agentic-Desktop-Pet
- Yuns Desktop Pet: https://github.com/JianguSheng/yuns-desktop-pet
- OpenPet: https://github.com/X-T-E-R/OpenPet
- DyberPet: https://github.com/ChaozhongLiu/DyberPet
- Mate Engine: https://github.com/shinyflvre/Mate-Engine
- Shijima Qt: https://github.com/pixelomer/Shijima-Qt
- Vibebud: https://github.com/Shellishack/vibebud
- Hopet: https://github.com/BinaryFroggy/Hopet
- Awesome Codex Pets: https://github.com/alterhq/awesome-codex-pets-projects
- Codex pet share: https://github.com/portons/codex-pet-share
- Petdex source: https://github.com/crafter-station/petdex
- OpenAI hatch-pet skill: https://github.com/openai/skills/blob/main/skills/.curated/hatch-pet/SKILL.md
