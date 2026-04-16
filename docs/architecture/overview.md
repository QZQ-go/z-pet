# z-pet 架构总览

> 状态：active
> 维护人：qzq
> 最后更新：2026-04-16
> 更新触发：入口链路、核心模块边界、主装配文件或 Tauri 壳层接缝变化

## 一句话概括

`z-pet` 是一个基于 Tauri 的桌面宠物应用：同一套前端代码提供主桌宠视图、独立控制台视图与图库预览视图，桌宠行为由前端运行时驱动，原生窗口能力由 Tauri 壳层提供。

## 当前整体结构

当前代码可以分成四层：

1. 入口装配层：决定当前启动主桌宠还是控制台
2. 桌宠运行时：决定桌宠当前行为、动作节奏和素材切换
3. 控制面：把用户操作或宿主操作翻译为命令
4. Tauri 壳层：提供窗口和原生命令能力

## 主链路

`index.html` -> `src/main.ts` -> 根据 `view` 参数选择：

- `src/pet-app.ts`：主桌宠窗口装配入口
- `src/pet-console-app.ts`：独立控制台窗口装配入口
- `src/pet-gallery-preview-app.ts`：独立图库预览入口

主桌宠窗口内部再把运行时、运行时渲染器、控制面、窗口控制器与视觉框架控制器组合起来。

## 核心模块

### Pet Runtime

负责“桌宠现在应该表现成什么样”。

当前主要代码位置：

- `src/pet-runtime.ts`
- `src/pet-runtime-renderer.ts`
- `src/pet-runtime-contract.ts`
- `src/pet-state.ts`
- `src/pet-appearance.ts`
- `src/pet-stage.ts`

### Control Surface

负责“外部怎么向桌宠发命令”。

当前主要代码位置：

- `src/pet-control-surface.ts`
- `src/pet-control-surface-settings.ts`
- `src/pet-console-app.ts`
- `src/pet-console-window.ts`
- `src/pet-preferences.ts`
- `src/pet-app.ts`

### Host Shell

负责“前端怎么获得桌面窗口能力”。

当前主要代码位置：

- `src/pet-window.ts`
- `src-tauri/src/lib.rs`
- `src-tauri/capabilities/default.json`

### AI Gateway

负责未来 AI 接入边界。当前尚未落地实现，但必须保持独立，避免 AI 逻辑直接混入运行时和窗口层。

## 关键依赖规则

- `src/main.ts` 只负责入口选择，不承担业务决策
- `Pet Runtime` 决定模式、动作、休息循环和素材切换
- `Control Surface` 只表达命令，不直接决定桌宠内部行为
- `Host Shell` 只暴露窗口与原生命令，不承载桌宠领域逻辑
- 未来 `AI Gateway` 只输出应用级意图，不直接改 DOM 或窗口

## 当前代码地图

### 入口与装配

- `src/main.ts`：按 `view` 切换主桌宠、控制台与图库预览
- `src/pet-app.ts`：主桌宠的组合根，负责创建并连接运行时、控制面、窗口控制、视觉框架控制器与素材更新流
- `src/pet-console-app.ts`：控制台界面，负责调节节奏参数和素材覆写
- `src/pet-gallery-preview-app.ts`：独立图库预览界面

### 运行时与渲染

- `src/pet-runtime.ts`：运行时核心，处理模式切换、休息循环、交互性同步与运行时命令
- `src/pet-runtime-renderer.ts`：运行时渲染器，负责舞台 class、双面翻牌与当前可见素材同步
- `src/pet-runtime-contract.ts`：运行时命令与默认节奏配置
- `src/pet-state.ts`：桌宠模式模型
- `src/pet-stage.ts`：舞台 DOM 渲染
- `src/pet-hit-test.ts`、`src/pet-geometry.ts`：命中区域与视觉几何辅助
- `src/pet-feedback-target.ts`：把点击位置翻译为反馈语义目标
- `src/pet-visual-frame.ts`：管理视觉边界异步加载与 resize overlay 对齐

### 控制与偏好

- `src/pet-control-surface.ts`：右键菜单、缩放编辑、设置 UI 与动作分发
- `src/pet-control-surface-settings.ts`：主窗口内嵌设置的持久化与素材/节奏状态编排
- `src/pet-console-window.ts`：打开或聚焦独立控制台窗口
- `src/pet-preferences.ts`：偏好读取、约束与保存
- `src/pet-appearance-preferences.ts`：主窗口与控制台共享的素材覆写辅助
- `src/pet-layout.ts`：主窗口布局合同与窗口尺寸推导

### Tauri 壳层

- `src/pet-window.ts`：前端侧窗口控制器封装
- `src-tauri/src/lib.rs`：Tauri 命令注册与原生 app 激活逻辑
- `src-tauri/capabilities/default.json`：`main` 与 `pet-console` 窗口能力声明

## 当前架构判断

当前项目已经不再是“全部堆在 `src/pet-app.ts` 里”的原型形态，而是进入了“已有边界、持续把职责从组合根抽回协作者”的阶段。

最重要的维护原则是：新的行为规则进运行时，新的渲染细节进运行时渲染器，新的控制入口进控制面，新的设置持久化细节进控制面协作者，新的桌面能力进 Tauri 壳层；不要重新把职责揉回到装配文件里。
