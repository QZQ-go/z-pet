# BitFun Agent Companion Resource Research

> 类型：navigation research report
> 调查日期：2026-07-21
> 对照版本：BitFun `9444d4b2099120646fab1db3012a0ec7172ea7cf`
> 适用范围：调查 BitFun 的 Agent 伙伴实现，并为 z-pet 桌宠 GPU / 合成资源优化提供验证方向
> 状态：research；源码事实已核对，GPU 占用差异尚未完成同条件实测

## 结论摘要

BitFun 的 Agent 伙伴不是独立原生渲染器，也没有统一帧率限制、不可见暂停或按需唤醒的 GPU 调度层。它和 z-pet 一样使用 Tauri 透明置顶 WebView，并通过 CSS 无限动画保持桌宠活动。

它大概率比当前 z-pet 更省资源，主要来自更小、更简单的渲染表面：

- Agent 伙伴无任务时窗口通常只有约 `96 x 104`，有任务气泡时最多 `360 x 240`；z-pet 默认 subject 是 `320 x 440`，加安全边距后的窗口 contract 是 `464 x 584`。
- BitFun 默认只渲染一张 8 x 9 spritesheet 的一个状态行，桌面显示缩放为原始单帧的一半；z-pet 为翻牌同时保留前后两个高分辨率 `<img>` element 和两套 motion wrapper。
- BitFun 默认 Petdex 路径只有一个 sprite element 上的背景帧切换和 transform；z-pet 的 `.pet-image` 呼吸、摇摆会同时命中前后两张图片，隐藏背面也没有暂停动画。
- BitFun 禁用 Agent 伙伴时会 `destroy()` 整个 WebView，而不是只隐藏窗口。

但不能把 BitFun 描述成已经有完善的资源治理：

- Agent 伙伴默认启用，启用后窗口常驻。
- CSS 动画持续运行，甚至显式覆盖 `prefers-reduced-motion` 以保证通知动画不停。
- macOS / Linux 每 `120ms` 调用一次原生 `cursorPosition()`；z-pet 当前是每 `100ms` 调一次命中同步，两者都属于常驻轮询。
- BitFun 默认 spritesheet 是 `1536 x 1872`，解码为 RGBA 后约 11 MiB，并不算小；其优势是单 sprite element 和较小 surface，而不是素材文件本身特别轻。

因此，最值得 z-pet 借鉴的是“缩小透明窗口、只让可见面活动、单纹理状态渲染、禁用时销毁 surface”，不是照搬 BitFun 的完整实现。

## 调查范围与版本

本次先更新本机 `/Users/qzq/Project/BitFun`：

- 更新前：`0b512339dfec3360aa17a98452f8efb28bfd2350`
- 更新后：`9444d4b2099120646fab1db3012a0ec7172ea7cf`
- `upstream/main` 与本机 `main` 一致
- 用户 fork 的 `origin/main` 仍落后 1105 个提交
- 本机未跟踪的 `local/` 笔记目录保持不变

主要核对当前源码，也通过 Git 历史追踪了 Agent 伙伴从首次合入到动态窗口与 hover 修复的演化：

- `d2332d8f9`：首次加入 Agent companion desktop pet
- `47624813d`：动态窗口尺寸
- `d3499cb9c`：原生光标位置轮询修复 hover
- `ea21fff2d`：启动任务延后与同步竞态治理

本报告没有把当前机器上安装版 BitFun 和 z-pet debug 进程的 CPU 数字作为性能结论，因为构建类型、运行时长、打开功能和工作负载均不一致；GPU 也没有在同条件下采样。

## BitFun 的实现方式

### 1. 独立的小型 Tauri WebView

BitFun 用 label `agent-companion-pet` 动态创建独立 `WebviewWindow`：

- `decorations(false)`
- `transparent(true)`
- `always_on_top(true)`
- `skip_taskbar(true)`
- `shadow(false)`
- 初始 `96 x 96`
- 最大 `360 x 240`

