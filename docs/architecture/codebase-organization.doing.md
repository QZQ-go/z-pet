# Codebase Organization

> 状态：doing
> 维护人：qzq
> 最后更新：2026-05-12
> 更新触发：`src/` 或 `src-tauri/src/` 的目录重组、入口装配层拆分、巨型模块下沉、测试组织变化、代码地图失效

## 目标

这份文档回答的是：当项目继续增长时，代码该如何按职责重新分组，才能继续贴合现有架构边界，而不是让边界只停留在文档里。

当前仓库不是“要重做架构”，而是进入了“应把已经清晰的边界搬进目录结构”的阶段。

## 当前压力点

当前实现已经有清楚的领域边界，但物理文件仍然偏平铺，主要压力集中在这些地方：

- `src/pet-app.ts` 仍然是主桌宠窗口的组合根；近期已把 preferences storage fallback、Windows Tauri runtime 判断、runtime projection / duration overrides、runtime preference sync、preferences snapshot 应用、preferences -> appearance snapshot adapter、chat action bridge、主窗口 control surface controller / 装配接线、主窗口 layout contract、resize anchor / subject frame anchor / 窗口可见性 / fallback 首显位置 helper，以及 mount 后 DOM 元素收集与验证、窗口/外部事件接线、窗口布局同步 / 首显 reveal coordinator、visual geometry / frame 接线、runtime 创建接线、首屏 render helper、首屏 stage view model、首屏初始装配状态派生、app scale style 接线和 preferences -> runtime projection adapter 下沉到 `src/pet-app/`，并把 runtime projection 纯函数测试拆到 `src/pet-app/runtime-projection.test.ts`，主窗口 control surface 单测拆到 `src/pet-app/control-surface.test.ts`，layout contract 单测拆到 `src/pet-app/layout.test.ts`，主桌宠测试夹具拆到 `src/pet-app/test-helpers.ts`，右键菜单 / 控制台入口 / 聊天入口等 control surface 集成用例拆到 `src/pet-app/control-surface.integration.test.ts`，窗口首显 / 位置恢复 / resize 生命周期集成用例拆到 `src/pet-app/window-layout.integration.test.ts`，外部 preferences reload / runtime projection 同步集成用例拆到 `src/pet-app/runtime-sync.integration.test.ts`。根文件继续保留 `mountPetApp` 与对外兼容导出，`src/pet-control-surface.ts` 与 `src/pet-layout.ts` 仅作为旧路径兼容 re-export。后续若继续拆，应优先切更细的首屏偏好派生 helper 或剩余装配状态对象，而不是改行为
- `src/console/app.ts` 仍然承担控制台顶层状态串联；控制台拆分已经把套组 / 图库 / 导航 / 指标 / 预览类 render helper、控制台整体 markup 组装、markup 入参 render model、section interaction context / 长参数装配、section 导航接线、active section 面板交互分发与清理生命周期、控制台 active section / 菜单 / busy 状态 controller、套组导入 / 导出 / 切换 / 删除交互、图库预览 / 上传 / 删除 / 菜单交互、节奏参数与分割线面板渲染及交互、动作编辑 picker / 创建动作组 / 动作组卡片 render helper、picker 与列表子树交互 / once preview 生命周期、动作编辑 assets 页状态机与偏好写回、创建动作组表单与 image picker 支线、默认套组包导入导出适配、AI 设置面板渲染与交互 helper、AI settings wiring、AI settings 派生状态 controller、console preferences projection、preferences 派生状态 controller、桌宠属性 persona helper 与 traits 面板交互、metrics 同步、toast controller 和 preferences storage fallback 下沉到 `src/console/`。`src/pet-console-app.ts` 只保留兼容 re-export
- `src/state/pet-preferences.ts` 已继续压薄为 preferences load / save 和 public re-export 聚合入口；偏好设置类型 / 常量、sanitize helper、migration assembly、default preferences、suite library / portable package helper、active suite package import / export façade、projection helper、storage candidate helper 和 in-memory service 状态 helper 已经下沉到 `src/state/pet-preferences-*`
- `src/main.ts` 第一轮已收口为视图路由入口，不再直接承接各业务分支，但后续仍可继续压薄
- `src-tauri/src/lib.rs` 现在主要是 Tauri builder 与命令注册入口；窗口状态、app data asset、suite package、gallery reimport、AI credential 和 connection test 已经分别下沉到 `src-tauri/src/commands/*`
- 对应测试也跟着按 surface 边界拆分；原 `src/pet-console-app.test.ts` 已拆空并删除，AI 动作意图 dispatcher 及测试已收进 `src/ai/`，suite panel、suite package download、gallery grid / menu / upload / preview / suite-scoped library、parameters / divider、AI settings、action editor picker 子页面、action editor 创建动作组 / 删除支线、action editor 卡片主体、duration / template 持久化、runtime preview 生命周期、persona / traits 面板和控制台应用装配用例已分别落到 `src/console/*`

