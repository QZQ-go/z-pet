ID: ZP-2026-0150
Kind: feature
Priority: P2
Title: 桌宠套组卡片静息动画预览
Owner: qzq
Created: 2026-10-24
Updated: 2026-11-03
Scope: console-suite, preview-lifecycle, webview-performance
Source: 用户确认让套组选择页的静态桌宠播放静息动作，并要求形成开发计划并提交
Depends-On: -
Related: docs/design/control-console-ui-design.md, docs/architecture/runtime/pet-orchestrator-design.done.md

# 桌宠套组卡片静息动画预览

## 当前交接摘要

2026-11-01：实现完成，处于验收阶段。可见套组卡片复用主桌宠基础 idle animation driver 与同源 `idleAnimationPolicy`，按稳定套组身份错开相位；离开可见域、切页、文档隐藏、省电模式或系统减少动态效果时回到静态，门控由 `suite-preview-lifecycle` 统一判定。修正后的定向测试、套组回归、`npm test` / `npm run build` / `npm run docs:check` / `git diff --check` 与三档视口浏览器验收已完成；布局与交互保持稳定。

2026-11-03 当前处理：维护者确认不再继续本任务的原生 GPU / 合成 / 定量帧验收，也不再保留为此安装的 Xcode 工具链。套组卡片实现已保留在 `dev` 主线；因剩余验收目标取消，本任务移入 `invalid/` 归档。下方工具、事故和未完成门槛均为历史记录，不构成待办。