前端通过 `?bitfunWindow=agent-companion` 分流，只挂载 `I18nProvider + AgentCompanionDesktopPet`，不挂载完整主应用 React tree。不过 `main.tsx` 仍静态 import 主 App 和全局样式，所以这是运行 DOM / effect 的隔离，不是完整的 bundle / module 隔离。

启动时，主应用在 interactive shell ready 后把伙伴同步任务以 idle、low priority 交给 background task scheduler，避免伙伴创建抢占首屏。这个优化改善的是启动竞争，不直接降低伙伴常驻后的 GPU 开销。

### 2. 窗口随可见内容收缩

没有任务时，窗口只覆盖桌宠。出现任务时才扩大以容纳气泡，最多 `360 x 240`。当前最多按两个气泡计算可见高度，超出部分滚动。

这对透明窗口很重要：即使页面背景透明，窗口覆盖区域仍参与 WebView / compositor surface 管理。按默认尺寸粗略比较：

| Surface | 逻辑尺寸 | 逻辑像素面积 |
| --- | ---: | ---: |
| BitFun 无任务伙伴 | `96 x 104` | 9,984 |
| BitFun 最大伙伴窗口 | `360 x 240` | 86,400 |
| z-pet 默认 subject | `320 x 440` | 140,800 |
| z-pet 默认窗口 contract | `464 x 584` | 270,976 |

实际 backing store 还会乘以显示器 DPR。这个面积对比不能直接换算 GPU 百分比，但足以作为优先验证方向。

### 3. 单 spritesheet 状态渲染

默认伙伴使用 Codex / Petdex 风格的 8 x 9 spritesheet：

- spritesheet：`1536 x 1872`
- 单帧：`192 x 208`
- 桌面缩放：`0.5`
- 实际显示帧：约 `96 x 104`
- mood 通过切换 row 映射到 rest / hover / dragging / analyzing / waiting / working
- 帧动画通过 `background-position-x` + `steps(6)` 完成
- 同一 element 再叠一条呼吸或工作 transform 动画

优点是只需一个可见 sprite element，不需要为状态切换保留两套全尺寸 image element 和 motion tree。代价是完整 spritesheet 仍要解码，且 `background-position` 通常仍可能触发 paint；这里只是表面很小、步数较少。

BitFun 还保留一个内联 SVG 熊猫 fallback。该路径包含多个 SVG 子元素动画、SVG filter 和 idle micro-action timer，理论上比默认 Petdex 路径更重。当前默认配置已经改为 `panda-pix` Petdex preset，所以不能用 fallback 路径代表普通用户默认成本。

### 4. 事件驱动状态，局部短时 timer

伙伴的 agent 状态来自主窗口事件桥：

- 主窗口从 session store / state machine 生成任务摘要与 mood。
- 每次活动变化通过 Tauri event 发给伙伴窗口。
- 伙伴只保留结构化任务摘要，最新输出最多 512 个字符。
- 打字机效果仅在输出未追上目标文本时用 `28ms` interval，完成后清理。
- idle micro-action 使用 4-8 秒 timeout，不是逐帧 JavaScript 循环。

这部分设计是合理的：业务状态不靠高频 polling，逐帧表现交给 CSS。但它并不等于低帧率，CSS transform 动画仍通常按 compositor 刷新节奏运行。

### 5. 生命周期释放与常驻轮询

设置关闭或从 desktop mode 切走时，Rust 命令最终调用 `window.destroy()`，从而释放伙伴 WebView。再次启用时重新创建。

启用期间，macOS / Linux 为了让小窗命中准确，每 `120ms` 读取一次原生 cursor position，再结合窗口位置、DPR 和 hitbox rect 判断 hover。Windows 直接依赖 pointer event，跳过这条轮询。

