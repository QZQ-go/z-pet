ID: ZP-2026-0075
Kind: research
Priority: P1
Title: 聊天桌宠舞台的套组级大小与位置配置
Owner: qzq
Created: 2026-09-24
Updated: 2026-09-24
Scope: chat, companion-stage, asset-geometry, suite, preferences, package, ui
Source: user-request（调查聊天舞台中不同素材规模与构图差异，并设计可随桌宠包分享的调整方案）
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/product/AI桌宠聊天产品说明.md, docs/product/桌宠套组产品说明.md, docs/architecture/assets/pet-asset-geometry-boundary.done.md, docs/architecture/state/pet-suite-profile-boundary.done.md, docs/architecture/state/preferences-state.done.md, docs/design/chat-window-ui-design.md, docs/design/context-menu-ui-design.md, docs/design/resize-bottom-toolbar-design.md

# 聊天桌宠舞台的套组级大小与位置配置

## 当前交接摘要

2026-09-24：完成聊天舞台、素材几何、偏好设置和 `.zpet` 分享边界调查。本任务只记录问题事实、推荐架构和后续开发计划，尚未修改运行时代码，也不代表实现已经接受或完成。

用户提供的截图显示，不同桌宠素材的透明留白、全身比例和构图位置差异，会让聊天舞台中的视觉大小和垂直位置不一致。调查确认现有聊天舞台只有自动适配，没有套组级的聊天展示覆盖；下一步应先由维护者确认本方案，再转入 `ready` / `doing` 实施。

## 目标

让每只桌宠在聊天窗口的舞台中拥有稳定、可分享、可继续调整的展示配置，使用户能够：

- 针对当前桌宠调整聊天舞台中的视觉大小；
- 调整桌宠在舞台中的水平和垂直位置，修正素材构图偏高或偏低；
- 在窗口尺寸、rail 宽度和设备 DPR 变化后保留相同的相对意图；
- 随 `.zpet` 分享包保存并恢复这只桌宠的聊天舞台配置；
- 不改变桌面主窗口的桌宠大小、窗口位置或其他本机使用习惯。

## 调查结论

### 当前渲染链路

聊天窗口中的桌宠舞台由以下链路组成：

1. `src/chat/pet-chat-app.ts` 的 `renderCompanionStageShell()` 生成 `aside[data-chat-companion-stage]`、runtime host 和地面阴影。
2. `src/chat/pet-chat-layout.ts` 在 `rail-stage` 布局中把舞台放入左侧 rail 的 `pet-chat-history__stage-panel`。
3. `src/chat/pet-chat-companion-stage-lifecycle.ts` 负责挂载、复用和销毁舞台 runtime。
4. `src/chat/pet-chat-companion-stage.ts` 的 `mountPetChatCompanionStage()` 创建图片管理器和桌宠 runtime，并通过 `renderPetSubjectStage()` 生成 embedded stage。
5. `createCompanionStageFitController()` 在挂载、`ResizeObserver` 和窗口 resize 时重算 fit，并写入舞台 CSS 变量。

当前 fit 使用 `src/runtime/pet-stage-viewport.ts` 的共享算法，以 `320 × 440` 为基准、`contain`、底部居中锚点计算 `scale`、frame 尺寸、视觉矩形和 offset。聊天专用限制为：横向预留约 10%、顶部预留约 4%、最小 scale `0.62`、最大 scale `1.6`，低于 `0.36` 时隐藏舞台。

### 当前问题的两个来源

第一，聊天舞台虽然接受 `visualBounds` 参数，但挂载路径没有传入当前素材的真实几何，始终使用 `DEFAULT_PET_VISUAL_GEOMETRY.bounds`。素材透明边界不同，自动 fit 仍会按同一套默认比例计算。

第二，聊天 snapshot 中的 `petScale` 只用于 embedded stage 的初始 HTML，fit controller 随后会覆盖它。因此它不能表达用户希望保存的聊天舞台大小。

### 为什么不能复用现有 `petScale`

现有 `PetPreferences.petScale` / `PetLocalAppState.petScale` 的事实语义是本机桌面主窗口中的桌宠缩放。它属于 Local App State，和窗口位置、窗口布局一起描述“本机如何使用桌宠”。

`PetSuite` / `PetPortableSuite` 当前没有聊天展示变换；`createPortableSuite()` 也不会导出 `localAppState`。直接复用 `petScale` 会同时改变桌面主窗口语义，并且无法随 `.zpet` 分享包传播。

## 推荐方案