这不是功能错误，但它会让下一轮维护更依赖“记住文件里有哪些块”，而不是依赖目录本身。

## 推荐目录方向

前端侧建议逐步收敛成按职责分组，而不是继续让所有 `pet-*` 文件平铺在 `src/` 根目录。

当前 `src/assets/` 已经是 Vite 静态图片资源目录，里面主要放 WebP / SVG 等打包素材；因此代码目录不建议继续命名为 `assets/`，避免“静态资源文件”和“素材 / asset 领域逻辑”混住。代码侧长期更适合使用 `asset-store/` 承接 registry、installed asset、app data asset store、geometry 与 image manager 等边界。

```text
src/
  main.ts
  styles.css
  assets/
  bootstrap/
  pet-app/
  console/
  ai/
  runtime/
  state/
  asset-store/
  suite/
  chat/
  gallery/
  shell/
  playground/
```

这个目标不是立刻改成全新框架，而是先让入口、领域核心和 surface 代码分开站稳。`src/main.ts` 作为唯一前端入口可以继续留在根目录；`src/styles.css` 当前仍是全局样式事实来源，也可以先留在根目录，等样式边界继续拆分后再单独收口。

各目录的长期职责建议如下：

- `bootstrap/`：view 路由后的启动装配，继续承接主桌宠、控制台、聊天、图库预览和 playground 的 bootstrap 入口
- `pet-app/`：主桌宠窗口装配层的局部 helper，包括 preferences storage fallback、运行环境判断、runtime projection、runtime preference sync、preferences snapshot 应用、chat action bridge、主窗口 control surface controller、窗口 layout contract、窗口布局锚点、首显位置计算、control surface 装配、窗口布局同步、visual geometry / frame 接线、mount 后 DOM 元素收集与窗口接线；`src/pet-app.ts` 保留 mount 根和对外兼容导出
- `console/`：独立控制台 surface 的面板渲染、局部 view model、事件绑定和 authoring helper
- `ai/`：AI Gateway、provider registry、AI SDK adapter、凭据边界、provider 设置与连接诊断、AI 动作意图 dispatcher
- `runtime/`：桌宠行为、调度、编排、motion contract / lifecycle、runtime renderer、stage、mode state 与反馈语义
- `state/`：preferences codec、preferences service、应用状态 / 套组状态、共享默认值、sanitize / migration 和 suite-scoped persona 投影
- `asset-store/`：系统素材 registry、appearance / slot binding 基础类型、installed user asset index、app data asset store、Tauri asset store driver、素材几何、image manager 与 visual frame
- `suite/`：`.zpet` package manifest / bundle / archive / import / export / open / save、suite asset resolver、动作编辑 canonical model 与默认套组导入适配
- `shell/`：Tauri / browser 窗口 helper，包括主窗口、控制台窗口、聊天窗口与图库预览窗口的创建、聚焦、URL 和 fallback
- `chat/`：聊天窗口 UI、聊天 bootstrap、history store、AI responder adapter 与 chat action bridge
- `gallery/`：图库预览窗口 UI、本机图库导入封装、图库 usage / membership 投影
- `playground/`：浏览器隔离 playground shell、demo registry 与 demo model

## 推荐拆分顺序

### 1. 先搬低风险 surface 与 shell 族群

第一批已优先搬边界清楚、行为耦合较少的 surface 和窗口 helper：