这和 z-pet 当前每 `100ms` 调 `runtime.syncInteractivityFromCursor()` 很接近。BitFun 没有在 pointer 离窗口较远、窗口被遮挡或系统空闲时降低频率，因此它不能作为轮询治理的正面范例。

## 与 z-pet 当前实现的关键差异

| 维度 | BitFun Agent 伙伴 | z-pet 当前主桌宠 | 判断 |
| --- | --- | --- | --- |
| 宿主 | Tauri 透明置顶 WebView | Tauri 透明置顶 WebView | 基础路线相同 |
| 默认可见主体 | 约 `96 x 104` | `320 x 440` | z-pet 合成面积明显更大 |
| 默认窗口 | 内容驱动收缩，最大 `360 x 240` | 默认 contract `464 x 584` | 优先验证窗口收缩收益 |
| 图片承载 | 一个 `1536 x 1872` spritesheet element | 前后两个 `1529 x 2048` image element | z-pet 的 element / layer tree 更大；稳定态同 src 可能共享解码资源 |
| DOM 层 | 一个 sprite element | 两个 face，各 8 层 motion wrapper | z-pet 合成树更复杂 |
| idle 动画 | 一条 steps 帧动画 + 一条 transform | 两张图片各自 breathe + sway | z-pet 隐藏面仍持续动画 |
| 复杂动作 | mood row + transform | 多 motion layer，可叠 transform / opacity / filter / clip-path | z-pet 能力更强，但 layer promotion 风险更高 |
| 指针轮询 | 120ms，Windows 跳过 | 100ms，全平台运行 | 都有优化空间 |
| 禁用行为 | destroy WebView | 当前产品主要是 show / hide 同一窗口 | BitFun 释放更彻底，但重启成本更高 |
| reduced motion | 强制继续动画 | 没有桌宠级统一暂停策略 | BitFun 不更节制 |

### z-pet 的高概率资源热点

以下是源码推断，不是已经通过 GPU trace 证明的单一根因：

1. `renderPetStage()` 同时创建 front / back 两张图片，每张都带完整 motion layer stack。
2. `.pet-image` 的 breathe 与 sway 是无条件 infinite animation，因此隐藏背面的图片也在动画。
3. 默认素材是 `1529 x 2048`，单个 RGBA 解码约 12 MiB。稳定态 front / back 通常会同步成同一个 `src`，浏览器可能共享解码资源，不能直接认定为常驻 24 MiB；翻牌期间会短暂存在旧 / 新素材和两套活动 layer，实际纹理与中间 surface 必须通过 trace 核对。
4. effect preset 激活时，多层节点统一声明 `will-change: transform, opacity, filter, clip-path`，可能扩大 layer promotion 与离屏 surface 数量。
5. 默认窗口 contract 的透明 backing 面积明显大于实际角色的不透明视觉边界。
6. `100ms` cursor polling 常驻，但它更偏 CPU / IPC 成本，优先级应低于纹理、隐藏动画和透明 surface 面积。

## 对 z-pet 的建议

### P0：先建立可重复的 A/B 基准

不要先凭 Activity Monitor 单次截图改架构。建议固定：

- 同一台机器、同一显示器、同一 DPR、电源状态与系统动画设置
- release build，不使用 Vite / Rust debug build
- 桌宠 scale 固定为 1
- idle 静置 60 秒后采样 60 秒
- 再分别采样 working、复杂 effect、窗口隐藏、聊天内 companion stage
- 记录 CPU、Energy Impact、GPU time / utilization、内存与窗口尺寸

建议的最小实验矩阵：

| 实验 | 变量 | 目的 |
| --- | --- | --- |
| A | 当前实现 | baseline |
| B | 暂停 hidden face 的所有 animation | 验证双面持续动画成本 |
| C | 单 face + 预解码后切 src，不做 flip | 验证双 image element / 双 layer tree 成本 |
| D | subject / window 缩到实际视觉 bounds 附近 | 验证透明 surface 面积成本 |
| E | 移除广泛 `will-change`，只在 active effect layer 上设置 | 验证 layer promotion 成本 |
| F | cursor polling 100ms -> 250ms / proximity adaptive | 验证 IPC 与 CPU 成本 |