采用“真实素材几何作为自动适配基线 + 套组级聊天舞台 profile + 轻量调整态”的组合方案。

### 1. 先接入真实视觉几何

聊天舞台应复用已有 asset geometry resolver / installed metadata 链路，向 `PetStageViewport` 提供当前桌宠的 `visualBounds` 和 geometry status。这样自动 fit 会依据素材真正的透明边界工作。

几何接入应保持当前边界：

- `PetImageManager` 继续只解析 runtime-facing 图片快照；
- geometry resolver 负责 ready / fallback / pending / failed；
- `PetStageViewport` 只消费 bounds ratio 和状态，不读取图片 URL 或套组存储；
- 几何 pending、失败或缺失时继续使用 fallback，不能让聊天舞台消失。

第一版不要求每一帧图片都有独立舞台布局。应先确定稳定的套组级参考几何，避免动作切换时因素材边界不同产生跳动；候选是 idle / working 基准，或对主要可见动作素材形成稳定的 union bounds。

### 2. 增加 suite-owned `chatStage` 配置

建议在 `PetSuite`、`PetPortableSuite` 和聊天 snapshot 的投影中增加可选配置，具体命名可在实现阶段按现有 schema 约定落定：

```ts
interface PetChatStageProfile {
  schemaVersion: 1;
  scaleMultiplier: number;
  offsetX: number;
  offsetY: number;
}
```

默认值为 `{ schemaVersion: 1, scaleMultiplier: 1, offsetX: 0, offsetY: 0 }`。

- `scaleMultiplier` 是相对于自动 fit 结果的倍率，不是桌面窗口绝对 scale。
- `offsetX` / `offsetY` 使用归一化相对坐标，避免固定像素在不同 rail 宽度、窗口尺寸和 DPR 下失效。
- 偏移应以舞台可用矩形或视觉主体锚点定义，并在文档和测试中固定参考系；不保存 CSS 像素值、窗口尺寸、DPR、blob URL 或本机路径。

该配置应经过默认值、sanitize、clone、suite projection、package manifest、导出和导入的完整链路。旧 `.zpet` 包没有字段时使用 identity 默认值；非法倍率、非有限数或超出安全范围的偏移应回退到安全默认值或拒绝对应配置。

### 3. 在 fit 之后应用 profile，并重新约束结果

渲染顺序应为：

```text
真实 visual bounds
  -> PetStageViewport 自动 fit
  -> suite chatStage scale / normalized offset
  -> 最终 visualRect 与 overflow 检查
  -> stage CSS vars、floor、mode 和 diagnostics
```

最终变换应作用在 `.pet-central-stage` 或同等容器层，不能写进图片、motion layer 或 flip layer，以免覆盖动作动画和翻牌变换。应用 profile 后必须重新计算最终 visual rect、compact / hidden 状态、地面阴影和 fit diagnostics；不能只追加一个 CSS transform 而继续使用旧几何。

### 4. 增加轻量聊天舞台调整态

入口建议放在聊天态桌宠右键菜单中，名称使用“调整聊天舞台”或同等明确文案。它应复用右键菜单和缩放工具条的轻量语言，不扩展成控制台。

调整态至少提供：

- 拖动桌宠调整位置；
- 滑杆或原位百分比输入调整大小；
- 保存、取消和恢复默认；
- 清楚表达当前修改属于当前桌宠套组的聊天舞台。

保存时写入当前 suite 的 `chatStage`，取消不改变共享快照。桌面主窗口的 resize editor 和 `petScale` 保持现有语义，不与聊天调整态共用持久化字段。

## 分阶段开发计划

### Phase 0：契约与数据模型

- 确认 `chatStage` 字段命名、归一化参考系、倍率和偏移范围。
- 在 `PetSuite` / `PetPortableSuite` 建立类型、默认值和 sanitize。
- 明确旧包兼容策略和错误处理。

### Phase 1：几何基线

- 把已存在的 geometry resolver / metadata 接入聊天舞台。
- 为参考几何选择稳定策略，避免动作切换导致舞台跳动。
- 增加真实素材 visual bounds、fallback 和 pending 的 fit 测试。

### Phase 2：运行时变换

- 在 fit controller 或共享 viewport 变换层应用 `scaleMultiplier` 与 normalized offset。
- 重新计算最终 visual rect、floor、mode、overflow 和 diagnostics。
- 保持 runtime motion、flip、hit-test 和聊天触摸事件不回归。

### Phase 3：分享包闭环