- `shell/`：`pet-window.ts`、`pet-console-window.ts`、`pet-chat-window.ts`、`pet-gallery-preview-window.ts`
- `chat/`：`pet-chat-app.ts`、`pet-chat-bootstrap.ts`、`pet-chat-history-store.ts`、`pet-chat-ai-responder.ts`、`pet-chat-action-events.ts`、`pet-chat-action-runtime-adapter.ts`
- `gallery/`：`pet-gallery-preview-app.ts`、`pet-gallery-import.ts`、`pet-gallery-usage.ts`
- `playground/`：`pet-playground-app.ts`、`pet-playground-registry.ts`、`pet-playground-*-demo.ts`、`pet-playground-action-review-model.ts`、`pet-design-drafts-app.ts`

这一步主要是移动文件和更新 import 路径，不应顺手改变行为。测试继续与源码共置，迁移后应使用对应单测和 `npm run build` 验证路径与类型仍然正确。当前第一批路径迁移已经落地，后续应继续沿用这些目录作为 surface / shell 代码的归位锚点。

### 2. 继续压薄装配层

优先把 `src/main.ts` 和各 view bootstrap 的职责压薄。

建议方向：

- `src/main.ts` 只保留 view router
- 共享的 bootstrap timeout / default pet context 已收进 `src/bootstrap/`
- `view=console`、`view=chat`、`view=gallery-preview`、默认主窗口各自有明确的 bootstrap 入口；控制台默认启动装配已落到 `src/bootstrap/console-app.ts`，`src/pet-console-bootstrap.ts` 只保留兼容 re-export

这样可以先把“启动规则”和“业务实现”分开，后续迁移不会影响入口语义。

### 2.5. 继续压薄主桌宠组合根

`src/pet-app.ts` 仍然是主桌宠窗口的 mount 根，但已经开始把纯 helper 下沉到 `src/pet-app/`：

- preferences storage fallback（已落到 `src/pet-app/preferences-storage.ts`）
- Windows Tauri runtime 判断（已落到 `src/pet-app/runtime-environment.ts`）
- runtime projection、rest / click feedback duration overrides 和 rest config 比较（已落到 `src/pet-app/runtime-projection.ts`，纯 projection 测试已落到 `src/pet-app/runtime-projection.test.ts`，并由 `src/pet-app.ts` 继续 re-export `createPetRuntimeProjection`）
- preferences -> runtime projection adapter（已落到 `src/pet-app/runtime-projection.ts`）
- preferences -> appearance snapshot adapter（已落到 `src/pet-app/appearance-snapshot.ts`）
- 首屏初始装配状态派生（已落到 `src/pet-app/initial-mount-state.ts`）
- runtime 创建接线、runtime 对 control surface / hit tester 的延迟读取桥接（已落到 `src/pet-app/runtime.ts`）
- runtime preference sync（已落到 `src/pet-app/runtime-preferences.ts`）
- preferences snapshot 应用、active appearance / runtime projection / rest config / hit tester 状态 controller（已落到 `src/pet-app/preferences-snapshot.ts`）
- 首屏 stage view model（已落到 `src/pet-app/initial-view-model.ts`）与 `renderPetStage` 初始 markup 组装（已落到 `src/pet-app/initial-rendering.ts`）
- app scale style 接线（已落到 `src/pet-app/scale-style.ts`）
- 主窗口 layout contract 与窗口尺寸 / scale 推导（已落到 `src/pet-app/layout.ts`，根目录 `src/pet-layout.ts` 仅保留兼容 re-export）
- chat action bridge（已落到 `src/pet-app/chat-action-bridge.ts`）
- resize anchor、subject frame anchor、窗口可见性与 fallback 首显位置 helper（已落到 `src/pet-app/window-layout.ts`）
- mount 后 DOM 元素收集、类型化与必需元素验证（已落到 `src/pet-app/mounted-elements.ts`）
- 窗口与外部事件接线（已落到 `src/pet-app/window-listeners.ts`）
- 主窗口 control surface controller 与装配接线（已落到 `src/pet-app/control-surface.ts`，根目录 `src/pet-control-surface.ts` 仅保留兼容 re-export）
- 窗口布局同步、初次 reveal、legacy / shell 位置迁移与 resize anchor 策略 coordinator（已落到 `src/pet-app/window-layout-sync.ts`）
- visual geometry / frame 接线、installed asset metadata 读取与 computed geometry 持久化桥接（已落到 `src/pet-app/visual-geometry.ts`）
- 主桌宠测试夹具（已落到 `src/pet-app/test-helpers.ts`）、主窗口 control surface 单测（已落到 `src/pet-app/control-surface.test.ts`）、layout contract 单测（已落到 `src/pet-app/layout.test.ts`）、control surface 集成测试（已落到 `src/pet-app/control-surface.integration.test.ts`）、window layout / resize 集成测试（已落到 `src/pet-app/window-layout.integration.test.ts`）与 runtime sync 集成测试（已落到 `src/pet-app/runtime-sync.integration.test.ts`）
- 主桌宠应用装配集成测试已从根目录 `src/pet-app.test.ts` 迁到 `src/pet-app/app.integration.test.ts`，visual geometry 集成测试已从 `src/pet-app-visual-geometry.test.ts` 迁到 `src/pet-app/visual-geometry.integration.test.ts`

