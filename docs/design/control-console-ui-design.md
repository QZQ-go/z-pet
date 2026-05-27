# 控制面板 UI 设计参考

## 文档目的

这份文档只说明独立控制面板（通过菜单里的 Settings 打开的窗口）当前采用的视觉参考来源，避免后续继续在实现文件里反复猜测设计方向。

如果讨论里提到“控制面板”，当前默认就是指这个独立窗口，而不是右键菜单本身。

这份文档只负责控制台的视觉与信息组织，不负责偏好设置的数据结构、持久化方式或跨窗口同步策略；这些边界以 `docs/architecture/state/preferences-state.done.md` 为准。

## 参考来源

控制面板 UI 当前直接参考仓库内的 `docs/design/DESIGN.md`，这份文档承载了本项目当前采用的 Apple-inspired 设计语言，不再默认回看旧的 Cursor 参考目录。

本项目在落地时主要吸收其中这几类特征：

- **更克制、更安静、更有层级** 的整体气质
- 以 `#f5f5f7` / `#1d1d1f` 为核心的浅色主表面，而不是偏暖的 Cursor 风格面板
- 更依赖留白、排版与信息顺序，而不是厚重卡片和多层描边
- 单一蓝色强调色（`#0071e3`）与更收敛的按钮表现

## 适用范围

这份参考当前只约束：

- 菜单中 Settings 打开的独立控制面板窗口
- 控制台内部的 summary-first 信息组织与低噪音表面语言

它不直接约束：

- 桌宠主卡片本体
- 右键菜单
- 其他未切到同一视觉语言的界面
- 偏好设置字段如何持久化
- 运行时如何消费这些配置

## 使用约定

如果后续继续调整控制面板 UI，应优先回看 `docs/design/DESIGN.md`，再判断实现是否仍然保持当前这版 **Apple-leaning、summary-first、低噪音** 的目标；若出现明显不同的新方向，应继续更新本文，而不是让实现和参考文档再次漂移。

当前还应额外保持一条长期规则：控制台是主要的长期设置表面，因此更适合承接可停留、可比较、需要分 section 的配置；如果主窗口出现局部设置面板，它也不应在定位上与控制台竞争“默认设置中心”。

控制台内短暂、非阻塞的保存、失败和状态反馈应优先使用全局 toast；需要用户停留比较或持续感知的状态，仍应放回对应 section summary、表单字段或详情面板内。

AI 设置页也遵循这条 summary-first 规则：连接列表和当前连接摘要第一层只展示连接名称、服务商、默认模型、API Key 状态、模型数量、基础表情反馈和是否支持结构化动作建议。`providerId`、`apiFormat`、endpoint path、credential source、HTTP status 等技术字段应放进诊断详情或高级兼容设置，不应和普通连接字段平铺在同一主层。

AI 设置里的协议选择统一使用“兼容模式”这一用户可理解标签；只有在高级兼容设置或诊断详情中才展示 OpenAI Responses、OpenAI Chat Completions、Anthropic Messages、Gemini GenerateContent、SDK 兼容模式等具体模式。连接测试结果也应先给“连接正常 / 缺少 API Key / 模型不可用”等普通摘要，再通过折叠诊断详情承接排障信息。

## 窗口顶部

控制台窗口顶部不应展示一条独立的原生标题栏标题。macOS 上应使用系统交通灯按钮 + overlay titlebar，让控制台自身的浅色侧栏和主内容表面延伸到窗口最上方；这样既保留系统窗口行为，也避免 `z-pet Control Console` 这类原生标题文字破坏当前 Apple-inspired 的低噪音表面语言。

这部分的实现事实以 `src/shell/pet-console-window.ts` 为准：保留 `decorations: true`，并通过 `titleBarStyle: "overlay"`、`hiddenTitle: true` 与 `trafficLightPosition` 调整顶部观感。不要为了视觉统一而改成完全自绘交通灯按钮，除非后续同时补齐拖拽、关闭、最小化、最大化、无障碍和跨平台退化策略。
