ID: ZP-2026-0099
Kind: maintenance
Priority: P1
Title: 冻结风铃镇（异闻簿）产品线并封存代码入口
Owner: qzq
Created: 2026-10-02
Updated: 2026-10-02
Scope: story-adventure / pet-context-menu / shell
Source: qzq 产品方向决策（2026-10-02 会话）
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: ZP-2026-0051, ZP-2026-0078, docs/KB/decisions/0007-freeze-story-product-line.md

# 冻结风铃镇（异闻簿）产品线并封存代码入口

## 当前交接摘要

- 已完成：任务冻结（ZP-2026-0051、ZP-2026-0078 移入 deferred 并写重启条件）、代码封存（单一开关 `PET_STORY_FEATURE_ENABLED=false`）、右键菜单与聊天态菜单的「异闻簿」入口下线、故事窗口创建通道关闭、相关长期文档同步。
- 2026-10-02 验收：qzq 实机确认桌宠右键菜单与聊天态「⋯」菜单均不再出现「异闻簿」，验收通过，任务收口进 done。产品方向记录见 [ADR 0007](../../KB/decisions/0007-freeze-story-product-line.md)。

## 目标

桌宠主体（聊天、助理、素材 / 套组、发行质量）优先，附加叙事线整体封存：不删除代码、素材与用户旅途存档，只下线所有产品入口，使发布窗口前的精力不再流向附加品。

## 实施内容

- `src/story/pet-story-feature.ts`（新增）：唯一冻结开关 `PET_STORY_FEATURE_ENABLED = false`，注释指向本任务与 ADR。
- `src/pet-app/pet-context-menu-actions.ts`：`getPetContextMenuGroups` 在开关关闭时过滤 `open-story`，桌面右键菜单与聊天态 companion 菜单同步消失（两个表面共用同一 action model）。
- `src/shell/pet-story-window.ts`：`openPetStoryWindow` 在开关关闭时直接返回，原生 / 浏览器两条建窗路径都不再执行；`?view=story` 路由与 `src/story/`、`src/assets/story/` 代码保留，供开发期直接访问与未来重启。
- 测试：菜单模型期望更新为无 `open-story`；story 窗口测试改为可切换开关（新增封存态用例，启用态契约保留）；聊天集成测试以启用态 mock 保留「聊天不中断开异闻簿」的接线契约。
- 未删除任何存档读写路径：`z-pet.story.*` 本地数据、备份链路不受影响。

## 验收标准

- 桌宠右键菜单、聊天态「⋯」菜单均无「异闻簿」项；直接调用 `openPetStoryWindow()` 不创建窗口。
- `npm test`、`npm run build`、`npm run docs:check` 通过。
- ZP-2026-0051 / ZP-2026-0078 位于 deferred 且带重启条件；看板与引用路径同步。

## 重启条件（解冻步骤）

1. 将 `PET_STORY_FEATURE_ENABLED` 改回 `true`。
2. 恢复 `pet-context-menu-actions.test.ts` 中的 `open-story` 期望；移除 `pet-story-window.test.ts`、`pet-story-chat-integration.test.ts` 的开关 mock（或保留为启用态显式声明）。
3. 重估 ZP-2026-0051 / ZP-2026-0078 的重启条件是否满足；按 ADR 0007 的 Consequences 复查封存期间桌宠主体是否已到可发布水位。

## 证据与回执

- 定向测试：`npx vitest run src/pet-app/pet-context-menu-actions.test.ts src/shell/pet-story-window.test.ts src/story/pet-story-chat-integration.test.ts src/pet-app/control-surface.test.ts src/runtime/pet-stage.test.ts` — 47 项通过（2026-10-02）。
- 全量 `npm test`（2026-10-02，三轮）：与本次改动相关的文件全部通过；三轮中偶发失败均集中在负载敏感的既有用例（`ops/pi/worker-runtime.test.mjs` 帧序竞态、`src/styles.test.ts` UI 边界门禁、`src/suite/pet-suite-package-archive.test.ts` ZIP64 超时），失败集合逐轮不同且单独复跑全部通过，与本次 diff 无导入关系，未修改这些文件。
- `npm run build`（tsc + vite）：通过（2026-10-02）。
- `npm run docs:index` / `npm run docs:check`：通过；看板已同步 deferred / verifying 状态（2026-10-02）。
- 人工验收（2026-10-02）：qzq 在真实应用中确认两个菜单表面均无「异闻簿」，其余菜单项无回归；验收通过。

## 收尾记录

- 代码提交：`348ad49e`（冻结实施，16 文件）+ 收尾提交（本文件移入 done 与看板同步）。
- 状态：验收通过，任务关闭；解冻按「重启条件（解冻步骤）」执行，产品线事实以 [ADR 0007](../../KB/decisions/0007-freeze-story-product-line.md) 为准。