后续更适合继续拆更细的首屏偏好派生 helper、剩余装配状态对象或主桌宠测试位置等边界。这里仍应保持行为不变，避免把“装配层变薄”和“交互语义重写”混成同一轮。

### 3. 继续拆控制台表面

`src/console/app.ts` 是当前控制台表面的顶层装配文件，应该继续把局部职责拆成多个控制台子模块。`src/pet-console-app.ts` 已经退化为兼容 re-export。

建议按 surface 逻辑拆，而不是按纯技术层拆：

- suite / gallery / rhythm / divider panel（套组 / 图库面板 HTML 与 view model 已落到 `src/console/panels.ts`，图库预览 / 上传 / 删除 / 菜单事件绑定已落到 `src/console/gallery-panel.ts`，节奏参数与分割线面板渲染及事件绑定已分别落到 `src/console/parameters-panel.ts` 和 `src/console/divider-panel.ts`）
- action editor panel（picker、动作组卡片渲染 helper、picker 子树交互、动作组列表筛选分页菜单与 once preview 生命周期已落到 `src/console/action-editor.ts`；assets 页状态机、卡片设置保存和图库 catalog 适配已落到 `src/console/action-editor-panel.ts`；创建动作组表单、create-group picker 支线与创建动作组提交已落到 `src/console/action-editor-create-group-panel.ts`）
- AI settings panel（面板渲染已落到 `src/console/ai-settings.ts`，provider / 模型草稿、配置保存 / 激活 / 删除与连接测试交互已落到 `src/console/ai-settings-panel.ts`，AI settings wiring 已落到 `src/console/ai-settings-wiring.ts`）
- AI settings state（当前 settings、表单草稿、连接诊断与测试中标记已落到 `src/console/ai-settings-state.ts`）
- persona panel（draft / persona 转换与面板渲染已落到 `src/console/persona.ts`，console preferences projection 已落到 `src/console/preferences-projection.ts`，traits 控件读写、AI persona 写回与面板摘要同步已落到 `src/console/traits-panel.ts`）
- preferences state（preferences snapshot、appearanceConfig / traitsDraft 派生和本地 preference 写入门禁已落到 `src/console/preferences-state.ts`）
- import / export / package actions（默认 `.zpet` 导入导出适配与下载 helper 已落到 `src/console/suite-package-actions.ts`，套组面板导入 / 导出 / 切换 / 删除事件绑定已落到 `src/console/suite-panel.ts`）
- console nav / sidebar / metrics（第一片已落到 `src/console/panels.ts`，共享渲染辅助在 `src/console/rendering.ts`，控制台整体 markup 组装已落到 `src/console/app-rendering.ts`，preferences / AI / surface / action editor 状态到 markup 入参的投影已落到 `src/console/app-render-model.ts`，active section interaction context 装配已落到 `src/console/app-section-interaction-context.ts`，section 导航接线已落到 `src/console/navigation.ts`，active section / 菜单 / 导入导出 busy 状态已落到 `src/console/surface-state.ts`，active section 面板交互分发与清理生命周期已落到 `src/console/app-section-interactions.ts`，metrics 同步已落到 `src/console/metrics.ts`）
- console toast / storage fallback（控制台 toast controller 已落到 `src/console/pet-console-toast.ts`，preferences storage fallback 已落到 `src/console/preferences-storage.ts`）

