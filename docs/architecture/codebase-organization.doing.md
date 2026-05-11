# Codebase Organization

> 状态：doing
> 维护人：qzq
> 最后更新：2026-05-11
> 更新触发：`src/` 或 `src-tauri/src/` 的目录重组、入口装配层拆分、巨型模块下沉、测试组织变化、代码地图失效

## 目标

这份文档回答的是：当项目继续增长时，代码该如何按职责重新分组，才能继续贴合现有架构边界，而不是让边界只停留在文档里。

当前仓库不是“要重做架构”，而是进入了“应把已经清晰的边界搬进目录结构”的阶段。

## 当前压力点

当前实现已经有清楚的领域边界，但物理文件仍然偏平铺，主要压力集中在这些地方：

- `src/pet-console-app.ts` 仍然承担控制台交互装配和跨面板状态串联；控制台拆分已经把套组 / 图库 / 导航 / 指标 / 预览类 render helper、套组导入 / 导出 / 切换 / 删除交互、图库预览 / 上传 / 删除 / 菜单交互、节奏参数与分割线交互、动作编辑 picker / 创建动作组 / 动作组卡片 render helper、picker 与列表子树交互 / once preview 生命周期、动作编辑 assets 页状态机与偏好写回、创建动作组表单与 image picker 支线、默认套组包导入导出适配、AI 设置面板渲染与交互 helper、桌宠属性 persona helper 与 traits 面板交互下沉到 `src/console/`
- `src/pet-preferences.ts` 已开始拆出偏好设置类型 / 常量和 in-memory service 状态 helper，但仍承担 sanitize、migration、suite library、gallery 和 portable package codec 等职责
- `src/main.ts` 第一轮已收口为视图路由入口，不再直接承接各业务分支，但后续仍可继续压薄
- `src-tauri/src/lib.rs` 同时承接窗口状态、app data asset、suite package、gallery reimport、AI credential 和 connection test 命令
- 对应测试也跟着长成巨型文件，尤其是控制台、应用装配和偏好设置相关测试

这不是功能错误，但它会让下一轮维护更依赖“记住文件里有哪些块”，而不是依赖目录本身。

## 推荐目录方向

前端侧建议逐步收敛成按职责分组，而不是继续让所有 `pet-*` 文件平铺在 `src/` 根目录：

```text
src/
  bootstrap/
  runtime/
  state/
  assets/
  console/
  chat/
  gallery/
  shell/
  playground/
  ai/
```

这个目标不是立刻改成全新框架，而是先让入口、领域核心和 surface 代码分开站稳。

## 推荐拆分顺序

### 1. 先拆装配层

优先把 `src/main.ts` 和各 view bootstrap 的职责压薄。

建议方向：

- `src/main.ts` 只保留 view router
- 共享的 bootstrap timeout / default pet context 已收进 `src/bootstrap/`
- `view=console`、`view=chat`、`view=gallery-preview`、默认主窗口各自有明确的 bootstrap 入口

这样可以先把“启动规则”和“业务实现”分开，后续迁移不会影响入口语义。

### 2. 再拆控制台表面

`src/pet-console-app.ts` 是当前最明显的重心文件，应该优先拆成多个控制台子模块。

建议按 surface 逻辑拆，而不是按纯技术层拆：

- suite / gallery / rhythm / divider panel（面板 HTML / view model 已落到 `src/console/panels.ts`，图库预览 / 上传 / 删除 / 菜单事件绑定已落到 `src/console/gallery-panel.ts`，节奏参数与分割线事件绑定已分别落到 `src/console/parameters-panel.ts` 和 `src/console/divider-panel.ts`）
- action editor panel（picker、动作组卡片渲染 helper、picker 子树交互、动作组列表筛选分页菜单与 once preview 生命周期已落到 `src/console/action-editor.ts`；assets 页状态机、卡片设置保存和图库 catalog 适配已落到 `src/console/action-editor-panel.ts`；创建动作组表单、create-group picker 支线与创建动作组提交已落到 `src/console/action-editor-create-group-panel.ts`）
- AI settings panel（面板渲染已落到 `src/console/ai-settings.ts`，provider / 模型草稿、配置保存 / 激活 / 删除与连接测试交互已落到 `src/console/ai-settings-panel.ts`）
- persona panel（draft / persona 转换与面板渲染已落到 `src/console/persona.ts`，traits 控件读写、AI persona 写回与面板摘要同步已落到 `src/console/traits-panel.ts`）
- import / export / package actions（默认 `.zpet` 导入导出适配与下载 helper 已落到 `src/console/suite-package-actions.ts`，套组面板导入 / 导出 / 切换 / 删除事件绑定已落到 `src/console/suite-panel.ts`）
- console nav / sidebar / metrics（第一片已落到 `src/console/panels.ts`，共享渲染辅助在 `src/console/rendering.ts`）

这一步的目标不是改行为，而是把 render helper、view model、事件处理和局部业务 UI 分开。

### 3. 收敛偏好设置边界

`src/pet-preferences.ts` 仍然可以保留为 canonical codec 入口，但内部职责应逐步拆开。第三轮已经先把 schema / type 定义、共享常量和 preferences service 的 active suite 状态 helper 下沉：

- schema / type 定义（已落到 `src/pet-preferences-types.ts`，由 `src/pet-preferences.ts` re-export）
- default value
- sanitize / migration
- suite library
- gallery space
- portable suite package
- storage helpers
- in-memory service 状态 helper（已落到 `src/pet-preferences-service-state.ts`）

长期上，`pet-preferences.ts` 应更像一个聚合入口，而不是总账本。

### 4. 再拆 Rust 命令层

`src-tauri/src/lib.rs` 也需要按 command domain 分文件。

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
- `src/bootstrap/default-pet-context.ts`
- `src/bootstrap/main-pet-view.ts`
- `src/bootstrap/console-view.ts`
- `src/bootstrap/chat-view.ts`
- `src/bootstrap/gallery-preview-view.ts`
- `src/bootstrap/playground-view.ts`
- `src/pet-app.ts`
- `src/pet-console-app.ts`
- `src/console/action-editor.ts`
- `src/console/action-editor-panel.ts`
- `src/console/action-editor-create-group-panel.ts`
- `src/console/ai-settings.ts`
- `src/console/ai-settings-panel.ts`
- `src/console/divider-panel.ts`
- `src/console/gallery-panel.ts`
- `src/console/panels.ts`
- `src/console/parameters-panel.ts`
- `src/console/persona.ts`
- `src/console/rendering.ts`
- `src/console/suite-panel.ts`
- `src/console/suite-package-actions.ts`
- `src/console/traits-panel.ts`
- `src/pet-preferences.ts`
- `src/pet-preferences-types.ts`
- `src/pet-preferences-service.ts`
- `src/pet-preferences-service-state.ts`
- `src-tauri/src/lib.rs`

相关测试也会跟着这些边界一起移动，尤其是：

- `src/pet-app.test.ts`
- `src/pet-console-app.test.ts`
- `src/pet-preferences.test.ts`
- `src/pet-preferences-service.test.ts`

## 维护判断

当后续开始真正搬文件时，判断标准很简单：

- 新文件应该按职责命名，而不是按“这坨东西以前放哪”
- 组合根应继续变薄
- 领域规则应继续往 runtime / state / AI / shell 的既定边界里归位
- 旧路径可以保留一段时间作为 re-export 层，但不应长期继续承载所有实现