当前 driver 实现的 macOS 原生 WebView 窗口与 CPU / MEM 验收已在隔离 Debug 实例重做；Hide、最小化 / 恢复和三轮 30 秒采样结果已回填本记录。GPU 利用率、合成与定量呈现帧率仍受本机工具权限限制，Windows 按本次验收范围排除；当时任务留在 `verifying/`，见文末[尚未完成](#尚未完成验收门槛)。

2026-11-03 工具预检阶段：工具侧的权限 / 安装障碍已解除（装好 Xcode 27.2，`xctrace` 与 `Metal System Trace` 可用且录制不需要提权），该阶段尚未采集 GPU / 合成 / 帧数据；记录见[验收工具就绪](#验收工具就绪2026-11-03未测量)。

同日后续已取得 SCK 内容变化与部分宿主 Core Animation 提交数据，但多轮录制遗留约 300.8 GB ktrace 并导致磁盘耗尽，清理后空间已恢复。精确呈现帧率仍未测出，当时任务仍在 `verifying/`。事故复核建议取消默认系统级 trace 与 GPU / FPS 硬门槛，改用人工体验、生命周期断言和轻量资源对照；本任务随后取消，不能将早期工具预检说明当作继续重型录制的指引。

现状事实入口：静态预览渲染在 `src/console/panels.ts` 的 `renderSuitePreview`，可见性生命周期在 `src/console/suite-preview-lifecycle.ts`，基础动作驱动在 `src/runtime/pet-idle-animation-driver.ts`，profile 来源在 `src/console/app-section-interaction-context.ts`，套组卡片专属合成提示在 `src/styles/console-suite.css`。

## 目标与范围

- 套组页首屏中有可用预览图的所有可见卡片自动播放静息，不要求悬停、不只播放当前套组。
- 保留卡片布局、图片选择与回退、当前套组标识、详情、切换及更多菜单；动效保持轻微，不影响名称和按钮扫读。
- 复用主桌宠无 applied action 时的基础 idle driver 和同源 `idleAnimationPolicy`（平台 / 省电 profile），不把 `soft-breath` 动作预设当作主舞台 idle；不同套组使用稳定的相位偏移，避免整排同步摆动。
- 屏幕外卡片、离开的页面、隐藏或最小化窗口停止播放；可见时恢复。系统要求减少动态效果或应用省电模式开启时，套组预览回退为静态，恢复后重新按可见性判断。
- 无预览图时沿用空态；图片加载失败不持续播放，也不阻塞切换或其他管理操作。

这是套组的展示动效，首版不承诺逐卡还原套组自定义 idle applied action、素材池轮换或完整行为编排；基础 idle driver 的策略与主舞台一致。无 idle 专用图时沿用现有封面回退，不改写套组内容。

非目标：新增 GIF / 视频 / 帧序列、重新生产素材、聊天或随机行为、点击反馈动作、DComp 模式验收、新增用户设置、套组 schema / 数据迁移、全列表虚拟化或重做全局素材缓存。若性能证据显示必须扩大范围，先在本任务登记原因与具体范围。

## 当前事实与实现入口

| 入口 | 已核实事实 | 实施责任 |
| --- | --- | --- |
| `src/console/panels.ts` 的 `renderSuitePreview` | 只输出一张 `primaryPreviewSrc` 图片，写入 `data-suite-preview-stage` 和默认静止的 `data-suite-preview-motion="paused"`；不声明 action preset 或 applied action | 复用预览舞台 DOM，卡片结构与操作区未变 |
| `src/console/suite-preview-lifecycle.ts` | 按 `IntersectionObserver`、图片可用性、文档可见性、省电与减少动态效果判定播放；为每个预览创建基础 idle driver，按套组身份传入 phase offset；暂停时调用 driver 的 rendering-inactive 状态 | 已接入同源 idle policy，并绑定 suite 分支既有 abort signal；定向与全量测试通过 |
| `src/console/suite-card-summary.ts` | 封面从核心槽位、兼容来源及图库顺序选择，并非每只都保证有 idle 专用素材 | 保留封面语义，未改动 |
| `src/console/app-section-interaction-context.ts`、`src/console/app-section-interactions.ts` 的 suite 分支 | 控制台已有 `getPerformanceProfile()`，以当前平台和性能偏好构造 profile；suite 挂载将其 `idleAnimation` policy 传给 lifecycle | 当前实现复用主舞台的 profile 规则；省电静止门控已有定向测试覆盖 |
| `src/runtime/pet-idle-animation-driver.ts` | 主舞台 idle driver 仅在无 applied action 时运行；使用 profile 控制位移、角度、缩放、周期和目标 FPS。`phaseOffset` 可选，默认 `0`；套组卡片传入稳定相位 | 主舞台基础 motion 的唯一实现；套组卡片复用同一个 driver |
| `src/styles/pet-stage.css`、`src/styles/motion-keyframes.css`、`src/styles/console-suite.css` | 基础 idle driver 写 `--pet-idle-transform`，共享舞台规则应用到外层 frame；suite 样式只在该 idle motion 激活时给 frame 设置 `will-change: transform` | 未改共享关键帧；Chromium 三档视口视觉检查通过，原生合成开销待测 |
| `src/console/suite-panel.ts`、`src/console/app.ts` | suite section 生命周期通过现有 abort signal 清理；重绘前先清理交互并替换 DOM | controller 仍绑定既有生命周期，不新增全局状态 |
| `docs/design/control-console-ui-design.md` 的 Suite Library Surface | **2026-11-01 更新**：已记录可见卡片静息为现状，并区分尚未完成的原生窗口验收 | 方向与实现事实已同步 |

普通主舞台进入 `idle` 时使用 `appliedAction = null`，因此运行 profile 驱动的基础 idle motion，而不是 builtin `soft-breath`。套组卡片现在复用该 profile policy；用户自定义 idle action / action group 仍不逐卡还原。

## 修正记录（2026-11-01）

用户反馈卡片动得过于明显，希望速度更慢并接近主桌宠。调查发现第一版把 `getAppliedPetActionForMode('idle')` 返回的 builtin `soft-breath` 当成主舞台静息，实际调用的是 10px / 2.8s 的起伏与 1.8s 的歪头 preset；主桌宠普通 `idle` 则刻意不使用 applied action，而由 profile 提供基础静息。修正后默认值与主舞台一致：上浮最多 4px，呼吸周期 4.8s、摇摆周期 5.6s，旋转幅度 ±1.6°，缩放至 1.018；卡片只额外错开起始相位。

- `src/console/panels.ts`：套组预览不再写入 `soft-breath` 的 applied action、preset 或 playback 属性，只保留静态预览图、套组身份和默认暂停标记。
- `src/console/suite-preview-lifecycle.ts`：按套组卡片实例化 `createPetIdleAnimationDriver`，传入控制台 `getPerformanceProfile().idleAnimation` 与稳定套组 phase；原有图片、相交、document hidden、省电和 reduced-motion 条件仍决定是否启动。
- `src/runtime/pet-idle-animation-driver.ts`：新增可选 `phaseOffset`，默认 `0`，将 phase 应用于基础呼吸 / 摇摆两个周期，不改变主桌宠未传 offset 时的输出。
- `src/styles/console-suite.css`：suite 卡片只在基础 idle motion active 时给 `.pet-motion-frame` 设置 `will-change: transform`。
- 暂停通过 `setRenderingActive(false)` 清理 rAF、motion 属性和 transform 变量；controller disconnect 会对每个 stage 调用 `detach()`。本轮修正的测试和 Chromium 观察见下方记录，原生窗口与完整性能验收仍未完成。

## 分步交付

### 1. 复用主桌宠基础静息展示

- [x] 复核当前渲染和 section 生命周期，确定 suite 预览 controller 的唯一挂载与清理位置。
- [x] 静态渲染仅声明套组身份和默认暂停；不为套组卡片伪造 applied action。
- [x] 可见卡片复用 `createPetIdleAnimationDriver` 与当前平台 / 省电 profile 的 `idleAnimation` policy；不创建 runtime scheduler、预览会话心跳、聊天或原生桌宠窗口。
- [x] `phaseOffset` 可选且默认为零；suite 按稳定 identity 派生相位，重复渲染结果可预测，不随机修改素材或保存偏好。
- [x] 暂停 / 卸载时通过 driver 清理运行帧和行内 motion 变量；只在 suite 卡片的活跃外层 frame 上使用 `will-change`。
- [x] 修正后的动效幅度、节奏、三档视口裁切与布局稳定性已在 Chromium 复验。

交付：一个仅负责展示和播放生命周期的预览实现，不逐卡执行套组自定义 idle 编排；修正后测试和 Chromium 视觉检查通过。

### 2. 可见性、降级与清理

- [x] 一个套组页 controller 管理多卡，使用 `IntersectionObserver` 观察预览舞台，正确选择控制台的滚动容器；只给实际进入可见区域且已成功加载图片的卡片 attach driver。
- [x] 综合 section 存活、预览相交、图片可用、document / 宿主窗口可见、非最小化、省电与减少动态效果信号判断播放；不把单纯失焦当作不可见。宿主机最小化 / 隐藏与上述门控同源，暂未单独引入宿主窗口桥。
- [x] 接入 `visibilitychange` 和必要的现有宿主窗口信号；在实际 Tauri WebView 中验证隐藏 / 最小化能否可靠触发。若单靠 document 信号不足，补最小的宿主可见性适配，不用轮询常驻探测。`z-pet://presence/visibility-changed` 描述主桌宠 presence，不能当作控制台窗口可见性；目前控制台暂无统一的隐藏 / 最小化桥。（`visibilitychange` 已接入并有定向测试，当前 driver 在 macOS Debug WebView 中实测应用菜单 Hide 与最小化均使页面进入 `hidden` / 0 active，恢复后返回可见页面并恢复当前首屏活动卡片。）
- [x] 读取并响应既有 `getPreferences().performancePowerMode`（偏好订阅会重建页面）及 `matchMedia('(prefers-reduced-motion: reduce)')`；本页统一降为静态。CSS 放慢周期不等于限帧，不以此声称省电或 15 / 30 FPS。
- [x] 切页、关闭、重绘、删除卡片时断开观察器并移除 controller 的媒体查询 / document 监听；driver detach 移除其 visibility listener、取消 rAF 并清除 motion state。图片 load/error listener 使用 once 处理，过期回调受 disposed 检查拦截，不会重启播放。
- [x] 重绘或重复进入页面不会叠加 controller，过期图片 / observer 回调不能重新激活已移除节点；恢复可见后只恢复当前可见且满足条件的卡片。
- [x] 基础观察能力缺失或初始化失败时保留静态预览，其他套组操作照常可用。

交付：默认可见即动，屏幕外和后台停止；无需新增单独的播放按钮或设置项。

### 3. 修正后回归、视觉和性能验收

- [x] 定向测试覆盖共享 driver 复用、profile policy 与 phase 不变量、首屏可见、屏幕外、滚动进入 / 离开、hidden / visible、宿主隐藏 / 最小化、省电、减少动态效果、图片失败、卸载与重新挂载、过期异步回调；3 个文件共 54 项通过。
- [x] 保留并运行套组摘要、suite-panel 与相关样式回归；覆盖当前套组、内置 / 导入素材、封面回退、空态，以及详情 / 菜单 / 切换 / 删除 / 导入后重绘；包含于本轮全量测试，全部通过。
- [x] 按 UI 工作流在 `1100×760`、`820×620`、`560×420` 检查真实页面；记录 URL、viewport、DPR、溢出数据与观察，验证动画可见、错相自然、无破图 / 越界 / 布局抖动，键盘与焦点行为正常。
- [x] 对 12 与 30 套组分别保持 5 张可见卡片，验证活动动画数固定为 5；用例见 `src/console/suite-preview-lifecycle.test.ts`。
- [x] 完成 macOS 原生 WebView 静态 / 动态 CPU 与 MEM 对照，各 30 秒三轮；浏览器检查不能代替原生 WebView 的窗口隐藏与性能结论。默认验收 WebView，DComp 不在门禁内。（当前 driver 已完成三轮可见动态与三轮应用 Hide 静止基线，数据见下方 2026-11-01 当前 driver 记录。）
- [x] 浏览器 CDP 性能对照取得 3 轮静态、2 轮有效动态样本，动态第 3 轮计数器重置已剔除；Chromium 数值不能代替 Tauri WebView 结论，旧 CSS 实现的 Chromium 指标也不作为当前 driver 实现的性能证据。
- [ ] 补齐可用的原生 GPU / 合成与定量帧表现证据；`powermetrics` 要求 superuser，本轮不提权；本机仅有 CommandLineTools，`xcrun --find xctrace` 不可用，Web Inspector 的 rAF 计数也不能代替 FPS / compositor frame timing。
- [x] 完整门禁：`npm test`、`npm run build`、`npm run docs:check`、`git diff --check`。
- [x] 回填本任务的结果与环境，确认设计文档的目标 / 现状描述；只有所有验收完成才进入 `done/`。（已记录当前 driver 的 macOS 原生窗口 / CPU / MEM 结果；GPU / 合成 / 帧指标仍缺，Windows 按本次请求排除，任务继续留在 `verifying/`。）

### 修正实现测试与浏览器记录（2026-11-01）

- 定向检查：`npx vitest run src/runtime/pet-idle-animation-driver.test.ts src/console/suite-preview-lifecycle.test.ts src/console/suite-panel.test.ts`，3 个文件 / 54 项通过。
- 全量门禁：`npm test` 389 个文件通过、5480 项通过、1 项跳过；`npm run build`、`npm run docs:check` 与 `git diff --check` 通过。构建保留现有 500 kB 以上 chunk 提示。
- 浏览器：ego Chromium，`http://127.0.0.1:1420/?view=console-smoke&scenario=suite-list`，2026-11-01，DPR 1。`1100×760` 三列布局、5 个可见图像预览 active，横向溢出 0；`820×620` 两列、3 个 active，溢出 0；`560×420` 单列、1 个 active，溢出 0。实测 motion 落在 translateY `[-4, 0] px`、rotate `[-1.6°, 1.6°]`、scale `[1, 1.018]`；默认 profile 呼吸周期 4800 ms、摇摆周期 5600 ms。减小动态效果后预览静止，恢复偏好后按可见性恢复；滚动离开可见区的卡片暂停。详情可通过 Escape 关闭且焦点返回详情按钮。
- 布局：`1100×760` 下套组卡片布局尺寸为 `256×368 px`；动画前后卡片宽高与位置一致，整页横向溢出 0。另在三档视口检查卡片裁切和控件布局，无重叠或截断。
- 当前实现的 Chromium CDP `Performance.getMetrics` 对照：同一页面、`1100×760`、DPR 1、5 个可见动画预览，预热后每个区间 30 s。静态 3 轮 / 动态 2 轮有效样本如下；动态第 3 轮出现累计计数器重置（TaskDuration、ScriptDuration、RecalcStyleDuration 为负增量），已剔除。

| 指标（每 30 s） | 静态（3 轮） | 动态（2 轮有效样本） |
| --- | --- | --- |
| TaskDuration | 16.4 / 7.8 / 8.0 ms | 1280.4 / 1298.0 ms |
| ScriptDuration | 4.2 / 3.7 / 4.2 ms | 70.4 / 74.4 ms |
| RecalcStyleDuration | 0 / 0 / 0 ms | 402.2 / 410.3 ms |
| LayoutDuration | 0 / 0 / 0 ms | 0 / 0 ms |
| JSHeapUsedSize 增量 | +27 / +21 / +21 KB | −260 KB / −7 KB |

这些浏览器数值仅用于记录当前 Chromium 页面在 5 张可见卡片下的主线程增量；堆增量受 GC 噪声影响，第三轮动态指标发生重置，且 Chromium 不代表 Tauri WebView，不能据此单独判定性能门槛通过。原生 macOS WebView 30 s × 3 静态 / 动态、Tauri 最小化 / 隐藏与恢复见下文原生验收记录；Windows WebView 三卡冒烟与原生 GPU / 帧指标仍待验收。

## 性能验证方法与通过条件

统一设备、构建模式、窗口尺寸、DPR、缩放、省电状态与素材集合，比较同一实现强制静止和启用动效两种状态。预热后每个状态至少采样 30 秒，重复三次，记录采样工具、指标口径、区间或中位数。素材首次加载和预热后的持续动画分开观察；重复图与不同高分辨率图分开注明。2026-11-01 已按此口径对第一版 CSS 实现完成 macOS 主进程 / WebContent / WebKit GPU 服务的 CPU 与 `top MEM` 对照；GPU 服务 CPU 不等于 GPU 利用率，且该服务可能被多个 WebView 共享。当前 driver 实现尚未按同口径采样。

| 场景 | 验证目的 |
| --- | --- |
| 3 张可见卡片，静态 / 动态 | 对应当前页面规模，测量 CPU、可得的 GPU / 合成指标、内存及帧表现增量 |
| 12 / 30 个套组、保持相同可见卡片数 | 确认动画活动数跟可见数量走；屏幕外不能继续播放。总图片内存不要求不变，须与同等静态列表比较 |
| 连续滚动、打开详情 / 菜单、切换套组 | 检查动画启停、交互响应和裁切，避免为动效引入重排 |
| 切页、隐藏、最小化后恢复 | 已暂停的预览没有仍在运行的动画或帧回调；恢复仅激活可见卡片 |
| 连续进入 / 离开页面 10 次 | 无残留 controller、观察器、监听器或脱离 DOM 的动画；排查持续增长的资源趋势 |
| 省电与减少动态效果切换 | 静态降级立即生效，取消降级后按可见性恢复，不重新导入图片 |

通过条件：上述行为断言全部通过；常见三卡场景无可复现的滚动 / 操作卡顿；同等可见数量下，增加屏幕外套组不增加运行中的动画数；暂停后预览自身的持续工作归零，进程采样向对应静态基线回落。内存与合成指标按静态对照解释，不把共享 WebView 进程的全部活动算在预览上，不预先承诺固定 CPU 百分比、GPU 占用或“零额外内存”。发现可复现的显著退化时定位图层、图片尺寸和生命周期，修复或收缩实现后重测，不直接以“纯 CSS”判定通过。

首轮在开发机 macOS WebView 完成可用指标测量，并在 Windows WebView 至少完成同一页面的三卡、隐藏 / 最小化及恢复冒烟；记录两端覆盖范围。未执行的平台或指标不标已验证；需要补测时任务留在 `verifying/`。普通截图留本地，文档保留可复现步骤与结论，不提交截图或私人素材。

## 风险、回滚与长期回填

- 共用 motion stack 的样式变更可能影响其他预览，所有播放与 `will-change` 调整限定在 suite 卡片作用域，并复核真实消费者。
- 从 CSS preset 改为每卡 driver 后，每个活跃卡片会调度 rAF 并写入 transform 变量；旧 CSS 的合成层测量不再适用，必须对修正实现重新测量可见卡片数增加时的持续开销。
- Tauri 平台间窗口可见性事件可能不同；document hidden 不是未经验证的全平台保证，重点检查最小化、隐藏和重新打开。
- 高分辨率透明图已有解码成本，动画还可能增加图层缓存；先测量增量，再决定是否另立预览缩略图优化，不顺手扩展素材管线。
- 回滚为移除套组预览 controller 及其动画启用配置，恢复现有静态舞台；不涉及持久化数据、套组包和主桌宠行为。
- 长期方向已写入 [控制台设计](../../design/control-console-ui-design.md#suite-library-surface)；实现后同步实际生命周期与降级事实。若需要新增宿主信号，再更新对应架构文档。

## 计划提交验证

2026-10-24：本轮只修改本任务、控制台设计约定与自动生成的任务索引。工作区存在其他并行聊天开发的未提交改动，初次全量测试 / 构建受其影响；最终在 `22d79595` 基线加本次三份文档的隔离 checkout 中验证，不将其他任务改动纳入提交。

- `npm test`：369 个测试文件通过，4942 项通过、1 项跳过。
- `npm run build`：通过；保留现有产物超过 500 kB 的 Vite 提示。
- `npm run docs:check`：通过；`npm run docs:index` 已生成新任务条目。
- `git diff --check`：通过；独立只读计划复核未发现需要修改的事实或范围问题。

代码门禁不代替行为验收；浏览器和原生窗口证据分别记录如下。原生采样缺失的项目不以浏览器指标或单次进程读数替代。

## 第一版 CSS 实现与验证记录（2026-11-01，已被修正实现替代）

> 本节完整保留第一版 soft-breath preset/CSS 实现及其验证记录。它不描述当前代码；其中定向测试、浏览器截图与性能指标只验证了第一版，不可作为共享 idle driver 修正的验证或性能证据。

### 实现

- `src/console/suite-preview-lifecycle.ts`（新增）：把静息预览拆成“渲染期声明 + 运行期开关”。
  - 渲染期标记：`data-suite-preview-stage`（套组身份）、`data-suite-preview-motion="paused"`、`data-suite-preview-motion-presets`、`data-suite-preview-motion-playback`；不直接写 runtime 播放属性。
  - 播放判定：`IntersectionObserver`（root 取 `[data-console-main-scroll]`）+ 图片可用 + `document.visibilityState` + `prefers-reduced-motion` + `performancePowerMode`。
  - 启用时把声明参数复制成 `data-pet-effect-presets` / `data-pet-playback-mode`，动画仍由 `pet-stage.css` 既有规则与共享关键帧承担；暂停时整体移除，共享 `will-change` 也随之中止。
  - 相位：`resolveSuitePreviewPhase(suiteId)` 用 FNV-1a 映射到 `[0,1)`，再按 `PET_MOTION_PRESET_LOOP_DURATIONS_MS` 给每个效果写各自周期的负 `animation-delay`；不复制节奏数值，也不随机改素材。
  - 清理：绑定 suite 分支既有 `AbortController`；卸载时断开观察器、移除 `visibilitychange` 与媒体查询监听、清掉已写入的播放属性与延迟。
- `src/console/panels.ts`：`renderSuitePreview` 用 `getAppliedPetActionForMode('idle')`（内置 `soft-breath`）写入声明参数与 `data-pet-applied-action-id`；卡片 DOM 结构与操作区未变。
- `src/console/app-section-interactions.ts`：suite 分支挂载 `mountSuitePreviewMotion`，跟随同一 controller 生命周期，不新增全局状态。
- `src/styles/console-suite.css`：套组预览内除上下起伏 / 歪头外的图层改回 `will-change: auto`；主桌宠、动作模板与蓝图不受影响。

以上实现与下列原始验证记录均已被 2026-11-01 修正实现替代，仅作为第一版历史保留。

### 定向测试

新增 `src/console/suite-preview-lifecycle.test.ts`：覆盖相位稳定性、默认静止→可见启用、滚动容器选择、同一卡片多效果各自相位、滚出 / 滚回、document hidden / visible、省电模式、减少动态效果切换、图片失败、图片延迟加载、卸载清理、旧 controller 过期回调、观察能力缺失回退静态，以及 12 / 30 套组规模下固定 5 张活动预览。`src/console/suite-panel.test.ts` 补充套组卡片声明的静息参数与默认静止断言。

### 浏览器验收（Chromium / ego 浏览器）

入口 `http://127.0.0.1:1420/?view=console-smoke&scenario=suite-list`，日期 2026-11-01，`suite-list` 场景 6 个套组（含 1 个无预览）。

- `1100×760` DPR 1：5 张可见卡片 `active`，第 6 张（top 1007）保持 `paused` 且无 `animation-delay`；`document.scrollingElement` 与 `[data-console-main-scroll]` 横向溢出均为 0。
- `820×620` DPR 1：3 张可见卡片激活，两列布局，横向溢出 0；`560×420` DPR 1：1 张激活，单列，横向溢出 0。
- 相位与动效：同一卡片 0.7 s 内起伏 `translateY` 由 −3.49 px 变到 −9.84 px、歪头 ±1.4°，确认真实在动；6 张卡片的延迟各不相同（如 −2749.4 ms / −1275 ms / −407.2 ms），同一卡片内起伏与歪头按各自周期取不同偏移。
- 裁切与布局：起伏峰值 −9.77 px 时截图，猫耳仍在预览区内；采样前后卡片与舞台尺寸完全一致，无重排或抖动。
- 滚动：滚到底部后第一排 3 张转 `paused`、第三排 3 张转 `active`；回到顶部还原，活动数只跟可见数量走。
- 降级：模拟 `prefers-reduced-motion: reduce` 后活动数 0，恢复后回到 5；在高级页打开省电模式再回套组页，6 张全部 `paused` 且 `data-pet-effect-presets` 为 null。
- 交互回归：切换套组后重绘仍只有可见卡片在播，`animation-delay` 随套组身份保持；套组详情可正常打开并用关闭按钮或 Escape 关闭。

### 第一版性能初步对照（Chromium，非原生 WebView；不适用于当前实现）

同一页面、`1100×760`、DPR 1、5 张可见卡片；用样式覆盖 `animation: none` 表示静态态，与正常动态态各采样 30 s、重复三次，取 CDP `Performance.getMetrics` 增量。

| 指标（每 30 s） | 静态（3 次区间） | 动态（3 次区间） |
| --- | --- | --- |
| TaskDuration | 7.1–21.7 ms | 16.6–18.5 ms |
| ScriptDuration | 3.5–3.9 ms | 3.6–3.8 ms |
| RecalcStyleDuration | 0 ms | 0.14–0.25 ms |
| LayoutDuration | 0 ms | 0 ms |
| JSHeapUsedSize 增量 | 噪声（−93 KB 至 +22 KB） | 噪声（+22–25 KB） |

第一版结论：当时的 CSS preset 动效未引发布局与明显脚本开销，主线程任务时长增量在约 15 ms / 30 s 以内。当前实现由 rAF 驱动行内 transform，每帧行为不同，这组数据不再适用；浏览器进程的 GPU / 合成与内存无法由原指标拆分，也不能给出 WebView 的 CPU、GPU 或耗电结论。

### 原生 WebView 与套组规模验收（第一版 CSS 实现，2026-11-01）

> 本节的原生窗口与 CPU / MEM 数据测于第一版 CSS `soft-breath` 实现（探针读到 CSS Animation 时间线）。当前 driver 实现由 rAF 驱动行内 transform，需要按同样口径重做，见文末[尚未完成](#尚未完成验收门槛)。

- macOS Tauri WebView 使用隔离验收实例 `com.qzq.zpet.acceptance0150`，入口 `http://127.0.0.1:1421/?view=console-smoke&scenario=suite-list&section=suite`。Debug 构建；窗口设为 820×620，WebView viewport `820×592`、DPR 2；suite-list fixture 共 6 个套组（5 个有图，1 个无预览），稳定有 3 张活动、3 张暂停。性能采样期间不使用 WebKit Inspector，静 / 动状态保持相同窗口、viewport、页面、fixture 和探针。
- 应用菜单 `Hide z-pet Acceptance 0150` 后，独立 5 秒轮询探针观测到 `document.visibilityState=hidden`、活动数 `0`、暂停数 `6`、无运行中的 CSS Animation；重新激活应用后先观测到 `visible / 0 active`，随后恢复为 `visible / 3 active`、其余暂停。Hide 和恢复行为通过。探针自身的 `visibilitychange` 回调数组为空，因此只记录轮询观察到的状态变化，不声称已独立捕获 DOM 事件派发。最小化 / 恢复此前已验证 `hidden → 0 active`、`visible → 3 active`。
- 性能设备：macOS 27.2（build `26B123`）、Mac16,10、16 GB；原生 Debug Tauri WebView。用 `top -l 31 -s 1 -pid <app> -pid <WebContent> -pid <WebKit GPU> -stats pid,command,cpu,mem,rprvt,threads,state` 每秒采样，31 点覆盖 30 秒；每种状态各做三轮，切换后均预热再开始。表中 CPU 为每轮平均值的中位数（括号为三轮范围），MEM 为 `top MEM` 每轮平均值的中位数（括号为范围）；不是应用专属预览开销，也不是 GPU 显存。进程：验收 app PID 24695、WebContent PID 24701、WebKit GPU 服务 PID 24700；`RPRVT` 在此系统均返回 `N/A`。

| 进程 / 指标 | 静态：3 × 30 s | 动态：3 × 30 s |
| --- | --- | --- |
| Tauri app CPU | 中位数 0.04%（0.04–0.04%）；峰值最高 0.2% | 中位数 0.04%（0.03–0.95%）；第 2 轮峰值 15.5%，其余两轮峰值 0.2% |
| Tauri app MEM | 中位数 38.0 MB（38.0–38.0 MB） | 中位数 38.0 MB（38.0–38.0 MB） |
| WebContent CPU | 中位数 0.18%（0.16–0.19%）；峰值最高 0.8% | 中位数 0.17%（0.16–0.23%）；峰值最高 2.3% |
| WebContent MEM | 中位数 131.5 MB（131.4–131.8 MB） | 中位数 145.7 MB（145.6–146.6 MB） |
| WebKit GPU 服务 CPU / MEM | CPU 中位数 0.16%（0.14–0.16%）；MEM 41.3 MB（41.0–42.9 MB） | CPU 中位数 0.14%（0.13–0.15%）；MEM 43.7 MB（43.7–45.6 MB） |

- 额外动态转静态恢复样本（30 秒、31 点）：Tauri app CPU / MEM `0.04% / 38.0 MB`，WebContent `0.18% / 138.5 MB`，GPU 服务 `0.16% / 43.7 MB`。WebContent CPU 回到静态三轮范围；MEM 比动态三轮中位数低 7.2 MB，向静态中位数回落，但仍高约 7.0 MB。暂停页探针为 `0 active / 6 paused / 0 running animations`。
- 动态期间 5 秒一次的原生探针显示首两条 CSS Animation 时间线各推进约 5,000 ms；静态与隐藏时没有 running animation。此项仅证明动画时间线持续前进 / 停止，不是屏幕 FPS 或帧时测量。`powermetrics -i 1000 -n 1 -s gpu_power` 返回 `must be invoked as the superuser`；本机仅有 Command Line Tools，`xcrun --find xctrace` 返回找不到工具，未请求提权，因此 GPU 利用率、能耗、合成帧和定量 FPS 未测。WebKit GPU 服务 CPU / MEM 仅为系统进程指标，可能包含其他 WebView 活动。
- 动态第 2 轮 Tauri app CPU 均值 `0.95%`、峰值 `15.5%`，其他动态轮均值 `0.03–0.04%`、峰值 `0.2%`；未复现，作为孤立抖动保留，不删除异常数据。其余轮次 WebContent CPU 变化小，当前数据未显示可复现的高主线程负载。
- `src/console/suite-preview-lifecycle.test.ts` 增加 12 与 30 套组的参数化用例：观察器分别观察全部套组节点，只向前 5 张发出可见通知；两种总数下均恰有 5 张活动、其余暂停。定向测试通过。这是 controller 活动数随可见卡片变化的测试证据，不替代原生 12 / 30 张资源页的交互测量。
- 本次 Mac 会话没有 Windows GUI：当前 CUA 只附着macOS 验收主机，既有 Windows GUI 启动记录出现 WebView2 错误 `0x80070578`；SSH 检查不能替代交互验收。用户计划在 Windows 本机另开 Agent 会话补做烟测。
- Windows 会话需记录 Windows / WebView2 版本，确认三张可见卡片活动；隐藏或最小化后 `document.visibilityState` 为 `hidden` 且活动数为 0；恢复后变为 `visible`，只恢复当前可见卡片。

### 当前 driver 的 macOS 原生 WebView 复测（2026-11-01）

- 隔离实例：`com.qzq.zpet.acceptance0150.gui`，Debug Tauri WebView，窗口 820×620，页面 viewport `820×592`、DPR 2；URL 为 `http://127.0.0.1:1421/?view=console-smoke&scenario=suite-list&section=suite`。当前 smoke fixture 是默认套组加 6 个 smoke 套组，共 7 张卡；其中 6 张有预览图、1 张为空。初始可见检查读到 `document.visibilityState=visible`、`active=3`、`paused=4`，6 张预览图均 `complete && naturalWidth > 0`。
- 应用菜单 Hide 和原生窗口最小化均使当前 driver 进入 `document.visibilityState=hidden`，可见预览活动数归零；恢复应用后页面回到 visible，首屏活动卡片恢复。DOM `visibilitychange` 监听器通过本地一次性 JSONL collector 记录到 Hide 的 `hidden / active=0 / paused=6` 事件；采样和窗口恢复阶段关闭 Web Inspector，避免调试器窗口改变宿主可见性。
- 性能设备：macOS 27.2（build `26B123`）、arm64、16 GB；使用 `top -l 31 -s 1` 每秒记录验收 app PID `70919`、WebContent PID `70921`、WebKit GPU PID `70920`，每种状态 3 轮、每轮 31 点（覆盖 30 秒），`RPRVT=N/A`。动态态为可见页面的 rAF driver；静止态先在 Inspector 中一次性覆盖 `document.visibilityState` 为 `hidden` 并派发 `visibilitychange`，随后关闭 Inspector、保持原生窗口可见，再开始采样。这是当前 driver 的可见窗口静态对照，不把调试器计入进程数据。

| 进程 / 指标 | 可见静止态（synthetic visibility，3 × 30 s，三轮范围） | 可见动态态（3 × 30 s，三轮范围） |
| --- | --- | --- |
| Tauri app CPU | 中位数 0.00%（0.00–0.01%）；峰值最高 0.3% | 中位数 4.18%（4.17–4.58%）；峰值最高 9.4% |
| Tauri app MEM | 中位数 51.0 MB（51.0–51.0 MB） | 中位数 35.5 MB（35.0–36.0 MB） |
| WebContent CPU | 中位数 0.00%（0.00–0.00%）；峰值最高 0.0% | 中位数 10.45%（9.88–10.45%）；峰值最高 11.7% |
| WebContent MEM | 中位数 150.9 MB（150.4–151.0 MB） | 中位数 167.6 MB（163.4–168.4 MB） |
| WebKit GPU 服务 CPU / MEM | CPU 中位数 0.00%（0.00–0.00%）；MEM 21.0 MB（21.0–22.0 MB） | CPU 中位数 0.33%（0.30–0.34%）；MEM 16.0 MB（15.0–21.2 MB） |

- 原始 `top` 输出保存在本机会话临时目录 `local/verify/acceptance0150/`，不纳入 Git；上述汇总保留每轮的三进程平均值、范围与峰值。可见静止态 CPU 归零、动态态 WebContent CPU 约 10%，显示当前 rAF driver 在 visibility 门控关闭时停止；MEM 为进程驻留值，不能解释为 GPU 显存或预览专属增量。作为生命周期附加观察，应用真实 Hide 后三轮 WebContent CPU 为 `0.00–0.08%`、MEM 为 `173.0–175.0 MB`，Tauri app CPU 为 `0.00%`。
- 当前机器 `powermetrics -i 1000 -n 1 -s gpu_power` 需要 superuser，`xcrun --find xctrace` 不可用；未提权、未安装 Xcode。Web Inspector 的 rAF / 时间线读数不能证明屏幕呈现 FPS 或 compositor frame interval，因此 GPU 利用率、能耗、合成帧和定量帧率仍未完成。

## 验收工具就绪（2026-11-03，未测量）

本轮只验证工具与方法的可用性，**没有采集任何 GPU / 合成 / 帧表现数据**。以下事实改变的是「能不能测」，不改变任何验收结论。

### 已具备的工具

- Xcode 27.2（App Store 安装，`/Applications/Xcode.app`），许可协议与首次组件安装已完成。
- `xctrace` 27.2 (27B52) 可用；模板共 27 个，含 `Metal System Trace`、`Animation Hitches`、`System Trace`、`Time Profiler`。
- 冒烟验证 `xctrace record --template 'Time Profiler' --time-limit 3s --launch -- /bin/sleep 5` 正常产出 trace 与 `--toc`：**不需要 sudo，也未触发 TCC 开发者工具拦截**。`powermetrics` 的提权限制因此不再是唯一路径，GPU 与逐帧证据改由 Instruments 采集。

### 需要注意的环境事实

- 系统 `xcode-select` 仍指向 `/Library/Developer/CommandLineTools`，调用 `xctrace` 必须显式带 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`。不切换系统 developer dir 是有意选择：仓库的 `npm run build` 与 `cargo` 工具链保持原样，不因新增 Xcode 静默更换 SDK。
- 本机实际硬件是 Apple M6（12 核 GPU、Metal 4）、24 GB 内存、macOS 27.2 (26B123)、内置屏 3840×2160 / UI 1920×1080 @60 Hz。上文[当前 driver 的 macOS 原生 WebView 复测](#当前-driver-的-macos-原生-webview-复测2026-11-01)记录的 16 GB 是 2026-11-01 会话读数，后续复测以本次读数为准。

### 隔离实例与页面入口（可复现步骤）

- 用 `tauri dev --config <临时配置>` 起独立实例，配置覆盖 `identifier`（例如 `com.qzq.zpet.acceptance0150.gpu`）与 `build.devUrl`，把 `?view=console-smoke&scenario=suite-list&section=suite` 直接写进 `devUrl`，主 WebView 即加载套组 smoke 页面，不需要 Inspector 手动导航。
- 非交互 shell 的 `PATH` 不含 `~/.cargo/bin`，启动前需 `export PATH="$HOME/.cargo/bin:$PATH"`，否则 `tauri dev` 报 `cargo metadata` 找不到。
- 该实例是 accessory 应用（无 Dock 图标），System Events 读不到窗口、也拿不到 `AXWindowNumber`；窗口尺寸应写进 `tauri dev` 配置的 `app.windows`，不能靠 UI 自动化调整，视觉核对只能用 `screencapture` 截图。

### 尚未解决的测量障碍

- **静态基线开关**：套组预览的播放门控依赖 `performancePowerMode` 偏好，而它存放在 WebView `localStorage`，无法从外部预置；旧做法（Inspector 注入 `visibilityState`）需要额外打开 Web Inspector。可选路径是隔离实例内点省电模式、切系统「减弱动态效果」，或恢复 Inspector 注入；正式采集前必须定一种并留下可复现步骤。
- **采集覆盖方式**：需先确认 `Metal System Trace` 对 WebKit WebContent / GPU 进程的覆盖（`--launch`、`--attach` 还是 `--all-processes`），以及 trace 体积与「预热后 30 秒 × 3 轮」协议是否冲突。
- 上述两点解决前，[尚未完成](#尚未完成验收门槛)第 1 项仍按缺失记录，不得以工具已就绪替代实测证据。

## 定量帧率与 Core Animation 复测（2026-11-03，实测）

本轮在隔离实例（pid 24849，窗口 "z-pet Acceptance 0150"，1100×760）上用两条独立通道采集了静态与动态（套组卡片静息动画播放）的逐帧证据。采集协议：每轮 30 秒，静态 / 动态各 3 轮；动态轮所有卡片预览均播放静息动作，静态轮通过应用内「高级 → 性能 → 省电模式」开关建立静态基线（关闭即恢复动画，全程通过应用 UI 切换，无 Inspector 注入）。

### 通道一：ScreenCaptureKit 窗口捕获逐帧像素比对（helper：/tmp/acceptance0150/sck-window-frame-stats.swift）

helper 以 SCStream 桌面独立窗口模式捕获目标窗口（550×380 BGRA），对相邻完整帧做逐像素 diff（BGRA 打包内容 FNV-1a 64 位哈希用于去重计数），并记录每帧 WindowServer DisplayTime 时间戳。

- 静态基线 3 轮：changedFrameCount=0，uniqueFrameHashCount=1（30 秒内画面内容零变化）；捕获回调 14.4–14.9 Hz（p50 间隔约 68.9 ms），说明捕获流在内容静止时被 WindowServer 降频，不能作为内容帧率读数。
- 动态 3 轮：changedFrameCount 441/446/446（changedFrameRate 14.7–14.9 Hz），unchangedFrameCount 0/1/1，uniqueFrameHashCount 442/447/447，每帧变化像素占比 mean 约 6.94% / p95 约 7.35% / max 约 7.55%，changedDisplayTimeGap p50 约 68.2–69.0 ms、p95 约 79.5–80.8 ms、max 约 86.3–93.1 ms。
- 解读约束：SCK 窗口捕获的更新节奏（约 15 Hz）只证明「窗口内容以约 15 Hz 节奏变化」，不是屏幕呈现帧率；捕获端节流无法从该通道排除，动态内容更新频率结论为内容逐帧在变（不低于 14.7 Hz），不能推断为 60 fps 呈现。

### 通道二：Instruments Animation Hitches + Core Animation Activity（xctrace 27B52，--attach 24849）

- dynamic-ca-1-new.trace（30 秒动态轮）读取成功：主上下文 0xafed1620 的 Summary by Context 显示 Context Updates 636、Layer Updates 18,444、Commit 318 次、Layout 318 次，总提交耗时 25.91 ms（avg 40.74 微秒 / max 133.5 微秒）——主线程侧 Core Animation 提交开销极低，无 hitch 记录。
- dynamic-ca-2-new.trace 与 dynamic-ca-3-new.trace 作废：录制收尾阶段系统数据卷写满（/System/Volumes/Data 只剩 101 Mi，100% 已用），dynamic-ca-3 结束时报 NSSQLiteErrorDomain=14 unable to open database file，两份 trace 均无法加载（Document Missing Template Error）；根因是磁盘空间耗尽，不是录制方法问题。
- 读取方法备注：该版本 xctrace 不支持 --toc；detail 名称需经报错提示枚举（Core Animation Activity 有 Summary by Layer / Summary by Context），首次 show 调用偶发同一 Missing Template 错误、重试即恢复。

### 成本与环境教训

- 本轮 22 次 xctrace 录制（Animation Hitches / System Trace 等全系统内核级模板）在 /var/folders/.../T/ 累计遗留约 300 GB 的 instruments*.ktrace 原始事件缓冲，是磁盘被打满的直接原因。正常收尾会自动清理，但磁盘接近写满时打包/清理流程中断，ktrace 成为孤儿文件。
- 录制成本与问题体量严重不匹配：Animation Hitches / System Trace 是全系统级录制，单次 30 秒即产生 7–29 GB 原始数据，而最终能落进文档的有效证据只有两条（SCK 内容变化 + CA 提交耗时）。VSync / 呈现帧率这一最初目标读数在几百 GB 录制后仍是 No Data。

### 结论与剩余缺口

- 两条通道一致表明：动态状态下窗口内容持续变化（每帧约 7% 像素更新、内容更新约 15 Hz），Core Animation 提交侧无异常；静态基线下内容零变化，省电模式门控有效。
- 屏幕呈现帧率（VSync / compositor 提交节奏）仍无有效读数：Instruments 的 Display / VSync 轨道在本机多次录制中均为 No Data，且后续录制受磁盘空间阻断。该项继续按缺失记录，[尚未完成](#尚未完成验收门槛)第 1 项不因本轮数据关闭；任务仍留 verifying/。
- 后续同类验收建议轻量化：(a) 用页面内 rAF/CADisplayLink 时间戳打点直接量测该 WebView 的帧间隔分布，替代全系统内核录制；(b) SCK 采样缩短到 10 秒 × 1–2 轮；(c) Instruments 只在前两步发现异常时使用，单次 --time-limit 10s 且录后立即检查 /var/folders/*/*/T/instruments*.ktrace 无残留；(d) 录制前确认可用磁盘不少于 50 GB。
- 采集脚本与本轮 trace 保存在 /tmp/acceptance0150/（不入 Git）；失效 trace 已在本轮清理。

## 事故后验收方案复核（2026-11-03）

维护者要求调查验收成本及轻量替代方法，复核见 [0150 验收成本与磁盘事故报告](../../material/reports/zp-0150-acceptance-cost-investigation-2026-11-03.md)。本轮未重新录制或验收；随后维护者取消剩余验收，任务移入 `invalid/`。

- 上文“全部因磁盘写满导致收尾清理中断”尚未证实：早期成功录制也有残留，工具内部保留原因未知；可确认的是大量临时文件积累并最终耗尽空间。不能用“不是录制方法问题”排除采集方案和资源控制失当。
- 5 秒采集也曾观察到约 7.4 GiB 数据；10 秒 / 单进程 attach / 50 GB 空闲均不足以单独保证安全。建议本任务默认取消系统级 trace，精确 GPU / VSync / compositor FPS 从结案硬门槛调整为异常时的专项诊断。
- 人眼可验动作自然、滚动与交互流畅；后台停止、卸载和资源趋势由已有测试及轻量进程采样补充。rAF / CADisplayLink 回调间隔不能替代实际呈现帧率，SCK / 宿主 CA 的既有结果也不证明完整呈现链路无卡顿。
- 本节为调查建议，不把未测项写成已通过。原门槛及下方未完成项保留供修订时核对；既有事故数据、用户授权清理和历史验收记录不删除。

## 门禁

2026-11-01，本机 macOS（`dev` 工作区）：

- `npm test`：389 个测试文件通过，5482 项通过、1 项跳过。
- `npm run build`：通过；保留现有产物超过 500 kB 的 Vite 提示。
- `npm run docs:check`：通过；`npm run docs:index` 已把本任务移到 `verifying/`。
- `git diff --check`：通过。

## 尚未完成（历史验收门槛，归档时未继续）

1. 未补充 macOS 原生 GPU / 合成和定量帧表现指标；FPS / compositor frame timing 仍未采集。维护者随后取消该重型验收，不再按既有协议实测。
2. Windows WebView 三卡隐藏 / 最小化 / 恢复冒烟按本次请求排除，不在本轮验收范围内；若未来纳入，需在 Windows 本机记录 Windows / WebView2 版本与恢复活动数。

GPU / 合成证据缺失；本任务因剩余验收目标取消而归档到 `invalid/`，不并入 `done/`。

## 归档记录（2026-11-03）

- 维护者确认不再继续 0150 的 Xcode / Instruments / GPU / 合成 / 定量帧验收；任务目标取消，状态以本文件所在的 `invalid/` 目录为准。
- 已合入主线的套组卡片静息动画实现保留，不回滚功能代码；本次清理只移除验收临时物和工具。
- 任务正文与事故复核报告保留，作为历史证据；后续如重新需要原生性能验收，应创建新任务并重新评估工具、采样范围和磁盘保护措施。