测试也应跟随 surface 边界共置：suite panel、suite package download、gallery grid / menu / upload / preview、parameters / divider、AI settings、action editor picker 子页面、action editor 创建动作组 / 删除支线、persona / traits 面板、toast controller 和控制台应用装配用例已拆到 `src/console/suite-panel.test.ts`、`src/console/suite-package-actions.test.ts`、`src/console/gallery-panel.test.ts`、`src/console/parameters-panel.test.ts`、`src/console/divider-panel.test.ts`、`src/console/ai-settings-panel.test.ts`、`src/console/ai-settings-wiring.test.ts`、`src/console/action-editor-panel.test.ts`、`src/console/action-editor-create-group-panel.test.ts`、`src/console/traits-panel.test.ts`、`src/console/pet-console-toast.test.ts` 和 `src/console/app.test.ts`，共享测试 helper 暂落在 `src/console/test-helpers.ts`。控制台 preferences / AI / surface state controller 测试已落到 `src/console/preferences-state.test.ts`、`src/console/ai-settings-state.test.ts` 和 `src/console/surface-state.test.ts`，markup 入参投影测试已落到 `src/console/app-render-model.test.ts`，section interaction context 装配测试已落到 `src/console/app-section-interaction-context.test.ts`。控制台 action editor 卡片主体、duration / template 持久化和 runtime preview 生命周期测试已继续拆到 `src/console/action-editor-card.test.ts`、`src/console/action-editor-duration-template.test.ts` 和 `src/console/action-editor-preview.test.ts`，原 `src/pet-console-app.test.ts` 已删除。

这一步的目标不是改行为，而是把 render helper、view model、事件处理和局部业务 UI 分开。

### 4. 搬运行时核心

运行时相关文件已整体收进 `src/runtime/`：

- `pet-runtime.ts`
- `pet-runtime-renderer.ts`
- `pet-runtime-contract.ts`
- `pet-scheduler.ts`
- `pet-orchestrator.ts`
- `pet-motion-contract.ts`
- `pet-motion-lifecycle.ts`
- `pet-applied-actions.ts`
- `pet-state.ts`
- `pet-stage.ts`
- `pet-feedback-target.ts`
- `pet-hit-test.ts`
- 与运行时行为强相关的对应测试

这一步可能会暴露 runtime 对 preferences helper 的少量依赖，例如 scale / divider clamp 和默认节奏常量。迁移时可以先保留依赖路径，不需要为了搬目录而同步重写边界；真正的职责下沉应在后续小步完成。

当前这一步只完成物理路径迁移和 import 路径修正，未同步重写 runtime 与 preferences、素材解析或控制面之间的职责边界。

### 5. 收敛偏好设置边界

`src/state/pet-preferences.ts` 仍然可以保留为 canonical codec 入口，但内部职责应逐步拆开。近期已经先把 schema / type 定义、共享常量、preferences service 的 active suite 状态 helper、preferences sanitizer helper、migration assembly、default preferences、suite library / portable package helper、active suite package import / export façade、active suite / local app state projection helper，以及 storage candidate helper 下沉：

- schema / type 定义（已落到 `src/state/pet-preferences-types.ts`，由 `src/state/pet-preferences.ts` re-export）
- default value（已落到 `src/state/pet-preferences-defaults.ts`）
- sanitize helper（已落到 `src/state/pet-preferences-sanitizers.ts`，由 `src/state/pet-preferences.ts` re-export）
- migration（已落到 `src/state/pet-preferences-migration.ts`，由 `src/state/pet-preferences.ts` re-export）
- suite library / portable package helper（已落到 `src/state/pet-preferences-suite-library.ts`）
- active suite package import / export façade（已落到 `src/state/pet-preferences-suite-package.ts`，由 `src/state/pet-preferences.ts` re-export）
- active suite / local app state projection helper（已落到 `src/state/pet-preferences-projection.ts`）
- suite-scoped gallery space / membership 仍由 suite library preferences helpers 与 projection / service 状态协作承接（主要落在 `src/state/pet-preferences-suite-library.ts`、`src/state/pet-preferences-projection.ts` 和 `src/state/pet-preferences-service-state.ts`）
- storage candidate helper（已落到 `src/state/pet-preferences-storage.ts`）
- in-memory service 状态 helper（已落到 `src/state/pet-preferences-service-state.ts`）

