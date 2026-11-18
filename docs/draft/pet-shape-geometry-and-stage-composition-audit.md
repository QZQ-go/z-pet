# 山团团引出的桌宠几何与舞台构图调查

> 提升去向（2026-11-18）：[ZP-2026-0170 桌宠可见轮廓、套组预览与聊天舞台推荐位置](../tasks/ready/ZP-2026-0170-pet-geometry-and-stage-composition.md) 已进入任务看板。下文保留调查时的测量与建议，实施范围和验收以任务为准。
> 触发：2026-11-17 的山团团缩放、套组卡片和聊天舞台截图。
> 源码基线：`dev` / `f20c94d7` 加当前工作区；本次仅新增调查文档，不修改应用代码、日常版配置或素材。

## 结论

应围绕“素材画布、可见主体、动作安全范围、表面构图”拆开职责，再接齐现有几何能力。山团团暴露了确定的接线缺陷，也暴露了旧人形角色默认值与构图策略的适用范围。

优先修复缩放编辑器的真实轮廓接线、资产与几何同源，以及常规导入的 hash / bounds 缓存缺口；随后让套组卡片按可见主体展示、让聊天舞台提供有效缩放反馈与构图选择。现有 `PetAssetGeometryResolver`、`resolveContainedImageRect()`、`PetStageViewport` 和 `PetSuite.chatStage` 可以继续使用。内部 `320 × 440` 坐标系不需要在第一轮推倒重来。

## 1. 真实素材和当前配置

只读检查日常版已安装的山团团 v0.3.1，未读取聊天正文或凭据。按运行时阈值 `alpha >= 96` 测量：

| 项目 | 实测事实 |
| --- | --- |
| 文件画布 | 15 张均为 `1500 × 2000`，属于竖画布 |
| idle 可见范围 | 左上 `(212, 920)`，右下排他边界 `(1291, 1872)` |
| idle 主体宽高 | `1079 × 952`，宽高比约 `1.13` |
| idle 透明留白 | 顶部占整个画布 `46%` |
| 15 张静态动作的范围并集 | `(130, 558)–(1310, 1875)`；宽比 idle 多 `9.36%`，高多 `38.34%` |
| 动作底边 | `1866–1875`，只相差 9 个源像素；主要外扩发生在上方 |
| 当前配置 | 套组没有 `chatStage` 覆盖；本机 `petScale = 0.71` |
| 已安装资产 metadata | 15 张都有 `imageSize`，均缺少 `sha256` 和 `transparentBounds` |

因此“方形桌宠”描述的是可见主体，并非图片宽高。大透明画布保留了动作对齐空间；直接裁掉每张图的透明区再分别居中，会破坏脚底和身体尺度的一致性。静态 bounds 并集不包含运行时位移、旋转或缩放的外扩，也不能单独证明每张身体大小完全相同。

## 2. 三张截图的原因各不相同

### 2.1 调整大小：框线仍继承旧角色默认轮廓

- [base.css](../../src/styles/base.css) 的 `--pet-visual-*-ratio` 全局默认值仍是一组细长角色轮廓。
- [resize-editor/app.ts](../../src/resize-editor/app.ts) 的 `render()` 创建 `.pet-visual-frame`，`syncScaleUi()` 设置 scale / subject frame 大小，但没有将收到的 `visualGeometryLogicalPx` 写入框线使用的 CSS 变量。
- 同一编辑器的滑杆位置及交互区域却已经通过 [interactivity.ts](../../src/resize-editor/interactivity.ts) 的 `resolveVisualGeometryForScale()` 使用真实轮廓。
- [pet-stage.css](../../src/styles/pet-stage.css) 的 `.pet-visual-frame` 缺少 pixel 变量时回退到全局 ratio，形成“旧细长框 + 新方形主体 + 正确靠近主体底部的工具条”。

使用真实 idle、当前 production renderer / CSS、`0.71` 倍在隔离 DOM 复现：同一个 `227 × 312` subject frame 中，旧框为约 `151.69 × 295.15`；只注入真实几何 CSS 变量后，框变为约 `183.30 × 164.08`（包含每边 10px padding）。框顶下移约 121px，与截图中的大空框现象一致。此实验仅修改临时 DOM，不是已完成修复，也不等于原生窗口 E2E。

