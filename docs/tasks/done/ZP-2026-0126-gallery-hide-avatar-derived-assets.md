ID: ZP-2026-0126
Kind: feature
Priority: P2
Title: 图库隐藏头像衍生资产并默认展示全部来源
Owner: qzq
Created: 2026-10-18
Updated: 2026-11-01
Scope: console-gallery, suite-assets
Source: user-request（图库默认只剩一张头像，产品心智混乱）
Depends-On: -
Related: docs/tasks/done/ZP-2026-0071-suite-avatar-crop-and-portability.md, docs/tasks/done/ZP-2026-0144-suite-gallery-avatar-membership-leak.md, docs/tasks/verifying/ZP-2026-0119-gallery-batch-operations.md

# 图库隐藏头像衍生资产并默认展示全部来源

## 背景与问题

套组独立头像功能（ZP-2026-0071）落地时，头像裁切保存会把 256×256 成品图和裁切源图作为 user 类型 galleryItems 写入套组图库 membership（`src/console/traits-panel.ts` 保存链路、`setActiveSuiteAvatar` 合并逻辑），目的是让引用统计、导出分享包和备份把它们当作被引用资产，避免 GC 误删或迁移丢失。

产品上这带来两个问题：

1. 图库来源筛选默认值为「用户资产」（`src/console/surface-state.ts` 中 `gallerySourceFilter = "user"`）。套组素材多为 package 类型，默认视图下全部被筛掉，只剩头像图，用户困惑「这张图什么时候进来的」。
2. 头像成品/裁切源混在普通图片里展示，但它们是功能衍生资产，不属于「桌宠呈现样子的素材」这一图库心智。

## 产品决策（已与用户对齐）

- 头像成品与裁切源在图库中不可见（不分组、不标注）。
- 来源筛选默认值改为「全部图片」（`all`），不持久化用户选择；应用重启后回到默认，会话内离开图库再返回时保留当次选择（ZP-2026-0119 图库重设计行为）。
- 数据层不动：membership、引用统计、导出、备份行为保持 ZP-2026-0071 语义，只隐藏展示层。

## 实现要点

- `createSuiteScopedGalleryItems`（`src/console/panels.ts`）按套组 `avatar.assetRef` 与 `avatar.source.assetRef` 过滤掉对应 galleryItems，使图库与动作编辑器素材选择器共用同一隐藏规则。该规则只看本套组当前头像：其他套组里的同名成员不会被隐藏，跨套组污染必须由 ZP-2026-0144 的数据修复处理，不能靠扩展隐藏范围掩盖。
- `gallerySourceFilter` 初始值改为 `"all"`（`src/console/surface-state.ts`）。
- 更新受影响测试：`gallery-panel.test.ts` 中「默认来源是用户资产」相关断言改为默认「全部」；为 `createSuiteScopedGalleryItems` 增加头像隐藏断言。
- 同步更新受影响的长期事实文档（图库/资产目录相关 architecture 文档），并在 ZP-2026-0071 交接摘要追加一条产品行为变更说明。

## 非目标

- 不改头像数据结构、引用统计、导出/备份语义。
- 不引入图库分组展示或来源筛选持久化。
- 不处理其他套组衍生资产（动作组封面、材质池等）的可见性。

## 验收

- 套组图库默认进入展示全部来源，不再单独露出头像成品/裁切源。
- 头像在属性页、聊天等展示面行为不变；导出分享包与备份仍包含头像资产。
- `npm test`、`npm run build`、`npm run docs:check` 通过。

## 实现状态（2026-11-01 收尾）

- 展示过滤与默认来源值已随提交 `9eaa8aae` 落地；`createSuiteScopedGalleryItems()` 同时供套组图库和动作编辑器素材选择器使用。
- 默认来源为 `all`，选择只存在于控制台 surface state，不写入偏好；应用重启后回到 `all`，会话内离开图库再返回保留当次选择。
- 收尾时补 `gallery-panel.test.ts` 首次进入默认「全部图片」的断言，并修正三处仍把「用户资产」写作默认值的测试注释。

## 验收记录

- `npx vitest run src/console/gallery-panel.test.ts src/console/surface-state.test.ts src/suite/pet-suite-package-export.test.ts`：56 passed（2026-11-01）。
- 浏览器：`http://127.0.0.1:1420/?view=console&section=gallery`，1100×760 / 820×620 / 560×420，DPR 2；来源筛选显示「全部图片」，摘要「全部图片 · 1-24 / 53 项」，document 宽度与视口一致、无横向溢出。
- 头像成品 / 裁切源隐藏由图库测试与 `pet-suite-package-export.test.ts` 的套组归属断言覆盖；导出与备份语义未改。
- 长期事实已回填：`docs/product/桌宠套组产品说明.md`、`docs/architecture/state/pet-suite-gallery-space.done.md`、ZP-2026-0071 交接摘要。