长期上，`pet-preferences.ts` 应更像一个聚合入口，而不是总账本。

`src/state/` 已经形成，并承接 preferences codec、preferences sanitizer helper、migration assembly、default preferences、suite library / portable package helper、active suite package import / export façade、preferences projection helper、preferences storage candidate helper、preferences service、service state helper、appearance preferences 与 control surface settings 残留桥接。`pet-ai-persona.ts` 作为 AI persona schema / sanitize 已收进 `src/ai/`，没有混入 state。后续 `pet-preferences.ts` 应继续保持聚合入口形态，不再重新承接大段实现。

### 6. 收敛 suite 与 asset-store 边界

`.zpet` 套组包和素材存储边界已经分别收进 `src/suite/` 与 `src/asset-store/`：

- `suite/` 承接 portable suite package manifest / bundle / archive / import / export / open / save、suite asset resolver、动作编辑 canonical model 与默认套组导入适配
- `asset-store/` 承接 appearance / slot binding 基础类型、asset registry、bundled asset catalog、installed asset store、app data asset store、Tauri app data asset store driver、asset geometry、app data asset geometry、image manager、visual frame 与底层 geometry helper；根目录 `src/pet-appearance.ts` 仅保留兼容 re-export

根目录仍保留少量跨边界契约测试，例如 `src/pet-layout-contract.test.ts` 目前覆盖 `styles.css` 与 runtime stage / layout contract 之间的组合约束；后续若继续迁移测试位置，应先确认它更适合归入 `src/pet-app/`、`src/runtime/` 还是样式契约测试层。

注意：`src/assets/` 仍然只作为静态资源目录存在，不把 TypeScript 领域代码搬进去。

### 7. 再拆 Rust 命令层

`src-tauri/src/lib.rs` 已按 command domain 拆成多个模块，`lib.rs` 现在主要负责 builder 组装和 handler 注册。

建议方向：

- `commands/window.rs`
- `commands/app_data_assets.rs`
- `commands/suite_package.rs`
- `commands/ai.rs`
- `commands/gallery_import.rs`
- `platform/macos.rs`

`lib.rs` 最后只做 builder 组装和 handler 注册。

## 非目标

这份计划不打算推动下面几件事：

- 不把仓库改成 monorepo
- 不把运行时、控制面或 AI 边界重写成另一套架构
- 不为了“目录好看”而先改行为
- 不把文档中的计划误写成已完成事实

## 当前落点

当前可以被当作迁移锚点的主要文件是：

