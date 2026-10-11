ID: ZP-2026-0075
Kind: feature
Priority: P1
Title: 聊天桌宠舞台的套组级大小与位置配置
Owner: qzq
Created: 2026-09-24
Updated: 2026-10-07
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

2026-09-25（收尾）：维护者在真实 Tauri App 中完成最终人工验收：真实套组素材下聊天舞台调整的观感与交互（滑杆 / 拖动 / 键盘微调 / 保存 / 取消 / 恢复默认）符合预期，白名单修复后「保存」在真实聊天窗口可用。历史两条记录遗留的真实窗口验收事项就此关闭；长期结论已回填五篇长期文档（见「长期结论回填」）。任务关闭进入 done。

## 历史交接记录（2026-09-24 至 2026-09-25）

2026-09-25（舞台切换回归）：用户截图显示切到「聊天记录」再切回后桌宠与脚下阴影错位。浏览器复现确认：隐藏 Tab 的绝对定位使 runtime host 高度从 595px 暂时缩到 407px；恢复可见时 host 已回到 595px，fit 仍可能保留按 407px 计算的缩放、位移和 floor 坐标，直到较晚的 `ResizeObserver` 回调。修复为 fit 使用未受面板 transform 影响的布局尺寸与相对 offset，并在恢复舞台 Tab 时同步重算。`pet-chat-companion-stage.test.ts` 覆盖无窗口 resize 的隐藏/恢复场景；浏览器 `?view=chat&chatLayout=rail-stage` 在 1100×760、820×620、560×420 / DPR 1 检查切换前后 fit 与 floor 数值一致、无横向溢出，窄窗为 compact。真实 Tauri 窗口仍需用用户套组素材确认最终观感。

2026-09-25（保存失败修复）：真实 App 聊天窗口点击「保存」提示「保存失败，请重试」。根因不在前端提交链路：native 诊断库记录 `preferences_commit` 被拒（reason `preferences-window-not-allowed`）——Rust `PREFERENCES_COMMIT_WINDOW_LABELS` 只允许 `main` / `pet-console` / `pet-gallery-preview`，聊天窗口 label `pet-chat` 只在读取白名单中。前端 `saveChatStageAdjustment` 的 invoke 被 reject 后落入通用失败分支，浏览器 / fake repository 环境测不到该授权层。修复：`src-tauri/src/commands/preferences.rs` 将 `pet-chat` 加入 commit 白名单，并在 `commands/preferences/tests.rs` 新增窗口授权回归测试；`cargo test --lib` 全量 328 项通过。`docs/architecture/state/preferences-state.done.md` 已补充白名单为唯一 commit 授权事实。聊天窗口保存需在真实 App 重新验收。

2026-09-25：复核 Phase 0–3 后完成 Phase 4 实现。数据归属、profile 契约、包透传和 viewport 变换方向正确；发现并补齐异步 repository operations、切套组重挂载、图片宽高比到 frame 的边界换算，以及 CSS 对透明画布二次压缩、窄窗口裁切等实际缺口。聊天态右键「调整聊天舞台」已支持滑杆、拖动、键盘微调、保存、取消和恢复默认；提交失败保留草稿，切套组不串写，编辑原位保留 runtime。

自动化阶段：全量 260 文件、2845 项通过、1 项既有跳过；生产构建、文档检查和子模块检查通过。真实素材已取得流萤、鲸鱼娘与极端透明边界 QA 副本；浏览器最终视觉验收进行中，完成后补证据并收尾。下方 2026-09-24 记录保留为基础建设历史。

2026-09-24（第二轮）：维护者确认方向后转入 `doing`，Phase 0-3 基础建设已实现并通过 `npm test`（259 文件 / 2836 项）与 `npm run build`：

