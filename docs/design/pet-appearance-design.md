# Pet Appearance Design

## 1. Purpose

这份文档用于定义 `z-pet` 中“桌宠图片素材如何被组织、绑定和消费”的设计基线。

它回答的不是“现在有哪几张图”，而是：

- 桌宠 UI 应该通过什么抽象读取图片
- 图片资源与运行时语义状态应该如何解耦
- 未来管理窗格应编辑什么对象
- 未来节点系统应通过什么层影响桌宠外观

---

## 2. Problem Statement

如果桌宠 UI 直接依赖 `idleAssetUrl`、`workingAssetUrl` 这类硬编码字段，那么项目会很快遇到几个问题：

- 渲染层知道了过多素材细节
- hit-test 也要重复维护同一套图片映射
- 管理窗格一旦需要“换图”或“调整绑定”，就会被迫直接接触运行时代码
- 节点系统如果要影响外观，很容易退化成直接塞图片 URL，而不是表达高层意图

因此，项目需要一层独立的素材管理结构，作为“图片资源”和“运行时语义状态”之间的稳定桥梁。

---

## 3. Design Goals

### 3.1 UI 只认语义，不认素材细节

桌宠 UI 应只关心当前可见语义槽位和最终解析出的图片结果，而不应知道具体图片是如何注册、如何命名、如何被替换的。

### 3.2 渲染与交互必须共享同一事实来源

显示用的图片和 hit-test 用的图片，必须来自同一份 appearance 配置，不能由不同模块各自维护。

### 3.3 管理能力必须建立在纯数据模型上

未来管理窗格应编辑一个稳定、可序列化、可替换的配置对象，而不是直接操作 DOM 或运行时内部状态。

### 3.4 节点系统应影响绑定关系，而不是直接替图

未来节点系统可以影响“某个语义槽位当前绑定到哪份素材”，或者影响“桌宠当前进入哪个语义状态”，但不应该把裸图片 URL 直接塞给桌宠 UI。

---

## 4. Core Concepts

### 4.1 Pet Visual Slot

`PetVisualSlot` 表示桌宠外观层的语义槽位。

当前它与 `PetMode` 对齐，包括：

- `idle`
- `working`
- `rest-phone`
- `rest-tiptoe`

这些值代表“桌宠现在在表达什么”，而不是“应该加载哪一个文件名”。

### 4.2 Pet Asset Key

`PetAssetKey` 表示一个具体素材条目的稳定标识。

它的职责是给素材库中的图片一个可引用名字，例如：

- `idle`
- `working`
- `rest-phone`
- `rest-tiptoe`
- 未来的 `idle-v2`
- 未来的 `theme-a-working`

### 4.3 Pet Asset Entry

`PetAssetEntry` 表示单个素材条目，至少包含：

- `key`
- `src`
- 可选 `hitTestSrc`

规则：

- `src` 是显示图
- `hitTestSrc` 是交互命中图
- 如果未提供 `hitTestSrc`，则默认回落到 `src`

### 4.4 Pet Appearance Config

`PetAppearanceConfig` 是桌宠素材管理的核心对象，包含两层信息：

1. `assets`
   素材库，描述系统目前注册了哪些图片资源
2. `slotBindings`
   槽位绑定，描述某个语义槽位当前指向哪个素材 key

这意味着：

- 运行时状态决定“当前在哪个槽位”
- appearance 配置决定“这个槽位显示哪份素材”

---

## 5. Resolution Flow

桌宠图片的读取链路应始终保持为：

`语义状态 / 视觉槽位 -> 素材 key -> 素材条目 -> 最终显示图 / 命中图`

以 `working` 为例：

1. Runtime 决定当前桌宠进入 `working`
2. `working` 作为 `PetVisualSlot` 被传入素材解析层
3. 素材解析层从 `slotBindings.working` 得到目标 `assetKey`
4. 再从 `assets[assetKey]` 得到最终素材条目
5. 渲染层读取 `src`
6. hit-test 读取 `hitTestSrc`

这条链路必须对所有外观读取保持一致。

---

## 6. Default Binding Rules

当前默认配置中，语义槽位和素材 key 允许同名：

- `idle -> idle`
- `working -> working`
- `rest-phone -> rest-phone`
- `rest-tiptoe -> rest-tiptoe`

这样做的意义不是把两层重新合并，而是：

- 当前默认体验简单直接
- 后续要改绑定时，不需要改运行时代码
- 管理窗格可以只改 `slotBindings`

换句话说，同名只是默认数据形态，不是架构耦合。

---

## 7. Ownership Boundaries

### 7.1 Appearance Layer Owns

素材管理层应拥有：

- 素材条目注册
- 槽位与素材 key 的绑定关系
- 槽位解析逻辑
- 渲染图与 hit-test 图的统一解析结果
- 面向未来管理窗格的纯数据编辑操作

### 7.2 Runtime Owns

运行时应拥有：

- 当前桌宠语义状态
- 状态切换与翻牌时机
- 自动休息链路
- 行为规则与节奏

运行时不负责决定图片文件路径本身。

### 7.3 Stage Owns

`pet-stage` 只负责把已经解析好的视觉快照渲染出来。

它不应该：

- 自己通过 `switch(mode)` 选图
- 自己维护素材映射
- 直接知道素材库结构

### 7.4 Control Surface Owns

管理窗格、菜单、未来控制入口可以请求：

- 修改某个槽位绑定
- 修改某个素材条目图源
- 切换当前高层状态

但不应直接操作桌宠卡片 DOM 或绕过 appearance 层替换图片。

---

## 8. Management Pane Contract

未来管理窗格应面向 `PetAppearanceConfig` 或其草稿态工作。

它至少应能支持三类操作：

- 查看当前已注册素材列表
- 查看当前槽位绑定
- 修改某个槽位绑定到哪个素材 key

可扩展操作包括：

- 替换某个素材条目的显示图
- 替换某个素材条目的命中图
- 新增素材条目
- 删除未被引用的素材条目

管理窗格不应直接承担运行时行为编排。

---

## 9. Node System Guidance

未来节点系统如果要影响桌宠外观，应尽量输出以下两类高层结果之一：

- 改变桌宠当前语义状态
- 改变某个语义槽位与素材 key 的绑定关系

合理的例子：

- “进入工作态”
- “把 `working` 槽位切换到 `theme-b-working`”
- “把 `idle` 槽位改绑到新的立绘”

不合理的例子：

- 直接向 UI 发送图片 URL
- 直接改 `.pet-image.src`
- 绕过 appearance 层单独给 hit-test 配另一套映射

节点系统描述的是“行为意图”或“绑定变更”，而不是原始 DOM 操作。

---

## 10. Non-Goals

这层设计当前明确不负责：

- 通用动画编辑器
- 节点系统运行时本体
- 管理窗格 UI 具体交互
- 持久化格式最终方案
- 多角色素材包市场或插件生态

这些能力未来可以建立在 appearance 层之上，但不应反过来污染这层的基础职责。

---

## 11. Summary

桌宠素材管理的核心原则是：

- 语义状态决定“现在在表达什么”
- appearance 配置决定“这个语义显示哪份素材”
- 渲染与交互都从同一份解析结果取图
- 管理窗格和节点系统只能通过这条稳定链路影响桌宠外观

只有把这层抽出来，后续“换图”“改绑定”“做主题”“接节点控制”这些能力，才不会持续把逻辑塞回 `pet-app` 或 UI 细节中。