- `src/main.ts`
- `src/bootstrap/bootstrap-timeout.ts`
- `src/bootstrap/console-app.ts`
- `src/bootstrap/default-pet-context.ts`
- `src/bootstrap/main-pet-view.ts`
- `src/bootstrap/console-view.ts`
- `src/bootstrap/chat-view.ts`
- `src/bootstrap/gallery-preview-view.ts`
- `src/bootstrap/playground-view.ts`
- `src/shell/pet-window.ts`
- `src/shell/pet-console-window.ts`
- `src/shell/pet-chat-window.ts`
- `src/shell/pet-gallery-preview-window.ts`
- `src/chat/pet-chat-app.ts`
- `src/chat/pet-chat-bootstrap.ts`
- `src/chat/pet-chat-history-store.ts`
- `src/chat/pet-chat-ai-responder.ts`
- `src/chat/pet-chat-action-events.ts`
- `src/chat/pet-chat-action-runtime-adapter.ts`
- `src/ai/pet-ai-persona.ts`
- `src/ai/pet-action-dispatcher.ts`
- `src/gallery/pet-gallery-preview-app.ts`
- `src/gallery/pet-gallery-import.ts`
- `src/gallery/pet-gallery-usage.ts`
- `src/playground/pet-playground-app.ts`
- `src/playground/pet-playground-registry.ts`
- `src/playground/pet-playground-action-review-model.ts`
- `src/playground/pet-design-drafts-app.ts`
- `src/runtime/pet-runtime.ts`
- `src/runtime/pet-runtime-renderer.ts`
- `src/runtime/pet-runtime-contract.ts`
- `src/runtime/pet-scheduler.ts`
- `src/runtime/pet-orchestrator.ts`
- `src/runtime/pet-motion-contract.ts`
- `src/runtime/pet-motion-lifecycle.ts`
- `src/runtime/pet-applied-actions.ts`
- `src/runtime/pet-state.ts`
- `src/runtime/pet-stage.ts`
- `src/runtime/pet-feedback-target.ts`
- `src/runtime/pet-hit-test.ts`
- `src/pet-app.ts`
- `src/pet-app/appearance-snapshot.ts`
- `src/pet-app/appearance-snapshot.test.ts`
- `src/pet-app/chat-action-bridge.ts`
- `src/pet-app/control-surface.ts`
- `src/pet-app/control-surface.test.ts`
- `src/pet-app/layout.ts`
- `src/pet-app/layout.test.ts`
- `src/pet-app/initial-rendering.ts`
- `src/pet-app/initial-mount-state.ts`
- `src/pet-app/initial-mount-state.test.ts`
- `src/pet-app/initial-view-model.ts`
- `src/pet-app/initial-view-model.test.ts`
- `src/pet-app/scale-style.ts`
- `src/pet-app/scale-style.test.ts`
- `src/pet-app/mounted-elements.ts`
- `src/pet-app/preferences-snapshot.ts`
- `src/pet-app/runtime.ts`
- `src/pet-app/runtime-preferences.ts`
- `src/pet-app/window-listeners.ts`
- `src/pet-app/preferences-storage.ts`
- `src/pet-app/runtime-environment.ts`
- `src/pet-app/runtime-projection.ts`
- `src/pet-app/runtime-projection.test.ts`
- `src/pet-app/control-surface.integration.test.ts`
- `src/pet-app/runtime-sync.integration.test.ts`
- `src/pet-app/test-helpers.ts`
- `src/pet-app/window-layout.ts`
- `src/pet-app/window-layout-sync.ts`
- `src/pet-app/visual-geometry.ts`
- `src/pet-app/window-layout.integration.test.ts`
- `src/pet-console-app.ts`
- `src/console/app.test.ts`
- `src/console/app.ts`
- `src/console/action-editor.ts`
- `src/console/app-render-model.ts`
- `src/console/app-render-model.test.ts`
- `src/console/app-rendering.ts`
- `src/console/app-section-interaction-context.ts`
- `src/console/app-section-interaction-context.test.ts`
- `src/console/app-section-interactions.ts`
- `src/console/app-section-interactions.test.ts`
- `src/console/navigation.ts`
- `src/console/navigation.test.ts`
- `src/console/action-editor-panel.ts`
- `src/console/action-editor-panel.test.ts`
- `src/console/action-editor-create-group-panel.ts`
- `src/console/action-editor-create-group-panel.test.ts`
- `src/console/ai-settings.ts`
- `src/console/ai-settings-panel.ts`
- `src/console/ai-settings-panel.test.ts`
- `src/console/ai-settings-state.ts`
- `src/console/ai-settings-state.test.ts`
- `src/console/ai-settings-wiring.ts`
- `src/console/ai-settings-wiring.test.ts`
- `src/console/divider-panel.ts`
- `src/console/gallery-panel.ts`
- `src/console/gallery-panel.test.ts`
- `src/console/panels.ts`
- `src/console/metrics.ts`
- `src/console/parameters-panel.ts`
- `src/console/preferences-storage.ts`
- `src/console/preferences-state.ts`
- `src/console/preferences-state.test.ts`
- `src/console/pet-console-toast.ts`
- `src/console/pet-console-toast.test.ts`
- `src/console/preferences-projection.ts`
- `src/console/preferences-projection.test.ts`
- `src/console/persona.ts`
- `src/console/rendering.ts`
- `src/console/suite-panel.ts`
- `src/console/suite-panel.test.ts`
- `src/console/suite-package-actions.ts`
- `src/console/suite-package-actions.test.ts`
- `src/console/surface-state.ts`
- `src/console/surface-state.test.ts`
- `src/console/test-helpers.ts`
- `src/console/traits-panel.test.ts`
- `src/console/traits-panel.ts`
- `src/state/pet-preferences.ts`
- `src/state/pet-preferences-defaults.ts`
- `src/state/pet-preferences-migration.ts`
- `src/state/pet-preferences-projection.ts`
- `src/state/pet-preferences-sanitizers.ts`
- `src/state/pet-preferences-storage.ts`
- `src/state/pet-preferences-suite-package.ts`
- `src/state/pet-preferences-suite-library.ts`
- `src/state/pet-preferences-types.ts`
- `src/state/pet-preferences-service.ts`
- `src/state/pet-preferences-service-state.ts`
- `src/state/pet-appearance-preferences.ts`
- `src/state/pet-control-surface-settings.ts`
- `src/asset-store/pet-appearance.ts`
- `src/asset-store/pet-appearance.test.ts`
- `src/asset-store/pet-bundled-assets.ts`
- `src/asset-store/pet-asset-registry.ts`
- `src/asset-store/pet-installed-asset-store.ts`
- `src/asset-store/pet-app-data-asset-store.ts`
- `src/asset-store/pet-tauri-app-data-asset-store.ts`
- `src/asset-store/pet-app-data-asset-geometry.ts`
- `src/asset-store/pet-asset-geometry.ts`
- `src/asset-store/pet-geometry.ts`
- `src/asset-store/pet-image-manager.ts`
- `src/asset-store/pet-visual-frame.ts`
- `src/suite/pet-action-editor-model.ts`
- `src/suite/pet-suite-asset-resolver.ts`
- `src/suite/pet-suite-package-manifest.ts`
- `src/suite/pet-suite-package-bundle.ts`
- `src/suite/pet-suite-package-archive.ts`
- `src/suite/pet-suite-package-import.ts`
- `src/suite/pet-suite-package-export.ts`
- `src/suite/pet-suite-package-open.ts`
- `src/suite/pet-suite-package-save.ts`
- `src/suite/pet-ganyu-suite-import.ts`
- `src/suite/pet-firefly-suite-import.ts`
- `src-tauri/src/lib.rs`
- `src-tauri/src/commands/window.rs`
- `src-tauri/src/commands/app_data_assets.rs`
- `src-tauri/src/commands/suite_package.rs`
- `src-tauri/src/commands/gallery_import.rs`
- `src-tauri/src/commands/ai.rs`
- `src-tauri/src/platform/macos.rs`

