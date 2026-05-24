# Codex Pets 调查溯源

> 类型：navigation research report
> 调查日期：2026-05-24
> 适用范围：为 `z-pet` 调研 Codex Desktop 的桌宠能力、素材协议和可能的窗口实现方式
> 状态：research

## 结论摘要

Codex Desktop 的 Pets 能力更像一个桌面状态伴侣，而不是独立 agent。它用于把 Codex 当前工作状态可视化，例如运行中、等待用户输入、准备 review 或失败，并通过一个桌面 overlay 提醒用户回到 Codex 会话。

公开信息能确认三件事：

1. Codex Desktop 官方文档已经将 Pets 作为 Appearance 设置项公开。
2. 官方 `openai/skills` 仓库公开了 `hatch-pet` skill，用于生成 Codex-compatible 自定义桌宠素材。
3. Codex 本机应用包是 Electron 应用，包含 `app.asar`、`Electron Framework.framework`、renderer / GPU helper 等 Electron 结构。

不能确认的是 Codex Desktop 闭源主体里的具体实现类、组件名、状态机和拖动算法。关于 overlay window 和拖动手感的部分，只能基于 Electron 能力、本机包结构、官方素材协议和常见桌宠实现方式做技术推断。

一句话建议：**`z-pet` 可以借鉴 Codex Pets 的“状态驱动 overlay + 固定动画图集 + AI 生成素材流水线”，但不能把 Codex Desktop 的闭源窗口实现当作可复用事实。**

## 调查来源

本次调查使用了三类来源。

- 官方 Codex 文档：`https://developers.openai.com/codex/app/settings#codex-pets`
- 官方 Skills 仓库：`https://github.com/openai/skills/blob/main/skills/.curated/hatch-pet/SKILL.md`
- 本机只读观察：`/Applications/Codex.app` 与 `~/.codex/vendor_imports/skills/skills/.curated/hatch-pet`

本机观察只用于确认安装包形态和已安装 skill 内容，不代表公开 API 或稳定契约。

## 官方已确认能力

Codex 官方文档说明 Pets 位于：

```text
Settings > Appearance > Pets
```

文档中还提到可以选择内置宠物、刷新本地自定义宠物，并通过 `/pet` slash command 唤出或收起 desktop pet。由此可以确认：

- Pets 是 Codex Desktop app 的一项内置体验。
- 它可以加载内置和本地自定义宠物。
- 它不是单独的模型、agent 或插件运行时，而是 Codex app 的桌面展示能力。

本机 Codex 包中的翻译字符串还出现了 `openPetOverlay`、`tuckAwayPetOverlay`、`petOverlay.closePet`、`avatarOverlay.statusRunning`、`avatarOverlay.statusWaiting`、`avatarOverlay.statusReview` 等文案，侧面印证它是一个 pet / avatar overlay，用于展示会话状态与通知。

## 自定义素材协议

官方 `hatch-pet` skill 公开了 Codex custom pet package 约定。本地自定义宠物目录形态为：

```text
${CODEX_HOME:-$HOME/.codex}/pets/<pet-name>/
├── pet.json
└── spritesheet.webp
```

`pet.json` 的基础结构为：

```json
{
  "id": "pet-name",
  "displayName": "Pet Name",
  "description": "One short sentence.",
  "spritesheetPath": "spritesheet.webp"
}
```

动画图集是固定规格：

```text
1536x1872
8 columns x 9 rows
192x208 per cell
transparent background
unused cells fully transparent
```

9 行状态分别是：

| Row | State | Frames | 用途 |
| --- | --- | ---: | --- |
| 0 | `idle` | 6 | 空闲、呼吸、眨眼 |
| 1 | `running-right` | 8 | 向右拖动或移动 |
| 2 | `running-left` | 8 | 向左拖动或移动 |
| 3 | `waving` | 4 | 打招呼或吸引注意 |
| 4 | `jumping` | 5 | 跳跃 |
| 5 | `failed` | 8 | 失败、阻塞、取消 |
| 6 | `waiting` | 6 | 等待用户输入或确认 |
| 7 | `running` | 6 | 任务执行中、思考中、处理中 |
| 8 | `review` | 6 | 准备检查或查看结果 |

这个协议对 `z-pet` 很有参考价值：它用有限状态和固定帧数约束桌宠表现，避免每个宠物都引入独立播放逻辑。

## 素材生成方式

官方 `hatch-pet` 确实使用 AI 生图能力，但它没有要求模型直接生成最终动画 spritesheet。它把生成过程拆成：

1. 生成一张 base pet，作为角色身份基准。
2. 为每个状态生成一条横向 animation strip。
3. 每条 strip 附带 canonical base 和 layout guide，要求模型按固定 slot 输出多个完整姿势。
4. 使用纯色 chroma key 背景，后处理时转成透明。
5. 用脚本从 strip 中提取单帧。
6. 用脚本把各帧合成最终 atlas。
7. 生成 contact sheet、motion previews 和 QA report。

这是一种工程化绕法：AI 负责“画同一角色的多姿势条带”，确定性脚本负责“切帧、透明化、合成、校验”。它没有解决 AI 无法稳定产生严格连续帧的问题，而是通过低帧数、状态动画、固定 slot 和人工 / 自动 QA 把问题降到桌宠可接受范围。

关键脚本包括：