- 更新 portable suite、manifest、导出、导入和 schema round-trip。
- 验证旧包 identity 默认、新包配置保留、非法配置安全回退。
- 确认 `chatStage` 不携带任何本机窗口状态或敏感信息。

### Phase 4：调整 UI 与视觉验收

- 在聊天态右键菜单接入调整入口。
- 实现拖动、缩放、保存、取消和恢复默认。
- 复用现有菜单 / resize toolbar 视觉契约。
- 在 `1100×760`、`820×620`、`560×420` 检查 rail 宽度变化、窄窗口、焦点、滚动、溢出和 floor 对齐。
- 使用流萤、鲸鱼娘和至少一只透明边界极端的桌宠进行对比验收。

## 方案比较

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| 只在 CSS 增加固定缩放 / 平移 | 不采用 | 无法正确更新 visual rect、floor、overflow 和诊断，也不能稳定跨窗口保存 |
| 复用现有 `petScale` | 不采用 | 污染桌面主窗口语义，且不属于可分享 suite data |
| 预处理所有图片到统一画布 | 不作为主方案 | 会改写素材本身，不能表达用户对构图位置的偏好 |
| 真实几何 + suite `chatStage` + 调整态 | 推荐 | 同时解决素材差异、用户微调、响应式布局和 `.zpet` 分享 |

## 非目标、风险与回滚

本任务不包括：

- 改变桌面主窗口的 `petScale` 或窗口位置；
- 改写原始图片、统一素材文件尺寸或重新生成素材；
- 为每个动作帧保存独立聊天舞台布局；
- 把聊天舞台扩展成动作编辑器、素材编辑器或控制台；
- 把本机窗口状态、DPR、路径、凭据或聊天历史写入 `.zpet`。

主要风险是参考几何选择不当导致动作切换时轻微跳动，以及自由偏移后把桌宠移出舞台。实现必须通过最终 visual rect clamp 和 fallback 保证舞台仍可用。若调整 UI 或 profile 方案需要回退，保留自动 fit 和默认 identity，不迁移或删除现有 `petScale`，删除新字段也不应破坏旧包和现有套组。

## 验收标准

- 流萤、鲸鱼娘等不同素材套组在聊天舞台中的默认视觉比例经过真实页面对比，不再只依赖默认素材 bounds。
- 用户可以在聊天舞台调整大小和位置，保存后刷新聊天窗口仍保持相对布局。
- 调整值属于当前 suite；切换 suite 后各自恢复，导出再导入 `.zpet` 后仍保留。
- rail 宽度、窗口尺寸或 DPR 变化后，normalized offset 不被错误解释为固定像素。
- profile 应用后 floor、visual rect、compact / hidden 状态与实际画面一致，主体不越界。
- pending / failed geometry 不隐藏桌宠舞台或其必要交互。
- 桌面主窗口 `petScale`、窗口位置、AI 凭据、聊天历史和本机路径不受影响，也不进入分享包。
- 相关单元测试、`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 和必要的浏览器视觉检查通过。

## 调查证据

- 舞台挂载与 fit：`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-layout.ts`、`src/chat/pet-chat-companion-stage.ts`、`src/chat/pet-chat-companion-stage-lifecycle.ts`。
- 共享 viewport：`src/runtime/pet-stage-viewport.ts` 及其测试。
- 素材几何：`src/asset-store/pet-asset-geometry.ts`、`src/asset-store/pet-geometry.ts`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`。
- suite 与分享包：`src/state/pet-preferences-types.ts`、`src/state/pet-preferences-suite-library.ts`、`src/suite/pet-suite-package-manifest.ts`、`src/suite/pet-suite-package-export.ts`、`src/suite/pet-suite-package-import.ts`。
- UI 约束：`docs/design/chat-window-ui-design.md`、`docs/design/context-menu-ui-design.md`、`docs/design/resize-bottom-toolbar-design.md`。
- 本轮定向验证：`npx vitest run src/chat/pet-chat-companion-stage.test.ts src/runtime/pet-stage-viewport.test.ts src/styles-chat.test.ts`，3 个文件、22 项测试通过。

## 待裁决事项

1. `chatStage` 的最终字段名及 normalized offset 参考系。
2. 稳定参考几何采用 idle / working，还是主要动作素材的 union bounds。
3. 调整入口是否只放聊天态右键菜单，或同时提供舞台内的轻量按钮。
4. 是否允许 profile 在极端情况下把主体放大到自动 fit 上限之外；默认建议仍以舞台可用范围为硬约束。

本任务仍处于 `proposed`。维护者确认上述方向后，再转为可执行的 `ready` 任务并开始代码实现。