相关测试也会跟着这些边界一起移动，尤其是：

- `src/pet-app/app.integration.test.ts`
- `src/pet-app/appearance-snapshot.test.ts`
- `src/pet-app/visual-geometry.integration.test.ts`
- `src/pet-app/scale-style.test.ts`
- `src/pet-app/control-surface.test.ts`
- `src/pet-app/layout.test.ts`
- `src/pet-app/runtime-projection.test.ts`
- `src/pet-app/control-surface.integration.test.ts`
- `src/pet-app/runtime-sync.integration.test.ts`
- `src/pet-app/window-layout.integration.test.ts`
- `src/console/action-editor-card.test.ts`
- `src/console/action-editor-duration-template.test.ts`
- `src/console/action-editor-preview.test.ts`
- `src/console/app-render-model.test.ts`
- `src/console/app-section-interaction-context.test.ts`
- `src/console/app-section-interactions.test.ts`
- `src/console/gallery-panel.test.ts`
- `src/console/parameters-panel.test.ts`
- `src/console/divider-panel.test.ts`
- `src/console/ai-settings-panel.test.ts`
- `src/console/action-editor-panel.test.ts`
- `src/console/action-editor-create-group-panel.test.ts`
- `src/console/pet-console-toast.test.ts`
- `src/console/preferences-projection.test.ts`
- `src/console/suite-panel.test.ts`
- `src/console/suite-package-actions.test.ts`
- `src/playground/pet-design-drafts-app.test.ts`
- `src/state/pet-preferences.test.ts`
- `src/state/pet-preferences-service.test.ts`

## 维护判断

当后续开始真正搬文件时，判断标准很简单：

- 新文件应该按职责命名，而不是按“这坨东西以前放哪”
- 组合根应继续变薄
- 领域规则应继续往 runtime / state / AI / shell 的既定边界里归位
- 旧路径可以保留一段时间作为 re-export 层，但不应长期继续承载所有实现