- Phase 0 契约：新增 `src/state/pet-chat-stage-profile.ts`（`PetChatStageProfile` schemaVersion 1：`scaleMultiplier` [0.5, 2]、`offsetX/offsetY` [-1, 1] 归一化，结构错误整体拒绝、数值 clamp）；`PetSuite` / `PetPortableSuite` 增加 `chatStage?`；sanitize、portable 投影、`cloneSuite`、`createPortableSuite`、service `setActiveSuiteChatStage()` 全链路接入。chatStage 只存在于 suite，不投影到顶层 preferences。
- Phase 1 几何基线：聊天 snapshot 增加 `installedAssetRegistry`（`src/bootstrap/chat-view.ts` 注入）；挂载时用 `createPetAssetGeometryResolver` 异步解析 idle 素材真实透明边界，ready 后以 `geometry-update` reason 重算 fit；pending/failed 保持 fallback 不隐藏舞台。参考几何决策：挂载时 idle 素材几何为套组级基线，动作切换不重算，避免跳动。
- Phase 2 运行时变换：`src/runtime/pet-stage-viewport.ts` 新增 `resolvePetStageViewportProfileLayout()`（auto fit → multiplier → normalized offset → clamp）；舞台可用矩形为硬约束（主体不超舞台、offset 平移被 clamp 回界、`minProfileScale` 兜底 hidden 阈值 0.36）；identity profile 精确等价原 auto fit；unfit 布局不应用 profile。聊天 fit 两次计算均带 profile，floor/stageMode/diagnostics 基于最终 layout（`isConstrainedBy` 新增 `"profile"`）。最终变换继续通过既有 `--pet-stage-offset-x/y` CSS 变量作用在 `.pet-central-stage` 层，不碰图片 / motion / flip 层。
- Phase 3 分享包：manifest sanitize/export/import 均透传 `chatStage`（数值 clamp、结构错误回退 identity 不拒包）；旧 `.zpet` 包无字段时使用 identity 默认。round-trip 测试覆盖 suite 持久化、export archive、import archive。

当时待办（已由 2026-09-25 实现接续）：聊天态右键菜单入口、拖动 / 滑杆 / 保存 / 取消 / 恢复默认，以及多素材真实页面对比验收。写入基础已就绪（`setActiveSuiteChatStage`）。

2026-09-24（第一轮）：完成聊天舞台、素材几何、偏好设置和 `.zpet` 分享边界调查。本任务当时只记录问题事实、推荐架构和后续开发计划。

## 待裁决事项的落地决策

1. `chatStage` 字段名与参考系：按建议采用 `{ schemaVersion: 1, scaleMultiplier, offsetX, offsetY }`；offset 参考系 = 舞台 availableRect（fit 后可用矩形）的宽高比例。
2. 稳定参考几何：采用挂载时 idle 素材几何（一次解析，动作切换不重算）；union bounds 如未来需要再评估。
3. 调整入口：聊天态本体右键菜单「调整聊天舞台」，无常驻工具按钮。
4. 极端放大：允许突破自动 fit 的 `maxScale`（1.6），但舞台可用矩形为硬约束（containVisualScale 上限）；缩小受 `minProfileScale = 0.36` 兜底，低于 contain 时仍尊重 contain。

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

### Phase 0：契约与数据模型（已完成 2026-09-24）

- 确认 `chatStage` 字段命名、归一化参考系、倍率和偏移范围。
- 在 `PetSuite` / `PetPortableSuite` 建立类型、默认值和 sanitize。
- 明确旧包兼容策略和错误处理。

实现：`src/state/pet-chat-stage-profile.ts`、`src/state/pet-preferences-types.ts`、`src/state/pet-preferences-suite-library.ts`、`src/state/pet-preferences-service-state.ts`、`src/state/pet-preferences-service.ts`（`setActiveSuiteChatStage`）。

### Phase 1：几何基线（已完成 2026-09-24）

- 把已存在的 geometry resolver / metadata 接入聊天舞台。
- 为参考几何选择稳定策略，避免动作切换导致舞台跳动。
- 增加真实素材 visual bounds、fallback 和 pending 的 fit 测试。

实现：`src/chat/pet-chat-companion-stage.ts`（`upgradeStageVisualGeometry` + fit controller `applyVisualGeometry`）、`src/bootstrap/chat-view.ts`（注入 `installedAssetRegistry`）、`src/pet-app/visual-geometry.ts`（export metadata 解析）。参考几何采用挂载时 idle 素材几何。

### Phase 2：运行时变换（已完成 2026-09-24）

- 在 fit controller 或共享 viewport 变换层应用 `scaleMultiplier` 与 normalized offset。
- 重新计算最终 visual rect、floor、mode、overflow 和 diagnostics。
- 保持 runtime motion、flip、hit-test 和聊天触摸事件不回归。

实现：`src/runtime/pet-stage-viewport.ts`（`resolvePetStageViewportProfileLayout`）、`src/chat/pet-chat-companion-stage.ts`。既有 CSS 管道把最终变换应用在 `.pet-central-stage` 层，motion / flip / hit-test 未改动。

### Phase 3：分享包闭环（已完成 2026-09-24）

- 更新 portable suite、manifest、导出、导入和 schema round-trip。
- 验证旧包 identity 默认、新包配置保留、非法配置安全回退。
- 确认 `chatStage` 不携带任何本机窗口状态或敏感信息。