还有同源性风险：[pet-app.ts](../../src/pet-app.ts) 打开编辑器时选择 idle 预览图，却取主窗口当前测量的 bounds；payload 没有绑定资产身份和状态。若此时是其他动作或测量尚未完成，就可能把 A 图的框配给 B 图。

建议先让框线、工具条和编辑命中共用同一份投影结果；handoff 冻结“预览资产 + 对应 geometry snapshot + 状态”。几何未就绪时使用明确 fallback 或保留可信旧快照，保存 / 取消始终可达；不要把某只角色的轮廓作为全局通用值。

### 2.2 套组卡片：整幅画布适配保留了顶部透明空白

[panels.ts](../../src/console/panels.ts) 将原图交给 [pet-preview-stage.ts](../../src/console/pet-preview-stage.ts)；该 preview 接口没有几何输入。[console-suite.css](../../src/styles/console-suite.css) 给预览区固定 `220–280px` 高度，图片使用 `object-fit: contain; object-position: center`。

在 `330 × 280` 卡片预览中使用真实 idle，静止主体仅约 `140.27 × 123.76`，顶端位于预览顶部以下 `129.6px`，可见主体高度只占预览的 `44.2%`。图片盒居中不等于主体居中。

建议保留统一卡片尺寸，图片层改为按可见主体居中 contain，并为 idle 动效预留少量安全空间。复用素材 resolver 与统一投影；不要为山团团单独写 margin / zoom，也不应强制所有卡片变为正方形。动作试演页继续使用稳定动作坐标，不能机械套用缩略图每帧居中规则。

### 2.3 聊天舞台：已有真实几何，缺的是构图与约束反馈

[pet-chat-companion-stage.ts](../../src/chat/pet-chat-companion-stage.ts) 的 `resolvePetChatStageVisualBounds()` 已将 idle 的真实 alpha bounds 经 contain 映射到 `320 × 440`；舞台用 idle 作为稳定基准，动作切换不重 fit。这部分方向正确。

当前默认是全高 rail 内 `bottom-center`。方形主体首先受宽度限制，然后贴近整条高舞台底部，上方空白自然增大。山团团当前没有套组覆盖，截图中的位置不需要假设用户误配才能解释。

另一个确定问题是缩放控制的无效区：[pet-chat-app.ts](../../src/chat/pet-chat-app.ts) 显示请求的 `50%–200%`，而 [pet-stage-viewport.ts](../../src/runtime/pet-stage-viewport.ts) 会取 `min(containScale, autoScale × multiplier)`。用真实山团团 bounds 在 `260 × 430` 舞台计算：

| 请求倍数 | 实际主体 | 主体顶端 | 最终 scale |
| --- | --- | --- | --- |
| 100% | `234 × 206.46` | `188.47px` | `1.01657` |
| 150% | `234 × 206.46` | `188.47px` | `1.01657` |
| 200% | `234 × 206.46` | `188.47px` | `1.01657` |

这不是放大失败，而是 100% 已用满可用宽度。非默认 profile 分支将约束原因记为 `profile`，也掩盖了真正限宽的原因。

建议：

1. layout 返回请求值、实际值、有效缩放范围、限宽 / 限高原因与可移动范围；编辑面板据此设置有效滑杆或反馈“已达到舞台宽度上限”。屏幕变小时只约束实际值，不因临时 clamp 覆写用户原本意图。
2. 把 fit 和构图分开：舞台表面定义构图区、目标占用率、对齐及余量；套组可选择少量可理解的意图，例如“底部站立 / 居中陪伴”，继续支持拖动微调。山团团更适合主体位于中部偏下的陪伴构图，而非固定落在整条 rail 的底端；具体位置需真机比较后定案。
3. 复用现有 `PetSuite.chatStage` 保存、取消、恢复默认、导入导出和套组切换机制。增加锚点时做明确版本兼容，旧 v1 保留现有 bottom-center 与 offset 语义，避免旧套组无声跳位。
4. [阴影布局](../../src/chat/pet-chat-companion-stage.ts) 的中心和底部已跟随 `visualRect`，但高度仍取 `subjectFrameHeight`。建议改用稳定主体 / 落脚语义计算影子比例。
5. 编辑面板目前固定在窗口右下角，与左侧舞台距离大；可评估停靠在舞台邻近的独立浮层。浮层不改变舞台可用矩形，避免预览与保存构图不同。该调整涉及已确认的布局规则，属于建议而非本次既定修复。