- `prepare_pet_run.py`：创建 run folder、提示词、layout guides 和 imagegen job manifest。
- `extract_strip_frames.py`：从横向 strip 中移除 chroma key 背景，并提取 `192x208` 单帧。
- `compose_atlas.py`：把帧合成 `1536x1872` atlas，并导出 WebP。
- `derive_running_left_from_running_right.py`：在人工确认可行后，把 `running-right` 逐帧镜像成 `running-left`。
- `validate_atlas.py`：校验尺寸、透明像素、空 cell、边缘残留等。

## 窗口技术栈判断

本机 `/Applications/Codex.app` 可以确认 Codex Desktop 是 Electron 应用：

- `Info.plist` 中有 `ElectronAsarIntegrity`。
- `Contents/Resources` 中有 `app.asar`。
- `Contents/Frameworks` 中有 `Electron Framework.framework`、`Codex Helper (Renderer).app`、`Codex Helper (GPU).app`。
- `app.asar` 头部包含 `.vite/build/...` 产物名，说明前端 bundle 由 Vite 类工具打包。

由此可以确认的技术栈层级是：

```text
Electron native shell
  -> Chromium / Web renderer
  -> Vite-built web frontend
  -> Pet / avatar overlay UI
```

由于 Codex Desktop 主体闭源，无法确认具体 UI 框架、组件文件名和窗口创建代码。bundle 中能看到 React / Intl 等依赖痕迹，但这类观察来自压缩产物，不应写入长期架构假设。

## 桌宠窗口与拖动推断

桌宠 overlay 很可能是一个独立透明窗口，而不是主窗口内部的普通 DOM 元素。理由：

- 官方称为 desktop pet。
- 文案中出现 pet overlay / avatar overlay。
- Codex app 是 Electron 应用，Electron 对透明、无边框、置顶窗口支持成熟。
- Codex 设置中还有透明窗口 compositing 相关 debug 文案，说明应用内部确实处理过透明窗口渲染问题。

在 Electron 中，常见实现会组合：

```text
BrowserWindow
  frame: false
  transparent: true
  alwaysOnTop: true
  skipTaskbar: true
  resizable: false or constrained
```

拖动手感自然可能来自 Electron / Chromium 的原生 draggable region，而不是纯 JS `mousemove` 驱动窗口位置。Electron 支持在无边框窗口中使用 CSS 定义拖动区域：

```css
.drag-region {
  app-region: drag;
}

.interactive-control {
  app-region: no-drag;
}
```

如果 Codex 使用这种方式，窗口移动会交给操作系统窗口管理器处理，手感通常比手写 `setPosition` 更自然。同时素材协议里专门有 `running-left` 和 `running-right`，说明拖动或方向移动时可以切换对应动画，让视觉反馈更像“宠物跟着走”。

需要保留边界：以上是技术推断，不是官方确认。

## 对 z-pet 的启发

Codex Pets 对 `z-pet` 有几条直接启发：

1. 自定义素材协议应该固定，而不是让每个宠物定义任意动画结构。
2. 状态动画应优先覆盖产品状态：idle、running、waiting、review、failed，而不是先追求复杂行为树。
3. AI 生图可以作为素材生产入口，但运行时必须消费确定性产物，例如 atlas、manifest 和 QA 结果。
4. 桌宠窗口应作为独立 overlay runtime 设计，避免和主控制台窗口强绑定。
5. 拖动体验应优先使用平台原生窗口拖动能力；只有在需要物理吸附、边界回弹、磁吸等行为时再叠加 JS 控制。
6. 左右拖动方向可以作为素材协议的一等状态，而不是运行时临时翻转所有动作。

适合 `z-pet` 借鉴的最小协议可以是：

```text
pet.json
spritesheet.webp
states:
  idle
  drag-left
  drag-right
  running
  waiting
  review
  failed
```

如果 `z-pet` 需要更强表达力，可以在此基础上增加 emotion / action layer，但基础状态图集不要过早复杂化。

## 不确定项与后续验证

仍需验证的问题：

- Codex Desktop 是否确实使用独立 `BrowserWindow` 承载 pet overlay。
- 拖动是否使用 `app-region: drag`，还是自定义指针事件加窗口位置更新。
- Pet overlay 状态来自主进程、renderer store、session event bus 还是某个 notification service。
- 自定义宠物加载是否只读 `~/.codex/pets`，是否存在额外 schema 校验或缓存。
- Codex 内置宠物是否也使用同一 atlas 协议，还是只有 custom pets 遵循该协议。

推荐验证方式：

- 继续只读观察 Codex app 行为，不修改闭源包。
- 用一个最小 Electron prototype 验证透明 overlay、native drag、WebP spritesheet 播放和多显示器边界。
- 用 `hatch-pet` 协议生成一个测试 spritesheet，验证固定 atlas 对 `z-pet` 运行时是否足够。
- 把 `z-pet` 的素材 schema 设计成可迁移格式，不直接复制 Codex 私有字段。

## 参考链接

- Codex app settings / Pets: https://developers.openai.com/codex/app/settings#codex-pets
- Hatch Pet skill: https://github.com/openai/skills/blob/main/skills/.curated/hatch-pet/SKILL.md
- Codex pet contract: https://github.com/openai/skills/blob/main/skills/.curated/hatch-pet/references/codex-pet-contract.md
- Animation rows: https://github.com/openai/skills/blob/main/skills/.curated/hatch-pet/references/animation-rows.md
- Electron BrowserWindow: https://www.electronjs.org/docs/latest/api/browser-window
- Electron draggable regions: https://www.electronjs.org/docs/latest/tutorial/custom-window-interactions#custom-draggable-regions