实现：`src/suite/pet-suite-package-manifest.ts`、`src/suite/pet-suite-package-export.ts`、`src/suite/pet-suite-package-import.ts`。

### Phase 4：调整 UI 与视觉验收（已完成 2026-09-25）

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
- 第一轮定向验证：`npx vitest run src/chat/pet-chat-companion-stage.test.ts src/runtime/pet-stage-viewport.test.ts src/styles-chat.test.ts`，3 个文件、22 项测试通过。

## 实现证据（Phase 0-3，2026-09-24）

- 新测试：`src/state/pet-chat-stage-profile.test.ts`（契约 sanitize/clamp/拒绝）；`src/runtime/pet-stage-viewport.test.ts` 追加 `resolvePetStageViewportProfileLayout` 组（identity 等价、multiplier、contain 硬约束、offset 平移与 clamp、minScale 下穿、可见性下限、unfit 不救）；`src/chat/pet-chat-companion-stage.test.ts` 追加真实 bounds 基线、profile fit、floor 跟随、compact 下穿、极端 clamp 与 mount 级 suite profile 应用；`src/state/pet-preferences.test.ts` 追加 suite 持久化与 export/import round-trip；`src/suite/pet-suite-package-manifest.test.ts` / `export` / `import` 追加 manifest 保留、clamp、结构错误回退与 archive round-trip；`src/state/pet-preferences-service.test.ts` 追加 `setActiveSuiteChatStage` 设置/复制/清除与套组隔离。
- 全量验证：`npm test` 259 文件 / 2836 项通过；`npm run build`（tsc + vite build）通过；`npm run docs:check`、`npm run check:submodules` 通过。

## 待裁决事项

1. ~~`chatStage` 的最终字段名及 normalized offset 参考系~~（已决策，见上）。
2. ~~稳定参考几何采用 idle / working，还是主要动作素材的 union bounds~~（已决策：idle 挂载基线）。
3. 调整入口仅放聊天态右键菜单；编辑面板浮于窗口右下角，不新增常驻舞台按钮。
4. ~~是否允许 profile 在极端情况下把主体放大到自动 fit 上限之外~~（已决策：允许超 maxScale，舞台可用范围为硬约束）。

Phase 0–4 代码已完成；最终真实页面验收和收尾证据见当前交接摘要。

## 基础建设复核与补齐（2026-09-25）

- 保留原方案：`chatStage` 是 suite-owned、portable 的归一化展示配置；不复用桌面 `petScale`。已有 sanitize、克隆与 `.zpet` archive round-trip 测试继续通过。
- 生产写入缺口：旧 `PetPreferencesService.setActiveSuiteChatStage()` 不等于实际运行的 repository operations 已可写。新增异步 `PetPreferencesOperations.setActiveSuiteChatStage(profile, suiteId)`，聊天 bootstrap 注入它；目标 suite 固定，提交失败不退出编辑。
- 套组生命周期：原 mount key 只有 handoff ID，切套组可能继续保留旧素材和 runtime。补 activeSuiteId；profile 预览则原位更新，避免动作重启。关闭时释放 runtime、observer 和监听。
- 图片参考系：resolver 的 bounds 属于原始图片，不能直接乘 320×440 frame。补 `object-fit: contain` 的宽高比/留白映射，方形、横向画布有回归测试。geometry 解析失败保留原 fallback。
- CSS 边界：移除 rail frame 的 max-width/max-height 二次压缩；floor 改跟最终 visual width，窄窗口仍保持中心对齐。窄窗口舞台与操作区并排、舞台内部可缩到 0，消除父级裁切；编辑面板在 shell 独立承载。
- 测试：新增 `pet-chat-stage-adjustment.test.ts`，通过真实 app + repository fake 验证预览不持久化、取消/恢复默认、拖动、键盘、失败重试和切套组延迟响应；operations 测试覆盖 reload、suite 隔离、删除目标冲突和 `petScale` 不变。

## 长期结论回填

- `docs/design/chat-window-ui-design.md`：调整交互、视觉承载与窄窗口规则。
- `docs/design/context-menu-ui-design.md`：聊天态菜单入口。
- `docs/product/AI桌宠聊天产品说明.md`：套组级展示调整能力及分享边界。
- `docs/architecture/assets/pet-asset-geometry-boundary.done.md`：图片 bounds 到 frame 的转换与 CSS 边界。
- `docs/architecture/state/pet-suite-profile-boundary.done.md`：预览、异步提交与套组隔离。