## 3. 需要一起收口的结构边界

### 3.1 素材事实 → 稳定角色基准 → 表面布局

| 层 | 应负责的内容 | 现有承接点与建议 |
| --- | --- | --- |
| 素材测量 | imageSize、alpha bounds、hash、算法版本、ready / pending / fallback | 延续 `PetAssetGeometryResolver`；统一 contain 投影，标明坐标空间 |
| 稳定角色基准 | reference asset / revision、reference bounds、身体中心、落脚点 | 初期继续从 idle 推导；有真实需要再引入可选套组 metadata，不强制所有旧包升级 |
| 动作安全范围 | 姿态 / 道具静态外扩，必要时结合 motion 位移包络 | 用于防裁切与余量，不随动作重新定义身体尺度 |
| 表面策略 | 桌面 resize、套组缩略图、聊天舞台各自的构图区、对齐、工具区 | 共用几何结果，各自保留窗口 / 菜单 / UI 策略；不做一个包办所有表面的巨型 controller |
| 偏好归属 | 套组展示意图与本机窗口偏好 | chatStage 继续随套组分享；桌面 petScale / rail 宽度继续为本机偏好 |

各处应明确区分 source-image normalized bounds、subject-frame bounds、CSS logical px 和 native physical px，避免仅靠同名 left/top 字段混用。现有 [pet-visual-frame.ts](../../src/asset-store/pet-visual-frame.ts) 与聊天里的 contain 投影可以抽成小型纯函数；CSS 写入留在 view adapter。

桌面缩放目前围绕 subject frame 底中点，工具条却围绕 visible bottom。后续让用户调整围绕稳定落脚点，窗口安全边距独立计算；不要用每次动作的新 alpha bounds 调窗口尺寸。切换素材 / 同 ID 替换 idle 时，应以资产身份或 revision 使几何缓存失效，而不只看 suite ID。

### 3.2 常规导入 metadata 有确定的接线缺口

[pet-suite-package-import.ts](../../src/suite/pet-suite-package-import.ts) 常规 bundle 安装循环只传 bytes / mime，没有提供 hash，之后虽调用透明边界预计算，[pet-app-data-asset-store.ts](../../src/asset-store/pet-app-data-asset-store.ts) 的持久化方法会在资产缺少 sha256 时返回 false。安装函数仅保存有效的传入 hash，不自行计算。

建议在有实际 bytes 的安装边界计算或复用已经校验的 hash；bounds 与 hash / 阈值 / 算法版本绑定。已安装旧资产可按实际文件字节做惰性补全，不要求重导入，不改变资产 ID。此次真实山团团 15 张 metadata 缺失与该机制相符，但不能据此断言它们一定经由此入口安装，也不能断言截图当时运行时解码失败；即时计算仍可成功。其他 Hatch / native 安装入口需分别核对，不能泛化。

### 3.3 方形主体也暴露触摸和动作枢轴问题

