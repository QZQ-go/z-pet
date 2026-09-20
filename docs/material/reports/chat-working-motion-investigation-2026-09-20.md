# 聊天工作姿态静止与重复入场调查

- 日期：2026-09-20
- 调查代码基线：`b8e631fd761f51191a76953ea1d0a01cb0d25ea5`
- 范围：用户截图对应会话、本机诊断、生产聊天组件及 embedded WebView runtime。
- 调查结果：上述代码基线下复现两项问题，形成修复建议；调查阶段没有修改生产运行代码。
- 后续：用户授权实施后，修复和验收由 [ZP-2026-0062](../../tasks/done/ZP-2026-0062-chat-working-motion-continuity.md) 承接。下文保留修复前的调查证据。

## 结论

两个缺陷会叠加：工作入场动作结束后没有释放动画层，基础持续动效无法接管；聊天流式刷新又把同一个桌宠 DOM 移出并重新插入页面，浏览器因此重播已结束的 CSS 入场动作。语义上只有一次 working start，也能出现每秒四五次视觉重启。

## 截图会话核对

本机记录的输入、回复开头、五次目录操作与截图相符。请求发生于北京时间 16:00:54.739–16:01:18.971，总计 24.231 秒，Pi / deepseek-flash，终态 completed。

| 工具序号 | 请求内开始 / 结束（秒） | 结果 |
| --- | --- | --- |
| 1 | 8.370 / 8.614 | succeeded |
| 2 | 10.327 / 11.501 | succeeded |
| 3 | 15.436 / 15.775 | succeeded |
| 4 | 15.836 / 16.032 | succeeded |
| 5 | 21.210 / 21.397 | succeeded |

最密集的约 596 ms 内是两次工具启动和两次结束，不能解释为后端开启了五轮工作。当前 [presence router](../../../src/chat/pet-chat-presence-feedback-router.ts) 已在工具结束时保留 working，并对同态后续工具启动去重。

覆盖限制：诊断 CLI 完整读取本次文件的 30 条记录、131899 字节，无序列缺口且有终态；内容带显式省略标记，所以整体 coverage 仍为 incomplete。记录没有浏览器 animationstart，也没有完整逐 token 的前端交付时间线；审批历史也未被完整采集，不能据此声称本次没有审批等待。下面的浏览器实验直接证明当前代码存在该重启路径，不将实验计数冒充用户原会话的动画计数。私有请求、目录内容、会话标识不复制到仓库。

## 根因一：once 播完仍占有 motion layer

- [默认动作映射](../../../src/runtime/pet-applied-actions.ts) 把 working 映射到 `stumble-bounce`。
- [动作目录](../../../src/runtime/pet-action-template-catalog.ts) 将它定义为一次性 `overshoot-bounce` + `micro-tilt`，生命周期预算 1700 ms。
- [样式](../../../src/styles/pet-stage.css) 对应两个 CSS 动画分别为 980 ms / 900 ms，`1 both`。
- [runtime 完成回调](../../../src/runtime/pet-runtime.ts) 在 `!isTemporaryMode(state.mode)` 时直接返回；[状态分类](../../../src/runtime/pet-state.ts) 的 temporary 不含 working。因此工作入场结束后没有清理 `renderedAppliedAction`。
- [基础动画驱动](../../../src/runtime/pet-idle-animation-driver.ts) 仅在 `appliedAction === null` 时启用，样式也要求没有 `data-pet-effect-presets`。已结束的一次性动作会持续阻止呼吸动效接管。

该实现与 [runtime handoff 约束](../../architecture/runtime/pet-runtime.done.md#applied-action-handoff-invariant) 所述的“语义态不变、once 完成后释放 applied action”不一致。

## 根因二：聊天全量刷新重启浏览器动画

[回复控制器](../../../src/chat/pet-chat-reply-controller.ts) 对每次 `chat-text-delta` 请求 render。[聊天 render](../../../src/chat/pet-chat-app.ts) 先执行 `root.innerHTML = renderPetChatLayout(...)`，再以 `replaceWith(preservedCompanionStageHost)` 放回旧舞台节点。

[舞台生命周期控制器](../../../src/chat/pet-chat-companion-stage-lifecycle.ts) 保留了 runtime 实例和节点身份，但没有保住节点在文档中的连续挂载。浏览器中已完成的 CSS 动画在重新插入后会重新开始；这不需要新增 presence-started，也不需要重新创建 runtime。

## 浏览器证据

- 环境：Windows，Chromium 129.0.6668.29（本机 Playwright chromium-1134），headless，1100×760，DPR 1。
- 入口：独立测试页 `http://127.0.0.1:1420/working-presence-investigation`，加载生产 `mountPetChatApp`、完整 `src/styles.css`、默认套组和生产 embedded runtime；通过真实输入框提交，注入本地 responder。没有请求模型或执行真实工具。
- 工作开始后约 2.2 秒及 2.7 秒采样：两个 CSS 动画均为 finished，currentTime 分别固定在 980 / 900 ms；stage 仍有 `stumble-bounce` / `once`，没有 active 基础动效；运动层两次 transform 相同。
- 随后约每 200 ms 注入一个文字片段，共五个：`overshoot-once` 的新增 animationstart 分别发生于页面时钟 4042.5、4263.4、4484.3、4700.9、4917.5 ms；875 ms 内重启五次，tilt 同步重启。
- 同次 trace 中仅一次 working `presence-started`、一次 working `presence-ended`，未随文字片段重新派发 working。
- 页面无 JavaScript 异常。截图检查确认使用真实聊天舞台和工作素材。
- 临时回放脚本、结构化观测与截图留在被忽略的 `local/qa/working-presence-*`；不提交图片。这些本机文件可随验证工作清理，以上数值与方法是持久证据。

## 建议的修复顺序

1. **修复 working 的 once 完成接管。** 入场结束后只清理该次 applied action，保持工作语义、当前素材与 presence 租赁，恢复基础持续动效。保留新动作身份校验，避免旧完成回调清掉后来的动作。自定义 loop 仍按其配置循环，不强行覆盖。
2. **让桌宠舞台稳定挂载。** 聊天消息、工具记录与 composer 更新不应移除舞台或其祖先。可将 render 拆成稳定 shell 与可更新区域；仅保存节点引用再放回无法满足动画连续性。需要同时覆盖入场尚未结束时的流式刷新，不能只靠清理 finished 动作掩盖重启。
3. **表现节奏采用一次入场、持续轻动、一次收尾。** 首版复用现有基础呼吸/轻摆；若观感仍不足，再调整为工作态专用的小幅、缓慢循环。工具进度和文字速率不驱动姿态切换。不要将当前幅度较大的踉跄回弹直接设为无限循环。

验收应包含：长时间工作时持续变化、入场开始 200 ms 内密集文字不重播、入场完成后每秒五个文字片段不重播、连续短工具与心跳不重播、取消/失败及时退出、审批恢复与下一轮能正常进入一次，以及自定义 once/loop 与低功耗/隐藏恢复路径。最终在三个桌面窗口尺寸观察真实聊天舞台。

## 现有测试的覆盖空白

本次运行 presence router、feedback presentation、motion lifecycle、runtime 四个文件，105 项全部通过。已有整轮 working 测试观察 presence / projection 稳定，但 jsdom 不播放 CSS 动画，也没有断言工作 once 完成后基础动效接管。修复时需要补生命周期断言和真实浏览器的 animationstart / currentTime 连续性验证，不能仅以 projection、节点引用或素材不变作为视觉验收。