### P1：最小风险实现顺序

1. 先让 `data-pet-face-visibility="hidden"` 的 face 进入 `animation-play-state: paused`，并避免隐藏 image 保持 `will-change`。
2. 把 `will-change` 从 effect preset 下的全部候选层收窄到真正命中的 active layer。
3. 评估窗口是否能按 subject / visual bounds 收缩，同时保留菜单、resize 与点击穿透所需 allowance。
4. 把 cursor polling 改为平台分支和自适应频率；优先复用 pointer event，只有透明 click-through 场景才启用原生轮询。
5. 如果前三项收益仍不足，再做单纹理 spritesheet / atlas 实验；不要立即把 `.zpet` 素材协议整体改成 BitFun 的 8 x 9 固定表。

### 不建议直接照搬

- 不建议强制所有桌宠使用固定 8 x 9 spritesheet。z-pet 的动作组、用户素材与 authoring 自由度更高，固定 atlas 会倒逼产品能力降级。
- 不建议照搬 `prefers-reduced-motion` 下强制无限动画。资源治理和可访问性都应允许明确的静态 / 低动效策略。
- 不建议把 `120ms cursorPosition()` 当成优化。它只是 BitFun 为 hover 准确性做的兼容修复。
- 不建议只通过缩小源图片文件体积判断 GPU 收益。磁盘上的 WebP 大小和解码后的纹理驻留是两回事。

## 当前判断

BitFun 的 Agent 伙伴在默认 Petdex 路径下，确实有充分理由比 z-pet 当前主桌宠更省 GPU / compositor 资源，但原因主要是渲染规模和结构更小，而不是它具备更先进的资源调度器。

对 z-pet 最有价值的第一步不是重写 runtime，而是验证三个局部假设：

1. 隐藏背面的 infinite animation 是否是主要常驻成本；
2. 透明窗口 / subject 面积是否是第二大成本；
3. 广泛 motion layer promotion 是否只在复杂动作时显著放大成本。

这三项都能以受控实验验证，并且不需要先改变 `.zpet`、动作组 contract、scheduler 或 orchestrator 边界。若实测成立，再把结果提升为 architecture / development 文档和实现任务。

## 主要源码入口

BitFun：

- `/Users/qzq/Project/BitFun/src/apps/desktop/src/theme.rs`
- `/Users/qzq/Project/BitFun/src/web-ui/src/main.tsx`
- `/Users/qzq/Project/BitFun/src/web-ui/src/app/App.tsx`
- `/Users/qzq/Project/BitFun/src/web-ui/src/app/components/AgentCompanionDesktopPet/AgentCompanionDesktopPet.tsx`
- `/Users/qzq/Project/BitFun/src/web-ui/src/app/components/AgentCompanionDesktopPet/AgentCompanionDesktopPet.scss`
- `/Users/qzq/Project/BitFun/src/web-ui/src/flow_chat/components/ChatInputPixelPet.tsx`
- `/Users/qzq/Project/BitFun/src/web-ui/src/flow_chat/components/ChatInputPixelPet.scss`
- `/Users/qzq/Project/BitFun/src/web-ui/src/flow_chat/services/AgentCompanionActivityBridge.ts`
- `/Users/qzq/Project/BitFun/src/web-ui/src/flow_chat/utils/agentCompanionActivity.ts`

z-pet 对照：

- `src-tauri/tauri.conf.json`
- `src/pet-app/layout.ts`
- `src/pet-app/window-listeners.ts`
- `src/runtime/pet-stage.ts`
- `src/runtime/pet-runtime-renderer.ts`
- `src/styles/base.css`
- `src/styles/pet-stage.css`