- [pet-feedback-target.ts](../../src/runtime/pet-feedback-target.ts) 按整个 `cardRect` 高度划分头 / 身；默认 50% 分界遇到主体位于 y≈46%–93.6% 的图片，只会覆盖可见主体很靠上的部分。这是坐标推导，尚未实机验证当前个人分界配置。
- 已有高级页“点击区域划分”，但其预览使用 `7:8 + center bottom`，runtime 是 `320:440 + center contain`；分界还是全局 app-field。建议校准页和两种 runtime 共用坐标投影，角色校准归属单独设计并兼容旧百分比，不把 alpha 算法当作解剖识别。
- 桌面已有 alpha 命中；聊天 [pet-chat-app.ts](../../src/chat/pet-chat-app.ts) 的 touch 入口目前只检查 card 矩形，透明留白可能响应触摸。应复用当前可见资产的 alpha gate；稳定 idle 几何用于布局，当前动作几何用于实际命中，两者不能混为一份永不变化的框。
- [pet-stage.css](../../src/styles/pet-stage.css) 的 motion 层使用画布中心作为 transform-origin。偏下主体可能围绕头顶附近而非身体中心缩放 / 摇摆。应预留稳定 bodyCenter / groundAnchor，并按动作语义选用；这是待动态观察的风险，不能宣称所有动作已经异常，也不能把所有动作统一改为 bottom-center。

静态动作并集在上述 `260 × 430` 布局下投影左边界约为 `-4.78px`，说明仅靠 idle bounds 不能保证全部动作在舞台内；是否真实裁切及 runtime motion 影响需另验。

## 4. 建议的实施顺序

| 阶段 | 范围 | 主要验收 |
| --- | --- | --- |
| A：修确定缺陷 | resize 框 / 控件 / 命中同源、预览资产绑定、明确 fallback；导入 hash → bounds 持久化 | 真实山团团框线正确；不同动作打开 editor 仍同源；旧资产可渐进补全 |
| B：优化展示 | 卡片 visual-contain；舞台有效缩放反馈；构图区与锚点方案；阴影比例 | 方形、竖长、横宽和不对称透明留白都可用；旧 chatStage v1 保持原意；以现有静态动作并集检查安全余量，代表性 motion 无新增裁切 |
| C：推广几何基准 | resize 落脚点、触摸校准 / alpha 命中、按语义的 motion origin、动作安全范围 | 缩放脚底稳定、透明区不触摸、动作身体不忽大忽小、无新增裁切 |

阶段 B 的新构图默认值、chatStage 版本扩展和阶段 C 的角色校准归属需产品确认。阶段 B 就应验证动作安全余量，不能等完整 envelope 模型完成才处理新构图引入的裁切。先交付 A 能直接消除截图一的问题，并建立后续复用基础；不要把方形 / 圆形 / 人形枚举或角色 ID 条件分支作为几何系统。

## 5. 本次证据与后续验收

- 浏览器入口：`http://127.0.0.1:1420/?view=console-smoke&scenario=suite-list`，使用隔离内存数据。真实素材以本地 data URL 放入临时 DOM，不调用配置保存。
- viewport `1100 × 760`，DPR `1`；检查真实生产 CSS / renderer 的框线与卡片，直接调用生产 stage fit 函数计算山团团三档倍数。临时截图只在本机，未提交 Git。此调查不声称完成整页三档视觉 QA、原生窗口或动作动态验收。
- 现有定向测试：`resize-editor/app`、`pet-chat-companion-stage`、`pet-stage-viewport`、`pet-chat-stage-profile`、`suite-preview-lifecycle`，**5 文件 / 89 测试全部通过**。说明当前测试覆盖尚不能防住本次观察到的框线和构图问题，不等于问题已经修复。
- 没有修改应用实现，因此未跑全量 build / npm test；后续提交代码仍按仓库完整门禁执行。
- 实施验收至少覆盖 `1100×760` / `820×620` / `560×420`、DPR 1/2、方形 / 竖长 / 横宽 / 大透明边距、geometry pending / 失败、切换套组和同 suite 替换 idle、50% / 100% / 有效上限、屏幕边缘、保存 / 取消 / 恢复默认、旧 v1 包，以及动作切换不跳尺度。默认验证 WebView。

2026-11-18，缩放框、导入缓存、卡片预览和聊天舞台的实施与回填写入 [ZP-2026-0170](../tasks/ready/ZP-2026-0170-pet-geometry-and-stage-composition.md)。聊天舞台先用现有 v1 偏移验证算法推荐，再比较固定预设的必要性。触摸校准和动作枢轴等后续方向保留在本调查。
